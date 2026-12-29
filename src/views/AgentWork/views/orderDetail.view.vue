<script lang="ts" setup>
import WorkspaceHeadingIcon from '../component/workspaceHeadingIcon.vue';
import TripFields from '../waste/TripFields.vue';
import InsightPanel from '../insight/Panel.vue';
import InsightLayer from '../insight/InsightLayer.vue';
import { useInsight } from '../insight/useInsight';
import { active } from '../insight/model';
import { caseId, caseEvidence, loadPoint, rawSections, receiver } from '../insight/sample';
import { useWaste } from '@/pinia/solidWaste';
import { origin } from '../waste/records';
import { useAgentWorkNav } from '../useAgentWorkNav';
import type { TimelineEvent } from '../interface';

import { Icon } from '@packages/icon';
import { ElSwitch } from 'element-plus';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { useRoute } from 'vue-router';
import { usePhase1 } from '@/pinia/phase1';
import MonitoringOrderPanel from '@/views/Phase1/MonitoringOrderPanel.vue';
import { dateText } from '@/views/Phase1/catalog';

import { agentWorkData } from '@/pinia/agentWork';
import { convertGpsCoordinates, loadAMap, searchDrivingRoute, type AMapCoordinate } from '@/utils/amap';

import { strokeIconPaths } from '../strokeIconPaths';
import { badgeToneClass } from '../utils';
import { detailEventConclusion, detailEventDuration, detailEventSupplement, detailRiskTone } from '../orderDetailPresentation';
import { evidenceEnterpriseName } from '../waybillEvidence';
import { mountTransportMapWatermark } from '../transportMapWatermark';

const store = agentWorkData();
const route = useRoute();
const monitoring = usePhase1();
const valid = ref(false);
function resolveOrder() {
  const { projectId, orderId } = route.query;
  const project = store.projects.find(item => item.id === projectId);
  if (projectId && !project) return;
  if (project && store.currentProjectId !== project.id) store.switchProject(project);
  const record = store.currentProjectOrders.find(item => item.id === (orderId || store.selectedOrder.id));
  if (record) {
    store.setSelectedOrder(record);
    valid.value = true;
  }
}
resolveOrder();
const monitoredOrder = monitoring.orders.find(item => item.projectId === store.currentProjectId && item.id === store.selectedOrder.id);
const { goPage } = useAgentWorkNav();
const waste = useWaste();
const trip = store.currentProject.solidWaste ? waste.byId.get(store.selectedOrder.id) : undefined;
const archived = store.currentProject.solidWaste && store.selectedOrder.id === caseId;
const stopPoint = trip?.stop?.position;
const monitoredEvents = monitoring.events.filter(item => item.projectId === store.currentProjectId && item.orderId === monitoredOrder?.id && item.occurredAt <= monitoring.now);
const positionedEvents = monitoredEvents.filter(event => event.target || event.position);
const scopedTrack = (monitoredOrder?.actualTrack || []).filter(p => p.at >= (monitoredOrder.enteredAt ?? monitoredOrder.createdAt)
  && p.at <= Math.min(monitoring.now, monitoredOrder.completedAt ?? monitoring.now)).sort((a,b) => a.at - b.at);
const latestTrack = scopedTrack[scopedTrack.length - 1];
const mapRef = ref<HTMLDivElement | null>(null);
const routeDistance = ref('--');
const routeDuration = ref('--');
const watermarkEnabled = ref(false);
const selectedEventId = ref<number | null>(stopPoint ? 3 : null);
const expandedEvents = ref<number[]>([]);
const order = computed(() => store.currentDetailOrder);
const scope = { tenant: evidenceEnterpriseName(), project: store.currentProjectId, order: store.selectedOrder.id };
const projected = ref<Record<string, AMapCoordinate>>({});
const insight = useInsight(() => ({
  scope, order: order.value, archived, trip, monitored: monitoredOrder, events: monitoredEvents,
  now: trip || archived ? waste.now : monitoring.now, places: trip ? waste.places : [],
  review: trip && waste.reviews[trip.id], coordinates: projected.value,
}));
const canvas = shallowRef<AMap.Map>();
let lastView: { center: AMap.LngLat; zoom: number } | undefined;
function toggleInsight() {
  const open = !insight.view.open;
  insight.view.open = open;
  if (open) {
    lastView = canvas.value ? { center: canvas.value.getCenter(), zoom: canvas.value.getZoom() } : undefined;
    mapInstance?.clearInfoWindow();
  } else if (lastView && mapInstance) {
    mapInstance.setZoomAndCenter(lastView.zoom, lastView.center, true);
  } else {
    fitMap();
  }
}
const summaryFields = computed(() => [
  { label: '车牌', value: order.value.plate },
  { label: '司机', value: order.value.driver },
  { label: '承运商', value: order.value.carrier, wide: true },
  { label: '开始时间', value: order.value.startTime, wide: true },
]);
const mapReady = ref(false);
const mapLoading = ref(true);
const mapError = ref('');
const plannedOverlays: AMap.Polyline[] = [];
const actualOverlays: AMap.Polyline[] = [];
const fenceOverlays: AMap.Circle[] = [];

let mapInstance: AMap.Map | null = null;
let watermark: ReturnType<typeof mountTransportMapWatermark> | undefined;
let routeOverlay: AMap.Polyline | undefined;
let markerCoordinates: AMapCoordinate[] = [];
let disposed = false;
let mapResizeObserver: ResizeObserver | undefined;
let resizeFrame = 0;
const mapMarkers: { content: HTMLElement; open: () => void }[] = [];
const eventMarkerIndexes: Record<number, number> = monitoredOrder ? Object.fromEntries(monitoredEvents.flatMap((event, index) => positionedEvents.includes(event) ? [[index + 1, positionedEvents.indexOf(event) + 1]] : [])) : { 1: 0, 2: 0, 3: 1, 4: 2, 5: 3, 6: 5 };

