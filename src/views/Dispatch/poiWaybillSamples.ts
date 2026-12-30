import { stops, waybills, type Coordinate } from './dispatchDemo';
import type { DispatchScenario } from './dispatchScenarios';
import type { PoiInput } from './poiDemo';

export const poiSampleProject = 'P-HX';
export const poiSampleNow = '2026-10-30 12:00';
const recentCreatedAt = '2026-10-30 08:20';

export const poiWaybillSamples = [
  { id: 'coordinates-match', label: '带坐标 · 命中已有 POI', name: '赤峰全达家电仓',
    address: '内蒙古自治区赤峰市红山区物流园东门', coordinate: [119.0138, 42.3515] as Coordinate },
  { id: 'coordinates-nearby', label: '带坐标 · 未命中，附近有候选', name: '全达物流收货口',
    address: '赤峰市红山区物流园东门 3 号口', coordinate: [119.0151, 42.3522] as Coordinate },
  { id: 'coordinates-new', label: '带坐标 · 未命中，新增地点', name: '赤峰远郊收货仓',
    address: '赤峰市松山区物流大道 28 号', coordinate: [119.068, 42.39] as Coordinate },
  { id: 'no-coordinates-match', label: '无坐标 · 继承库中风险', name: '赤峰全达家电',
    address: '物流园东门' },
  { id: 'score-90', label: '无坐标 · 信任分 90', name: '红山物流北库',
    address: '物流园北库', parsedCoordinate: [119.01395, 42.3516] as Coordinate, score: 90, hasPrefecture: false },
  { id: 'score-with-city', label: '无坐标 · 低于 90 分，有地级信息', name: '红山物流南库',
    address: '赤峰市物流园南库', parsedCoordinate: [119.01525, 42.35225] as Coordinate, score: 89, hasPrefecture: true },
  { id: 'score-without-city', label: '无坐标 · 低于 90 分，无地级信息', name: '物流园西门仓',
    address: '物流园西门', parsedCoordinate: [119.01528, 42.35222] as Coordinate, score: 89, hasPrefecture: false },
  { id: 'late-pickup', label: '无坐标 · 装货地低风险，验证晚发晚到', name: '平度北门装货仓',
    address: '青岛市平度海信产业园北门 6 号库', parsedCoordinate: [120.106, 36.57845] as Coordinate, score: 89, hasPrefecture: true },
] as const;

export type PoiWaybillSample = typeof poiWaybillSamples[number];
export function sampleInput(sample: PoiWaybillSample): PoiInput {
  return { name: sample.name, address: sample.address, coordinate: 'coordinate' in sample ? sample.coordinate : undefined };
}

export function poiSampleDispatch(sample: PoiWaybillSample, older = false): DispatchScenario {
  const pickup = { ...stops[0]!, city: '平度' };
  const delivery = { ...stops[2]!, city: '赤峰' };
  const id = `POI-${poiWaybillSamples.indexOf(sample) + 1}${older ? '-历史' : ''}`;
  const changed = sample.id === 'late-pickup' ? pickup : delivery;
  changed.name = sample.name;
  changed.coordinate = 'coordinate' in sample ? sample.coordinate
    : 'parsedCoordinate' in sample ? sample.parsedCoordinate : stops[2]!.coordinate;
  const date = older ? '2026-10-22' : '2026-10-30';
  return {
    id, customer: '青岛海信', stops: [pickup, delivery],
    waybills: [{ ...waybills[0]!, id, status: '待开始', upstreamOrderId: id, externalSystemId: id, pickupId: pickup.id, deliveryId: delivery.id }],
    createdAt: older ? `${date} 08:20` : recentCreatedAt,
    plannedStart: `${date} 09:00`, plannedEnd: `${date} 20:00`,
    status: '待开始', risk: '无风险', coverage: null, plate: '鲁B·K3027', driver: '陈师傅',
    carrier: '海信物流承运', issue: '地点解析演示', source: '客户运单导入', events: [],
  };
}
