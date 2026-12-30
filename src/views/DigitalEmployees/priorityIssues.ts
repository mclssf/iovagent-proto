import type { TransportFact } from '@/views/AgentWork/interface';
import type { Coordinate, DispatchEvent } from '@/views/Dispatch/dispatchDemo';
import { priorityTypes, type IssueGroup, type MonitorIssue, type MonitoredOrder, type PriorityType } from './types';

export function factPriority(fact: TransportFact): PriorityType | undefined {
  if (fact.monitorType === 'late_departure' || fact.monitorType === 'late_arrival') return '晚发晚到';
  if (fact.monitorType === 'missing_origin' || fact.monitorType === 'missing_destination') return '未经过起终点';
  if (fact.monitorType === 'weather' || fact.category === '天气') return '恶劣天气';
  if (fact.category === '离线' || /离线|定位更新中断|轨迹缺失/.test(fact.kind)) return '在途离线';
  if (fact.category === '轨迹偏移' || /偏移|偏离/.test(fact.kind)) return '线路偏离';
}

const eventLocations: Record<string, Coordinate> = {
  'gap-a': [118.2354, 37.4437],
  'gap-b': [117.8572, 40.9792],
  'deviation-a': [118.1186, 37.4892],
  'arrived-deviation': [117.8814, 40.9880],
  'transit-parking': [118.1047, 37.5321],
};

export function eventEvidence(event: DispatchEvent) {
  const kilometers = event.detail.match(/最大\s*([\d.]+)\s*公里/);
  const meters = event.detail.match(/最大\s*(\d+)\s*米/);
  const coordinate = event.coordinate ?? eventLocations[event.id];
  const nearby = event.id === 'parking-a' ? [{ name: '平度工业园', category: '工厂', distanceMeters: 82, inside: false }]
    : event.id === 'transit-parking' ? [{ name: '滨州服务区', category: '高速服务区', distanceMeters: 10, inside: true }]
    : event.kind === 'gap' && coordinate ? [{ name: event.poiAssessment?.nearby ?? '高速沿线', category: '高速道路', distanceMeters: 20, inside: false }] : undefined;
  return {
    coordinate, location: coordinate ? { coordinate } : undefined,
    evidence: { at: event.at, minutes: Number(event.detail.match(/(\d+)\s*分钟/)?.[1]) || undefined,
      distanceMeters: kilometers ? Math.round(Number(kilometers[1]) * 1000) : meters ? Number(meters[1]) : undefined, nearby },
  };
}

export function priorityGroups(groups: IssueGroup[]) {
  return groups.filter(group => group.issues[0].priority)
    .sort((a, b) => priorityTypes.indexOf(a.issues[0].priority!) - priorityTypes.indexOf(b.issues[0].priority!));
}

export function priorityTotals(groups: IssueGroup[]) {
  return { groups: groups.length, orders: new Set(groups.flatMap(group => group.orderIds)).size };
}

export function evidenceLine(issue: MonitorIssue) {
  const evidence = issue.evidence;
  return [evidence?.at, issue.place, evidence?.minutes ? `${issue.priority === '晚发晚到' ? issue.typeLabel : '持续'} ${evidence.minutes} 分钟` : '',
    evidence?.distanceMeters ? `最大偏离 ${evidence.distanceMeters} 米` : ''].filter(Boolean).join(' · ');
}

// The preview uses fixed samples for alerts without recorded weather or threshold-time positions.
export function demoPrioritySamples(orders: MonitoredOrder[], poi: ReturnType<typeof import('@/views/Dispatch/poiDemo').usePoiDemo>, graceMinutes: number, skillIds?: string[]) {
  const latePoi = poi.records.find(record => record.id === 'catalog:0');
  const plannedAt = Date.parse('2026-10-29T17:00:00+08:00');
  const enteredAt = Date.parse('2026-10-29T18:36:00+08:00');
  const samples: MonitorIssue[] = [];
  for (const order of orders) {
    if (latePoi?.coordinate && /^Y015226740[1-2]$/.test(order.id) && (!skillIds || skillIds.includes('p1-late'))) {
      samples.push({ id: `assistant-demo:late:${order.id}`, orderId: order.id, category: '其他在途异常',
        priority: '晚发晚到', typeLabel: '晚到', place: latePoi.name, high: true, poiId: latePoi.id,
        description: '计划 17:00 到货，车辆 18:36 进入卸货地围栏。',
        location: { coordinate: latePoi.coordinate, address: latePoi.address, mapCoordinate: latePoi.mapCoordinate },
        evidence: { at: '10-29 18:36', eta: '2026-10-29 18:40', minutes: (enteredAt - plannedAt) / 60000,
          late: { kind: 'lateArrival', plannedAt, enteredAt, thresholdAt: plannedAt + graceMinutes * 60000,
            thresholdPoint: graceMinutes === 60 ? [119.00185, 42.35047] : undefined } } });
    }
    if (/^Y015226730[1-2]$/.test(order.id) && (!skillIds || skillIds.includes('p1-weather'))) {
      samples.push({ id: `assistant-demo:weather:${order.id}`, orderId: order.id, category: '其他在途异常',
        priority: '恶劣天气', typeLabel: '大雾', place: '承德双滦区高速段', high: true,
        description: '运输线路经过大雾预警区域，建议核实司机行驶情况。',
        location: { coordinate: [117.879, 40.998] }, evidence: { at: '10-30 09:35' } });
    }
  }
  return samples;
}