if (archived) {
  Object.assign(eventMarkerIndexes, { 1: 0, 2: 1, 3: 2, 4: 3, 5: 5, 6: 5 });
} else if (trip) {
  for (const key of Object.keys(eventMarkerIndexes)) delete eventMarkerIndexes[Number(key)];
  eventMarkerIndexes[1] = 0;
  if (stopPoint) eventMarkerIndexes[3] = 1;
  eventMarkerIndexes[6] = stopPoint ? 2 : 1;
}

function fitMap() {
  if (!disposed && mapInstance && (routeOverlay || fenceOverlays.length)) mapInstance.setFitView([...plannedOverlays, ...actualOverlays, ...fenceOverlays], true, watermark?.padding() ?? (monitoredOrder ? [90, 130, 90, 130] : [60, 60, 60, 60]));
}

function syncWatermark() {
  watermark?.destroy();
  watermark = undefined;
  if (!mapInstance || !mapReady.value) return;
  if (watermarkEnabled.value) {
    const order = store.currentDetailOrder;
    watermark = mountTransportMapWatermark(mapInstance, {
      enterprise: evidenceEnterpriseName(), plate: order.plate, order: order.id,
      loading: { poi: mapPoints[0]!.name.replace('装货地 · ', ''), coordinate: markerCoordinates[0], time: monitoredOrder ? dateText(monitoredOrder.enteredAt) : order.startTime },
      unloading: { poi: mapPoints[mapPoints.length - 1]!.name.replace('卸货地 · ', ''), coordinate: markerCoordinates[mapPoints.length - 1], time: archived ? order.updated : monitoredOrder ? dateText(monitoredOrder.completedAt ?? monitoredOrder.arrivedAt) : '待卸货' },
      distance: routeDistance.value, period: archived ? order.startTime + ' 至 ' + order.updated : monitoredOrder ? `${dateText(monitoredOrder.enteredAt)} 至 ${monitoredOrder.completedAt ? dateText(monitoredOrder.completedAt) : '今'}` : `${order.startTime} 至今`,
    });
  }
  fitMap();
}

watch(watermarkEnabled, syncWatermark);

type GpsCoordinate = [number, number];

type MapTone = 'current' | 'end' | 'risk' | 'start' | 'stop' | 'warn';

interface MapPoint {
  coord: GpsCoordinate;
  desc: string;
  name: string;
  tone: MapTone;
}

const baseWaypoints: GpsCoordinate[] = [
  [31.2304, 121.4737],
  [30.743, 120.758],
  [29.1157, 119.6483],
  [28.455, 117.96],
  [28.6829, 115.8582],
  [27.6229, 113.8546],
  [28.2282, 112.9388],
  [23.6818, 113.056],
  [23.158, 113.48],
];

const baseFallback: GpsCoordinate[] = [
  [31.2304, 121.4737],
  [30.86, 121.05],
  [30.743, 120.758],
  [30.2741, 120.1551],
  [29.8683, 120.0748],
  [29.1157, 119.6483],
  [28.455, 117.96],
  [28.6829, 115.8582],
  [27.6229, 113.8546],
  [27.8273, 113.1338],
  [28.2282, 112.9388],
  [26.893, 112.572],
  [25.797, 113.031],
  [24.81, 113.597],
  [23.6818, 113.056],
  [23.158, 113.48],
];

const baseMapPoints: MapPoint[] = [
  {
    name: '装货地 · 上海一厂',
    coord: [31.2304, 121.4737],
    desc: '车辆进入装货地围栏，开始执行运输任务。',
    tone: 'start',
  },
  {
    name: '异常停车 · G60嘉兴服务区附近',
    coord: [30.743, 120.758],
    desc: '13:42 - 15:21，服务区附近停车 99 分钟，智能体判定为低风险合理休息。',
    tone: 'warn',
  },
  {
    name: '异常停车 · 萍乡物流园',
    coord: [27.6229, 113.8546],
    desc: '17:06 - 18:40，非目的地物流园停车 94 分钟，建议人工复核。',
    tone: 'stop',
  },
  {
    name: 'GPS轨迹高风险段',
    coord: [27.8273, 113.1338],
    desc: '沪昆高速湖南段出现轨迹断点和速度异常，外部算法输出高风险。',
    tone: 'risk',
  },
  {
    name: '当前位置 · 清远段',
    coord: [23.6818, 113.056],
    desc: '车辆已进入粤北清远段，继续向广州仓行驶。',
    tone: 'current',
  },
  {
    name: '卸货地 · 广州仓',
    coord: [23.158, 113.48],
    desc: '广州黄埔仓附近卸货地围栏。',
    tone: 'end',
  },
];

const reverse = ([lon,lat]: AMapCoordinate): GpsCoordinate => [lat,lon];
const routeWaypoints: GpsCoordinate[] = archived ? [reverse(loadPoint), reverse(receiver)] : trip ? [[origin.lat, origin.lon], [trip.receiver.lat, trip.receiver.lon]]
  : monitoredOrder ? [[monitoredOrder.origin.lat, monitoredOrder.origin.lon], [monitoredOrder.destination.lat, monitoredOrder.destination.lon]] : baseWaypoints;
