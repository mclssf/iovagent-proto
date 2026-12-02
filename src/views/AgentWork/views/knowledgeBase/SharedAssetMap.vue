<script lang="ts" setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';

import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import * as echarts from 'echarts';

import {
  BASE_MAP_OPTIONS,
  LINE_TIER_STYLES,
  MAP_LAYER_STYLES,
  applyBaseMapStyle,
  buildArcPoints,
  buildLineTooltipHtml,
  createArrowIcon,
  fitBoundsToLines,
  getLineTierMap,
  initBaseMap,
} from './mapShared';
import type { BaseMapStyle } from './mapShared';
import MapSearchBox from './MapSearchBox.vue';
import SensitiveAreaIntakeDialog from './SensitiveAreaIntakeDialog.vue';
import { ElMessage, ElMessageBox } from 'element-plus';

import {
  AREA_SOURCE_LABEL,
  AREA_STATUS_LABEL,
  formatRadius,
  getAggLines,
  getTop20Lines,
} from './mockData';
import { MAP_MODE_TABS, SECTION_MODE_TABS, assetMapState, requestMapFlyTo, setRouteMode, setSection } from './assetMapStore';
import { buildAreaLineIndex, buildLineSensitiveMap } from './lineSensitiveStats';
import type { AreaLineRef, AreaStopStat, LineSensitiveStats } from './lineSensitiveStats';
import SensitiveAreaDetailPanel from './SensitiveAreaDetailPanel.vue';
import type { MapMode } from './assetMapStore';
import type { AggDimension, AggLine, AreaType, SensitiveArea } from './mockData';
import {
  confirmAllPending,
  deleteSensitiveArea,
  ignoreAllPending,
  pendingAiAreas,
  sensitiveAreaState,
  setAreaStatus,
  updateSensitiveArea,
} from './sensitiveAreaStore';


/** 页面内录入弹窗（不跳对话框） */
const intakeDialogVisible = ref(false);

// ===== 数据 =====

const top20Lines = getTop20Lines();

/** 点位来源筛选：全部 / 人工发现 / AI识别 */
type SourceFilter = 'all' | 'manual' | 'ai';
const SOURCE_FILTERS: Array<{ id: SourceFilter; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'manual', label: '人工发现' },
  { id: 'ai', label: 'AI识别' },
];
const sourceFilter = ref<SourceFilter>('all');
const onlyPending = ref(false);

/** 全部点位（含对话框新录入的，响应式） */
const allAreas = computed<SensitiveArea[]>(() => sensitiveAreaState.areas);

/** 当前筛选下可见的点位（已忽略的不展示） */
const visibleAreas = computed<SensitiveArea[]>(() =>
  allAreas.value.filter((area) => {
    if (area.status === 'ignored') return false;
    if (sourceFilter.value !== 'all' && area.source !== sourceFilter.value) return false;
    if (onlyPending.value && !(area.source === 'ai' && area.status === 'pending')) return false;
    return true;
  }),
);

/** 点位配色：人工发现=红、AI识别已生效=紫、AI识别待确认=橙 */
function areaColor(area: SensitiveArea) {
  if (area.source === 'ai') return area.status === 'pending' ? '#f59e0b' : '#7c3aed';
  return '#dc2626';
}

const DIMENSION_TABS: Array<{ id: AggDimension; label: string }> = [
  { id: 'province', label: '省 - 省' },
  { id: 'city', label: '市 - 市' },
  { id: 'county', label: '县 - 县' },
];

// 近 12 个月（2025-12 ~ 2026-11）
const MONTH_LABELS = ['25/12', '26/01', '26/02', '26/03', '26/04', '26/05', '26/06', '26/07', '26/08', '26/09', '26/10', '26/11'];

/** 聚合维度：唯一写入方是地图右上角的 tab（走 setRouteMode）；地图在其他模式时保留上次维度 */
const dimension = computed<AggDimension>(() =>
  assetMapState.mode === 'province' || assetMapState.mode === 'city' || assetMapState.mode === 'county'
    ? assetMapState.mode
    : assetMapState.routeMode,
);

/** 当前分区下地图可用的模式 tab（总览 / POI 由二级导航决定，不显示 tab） */
const visibleModeTabs = computed(() =>
  MAP_MODE_TABS.filter((tab) => SECTION_MODE_TABS[assetMapState.section].includes(tab.id)),
);

const isLineMode = computed(() => assetMapState.mode !== 'sensitive');
const isTop20 = computed(() => assetMapState.mode === 'top20');
const currentLines = computed<AggLine[]>(() => {
  if (assetMapState.mode === 'top20') return top20Lines;
  if (assetMapState.mode === 'province' || assetMapState.mode === 'city' || assetMapState.mode === 'county') {
    return getAggLines(assetMapState.mode);
  }
  return [];
});

// ===== 线路 ↔ 敏感区域 关联 =====

/** 参与线路关联统计的点位：已忽略的不计入（忽略=客户确认不是问题点） */
const countableAreas = computed<SensitiveArea[]>(() => allAreas.value.filter((area) => area.status !== 'ignored'));

/**
 * 线路 → 敏感停靠统计（只算当前维度的线路）
 * 总览（top20）不展示任何敏感区域信息，四处读取点都有 isTop20 守卫 → 这里直接不算，
 * 否则每次多算 20 条无人读取的线路（总览下 currentLines 就是 top20，会同一条算两遍）；
 * 更重要的是留着这批数据等于埋雷：将来谁去掉一处 isTop20 守卫，总览就会冒出敏感点位。
 */
const lineSensitiveMap = computed(() => (
  isTop20.value ? new Map<string, LineSensitiveStats>() : buildLineSensitiveMap(currentLines.value, countableAreas.value)
));

/** 选中线路命中的点位 id → 明细 */
const selectedLineHits = computed(() => {
  const line = currentLines.value.find((item) => item.id === assetMapState.selectedLineId);
  if (!line) return new Map<string, AreaStopStat>();
  const stats = lineSensitiveMap.value.get(line.id);
  return new Map((stats?.stats ?? []).map((item) => [item.area.id, item]));
});

/**
 * 点位 → 关联线路 反向索引
 * 直接归集正向 buildLineSensitiveStats 的结果，保证点位详情与线路详情里的数字完全一致
 * 120 条线路 × 点位数，实测 ~21ms；仅在点位集合变化时重算
 */
/**
 * 只保留「市到市」：省到省是市到市的上卷，同时列出来会把同一次停靠重复计数，
 * 县到县颗粒过细、噪音大。面板 / 列表行 / 地图浮窗三处都读这个索引，口径天然一致。
 */
const areaLineIndex = computed(() => {
  const all = buildAreaLineIndex(countableAreas.value);
  const cityOnly = new Map<string, AreaLineRef[]>();
  all.forEach((refs, areaId) => {
    const cityRefs = refs.filter((ref) => ref.mode === 'city');
    if (cityRefs.length > 0) cityOnly.set(areaId, cityRefs);
  });
  return cityOnly;
});

/** 右栏详情态：地图上点选点位 / 列表「详情」进入 */
const detailAreaId = ref('');

const detailArea = computed<SensitiveArea | null>(
  () => allAreas.value.find((area) => area.id === detailAreaId.value) ?? null,
);

const detailLineRefs = computed<AreaLineRef[]>(() =>
  detailArea.value ? (areaLineIndex.value.get(detailArea.value.id) ?? []) : [],
);

function openAreaDetail(area: SensitiveArea) {
  editingAreaId.value = '';
  detailAreaId.value = area.id;
}

function closeAreaDetail() {
  detailAreaId.value = '';
}

function editFromDetail() {
  const area = detailArea.value;
  if (!area) return;
  detailAreaId.value = '';
  startEditArea(area);
}

/** 点位关联线路摘要（地图浮窗用）：只列 TOP3 线路名，不带停靠次数 */
function areaLineBrief(area: SensitiveArea) {
  const refs = areaLineIndex.value.get(area.id) ?? [];
  if (refs.length === 0) return '暂无';
  return refs
    .slice(0, 3)
    .map((ref) => `${ref.line.from}→${ref.line.to}`)
    .join('、');
}

/** 列表行副标：关联线路里停靠最多的一条（只显示线路名，不显示停靠次数） */
function areaTopLine(area: SensitiveArea) {
  const top = (areaLineIndex.value.get(area.id) ?? [])[0];
  return top ? `${top.line.from}→${top.line.to}` : '';
}

const panelTitle = computed(() => {
  switch (assetMapState.mode) {
    case 'top20': return `精选路线 Top ${top20Lines.length}`;
    case 'province': return '省 - 省 聚合线路';
    case 'city': return '市 - 市 聚合线路';
    case 'county': return '县 - 县 聚合线路';
    case 'sensitive': return `敏感区域 · ${visibleAreas.value.length} 个点位`;
  }
});

