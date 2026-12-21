<script lang="ts" setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import ReviewMarker from '@/views/PrototypeReview/ReviewMarker.vue';
import { ElPopover } from 'element-plus';
import { agentWorkData } from '@/pinia/agentWork';

import { convertGpsCoordinates, loadAMap, searchDrivingRoute, type AMapCoordinate } from '@/utils/amap';

import {
  dispatchId, stops, trackCoverage, tracks, sampleRouteCoordinates, simulateActualTrack, sortDispatchEventsByStart, splitRouteGap, transferEvents, transferStops, vehiclePlates, waybills,
  type Coordinate, type DispatchEvent, type DispatchMode, type VehicleId,
} from './dispatchDemo';
import { findTollStation } from './dispatchMapPoi';
import { fenceMapRows, transportEventMapRows, transportEventSubtitle, dispatchInfoContent, dispatchMarkerContent } from './dispatchMapVisual';
import { primaryDispatch, type DispatchScenario } from './dispatchScenarios';
import { useMonitoringDemo } from './monitoringDemo';
import DispatchDetailFields from './DispatchDetailFields.vue';
import VehicleDriverList from './VehicleDriverList.vue';
import ScenarioTransportDetail from './ScenarioTransportDetail.vue';
import TransportEventList from './TransportEventList.vue';
import './dispatch.css';

const route = useRoute();
const router = useRouter();
const work = agentWorkData();
const demo = useMonitoringDemo();
const isDetail = computed(() => Boolean(route.params.dispatchId));
const allDispatches = computed(() => demo.dispatches);
const detailDispatch = computed(() => allDispatches.value.find(item => item.id === route.params.dispatchId));
const activeScenario = computed(() => detailDispatch.value?.id === dispatchId ? undefined : detailDispatch.value);
const blockedDetail = computed(() => isDetail.value && (!detailDispatch.value || demo.beforeStart(detailDispatch.value)));
const blockedMessage = computed(() => route.params.dispatchId === 'D26103007105' ? '配载中，尚未生成调度单' : '监控未开始');
const mode = ref<DispatchMode>('transfer');
const dispatchKeyword = ref('');
const dispatchStatusFilter = ref('全部');
const dispatchRiskFilter = ref('全部');
const plannedStartFilter = ref('');
const plannedEndFilter = ref('');
const vehicleFilter = ref<'all' | VehicleId>('all');
const search = ref('');
const selectedEvent = ref('');
const selectedStage = ref('');
const mapLayers = ref({ stations: true, highwayIn: true, highwayOut: true, gap: true, parking: true, transfer: true, deviation: true });
const showWatermark = ref(false);
type MapLayer = keyof typeof mapLayers.value;
const eventOverrides = ref<Record<string, Pick<DispatchEvent, 'place' | 'detail'>>>({});
const eventTab = ref<'events' | 'waybills'>('events');
const eventDisplayMode = ref<'detailed' | 'compact'>('detailed');
const routeStatus = ref('');
const mapRef = ref<HTMLDivElement | null>(null);
const mapLoading = ref(false);
const mapError = ref(false);
let map: AMap.Map | null = null;
let mapRevision = 0;
const eventMapPositions = new Map<string, AMapCoordinate>();
const stopMapPositions = new Map<string, AMapCoordinate>();
const layerMarkers: Record<MapLayer, AMap.Marker[]> = { stations: [], highwayIn: [], highwayOut: [], gap: [], parking: [], transfer: [], deviation: [] };
const deviationLines: AMap.Polyline[] = [];

