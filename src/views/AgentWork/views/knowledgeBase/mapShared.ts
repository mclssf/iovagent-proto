// 地图绘制共享工具：与 knowledgeBase.view.vue 现有飞线视觉语言保持一致
// （渐变弧线、中点方向箭头、运单量三档配色）
import L from 'leaflet';

export interface ArcLine {
  id: string;
  from: string;
  to: string;
  fromLat: number;
  fromLng: number;
  toLat: number;
  toLng: number;
  waybillCount: number;
  carrierVehicleCount: number;
}

export const LINE_TIER_STYLES: Record<'low' | 'mid' | 'high', { color: string; weight: number }> = {
  low: { color: '#3b82f6', weight: 1.5 },
  mid: { color: '#8b5cf6', weight: 2.5 },
  high: { color: '#dc2626', weight: 3.5 },
};

/** 动态等距分档：(max - min) / 3 为步长 */
export function getLineTierMap(lines: ArcLine[]): Record<string, { color: string; weight: number }> {
  const counts = lines.map((line) => line.waybillCount);
  const min = Math.min(...counts);
  const max = Math.max(...counts);
  const step = (max - min) / 3;
  const styles: Record<string, { color: string; weight: number }> = {};
  lines.forEach((line) => {
    let tier: 'low' | 'mid' | 'high' = 'mid';
    if (max > min) {
      if (line.waybillCount >= min + 2 * step) tier = 'high';
      else if (line.waybillCount >= min + step) tier = 'mid';
      else tier = 'low';
    }
    styles[line.id] = { ...LINE_TIER_STYLES[tier] };
  });
  return styles;
}

/**
 * 线路浮窗
 * @param sensitive 传入则追加「途经敏感区域停靠」相关行
 */
export function buildLineTooltipHtml(
  line: ArcLine,
  sensitive?: { waybills: number; areaCount: number; vehicles: number; stopEvents: number },
) {
  const sensitiveRows = sensitive
    ? `<div class="line-tooltip-row"><span>敏感区域停靠运单</span><b style="color:#dc2626">${sensitive.waybills.toLocaleString()} 单</b></div>
    <div class="line-tooltip-row"><span>涉及敏感区域</span><b>${sensitive.areaCount} 个</b></div>
    <div class="line-tooltip-row"><span>涉及车辆</span><b>${sensitive.vehicles.toLocaleString()} 辆</b></div>
    <div class="line-tooltip-row"><span>累计停靠次数</span><b>${sensitive.stopEvents.toLocaleString()} 次</b></div>`
    : '';
  return `<div class="line-tooltip-content">
    <div class="line-tooltip-title">${line.from} → ${line.to}</div>
    <div class="line-tooltip-row"><span>运单数</span><b>${line.waybillCount.toLocaleString()} 单</b></div>
    <div class="line-tooltip-row"><span>承运车辆数</span><b>${line.carrierVehicleCount.toLocaleString()} 辆</b></div>
    ${sensitiveRows}
  </div>`;
}