const modeDescription = computed(() => {
  switch (assetMapState.mode) {
    case 'top20': return `总览 Top 20 · 展示运单量最高的 20 条地市间路线，箭头方向为运输流向`;
    case 'province': return '省 - 省 聚合 · 省会 → 省会 · 灰点为全部敏感区域，点击飞线看途经敏感停靠';
    case 'city': return '市 - 市 聚合 · 市中心 → 市中心 · 灰点为全部敏感区域，点击飞线看途经敏感停靠';
    case 'county': return '县 - 县 聚合 · 县中心 → 县中心 · 灰点为全部敏感区域，点击飞线看途经敏感停靠';
    case 'sensitive': {
      const pending = pendingAiAreas.value.length;
      return `敏感区域 · 人工发现 ${allAreas.value.filter((a) => a.source === 'manual' && a.status !== 'ignored').length} 个 / AI识别 ${allAreas.value.filter((a) => a.source === 'ai' && a.status !== 'ignored').length} 个${pending ? ` · 待确认 ${pending} 个` : ''} · 点击点位查看敏感半径`;
    }
  }
});

function formatNumber(num: number) {
  if (num >= 10000) return `${(num / 10000).toFixed(1)}万`;
  return num.toLocaleString();
}

// ===== 右侧列表分页 =====

const LIST_PAGE_SIZE = 10;
const listPage = ref(1);

const currentListTotal = computed(() => {
  if (assetMapState.mode === 'top20') return top20Lines.length;
  if (assetMapState.mode === 'sensitive') return visibleAreas.value.length;
  return currentLines.value.length;
});
const listPageCount = computed(() => Math.max(1, Math.ceil(currentListTotal.value / LIST_PAGE_SIZE)));
const pageStart = computed(() => (listPage.value - 1) * LIST_PAGE_SIZE);

const pagedTop20 = computed(() => top20Lines.slice(pageStart.value, pageStart.value + LIST_PAGE_SIZE));
const pagedAggLines = computed(() => currentLines.value.slice(pageStart.value, pageStart.value + LIST_PAGE_SIZE));
const pagedAreas = computed(() => visibleAreas.value.slice(pageStart.value, pageStart.value + LIST_PAGE_SIZE));

watch(() => assetMapState.mode, () => {
  listPage.value = 1;
});
watch(dimension, () => {
  listPage.value = 1;
});

function prevListPage() {
  if (listPage.value > 1) listPage.value -= 1;
}
function nextListPage() {
  if (listPage.value < listPageCount.value) listPage.value += 1;
}

// ===== 地图 =====

const mapRef = ref<HTMLDivElement | null>(null);
let map: L.Map | null = null;
const layers: Record<string, L.Layer> = {};
/** 线路模式下命中点位的 marker：抽屉点「命中点位」时要在地图上开同一个敏感区域浮窗 */
const routeAreaMarkers = new Map<string, L.CircleMarker>();
const SEGMENTS = 24;

function clearLayers() {
  Object.values(layers).forEach((layer) => {
    if (map) map.removeLayer(layer);
  });
  Object.keys(layers).forEach((key) => delete layers[key]);
}

function drawLineMode() {
  if (!map) return;
  clearLayers();

  const lines = currentLines.value;
  if (lines.length === 0) return;
  const tierMap = getLineTierMap(lines);
  const selectedId = assetMapState.selectedLineId;
  const hasSelection = !!selectedId;

  lines.forEach((line) => {
    const tierStyle = tierMap[line.id] ?? LINE_TIER_STYLES.mid;
    const isSelected = line.id === selectedId;
    const dimOthers = hasSelection && !isSelected;
    const arcPoints = buildArcPoints(line.fromLat, line.fromLng, line.toLat, line.toLng);
    const lineColor = tierStyle.color;
    const lineWeight = isSelected ? tierStyle.weight + 1 : tierStyle.weight;

    for (let i = 0; i < SEGMENTS; i += 1) {
      const segStart = Math.max(0, Math.floor((i / SEGMENTS) * (arcPoints.length - 1)) - 1);
      const segEnd = Math.min(arcPoints.length - 1, Math.floor(((i + 1) / SEGMENTS) * (arcPoints.length - 1)) + 1);
      const segPoints = arcPoints.slice(segStart, segEnd + 1);
      if (segPoints.length < 2) continue;
      const t = i / SEGMENTS;
      let opacity = 0.05 + 0.9 * t;
      if (dimOthers) opacity *= 0.3;

      const segLine = L.polyline(segPoints, {
        color: lineColor,
        weight: lineWeight,
        opacity: isSelected ? Math.min(opacity + 0.1, 1) : opacity,
        lineCap: 'round',
        lineJoin: 'round',
        interactive: false,
      }).addTo(map!);
      layers[`${line.id}-seg-${i}`] = segLine;
    }

    const hitLine = L.polyline(arcPoints, {
      color: tierStyle.color,
      weight: Math.max(tierStyle.weight + 6, 12),
      opacity: 0,
      interactive: true,
    }).addTo(map!);
    // 总览视图不带敏感停靠信息
    const sensitiveStats = isTop20.value ? undefined : lineSensitiveMap.value.get(line.id);
    hitLine.bindTooltip(
      buildLineTooltipHtml(
        line,
        sensitiveStats
          ? {
              waybills: sensitiveStats.waybills,
              areaCount: sensitiveStats.areaCount,
              vehicles: sensitiveStats.vehicles,
              stopEvents: sensitiveStats.stopEvents,
            }
          : undefined,
      ),
      {
      direction: 'top',
      sticky: true,
      opacity: 1,
      className: 'line-tooltip',
      offset: [0, -8],
    });
    // Top20 为只读视图；聚合维度点击打开抽屉详情
    if (!isTop20.value) hitLine.on('click', () => {
      assetMapState.selectedLineId = line.id;
    });
    hitLine.on('mouseover', () => {
      for (let i = 0; i < SEGMENTS; i += 1) {
        (layers[`${line.id}-seg-${i}`] as L.Polyline | undefined)?.setStyle({ weight: lineWeight + 1 });
      }
    });
    hitLine.on('mouseout', () => {
      for (let i = 0; i < SEGMENTS; i += 1) {
        (layers[`${line.id}-seg-${i}`] as L.Polyline | undefined)?.setStyle({ weight: lineWeight });
      }
    });
    layers[line.id] = hitLine;

    const midPoint = arcPoints[Math.floor(arcPoints.length / 2)] as [number, number];
    const angle = (Math.atan2(-(line.toLat - line.fromLat), line.toLng - line.fromLng) * 180) / Math.PI;
    const arrowMarker = L.marker(midPoint, {
      icon: createArrowIcon(tierStyle.color),
      interactive: false,
    }).addTo(map!);
    const img = arrowMarker.getElement()?.querySelector('img') as HTMLImageElement | null;
    if (img) {
      img.style.transform = `rotate(${angle}deg)`;
      img.style.transformOrigin = 'center';
    }
    arrowMarker.setOpacity(dimOthers ? 0.25 : 1);
    layers[`${line.id}-arrow`] = arrowMarker;

    const fromMarker = L.circleMarker([line.fromLat, line.fromLng], {
      radius: isSelected ? 4.5 : 3,
      color: '#ffffff',
      fillColor: tierStyle.color,
      fillOpacity: dimOthers ? 0.35 : 1,
      weight: 1.5,
    }).addTo(map!);
    layers[`${line.id}-from`] = fromMarker;

    const toMarker = L.circleMarker([line.toLat, line.toLng], {
      radius: isSelected ? 5 : 3.5,
      color: '#ffffff',
      fillColor: tierStyle.color,
      fillOpacity: dimOthers ? 0.35 : 1,
      weight: 1.5,
    }).addTo(map!);
    layers[`${line.id}-to`] = toMarker;
  });

  // 总览（精选路线 Top20）不铺敏感区域点位，避免与主干流向抢视觉
  if (!isTop20.value) drawRouteSensitiveAreas(hasSelection);
}

/** 线路模式下命中点位的浮窗：带上本线路的停靠统计 */
function buildRouteAreaTooltipHtml(area: SensitiveArea, hit?: AreaStopStat) {
  if (hit) {
    return `<div class="line-tooltip-content">
    <div class="line-tooltip-title">${area.name}</div>
    <div class="line-tooltip-row"><span>本线停靠</span><b style="color:#dc2626">${hit.stops.toLocaleString()} 次</b></div>
    <div class="line-tooltip-row"><span>本线运单</span><b>${hit.waybills.toLocaleString()} 单</b></div>
    <div class="line-tooltip-row"><span>本线车辆</span><b>${hit.vehicles.toLocaleString()} 辆</b></div>
    <div class="line-tooltip-row"><span>来源</span><b>${AREA_SOURCE_LABEL[area.source]} · ${AREA_STATUS_LABEL[area.status]}</b></div>
  </div>`;
  }
  return `<div class="line-tooltip-content">
    <div class="line-tooltip-title">${area.name}</div>
    <div class="line-tooltip-row"><span>敏感半径</span><b>${formatRadius(area.radiusM)}</b></div>
    <div class="line-tooltip-row"><span>来源</span><b>${AREA_SOURCE_LABEL[area.source]} · ${AREA_STATUS_LABEL[area.status]}</b></div>
  </div>`;
}

/**
 * 线路模式下铺敏感区域点位：
 * - 未选中线路：全部点位铺底（灰色小点），让用户先看到"整张图上有哪些敏感区域"
 * - 选中某条线路：该线路命中的点位红色高亮 + 画敏感半径圈，其余淡出
 * 所有图层都登记进 layers，切模式时才能被 clearLayers 清干净
 */
