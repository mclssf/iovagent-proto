<script lang="ts" setup>
import type { TransportStageId } from '../interface';

import { Icon } from '@packages/icon';
import { ElButton, ElDialog } from 'element-plus';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';

import { agentWorkData } from '@/pinia/agentWork';
import { convertGpsCoordinates, loadAMap, searchDrivingRoute, type AMapCoordinate } from '@/utils/amap';

import { strokeIconPaths } from '../strokeIconPaths';
import { currentStage, detailEvents, fenceTime, milestoneTime, transportStages } from '../orderDetailTimeline';
import { badgeToneClass } from '../utils';
import { dispatchId, sampleRouteCoordinates, simulateActualTrack, sortDispatchEventsByStart, splitRouteGap, stops, transferStops, vehiclePlates, waybills, type DispatchEvent } from '@/views/Dispatch/dispatchDemo';
import { findTollStation } from '@/views/Dispatch/dispatchMapPoi';
import { fenceMapRows, transportEventMapRows, transportEventSubtitle, dispatchInfoContent, dispatchMarkerContent } from '@/views/Dispatch/dispatchMapVisual';
import { primaryDispatch } from '@/views/Dispatch/dispatchScenarios';
import WaybillSummary from '@/views/Dispatch/WaybillSummary.vue';
import ScenarioTransportDetail from '@/views/Dispatch/ScenarioTransportDetail.vue';
import { useMonitoringDemo } from '@/views/Dispatch/monitoringDemo';
import '@/views/Dispatch/dispatch.css';
import TransportEventList from '@/views/Dispatch/TransportEventList.vue';
import { getWaybillExtensionValues } from '@/views/Dispatch/waybillExtensions';

const store = agentWorkData();
const demo = useMonitoringDemo();
const route = useRoute();
const dispatchWaybill = computed(() => route.params.dispatchId === dispatchId ? waybills.find(item => item.id === route.params.waybillId) : undefined);
const scenarioDispatch = computed(() => demo.dispatches.find(item => item.id === route.params.dispatchId));
const scenarioWaybill = computed(() => scenarioDispatch.value?.waybills.find(item => item.id === route.params.waybillId));
const routeDispatch = computed(() => route.params.dispatchId === dispatchId ? primaryDispatch : scenarioDispatch.value);
const detailBlocked = computed(() => Boolean(route.params.dispatchId === 'D26103007105' || routeDispatch.value && demo.beforeStart(routeDispatch.value)));
const detailBlockedText = computed(() => route.params.dispatchId === 'D26103007105' ? '配载中，尚未开始监控' : '监控未开始');
const dispatchMode = computed(() => 'transfer' as const);
const pickup = computed(() => stops.find(item => item.id === dispatchWaybill.value?.pickupId));
const delivery = computed(() => stops.find(item => item.id === dispatchWaybill.value?.deliveryId));
const waybillStops = computed(() => [pickup.value, delivery.value].filter(stop => stop !== undefined));
const eventDisplayMode = ref<'detailed' | 'compact'>('detailed');
const selectedDispatchEvent = ref('');
const tollNames = ref<Record<string, string>>({});
const tollPositions = new Map<string, AMapCoordinate>();
const dispatchEventPositions = new Map<string, AMapCoordinate>();
const dispatchMapLayers = ref({ stations: true, highwayIn: true, highwayOut: true, gap: true, transfer: true, deviation: true });
const showWatermark = ref(false);
type DispatchMapLayer = keyof typeof dispatchMapLayers.value;
const dispatchLayerMarkers: Record<DispatchMapLayer, AMap.Marker[]> = { stations: [], highwayIn: [], highwayOut: [], gap: [], transfer: [], deviation: [] };
const dispatchDeviationLines: AMap.Polyline[] = [];
const transferRecord = computed(() => demo.transferRequests.find(item => item.documentId === dispatchId && item.actualAt && item.coordinate));
const dispatchEvents = computed<DispatchEvent[]>(() => {
  if (!dispatchWaybill.value || !pickup.value || !delivery.value) return [];
  return demo.eventsForWaybill(primaryDispatch, pickup.value.id, delivery.value.id);
});
const extensionValues = computed(() => dispatchWaybill.value ? getWaybillExtensionValues(primaryDispatch, dispatchWaybill.value, dispatchEvents.value) : {});
const resolvedDispatchEvents = computed(() => dispatchEvents.value.map(event => event.kind === 'highway' && tollNames.value[event.id] ? { ...event, place: tollNames.value[event.id]!, detail: `${event.title} · ${tollNames.value[event.id]}` } : event));
const waybillRoute = computed(() => dispatchWaybill.value ? `${pickup.value?.name ?? '—'} → ${delivery.value?.name ?? '—'}` : currentOrder.value.route);
const waybillTags = computed(() => dispatchWaybill.value ? [demo.statusForWaybill(primaryDispatch, dispatchWaybill.value.pickupId, dispatchWaybill.value.deliveryId), demo.riskForWaybill(primaryDispatch, dispatchWaybill.value.pickupId, dispatchWaybill.value.deliveryId)] : [currentOrder.value.status, currentOrder.value.risk]);
const waybillPlates = computed(() => dispatchWaybill.value ? primaryDispatch.plate : currentOrder.value.plate);
const waybillDrivers = computed(() => dispatchWaybill.value ? primaryDispatch.driver : currentOrder.value.driver);
const waybillCarrier = computed(() => dispatchWaybill.value ? primaryDispatch.carrier : currentOrder.value.carrier);
const waybillTrackStart = computed(() => dispatchWaybill.value ? demo.trackStartFor(primaryDispatch, dispatchWaybill.value.pickupId, dispatchWaybill.value.deliveryId) : undefined);
const unregisteredPlates = computed(() => dispatchWaybill.value ? primaryDispatch.unregisteredPlates : currentOrder.value.unregisteredPlates ?? []);
const mapRef = ref<HTMLDivElement | null>(null);
const routeDistance = ref('--');
const routeDuration = ref('--');
const mapLoading = ref(true);
const mapError = ref(false);
const editingStage = ref<Exclude<TransportStageId, 'created'> | null>(null);
const editTime = ref('');
const editError = ref('');
const updateFeedback = ref('');
const currentOrder = computed(() => store.currentDetailOrder);
const milestoneUpdates = computed(() => store.detailMilestoneUpdates[currentOrder.value.id] ?? {});
const activeStage = computed(() => currentStage(currentOrder.value, milestoneUpdates.value));
const orderEvents = computed(() => detailEvents(currentOrder.value.id));
const eventList = computed(() => dispatchWaybill.value
  ? resolvedDispatchEvents.value.map(event => ({ id: event.id, title: event.title, time: event.at, vehicle: transportEventSubtitle(event, primaryDispatch.plate), place: event.place, detail: event.detail, risk: event.risk, kind: event.kind }))
  : orderEvents.value.map(event => ({ id: event.id, title: event.label, time: event.at, place: event.parameters || '—', detail: event.basis, risk: event.risk, kind: event.label.includes('停车') ? 'parking' : 'normal' })));
