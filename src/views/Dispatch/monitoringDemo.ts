import { defineStore } from 'pinia';
import { allDispatches, type DispatchScenario, type ScenarioStatus } from './dispatchScenarios';
import { dispatchId, parkingEvents, vehiclePlates, type Coordinate, type DispatchEvent, type ParkingEvent } from './dispatchDemo';

import { usePoiDemo } from './poiDemo';
import { poiSampleNow } from './poiWaybillSamples';

const HOUR = 3_600_000;
const parse = (value: string) => new Date(value.replace(' ', 'T') + ':00+08:00').getTime();
const format = (value: number) => new Date(value).toLocaleString('sv-SE', { timeZone: 'Asia/Shanghai', hour12: false }).slice(0, 16);

export interface MonitorWindow {
  estimatedHours: number;
  bufferHours: number;
  start: string;
  end: string;
  plannedStart: string;
  plannedEnd?: string;
}

export function calculateMonitorWindow(plannedStart: string, estimatedHours: number, plannedEnd?: string): MonitorWindow {
  const bufferHours = Math.min(estimatedHours / 2, 24);
  return {
    estimatedHours,
    bufferHours,
    plannedStart,
    plannedEnd,
    start: format(parse(plannedStart) - bufferHours * HOUR),
    end: format(plannedEnd ? parse(plannedEnd) + bufferHours * HOUR : parse(plannedStart) + 2 * estimatedHours * HOUR),
  };
}

export function statusFromEvents(events: DispatchEvent[], pickupNames: string[], deliveryNames: string[]): ScenarioStatus {
  const has = (name: string, direction: '进入' | '驶离') => events.some(event => event.place === name && event.title.includes(direction));
  if (deliveryNames.length && deliveryNames.every(name => has(name, '驶离'))) return '已完成';
  if (deliveryNames.some(name => has(name, '进入') || events.some(event => event.place === name && event.title.includes('到达')))) return '已到达';
  if (pickupNames.length && pickupNames.every(name => has(name, '驶离'))) return '在途';
  if (pickupNames.some(name => has(name, '进入') || events.some(event => event.place === name && event.title.includes('到达')))) return '装货中';
  return '待开始';
}

function scopedEvents(events: DispatchEvent[], pickupNames: string[], deliveryNames: string[]) {
  const ownStops = new Set([...pickupNames, ...deliveryNames]);
  return events.filter(event => !['station', 'fence', 'late'].includes(event.kind) || ownStops.has(event.place));
}

export interface TransferRequest {
  id: string;
  documentId: string;
  beforePlate: string;
  afterPlate: string;
  requestedAt: string;
  submittedAt: string;
  actualAt?: string;
  coordinate?: Coordinate;
  source: '停车匹配' | '接口时间' | '识别中';
  distance?: number;
  overlapMinutes?: number;
  evidenceIds?: [string, string];
  distanceLimit: number;
  overlapLimit: number;
}

function distanceMeters(a: Coordinate, b: Coordinate) {
  const latitude = (a[1] + b[1]) / 2 * Math.PI / 180;
  return Math.round(Math.hypot((a[0] - b[0]) * 111320 * Math.cos(latitude), (a[1] - b[1]) * 110540));
}

export function findTransfer(
  records: ParkingEvent[], beforePlate: string, afterPlate: string,
  start: string, end: string, distanceLimit: number, overlapLimit: number,
) {
  const cutoff = parse(end);
  const lower = parse(start);
  const candidates = records.flatMap((before) => records.filter(after =>
    before.vehicle !== after.vehicle
    && vehiclePlates[before.vehicle] === beforePlate
    && vehiclePlates[after.vehicle] === afterPlate
    && before.dispatchId === after.dispatchId,
  ).map(after => {
    const overlapStart = Math.max(parse(before.start), parse(after.start), lower);
    const overlapEnd = Math.min(parse(before.end), parse(after.end), cutoff);
    return { before, after, overlapStart, overlapMinutes: Math.max(0, (overlapEnd - overlapStart) / 60000), distance: distanceMeters(before.coordinate, after.coordinate) };
  })).filter(item => item.overlapMinutes >= overlapLimit && item.distance <= distanceLimit);
  return candidates.sort((a, b) => b.overlapStart - a.overlapStart)[0];
}