/** 精致箭头：实心三角，与线同色，白边加粗 */
export function createArrowIcon(color: string) {
  const svg = encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="12" viewBox="0 0 16 12"><path d="M1 6 L13 2 L11 6 L13 10 Z" fill="${color}" stroke="#ffffff" stroke-width="1.5" stroke-linejoin="round"/></svg>`,
  );
  return L.divIcon({
    className: 'leaflet-arrow-icon',
    html: `<img src="data:image/svg+xml,${svg}" style="width:16px;height:12px;display:block;" />`,
    iconSize: [16, 12],
    iconAnchor: [8, 6],
  });
}

/** 二次贝塞尔弧线（直飞一步） */
export function buildArcPoints(
  fromLat: number,
  fromLng: number,
  toLat: number,
  toLng: number,
  segments = 64,
): L.LatLngExpression[] {
  const midLat = (fromLat + toLat) / 2;
  const midLng = (fromLng + toLng) / 2;
  const dx = toLng - fromLng;
  const dy = toLat - fromLat;
  const dist = Math.sqrt(dx * dx + dy * dy) || 1;
  const bulge = dist * 0.18;
  const ctrlLat = midLat + (-dy / dist) * bulge;
  const ctrlLng = midLng + (dx / dist) * bulge;
  const points: L.LatLngExpression[] = [];
  for (let i = 0; i <= segments; i += 1) {
    const t = i / segments;
    const a = (1 - t) ** 2;
    const b = 2 * (1 - t) * t;
    const c = t * t;
    points.push([a * fromLat + b * ctrlLat + c * toLat, a * fromLng + b * ctrlLng + c * toLng]);
  }
  return points;
}

export function fitBoundsToLines(map: L.Map, lines: ArcLine[]) {
  if (lines.length === 0) return;
  if (lines.length === 1) {
    const only = lines[0]!;
    map.setView([(only.fromLat + only.toLat) / 2, (only.fromLng + only.toLng) / 2], 8);
    return;
  }
  const bounds = L.latLngBounds(
    lines.flatMap((line) => [
      [line.fromLat, line.fromLng] as [number, number],
      [line.toLat, line.toLng] as [number, number],
    ]),
  );
  map.fitBounds(bounds, { padding: [48, 48] });
}

export function initBaseMap(el: HTMLElement, center: [number, number], zoom: number): L.Map {
  const map = L.map(el, {
    attributionControl: false,
    center,
    zoom,
    zoomControl: false,
    zoomSnap: 0.5,
    zoomDelta: 0.5,
    wheelPxPerZoomLevel: 90,
    fadeAnimation: true,
    zoomAnimation: true,
    markerZoomAnimation: true,
  });
  L.control.zoom({ position: 'bottomright' }).addTo(map);
  applyBaseMapStyle(map, 'standard');
  return map;
}

/** 底图样式：标准路网图 / 卫星影像图 */
export type BaseMapStyle = 'standard' | 'satellite';

export const BASE_MAP_OPTIONS: Array<{ id: BaseMapStyle; label: string }> = [
  { id: 'standard', label: '标准图' },
  { id: 'satellite', label: '卫星图' },
];

/**
 * 底图瓦片配置（原型阶段使用高德栅格，GCJ-02 坐标系，与 WGS-84 业务数据存在偏移，仅作演示）
 * 卫星图 = 影像(style=6, JPEG) + 透明路网注记(style=8, RGBA PNG) 两层叠加
 */
const BASE_LAYERS: Record<BaseMapStyle, Array<{ url: string; filtered?: boolean }>> = {
  standard: [
    { url: 'https://webrd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}', filtered: true },
  ],
  satellite: [
    { url: 'https://webst0{s}.is.autonavi.com/appmaptile?style=6&x={x}&y={y}&z={z}' },
    { url: 'https://webst0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}' },
  ],
};

const BASE_LAYER_FLAG = '__kbBaseLayer';

/** 切换底图：先摘掉旧底图层（只摘自己打的标记层，不动飞线/点位），再挂新的 */
export function applyBaseMapStyle(map: L.Map, style: BaseMapStyle) {
  const stale: L.Layer[] = [];
  map.eachLayer((layer) => {
    if ((layer as unknown as Record<string, unknown>)[BASE_LAYER_FLAG]) stale.push(layer);
  });
  stale.forEach((layer) => map.removeLayer(layer));

  BASE_LAYERS[style].forEach((config, index) => {
    const tile = L.tileLayer(config.url, {
      maxZoom: 19,
      subdomains: '1234',
      className: config.filtered ? 'platform-map-tiles' : undefined,
      zIndex: index + 1,
    }).addTo(map);
    (tile as unknown as Record<string, unknown>)[BASE_LAYER_FLAG] = true;
    if (config.filtered) tile.on('load', () => tile.getContainer()?.classList.add('tiles-loaded'));
  });
}

export const MAP_LAYER_STYLES = `
.line-tooltip{background:rgba(255,255,255,.96);border:1px solid rgba(226,232,240,.9);border-radius:10px;box-shadow:0 10px 28px rgba(15,23,42,.18),0 2px 6px rgba(15,23,42,.06);padding:10px 12px;color:#0f172a;backdrop-filter:blur(8px)}
.line-tooltip::before{display:none}
.line-tooltip-content{min-width:168px}
.line-tooltip-title{font-size:12px;font-weight:600;color:#0f172a;margin-bottom:6px;padding-bottom:6px;border-bottom:1px solid #f1f5f9}
.line-tooltip-row{display:flex;align-items:center;justify-content:space-between;gap:16px;font-size:11px;line-height:20px}
.line-tooltip-row span{color:#64748b}
.line-tooltip-row b{font-weight:600;color:#0f172a}
`;