const stopById = Object.fromEntries(stops.map(stop => [stop.id, stop]));
const plannedStart = `2026-${transferEvents.filter(event => event.stage === 'loading' && event.plannedAt).map(event => event.plannedAt!).sort()[0] ?? ''}`;
const plannedEnd = `2026-${transferEvents.filter(event => event.stage === 'arrived' && event.plannedAt).map(event => event.plannedAt!).sort().at(-1) ?? ''}`;
const listPlates = tracks.map(track => vehiclePlates[track.vehicle]);
const listStatus = computed(() => demo.statusFor(primaryDispatch));
const listRisk = computed(() => demo.riskFor(primaryDispatch));
const trackStart = computed(() => demo.trackStartFor(primaryDispatch));
const filteredDispatches = computed(() => allDispatches.value.filter(dispatch => {
  const keyword = dispatchKeyword.value.trim().toLowerCase();
  return (!keyword || `${dispatch.id} ${dispatch.plate} ${dispatch.stops.map(stop => `${stop.city} ${stop.name}`).join(' ')} ${dispatch.waybills.map(item => item.id).join(' ')}`.toLowerCase().includes(keyword))
    && (dispatchStatusFilter.value === '全部' || dispatchStatusFilter.value === demo.statusFor(dispatch))
    && (dispatchRiskFilter.value === '全部' || dispatchRiskFilter.value === demo.riskFor(dispatch))
    && (!plannedStartFilter.value || dispatch.plannedStart.slice(0, 10) >= plannedStartFilter.value)
    && (!plannedEndFilter.value || dispatch.plannedEnd.slice(0, 10) <= plannedEndFilter.value);
}));
function dispatchStopsByRole(dispatch: DispatchScenario, role: '提货' | '卸货') { return dispatch.stops.filter(stop => stop.role === role); }
function dispatchCityLabel(dispatch: DispatchScenario, role: '提货' | '卸货') { return [...new Set(dispatchStopsByRole(dispatch, role).map(stop => stop.city))].join('、'); }
function dispatchTags(dispatch: DispatchScenario) {
  const pickups = dispatchStopsByRole(dispatch, '提货').length;
  const deliveries = dispatchStopsByRole(dispatch, '卸货').length;
  return [pickups > 1 && deliveries > 1 ? '多装多卸' : pickups > 1 ? '多地提货' : deliveries > 1 ? '多地卸货' : '', dispatch.plate.includes('、') ? '多车运输' : ''].filter(Boolean);
}
const transferRecords = computed(() => demo.transferRequests.filter(request => request.documentId === dispatchId && request.actualAt && request.coordinate).map(request => ({
  id: request.id, vehicleFrom: 'A' as VehicleId, vehicleTo: 'B' as VehicleId,
  start: request.actualAt!, end: request.actualAt!, coordinate: request.coordinate!, distance: request.distance ?? 0,
  overlapMinutes: request.overlapMinutes ?? 0, sourceEventIds: request.evidenceIds ?? ['', ''] as [string, string], configVersion: 1,
})));
const transferRecord = computed(() => transferRecords.value[0]);
const coverage = trackCoverage();
const dispatchCount = computed(() => filteredDispatches.value.length);
const linkedWaybillCount = computed(() => filteredDispatches.value.reduce((sum, dispatch) => sum + dispatch.waybills.length, 0));
const highRiskCount = computed(() => filteredDispatches.value.filter(dispatch => demo.riskFor(dispatch) === '高风险').length);
const lowRiskCount = computed(() => filteredDispatches.value.filter(dispatch => demo.riskFor(dispatch) === '低风险').length);
const averageCoverage = computed(() => {
  const values = filteredDispatches.value.map(dispatch => dispatch.coverage).filter((value): value is number => value !== null);
  return values.length ? `${(values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(1)}%` : '—';
});
const visibleWaybills = computed(() => waybills.filter(item => {
  const pickup = stopById[item.pickupId]?.name ?? '';
  const delivery = stopById[item.deliveryId]?.name ?? '';
  return `${item.id} ${pickup} ${delivery}`.toLowerCase().includes(search.value.trim().toLowerCase());
}));
const visibleEvents = computed(() => {
  const events: DispatchEvent[] = demo.eventsFor(primaryDispatch).map(event => ({ ...event, ...eventOverrides.value[event.id] }));
  return events.filter(item => vehicleFilter.value === 'all' || !item.vehicle || item.vehicle === vehicleFilter.value);
});
const eventList = computed(() => sortDispatchEventsByStart(visibleEvents.value).map(event => ({ id: event.id, title: event.title, time: event.at, vehicle: transportEventSubtitle(event, primaryDispatch.plate), place: event.place, detail: event.detail, risk: event.risk, kind: event.kind })));
const eventStages = [
  { id: 'created', label: '运单创建', time: '10-23 09:18', plan: '10-23 09:00' },
  { id: 'loading', label: '装货中', time: '10-25 14:03', plan: '10-25 14:00' },
  { id: 'in_transit', label: '在途', time: '10-25 14:05', plan: '10-25 14:30' },
  { id: 'arrived', label: '已到达', time: '10-26 11:28', plan: '10-26 11:00' },
  { id: 'completed', label: '已完成', time: '10-26 12:10', plan: '10-26 12:00' },
] as const;
type EventStageId = typeof eventStages[number]['id'];
function stageEvents(id: EventStageId) { return sortDispatchEventsByStart(visibleEvents.value.filter(event => event.stage === id)); }
function stageActual(id: EventStageId, fallback: string) { if (id === 'in_transit') return fallback; const times = stageEvents(id).map(event => event.at).filter(value => /^\d{2}-\d{2} \d{2}:\d{2}$/.test(value)); return times.length ? times.sort().at(-1)! : fallback; }
function stagePlanned(id: EventStageId, fallback: string) { const times = stageEvents(id).map(event => event.plannedAt).filter((value): value is string => Boolean(value)); return times.length ? times.sort().at(-1)! : fallback; }
function eventTone(event: DispatchEvent) { return event.kind === 'gap' || event.kind === 'deviation' || event.kind === 'parking' ? 'risk-high' : event.kind === 'transfer' ? 'risk-low' : 'risk-neutral'; }
function eventIsAbnormal(event: DispatchEvent) { return event.risk === '高风险' || event.risk === '低风险'; }
function eventVerdict(event: DispatchEvent) { return event.risk === '高风险' ? '高风险' : event.kind === 'transfer' ? '已自动判断' : event.kind === 'station' ? '站点事件' : '事件记录'; }
function eventBrief(event: DispatchEvent) {
  if (event.kind === 'transfer' && transferRecord.value) return `${vehiclePlates.A} → ${vehiclePlates.B} · 相距 ${transferRecord.value.distance} 米 · 重合 ${transferRecord.value.overlapMinutes} 分钟`;
  if (event.kind === 'gap') return `${event.vehicle ? vehiclePlates[event.vehicle] : ''} · ${event.detail.match(/缺失\s*\d+\s*分钟/)?.[0] ?? '轨迹缺失'}`;
  if (event.kind === 'parking') return `${event.vehicle ? vehiclePlates[event.vehicle] : ''} · ${event.detail}`;
  if (event.kind === 'deviation') return `${vehiclePlates.A} · 最大偏离 1.2 公里 · 持续 23 分钟`;
  if (event.kind === 'highway') return `${event.vehicle ? vehiclePlates[event.vehicle] : ''} · ${event.place}`;
  return `${event.place} · ${event.detail.match(/关联\s*\d+\s*条运单/)?.[0] ?? '站点事件'}`;
}

