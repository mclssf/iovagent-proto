<script lang="ts" setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { convertGpsCoordinates, loadAMap, searchDrivingRoute, type AMapCoordinate } from '@/utils/amap';
import { sortDispatchEventsByStart, type DispatchEvent } from './dispatchDemo';
import { fenceMapRows, transportEventMapRows, transportEventSubtitle, dispatchInfoContent, dispatchMarkerContent, dispatchTruckContent } from './dispatchMapVisual';
import { stopForWaybill, type DispatchScenario, type ScenarioWaybill } from './dispatchScenarios';
import './dispatch.css';
import WaybillSummary from './WaybillSummary.vue';
import DispatchDetailFields from './DispatchDetailFields.vue';
import { poiLabel, usePoiDemo } from './poiDemo';
import PoiRoute from './PoiRoute.vue';
import TransportEventList from './TransportEventList.vue';
import { useMonitoringDemo } from './monitoringDemo';
import { getWaybillExtensionValues } from './waybillExtensions';

const props = defineProps<{ dispatch: DispatchScenario; waybill?: ScenarioWaybill }>();
const route = useRoute();
const router = useRouter();
const demo = useMonitoringDemo();
function eventVisual(event: DispatchEvent) {
  const icons: Record<DispatchEvent['kind'], [string, string]> = { station: ['站', '#1765a3'], fence: ['栏', '#0b8b78'], parking: ['停', '#b45309'], transfer: ['换', '#d97706'], highway: ['高', '#42526b'], gap: ['缺', '#b45309'], deviation: ['偏', '#c43434'], late: ['时', '#c43434'] };
  return icons[event.kind];
}
const mapRef = ref<HTMLDivElement | null>(null);
const mapLoading = ref(true);
const mapError = ref(false);
const routeSummary = ref('');
const showWatermark = ref(false);
const showStations = ref(true);
const showRisks = ref(true);
const eventMode = ref<'detailed' | 'compact'>('detailed');
const activeTab = ref<'events' | 'waybills'>('events');
const selectedEvent = ref('');
const search = ref('');
let map: AMap.Map | null = null;
let mapRevision = 0;
const stationMarkers: AMap.Marker[] = [];
const riskMarkers: AMap.Marker[] = [];
const eventPositions = new Map<string, AMapCoordinate>();

const poi = usePoiDemo();
const pickupStops = computed(() => props.dispatch.stops.filter(stop => stop.role === '提货'));
const deliveryStops = computed(() => props.dispatch.stops.filter(stop => stop.role === '卸货'));
const routeStops = computed(() => props.waybill
  ? [stopForWaybill(props.dispatch, props.waybill.pickupId), stopForWaybill(props.dispatch, props.waybill.deliveryId)].filter((stop): stop is NonNullable<typeof stop> => Boolean(stop))
  : props.dispatch.stops);
const currentVehicle = computed(() => {
  if (props.dispatch.status === '已完成') return undefined;
  if (props.dispatch.currentVehicle?.at && props.dispatch.currentVehicle.at > demo.observedAt(props.dispatch)) return undefined;
  const latestTransfer = demo.transferRequests.find(item => item.documentId === props.dispatch.id && item.actualAt && item.actualAt <= demo.observedAt(props.dispatch));
  if (latestTransfer && props.dispatch.currentVehicle && (latestTransfer.beforePlate === props.dispatch.currentVehicle.plate || props.dispatch.currentVehicle.at < latestTransfer.actualAt!)) return undefined;
  return props.dispatch.currentVehicle;
});
const visibleEvents = computed<DispatchEvent[]>(() => sortDispatchEventsByStart<DispatchEvent>(props.waybill
  ? demo.eventsForWaybill(props.dispatch, props.waybill.pickupId, props.waybill.deliveryId)
  : props.dispatch.events));
const extensionValues = computed(() => {
  if (!props.waybill) return undefined;
  const source = demo.dispatches.find(dispatch => dispatch.id === props.dispatch.id) ?? props.dispatch;
  return getWaybillExtensionValues(source, props.waybill, visibleEvents.value);
});
const trackStart = computed(() => demo.trackStartFor(props.dispatch, props.waybill?.pickupId, props.waybill?.deliveryId));
const visibleWaybills = computed(() => props.dispatch.waybills.filter(item => `${item.id}${stopForWaybill(props.dispatch, item.pickupId)?.name}${stopForWaybill(props.dispatch, item.deliveryId)?.name}`.toLowerCase().includes(search.value.trim().toLowerCase())));
const routeLabel = computed(() => props.waybill
  ? `${stopForWaybill(props.dispatch, props.waybill.pickupId)?.name ?? ''} → ${stopForWaybill(props.dispatch, props.waybill.deliveryId)?.name ?? ''}`
  : `${[...new Set(pickupStops.value.map(stop => stop.city))].join('、')}（${pickupStops.value.length} 处）→ ${[...new Set(deliveryStops.value.map(stop => stop.city))].join('、')}（${deliveryStops.value.length} 处）`);