function frontPositionAt(documentId: string, plate: string, time: string): Coordinate | undefined {
  const parking = parkingEvents.find(item => item.dispatchId === documentId && vehiclePlates[item.vehicle] === plate && parse(item.start) <= parse(time) && parse(item.end) >= parse(time));
  if (parking) return parking.coordinate;
  const sampledPositions: { documentId: string; plate: string; at: string; coordinate: Coordinate }[] = [
    { documentId: 'D26102907103', plate: '鲁B·C6789', at: '2026-10-30 10:30', coordinate: [117.982, 41.061] },
  ];
  return sampledPositions.find(item => item.documentId === documentId && item.plate === plate && item.at === time)?.coordinate;
}

// Mock road states for one active dispatch. Stable observation IDs also serve as event IDs.
const highwaySample = [
  { id: 'road-1', at: '10-29 12:10', onHighway: false, place: '', progress: 16 },
  { id: 'road-2', at: '10-29 12:18', onHighway: true, place: '青岛西收费站', progress: 18 },
  { id: 'road-3', at: '10-29 16:20', onHighway: true, place: '', progress: 30 },
  { id: 'road-4', at: '10-29 18:50', onHighway: false, place: '滨州南收费站', progress: 37 },
];
const identifiedHighwaySample = highwaySample.flatMap((observation, index): DispatchEvent[] => {
  const previous = highwaySample[index - 1];
  if (!previous || previous.onHighway === observation.onHighway) return [];
  const title = observation.onHighway ? '驶入高速' : '驶出高速';
  return [{
    id: observation.id, stage: 'in_transit', kind: 'highway', title, at: observation.at, place: observation.place,
    plate: '鲁B·C6789', routePercent: observation.progress, detail: `经${observation.place}${title}（G18 荣乌高速）。`,
  }];
});

const observationSeed: Record<string, string> = {
  [dispatchId]: '2026-10-26 12:10',
  D26103007101: '2026-10-30 09:00',
  D26103007102: '2026-10-30 11:17',
  D26102907103: '2026-10-30 09:36',
  D26102807104: '2026-10-29 21:10',
  D26103007105: '2026-10-30 08:00',
  D26102707106: '2026-10-29 12:00',
  D26103007107: '2026-10-30 09:30',
};

const estimatedSeed: Record<string, number> = {
  [dispatchId]: 20,
  D26103007101: 12,
  D26103007102: 24,
  D26102907103: 30,
  D26102807104: 30,
  D26103007105: 18,
  D26102707106: 12,
  D26103007107: 12,
};