function openDetail(nextDispatchId: string) {
  const dispatch = allDispatches.value.find(item => item.id === nextDispatchId);
  if (dispatch && demo.beforeStart(dispatch)) return;
  router.push({ name: 'agent-work-dispatch-detail', params: { dispatchId: nextDispatchId }, query: { mode: 'transfer' } });
}
function openWaybill(id: string) {
  router.push({ name: 'agent-work-dispatch-waybill-detail', params: { dispatchId, waybillId: id }, query: { mode: mode.value, ...(route.query.tms === '1' ? { embed: '1', tms: '1' } : {}) } });
}

function focusPosition(position: AMapCoordinate | undefined, zoom = 12) {
  if (position && map) map.setZoomAndCenter(zoom, position);
}

function chooseEvent(event: DispatchEvent) {
  if (event.kind === 'station') mapLayers.value.stations = true;
  else if (event.kind === 'highway') mapLayers.value[event.id === 'highway-in' ? 'highwayIn' : 'highwayOut'] = true;
  else if (event.kind === 'gap') mapLayers.value.gap = true;
  else if (event.kind === 'parking') mapLayers.value.parking = true;
  else if (event.kind === 'deviation') mapLayers.value.deviation = true;
  else if (event.kind === 'transfer') mapLayers.value.transfer = true;
  selectedEvent.value = event.id;
  selectedStage.value = event.stage;
  const position = eventMapPositions.get(event.id) ?? (event.coordinate ? undefined : stopMapPositions.get(event.id.replace('sample-', '')));
  if (position && map && ['highway', 'transfer'].includes(event.kind)) {
    new AMap.InfoWindow({ content: dispatchInfoContent(event.title, transportEventMapRows(event)), offset: new AMap.Pixel(0, -34) }).open(map, position);
  } else focusPosition(position, 12);
}

function chooseStage(stage: EventStageId) {
  if (stage === 'loading' || stage === 'arrived' || stage === 'created' || stage === 'completed') mapLayers.value.stations = true;
  else { mapLayers.value.highwayIn = true; mapLayers.value.highwayOut = true; mapLayers.value.gap = true; mapLayers.value.parking = true; mapLayers.value.transfer = true; mapLayers.value.deviation = true; }
  selectedStage.value = stage;
  const stageStops = stage === 'loading' ? stops.filter(stop => stop.role === '提货') : stage === 'arrived' ? stops.filter(stop => stop.role === '卸货') : [];
  if (stageStops.length) {
    const positions = stageStops.map(stop => stopMapPositions.get(stop.id)).filter((position): position is AMapCoordinate => Boolean(position));
    if (positions.length) focusPosition([positions.reduce((sum, item) => sum + item[0], 0) / positions.length, positions.reduce((sum, item) => sum + item[1], 0) / positions.length], 10);
    return;
  }
  if (stage === 'in_transit') {
    const pickup = stopMapPositions.get('P2');
    const delivery = stopMapPositions.get('U1');
    const midpoint: AMapCoordinate | undefined = pickup && delivery ? [(pickup[0] + delivery[0]) / 2, (pickup[1] + delivery[1]) / 2] : undefined;
    focusPosition(transferRecord.value ? eventMapPositions.get(transferRecord.value.id) : eventMapPositions.get('highway-in') ?? midpoint, 9);
  }
  else focusPosition(stopMapPositions.get(stage === 'created' ? 'P1' : 'U2'), 11);
}