function drawRouteSensitiveAreas(hasSelection: boolean) {
  if (!map) return;
  // 每次重绘 marker 都是新建的，旧引用必须清掉，否则 openPopup 会作用在已移除的图层上
  routeAreaMarkers.clear();
  const hits = selectedLineHits.value;

  countableAreas.value.forEach((area) => {
    const hit = hits.get(area.id);
    const isHit = !!hit;
    const dimmed = hasSelection && !isHit;

    if (isHit) {
      const circle = L.circle([area.lat, area.lng], {
        radius: area.radiusM,
        color: '#dc2626',
        weight: 1,
        dashArray: '4 4',
        fillColor: '#dc2626',
        fillOpacity: 0.07,
        interactive: false,
      }).addTo(map!);
      layers[`route-sa-circle-${area.id}`] = circle;
    }

    const marker = L.circleMarker([area.lat, area.lng], {
      radius: isHit ? 5.5 : 2.5,
      color: isHit ? '#ffffff' : '#ffffff',
      weight: isHit ? 1.5 : 0.5,
      fillColor: isHit ? '#dc2626' : '#64748b',
      fillOpacity: dimmed ? 0.16 : isHit ? 0.95 : 0.42,
      interactive: true,
    }).addTo(map!);
    // 悬停：本线路口径的简要提示（本线停靠 / 本线运单 / 本线车辆）
    marker.bindTooltip(buildRouteAreaTooltipHtml(area, hit), {
      direction: 'top',
      opacity: 1,
      className: 'line-tooltip',
      offset: [0, -6],
    });
    if (isHit) {
      // 点击：弹出与 POI 页签完全一致的敏感区域浮窗（同函数、同样式参数）
      marker.bindPopup(buildAreaPopupHtml(area), {
        closeButton: false,
        className: 'line-tooltip',
        offset: [0, -6],
      });
      marker.on('click', () => {
        // 悬停提示与浮窗同时出现会重叠，点开浮窗时先收起 tooltip
        marker.closeTooltip();
        requestMapFlyTo(area.lat, area.lng, 11);
      });
      routeAreaMarkers.set(area.id, marker);
    }
    layers[`route-sa-${area.id}`] = marker;
  });
}

/** 抽屉里点命中点位 → 地图定位过去并弹出该点位的敏感区域浮窗（保持在线路模式） */
function focusHitArea(stat: AreaStopStat) {
  requestMapFlyTo(stat.area.lat, stat.area.lng, 11);
  openRouteAreaPopup(stat.area.id);
}

/**
 * 在线路模式打开某个命中点位的浮窗
 * 飞行过程中开浮窗会跟着地图跑、位置错位，所以等 moveend；
 * 若目标位置已在视野中心（flyTo 不产生 moveend），用超时兜底，且靠 opened 标志保证只开一次。
 */
function openRouteAreaPopup(areaId: string) {
  if (!routeAreaMarkers.has(areaId) || !map) return;
  let opened = false;
  const open = () => {
    if (opened) return;
    opened = true;
    // 飞行期间若发生重绘，marker 会被重建，所以开浮窗时重新取一次，避免作用在已移除的图层上
    const marker = routeAreaMarkers.get(areaId);
    if (!marker) return;
    marker.closeTooltip();
    marker.openPopup();
  };
  map.once('moveend', open);
  // 目标已在视野中心时 flyTo 不产生 moveend，用超时兜底（opened 标志保证只开一次）
  window.setTimeout(open, 900);
}

/** 列表行的敏感停靠摘要 */
function sensitiveBrief(line: AggLine) {
  // 总览列表不显示敏感停靠摘要
  if (isTop20.value) return null;
  const stats = lineSensitiveMap.value.get(line.id);
  if (!stats || stats.areaCount === 0) return null;
  return { waybills: stats.waybills, areaCount: stats.areaCount, ratio: stats.waybillRatio };
}

function buildAreaPopupHtml(area: SensitiveArea) {
  const sourceTag = AREA_SOURCE_LABEL[area.source];
  const statusTag = AREA_STATUS_LABEL[area.status];
  return `<div class="line-tooltip-content">
    <div class="line-tooltip-title">${area.name}</div>
    <div class="line-tooltip-row"><span>来源</span><b>${sourceTag} · ${statusTag}</b></div>
    <div class="line-tooltip-row"><span>具体地址</span><b style="max-width:180px;text-align:right">${area.address}</b></div>
    <div class="line-tooltip-row"><span>敏感半径</span><b>${formatRadius(area.radiusM)}</b></div>
    <div class="line-tooltip-row"><span>异常停靠</span><b>${area.discovery.waybillCount} 单 · ${area.discovery.vehicleCount} 辆车</b></div>
    <div class="line-tooltip-row"><span>途经线路</span><b style="max-width:200px;text-align:right">${areaLineBrief(area)}</b></div>
    ${area.evidence ? `<div class="line-tooltip-row"><span>备注</span><b style="max-width:180px;text-align:right">${area.evidence}</b></div>` : ''}
  </div>`;
}

const areaMarkers = new Map<string, L.CircleMarker>();

function drawSensitiveMode() {
  if (!map) return;
  clearLayers();
  areaMarkers.clear();

  visibleAreas.value.forEach((area) => {
    const isSelected = assetMapState.selectedAreaId === area.id;
    const isHover = assetMapState.hoverAreaId === area.id;
    const isPending = area.source === 'ai' && area.status === 'pending';
    const color = areaColor(area);
    const marker = L.circleMarker([area.lat, area.lng], {
      radius: isSelected ? 6.5 : isHover ? 5.5 : isPending ? 4 : 3.5,
      color: isPending ? color : '#ffffff',
      fillColor: color,
      fillOpacity: isSelected ? 1 : isPending ? 0.5 : 0.85,
      weight: isPending ? 1.5 : 1.5,
    }).addTo(map!);
    marker.bindPopup(buildAreaPopupHtml(area), {
      closeButton: false,
      className: 'line-tooltip',
      offset: [0, -6],
    });
    marker.on('click', () => {
      // 再次点击已选中的点位 → 取消选中并收起详情
      if (assetMapState.selectedAreaId === area.id) {
        assetMapState.selectedAreaId = '';
        detailAreaId.value = '';
        return;
      }
      assetMapState.selectedAreaId = area.id;
      // 地图点选 → 右栏直接给出该点的详情与操作入口
      openAreaDetail(area);
    });
    areaMarkers.set(area.id, marker);
    // 同时登记到 layers，切回线路模式时 clearLayers 才能清掉点位
    layers[`sa-${area.id}`] = marker;
  });

  // 选中点位：按该点位半径画敏感圈
  const selected = visibleAreas.value.find((a) => a.id === assetMapState.selectedAreaId);
  if (selected) {
    const color = areaColor(selected);
    const circle = L.circle([selected.lat, selected.lng], {
      radius: selected.radiusM,
      color,
      weight: 1.5,
      dashArray: '6 5',
      fillColor: color,
      fillOpacity: 0.06,
    }).addTo(map!);
    layers['area-radius'] = circle;
    areaMarkers.get(selected.id)?.openPopup();
  }
}

// ===== 底图切换（标准图 / 卫星图）=====

const baseStyle = ref<BaseMapStyle>('standard');

function switchBaseStyle(style: BaseMapStyle) {
  if (baseStyle.value === style) return;
  baseStyle.value = style;
  if (map) {
    applyBaseMapStyle(map, style);
    // 换底图后瓦片要重算尺寸，否则新层可能只铺一部分
    setTimeout(() => map?.invalidateSize(), 60);
  }
}

function redraw() {
  if (!map) return;
  if (isLineMode.value) drawLineMode();
  else drawSensitiveMode();
}

function fitCurrentBounds() {
  if (!map) return;
  if (isLineMode.value) {
    fitBoundsToLines(map, currentLines.value);
  } else if (visibleAreas.value.length > 0) {
    const bounds = L.latLngBounds(visibleAreas.value.map((a) => [a.lat, a.lng] as [number, number]));
    map.fitBounds(bounds, { padding: [48, 48] });
  }
}

function switchMode(mode: MapMode) {
  // 省/市/县 走 setRouteMode，记住路线页当前维度
  if (mode === 'province' || mode === 'city' || mode === 'county') setRouteMode(mode);
  else assetMapState.mode = mode;
}

watch(() => assetMapState.mode, () => {
  // 切模式收起右栏详情/编辑态，避免回到敏感区域时残留上一个点的面板
  detailAreaId.value = '';
  editingAreaId.value = '';
  // 容器尺寸可能随分区/板块显隐变化，重算一次，避免瓦片只铺一部分
  map?.invalidateSize();
  // 切模式先关掉残留浮窗，再按新模式重绘
  // 注意：线路模式也会铺敏感点位（灰色打底 / 选中线路后红色高亮），
  // 但两种模式的图层 key 不同（sa-* vs route-sa-*），clearLayers 必须能把对方清干净
  map?.closePopup();
  redraw();
  fitCurrentBounds();
});

watch(() => [assetMapState.selectedLineId, assetMapState.hoverLineId], () => {
  if (isLineMode.value) drawLineMode();
});

