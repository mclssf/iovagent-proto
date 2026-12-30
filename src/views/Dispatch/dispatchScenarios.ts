import { dispatchId, stops, trackCoverage, transferEvents, vehiclePlates, waybills, type DispatchEvent, type DispatchStop, type DispatchWaybill } from './dispatchDemo';

export type ScenarioStatus = '待开始' | '装货中' | '在途' | '已到达' | '已完成';
export type ScenarioRisk = '高风险' | '低风险' | '无风险';
export type ScenarioWaybill = Omit<DispatchWaybill, 'status'> & { status: ScenarioStatus | '已签收' };
export type ScenarioStop = DispatchStop & { city: string };

export interface DispatchScenario {
  id: string;
  customer: string;
  stops: ScenarioStop[];
  waybills: ScenarioWaybill[];
  plannedStart: string;
  plannedEnd: string;
  status: ScenarioStatus;
  risk: ScenarioRisk;
  coverage: number | null;
  plate: string;
  driver: string;
  carrier: string;
  unregisteredPlates?: string[];
  issue: string;
  source: string;
  events: DispatchEvent[];
  createdAt: string;
  departedAt?: string;
  etaByStop?: Record<string, string>;
  currentVehicle?: { plate: string; highway: string; place: string; speedKmh: number; at: string; routePercent: number; coordinate: [number, number] };
}

const sharedStops: ScenarioStop[] = stops.map(stop => ({ ...stop, city: stop.role === '提货' ? '平度' : '赤峰' }));

function scenarioWaybills(prefix: string, status: ScenarioStatus): ScenarioWaybill[] {
  return waybills.map((waybill, index) => ({
    ...waybill,
    id: `${prefix}${String(index + 1).padStart(2, '0')}`,
    status: status === '已完成' ? '已签收' : status === '装货中' && waybill.pickupId === 'P2' ? '待开始' : status === '已到达' && waybill.deliveryId === 'U2' ? '在途' : status,
    upstreamOrderId: `L${prefix.slice(1)}${String(index + 1).padStart(2, '0')}`,
    externalSystemId: `HX-${prefix}${String(index + 1).padStart(2, '0')}`,
  }));
}

function stationEvent(id: string, stopId: string, at: string, count: number): DispatchEvent {
  const stop = sharedStops.find(item => item.id === stopId)!;
  const role = stop.role === '提货' ? '装货' : '卸货';
  return { id, stage: stop.role === '提货' ? 'loading' : 'arrived', title: `${role}点到达`, at, place: stop.name, coordinate: stop.coordinate, kind: 'station', detail: `关联 ${count} 条运单，${at.slice(6)} 到达${role}地。` };
}
function departureEvent(id: string, stopId: string, at: string): DispatchEvent {
  const stop = sharedStops.find(item => item.id === stopId)!;
  return { id, stage: stop.role === '提货' ? 'loading' : 'arrived', title: `${stop.role === '提货' ? '装货' : '卸货'}点驶离围栏`, at, place: stop.name, coordinate: stop.coordinate, kind: 'fence', detail: `${at.slice(6)} 驶离${stop.role === '提货' ? '装货' : '卸货'}点围栏。` };
}