function applyMapLayers() {
  for (const line of deviationLines) mapLayers.value.deviation ? line.show() : line.hide();
  for (const layer of Object.keys(layerMarkers) as MapLayer[]) {
    for (const marker of layerMarkers[layer]) {
      if (mapLayers.value[layer]) marker.show();
      else marker.hide();
    }
  }
}


function coordinateLabel(position: AMapCoordinate) {
  return `${position[1].toFixed(5)}°N, ${position[0].toFixed(5)}°E`;
}

async function convert(amap: typeof AMap, values: Coordinate[]) {
  return convertGpsCoordinates(amap, values);
}

function formatRouteDuration(seconds: number) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.round((seconds % 3600) / 60);
  return hours ? `${hours}小时${minutes}分钟` : `${minutes}分钟`;
}

async function planRoadRoute(amap: typeof AMap, points: Coordinate[]) {
  const coordinates = await convert(amap, points);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      searchDrivingRoute(amap, coordinates),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('路线规划超时')), 12000); }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}


async function renderMap() {
  const revision = ++mapRevision;
  map?.destroy();
  map = null;
  eventMapPositions.clear();
  stopMapPositions.clear();
  eventOverrides.value = {};
  for (const layer of Object.keys(layerMarkers) as MapLayer[]) layerMarkers[layer] = [];
  deviationLines.length = 0;
  routeStatus.value = '';
  await nextTick();
  if (!isDetail.value || activeScenario.value || !mapRef.value) return;
  mapLoading.value = true;
  mapError.value = false;
  try {
    const amap = await loadAMap(['AMap.ToolBar', 'AMap.Driving']);
    const positions = await convert(amap, stops.map(item => item.coordinate));
    if (revision !== mapRevision || !mapRef.value) return;
    map = new amap.Map(mapRef.value, { center: [118.75, 39.55], zoom: 7, viewMode: '2D', mapStyle: 'amap://styles/whitesmoke' });
    map.addControl(new amap.ToolBar({ position: 'RB' }));
    const overlays: AMap.Marker[] = [];
    stops.forEach((stop, index) => {
      const position = positions[index]!;
      stopMapPositions.set(stop.id, position);
      const stopEvent = demo.eventsFor(primaryDispatch).find(event => event.coordinate === stop.coordinate && ['station', 'fence'].includes(event.kind));
      const expected = primaryDispatch.events.find(event => event.place === stop.name && event.plannedAt)?.plannedAt;
      const marker = new amap.Marker({ position, anchor: 'center', content: dispatchMarkerContent(stop.role === '提货' ? '提' : '卸', stopEvent ? stop.role === '提货' ? '#1765a3' : '#0b8b78' : '#94a3b8', index % 2 ? 19 : -19), title: stop.name });
      marker.on('click', () => new amap.InfoWindow({ content: dispatchInfoContent(`${stop.role} · ${stop.name}`, fenceMapRows(demo.eventsFor(primaryDispatch), stop.name, expected ? `2026-${expected}` : '', primaryDispatch.plate)), offset: new amap.Pixel(0, -35) }).open(map!, position));
      map!.add(marker);
      overlays.push(marker);
      layerMarkers.stations.push(marker);
    });
    for (const event of visibleEvents.value.filter(item => item.kind === 'station')) {
      const stop = stops.find(item => item.coordinate === event.coordinate);
      if (stop) eventMapPositions.set(event.id, stopMapPositions.get(stop.id)!);
    }
    mapLoading.value = false;
    routeStatus.value = '高德路线规划中…';
    const plans = [
          { label: '车辆 A', color: tracks[0]!.color, points: [stops[0]!.coordinate, stops[1]!.coordinate, transferStops.A.coordinate] },
          { label: '车辆 B', color: tracks[1]!.color, points: [transferStops.B.coordinate, stops[2]!.coordinate, stops[3]!.coordinate] },
        ].filter(plan => vehicleFilter.value === 'all' || plan.label.endsWith(vehicleFilter.value));
    const routeResults: string[] = [];
    const routePaths: Partial<Record<VehicleId, AMapCoordinate[]>> = {};
    const gapPaths: Partial<Record<VehicleId, AMapCoordinate[]>> = {};
    let deviationAnchor: AMapCoordinate | undefined;
    for (const plan of plans) {
      try {
        const road = await planRoadRoute(amap, plan.points);
        if (revision !== mapRevision || !map) return;
        const track = tracks.find(item => plan.label === item.label);
        if (track) routePaths[track.vehicle] = road.path;
        const observed = simulateActualTrack(road.path, track?.vehicle === 'A');
        if (track?.vehicle === 'A') deviationAnchor = observed.anchor;
        const split = track ? splitRouteGap(observed.actual, ...(track.vehicle === 'A' ? [0.70, 0.77] : [0.51, 0.59]) as [number, number]) : undefined;
        if (track && split) gapPaths[track.vehicle] = split.missing;
        if (observed.plannedDeviation.length) {
          const plannedLine = new amap.Polyline({ path: observed.plannedDeviation, strokeColor: '#7e8b97', strokeWeight: 3, strokeOpacity: 1, strokeStyle: 'dashed', strokeDasharray: [6, 6], zIndex: 10 });
          map.add(plannedLine);
          deviationLines.push(plannedLine);
        }
        if (split) {
          map.add([
            new amap.Polyline({ path: split.before, strokeColor: plan.color, strokeWeight: 6, strokeOpacity: 1, zIndex: 20 }),
            new amap.Polyline({ path: split.after, strokeColor: plan.color, strokeWeight: 6, strokeOpacity: 1, zIndex: 20 }),
            new amap.Polyline({ path: split.missing, strokeColor: plan.color, strokeWeight: 6, strokeOpacity: 1, strokeStyle: 'dashed', strokeDasharray: [10, 8], zIndex: 20 }),
          ]);
        } else map.add(new amap.Polyline({ path: observed.actual, strokeColor: plan.color, strokeWeight: 6, strokeOpacity: 1, zIndex: 20 }));
        if (observed.deviation.length) {
          const line = new amap.Polyline({ path: observed.deviation, strokeColor: '#c43434', strokeWeight: 7, strokeOpacity: 1, zIndex: 70 });
          map.add(line);
          deviationLines.push(line);
        }
        routeResults.push(`${plan.label} ${Math.round(road.distance / 1000).toLocaleString()}公里 · ${formatRouteDuration(road.duration)}`);
      } catch {
        if (revision !== mapRevision || !map) return;
        routeResults.push(`${plan.label} 道路规划暂不可用`);
      }
    }
    routeStatus.value = routeResults.join('；');
    if (mode.value === 'transfer') {
      const routeAnchor = (vehicle: VehicleId, percent: number) => {
        const path = routePaths[vehicle];
        return path ? sampleRouteCoordinates(path, 101)[percent] : undefined;
      };
      const highwayAnchor = (vehicle: VehicleId, stopIndex: number, afterStop: boolean) => {
        const path = routePaths[vehicle];
        const stopPosition = positions[stopIndex];
        if (!path || !stopPosition) return undefined;
        const nearestIndex = path.reduce((best, point, index) =>
          Math.hypot(point[0] - stopPosition[0], point[1] - stopPosition[1]) < Math.hypot(path[best]![0] - stopPosition[0], path[best]![1] - stopPosition[1]) ? index : best, 0);
        const section = afterStop ? path.slice(nearestIndex) : path.slice(0, nearestIndex + 1);
        return section.length > 1 ? sampleRouteCoordinates(section, 101)[afterStop ? 4 : 94] : routeAnchor(vehicle, afterStop ? 4 : 94);
      };
      const gapAnchor = (vehicle: VehicleId) => {
        const path = gapPaths[vehicle];
        return path ? sampleRouteCoordinates(path, 3)[1] : undefined;
      };
      const transferPosition = transferRecord.value
        ? (await convert(amap, [transferRecord.value.coordinate]))[0]
        : undefined;
      const anchors: Record<string, AMapCoordinate | undefined> = {
        'highway-in': highwayAnchor('A', 1, true),
        'gap-a': gapAnchor('A'),
        'parking-a': routeAnchor('A', 2),
        'gap-b': gapAnchor('B'),
        'deviation-a': deviationAnchor,
        'highway-out': highwayAnchor('B', 2, false),
      };
      if (transferRecord.value) anchors[transferRecord.value.id] = transferPosition;
      const tollOverrides: Record<string, Pick<DispatchEvent, 'place' | 'detail'>> = {};
      await Promise.all((['highway-in', 'highway-out'] as const).map(async id => {
        const vehicle: VehicleId = id === 'highway-in' ? 'A' : 'B';
        const anchor = anchors[id];
        const path = routePaths[vehicle];
        if (!anchor || !path) {
          tollOverrides[id] = { place: '路线规划未返回', detail: '无法定位收费站；请检查高德道路规划结果。' };
          return;
        }
        let toll: { name: string; position: AMapCoordinate } | undefined;
        try { toll = await findTollStation(amap, anchor, path); } catch { /* Keep the event on the planned road. */ }
        if (toll) anchors[id] = toll.position;
        tollOverrides[id] = toll
          ? { place: toll.name, detail: `${id === 'highway-in' ? '驶入' : '驶出'}高速 · ${toll.name}` }
          : { place: id === 'highway-in' ? '平度南收费站' : '赤峰南收费站', detail: id === 'highway-in' ? 'G18 荣乌高速，平度南收费站驶入。' : 'G16 丹锡高速，赤峰南收费站驶离。' };
      }));
      if (revision !== mapRevision || !map) return;
      eventOverrides.value = tollOverrides;
      const events = visibleEvents.value.filter(item => ['transfer', 'highway', 'gap', 'parking', 'deviation'].includes(item.kind) && anchors[item.id]);
      events.forEach(event => {
        const position = anchors[event.id]!;
        eventMapPositions.set(event.id, position);
        const closeToStation = positions.some(stopPosition => Math.hypot(position[0] - stopPosition[0], position[1] - stopPosition[1]) < 0.12);
        const marker = new amap.Marker({ position, anchor: 'center', content: dispatchMarkerContent(event.kind === 'transfer' ? '换' : event.kind === 'highway' ? event.title === '驶出高速' ? '出' : '入' : event.kind === 'deviation' ? '偏' : event.kind === 'parking' ? '停' : '缺', event.kind === 'transfer' ? '#d97706' : event.kind === 'deviation' ? '#c43434' : event.kind === 'parking' ? '#b45309' : event.kind === 'gap' ? '#b45309' : '#42526b', closeToStation ? 28 : 0), title: event.title, zIndex: 120 });
        marker.on('click', () => {
          selectedEvent.value = event.id;
          new amap.InfoWindow({ content: dispatchInfoContent(event.title, transportEventMapRows(event)), offset: new amap.Pixel(0, -34) }).open(map!, position);
        });
        map!.add(marker);
        overlays.push(marker);
        const layer: Exclude<MapLayer, 'stations'> = event.kind === 'highway' ? event.id === 'highway-in' ? 'highwayIn' : 'highwayOut' : event.kind === 'gap' ? 'gap' : event.kind === 'parking' ? 'parking' : event.kind === 'deviation' ? 'deviation' : 'transfer';
        layerMarkers[layer].push(marker);
      });
    }
    map.setFitView(overlays, false, [56, 56, 56, 56]);
    applyMapLayers();
    mapLoading.value = false;
  } catch {
    if (revision !== mapRevision) return;
    map?.destroy();
    map = null;
    mapLoading.value = false;
    mapError.value = true;
    routeStatus.value = '';
  }
}