watch(() => assetMapState.selectedAreaId, (id, oldId) => {
  if (isLineMode.value) return;
  // 检索跳转过来的点位可能被当前筛选（来源 / 只看待确认）挡住 → 自动放开筛选
  if (id && !visibleAreas.value.some((area) => area.id === id)) {
    keepSelectionOnFilterReset = true;
    sourceFilter.value = 'all';
    onlyPending.value = false;
  }
  drawSensitiveMode();
  // 取消选中：关闭浮窗并自动回到全国视野
  if (oldId && !id) {
    map?.closePopup();
    if (visibleAreas.value.length > 0) {
      const bounds = L.latLngBounds(visibleAreas.value.map((a) => [a.lat, a.lng] as [number, number]));
      map?.fitBounds(bounds, { padding: [48, 48] });
    }
  }
});

watch(() => assetMapState.hoverAreaId, () => {
  if (!isLineMode.value) drawSensitiveMode();
});

watch(() => assetMapState.flyTo, (target) => {
  if (!map || !target) return;
  map.flyTo([target.lat, target.lng], target.zoom, { duration: 0.6 });
});

onMounted(() => {
  if (!document.getElementById('kb-map-shared-styles')) {
    const styleEl = document.createElement('style');
    styleEl.id = 'kb-map-shared-styles';
    styleEl.textContent = MAP_LAYER_STYLES;
    document.head.appendChild(styleEl);
  }
  nextTick(() => {
    if (!mapRef.value || map) return;
    map = initBaseMap(mapRef.value, [32.5, 118.8], 5);
    redraw();
    setTimeout(() => {
      map?.invalidateSize();
      fitCurrentBounds();
    }, 80);
  });
});

onBeforeUnmount(() => {
  trendChart?.dispose();
  trendChart = null;
  clearLayers();
  areaMarkers.clear();
  routeAreaMarkers.clear();
  map?.remove();
  map = null;
});

// ===== 右侧列表交互 =====

/** 检索跳转时临时抑制「筛选变化清选中」 */
let keepSelectionOnFilterReset = false;

function hoverTop20Line(line: AggLine | null) {
  assetMapState.hoverLineId = line ? line.id : '';
}

function clickTop20Line(line: AggLine) {
  assetMapState.hoverLineId = line.id;
}

function hoverAggLine(line: AggLine | null) {
  if (line) {
    setRouteMode(line.dimension);
    assetMapState.hoverLineId = line.id;
  } else {
    assetMapState.hoverLineId = '';
  }
}

function selectAggLine(line: AggLine) {
  setRouteMode(line.dimension);
  assetMapState.selectedLineId = line.id;
}

function selectArea(area: SensitiveArea) {
  // 再次点击已选中的列表项 → 取消选中
  if (assetMapState.selectedAreaId === area.id) {
    assetMapState.selectedAreaId = '';
    return;
  }
  // setSection 会清选中态，必须先切分区再选中
  if (assetMapState.section !== 'poi') setSection('poi');
  else assetMapState.mode = 'sensitive';
  assetMapState.selectedAreaId = area.id;
  requestMapFlyTo(area.lat, area.lng, 12);
}

function hoverArea(id: string) {
  if (assetMapState.mode !== 'sensitive') assetMapState.mode = 'sensitive';
  assetMapState.hoverAreaId = id;
}

function unhoverArea() {
  assetMapState.hoverAreaId = '';
}

// ===== AI识别点位确认流 =====

function isPendingArea(area: SensitiveArea) {
  return area.source === 'ai' && area.status === 'pending';
}

function confirmArea(area: SensitiveArea) {
  setAreaStatus(area.id, 'active');
  ElMessage.success(`已确认「${area.name}」为生效敏感区域`);
}

function ignoreArea(area: SensitiveArea) {
  setAreaStatus(area.id, 'ignored');
  if (assetMapState.selectedAreaId === area.id) assetMapState.selectedAreaId = '';
  ElMessage.success(`已忽略「${area.name}」，不再提示`);
}

function handleConfirmAllPending() {
  const count = confirmAllPending();
  if (!count) {
    ElMessage.info('当前没有待确认的 AI识别点位');
    return;
  }
  ElMessage.success(`已批量确认 ${count} 个 AI识别点位`);
}

function handleIgnoreAllPending() {
  const count = ignoreAllPending();
  if (!count) {
    ElMessage.info('当前没有待确认的 AI识别点位');
    return;
  }
  ElMessage.success(`已批量忽略 ${count} 个 AI识别点位`);
}

function switchSourceFilter(filter: SourceFilter) {
  sourceFilter.value = filter;
}

// ===== 点位「更多」操作：定位 / 编辑 / 确认 / 忽略 / 彻底删除 =====

// 类型选项统一从 mockData 取（轨迹丢失窝点已下线）
const RADIUS_PRESETS = [200, 300, 500, 1000, 1500, 2000];

const areaMenuId = ref('');
const editingAreaId = ref('');
const editForm = ref({
  name: '',
  areaType: 'watering' as AreaType,
  radiusM: 300,
  stayThresholdMin: 10,
  evidence: '',
});
/** 半径是否被手动改过（改过则切类型不覆盖） */
const editRadiusTouched = ref(false);

const editingArea = computed<SensitiveArea | null>(
  () => allAreas.value.find((area) => area.id === editingAreaId.value) ?? null,
);

function toggleAreaMenu(id: string) {
  areaMenuId.value = areaMenuId.value === id ? '' : id;
}

function closeAreaMenu() {
  areaMenuId.value = '';
}

function areaLineCount(area: SensitiveArea) {
  return (areaLineIndex.value.get(area.id) ?? []).length;
}

function openAreaDetailFromMenu(area: SensitiveArea) {
  closeAreaMenu();
  assetMapState.selectedAreaId = area.id;
  openAreaDetail(area);
  // 菜单里点「详情」时点位可能在视野外，必须定位过去，否则右侧有详情、地图上看不到点
  requestMapFlyTo(area.lat, area.lng, 12);
}

function locateArea(area: SensitiveArea) {
  closeAreaMenu();
  // 已选中则先取消再选中，保证地图重新定位
  if (assetMapState.selectedAreaId === area.id) assetMapState.selectedAreaId = '';
  selectArea(area);
}

function startEditArea(area: SensitiveArea) {
  closeAreaMenu();
  editingAreaId.value = area.id;
  editRadiusTouched.value = false;
  editForm.value = {
    name: area.name,
    areaType: area.areaType,
    radiusM: area.radiusM,
    stayThresholdMin: area.stayThresholdMin,
    evidence: area.evidence,
  };
  // 编辑态同样要选中并定位：改半径/坐标时必须在地图上看到这个点和它的圈
  // （选中还会自动放开来源/待确认筛选，避免点位被过滤掉看不见）
  assetMapState.selectedAreaId = area.id;
  requestMapFlyTo(area.lat, area.lng, 12);
}

function cancelEdit() {
  editingAreaId.value = '';
}

function applyEditRadius(value: number) {
  editForm.value.radiusM = value;
  editRadiusTouched.value = true;
}

function saveEdit() {
  const area = editingArea.value;
  if (!area) return;
  const name = editForm.value.name.trim();
  if (!name) {
    ElMessage.warning('地点名称不能为空');
    return;
  }
  if (editForm.value.radiusM < 50 || editForm.value.radiusM > 20000) {
    ElMessage.warning('半径需在 50–20000 米之间');
    return;
  }
  updateSensitiveArea(area.id, {
    name,
    areaType: editForm.value.areaType,
    radiusM: editForm.value.radiusM,
    stayThresholdMin: editForm.value.stayThresholdMin,
    evidence: editForm.value.evidence.trim(),
  });
  editingAreaId.value = '';
  ElMessage.success(`已保存「${name}」的修改`);
}

async function handleDeleteArea(area: SensitiveArea) {
  closeAreaMenu();
  try {
    await ElMessageBox.confirm(
      `将彻底删除「${area.name}」，删除后不可恢复。若只是暂时不想收到该点位报警，建议改用「忽略」。`,
      '彻底删除敏感区域',
      { type: 'warning', confirmButtonText: '彻底删除', cancelButtonText: '取消' },
    );
  } catch {
    return;
  }
  if (assetMapState.selectedAreaId === area.id) assetMapState.selectedAreaId = '';
  if (assetMapState.hoverAreaId === area.id) assetMapState.hoverAreaId = '';
  if (editingAreaId.value === area.id) editingAreaId.value = '';
  deleteSensitiveArea(area.id);
  // 删除后当前页可能越界，回退到最后一页
  const maxPage = Math.max(1, Math.ceil(visibleAreas.value.length / LIST_PAGE_SIZE));
  if (listPage.value > maxPage) listPage.value = maxPage;
  ElMessage.success(`已彻底删除「${area.name}」`);
}

function confirmFromMenu(area: SensitiveArea) {
  closeAreaMenu();
  confirmArea(area);
}

function ignoreFromMenu(area: SensitiveArea) {
  closeAreaMenu();
  ignoreArea(area);
}

function toggleOnlyPending() {
  onlyPending.value = !onlyPending.value;
}