const loadingEvents: DispatchEvent[] = [stationEvent('loading-p1', 'P1', '10-30 08:42', 9)];
const transitEvents: DispatchEvent[] = [
  stationEvent('transit-p1', 'P1', '10-29 08:16', 9),
  stationEvent('transit-p2', 'P2', '10-29 09:42', 1),
  departureEvent('transit-p1-out', 'P1', '10-29 09:50'),
  departureEvent('transit-p2-out', 'P2', '10-29 10:10'),
  { id: 'transit-parking', stage: 'in_transit', title: '超时停车', at: '10-29 19:20—20:08', place: '滨州服务区', kind: 'parking', routePercent: 42, risk: '低风险', detail: '停车 48 分钟，轨迹连续。' },
  { id: 'transit-transfer', stage: 'in_transit', title: '换车事件识别', at: '10-30 01:10—01:41', place: '天津附近交会点', kind: 'transfer', routePercent: 63, detail: '鲁B·C6789 → 津A·B7352；停车点相距 82 米，重合 31 分钟。' },
];
const arrivedEvents: DispatchEvent[] = [
  stationEvent('arrived-p1', 'P1', '10-28 06:12', 9),
  stationEvent('arrived-p2', 'P2', '10-28 07:24', 1),
  departureEvent('arrived-p1-out', 'P1', '10-28 07:28'),
  departureEvent('arrived-p2-out', 'P2', '10-28 07:40'),
  { id: 'arrived-deviation', stage: 'in_transit', title: '轨迹偏移', at: '10-29 15:12—15:35', place: 'G16 丹锡高速承德段', kind: 'deviation', routePercent: 71, risk: '高风险', detail: '实际轨迹偏离规划路线最大 1.1 公里，持续 23 分钟，超过 500 米阈值。' },
  { id: 'arrived-highway', stage: 'in_transit', title: '驶离高速', at: '10-29 17:50', place: '赤峰南收费站', kind: 'highway', routePercent: 90, detail: '经赤峰南收费站驶离 G16 丹锡高速。' },
  stationEvent('arrived-u1', 'U1', '10-29 18:36', 2),
  departureEvent('arrived-u1-out', 'U1', '10-29 21:25'),
];

export const pendingDispatch: DispatchScenario = {
  id: 'D26103007105', customer: '青岛海信', stops: sharedStops,
  waybills: scenarioWaybills('Y01522675', '待开始').slice(0, 2),
  plannedStart: '2026-10-31 08:00', plannedEnd: '2026-11-01 16:00', createdAt: '2026-10-30 08:00',
  status: '待开始', risk: '无风险', coverage: null, plate: '鲁B·H6088', driver: '周立', carrier: '海信物流承运',
  issue: '配载待确认', source: '客户运单导入', events: [],
};