const eventList = computed(() => visibleEvents.value.map(event => ({ id: event.id, title: event.title, time: event.at, vehicle: transportEventSubtitle(event, props.dispatch.plate), place: event.place, detail: event.detail, risk: event.risk, kind: event.kind })));
const stages = computed(() => [
  { id: 'created', label: props.waybill ? '运单创建' : '调度单创建', at: props.dispatch.createdAt.slice(5) },
  { id: 'loading', label: '装货中', at: visibleEvents.value.filter(item => item.stage === 'loading').at(-1)?.at ?? '' },
  { id: 'in_transit', label: '在途', at: props.dispatch.departedAt?.slice(5) ?? '' },
  { id: 'arrived', label: '已到达', at: visibleEvents.value.filter(item => item.stage === 'arrived').at(-1)?.at ?? '' },
  { id: 'completed', label: '已完成', at: props.dispatch.status === '已完成' ? props.dispatch.plannedEnd.slice(5) : '' },
] as const);
function stageEvents(stage: string) { return visibleEvents.value.filter(event => event.stage === stage); }
function openWaybill(id: string) { router.push({ name: 'agent-work-dispatch-waybill-detail', params: { dispatchId: props.dispatch.id, waybillId: id }, query: route.query.tms === '1' ? { embed: '1', tms: '1' } : {} }); }
function focusEvent(event: DispatchEvent) {
  selectedEvent.value = event.id;
  if (event.kind === 'station') showStations.value = true;
  else showRisks.value = true;
  const position = eventPositions.get(event.id);
  if (position && map) {
    if (['highway', 'transfer'].includes(event.kind)) new AMap.InfoWindow({ content: dispatchInfoContent(event.title, transportEventMapRows(event, props.dispatch.plate)), offset: new AMap.Pixel(0, -35) }).open(map, position);
    else map.setZoomAndCenter(11, position);
  }
}
function applyLayers() {
  for (const marker of stationMarkers) showStations.value ? marker.show() : marker.hide();
  for (const marker of riskMarkers) showRisks.value ? marker.show() : marker.hide();
}
function routeFractions(path: AMapCoordinate[]) {
  const distances = path.map((point, index) => index ? Math.hypot((point[0] - path[index - 1]![0]) * Math.cos(point[1] * Math.PI / 180), point[1] - path[index - 1]![1]) : 0);
  const total = distances.reduce((sum, distance) => sum + distance, 0) || 1;
  let covered = 0;
  return distances.map(distance => (covered += distance) / total);
}
function nearestIndex(path: AMapCoordinate[], target: AMapCoordinate) {
  return path.reduce((best, point, index) => Math.hypot(point[0] - target[0], point[1] - target[1]) < Math.hypot(path[best]![0] - target[0], path[best]![1] - target[1]) ? index : best, 0);
}
function headingDegrees(from: AMapCoordinate, to: AMapCoordinate) {
  return Math.atan2(-(to[1] - from[1]), (to[0] - from[0]) * Math.cos(to[1] * Math.PI / 180)) * 180 / Math.PI;
}
async function renderMap() {
  const revision = ++mapRevision;
  map?.destroy();
  map = null;
  stationMarkers.length = 0;
  riskMarkers.length = 0;
  eventPositions.clear();
  await nextTick();
  if (!mapRef.value || routeStops.value.length < 2) return;
  mapLoading.value = true;
  mapError.value = false;
  try {
    const amap = await loadAMap(['AMap.Driving', 'AMap.ToolBar']);
    const points = routeStops.value.map(stop => poi.resolve(props.dispatch.id, stop));
    const positions = await Promise.all([...points.map(async point => point.mapCoordinate ? point.coordinate : (await convertGpsCoordinates(amap, [point.coordinate]))[0]), ...(currentVehicle.value ? [convertGpsCoordinates(amap, [currentVehicle.value.coordinate]).then(value => value[0])] : [])]);
    if (revision !== mapRevision || !mapRef.value) return;
    map = new amap.Map(mapRef.value, { center: positions[0], zoom: 7, viewMode: '2D', mapStyle: 'amap://styles/whitesmoke' });
    map.addControl(new amap.ToolBar({ position: 'RB' }));
    routeStops.value.forEach((stop, index) => {
      const position = positions[index]!;
      const event = visibleEvents.value.find(item => item.kind === 'station' && item.place === stop.name);
      if (event) eventPositions.set(event.id, position);
      const point = points[index]!;
      const completed = Boolean(event);
      const marker = new amap.Marker({ position, anchor: 'center', content: dispatchMarkerContent(stop.role === '提货' ? '提' : '卸', point.risk === '高风险' ? '#b91c1c' : props.waybill && point.risk === '低风险' ? '#a16207' : completed ? stop.role === '提货' ? '#1765a3' : '#0b8b78' : '#94a3b8'), title: `${poiLabel(point)} · ${completed ? '已完成' : '未完成'}` });
      marker.on('click', () => new amap.InfoWindow({ content: dispatchInfoContent(poiLabel(point), fenceMapRows(visibleEvents.value, stop.name, stop.role === '提货' ? props.dispatch.plannedStart : props.dispatch.plannedEnd, props.dispatch.plate)), offset: new amap.Pixel(0, -35) }).open(map!, position));
      map!.add(marker);
      stationMarkers.push(marker);
    });
    map.setFitView(stationMarkers, false, [56, 56, 56, 56]);
    mapLoading.value = false;
    const transfer = visibleEvents.value.find(item => item.kind === 'transfer');
    const transferCoordinate = transfer?.coordinate ? (await convertGpsCoordinates(amap, [transfer.coordinate]))[0] : undefined;
    if (revision !== mapRevision || !map) return;
    const drivePoints = positions.slice(0, routeStops.value.length);
    // Waybill scenarios use the actual handoff as a route waypoint so that both
    // vehicle segments follow the same corridor as the dispatch.
    if (props.waybill && transferCoordinate && drivePoints.length === 2) drivePoints.splice(1, 0, transferCoordinate);
    const road = await searchDrivingRoute(amap, drivePoints);
    if (revision !== mapRevision || !map || !road.path.length) return;
    const planned = road.path;
    const fractions = routeFractions(planned);
    const indexAtPercent = (percent: number) => fractions.reduce((best, fraction, index) => Math.abs(fraction - percent / 100) < Math.abs(fractions[best]! - percent / 100) ? index : best, 0);
    const vehicle = currentVehicle.value;
    const vehicleSource = positions[routeStops.value.length];
    const gaps = visibleEvents.value.filter(item => item.kind === 'gap');
    const deviations = visibleEvents.value.filter(item => item.kind === 'deviation');
    const transferIndex = transferCoordinate ? nearestIndex(planned, transferCoordinate) : transfer ? indexAtPercent(transfer.routePercent ?? 63) : planned.length;
    const latestPositionEvent = [...visibleEvents.value].reverse().find(event => ['station', 'fence'].includes(event.kind) && event.coordinate);
    const latestPosition = latestPositionEvent?.coordinate ? (await convertGpsCoordinates(amap, [latestPositionEvent.coordinate]))[0] : undefined;
    const stationIndex = latestPosition ? nearestIndex(planned, latestPosition) : 0;
    const currentIndex = vehicle && vehicleSource ? nearestIndex(planned, vehicleSource)
      : transferCoordinate && (!latestPositionEvent || latestPositionEvent.at < transfer!.at) ? transferIndex : stationIndex;
    const startCoordinate = trackStart.value.coordinate ? (await convertGpsCoordinates(amap, [trackStart.value.coordinate]))[0] : undefined;
    if (revision !== mapRevision || !map) return;
    const startIndex = startCoordinate ? nearestIndex(planned, startCoordinate) : 0;
    const actual = planned.map((point, index) => {
      const offset = deviations.reduce((largest, event) => Math.max(largest, Math.max(0, 1 - Math.abs(fractions[index]! - (event.routePercent ?? 71) / 100) / 0.025) * 0.011), 0);
      return offset ? [point[0], point[1] + offset] as AMapCoordinate : point;
    });
    const plannedLine = new amap.Polyline({ path: planned, strokeColor: '#7e8b97', strokeWeight: 3, strokeOpacity: 1, strokeStyle: 'dashed', strokeDasharray: [6, 6], zIndex: 10 });
    map.add(plannedLine);
    if ((props.dispatch.status !== '待开始' || visibleEvents.value.length > 0 || currentVehicle.value) && currentIndex > 0 && (!transfer || transfer.coordinate)) {
      let part: AMapCoordinate[] = [];
      let previousStyle = '';
      const flush = () => {
        if (part.length < 2) return;
        const [color, gap] = previousStyle.split(':');
        map!.add(new amap.Polyline({ path: part, strokeColor: color, strokeWeight: 6, strokeOpacity: 1, strokeStyle: gap === 'gap' ? 'dashed' : 'solid', strokeDasharray: [10, 8], zIndex: 20 }));
      };
      for (let index = Math.max(1, startIndex + 1); index <= currentIndex; index++) {
        const percent = fractions[index]! * 100;
        const gap = gaps.some(event => Math.abs(percent - (event.routePercent ?? 52)) <= 3);
        const color = index <= transferIndex ? '#1765a3' : '#0b8b78';
        const style = `${color}:${gap ? 'gap' : 'solid'}`;
        if (style !== previousStyle) { flush(); part = index === transferIndex + 1 ? [] : [actual[index - 1]!]; previousStyle = style; }
        part.push(actual[index]!);
      }
      flush();
      for (const event of deviations) {
        const center = (event.routePercent ?? 71) / 100;
        const indices = fractions.map((fraction, index) => Math.abs(fraction - center) <= 0.025 ? index : -1).filter(index => index >= 0 && index <= currentIndex);
        if (indices.length > 1) map.add(new amap.Polyline({ path: actual.slice(indices[0]!, indices.at(-1)! + 1), strokeColor: '#c43434', strokeWeight: 7, zIndex: 25 }));
      }
    }
    if (vehicle && currentIndex >= 0) {
      const position = actual[currentIndex]!;
      const from = actual[Math.max(0, currentIndex - 4)]!;
      const to = actual[Math.min(actual.length - 1, currentIndex + (currentIndex === 0 ? 4 : 0))]!;
      const color = transfer && currentIndex > transferIndex ? '#0b8b78' : '#1765a3';
      const marker = new amap.Marker({ position, anchor: 'center', content: dispatchTruckContent(color, headingDegrees(from, to)), title: `${vehicle.plate} · 最新位置`, zIndex: 160 });
      marker.on('click', () => new amap.InfoWindow({ content: dispatchInfoContent('当前车辆', [['车牌号', `${vehicle.plate}${vehicle.highway === '未上高速' ? '' : ' · 高速上'}`], ['位置', vehicle.place], ['时速', `${vehicle.speedKmh} km/h`], ['时间', vehicle.at]]), offset: new amap.Pixel(0, -30) }).open(map!, position));
      map.add(marker);
    }
    routeSummary.value = `高德规划 ${Math.round(road.distance / 1000)} 公里`;
    for (const event of visibleEvents.value.filter(item => !['station', 'fence'].includes(item.kind))) {
      if (event.kind === 'transfer' && !event.coordinate) continue;
      const index = indexAtPercent(event.routePercent ?? (25 + riskMarkers.length * 12));
      const coordinate = event.coordinate ? (await convertGpsCoordinates(amap, [event.coordinate]))[0] : undefined;
      const position = coordinate ?? (event.kind === 'deviation' ? actual[index] : planned[index]);
      if (!position) continue;
      eventPositions.set(event.id, position);
      const [symbol, color] = eventVisual(event);
      const marker = new amap.Marker({ position, anchor: 'center', content: dispatchMarkerContent(event.kind === 'highway' ? event.title === '驶出高速' ? '出' : '入' : symbol, color), title: event.title, zIndex: 120 });
      marker.on('click', () => new amap.InfoWindow({ content: dispatchInfoContent(event.title, transportEventMapRows(event, props.dispatch.plate)), offset: new amap.Pixel(0, -35) }).open(map!, position));
      map.add(marker);
      riskMarkers.push(marker);
    }
    applyLayers();
    map.setFitView([plannedLine, ...stationMarkers], false, [42, 42, 42, 42]);
  } catch {
    if (revision !== mapRevision) return;
    mapLoading.value = false;
    mapError.value = !map;
    routeSummary.value = map ? '道路规划暂不可用' : '';
  }
}
watch(() => [props.dispatch.id, props.waybill?.id, props.dispatch.events.length, props.dispatch.status, routeStops.value.map(stop => { const point = poi.resolve(props.dispatch.id, stop); return [point.coordinate, point.name, point.risk]; })], renderMap);
watch([showStations, showRisks], applyLayers);
onMounted(renderMap);
onBeforeUnmount(() => { mapRevision++; map?.destroy(); map = null; });
</script>