// 筛选变化：回到第 1 页、清选中、地图按新的可见点位重绘并自适应视野
// 例外：由检索跳转触发的筛选重置要保留选中，否则跳过去反而什么都选不中
watch([sourceFilter, onlyPending], () => {
  listPage.value = 1;
  if (keepSelectionOnFilterReset) {
    keepSelectionOnFilterReset = false;
  } else {
    assetMapState.selectedAreaId = '';
    assetMapState.hoverAreaId = '';
  }
  if (!isLineMode.value) {
    map?.closePopup();
    drawSensitiveMode();
    fitCurrentBounds();
  }
});

// 点位数据变化（对话框新录入 / 确认 / 忽略 / 编辑 / 删除）→ 重绘地图
// 线路模式现在也会铺敏感点位并做关联高亮，所以两种模式都要重绘
watch(
  () =>
    sensitiveAreaState.areas
      .map((area) => `${area.id}:${area.status}:${area.lat}:${area.lng}:${area.radiusM}:${area.areaType}:${area.name}`)
      .join('|'),
  () => {
    redraw();
  },
);

// ===== 抽屉详情 =====

const drawerOpen = ref(false);
const trendChartRef = ref<HTMLDivElement | null>(null);
let trendChart: echarts.ECharts | null = null;

const selectedLine = computed<AggLine | null>(
  () => currentLines.value.find((line) => line.id === assetMapState.selectedLineId) ?? null,
);

const drawerStats = computed(() => {
  const line = selectedLine.value;
  if (!line) return null;
  const trend = line.monthlyTrend;
  const last = trend[trend.length - 1] ?? 0;
  const prev = trend[trend.length - 2] ?? 0;
  // 环比上月：给趋势图之外的一个精确读数（涨红跌绿，沿用国内习惯）
  const mom = prev > 0 ? (last - prev) / prev : 0;
  const peakIdx = trend.indexOf(Math.max(...trend));
  return {
    momUp: mom >= 0,
    momLabel: `${mom >= 0 ? '▲' : '▼'} ${Math.abs(mom * 100).toFixed(1)}%`,
    peakLabel: MONTH_LABELS[peakIdx],
    peakValue: trend[peakIdx],
  };
});

const selectedLineSensitive = computed(() => {
  const line = selectedLine.value;
  if (!line) return null;
  return lineSensitiveMap.value.get(line.id) ?? null;
});

function renderTrendChart() {
  if (!trendChartRef.value) return;
  if (!trendChart) trendChart = echarts.init(trendChartRef.value);
  const line = selectedLine.value;
  if (!line) return;
  trendChart.setOption({
    grid: { left: 8, right: 10, top: 18, bottom: 4, containLabel: true },
    tooltip: {
      trigger: 'axis',
      backgroundColor: 'rgba(255,255,255,0.96)',
      borderColor: '#e2e8f0',
      textStyle: { color: '#0f172a', fontSize: 11 },
      formatter: (params: any) => {
        const p = Array.isArray(params) ? params[0] : params;
        return `${p.name}<br/>发单量：<b>${Number(p.value).toLocaleString()}</b> 单`;
      },
    },
    xAxis: {
      type: 'category',
      data: MONTH_LABELS,
      axisLine: { lineStyle: { color: '#e2e8f0' } },
      axisTick: { show: false },
      // 抽屉宽度 340，12 个月标签排不下：隔一个显示，避免 echarts 自动隐藏导致不可预期
      axisLabel: { color: '#94a3b8', fontSize: 9, interval: 1 },
    },
    yAxis: {
      type: 'value',
      splitLine: { lineStyle: { color: '#f1f5f9' } },
      axisLabel: { color: '#94a3b8', fontSize: 10, formatter: (v: number) => formatNumber(v) },
    },
    series: [{
      type: 'line',
      data: line.monthlyTrend,
      smooth: true,
      symbol: 'circle',
      symbolSize: 4,
      showSymbol: false,
      lineStyle: { color: '#3b82f6', width: 2 },
      itemStyle: { color: '#3b82f6' },
      areaStyle: {
        color: {
          type: 'linear', x: 0, y: 0, x2: 0, y2: 1,
          colorStops: [
            { offset: 0, color: 'rgba(59,130,246,0.18)' },
            { offset: 1, color: 'rgba(59,130,246,0.02)' },
          ],
        },
      },
    }],
  }, true);
  trendChart.resize();
}

watch(() => assetMapState.selectedLineId, (id) => {
  const exists = currentLines.value.some((line) => line.id === id);
  if (id && exists && !isTop20.value) {
    drawerOpen.value = true;
    nextTick(() => renderTrendChart());
  } else {
    drawerOpen.value = false;
  }
});

function closeDrawer() {
  drawerOpen.value = false;
  assetMapState.selectedLineId = '';
}
</script>

