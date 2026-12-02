// 共享地图状态：知识库单一地图，多板块联动（响应式单例，非 pinia）
import { reactive } from 'vue';

import type { AggDimension } from './mockData';

export type MapMode = 'top20' | AggDimension | 'sensitive';

/**
 * 知识库二级导航分区。
 * 航哥 2026-12-01：运单审核已整体搬出知识库，成为左侧「项目」分组下的独立整页
 * （路由 agent-work-waybill-audit，见 views/waybillAudit.view.vue）。
 * 原 audit（旧版，带审核规则入口）与 audit2（新版）两个同名页签**一并下线**，
 * 旧版直接废弃、不再保留可达入口。类型里仍保留这两个值，是为了让
 * knowledgeBase.view.vue 里既有的 isAudit 分支不至于大面积改动（现为不可达死分支）。
 */
export type KbSection = 'overview' | 'route' | 'poi';

export const KB_SECTION_TABS: Array<{ id: KbSection; label: string }> = [
  { id: 'overview', label: '总览' },
  { id: 'route', label: '路线' },
  { id: 'poi', label: 'POI' },
];

export const MAP_MODE_TABS: Array<{ id: MapMode; label: string }> = [
  { id: 'top20', label: '总览' },
  { id: 'province', label: '省 - 省' },
  { id: 'city', label: '市 - 市' },
  { id: 'county', label: '县 - 县' },
  { id: 'sensitive', label: '敏感区域' },
];

/** 各分区里地图可用的模式 tab（总览与 POI 由二级导航直接决定，不再显示 tab） */
export const SECTION_MODE_TABS: Record<KbSection, MapMode[]> = {
  overview: [],
  route: ['province', 'city', 'county'],
  poi: [],
};

export const assetMapState = reactive({
  /** 当前二级导航分区 */
  section: 'overview' as KbSection,
  mode: 'top20' as MapMode,
  /** 路线分区当前维度（切到别的分区再回来时保留） */
  routeMode: 'province' as AggDimension,
  /** 当前选中的聚合线路（抽屉详情） */
  selectedLineId: '',
  /** 列表悬停的线路（地图高亮） */
  hoverLineId: '',
  /** 当前选中的敏感区域 */
  selectedAreaId: '',
  /** 列表悬停的敏感区域 */
  hoverAreaId: '',
  /** 列表请求地图定位（nonce 保证重复点击同一项也触发） */
  flyTo: null as { lat: number; lng: number; zoom: number; nonce: number } | null,
});

function isDimension(mode: MapMode): mode is AggDimension {
  return mode === 'province' || mode === 'city' || mode === 'county';
}

export function setMapMode(mode: MapMode) {
  assetMapState.mode = mode;
  if (isDimension(mode)) assetMapState.routeMode = mode;
}

/**
 * 切换二级导航分区
 * 分区决定地图模式：总览 → Top20，路线 → 上次用的省/市/县维度，POI → 敏感区域，运单审核 → 不改（该分区不显示地图）
 * 同时清掉跨分区无意义的选中态（线路抽屉 / 点位详情）
 */
export function setSection(section: KbSection) {
  if (assetMapState.section === section) return;
  assetMapState.section = section;
  assetMapState.selectedLineId = '';
  assetMapState.hoverLineId = '';
  assetMapState.selectedAreaId = '';
  assetMapState.hoverAreaId = '';
  if (section === 'overview') assetMapState.mode = 'top20';
  else if (section === 'route') assetMapState.mode = assetMapState.routeMode;
  else if (section === 'poi') assetMapState.mode = 'sensitive';
  // audit / audit2：地图整块隐藏，保持原 mode，切回时由 SharedAssetMap 重算尺寸
}

/** 路线分区内切换省 / 市 / 县维度 */
export function setRouteMode(dimension: AggDimension) {
  assetMapState.routeMode = dimension;
  assetMapState.mode = dimension;
}

export function requestMapFlyTo(lat: number, lng: number, zoom: number) {
  assetMapState.flyTo = { lat, lng, zoom, nonce: Date.now() + Math.random() };
}
