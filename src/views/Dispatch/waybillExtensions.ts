import type { DispatchEvent } from './dispatchDemo';
import { stopForWaybill, type DispatchScenario, type ScenarioWaybill } from './dispatchScenarios';

export const waybillExtensionFields = {
  shipmentNetKg: { label: '发车净重', category: '预设基础字段', kind: 'weight' },
  deliveryNetKg: { label: '交货单净重', category: '预设基础字段', kind: 'weight' },
  shipmentGrossKg: { label: '发运毛重', category: '预设基础字段', kind: 'weight' },
  ratedLoadKg: { label: '车辆核定载质量', category: '预设基础字段', kind: 'weight' },
  estimatedArrival: { label: '预计到货时间', category: '预设基础字段', kind: 'date' },
  actualDeparture: { label: '实际发车时间', category: '预设基础字段', kind: 'date' },
  actualArrival: { label: '实际到货时间', category: '预设基础字段', kind: 'date' },
  departureDeviation: { label: '发车偏差', category: '预设计算字段', kind: 'minutes' },
  arrivalDeviation: { label: '到货偏差', category: '预设计算字段', kind: 'minutes' },
  tripGrossKg: { label: '车次发运毛重', category: '预设计算字段', kind: 'weight' },
  orderType: { label: 'CIS 订单类型', category: '自定义基础字段', kind: 'text' },
  orderSource: { label: '订单来源', category: '自定义基础字段', kind: 'text' },
  dispatchMode: { label: '调度模式', category: '自定义基础字段', kind: 'text' },
  orderRegion: { label: '订单区域标识', category: '自定义基础字段', kind: 'text' },
  fullLoad: { label: '车次满载判定', category: '自定义计算字段', kind: 'text' },
} as const;

export type WaybillExtensionId = keyof typeof waybillExtensionFields;
export type WaybillExtensionValues = Partial<Record<WaybillExtensionId, string | number>>;
export const waybillExtensionIds = Object.keys(waybillExtensionFields) as WaybillExtensionId[];

const demoRatedLoads: Record<string, number> = {
  D26102707106: 3500,
  D26103007102: 7500,
  D26102807104: 5500,
};
const numberFormat = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 1 });

function scenarioTime(dispatch: DispatchScenario, time?: string) {
  return time ? `${dispatch.plannedStart.slice(0, 4)}-${time.slice(0, 11)}` : undefined;
}

function differenceMinutes(actual: string | undefined, scheduled: string) {
  if (!actual) return undefined;
  const parse = (value: string) => Date.parse(`${value.replace(' ', 'T')}:00+08:00`);
  const difference = (parse(actual) - parse(scheduled)) / 60_000;
  return Number.isFinite(difference) ? Math.round(difference) : undefined;
}

// The scenario's cargo weights provide a baseline for the mock net and gross weights.
// The gross weight adds 4 kg of mock packaging per piece.
function demoGrossKg(waybill: ScenarioWaybill) {
  return Number(waybill.weightKg) + waybill.pieces * 4;
}

export function getWaybillExtensionValues(
  dispatch: DispatchScenario,
  waybill: ScenarioWaybill,
  events: DispatchEvent[],
): WaybillExtensionValues {
  const pickup = stopForWaybill(dispatch, waybill.pickupId)?.name;
  const delivery = stopForWaybill(dispatch, waybill.deliveryId)?.name;
  const pickupExit = events.find(event => event.place === pickup && event.stage === 'loading' && event.kind === 'fence' && event.title.includes('驶离'));
  const deliveryArrival = events.find(event => event.place === delivery && event.stage === 'arrived' && event.kind === 'station');
  const deliveryPlan = dispatch.events.find(event => event.place === delivery && event.stage === 'arrived' && event.kind === 'station')?.plannedAt;
  const actualDeparture = scenarioTime(dispatch, pickupExit?.at);
  const actualArrival = scenarioTime(dispatch, deliveryArrival?.at);
  const estimatedArrival = scenarioTime(dispatch, deliveryPlan) ?? dispatch.plannedEnd;
  const ratedLoadKg = demoRatedLoads[dispatch.id];
  // The rated-load fixtures cover single-vehicle dispatches, where the dispatch is one trip.
  const tripGrossKg = actualDeparture && ratedLoadKg
    ? dispatch.waybills.reduce((total, item) => total + demoGrossKg(item), 0)
    : undefined;
  const readCustom = (id: WaybillExtensionId) => waybill.customFields.find(field => field.label === waybillExtensionFields[id].label)?.value;

  return {
    shipmentNetKg: actualDeparture ? Number(waybill.weightKg) : undefined,
    deliveryNetKg: Number(waybill.weightKg),
    shipmentGrossKg: actualDeparture ? demoGrossKg(waybill) : undefined,
    ratedLoadKg,
    estimatedArrival,
    actualDeparture,
    actualArrival,
    departureDeviation: differenceMinutes(actualDeparture, dispatch.plannedStart),
    arrivalDeviation: differenceMinutes(actualArrival, estimatedArrival),
    tripGrossKg,
    orderType: readCustom('orderType'),
    orderSource: readCustom('orderSource'),
    dispatchMode: readCustom('dispatchMode'),
    orderRegion: readCustom('orderRegion'),
    fullLoad: ratedLoadKg && tripGrossKg !== undefined ? (tripGrossKg / ratedLoadKg >= 0.8 ? '满载' : '未满载') : undefined,
  };
}

export function formatWaybillExtensionValue(id: WaybillExtensionId, value: string | number | undefined) {
  if (value === undefined || value === '') return '—';
  if (typeof value === 'string') return value;
  if (!Number.isFinite(value)) return '—';
  const kind = waybillExtensionFields[id].kind;
  if (kind === 'weight') return `${numberFormat.format(value)} kg`;
  if (kind === 'minutes') return `${value > 0 ? '+' : ''}${numberFormat.format(value)} 分钟`;
  return numberFormat.format(value);
}