<template>
  <div class="relative mb-5 flex h-[600px] gap-4">
    <!-- 菜单打开时的点击遮罩（点空白关闭） -->
    <div v-if="areaMenuId" class="fixed inset-0 z-[550]" @click="closeAreaMenu"></div>

    <!-- 左：地图（与右栏同高，随页面滚动，不吸顶） -->
    <div class="relative min-w-0 flex-1">
      <div ref="mapRef" class="platform-map absolute inset-0 overflow-hidden rounded-xl border border-[#e4e4e0] bg-[#f3f3ef]"></div>
      <div class="pointer-events-none absolute inset-0 rounded-xl" style="box-shadow: inset 0 0 0 1px rgba(255,255,255,.55), inset 0 1px 0 rgba(255,255,255,.6), inset 0 -12px 24px rgba(15,23,42,.04), 0 1px 2px rgba(15,23,42,.04);"></div>

      <!-- 地图右上角工具区：模式切换 + 底图切换（检索已移到右栏列表上方）
           抽屉宽度已收到与右栏同宽(340px)，不会再压进地图，右上角可安全放置 -->
      <div class="absolute right-3 top-3 z-[520] flex flex-col items-end gap-2">
        <!-- 模式切换：仅「路线」分区显示省/市/县；总览与 POI 由二级导航直接决定 -->
        <div v-if="visibleModeTabs.length > 0" class="flex items-center gap-1 rounded-lg border border-white/60 bg-white/85 p-1 shadow-sm backdrop-blur-md">
          <button
            v-for="tab in visibleModeTabs"
            :key="tab.id"
            type="button"
            class="rounded-md px-2.5 py-1 text-[11px] font-medium transition"
            :class="assetMapState.mode === tab.id ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-[#f7f7f5] hover:text-slate-900'"
            @click="switchMode(tab.id)"
          >
            {{ tab.label }}
          </button>
        </div>

        <!-- 底图切换：标准图 / 卫星图 -->
        <div class="flex items-center gap-0.5 rounded-lg border border-white/70 bg-white/92 p-0.5 shadow-sm backdrop-blur-md">
          <button
            v-for="option in BASE_MAP_OPTIONS"
            :key="option.id"
            type="button"
            class="rounded px-2 py-0.5 text-[11px] font-medium transition"
            :class="baseStyle === option.id ? 'bg-slate-900 text-white' : 'text-slate-500 hover:text-slate-800'"
            @click="switchBaseStyle(option.id)"
          >
            {{ option.label }}
          </button>
        </div>
      </div>

      <!-- 图例：线路模式 -->
      <div v-if="isLineMode" class="pointer-events-none absolute left-3 top-3 z-[500] flex flex-col gap-1.5 rounded-lg border border-white/60 bg-white/85 px-3 py-2 shadow-sm backdrop-blur-md">
        <p class="text-[10px] font-semibold uppercase tracking-wider text-slate-400">线路量级</p>
        <div class="flex items-center gap-1.5">
          <span class="h-[3.5px] w-5 rounded-full bg-[#dc2626]"></span>
          <span class="text-[11px] text-slate-600">高频</span>
        </div>
        <div class="flex items-center gap-1.5">
          <span class="h-[2.5px] w-5 rounded-full bg-[#8b5cf6]"></span>
          <span class="text-[11px] text-slate-600">中频</span>
        </div>
        <div class="flex items-center gap-1.5">
          <span class="h-[1.5px] w-5 rounded-full bg-[#3b82f6]"></span>
          <span class="text-[11px] text-slate-600">低频</span>
        </div>
        <div v-if="!isTop20" class="mt-1 border-t border-slate-200/70 pt-1.5">
          <p class="text-[10px] font-semibold uppercase tracking-wider text-slate-400">敏感区域</p>
          <div class="mt-1 flex items-center gap-1.5">
            <span class="h-1.5 w-1.5 rounded-full bg-[#64748b]/60"></span>
            <span class="text-[11px] text-slate-600">全部点位（打底）</span>
          </div>
          <div class="mt-1 flex items-center gap-1.5">
            <span class="h-2.5 w-2.5 rounded-full border border-white bg-[#dc2626]"></span>
            <span class="text-[11px] text-slate-600">选中线路途经命中</span>
          </div>
        </div>
      </div>

      <!-- 图例：敏感区域模式 -->
      <div v-else class="pointer-events-none absolute left-3 top-3 z-[500] flex flex-col gap-1.5 rounded-lg border border-white/60 bg-white/85 px-3 py-2 shadow-sm backdrop-blur-md">
        <p class="text-[10px] font-semibold uppercase tracking-wider text-slate-400">敏感区域</p>
        <div class="flex items-center gap-1.5">
          <span class="h-2.5 w-2.5 rounded-full border border-white bg-[#dc2626]"></span>
          <span class="text-[11px] text-slate-600">人工发现</span>
        </div>
        <div class="flex items-center gap-1.5">
          <span class="h-2.5 w-2.5 rounded-full border border-white bg-[#7c3aed]"></span>
          <span class="text-[11px] text-slate-600">AI识别 · 已生效</span>
        </div>
        <div class="flex items-center gap-1.5">
          <span class="h-2.5 w-2.5 rounded-full border border-[#f59e0b] bg-[#f59e0b]/45"></span>
          <span class="text-[11px] text-slate-600">AI识别 · 待确认</span>
        </div>
        <div class="flex items-center gap-1.5">
          <span class="h-3 w-3 rounded-full border border-dashed border-slate-400"></span>
          <span class="text-[11px] text-slate-600">敏感半径（选中显示）</span>
        </div>
      </div>

      <!-- 底部说明 -->
      <div class="pointer-events-none absolute bottom-3 left-3 z-[500] max-w-[70%] rounded-lg border border-white/60 bg-white/85 px-3 py-1.5 shadow-sm backdrop-blur-md">
        <p class="text-[11px] text-slate-600">{{ modeDescription }}</p>
      </div>
    </div>

    <!-- 右：联动列表（随模式切换，列表自身可滚动） -->
    <div class="flex w-[340px] shrink-0 flex-col overflow-hidden rounded-xl border border-[#e4e4e0] bg-white">
      <!-- 详情态：完整覆盖右栏（含头部），与列表同尺寸 -->
      <SensitiveAreaDetailPanel
        v-if="detailArea"
        :area="detailArea"
        :line-refs="detailLineRefs"
        class="min-h-0 flex-1"
        @back="closeAreaDetail"
        @edit="editFromDetail"
        @deleted="closeAreaDetail"
      />

      <template v-else>
      <div class="border-b border-[#eeeeec] px-4 py-2.5">
        <div class="flex items-center justify-between gap-2">
          <p class="min-w-0 flex-1 truncate text-xs font-semibold text-slate-900">{{ panelTitle }}</p>
          <!-- 敏感区域：录入入口（复用对话框的录入链路，不再造第二套 UI） -->
          <button
            v-if="assetMapState.mode === 'sensitive'"
            type="button"
            class="inline-flex shrink-0 items-center gap-1 rounded-md bg-slate-900 px-2 py-1 text-[11px] font-medium text-white transition hover:bg-slate-800"
            title="弹窗录入：粘贴或输入点位信息，自动识别后核对入库"
            @click="intakeDialogVisible = true"
          >
            <svg width="10" height="10" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M6 1.5v9M1.5 6h9" /></svg>
            录入点位
          </button>
        </div>
        <p class="mt-1 text-[11px] text-slate-400">
          {{ assetMapState.mode === 'sensitive' ? '点击列表项地图定位并呈现敏感半径，再次点击取消选中' : assetMapState.mode === 'top20' ? '悬停高亮地图飞线' : '悬停高亮飞线，点击查看发单趋势' }}
        </p>

        <!-- 检索：路线 / 敏感区域点位 / 地点定位（总览 Top20 不提供检索） -->
        <div v-if="!isTop20" class="mt-2">
          <MapSearchBox />
        </div>

        <!-- 敏感区域：来源筛选 -->
        <div v-if="assetMapState.mode === 'sensitive'" class="mt-2 flex items-center justify-between gap-2">
          <div class="flex items-center gap-0.5 rounded-md bg-[#f2f2ef] p-0.5">
            <button
              v-for="filter in SOURCE_FILTERS"
              :key="filter.id"
              type="button"
              class="rounded px-2 py-0.5 text-[10px] font-medium transition"
              :class="sourceFilter === filter.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'"
              @click="switchSourceFilter(filter.id)"
            >
              {{ filter.label }}
            </button>
          </div>
          <button
            type="button"
            class="shrink-0 rounded-md border px-2 py-0.5 text-[10px] font-medium transition"
            :class="onlyPending ? 'border-amber-300 bg-amber-50 text-amber-700' : 'border-[#e3e3df] bg-white text-slate-500 hover:text-slate-800'"
            @click="toggleOnlyPending"
          >
            只看待确认{{ pendingAiAreas.length ? ` (${pendingAiAreas.length})` : '' }}
          </button>
        </div>
      </div>

      <!-- AI识别待确认：批量操作条 -->
      <div
        v-if="assetMapState.mode === 'sensitive' && pendingAiAreas.length > 0"
        class="flex items-center justify-between gap-2 border-b border-[#f0e2c4] bg-amber-50/80 px-4 py-2"
      >
        <p class="text-[11px] text-amber-800">
          <b>{{ pendingAiAreas.length }}</b> 个 AI识别点位待确认
        </p>
        <div class="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            class="rounded-md bg-slate-900 px-2 py-1 text-[10px] font-medium text-white transition hover:bg-slate-800"
            @click="handleConfirmAllPending"
          >
            全部确认
          </button>
          <button
            type="button"
            class="rounded-md border border-[#e3e3df] bg-white px-2 py-1 text-[10px] font-medium text-slate-600 transition hover:bg-[#f2f2ef] hover:text-slate-900"
            @click="handleIgnoreAllPending"
          >
            全部忽略
          </button>
        </div>
      </div>

      <div class="min-h-0 flex-1 overflow-y-auto p-2">
        <!-- Top20 列表 -->
        <template v-if="assetMapState.mode === 'top20'">
          <div
            v-for="(line, idx) in pagedTop20"
            :key="line.id"
            class="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-3 py-2.5 transition"
            :class="assetMapState.hoverLineId === line.id ? 'bg-blue-50' : 'hover:bg-[#f7f7f5]'"
            @mouseenter="hoverTop20Line(line)"
            @mouseleave="hoverTop20Line(null)"
            @click="clickTop20Line(line)"
          >
            <div class="flex min-w-0 items-center gap-2.5">
              <span
                class="flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-[10px] font-semibold"
                :class="pageStart + idx < 3 ? 'bg-slate-900 text-white' : 'bg-[#f0f0ed] text-slate-500'"
              >{{ pageStart + idx + 1 }}</span>
              <div class="min-w-0">
                <p class="truncate text-[13px] font-medium text-slate-900">{{ line.from }} → {{ line.to }}</p>
                <p class="mt-0.5 text-[11px] text-slate-400">承运车辆 {{ line.carrierVehicleCount.toLocaleString() }} 辆</p>
                <p v-if="sensitiveBrief(line)" class="mt-0.5 text-[11px]">
                  <span class="font-medium text-red-600">敏感停靠 {{ sensitiveBrief(line)?.waybills.toLocaleString() }} 单</span>
                  <span class="text-slate-400"> · {{ sensitiveBrief(line)?.areaCount }} 个点位</span>
                </p>
              </div>
            </div>
            <span class="shrink-0 text-xs font-semibold text-slate-700">{{ formatNumber(line.waybillCount) }} 单</span>
          </div>
        </template>

        <!-- 聚合线路列表（省/市/县） -->
        <template v-else-if="assetMapState.mode !== 'sensitive'">
          <div
            v-for="(line, idx) in pagedAggLines"
            :key="line.id"
            class="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-3 py-2.5 transition"
            :class="assetMapState.selectedLineId === line.id ? 'bg-violet-50' : 'hover:bg-[#f7f7f5]'"
            @mouseenter="hoverAggLine(line)"
            @mouseleave="hoverAggLine(null)"
            @click="selectAggLine(line)"
          >
            <div class="flex min-w-0 items-center gap-2.5">
              <span
                class="flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-[10px] font-semibold"
                :class="pageStart + idx < 3 ? 'bg-violet-600 text-white' : 'bg-[#f0f0ed] text-slate-500'"
              >{{ pageStart + idx + 1 }}</span>
              <div class="min-w-0">
                <p class="truncate text-[13px] font-medium text-slate-900">{{ line.from }} → {{ line.to }}</p>
                <p class="mt-0.5 text-[11px] text-slate-400">承运车辆 {{ line.carrierVehicleCount.toLocaleString() }} 辆</p>
                <p v-if="sensitiveBrief(line)" class="mt-0.5 text-[11px]">
                  <span class="font-medium text-red-600">敏感停靠 {{ sensitiveBrief(line)?.waybills.toLocaleString() }} 单</span>
                  <span class="text-slate-400"> · {{ sensitiveBrief(line)?.areaCount }} 个点位</span>
                </p>
              </div>
            </div>
            <span class="shrink-0 text-xs font-semibold text-slate-700">{{ formatNumber(line.waybillCount) }} 单</span>
          </div>
        </template>

        <!-- 敏感区域列表 -->
        <template v-else>
          <!-- 编辑态：右栏切换为编辑面板 -->
          <div v-if="editingArea" class="rounded-lg border border-[#e3e3df] bg-white p-3">
            <div class="mb-2.5 flex items-center justify-between gap-2">
              <p class="text-xs font-semibold text-slate-900">编辑敏感区域</p>
              <span
                class="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold"
                :class="editingArea.source === 'ai' ? 'bg-violet-50 text-violet-700' : 'bg-red-50 text-red-700'"
              >{{ AREA_SOURCE_LABEL[editingArea.source] }}</span>
            </div>

            <label class="mb-1 block text-[11px] font-medium text-slate-500">地点名称</label>
            <input
              v-model="editForm.name"
              type="text"
              class="h-8 w-full rounded border border-[#deded9] bg-[#fbfbfa] px-2.5 text-xs text-slate-900 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
            />

            <label class="mt-2.5 mb-1 block text-[11px] font-medium text-slate-500">
              敏感半径（米）<span class="ml-1 text-slate-400">当前 {{ formatRadius(editForm.radiusM) }}</span>
            </label>
            <div class="flex items-center gap-1.5">
              <input
                v-model.number="editForm.radiusM"
                type="number"
                min="50"
                max="20000"
                step="50"
                class="h-8 w-[84px] shrink-0 rounded border border-[#deded9] bg-[#fbfbfa] px-2 text-xs text-slate-900 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
                @input="editRadiusTouched = true"
              />
              <div class="flex flex-wrap gap-1">
                <button
                  v-for="preset in RADIUS_PRESETS"
                  :key="preset"
                  type="button"
                  class="rounded border px-1.5 py-0.5 text-[10px] transition"
                  :class="editForm.radiusM === preset ? 'border-blue-300 bg-blue-50 text-blue-700' : 'border-[#e3e3df] bg-white text-slate-500 hover:text-slate-800'"
                  @click="applyEditRadius(preset)"
                >
                  {{ formatRadius(preset) }}
                </button>
              </div>
            </div>

            <label class="mt-2.5 mb-1 block text-[11px] font-medium text-slate-500">停留阈值（分钟，0 = 不适用）</label>
            <input
              v-model.number="editForm.stayThresholdMin"
              type="number"
              min="0"
              max="600"
              step="5"
              class="h-8 w-[120px] rounded border border-[#deded9] bg-[#fbfbfa] px-2.5 text-xs text-slate-900 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
            />

            <label class="mt-2.5 mb-1 block text-[11px] font-medium text-slate-500">备注</label>
            <input
              v-model="editForm.evidence"
              type="text"
              class="h-8 w-full rounded border border-[#deded9] bg-[#fbfbfa] px-2.5 text-xs text-slate-900 outline-none placeholder:text-slate-400 focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
              placeholder="如：重点区域 / 30 天内 5 辆车 12 次异常停靠"
            />

            <p class="mt-2 text-[10px] leading-4 text-slate-400">
              坐标 {{ editingArea.lng.toFixed(6) }}, {{ editingArea.lat.toFixed(6) }} · {{ editingArea.region }}<br />
              改坐标请用对话框「批量导入敏感点位」的地图选点，避免手输错位。
            </p>

            <div class="mt-3 flex items-center justify-between gap-2">
              <button
                type="button"
                class="text-[11px] text-red-600 transition hover:text-red-700"
                @click="handleDeleteArea(editingArea)"
              >
                彻底删除
              </button>
              <div class="flex items-center gap-2">
                <button
                  type="button"
                  class="h-8 rounded border border-[#deded9] bg-white px-3 text-xs font-medium text-slate-600 transition hover:bg-[#f0f0ed]"
                  @click="cancelEdit"
                >
                  取消
                </button>
                <button
                  type="button"
                  class="h-8 rounded bg-slate-900 px-3.5 text-xs font-medium text-white transition hover:bg-slate-800"
                  @click="saveEdit"
                >
                  保存
                </button>
              </div>
            </div>
          </div>

          <template v-if="!editingArea">
          <div
            v-for="area in pagedAreas"
            :key="area.id"
            class="relative cursor-pointer rounded-lg border px-3 py-2.5 transition"
            :class="[
              assetMapState.selectedAreaId === area.id
                ? 'border-slate-300 bg-[#f7f7f5]'
                : isPendingArea(area)
                  ? 'border-amber-200 bg-amber-50/40 hover:border-amber-300'
                  : 'border-transparent hover:bg-[#f7f7f5]',
            ]"
            @click="selectArea(area)"
            @mouseenter="hoverArea(area.id)"
            @mouseleave="unhoverArea()"
          >
            <div class="flex items-start justify-between gap-2">
              <p class="min-w-0 flex-1 truncate text-[13px] font-medium text-slate-900">{{ area.name }}</p>
              <div class="flex shrink-0 items-center gap-1">
                <span
                  class="rounded px-1.5 py-0.5 text-[10px] font-semibold"
                  :class="area.source === 'ai' ? 'bg-violet-50 text-violet-700' : 'bg-red-50 text-red-700'"
                >{{ AREA_SOURCE_LABEL[area.source] }}</span>
                <!-- 待确认紧跟来源标签：状态靠标签表达，底部整行留给指标与操作 -->
                <span
                  v-if="isPendingArea(area)"
                  class="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700"
                >{{ AREA_STATUS_LABEL[area.status] }}</span>
                <!-- 更多操作 -->
                <button
                  type="button"
                  class="flex h-5 w-5 items-center justify-center rounded text-slate-400 transition hover:bg-[#ececea] hover:text-slate-700"
                  :aria-label="`更多操作：${area.name}`"
                  @click.stop="toggleAreaMenu(area.id)"
                >
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor">
                    <circle cx="5" cy="12" r="1.9" />
                    <circle cx="12" cy="12" r="1.9" />
                    <circle cx="19" cy="12" r="1.9" />
                  </svg>
                </button>
              </div>
            </div>

            <!-- 下拉菜单 -->
            <div
              v-if="areaMenuId === area.id"
              class="absolute right-2 top-8 z-[560] w-[136px] overflow-hidden rounded-md border border-[#e3e3df] bg-white py-1 shadow-[0_8px_24px_rgba(15,23,42,0.14)]"
              @click.stop
              @mouseenter.stop
            >
              <button
                type="button"
                class="flex w-full items-center px-3 py-1.5 text-left text-[11px] font-medium text-slate-800 transition hover:bg-[#f7f7f5]"
                @click="openAreaDetailFromMenu(area)"
              >
                详情（关联线路·溯源）
              </button>
              <button
                type="button"
                class="flex w-full items-center px-3 py-1.5 text-left text-[11px] text-slate-700 transition hover:bg-[#f7f7f5]"
                @click="locateArea(area)"
              >
                定位查看
              </button>
              <button
                type="button"
                class="flex w-full items-center px-3 py-1.5 text-left text-[11px] text-slate-700 transition hover:bg-[#f7f7f5]"
                @click="startEditArea(area)"
              >
                编辑
              </button>
              <template v-if="isPendingArea(area)">
                <button
                  type="button"
                  class="flex w-full items-center px-3 py-1.5 text-left text-[11px] text-slate-700 transition hover:bg-[#f7f7f5]"
                  @click="confirmFromMenu(area)"
                >
                  确认生效
                </button>
                <button
                  type="button"
                  class="flex w-full items-center px-3 py-1.5 text-left text-[11px] text-slate-700 transition hover:bg-[#f7f7f5]"
                  @click="ignoreFromMenu(area)"
                >
                  忽略
                </button>
              </template>
              <div class="my-1 h-px bg-[#eeeeec]"></div>
              <button
                type="button"
                class="flex w-full items-center px-3 py-1.5 text-left text-[11px] font-medium text-red-600 transition hover:bg-red-50"
                @click="handleDeleteArea(area)"
              >
                彻底删除
              </button>
            </div>

            <!-- 区域与半径不在列表行展示：region 与 address 内容 100% 重复（"广州·临港工业区" vs "广州临港工业区临港路43号"），
                 半径属点位属性，浮窗/详情面板/编辑面板都有 -->
            <p class="mt-0.5 truncate text-[11px] text-slate-400">{{ area.address }}</p>

            <div class="mt-1 flex items-center gap-1 text-[10px]">
              <span
                v-if="areaLineCount(area) > 0"
                class="shrink-0 rounded bg-[#fdf2f2] px-1 py-0.5 font-medium text-red-600"
              >
                途经 {{ areaLineCount(area) }} 条线路
              </span>
              <span v-else class="shrink-0 rounded bg-[#f2f2ef] px-1 py-0.5 text-slate-400">暂无市到市线路停靠</span>
              <span v-if="areaTopLine(area)" class="min-w-0 truncate text-slate-400">{{ areaTopLine(area) }}</span>
            </div>

            <div v-if="area.evidence" class="mt-1 truncate text-[10px] text-slate-400">
              备注：{{ area.evidence }}
            </div>

            <div class="mt-1.5 flex items-center gap-2">
              <!-- AI识别待确认：单条确认 / 忽略（底部左侧） -->
              <div v-if="isPendingArea(area)" class="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  class="rounded-md bg-slate-900 px-2 py-1 text-[10px] font-medium text-white transition hover:bg-slate-800"
                  @click.stop="confirmArea(area)"
                >
                  确认
                </button>
                <button
                  type="button"
                  class="rounded-md border border-[#e3e3df] bg-white px-2 py-1 text-[10px] font-medium text-slate-500 transition hover:bg-[#f2f2ef] hover:text-slate-900"
                  @click.stop="ignoreArea(area)"
                >
                  忽略
                </button>
              </div>
              <!-- 异常停靠：人工/AI、待确认/已生效 一律显示（未确认也要识别计数，只是不推送告警） -->
              <span class="ml-auto shrink-0 text-[10px] text-slate-500">
                异常停靠 <b class="font-semibold text-red-700">{{ area.discovery.waybillCount }}</b> 单
              </span>
            </div>
          </div>

          <!-- 筛选后无结果 -->
          <div v-if="pagedAreas.length === 0" class="px-3 py-10 text-center">
            <p class="text-xs text-slate-400">当前筛选条件下没有点位</p>
            <button
              type="button"
              class="mt-2 rounded-md border border-[#e3e3df] bg-white px-2.5 py-1 text-[11px] text-slate-600 transition hover:bg-[#f2f2ef]"
              @click="sourceFilter = 'all'; onlyPending = false"
            >
              重置筛选
            </button>
          </div>
          </template>
        </template>
      </div>

      <!-- 分页 -->
      <div class="flex items-center justify-between border-t border-[#eeeeec] px-4 py-2">
        <p class="text-[11px] text-slate-400">共 {{ currentListTotal }} 条</p>
        <div class="flex items-center gap-1.5">
          <button
            type="button"
            class="flex h-6 w-6 items-center justify-center rounded-md border border-[#e3e3df] text-slate-500 transition enabled:hover:bg-[#f2f2ef] enabled:hover:text-slate-900 disabled:opacity-35"
            :disabled="listPage <= 1"
            @click="prevListPage"
          >
            <svg width="10" height="10" viewBox="0 0 10 10" fill="none"><path d="M6.5 1.5L3 5l3.5 3.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </button>
          <span class="text-[11px] text-slate-500">第 {{ listPage }} / {{ listPageCount }} 页</span>
          <button
            type="button"
            class="flex h-6 w-6 items-center justify-center rounded-md border border-[#e3e3df] text-slate-500 transition enabled:hover:bg-[#f2f2ef] enabled:hover:text-slate-900 disabled:opacity-35"
            :disabled="listPage >= listPageCount"
            @click="nextListPage"
          >
            <svg width="10" height="10" viewBox="0 0 10 10" fill="none"><path d="M3.5 1.5L7 5L3.5 8.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </button>
        </div>
      </div>
      </template>
    </div>

    <!-- 录入弹窗（Teleport 到 body） -->
    <SensitiveAreaIntakeDialog v-model="intakeDialogVisible" />

    <!-- 抽屉详情（覆盖右侧列表） -->
    <transition name="agg-drawer">
      <div
        v-if="drawerOpen && selectedLine"
        class="absolute inset-y-0 right-0 z-[600] flex w-[340px] flex-col border-l border-[#e3e3df] bg-white shadow-[-12px_0_32px_rgba(15,23,42,0.08)]"
      >
        <div class="flex items-start justify-between gap-3 border-b border-[#eeeeec] px-4 py-3.5">
          <div>
            <p class="text-[15px] font-semibold text-slate-900">{{ selectedLine.from }} → {{ selectedLine.to }}</p>
            <p class="mt-0.5 text-xs text-slate-500">
              {{ DIMENSION_TABS.find((t) => t.id === dimension)?.label }} 聚合 · 统计周期近 12 个月
            </p>
          </div>
          <button
            type="button"
            class="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-400 transition hover:bg-[#f2f2ef] hover:text-slate-700"
            @click="closeDrawer"
          >
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M1 1l12 12M13 1L1 13" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>
          </button>
        </div>

        <div class="min-h-0 flex-1 overflow-y-auto px-4 py-3.5">
          <!-- KPI -->
          <div class="grid grid-cols-2 gap-3">
            <div class="rounded-lg border border-[#e3e3df] bg-[#f7f7f5] p-3">
              <p class="text-[11px] text-slate-500">运单总数</p>
              <p class="mt-1 text-lg font-semibold text-slate-900">{{ selectedLine.waybillCount.toLocaleString() }}</p>
            </div>
            <div class="rounded-lg border border-[#e3e3df] bg-[#f7f7f5] p-3">
              <p class="text-[11px] text-slate-500">承运车辆数</p>
              <p class="mt-1 text-lg font-semibold text-slate-900">{{ selectedLine.carrierVehicleCount.toLocaleString() }}</p>
            </div>
            <div class="rounded-lg border border-[#e3e3df] bg-[#f7f7f5] p-3">
              <p class="text-[11px] text-slate-500">环比上月</p>
              <p class="mt-1 text-lg font-semibold" :class="drawerStats?.momUp ? 'text-red-600' : 'text-emerald-600'">{{ drawerStats?.momLabel }}</p>
            </div>
            <div class="rounded-lg border border-[#e3e3df] bg-[#f7f7f5] p-3">
              <p class="text-[11px] text-slate-500">峰值月</p>
              <p class="mt-1 text-lg font-semibold text-slate-900">
                {{ drawerStats?.peakLabel }}
                <span class="ml-1 text-xs font-normal text-slate-500">{{ drawerStats?.peakValue.toLocaleString() }} 单</span>
              </p>
            </div>
          </div>

          <!-- 途经敏感区域停靠 -->
          <div v-if="selectedLineSensitive" class="mt-4 rounded-lg border border-[#f0dada] bg-[#fdf8f8] p-3">
            <p class="text-xs font-semibold text-slate-900">途经敏感区域停靠</p>

            <div class="mt-2 grid grid-cols-3 gap-2">
              <div class="rounded-md border border-[#f0e2e2] bg-white px-2 py-1.5">
                <p class="text-[10px] text-slate-500">异常停靠运单</p>
                <p class="mt-0.5 text-base font-semibold text-red-700">{{ selectedLineSensitive.waybills.toLocaleString() }}</p>
                <p class="text-[10px] text-slate-400">占总运单 {{ (selectedLineSensitive.waybillRatio * 100).toFixed(1) }}%</p>
              </div>
              <div class="rounded-md border border-[#f0e2e2] bg-white px-2 py-1.5">
                <p class="text-[10px] text-slate-500">涉及敏感区域</p>
                <p class="mt-0.5 text-base font-semibold text-slate-900">{{ selectedLineSensitive.areaCount }}</p>
                <p class="text-[10px] text-slate-400">占全部点位 {{ ((selectedLineSensitive.areaCount / countableAreas.length) * 100).toFixed(0) }}%</p>
              </div>
              <div class="rounded-md border border-[#f0e2e2] bg-white px-2 py-1.5">
                <p class="text-[10px] text-slate-500">涉及车辆</p>
                <p class="mt-0.5 text-base font-semibold text-slate-900">{{ selectedLineSensitive.vehicles.toLocaleString() }}</p>
                <p class="text-[10px] text-slate-400">共 {{ selectedLine.carrierVehicleCount.toLocaleString() }} 辆承运</p>
              </div>
            </div>

            <p class="mt-2.5 text-[11px] leading-5 text-slate-600">
              该线路在敏感区域累计停靠 <b class="text-red-700">{{ selectedLineSensitive.stopEvents.toLocaleString() }}</b> 次，命中点位如下（按停靠次数排序，点击定位并查看详情）：
            </p>

            <ul class="mt-1.5 max-h-[240px] space-y-1 overflow-y-auto pr-0.5">
              <li
                v-for="(item, idx) in selectedLineSensitive.stats"
                :key="item.area.id"
                class="flex cursor-pointer items-center gap-2 rounded-md border border-[#f0e2e2] bg-white px-2 py-1.5 transition hover:border-[#e6c9c9] hover:bg-[#fdf5f5]"
                :class="idx < 3 ? 'border-l-2 border-l-red-600' : ''"
                @click="focusHitArea(item)"
              >
                <div class="min-w-0 flex-1">
                  <p class="truncate text-[11px] font-medium text-slate-800" :title="item.area.name">{{ item.area.name }}</p>
                  <p class="truncate text-[10px] text-slate-400" :title="`${item.area.region} · ${item.area.address}`">
                    {{ item.area.region }} · {{ AREA_SOURCE_LABEL[item.area.source] }}
                  </p>
                </div>
                <div class="shrink-0 text-right">
                  <p class="text-[11px] font-semibold text-red-700">停靠 {{ item.stops }} 次</p>
                  <p class="text-[10px] text-slate-400">本线 {{ item.waybills }} 单</p>
                </div>
              </li>
            </ul>
          </div>

          <!-- 发单趋势 -->
          <div class="mt-4">
            <p class="mb-2 text-xs font-semibold text-slate-900">发单趋势 · 近 12 个月</p>
            <div ref="trendChartRef" class="h-[180px] w-full"></div>
          </div>
        </div>
      </div>
    </transition>
  </div>
</template>

<style lang="scss" scoped>
.agg-drawer-enter-active,
.agg-drawer-leave-active {
  transition: transform 0.22s ease, opacity 0.22s ease;
}
.agg-drawer-enter-from,
.agg-drawer-leave-to {
  transform: translateX(24px);
  opacity: 0;
}
</style>