const archiveEvents = caseEvidence(0).observations;
const mapPoints: MapPoint[] = archived ? [
  { name: '装货地 · 电厂A', coord: reverse(loadPoint), desc: '13:40 出厂 · 粉煤灰', tone: 'start' },
  { name: '滨水停车', coord: reverse(archiveEvents[0].path[0]), desc: '14:10–14:36 停车 26 分钟', tone: 'stop' },
  { name: '沿岸行驶', coord: reverse(archiveEvents[1].path[1]), desc: '14:40–14:42 正常经过', tone: 'risk' },
  { name: '定位中断', coord: reverse(archiveEvents[2].path[0]), desc: '15:05 最后有效定位', tone: 'risk' },
  { name: '定位恢复', coord: reverse(archiveEvents[2].path[1]), desc: '15:42 定位恢复', tone: 'risk' },
  { name: '卸货地 · 资源化接收点B', coord: reverse(receiver), desc: '16:05 到厂 · 16:32 签收', tone: 'end' },
] : trip ? [
  { name: '装货地 · ' + origin.name, coord: routeWaypoints[0], desc: trip.material + ' · ' + trip.weight.toFixed(2) + ' 吨', tone: 'start' },
  ...(stopPoint ? [{ name: trip.stop!.address, coord: [stopPoint.lat,stopPoint.lon] as GpsCoordinate, desc: store.timelineEvents.find(e=>e.id===3)?.desc || '在途停车', tone: 'stop' as const }] : []),
  { name: '卸货地 · ' + trip.receiver.name, coord: routeWaypoints[1], desc: trip.acceptance, tone: 'end' },
] : monitoredOrder ? [
  { name: `装货地 · ${monitoredOrder.origin.name}`, coord: routeWaypoints[0]!, desc: '运单装货地点', tone: 'start' },
  ...positionedEvents.map((event): MapPoint => { const place = event.target === 'destination' ? monitoredOrder.destination : event.target === 'origin' ? monitoredOrder.origin : event.position!; return { name: event.address, coord: [place.lat, 'lon' in place ? place.lon : 0], desc: event.result, tone: event.type === 'fence' ? 'start' : 'warn' }; }),
  ...(monitoredOrder.network?.status !== 'unregistered' && latestTrack ? [{ name: '当前位置', coord: [latestTrack.lat, latestTrack.lon] as GpsCoordinate, desc: `定位时间：${dateText(latestTrack.at)}`, tone: 'current' as const }] : []),
  { name: `卸货地 · ${monitoredOrder.destination.name}`, coord: routeWaypoints[1], desc: '运单卸货地点', tone: 'end' },
] : baseMapPoints;

function eventTone(event: TimelineEvent) {
  return `tone-${detailRiskTone(event.agentVerdict, event.agentTone)}`;
}

function eventIcon(event: TimelineEvent) {
  if (event.type === 'stop') return strokeIconPaths.pause;
  if (event.type === 'risk') return strokeIconPaths.route;
  if (event.id === 2) return strokeIconPaths.truck;
  if (event.id === 6) return strokeIconPaths.locate;
  return strokeIconPaths.waypoints;
}

function toggleEventDetails(event: TimelineEvent) {
  expandedEvents.value = expandedEvents.value.includes(event.id)
    ? expandedEvents.value.filter(id => id !== event.id)
    : [...expandedEvents.value, event.id];
}

function highlightMarker(index: number) {
  mapMarkers.forEach((entry, markerIndex) => entry.content.classList.toggle('is-selected', markerIndex === index));
}

function selectEvent(event: TimelineEvent) {
  selectedEventId.value = event.id;
  const index = eventMarkerIndexes[event.id];
  if (index === undefined) return;
  highlightMarker(index);
  mapMarkers[index]?.open();
}

function formatDuration(seconds: number) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.round((seconds % 3600) / 60);
  return `${hours}h ${minutes}m`;
}

function markerContent(tone: MapTone) {
  const root = document.createElement('div');
  root.className = 'agent-map-marker';
  const pin = document.createElement('div');
  pin.className = `agent-map-pin agent-map-pin--${tone}`;
  root.append(pin);
  return root;
}