export const scenarioDispatches: DispatchScenario[] = [
  {
    id: 'D26103007107', customer: '青岛海信', stops: sharedStops.filter(stop => ['P1', 'U1'].includes(stop.id)),
    waybills: scenarioWaybills('Y01522677', '待开始').slice(0, 2).map(waybill => ({ ...waybill, pickupId: 'P1', deliveryId: 'U1' })),
    plannedStart: '2026-10-30 10:00', plannedEnd: '2026-10-31 08:00', createdAt: '2026-10-30 07:30',
    status: '待开始', risk: '无风险', coverage: null, plate: '鲁B·L3028', driver: '吴磊', carrier: '海信物流承运',
    issue: '尚未触发装货围栏', source: '客户运单导入', events: [],
  },
  {
    id: 'D26102707106', customer: '青岛海信', stops: sharedStops.filter(stop => ['P1', 'P2', 'U1'].includes(stop.id)),
    waybills: scenarioWaybills('Y01522676', '待开始').slice(0, 2).map((waybill, index) => index ? { ...waybill, pickupId: 'P2', deliveryId: 'U1' } : waybill),
    plannedStart: '2026-10-27 08:00', plannedEnd: '2026-10-28 08:00', createdAt: '2026-10-27 06:00',
    status: '待开始', risk: '无风险', coverage: null, plate: '鲁B·K3027', driver: '陈师傅', carrier: '海信物流承运',
    issue: '监控超时', source: '监控规则', events: [stationEvent('timeout-p1', 'P1', '10-27 08:30', 1), departureEvent('timeout-p1-out', 'P1', '10-27 09:00')],
  },
  {
    id: 'D26103007101', customer: '青岛海信', stops: sharedStops, waybills: scenarioWaybills('Y01522671', '待开始'),
    plannedStart: '2026-10-30 16:30', plannedEnd: '2026-11-01 11:00', createdAt: '2026-10-29 16:18',
    status: '待开始', risk: '无风险', coverage: null, plate: '鲁B·G6235', driver: '李德全', carrier: '海信物流承运',
    currentVehicle: { plate: '鲁B·G6235', highway: '未上高速', place: '平度冰箱 CDC 厂区库', speedKmh: 0, at: '2026-10-30 15:42', routePercent: 2, coordinate: [120.131809, 36.533777] },
    etaByStop: { P1: '2026-10-30 17:05', P2: '2026-10-30 16:30' },
    issue: '无异常', source: '无', events: [],
  },
  {
    id: 'D26103007102', customer: '青岛海信', stops: sharedStops, waybills: scenarioWaybills('Y01522672', '装货中'),
    plannedStart: '2026-10-30 08:30', plannedEnd: '2026-11-01 08:00', createdAt: '2026-10-29 17:45',
    status: '装货中', risk: '无风险', coverage: null, plate: '鲁B·E5298', driver: '孙明', carrier: '海信物流承运',
    currentVehicle: { plate: '鲁B·E5298', highway: '未上高速', place: sharedStops.find(stop => stop.id === 'P1')!.name, speedKmh: 0, at: '2026-10-30 11:17', routePercent: 6, coordinate: sharedStops.find(stop => stop.id === 'P1')!.coordinate },
    issue: '无异常', source: '无', events: loadingEvents,
  },
  {
    id: 'D26102907103', customer: '青岛海信', stops: sharedStops, waybills: scenarioWaybills('Y01522673', '在途'),
    plannedStart: '2026-10-29 08:00', plannedEnd: '2026-10-31 11:00', createdAt: '2026-10-28 17:32', departedAt: '2026-10-29 10:10',
    status: '在途', risk: '低风险', coverage: 97.2, plate: '鲁B·C6789、津A·B7352', driver: '王志强、张海涛', carrier: '海信物流承运',
    currentVehicle: { plate: '鲁B·C6789', highway: 'G16 丹锡高速', place: '承德双滦区高速段', speedKmh: 76, at: '2026-10-30 09:36', routePercent: 78, coordinate: [117.879, 40.998] },
    etaByStop: { U1: '2026-10-31 11:45', U2: '2026-10-31 10:50' },
    issue: '滨州服务区超时停车 1 次', source: '规则预警', events: transitEvents,
  },
  {
    id: 'D26102807104', customer: '青岛海信', stops: sharedStops, waybills: scenarioWaybills('Y01522674', '已到达'),
    plannedStart: '2026-10-28 06:00', plannedEnd: '2026-10-30 11:30', createdAt: '2026-10-27 18:24', departedAt: '2026-10-28 07:40',
    status: '已到达', risk: '高风险', coverage: 99.1, plate: '鲁B·D2186', driver: '赵海峰', carrier: '海信物流承运',
    currentVehicle: { plate: '鲁B·D2186', highway: '未上高速', place: '赤峰全达家电附近', speedKmh: 0, at: '2026-10-29 21:10', routePercent: 95, coordinate: [119.013377, 42.350999] },
    issue: '轨迹偏移 1 处', source: 'GPS分析', events: arrivedEvents,
  },
];

export const primaryDispatch = {
  id: dispatchId, customer: '青岛海信', stops: sharedStops,
  waybills, plannedStart: '2026-10-25 13:30', plannedEnd: '2026-10-26 11:00', createdAt: '2026-10-23 09:18',
  status: '已完成' as ScenarioStatus, risk: '高风险' as ScenarioRisk, coverage: trackCoverage().percent,
  plate: `${vehiclePlates.A}、${vehiclePlates.B}`, driver: '刘建国、张海涛', carrier: '海信物流承运', unregisteredPlates: [vehiclePlates.B],
  issue: '异常停车 1 次、轨迹缺失 2 处、轨迹偏移 1 处', source: 'GPS分析', events: [
    ...transferEvents,
    departureEvent('pickup-1-out', 'P1', '10-25 14:12'),
    departureEvent('pickup-2-out', 'P2', '10-25 14:25'),
    departureEvent('delivery-1-out', 'U1', '10-26 09:05'),
    departureEvent('delivery-2-out', 'U2', '10-26 11:55'),
  ],
};

export const allDispatches: DispatchScenario[] = [primaryDispatch, ...scenarioDispatches];
export const allDispatchWaybills = allDispatches.flatMap(dispatch => dispatch.waybills.map(waybill => ({ dispatch, waybill })));
export function dispatchForWaybill(waybillId: string) { return allDispatches.find(dispatch => dispatch.waybills.some(waybill => waybill.id === waybillId)); }
export function stopForWaybill(dispatch: DispatchScenario, stopId: string): ScenarioStop | undefined { return dispatch.stops.find(stop => stop.id === stopId); }