watch(() => route.query.mode, () => { mode.value = 'transfer'; }, { immediate: true });
watch([isDetail, () => route.params.dispatchId, mode, vehicleFilter, transferRecords], renderMap);
watch(mapLayers, applyMapLayers, { deep: true });
onMounted(renderMap);
onBeforeUnmount(() => { mapRevision++; map?.destroy(); map = null; });
</script>

<template>
  <div class="dispatch-page">
    <template v-if="!isDetail">
      <div class="dispatch-list-top">
      <header class="dispatch-header">
        <div class="review-target review-target-route"><h1>调度单列表</h1><ReviewMarker change="dispatch" /></div>
      </header>
      <section class="dispatch-list-intro" aria-label="调度单汇总">
        <div><strong>{{ dispatchCount }}</strong><span>调度单数量</span></div><div><strong>{{ linkedWaybillCount }}</strong><span>关联运单数量</span></div><div><strong>{{ highRiskCount }}</strong><span>高风险</span></div><div><strong>{{ lowRiskCount }}</strong><span>低风险</span></div><div><strong>{{ averageCoverage }}</strong><span>平均轨迹完整率</span></div>
      </section>
      </div>
      <div class="dispatch-list-content">
      <section class="dispatch-list-filters" aria-label="调度单筛选">
        <label>关键词<input v-model="dispatchKeyword" type="search" placeholder="调度单号 / 运单号 / 城市 / 车牌" /></label>
        <label>状态<select v-model="dispatchStatusFilter"><option>全部</option><option>待开始</option><option>装货中</option><option>在途</option><option>已到达</option><option>已完成</option></select></label>
        <label>风险<select v-model="dispatchRiskFilter"><option>全部</option><option>高风险</option><option>低风险</option><option>无风险</option></select></label>
        <label>计划开始日期<input v-model="plannedStartFilter" type="date" :max="plannedEndFilter || undefined" /></label>
        <label>至<input v-model="plannedEndFilter" type="date" :min="plannedStartFilter || undefined" /></label>
      </section>
      <section class="dispatch-list-table" aria-label="调度单列表">
        <div class="dispatch-list-scroll"><div class="dispatch-table-head"><span>调度单</span><span>线路</span><span class="review-target review-target-route">计划开始<ReviewMarker change="window" /></span><span>计划结束</span><span>车辆</span><span>状态</span><span>风险</span><span>轨迹完整率</span><span>操作</span></div>
        <div v-for="dispatch in filteredDispatches" :key="dispatch.id" class="dispatch-table-row">
          <div class="dispatch-list-identity"><strong>{{ dispatch.id }}</strong><small>{{ dispatch.waybills.length }} 条关联运单</small><div class="dispatch-list-tags"><span v-for="tag in dispatchTags(dispatch)" :key="tag" class="dispatch-tag" :class="{ warning: tag === '多车运输' }">{{ tag }}</span></div></div>
          <div class="dispatch-list-route">
            <span>{{ dispatchCityLabel(dispatch, '提货') }}</span>
            <ElPopover trigger="click" placement="bottom-start" :width="250"><template #reference><button class="dispatch-stop-count" :aria-label="`查看${dispatch.id}提货地点`">（{{ dispatchStopsByRole(dispatch, '提货').length }} 处）</button></template><div class="dispatch-stop-popover"><strong>提货地点</strong><ul><li v-for="stop in dispatchStopsByRole(dispatch, '提货')" :key="stop.id">{{ stop.name }}</li></ul></div></ElPopover>
            <b aria-hidden="true">→</b><span>{{ dispatchCityLabel(dispatch, '卸货') }}</span>
            <ElPopover trigger="click" placement="bottom-start" :width="250"><template #reference><button class="dispatch-stop-count" :aria-label="`查看${dispatch.id}卸货地点`">（{{ dispatchStopsByRole(dispatch, '卸货').length }} 处）</button></template><div class="dispatch-stop-popover"><strong>卸货地点</strong><ul><li v-for="stop in dispatchStopsByRole(dispatch, '卸货')" :key="stop.id">{{ stop.name }}</li></ul></div></ElPopover>
          </div>
          <div class="dispatch-list-times">{{ dispatch.plannedStart }}<small>监控开始 {{ demo.windowFor(dispatch).start }}</small></div><div class="dispatch-list-times">{{ dispatch.plannedEnd }}<small>监控结束 {{ demo.windowFor(dispatch).end }}</small></div>
          <div class="dispatch-list-plates"><VehicleDriverList :plates="dispatch.plate" :drivers="dispatch.driver" :unregistered-plates="dispatch.unregisteredPlates" /><small>{{ dispatch.carrier }}</small></div><div><span class="dispatch-tag" :class="demo.statusFor(dispatch) === '已完成' ? 'success' : 'muted'">{{ demo.statusFor(dispatch) }}</span><small v-if="demo.endReason(dispatch) === '超时'">超时结束</small></div>
          <div><span class="dispatch-tag" :class="demo.riskFor(dispatch) === '无风险' ? 'success' : demo.riskFor(dispatch) === '高风险' ? 'warning' : 'muted'">{{ demo.riskFor(dispatch) }}</span></div>
          <div class="dispatch-list-coverage">{{ dispatch.coverage === null ? '—' : `${dispatch.coverage}%` }}</div>
          <div class="dispatch-row-actions"><button :disabled="demo.beforeStart(dispatch)" :title="demo.beforeStart(dispatch) ? '监控未开始' : ''" @click="openDetail(dispatch.id)">查看调度单</button></div>
        </div>
        <div v-if="filteredDispatches.length === 0" class="dispatch-list-empty">没有符合条件的调度单</div></div>
      </section>
      </div>
    </template>

    <div v-else-if="blockedDetail" class="dispatch-demo-blocked" role="status"><h2>{{ blockedMessage }}</h2><p>该单据当前无法查看监控详情。</p><button type="button" @click="router.push({ name: 'agent-work-dispatches' })">返回调度单列表</button></div>
    <ScenarioTransportDetail v-else-if="activeScenario" :dispatch="{ ...activeScenario, status: demo.statusFor(activeScenario), risk: demo.riskFor(activeScenario), events: demo.eventsFor(activeScenario) }" />

    <template v-else>
      <header class="dispatch-header dispatch-detail-header">
        <div class="dispatch-detail-content"><button v-if="route.query.tms !== '1'" class="dispatch-back" @click="router.push({ name: 'agent-work-dispatches' })">← 返回调度单</button><div class="dispatch-title-line"><h1>{{ dispatchId }}</h1><span class="dispatch-tag success">{{ listStatus }}</span><span class="dispatch-tag warning">{{ listRisk }}</span><span class="dispatch-tag">多装多卸</span><span class="dispatch-tag warning">多车运输</span></div><p>监控窗口 {{ demo.windowFor(primaryDispatch).start }}—{{ demo.windowFor(primaryDispatch).end }}</p><DispatchDetailFields :dispatch="primaryDispatch" /></div>
      </header>


      <div class="dispatch-main-grid">
        <section class="dispatch-map-panel" aria-label="调度单轨迹地图">
          <div class="dispatch-panel-head"><div><h2>地图路线</h2><small>高德道路规划 · 轨迹起点 {{ trackStart.at }}（{{ trackStart.source }}）· 按车辆分段</small></div><div class="dispatch-vehicle-filter" role="group" aria-label="车辆筛选"><button v-for="option in [{ id: 'all', label: '全部' }, { id: 'A', label: vehiclePlates.A }, { id: 'B', label: vehiclePlates.B }]" :key="option.id" :class="{ active: vehicleFilter === option.id }" @click="vehicleFilter = option.id as 'all' | VehicleId">{{ option.label }}</button></div></div>
          <div class="dispatch-map-wrap"><div ref="mapRef" class="dispatch-map"></div><div v-if="showWatermark" class="dispatch-map-watermark" aria-hidden="true">中交兴路</div><div v-if="mapLoading" class="dispatch-map-state" role="status">地图加载中…</div><div v-if="mapError" class="dispatch-map-state fallback" role="status"><strong>地图暂不可用</strong><span>右侧站点、轨迹和事件文字仍可查看。</span></div><div v-if="routeStatus" class="dispatch-route-status">{{ routeStatus }}</div></div>
          <div class="dispatch-map-legend" aria-label="地图显示内容">
            <span><i class="planned-route"></i>规划路线</span><span><i class="vehicle-a"></i>{{ vehiclePlates.A }} 实际轨迹</span><span><i class="vehicle-b"></i>{{ vehiclePlates.B }} 实际轨迹</span><span><i class="gap"></i>轨迹缺失补齐</span>
            <label><input v-model="mapLayers.stations" type="checkbox" />装卸货站点</label>
            <label v-if="mode === 'transfer'"><input v-model="mapLayers.highwayIn" type="checkbox" /><i class="event-highway"></i>上高速</label>
            <label v-if="mode === 'transfer'"><input v-model="mapLayers.highwayOut" type="checkbox" /><i class="event-highway"></i>下高速</label>
            <label v-if="mode === 'transfer'"><input v-model="mapLayers.gap" type="checkbox" /><i class="event-gap"></i>轨迹缺失</label>
            <label v-if="mode === 'transfer'"><input v-model="mapLayers.parking" type="checkbox" /><i class="event-gap"></i>异常停车</label>
            <label><input v-model="mapLayers.deviation" type="checkbox" /><i class="event-deviation"></i>轨迹偏移</label>
            <label v-if="mode === 'transfer'"><input v-model="mapLayers.transfer" type="checkbox" /><i class="event-transfer"></i>换车识别</label>
            <label><input v-model="showWatermark" type="checkbox" />显示水印</label>
          </div>
        </section>

        <section class="dispatch-events-panel" aria-label="调度单运输事件和关联运单">
          <nav class="dispatch-event-tabs" aria-label="调度单详情标签">
            <button :class="{ active: eventTab === 'events' }" @click="eventTab = 'events'">运输事件</button>
            <button :class="{ active: eventTab === 'waybills' }" @click="eventTab = 'waybills'">关联运单 <span>{{ waybills.length }}</span></button>
          </nav>
          <TransportEventList v-if="eventTab === 'events'" :events="eventList" @select="id => { const event = visibleEvents.find(item => item.id === id); if (event) chooseEvent(event); }" />
          <div v-else-if="eventTab === 'waybills'" class="dispatch-waybill-tab">
            <div class="dispatch-waybill-search"><span>共 {{ visibleWaybills.length }} 条运单</span><input v-model="search" aria-label="搜索运单或地点" placeholder="搜索单号 / 提货地 / 卸货地" /></div>
            <div class="dispatch-waybill-list">
              <article v-for="item in visibleWaybills" :key="item.id" class="dispatch-waybill-item">
                <div class="dispatch-waybill-item-main"><div><div class="dispatch-waybill-item-head"><strong>{{ item.id }}</strong><span class="dispatch-tag success">{{ item.status }}</span></div><div class="dispatch-waybill-route"><span>{{ stopById[item.pickupId]?.name }}</span><b aria-hidden="true">→</b><span>{{ stopById[item.deliveryId]?.name }}</span></div></div><div class="dispatch-waybill-actions"><button :aria-label="`查看运单 ${item.id}`" @click="openWaybill(item.id)">查看运单</button></div></div>
              </article>
              <p v-if="!visibleWaybills.length" class="dispatch-empty">没有匹配的运单</p>
            </div>
          </div>
        </section>
      </div>


    </template>
  </div>
</template>