function selectTransportEvent(id: string) {
  const event = resolvedDispatchEvents.value.find(item => item.id === id);
  if (event) focusDispatchEvent(event);
}

const visibleStages = computed(() => transportStages.filter((stage) =>
  !store.detailOnlyAbnormal || orderEvents.value.some((event) => event.stage === stage.id && event.abnormal),
));

let mapInstance: AMap.Map | null = null;
let mapRevision = 0;

type GpsCoordinate = [number, number];

type MapTone = 'current' | 'end' | 'risk' | 'start' | 'stop' | 'warn';

interface MapPoint {
  coord: GpsCoordinate;
  desc: string;
  name: string;
  tone: MapTone;
}

const routeWaypoints: GpsCoordinate[] = [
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

const fallbackRoute: GpsCoordinate[] = [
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

const mapPoints: MapPoint[] = [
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

function stageTime(stage: TransportStageId) {
  if (dispatchWaybill.value) return stage === 'created' ? '2026-10-23 09:18' : stage === 'completed' ? '2026-10-26 12:10' : '';
  return milestoneTime(currentOrder.value, stage, milestoneUpdates.value);
}

function stageEvents(stage: TransportStageId) {
  return orderEvents.value.filter((event) => event.stage === stage && (!store.detailOnlyAbnormal || event.abnormal));
}

function dispatchStageEvents(stage: TransportStageId) {
  const dispatchStage = stage === 'inTransit' ? 'in_transit' : stage;
  return sortDispatchEventsByStart(resolvedDispatchEvents.value.filter(event => event.stage === dispatchStage));
}

function dispatchStageTime(stage: TransportStageId) {
  if (stage === 'created') return '10-23 09:18';
  if (stage === 'completed') return '10-26 12:10';
  if (stage === 'inTransit') return '10-25 14:38';
  const times = dispatchStageEvents(stage).map(event => event.at).filter(time => /^\d{2}-\d{2} \d{2}:\d{2}$/.test(time));
  return times.sort().at(-1) ?? '';
}

function dispatchEventBrief(event: DispatchEvent) {
  if (event.kind === 'transfer' && transferRecord.value) return `相距 ${transferRecord.value.distance} 米 · 重合 ${transferRecord.value.overlapMinutes} 分钟`;
  if (event.kind === 'gap') return `${event.vehicle ? vehiclePlates[event.vehicle] : ''} · ${event.detail.match(/缺失\s*\d+\s*分钟/)?.[0] ?? '轨迹缺失'}`;
  if (event.kind === 'deviation') return `${vehiclePlates.A} · 最大偏离 1.2 公里 · 持续 23 分钟`;
  return `${event.place}${event.vehicle ? ` · ${vehiclePlates[event.vehicle]}` : ''}`;
}
function dispatchEventIsAbnormal(event: DispatchEvent) { return event.risk === '高风险' || event.risk === '低风险'; }

function focusDispatchEvent(event: DispatchEvent) {
  selectedDispatchEvent.value = event.id;
  if (event.kind === 'station') dispatchMapLayers.value.stations = true;
  else if (event.kind === 'highway') dispatchMapLayers.value[event.id === 'highway-in' ? 'highwayIn' : 'highwayOut'] = true;
  else if (event.kind === 'gap') dispatchMapLayers.value.gap = true;
  else if (event.kind === 'deviation') dispatchMapLayers.value.deviation = true;
  else if (event.kind === 'transfer') dispatchMapLayers.value.transfer = true;
  const position = dispatchEventPositions.get(event.id);
  if (position && mapInstance) {
    if (['highway', 'transfer'].includes(event.kind)) new AMap.InfoWindow({ content: dispatchInfoContent(event.title, transportEventMapRows(event)), offset: new AMap.Pixel(0, -35) }).open(mapInstance, position);
    else mapInstance.setZoomAndCenter(11, position);
  }
}

function applyDispatchMapLayers() {
  for (const line of dispatchDeviationLines) dispatchMapLayers.value.deviation ? line.show() : line.hide();
  for (const [layer, markers] of Object.entries(dispatchLayerMarkers) as [DispatchMapLayer, AMap.Marker[]][]) {
    for (const marker of markers) {
      if (dispatchMapLayers.value[layer]) marker.show();
      else marker.hide();
    }
  }
}

function stageMethod(stage: TransportStageId) {
  if (stage === 'created') return '运单记录';
  if (milestoneUpdates.value[stage]) return '手动更新';
  if (stageTime(stage)) return '围栏事件';
  if (activeStage.value === stage) return '运单状态同步';
  return '尚未触发';
}

function openUpdate(stage: Exclude<TransportStageId, 'created'>) {
  editingStage.value = stage;
  editTime.value = (stageTime(stage) || new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Shanghai' }).slice(0, 16)).replace(' ', 'T');
  editError.value = '';
}

function saveUpdate() {
  if (!editingStage.value) return;
  editError.value = store.updateDetailMilestone(currentOrder.value.id, editingStage.value, editTime.value);
  if (!editError.value) {
    updateFeedback.value = '节点时间已更新，围栏记录保持原样。';
    editingStage.value = null;
  }
}

function formatDuration(seconds: number) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.round((seconds % 3600) / 60);
  return `${hours}h ${minutes}m`;
}


function nearestRouteIndex(route: AMapCoordinate[], target: AMapCoordinate) {
  let nearest = 0;
  let minDistance = Number.POSITIVE_INFINITY;

  route.forEach((coord, index) => {
    const distance = (coord[0] - target[0]) ** 2 + (coord[1] - target[1]) ** 2;
    if (distance < minDistance) {
      nearest = index;
      minDistance = distance;
    }
  });

  return nearest;
}

function drawRoute(amap: typeof AMap, route: AMapCoordinate[], riskPoints: AMapCoordinate[]) {
  if (!mapInstance) return;

  const observed = simulateActualTrack(route, currentOrder.value.id === 'WB20260509001');
  if (observed.plannedDeviation.length) mapInstance.add(new amap.Polyline({ path: observed.plannedDeviation, strokeColor: '#7e8b97', strokeOpacity: 1, strokeWeight: 3, strokeStyle: 'dashed', strokeDasharray: [6, 6], zIndex: 10 }));
  const actualLine = new amap.Polyline({ path: observed.actual, strokeColor: '#1765a3', strokeOpacity: 1, strokeWeight: 6, zIndex: 20 });
  mapInstance.add(actualLine);
  if (observed.deviation.length && observed.anchor) {
    mapInstance.add(new amap.Polyline({ path: observed.deviation, strokeColor: '#c43434', strokeOpacity: 1, strokeWeight: 7, zIndex: 70 }));
    const marker = new amap.Marker({ position: observed.anchor, anchor: 'center', content: dispatchMarkerContent('偏', '#c43434'), title: '轨迹偏移', zIndex: 120 });
    marker.on('click', () => new amap.InfoWindow({ content: dispatchInfoContent('轨迹偏移', [['车牌号', currentOrder.value.plate], ['时间', '2026-05-15 16:22—16:45'], ['事件参数', '最大偏离规划路线 1.2 公里，超过 500 米阈值']]), offset: new amap.Pixel(0, -35) }).open(mapInstance!, observed.anchor!));
    mapInstance.add(marker);
  }

  const riskStart = nearestRouteIndex(route, riskPoints[0]!);
  const riskEnd = nearestRouteIndex(route, riskPoints[1]!);
  const [from, to] = riskStart < riskEnd ? [riskStart, riskEnd] : [riskEnd, riskStart];
  const riskSegment = route.slice(from, to + 1);

  if (riskSegment.length > 1) {
    mapInstance.add(new amap.Polyline({
      path: riskSegment,
      strokeColor: '#b45309',
      strokeDasharray: [10, 8],
      strokeOpacity: 0.95,
      strokeStyle: 'dashed',
      strokeWeight: 7,
    }));
  }

  mapInstance.setFitView([actualLine], false, [34, 34, 34, 34]);
}

function drawMarkers(amap: typeof AMap, coordinates: AMapCoordinate[]) {
  if (!mapInstance) return;

  mapPoints.forEach((point, index) => {
    const marker = new amap.Marker({
      anchor: 'center',
      content: dispatchMarkerContent(point.tone === 'start' ? '提' : point.tone === 'end' ? '卸' : point.tone === 'current' ? '车' : point.tone === 'risk' ? '缺' : '停', point.tone === 'start' ? '#1765a3' : point.tone === 'end' ? '#0b8b78' : point.tone === 'risk' ? '#b45309' : point.tone === 'current' ? '#1765a3' : '#42526b'),
      position: coordinates[index],
      title: point.name,
      zIndex: point.tone === 'current' ? 120 : 100,
    });
    marker.on('click', () => {
      new amap.InfoWindow({
        anchor: 'bottom-center',
        content: dispatchInfoContent(point.name, [['位置', `${point.coord[0].toFixed(4)}, ${point.coord[1].toFixed(4)}`], ['事件信息', point.desc]]),
        offset: new amap.Pixel(0, -35),
      }).open(mapInstance!, coordinates[index]!);
    });
    mapInstance!.add(marker);
  });
}

async function initDispatchMap() {
  const revision = ++mapRevision;
  await nextTick();
  if (!mapRef.value || !pickup.value || !delivery.value) return;
  mapLoading.value = true;
  mapError.value = false;
  tollNames.value = {};
  tollPositions.clear();
  dispatchEventPositions.clear();
  for (const markers of Object.values(dispatchLayerMarkers)) markers.length = 0;
  dispatchDeviationLines.length = 0;
  try {
    const amap = await loadAMap(['AMap.Driving', 'AMap.ToolBar']);
    const changePosition = transferRecord.value?.coordinate ?? transferStops.A.coordinate;
    const coordinates = dispatchMode.value === 'transfer'
      ? [pickup.value.coordinate, changePosition, changePosition, delivery.value.coordinate]
      : [pickup.value.coordinate, delivery.value.coordinate];
    const positions = await convertGpsCoordinates(amap, coordinates);
    if (revision !== mapRevision || !mapRef.value || positions.some(position => !position)) return;
    mapInstance = new amap.Map(mapRef.value, { center: positions[0], zoom: 7, viewMode: '2D', mapStyle: 'amap://styles/whitesmoke' });
    mapInstance.addControl(new amap.ToolBar({ position: 'RB' }));
    const routePlans = dispatchMode.value === 'transfer'
      ? [{ points: [positions[0]!, positions[1]!], color: '#1765a3', label: vehiclePlates.A, vehicle: 'A' }, { points: [positions[2]!, positions[3]!], color: '#0b8b78', label: vehiclePlates.B, vehicle: 'B' }]
      : [{ points: [positions[0]!, positions[1]!], color: '#1765a3', label: '高德规划路线', vehicle: 'A' }];
    const paths: Record<string, AMapCoordinate[]> = {};
    let deviationAnchor: AMapCoordinate | undefined;
    const routeLabels: string[] = [];
    for (const plan of routePlans) {
      try {
        const road = await searchDrivingRoute(amap, plan.points);
        if (revision !== mapRevision || !mapInstance) return;
        paths[plan.vehicle] = road.path;
        const observed = simulateActualTrack(road.path, plan.vehicle === 'A');
        if (plan.vehicle === 'A') deviationAnchor = observed.anchor;
        if (observed.plannedDeviation.length) {
          const plannedLine = new amap.Polyline({ path: observed.plannedDeviation, strokeColor: '#7e8b97', strokeWeight: 3, strokeOpacity: 1, strokeStyle: 'dashed', strokeDasharray: [6, 6], zIndex: 10 });
          mapInstance.add(plannedLine);
          dispatchDeviationLines.push(plannedLine);
        }
        const gap = dispatchMode.value === 'transfer' ? splitRouteGap(observed.actual, plan.vehicle === 'A' ? 0.7 : 0.51, plan.vehicle === 'A' ? 0.77 : 0.59) : undefined;
        if (gap) mapInstance.add([
          new amap.Polyline({ path: gap.before, strokeColor: plan.color, strokeWeight: 6, strokeOpacity: 1, zIndex: 20 }),
          new amap.Polyline({ path: gap.missing, strokeColor: plan.color, strokeWeight: 6, strokeOpacity: 1, strokeStyle: 'dashed', strokeDasharray: [10, 8], zIndex: 20 }),
          new amap.Polyline({ path: gap.after, strokeColor: plan.color, strokeWeight: 6, strokeOpacity: 1, zIndex: 20 }),
        ]);
        else mapInstance.add(new amap.Polyline({ path: observed.actual, strokeColor: plan.color, strokeWeight: 6, strokeOpacity: 1, zIndex: 20 }));
        if (observed.deviation.length) {
          const line = new amap.Polyline({ path: observed.deviation, strokeColor: '#c43434', strokeWeight: 7, strokeOpacity: 1, zIndex: 70 });
          mapInstance.add(line);
          dispatchDeviationLines.push(line);
        }
        routeLabels.push(`${plan.label} ${Math.round(road.distance / 1000)} km`);
      } catch {
        if (revision !== mapRevision || !mapInstance) return;
        routeLabels.push(`${plan.label} 规划暂不可用`);
      }
    }
    routeDistance.value = routeLabels.join('；');
    routeDuration.value = '换车 1 次';
    if (dispatchMode.value === 'transfer') {
      for (const [id, vehicle, fraction] of [['highway-in', 'A', 12], ['highway-out', 'B', 88]] as const) {
        const path = paths[vehicle];
        const near = path ? sampleRouteCoordinates(path, 101)[fraction] : undefined;
        if (!path || !near) continue;
        try {
          const toll = await findTollStation(amap, near, path);
          if (revision !== mapRevision || !mapInstance) return;
          if (toll) {
            tollNames.value = { ...tollNames.value, [id]: toll.name };
            tollPositions.set(id, toll.position);
          }
        } catch { /* Keep the event on the planned route when POI lookup fails. */ }
      }
    }
    const stationPositions = [positions[0]!, positions[positions.length - 1]!];
    const stationNames = [pickup.value.name, delivery.value.name];
    const stationMarkers = stationPositions.map((position, index) => {
      const stationEvent = resolvedDispatchEvents.value.find(event => event.kind === 'station' && event.place === stationNames[index]);
      const point: MapPoint = { coord: index ? delivery.value!.coordinate.slice().reverse() as GpsCoordinate : pickup.value!.coordinate.slice().reverse() as GpsCoordinate, name: `${index ? '卸货地' : '提货地'} · ${stationNames[index]}`, desc: `时间：${stationEvent?.at ?? ''}；车牌：${stationEvent?.vehicle ? vehiclePlates[stationEvent.vehicle] : ''}`, tone: index ? 'end' : 'start' };
      const marker = new amap.Marker({ position, anchor: 'center', content: dispatchMarkerContent(index ? '卸' : '提', stationEvent ? index ? '#0b8b78' : '#1765a3' : '#94a3b8'), title: point.name });
      const stationName = stationNames[index]!;
      const expected = primaryDispatch.events.find(event => event.place === stationName && event.plannedAt)?.plannedAt;
      marker.on('click', () => new amap.InfoWindow({ content: dispatchInfoContent(point.name, fenceMapRows(resolvedDispatchEvents.value, stationName, expected ? `2026-${expected}` : '', primaryDispatch.plate)), offset: new amap.Pixel(0, -35) }).open(mapInstance!, position));
      mapInstance!.add(marker);
      dispatchLayerMarkers.stations.push(marker);
      return marker;
    });
    for (const event of resolvedDispatchEvents.value) {
      let position: AMapCoordinate | undefined;
      if (event.kind === 'station' || event.kind === 'fence') position = event.stage === 'loading' ? stationPositions[0] : stationPositions[1];
      else if (event.kind === 'transfer') position = event.coordinate ? (await convertGpsCoordinates(amap, [event.coordinate]))[0] : undefined;
      else if (event.kind === 'deviation') position = deviationAnchor;
      else {
        const path = paths[event.vehicle ?? 'A'];
        const fraction = event.id === 'highway-in' ? 12 : event.id === 'highway-out' ? 88 : event.id === 'gap-a' ? 73 : 55;
        position = tollPositions.get(event.id) ?? (path ? sampleRouteCoordinates(path, 101)[fraction] : undefined);
      }
      if (!position) continue;
      dispatchEventPositions.set(event.id, position);
      if (event.kind === 'station' || event.kind === 'fence') continue;
      const closeToStation = stationPositions.some(station => Math.hypot(position![0] - station[0], position![1] - station[1]) < 0.12);
      const marker = new amap.Marker({ position, anchor: 'center', content: dispatchMarkerContent(event.kind === 'transfer' ? '换' : event.kind === 'gap' ? '缺' : event.kind === 'deviation' ? '偏' : event.kind === 'highway' ? event.title === '驶出高速' ? '出' : '入' : '停', event.kind === 'transfer' ? '#d97706' : event.kind === 'deviation' ? '#c43434' : event.kind === 'gap' ? '#b45309' : '#42526b', closeToStation ? 28 : 0), title: event.title, zIndex: 120 });
      marker.on('click', () => {
        selectedDispatchEvent.value = event.id;
        new amap.InfoWindow({ content: dispatchInfoContent(event.title, transportEventMapRows(event)), offset: new amap.Pixel(0, -35) }).open(mapInstance!, position!);
      });
      mapInstance.add(marker);
      const layer: DispatchMapLayer = event.kind === 'transfer' ? 'transfer' : event.kind === 'gap' ? 'gap' : event.kind === 'deviation' ? 'deviation' : event.id === 'highway-in' ? 'highwayIn' : 'highwayOut';
      dispatchLayerMarkers[layer].push(marker);
    }
    mapInstance.setFitView(stationMarkers, false, [60, 60, 60, 60]);
    applyDispatchMapLayers();
    mapLoading.value = false;
  } catch {
    if (revision !== mapRevision) return;
    mapInstance?.destroy(); mapInstance = null;
    mapLoading.value = false; mapError.value = true;
    routeDistance.value = '地图加载失败';
  }
}

async function initMap() {
  if (detailBlocked.value || scenarioDispatch.value) return;
  if (dispatchWaybill.value) return initDispatchMap();
  const revision = ++mapRevision;
  await nextTick();
  if (!mapRef.value || mapInstance) return;

  try {
    const amap = await loadAMap(['AMap.Driving', 'AMap.ToolBar']);
    const convertedWaypoints = await convertGpsCoordinates(amap, routeWaypoints.map(([lat, lng]) => [lng, lat]));
    const convertedFallback = await convertGpsCoordinates(amap, fallbackRoute.map(([lat, lng]) => [lng, lat]));
    const convertedMarkers = await convertGpsCoordinates(amap, mapPoints.map(({ coord: [lat, lng] }) => [lng, lat]));
    const riskPoints = await convertGpsCoordinates(amap, [[112.9388, 28.2282], [113.8546, 27.6229]]);
    if (revision !== mapRevision || !mapRef.value) return;

    mapInstance = new amap.Map(mapRef.value, {
      center: [117.15, 27.35],
      mapStyle: 'amap://styles/whitesmoke',
      viewMode: '2D',
      zoom: 6,
    });
    mapInstance.addControl(new amap.ToolBar({ position: 'RB' }));

    try {
      const roadRoute = await searchDrivingRoute(amap, convertedWaypoints);
      if (revision !== mapRevision) return;
      routeDistance.value = `${Math.round(roadRoute.distance / 1000).toLocaleString()} km`;
      routeDuration.value = formatDuration(roadRoute.duration);
      drawRoute(amap, roadRoute.path, riskPoints);
    } catch {
      if (revision !== mapRevision) return;
      routeDistance.value = '约 1,650 km';
      routeDuration.value = '约 22h';
      drawRoute(amap, convertedFallback, riskPoints);
    }
    drawMarkers(amap, convertedMarkers);
    if (revision === mapRevision) mapLoading.value = false;
  } catch {
    if (revision !== mapRevision) return;
    mapInstance?.destroy();
    mapInstance = null;
    mapLoading.value = false;
    mapError.value = true;
    routeDistance.value = '地图加载失败';
    routeDuration.value = '请稍后重试';
  }
}

onMounted(() => {
  store.detailView = 'agent';
  if (!detailBlocked.value && !scenarioDispatch.value) initMap();
});

watch([dispatchMode, () => route.params.waybillId, detailBlocked], () => {
  if (!dispatchWaybill.value || detailBlocked.value) return;
  mapRevision++;
  mapInstance?.destroy();
  mapInstance = null;
  initDispatchMap();
});
watch(dispatchMapLayers, applyDispatchMapLayers, { deep: true });

onBeforeUnmount(() => {
  mapRevision++;
  mapInstance?.destroy();
  mapInstance = null;
});
</script>

<template>
  <div v-if="detailBlocked" class="dispatch-demo-blocked" role="status"><h2>{{ detailBlockedText }}</h2><p>该运单当前无法查看监控详情。</p></div>
  <ScenarioTransportDetail v-else-if="scenarioDispatch && scenarioWaybill" :dispatch="{ ...scenarioDispatch, status: demo.statusFor(scenarioDispatch), risk: demo.riskFor(scenarioDispatch), events: demo.eventsFor(scenarioDispatch) }" :waybill="scenarioWaybill" />
  <div v-else class="legacy-order-detail flex h-full flex-col space-y-3 overflow-y-auto" :class="{ 'dispatch-waybill-detail': dispatchWaybill }">
    <div class="overflow-hidden rounded-md border border-[#deded9] bg-white">
      <div class="flex h-12 items-center justify-between gap-4 border-b border-[#e2e2dc] px-4">
        <div class="flex items-center gap-2.5">
          <div class="flex h-7 w-7 items-center justify-center rounded-md bg-[#f2f2ef] text-slate-700">
            <Icon :svg="strokeIconPaths.map" :size="16" />
          </div>
          <div>
            <h1 class="text-sm font-semibold leading-5 text-slate-950">运单详情</h1>
          </div>
        </div>
      </div>
      <WaybillSummary :route="waybillRoute" :waybill-id="dispatchWaybill?.id ?? currentOrder.id" :tags="waybillTags" :plates="waybillPlates" :drivers="waybillDrivers" :carrier="waybillCarrier" :unregistered-plates="unregisteredPlates"
        :document-id="dispatchWaybill ? dispatchId : undefined" :stops="waybillStops" />
    </div>
    <div class="detail-content-grid grid h-0 flex-1 grid-cols-[1.15fr_0.85fr] gap-4">
      <div class="flex h-full flex-col overflow-hidden rounded-md border border-[#deded9] bg-white">
        <div class="flex h-12 items-center justify-between border-b border-[#e2e2dc] px-4">
          <div class="text-sm font-semibold leading-5">{{ dispatchWaybill ? '地图路线' : '地图轨迹' }}</div>
          <div v-if="dispatchWaybill" class="text-xs text-slate-600">轨迹起点 {{ waybillTrackStart?.at }}（{{ waybillTrackStart?.source }}）</div>
          <div v-else class="flex gap-2">
            <span class="inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium" :class="badgeToneClass('red')">异常停车点 2</span>
            <span class="inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium" :class="badgeToneClass('purple')">轨迹造假高风险段 1</span>
          </div>
        </div>
        <div class="relative min-h-[590px] flex-1 overflow-hidden">
          <div ref="mapRef" class="h-full min-h-[590px] w-full"></div>
          <div v-if="showWatermark" class="dispatch-map-watermark" aria-hidden="true">中交兴路</div>
          <div v-if="mapLoading || mapError" class="absolute inset-0 z-[1001] flex items-center justify-center bg-[#f7f7f5] px-6 text-center text-sm text-slate-600" role="status">
            {{ mapError ? '地图暂不可用，运单信息与事件时间线仍可查看。' : '地图加载中…' }}
          </div>
          <div v-if="dispatchWaybill && routeDistance !== '--'" class="dispatch-route-status">{{ routeDistance }} · 高德道路规划</div>
          <div v-else-if="!dispatchWaybill" class="pointer-events-none absolute top-4 left-4 z-[1000] rounded-md border border-[#deded9] bg-white/95 px-3 py-2 text-xs text-slate-700">
            <div class="font-semibold text-slate-900">{{ dispatchWaybill ? `${pickup?.name} → ${delivery?.name}` : '上海一厂 → 广州仓' }}</div>
            <div class="mt-1 flex gap-3 text-slate-500">
              <span>{{ routeDistance }}</span>
              <span>{{ routeDuration }}</span>
              <span>{{ dispatchWaybill ? '高德规划' : '高德坐标' }}</span>
            </div>
          </div>
        </div>
        <div v-if="dispatchWaybill" class="dispatch-map-legend" aria-label="地图显示内容"><span><i class="planned-route"></i>规划路线</span><span><i class="vehicle-a"></i>{{ vehiclePlates.A }} 实际轨迹</span><span><i class="vehicle-b"></i>{{ vehiclePlates.B }} 实际轨迹</span><span><i class="gap"></i>轨迹缺失补齐</span><label><input v-model="dispatchMapLayers.stations" type="checkbox" />装卸货站点</label><label><input v-model="dispatchMapLayers.highwayIn" type="checkbox" /><i class="event-highway"></i>上高速</label><label><input v-model="dispatchMapLayers.highwayOut" type="checkbox" /><i class="event-highway"></i>下高速</label><label><input v-model="dispatchMapLayers.gap" type="checkbox" /><i class="event-gap"></i>轨迹缺失</label><label><input v-model="dispatchMapLayers.deviation" type="checkbox" /><i class="event-deviation"></i>轨迹偏移</label><label><input v-model="dispatchMapLayers.transfer" type="checkbox" /><i class="event-transfer"></i>换车识别</label><label><input v-model="showWatermark" type="checkbox" />显示水印</label></div>
        <div v-else class="dispatch-map-legend" aria-label="地图图例"><span><i class="planned-route"></i>高德规划路线</span><span><i class="vehicle-a"></i>实际轨迹</span><span v-if="currentOrder.id === 'WB20260509001'"><i class="event-deviation"></i>轨迹偏移超过 500 米</span><span><i class="gap"></i>轨迹风险段</span><span><i class="event-highway"></i>停车与车辆事件</span><label><input v-model="showWatermark" type="checkbox" />显示水印</label></div>
      </div>
      <div class="flex h-full flex-col overflow-hidden rounded-md border border-[#deded9] bg-white">
        <TransportEventList :key="dispatchWaybill?.id ?? currentOrder.id" :events="eventList" :waybill-detail="Boolean(dispatchWaybill)" :document-id="dispatchWaybill ? dispatchId : undefined" :stops="waybillStops" :extension-values="extensionValues" @select="selectTransportEvent" />
      </div>
    </div>
  </div>
  <ElDialog :model-value="!!editingStage" title="更新节点时间" width="460px" style="max-width: calc(100vw - 32px)" :close-on-click-modal="false" @close="editingStage = null">
    <p class="mb-3 text-sm">{{ transportStages.find((stage) => stage.id === editingStage)?.label }} · 北京时间</p>
    <label class="block text-sm">节点时间<input v-model="editTime" aria-label="节点时间" type="datetime-local" class="mt-2 block w-full rounded-md border border-[#deded9] p-2" /></label>
    <p class="mt-3 text-xs leading-5 text-slate-500">只更新当前节点；保留后续节点时间，不补造围栏事件。时间须在运单创建之后、当前时间之前，且符合节点顺序。</p>
    <p v-if="editError" role="alert" class="mt-3 text-sm text-red-600">{{ editError }}</p>
    <template #footer><ElButton @click="editingStage = null">取消</ElButton><ElButton type="primary" @click="saveUpdate">保存更新</ElButton></template>
  </ElDialog>
</template>

<style lang="scss" scoped>
.legacy-order-detail { font-size: 12px; }

/* 2.4 detail layout: keep the existing map and event DOM, but place the
   map beside the summary and event rail so the map receives the main area. */
.legacy-order-detail {
  display: grid !important;
  grid-template-columns: minmax(0, 1.18fr) minmax(340px, .82fr);
  grid-template-rows: auto minmax(0, 1fr);
  column-gap: 12px;
  row-gap: 12px;
  height: 100%;
  min-height: 0;
  overflow: hidden;
}
.legacy-order-detail > .overflow-hidden.rounded-md {
  grid-column: 2;
  grid-row: 1;
  min-width: 0;
}
.legacy-order-detail .detail-content-grid {
  display: contents;
}
.legacy-order-detail .detail-content-grid > div:first-child {
  grid-column: 1;
  grid-row: 1 / span 2;
  min-width: 0;
  min-height: 0;
}
.legacy-order-detail .detail-content-grid > div:last-child {
  grid-column: 2;
  grid-row: 2;
  min-width: 0;
  min-height: 0;
}
.legacy-order-detail .detail-content-grid > div:first-child > .relative {
  min-height: 0;
}
.waybill-route-overview {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 24px minmax(0, 1fr) auto;
  align-items: center;
  gap: 12px;
  margin: 14px 16px 0;
  border: 1px solid #d9e3e7;
  border-radius: 6px;
  background: #f7fafb;
  padding: 12px 14px;
}
.waybill-route-overview div { min-width: 0; }
.waybill-route-overview small { display: block; color: #748696; font-size: 11px; }
.waybill-route-overview strong { display: block; margin-top: 3px; color: #203648; font-size: 13px; font-weight: 600; line-height: 1.45; overflow-wrap: anywhere; }
.waybill-route-arrow { color: #1765a3; font-size: 19px; text-align: center; }
.waybill-cargo-caption { border-left: 1px solid #dce6e8; padding-left: 14px; color: #546c7d; font-size: 12px; white-space: nowrap; }
.waybill-detail-info > div { min-width: 0; }
.waybill-detail-info > div > div:last-child { overflow-wrap: anywhere; white-space: normal; }
.dispatch-waybill-detail .transport-anomaly-line { overflow: visible; text-overflow: clip; white-space: normal; overflow-wrap: anywhere; }
@media (max-width: 720px) {
  .waybill-route-overview { grid-template-columns: minmax(0, 1fr) 20px minmax(0, 1fr); margin: 10px 12px 0; }
  .waybill-cargo-caption { grid-column: 1 / -1; border-left: 0; border-top: 1px solid #dce6e8; padding: 8px 0 0; white-space: normal; }
}
@media (max-width: 950px) {
  .legacy-order-detail {
    display: flex !important;
    height: auto;
    min-height: 0;
    overflow-y: auto;
  }
  .legacy-order-detail .detail-content-grid {
    display: grid;
    grid-template-columns: 1fr;
    height: auto;
    min-height: 0;
  }
  .legacy-order-detail .detail-content-grid > div:first-child,
  .legacy-order-detail .detail-content-grid > div:last-child {
    grid-column: auto;
    grid-row: auto;
  }
  .legacy-order-detail .detail-content-grid > div:first-child > .relative {
    min-height: 590px;
  }
}
.detail-update-button {
  border: 1px solid #deded9;
  border-radius: 5px;
  background: #fff;
  padding: 4px 8px;
  color: #475569;
  font-size: 12px;
}

.detail-update-button:hover {
  background: #f7f7f5;
}

.transport-anomaly-card {
  margin-top: 10px;
  border: 1px solid #e2e2dc;
  border-radius: 5px;
  padding: 10px 12px;
  font-size: 12px;
  line-height: 20px;
}

.transport-anomaly-title {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.transport-anomaly-title strong,
.transport-anomaly-line {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.transport-anomaly-title strong {
  min-width: 0;
}

.transport-anomaly-title time {
  flex-shrink: 0;
  margin-left: auto;
  color: #64748b;
  font-size: 11px;
}

.transport-anomaly-line {
  margin-top: 3px;
  color: #64748b;
}

.transport-anomaly-basis {
  color: #475569;
}

.risk-neutral { background: #fff; }
.risk-high { border-color: #f0d7d2; background: #fff8f7; }
.risk-low { border-color: #dce5ec; background: #f7fafc; }

.transport-risk-tag {
  flex-shrink: 0;
  border-radius: 4px;
  background: #f8e4df;
  padding: 0 6px;
  color: #a44230;
  font-size: 11px;
}

.risk-low .transport-risk-tag { background: #e6eef5; color: #43647f; }

.dispatch-order-compact {
  position: relative;
  margin-left: 8px;
  border: 0;
  border-left: 2px solid #d7e2e9;
  border-radius: 0;
  padding: 0 0 18px 18px;
}
.dispatch-order-compact::before {
  position: absolute;
  top: 4px;
  left: -6px;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: #1765a3;
  content: '';
}
.dispatch-order-compact .transport-anomaly-card {
  position: relative;
  margin-top: 8px;
  border: 0;
  border-radius: 0;
  border-left: 1px solid #d7e2e9;
  padding: 4px 0 4px 12px;
  background: transparent;
}
.dispatch-order-compact .transport-anomaly-line { white-space: normal; }
.dispatch-order-compact .transport-anomaly-card.is-abnormal { border-left:2px solid #c43434; }
.dispatch-order-compact .transport-anomaly-card.is-abnormal::before { position:absolute;top:8px;left:-6px;width:9px;height:9px;border-radius:50%;background:#c43434;box-shadow:0 0 0 3px #fcebea;content:''; }
.dispatch-order-compact .transport-anomaly-card.is-abnormal .transport-anomaly-title button { color:#af2b2b; }
.dispatch-order-compact .transport-anomaly-card.is-abnormal .transport-anomaly-title strong { color:#af2b2b; }

@media (max-width: 900px) {
  .detail-info-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .detail-content-grid {
    height: auto;
    flex: none;
    grid-template-columns: minmax(0, 1fr);
  }

  .detail-content-grid > div {
    min-height: 590px;
  }
}

:deep(.amap-container) {
  background: #e2e8f0;
  color: #0f172a;
  font-family: inherit;
}

</style>