function popupContent(point: MapPoint) {
  const [lat, lng] = point.coord;
  const root = document.createElement('div');
  root.className = 'agent-map-popup';
  const title = document.createElement('b');
  const desc = document.createElement('p');
  const coordinate = document.createElement('span');
  title.textContent = point.name;
  desc.textContent = point.desc;
  coordinate.textContent = `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
  root.append(title, desc, coordinate);
  return root;
}

function drawRoute(amap: typeof AMap, path: AMapCoordinate[], actual = false) {
  if (!mapInstance || path.length < 2) return;
  const line = new amap.Polyline({
    path, strokeColor: actual ? '#059669' : '#2563eb',
    strokeWeight: actual ? 5 : 4, strokeOpacity: 0.9,
    strokeStyle: actual ? 'solid' : 'dashed', strokeDasharray: [10, 7],
    zIndex: actual ? 60 : 50,
  });
  mapInstance.add(line);
  (actual ? actualOverlays : plannedOverlays).push(line);
  routeOverlay ??= line;
}

function drawMarkers(amap: typeof AMap, coordinates: AMapCoordinate[]) {
  if (!mapInstance) return;

  mapPoints.forEach((point, index) => {
    const content = markerContent(point.tone);
    const marker = new amap.Marker({
      anchor: 'center',
      content,
      position: coordinates[index],
      title: point.name,
      zIndex: point.tone === 'current' ? 120 : 100,
    });
    if (['start', 'current', 'end', 'stop', 'warn'].includes(point.tone)) {
      marker.setLabel({
        content: point.name,
        direction: 'top',
        offset: new amap.Pixel(0, -8),
      });
    }
    const open = () => {
      if (!mapInstance) return;
      new amap.InfoWindow({
        anchor: 'bottom-center',
        content: popupContent(point),
        offset: new amap.Pixel(0, -14),
      }).open(mapInstance!, coordinates[index]!);
    };
    mapMarkers.push({ content, open });
    marker.on('click', () => {
      if (insight.view.open) {
        const found = insight.rows.find(f => eventMarkerIndexes[f.event.eventId!] === index);
        if (found) insight.select(found);
        else open();
        return;
      }
      const eventId = Object.keys(eventMarkerIndexes).map(Number).find(id => eventMarkerIndexes[id] === index);
      selectedEventId.value = eventId ?? null;
      highlightMarker(index);
      open();
    });
    mapInstance!.add(marker);
  });
  if (!insight.view.open && selectedEventId.value !== null) {
    const index = eventMarkerIndexes[selectedEventId.value];
    if (index !== undefined) { highlightMarker(index); mapMarkers[index]?.open(); }
  }
}

async function initMap() {
  await nextTick();
  if (!valid.value || !mapRef.value || mapInstance) return;

  try {
    const amap = await loadAMap(['AMap.Driving', 'AMap.ToolBar']);
    const convert = (coordinates: AMapCoordinate[]) => archived || trip || monitoredOrder?.origin.coordinateSystem === 'gcj02' ? Promise.resolve(coordinates) : convertGpsCoordinates(amap, coordinates);
    const convertedMarkers = await convert(mapPoints.map(({ coord: [lat, lng] }) => [lng, lat]));
    if (disposed) return;
    projected.value = Object.fromEntries(positionedEvents.map((e,i) => [e.id, convertedMarkers[i+1]]));
    const convertedWaypoints = [convertedMarkers[0], convertedMarkers[convertedMarkers.length - 1]];
    const actualCoordinates: AMapCoordinate[] = archived || trip ? [] : monitoredOrder
      ? (monitoredOrder.network?.status === 'unregistered' ? [] : scopedTrack.map(point => [point.lon, point.lat]))
      : baseFallback.slice(0, -1).map(([lat, lng]) => [lng, lat]);
    const convertedActual = actualCoordinates.length > 1 ? await convert(actualCoordinates) : [];
    if (disposed || !mapRef.value) return;
    markerCoordinates = convertedMarkers;

    mapInstance = new amap.Map(mapRef.value, {
      center: archived || trip || monitoredOrder ? convertedWaypoints[0] : [117.15, 27.35],
      mapStyle: 'amap://styles/macaron',
      viewMode: '2D',
      zoom: trip ? 10 : 6,
      WebGLParams: { preserveDrawingBuffer: true },
    });
    mapInstance.addControl(new amap.ToolBar({ position: 'RB' }));
    if (monitoredOrder) {
      for (const [index, place] of [monitoredOrder.origin, monitoredOrder.destination].entries()) {
        const circle = new amap.Circle({ center: convertedWaypoints[index], radius: place.radiusMeters,
          strokeColor: index === 0 ? '#2563eb' : '#059669', strokeOpacity: 0.85, strokeWeight: 2,
          fillColor: index === 0 ? '#2563eb' : '#059669', fillOpacity: 0.08, zIndex: 20 });
        mapInstance.add(circle);
        fenceOverlays.push(circle);
      }
    }

    try {
      const roadRoute = await searchDrivingRoute(amap, convertedWaypoints);
      if (disposed) return;
      routeDistance.value = `${Math.round(roadRoute.distance / 1000).toLocaleString()} km`;
      routeDuration.value = formatDuration(roadRoute.duration);
      drawRoute(amap, roadRoute.path);
      mapReady.value = true;
    } catch {
      if (disposed) return;
      routeDistance.value = archived || monitoredOrder || trip ? '--' : '约 1,650 km';
      routeDuration.value = archived || monitoredOrder || trip ? '--' : '约 22h';
      mapError.value = '道路路线暂不可用，请刷新页面重试';

    }
    if (stopPoint && !disposed) {
      try {
        const segment = await searchDrivingRoute(amap, trip!.ongoing ? convertedMarkers.slice(0,2) : convertedMarkers);
        if (disposed) return;
        drawRoute(amap, segment.path, true);
      } catch { mapError.value = '停车点途经路线暂不可用'; }
    }
    if (disposed) return;
    if (archived) {
      rawSections.forEach(section => drawRoute(amap, section, true));
      mapReady.value = true;
    } else if (convertedActual.length > 1) {
      let start = 0;
      for (let i = 1; i < scopedTrack.length; i++) {
        if (monitoredEvents.some(e => e.type === 'offline' && e.phase === 'started' &&
            scopedTrack[i-1].at < e.occurredAt && scopedTrack[i].at > e.occurredAt - e.durationMinutes * 60000)) {
          drawRoute(amap, convertedActual.slice(start,i), true);
          start = i;
        }
      }
      drawRoute(amap, convertedActual.slice(start), true);
      mapReady.value = true;
    }
    drawMarkers(amap, convertedMarkers);
    if (fenceOverlays.length) fitMap();
    syncWatermark();
    canvas.value = mapInstance;
  } catch {
    if (disposed) return;
    routeDistance.value = '地图加载失败';
    routeDuration.value = '请稍后重试';
    mapError.value = '地图加载失败，请检查网络后刷新页面';
  } finally { if (!disposed) mapLoading.value = false; }
}

onMounted(() => {
  store.detailView = 'agent';
  void initMap();
  if (mapRef.value) {
    mapResizeObserver = new ResizeObserver(() => {
      cancelAnimationFrame(resizeFrame);
      resizeFrame = requestAnimationFrame(fitMap);
    });
    mapResizeObserver.observe(mapRef.value);
  }
});

onBeforeUnmount(() => {
  disposed = true;
  mapResizeObserver?.disconnect();
  cancelAnimationFrame(resizeFrame);
  watermark?.destroy();
  const instance = mapInstance;
  void nextTick(() => instance?.destroy());
  mapMarkers.length = 0;
  mapInstance = null;
});
</script>

<template>
  <div v-if="!valid" class="p-6 text-sm">当前项目无此运单。<button class="text-blue-700" @click="goPage('orders')">返回运单列表</button></div>
  <div v-else class="order-detail-page" :class="{ 'in-analysis': insight.view.open }">
    <section class="detail-map-section" :class="{ 'has-watermark': watermarkEnabled }" aria-label="运单地图轨迹">
      <header class="detail-panel-header">
        <h1><WorkspaceHeadingIcon :svg="strokeIconPaths.map" :size="16" />地图轨迹</h1>
        <button v-if="route.query.from === 'riskPoints'" class="text-xs text-blue-700"
          @click="goPage('knowledgeBase', { tab:'riskPoints', route:order.route, point:String(route.query.point || ''), period:String(route.query.period || '') })">返回风险点知识库</button>
        <div v-else-if="monitoredOrder" class="detail-map-badges"><span v-if="monitoredOrder.network?.status === 'unregistered'" :class="badgeToneClass('orange')">车辆未入网</span><span v-if="monitoring.anomalies.some(item => item.orderId === monitoredOrder.id && item.status === 'active')" :class="badgeToneClass('red')">高风险 {{ monitoring.anomalies.filter(item => item.orderId === monitoredOrder.id && item.status === 'active').length }}</span></div>
        <div v-else-if="trip || archived" class="detail-map-badges">
          <button class="text-xs text-blue-700" @click="goPage(route.query.from === 'waste' ? 'knowledgeBase' : route.query.from === 'risk' ? 'risk' : route.query.from === 'agent' ? 'agent' : 'orders')">返回{{ route.query.from === 'waste' ? '点位档案' : route.query.from === 'risk' ? '异常运单' : route.query.from === 'agent' ? '对话' : '运单列表' }}</button>
        </div>
        <div v-else class="detail-map-badges"><span :class="badgeToneClass('red')">异常停车 2</span><span :class="badgeToneClass('purple')">轨迹风险 1</span></div>
      </header>
      <div class="detail-map-stage">
        <div ref="mapRef" class="detail-map-canvas" style="color:#253440;background-color:#eef3f6;font-family:sans-serif"></div>
        <InsightLayer v-if="canvas && insight.view.open" :map="canvas" :insight="insight" @fit="fitMap" />
        <div class="detail-map-tools" aria-label="地图操作">
          <div class="detail-watermark-toggle"><span>水印</span><ElSwitch v-model="watermarkEnabled" size="small" aria-label="显示地图水印" /></div>
        </div>
        <div v-if="(!watermarkEnabled || !mapReady) && !insight.view.open" class="detail-route-summary" :class="{ 'plant-route': trip || archived }">
          <strong>{{ trip || archived ? order.route : monitoredOrder ? `${monitoredOrder.origin.name} → ${monitoredOrder.destination.name}` : '上海一厂 → 广州仓' }}</strong><div><span>{{ archived ? '规划路线' : '' }} {{ routeDistance }}</span><span>{{ routeDuration }}</span></div>
        </div>
        <div v-if="mapLoading || mapError" class="detail-map-status" :role="mapError ? 'alert' : 'status'">{{ mapError || '正在加载地图与运输轨迹…' }}</div>
      </div>
    </section>

    <aside class="detail-sidebar" aria-label="运单详情与运输事件">
      <header class="detail-panel-header detail-summary-header">
        <h2><Icon :svg="insight.view.open ? strokeIconPaths.bot : strokeIconPaths.fileText" :size="16" />{{ insight.view.open ? 'AI 风险洞察' : '运单详情' }}</h2>
        <button class="insight-toggle" @click="toggleInsight">
          <Icon :svg="insight.view.open ? strokeIconPaths.fileText : strokeIconPaths.bot" :size="16" />
          {{ insight.view.open ? '运输详情' : active(insight.latest) ? '分析中' : insight.latest ? '查看分析结果' : 'AI 风险洞察' }}
        </button>
      </header>
      <InsightPanel v-show="insight.view.open" :insight="insight" :order="order" />
      <section v-show="!insight.view.open" class="detail-order-summary" aria-label="运单摘要">
        <h3 class="detail-order-route">{{ order.route || '—' }}</h3>
        <p class="detail-order-number"><span>运单号</span><span>{{ order.id || '—' }}</span></p>
        <div class="detail-order-statuses">
          <span class="detail-badge detail-transport-status" aria-label="运输状态">{{ order.status || '—' }}</span>
          <span v-if="order.riskTags?.includes('车辆未入网')" class="detail-badge tone-orange">车辆未入网</span><span v-if="order.billingExempt" class="detail-badge tone-green">免计费</span><span v-if="order.risk!=='无风险'||!order.riskTags?.length" class="detail-badge" :class="`tone-${detailRiskTone(order.risk)}`" aria-label="风险等级">{{ order.risk || '—' }}</span>
        </div>
        <dl class="detail-facts">
          <div v-for="field in summaryFields" :key="field.label" :class="{ 'is-wide': field.wide }">
            <dt>{{ field.label }}</dt><dd>{{ field.value || '—' }}</dd>
          </div>
        </dl>
        <details v-if="order.sourceFields?.length" class="mt-3 text-xs text-slate-600">
          <summary class="cursor-pointer text-blue-700">原始运单字段</summary>
          <dl class="detail-facts mt-2"><div v-for="field in order.sourceFields" :key="field.label" class="is-wide"><dt>{{ field.label }}</dt><dd>{{ field.value || '—' }}</dd></div></dl>
        </details>
        <div class="detail-order-eta"><Icon :svg="strokeIconPaths.alarmClock" :size="15" /><span>预计到达</span><strong>{{ order.eta || '—' }}</strong></div>
      </section>
      <section v-show="!insight.view.open" class="detail-events" aria-label="运输事件流">
        <header class="detail-events-header">
          <h2>运输事件<span>{{ store.timelineEvents.length }}</span></h2>
          <button type="button" class="detail-filter" :class="{ 'is-active': store.detailOnlyAbnormal }" :aria-pressed="store.detailOnlyAbnormal" title="只看异常事件" @click="store.detailOnlyAbnormal = !store.detailOnlyAbnormal"><Icon :svg="strokeIconPaths.filter" :size="13" />只看异常</button>
        </header>
        <div class="detail-event-list">
          <TripFields v-if="trip" :trip="trip" />
          <MonitoringOrderPanel v-if="monitoredOrder" :order-id="monitoredOrder.id" />
          <article v-for="event in store.timelineEvents" :key="event.id" class="detail-event" :class="[eventTone(event), { 'is-abnormal': event.type !== 'normal', 'is-selected': selectedEventId === event.id }]" :data-event-id="event.id">
            <div class="detail-event-track" aria-hidden="true"><span><Icon :svg="eventIcon(event)" :size="13" /></span></div>
            <div class="detail-event-content">
              <button type="button" class="detail-event-select" :aria-pressed="selectedEventId === event.id" :aria-label="`${event.title}，${event.time}，定位地图`" @click="selectEvent(event)">
                <span class="detail-event-heading"><span class="detail-event-title">{{ event.title }}</span><span v-if="event.agentVerdict" class="detail-badge detail-event-verdict">{{ event.agentVerdict }}</span><Icon class="detail-event-locate" :svg="strokeIconPaths.locate" :size="13" /></span>
                <span class="detail-event-timing"><time>{{ event.time || '—' }}</time><span v-if="event.type === 'stop' && detailEventDuration(event)" class="detail-event-duration">{{ detailEventDuration(event) }}</span></span>
                <span class="detail-event-place"><Icon :svg="strokeIconPaths.locate" :size="12" /><span>{{ event.place || event.stopPlace || '—' }}</span></span>
                <span class="detail-event-conclusion">{{ detailEventConclusion(event) }}</span>
              </button>
              <template v-if="detailEventSupplement(event)">
                <button type="button" class="detail-event-expand" :aria-expanded="expandedEvents.includes(event.id)" :aria-controls="`event-details-${event.id}`" @click="toggleEventDetails(event)">
                  <span v-if="event.agent" class="detail-ai-label"><Icon :svg="strokeIconPaths.zap" :size="11" />AI 分析</span>
                  {{ expandedEvents.includes(event.id) ? '收起说明' : '查看说明' }}<Icon :svg="strokeIconPaths.chevron" :size="12" :class="{ 'is-expanded': expandedEvents.includes(event.id) }" />
                </button>
                <div v-if="expandedEvents.includes(event.id)" :id="`event-details-${event.id}`" class="detail-event-supplement">
                  <p v-if="event.agent && event.desc">{{ event.desc }}</p><p>{{ detailEventSupplement(event) }}</p>
                </div>
              </template>
            </div>
          </article>
          <p v-if="!store.timelineEvents.length" class="detail-events-empty">暂无{{ store.detailOnlyAbnormal ? '异常' : '' }}事件</p>
        </div>
      </section>
    </aside>
  </div>
</template>

<style lang="scss" scoped>
.insight-toggle { display:inline-flex; align-items:center; gap:6px; height:30px; padding:0 10px; border-radius:6px; background:#edf4ff; color:#245dba; font-size:13px; font-weight:500; }
.insight-toggle:hover { background:#dbeafe; }
.in-analysis :deep(.amap-marker-label) { display:none; }
@media(max-width:700px) {
  .in-analysis .detail-map-section { height:clamp(308px, 40dvh, 420px); }
  .in-analysis .detail-sidebar { flex:1 0 440px; }
}
.detail-route-summary.plant-route { top: auto; bottom: 34px; background: #ffffffeb; padding: 6px 9px; border-radius: 6px; max-width: calc(100% - 90px); }
.order-detail-page { display: grid; grid-template-columns: minmax(0, 1fr) 440px; height: 100%; min-height: 0; overflow: hidden; background: #fff; }
.detail-map-section, .detail-sidebar { display: flex; flex-direction: column; min-height: 0; min-width: 0; }
.detail-panel-header { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 48px; padding: 0 14px; border-bottom: 1px solid #e2e2dc; }
.detail-panel-header h1, .detail-panel-header h2 { display: flex; align-items: center; gap: 8px; margin: 0; font-size: 13px; font-weight: 600; line-height: 20px; color: #202a37; }
.detail-map-badges { display: flex; gap: 6px; }
.detail-map-badges > span { padding: 2px 6px; border: 1px solid; border-radius: 4px; font-size: 11px; line-height: 17px; white-space: nowrap; }
.detail-map-stage { position: relative; flex: 1; min-height: 0; overflow: hidden; }
.detail-map-canvas { width: 100%; height: 100%; min-height: 100%; }
.detail-map-tools { position: absolute; top: 12px; right: 12px; z-index: 1000; display: flex; align-items: center; gap: 10px; height: 36px; padding: 0 10px; border: 1px solid #dfe3e6; border-radius: 6px; background: #fff; box-shadow: 0 2px 6px rgb(25 39 51 / 8%); }
.detail-watermark-toggle { display: flex; align-items: center; gap: 8px; font-size: 12px; color: #3d4c5c; }
.detail-route-summary { position: absolute; top: 16px; left: 16px; z-index: 500; max-width: calc(100% - 210px); pointer-events: none; font-size: 12px; color: #314556; text-shadow: 0 1px 2px #fff, 1px 0 2px #fff; }
.detail-route-summary strong { font-weight: 600; }
.detail-route-summary > div { display: flex; flex-wrap: wrap; gap: 3px 12px; margin-top: 4px; font-size: 11px; }
.detail-map-status { position: absolute; bottom: 42px; left: 16px; right: 16px; z-index: 1000; width: fit-content; max-width: calc(100% - 32px); padding: 7px 10px; background: #fff; border: 1px solid #dfe3e6; border-radius: 4px; font-size: 12px; color: #465663; }
.detail-sidebar { border-left: 1px solid #deded9; background: #fff; color: #334155; }
.detail-sidebar ::selection { color: #172b4d; background: #dbeafe; }
.detail-summary-header { flex-shrink: 0; padding-inline: 16px; border-bottom-color: #e5eaf2; }
.detail-summary-header h2 { color: #172b4d; font-size: 13px; }
.detail-summary-header :deep(svg) { color: #2563eb; }
.detail-order-summary { flex-shrink: 0; padding: 14px 16px 16px; background: linear-gradient(180deg, #eef4ff, #fff); }
.detail-order-route { margin: 0; color: #172b4d; font-size: 14px; font-weight: 600; line-height: 22px; overflow-wrap: anywhere; }
.detail-order-number { display: flex; align-items: baseline; gap: 8px; margin: 6px 0 0; color: #425a7e; font-size: 12px; line-height: 18px; }
.detail-order-number > span:first-child { flex-shrink: 0; }
.detail-order-number > span:last-child { min-width: 0; overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
.detail-order-statuses { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
.detail-badge { display: inline-flex; align-items: center; width: fit-content; padding: 2px 7px; border-radius: 4px; background: var(--event-soft, #f1f5f9); color: var(--event-color, #475569); font-size: 12px; font-weight: 500; line-height: 18px; }
.tone-danger { --event-color: #dc2626; --event-soft: #fef2f2; --event-border: #f4cece; --event-surface: #fffafa; }
.tone-warning { --event-color: #b45309; --event-soft: #fffbeb; --event-border: #f4e0b9; --event-surface: #fffdf7; }
.tone-normal { --event-color: #15803d; --event-soft: #f0fdf4; --event-border: #cfe7d7; --event-surface: #fbfefc; }
.tone-neutral { --event-color: #64748b; --event-soft: #f8fafc; --event-border: #e5eaf2; --event-surface: #fff; }
.detail-transport-status { color: #1d4ed8; background: #e4eeff; }
.detail-facts { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 9px 14px; margin: 12px 0; font-size: 13px; line-height: 20px; }
.detail-facts > div { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.detail-facts > .is-wide { grid-column: 1 / -1; display: grid; grid-template-columns: 56px minmax(0, 1fr); gap: 8px; align-items: baseline; }
.detail-facts dt { color: #526887; font-size: 12px; line-height: 20px; }
.detail-facts dd { margin: 0; color: #172b4d; font-weight: 500; overflow-wrap: anywhere; }
.detail-order-eta { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; padding: 8px 10px; border-radius: 6px; color: #345891; background: #eff6ff; font-size: 12px; line-height: 20px; }
.detail-order-eta :deep(svg) { flex-shrink: 0; color: #2563eb; }
.detail-order-eta strong { margin-left: auto; color: #172b4d; font-size: 13px; font-weight: 600; overflow-wrap: anywhere; }
.detail-events { display: flex; flex: 1; flex-direction: column; min-height: 0; border-top: 1px solid #e5eaf2; }
.detail-events-header { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 6px; min-height: 48px; flex-shrink: 0; padding: 8px 16px; }
.detail-events-header h2 { display: flex; align-items: center; gap: 8px; margin: 0; font-size: 13px; font-weight: 600; color: #172b4d; line-height: 20px; }
.detail-events-header h2 span { font-size: 12px; font-weight: 500; color: #64748b; font-variant-numeric: tabular-nums; }
.detail-filter { display: inline-flex; align-items: center; gap: 5px; min-height: 28px; padding: 0 7px; border: 1px solid #e5eaf2; border-radius: 5px; color: #475569; font-size: 12px; white-space: nowrap; cursor: pointer; }
.detail-filter:hover { color: #1d4ed8; border-color: #c3d6f5; background: #f8fbff; }
.detail-filter.is-active { color: #1d4ed8; border-color: #c3d6f5; background: #eff6ff; }
.detail-filter:focus-visible, .detail-event-select:focus-visible, .detail-event-expand:focus-visible { outline: 2px solid #2563eb; outline-offset: 2px; }
.detail-event-list { flex: 1; min-height: 0; padding: 0 16px 16px; overflow: auto; overflow-x: hidden; scrollbar-width: thin; scrollbar-color: #cbd5e1 transparent; overscroll-behavior: contain; }
.detail-event { display: grid; grid-template-columns: 24px minmax(0, 1fr); gap: 8px; padding-bottom: 12px; }
.detail-event-track { position: relative; padding-top: 9px; }
.detail-event-track > span { position: relative; z-index: 1; display: grid; place-items: center; width: 24px; height: 24px; border: 1px solid #e5eaf2; border-radius: 50%; color: var(--event-color); background: #fff; }
.detail-event.is-abnormal .detail-event-track > span { border-color: var(--event-border); background: var(--event-soft); }
.detail-event:not(:last-child) .detail-event-track::after { content: ''; position: absolute; top: 33px; bottom: -9px; left: 11.5px; width: 1px; background: #e5eaf2; }
.detail-event-content { min-width: 0; border: 1px solid transparent; border-radius: 8px; background: #fff; transition: border-color .15s ease, background-color .15s ease; }
.detail-event.is-abnormal .detail-event-content { border-color: var(--event-border); background: var(--event-surface); }
.detail-event-content:hover { border-color: #c3d6f5; background: #f8fbff; }
.detail-event.is-selected .detail-event-content { border-color: #2563eb; background: #eff6ff; box-shadow: 0 2px 4px rgb(23 43 77 / 5%); }
.detail-event.is-selected .detail-event-track > span { border-color: #2563eb; color: #2563eb; }
.detail-event-select { display: flex; flex-direction: column; gap: 6px; width: 100%; padding: 9px 10px; border-radius: 7px; text-align: left; cursor: pointer; }
.detail-event:not(.is-abnormal) .detail-event-select { gap: 4px; padding-block: 8px; }
.detail-event-heading { display: flex; flex-wrap: wrap; align-items: flex-start; gap: 4px 7px; width: 100%; }
.detail-event-title { flex: 1 1 100px; min-width: 0; color: #172b4d; font-size: 13px; font-weight: 600; line-height: 20px; overflow-wrap: anywhere; }
.detail-event-locate { flex-shrink: 0; margin-top: 4px; color: #64748b; }
.detail-event-select:hover .detail-event-locate, .detail-event.is-selected .detail-event-locate { color: #2563eb; }
.detail-event-verdict { flex-shrink: 0; font-size: 12px; }
.detail-event-timing { display: flex; flex-wrap: wrap; align-items: baseline; gap: 3px 8px; color: #64748b; font-size: 12px; line-height: 18px; font-variant-numeric: tabular-nums; }
.detail-event-duration { color: #334155; font-weight: 500; }
.detail-event-place { display: flex; align-items: flex-start; gap: 4px; color: #64748b; font-size: 12px; line-height: 19px; }
.detail-event-place :deep(svg) { flex-shrink: 0; margin-top: 3px; }
.detail-event-place > span { min-width: 0; overflow-wrap: anywhere; }
.detail-event.is-selected .detail-event-timing, .detail-event.is-selected .detail-event-place { color: #526887; }
.detail-event-conclusion { color: #334155; font-size: 13px; line-height: 20px; overflow-wrap: anywhere; }
.detail-event-expand { display: flex; align-items: center; flex-wrap: wrap; gap: 5px; margin: 0 10px 9px; padding: 2px 0; color: #3460a4; font-size: 12px; line-height: 18px; cursor: pointer; }
.detail-event-expand > :deep(svg:last-child) { transition: transform .15s ease; }
.detail-event-expand .is-expanded { transform: rotate(90deg); }
.detail-ai-label { display: inline-flex; align-items: center; gap: 3px; margin-right: 2px; color: #7e3faf; font-size: 11px; font-weight: 500; }
.detail-event-supplement { margin: 0 10px 10px; padding-top: 8px; border-top: 1px solid #e5eaf2; color: #334155; font-size: 13px; line-height: 20px; overflow-wrap: anywhere; }
.detail-event-supplement p { margin: 0; }
.detail-event-supplement p + p { margin-top: 6px; }
.detail-events-empty { padding: 24px 0; color: #64748b; font-size: 13px; text-align: center; }
@media (prefers-reduced-motion: reduce) { .detail-event-content, .detail-event-expand > :deep(svg) { transition: none; } }
@media (max-width: 1100px) { .order-detail-page { grid-template-columns: minmax(0, 1fr) 400px; } }
@media (max-width: 700px) {
  .order-detail-page { display: flex; flex-direction: column; overflow: auto; }
  .detail-map-section { height: 620px; flex-shrink: 0; }
  .detail-map-section.has-watermark { height: 800px; }
  .detail-panel-header { padding: 0 10px; gap: 6px; }
  .detail-map-badges { gap: 4px; }
  .detail-map-badges > span { padding: 2px 4px; }
  .detail-sidebar { flex-shrink: 0; border-top: 1px solid #deded9; border-left: 0; }
  .detail-summary-header { padding-inline: 16px; }
  .detail-event-list { overflow: visible; }
}

:deep(.amap-container) {
  background: #e2e8f0;
  color: #0f172a;
  font-family: inherit;
}

:deep(.agent-map-marker) {
  background: transparent;
  border: 0;
}

:deep(.agent-map-marker.is-selected .agent-map-pin) {
  outline: 2px solid #2563eb;
  outline-offset: 4px;
}

:deep(.agent-map-pin) {
  height: 22px;
  width: 22px;
  border: 3px solid #fff;
  border-radius: 999px;
  box-shadow:
    0 10px 22px rgb(15 23 42 / 28%),
    0 0 0 4px rgb(255 255 255 / 62%);
}

:deep(.agent-map-pin--start) {
  background: #0f172a;
}

:deep(.agent-map-pin--end) {
  background: #16a34a;
}

:deep(.agent-map-pin--warn) {
  background: #f97316;
}

:deep(.agent-map-pin--stop) {
  background: #dc2626;
}

:deep(.agent-map-pin--risk) {
  background: #7c3aed;
}

:deep(.agent-map-pin--current) {
  background: #0284c7;
  animation: mapPulse 1.8s ease-out infinite;
}

:deep(.amap-marker-label) {
  border: 1px solid #e2e8f0;
  border-radius: 4px;
  box-shadow: 0 10px 24px rgb(15 23 42 / 12%);
  color: #334155;
  font-size: 12px;
  font-weight: 600;
  padding: 5px 8px;
}

:deep(.agent-map-popup) {
  min-width: 190px;
}

:deep(.agent-map-popup b) {
  color: #0f172a;
  display: block;
  font-size: 13px;
  margin-bottom: 6px;
}

:deep(.agent-map-popup p) {
  color: #475569;
  font-size: 12px;
  line-height: 1.55;
  margin: 0 0 6px;
}

:deep(.agent-map-popup span) {
  color: #64748b;
  font-size: 11px;
}

@keyframes mapPulse {
  0% {
    box-shadow:
      0 10px 22px rgb(15 23 42 / 28%),
      0 0 0 0 rgb(2 132 199 / 42%);
  }

  100% {
    box-shadow:
      0 10px 22px rgb(15 23 42 / 28%),
      0 0 0 16px rgb(2 132 199 / 0%);
  }
}
</style>