<template>
  <div class="dispatch-page scenario-detail">
    <header class="dispatch-header dispatch-detail-header">
      <div v-if="waybill"><h1>运单详情</h1></div><div v-else class="dispatch-detail-content"><button v-if="route.query.tms !== '1'" class="dispatch-back" @click="router.push({ name: 'agent-work-dispatches' })">← 返回调度单列表</button><div class="dispatch-title-line"><h1>{{ dispatch.id }}</h1><span class="dispatch-tag" :class="dispatch.status === '已完成' ? 'success' : 'muted'">{{ dispatch.status }}</span><span v-if="dispatch.risk !== '无风险'" class="dispatch-tag warning">{{ dispatch.risk }}</span></div><p>监控窗口 {{ demo.windowFor(dispatch).start }}—{{ demo.windowFor(dispatch).end }}</p><DispatchDetailFields :dispatch="dispatch" /></div>
    </header>
    <WaybillSummary v-if="waybill" :route="routeLabel" :document-id="dispatch.id" :stops="routeStops" :waybill-id="waybill.id" :tags="[demo.statusForWaybill(dispatch, waybill.pickupId, waybill.deliveryId), demo.riskForWaybill(dispatch, waybill.pickupId, waybill.deliveryId)]" :plates="dispatch.plate" :drivers="dispatch.driver" :carrier="dispatch.carrier" :unregistered-plates="dispatch.unregisteredPlates" />
    <div class="dispatch-main-grid">
      <section class="dispatch-map-panel" :aria-label="waybill ? '运单轨迹地图' : '调度单轨迹地图'">
        <div class="dispatch-panel-head"><div><h2>地图路线</h2><small>{{ routeSummary || '高德道路规划' }} · 轨迹起点 {{ trackStart.at }}（{{ trackStart.source }}）</small></div></div>
        <div class="dispatch-map-wrap"><div ref="mapRef" class="dispatch-map"></div><div v-if="showWatermark" class="dispatch-map-watermark" aria-hidden="true">中交兴路</div><div v-if="mapLoading" class="dispatch-map-state" role="status">地图加载中…</div><div v-if="mapError" class="dispatch-map-state fallback" role="status">地图暂不可用</div></div>
        <div v-if="currentVehicle" class="dispatch-current-vehicle"><strong>{{ currentVehicle.plate }}</strong><span v-if="currentVehicle.highway !== '未上高速'" class="highway-badge">高速上</span><span>{{ currentVehicle.place }}</span><span>{{ currentVehicle.speedKmh }} km/h</span><time>{{ currentVehicle.at }}</time></div>
        <div class="dispatch-map-legend"><span><i class="planned-route"></i>规划路线</span><template v-if="dispatch.status !== '待开始'"><span v-for="(plate, index) in dispatch.plate.split('、')" :key="plate"><i :class="index ? 'vehicle-b' : 'vehicle-a'"></i>{{ plate }} 实际轨迹</span></template><span><i class="station-done"></i>已完成装卸</span><span><i class="station-pending"></i>未完成装卸</span><label><input v-model="showStations" type="checkbox" />装卸货站点</label><label v-if="visibleEvents.some(event => event.kind !== 'station')"><input v-model="showRisks" type="checkbox" />运输事件</label><label><input v-model="showWatermark" type="checkbox" />显示水印</label></div>
      </section>
      <section class="dispatch-events-panel">
        <nav v-if="!waybill" class="dispatch-event-tabs"><button data-review-events :class="{ active: activeTab === 'events' }" @click="activeTab = 'events'">运输事件</button><button :class="{ active: activeTab === 'waybills' }" @click="activeTab = 'waybills'">关联运单 <span>{{ dispatch.waybills.length }}</span></button></nav>
        <TransportEventList v-if="waybill || activeTab === 'events'" :key="waybill?.id ?? dispatch.id" :events="eventList" :waybill-detail="Boolean(waybill)" :document-id="dispatch.id" :stops="routeStops" :extension-values="extensionValues" @select="id => { const event = visibleEvents.find(item => item.id === id); if (event) focusEvent(event); }" />
        <div v-else-if="activeTab === 'waybills'" class="dispatch-waybill-tab"><div class="dispatch-waybill-search"><span>共 {{ visibleWaybills.length }} 条运单</span><input v-model="search" aria-label="搜索运单或地点" placeholder="搜索单号 / 提货地 / 卸货地" /></div><div class="dispatch-waybill-list"><article v-for="item in visibleWaybills" :key="item.id" class="dispatch-waybill-item"><div class="dispatch-waybill-item-main"><div><div class="dispatch-waybill-item-head"><strong>{{ item.id }}</strong><span class="dispatch-tag muted">{{ item.status }}</span></div><div class="dispatch-waybill-route"><PoiRoute :document-id="dispatch.id" :stops="dispatch.stops.filter(stop => [item.pickupId, item.deliveryId].includes(stop.id))" /></div></div><div class="dispatch-waybill-actions"><button @click="openWaybill(item.id)">查看运单</button></div></div></article></div></div>
      </section>
    </div>
  </div>
</template>