export const useMonitoringDemo = defineStore('v30MonitoringDemo', {
  state: () => ({
    observation: { ...observationSeed } as Record<string, string>,
    estimatedHours: { ...estimatedSeed } as Record<string, number>,
    transferRequests: [{
      id: 'change-demo-primary', documentId: dispatchId, beforePlate: vehiclePlates.A, afterPlate: vehiclePlates.B,
      requestedAt: '2026-10-25 21:00', submittedAt: '2026-10-25 21:10', actualAt: '2026-10-25 20:21',
      coordinate: parkingEvents[0]!.coordinate, source: '停车匹配', distance: 82, overlapMinutes: 31,
      evidenceIds: [parkingEvents[0]!.id, parkingEvents[1]!.id],
      distanceLimit: 500, overlapLimit: 30,
    }] as TransferRequest[],
    highwaySampleRecognized: typeof localStorage !== 'undefined' && localStorage.getItem('v30-highway-sample') === 'recognized',
    distanceMeters: 500,
    overlapMinutes: 30,
  }),
  getters: {
    dispatches(): DispatchScenario[] { return [...allDispatches, ...usePoiDemo().sampleDispatches]; },
  },
  actions: {
    runHighwaySample() {
      this.highwaySampleRecognized = true;
      if (typeof localStorage !== 'undefined') localStorage.setItem('v30-highway-sample', 'recognized');
    },
    windowFor(dispatch: DispatchScenario) {
      return calculateMonitorWindow(dispatch.plannedStart, this.estimatedHours[dispatch.id] ?? 24, dispatch.plannedEnd);
    },
    observedAt(dispatch: DispatchScenario) { return dispatch.id.startsWith('POI-') ? poiSampleNow : this.observation[dispatch.id] ?? dispatch.createdAt; },
    beforeStart(dispatch: DispatchScenario) { return parse(this.observedAt(dispatch)) < parse(this.windowFor(dispatch).start); },
    statusFor(dispatch: DispatchScenario): ScenarioStatus {
      const observed = parse(this.observedAt(dispatch));
      const window = this.windowFor(dispatch);
      if (observed < parse(window.start)) return '待开始';
      if (observed >= parse(window.end)) return '已完成';
      const events = this.eventsFor(dispatch);
      const status = statusFromEvents(events, dispatch.stops.filter(stop => stop.role === '提货').map(stop => stop.name), dispatch.stops.filter(stop => stop.role === '卸货').map(stop => stop.name));
      return status;
    },
    endReason(dispatch: DispatchScenario) {
      const window = this.windowFor(dispatch);
      const effective = this.baseEvents(dispatch).filter(event => event.kind !== 'transfer' && parse(`2026-${event.at.slice(0, 11)}`) >= parse(window.start) && parse(`2026-${event.at.slice(0, 11)}`) <= Math.min(parse(this.observedAt(dispatch)), parse(window.end)));
      const unloaded = dispatch.stops.filter(stop => stop.role === '卸货').every(stop => effective.some(event => event.place === stop.name && event.title.includes('驶离')));
      return unloaded ? '正常完成' : parse(this.observedAt(dispatch)) >= parse(window.end) ? '超时' : '监控中';
    },
    baseEvents(dispatch: DispatchScenario): DispatchEvent[] {
      const poi = usePoiDemo();
      const recalculated = new Set(dispatch.stops.filter(stop => poi.fenceReplay[`${dispatch.id}:${stop.id}`] !== undefined)
        .map(stop => stop.name));
      const original = allDispatches.find(item => item.id === dispatch.id)?.events ?? dispatch.events;
      return [...original.filter(event => !(['station', 'fence'].includes(event.kind) && recalculated.has(event.place))),
        ...poi.effectivePoiEvents(dispatch)];
    },
    eventsFor(dispatch: DispatchScenario): DispatchEvent[] {
      const changes = this.transferRequests.filter(item => item.documentId === dispatch.id && item.actualAt);
      const window = this.windowFor(dispatch);
      const cutoff = Math.min(parse(this.observedAt(dispatch)), parse(window.end));
      const roadEvents = dispatch.id === 'D26102907103' && this.highwaySampleRecognized ? identifiedHighwaySample : [];
      const effective = [...this.baseEvents(dispatch), ...roadEvents].filter(event => {
        if (event.kind === 'transfer') return false;
        const eventTime = parse(`2026-${event.at.slice(0, 11)}`);
        if (eventTime < parse(window.start) || eventTime > cutoff) return false;
        const vehiclePlate = event.vehicle ? vehiclePlates[event.vehicle] : event.plate;
        if (!vehiclePlate) return true;
        return !changes.some(change => vehiclePlate === change.beforePlate && eventTime > parse(change.actualAt!) || vehiclePlate === change.afterPlate && eventTime < parse(change.actualAt!));
      }).map(event => event.kind === 'highway' ? { ...event, title: /驶离|驶出/.test(event.title) ? '驶出高速' : '驶入高速' } : event);
      const generated: DispatchEvent[] = changes.filter(change => parse(change.actualAt!) <= cutoff && parse(change.actualAt!) >= parse(window.start)).map(change => ({
        id: change.id, stage: 'in_transit', title: '换车事件', at: change.actualAt!.slice(5),
        place: change.coordinate ? '换车前车辆位置' : '暂无定位', coordinate: change.coordinate,
        kind: 'transfer', transfer: { before: change.beforePlate, after: change.afterPlate, source: change.source }, detail: `${change.beforePlate} → ${change.afterPlate}；接口时间 ${change.requestedAt}；实际时间 ${change.actualAt}；${change.source === '停车匹配' ? `两车停车点相距 ${change.distance} 米、同时停车 ${change.overlapMinutes} 分钟，位置取前车停车点。` : '未匹配到停车交会点，按接口时间确定。'}`,
      }));
      if (this.endReason(dispatch) === '超时') generated.push({
        id: `monitor-timeout:${dispatch.id}`, stage: 'arrived', title: '监控超时',
        at: this.windowFor(dispatch).end.slice(5), place: '监控窗口结束', kind: 'gap', risk: '高风险',
        detail: '到监控结束时间仍未全部卸货出围栏；结束原因：超时。',
      });
      return [...effective, ...generated];
    },
    riskFor(dispatch: DispatchScenario) {
      const events = this.eventsFor(dispatch);
      return dispatch.stops.some(stop => usePoiDemo().resolve(dispatch.id, stop).risk === '高风险')
        || events.some(event => event.risk === '高风险') ? '高风险' : events.some(event => event.risk === '低风险') ? '低风险' : '无风险';
    },
    eventsForWaybill(dispatch: DispatchScenario, pickupId: string, deliveryId: string) {
      const stops = [pickupId, deliveryId].map(id => dispatch.stops.find(stop => stop.id === id)?.name).filter((name): name is string => Boolean(name));
      return scopedEvents(this.eventsFor(dispatch), stops.slice(0, 1), stops.slice(1));
    },
    trackStartFor(dispatch: DispatchScenario, pickupId?: string, deliveryId?: string) {
      const events = pickupId && deliveryId ? this.eventsForWaybill(dispatch, pickupId, deliveryId) : this.eventsFor(dispatch);
      const firstFence = events.filter(event => ['station', 'fence'].includes(event.kind) && event.coordinate).sort((a, b) => a.at.localeCompare(b.at))[0];
      return firstFence ? { at: `2026-${firstFence.at.slice(0, 11)}`, coordinate: firstFence.coordinate, source: '首次围栏触碰' as const } : {
        at: dispatch.plannedStart, coordinate: dispatch.stops.find(stop => stop.role === '提货')?.coordinate, source: '计划开始' as const,
      };
    },
    statusForWaybill(dispatch: DispatchScenario, pickupId: string, deliveryId: string): ScenarioStatus {
      const pickup = dispatch.stops.find(stop => stop.id === pickupId)?.name;
      const delivery = dispatch.stops.find(stop => stop.id === deliveryId)?.name;
      if (!pickup || !delivery || this.beforeStart(dispatch)) return '待开始';
      if (this.endReason(dispatch) === '超时') return '已完成';
      return statusFromEvents(this.eventsForWaybill(dispatch, pickupId, deliveryId), [pickup], [delivery]);
    },
    riskForWaybill(dispatch: DispatchScenario, pickupId: string, deliveryId: string) {
      const events = this.eventsForWaybill(dispatch, pickupId, deliveryId);
      return dispatch.stops.some(stop => [pickupId, deliveryId].includes(stop.id) && usePoiDemo().resolve(dispatch.id, stop).risk === '高风险')
        || events.some(event => event.risk === '高风险') ? '高风险' : events.some(event => event.risk === '低风险') ? '低风险' : '无风险';
    },
    requestTransfer(documentId: string, beforePlate: string, afterPlate: string, requestedAt: string, submittedAt: string) {
      const dispatch = this.dispatches.find(item => item.id === documentId || item.waybills.some(waybill => waybill.id === documentId));
      if (!dispatch) return { error: '未找到已监控的运单或调度单' };
      if (!beforePlate || !afterPlate || beforePlate === afterPlate) return { error: '请填写不同的换车前后车牌号' };
      const plates = dispatch.plate.split('、');
      if (!plates.includes(beforePlate) || !plates.includes(afterPlate)) return { error: '车牌号不属于该单据的演示承运车辆' };
      const cutoff = requestedAt || submittedAt;
      if (!Number.isFinite(parse(cutoff)) || !Number.isFinite(parse(submittedAt))) return { error: '请填写有效时间' };
      const window = this.windowFor(dispatch);
      if (parse(cutoff) < parse(window.start) || parse(cutoff) > parse(window.end)) return { error: `换车时间需位于监控窗口 ${window.start}—${window.end}` };
      const existing = this.transferRequests.find(item => item.documentId === dispatch.id && item.beforePlate === beforePlate && item.afterPlate === afterPlate && item.requestedAt === cutoff);
      if (existing) return { record: existing, duplicate: true };
      if (this.transferRequests.some(item => item.documentId === dispatch.id && item.beforePlate === beforePlate && item.afterPlate === afterPlate)) return { error: '该组车辆已有换车请求；冲突更正方式待确认' };
      const searchEnd = parse(submittedAt) < parse(cutoff) ? submittedAt : cutoff;
      const candidate = findTransfer(parkingEvents.filter(item => item.dispatchId === dispatch.id), beforePlate, afterPlate, this.windowFor(dispatch).start, searchEnd, this.distanceMeters, this.overlapMinutes);
      const source = candidate ? '停车匹配' : parse(submittedAt) < parse(cutoff) ? '识别中' : '接口时间';
      const record: TransferRequest = {
        id: `change-${Date.now()}-${this.transferRequests.length + 1}`, documentId: dispatch.id,
        beforePlate, afterPlate, requestedAt: cutoff, submittedAt,
        source,
        actualAt: candidate ? format(candidate.overlapStart) : source === '接口时间' ? cutoff : undefined,
        coordinate: candidate?.before.coordinate ?? (source === '接口时间' ? frontPositionAt(dispatch.id, beforePlate, cutoff) : undefined),
        distance: candidate?.distance, overlapMinutes: candidate?.overlapMinutes,
        evidenceIds: candidate ? [candidate.before.id, candidate.after.id] : undefined,
        distanceLimit: this.distanceMeters, overlapLimit: this.overlapMinutes,
      };
      this.transferRequests.unshift(record);
      return { record, duplicate: false };
    },
    resolveWaiting(dispatch: DispatchScenario) {
      const now = this.observedAt(dispatch);
      for (const record of this.transferRequests.filter(item => item.documentId === dispatch.id && item.source === '识别中')) {
        const end = parse(now) < parse(record.requestedAt) ? now : record.requestedAt;
        const candidate = findTransfer(parkingEvents.filter(item => item.dispatchId === dispatch.id), record.beforePlate, record.afterPlate, this.windowFor(dispatch).start, end, record.distanceLimit, record.overlapLimit);
        if (candidate) {
          record.source = '停车匹配'; record.actualAt = format(candidate.overlapStart); record.coordinate = candidate.before.coordinate;
          record.distance = candidate.distance; record.overlapMinutes = candidate.overlapMinutes; record.evidenceIds = [candidate.before.id, candidate.after.id];
        } else if (parse(now) >= parse(record.requestedAt)) {
          record.source = '接口时间'; record.actualAt = record.requestedAt; record.coordinate = frontPositionAt(dispatch.id, record.beforePlate, record.requestedAt);
        }
      }
    },
  },
});
