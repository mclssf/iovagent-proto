import type { Order, TimelineEvent } from '../interface';
import { chinaTime, day, midnight, minute } from '../waste/records';
import type { Boundary, Observation, Point } from './model';

// An archived, anonymised case, independent of the operating ledger and dispatch KPIs.
export const caseId = 'GF-A01';
const plate = '苏A58217';
export const loadPoint: Point = [118.939, 32.146];
const stop: Point = [118.9671, 32.1662];
const pass: Point = [118.976, 32.1654];
const lost: Point = [118.982, 32.151];
const resumed: Point = [119.03, 32.135];
export const receiver: Point = [119.071, 32.137];
export const rawSections: Point[][] = [
  [loadPoint, [118.946,32.1461], [118.952,32.151], [118.951,32.159], [118.958,32.162], [118.964,32.165], stop,
    [118.969,32.1658], pass, [118.981,32.164], [118.982,32.161], lost],
  [resumed, [119.041,32.139], [119.049,32.141], [119.062,32.135], receiver],
];

export function sampleOrder(now: number): Order {
  const date = chinaTime(midnight(now) - day).slice(0, 10);
  return {
    id: caseId, plate, driver: '陈师傅', carrier: '承运单位 A', factory: '电厂A', route: '电厂A → 资源化接收点B',
    startTime: date + ' 13:40', updated: date + ' 16:32', eta: date + ' 16:40',
    source: '匿名核查档案', status: '已完成', risk: '低风险', issue: '计划外停车 · 定位中断',
    sourceFields: [{ label: '货物', value: '粉煤灰' }, { label: '接收预约', value: '16:00–16:40' },
      { label: '接收凭证', value: 'B-061 · 16:24 过磅' }],
  };
}

export function caseEvidence(start: number) {
  const at = (offset: number) => start + offset * minute;
  const event = (id: string, number: number, kind: Observation['kind'], address: string, from: number, to: number, path: Point[]): Observation => ({
    id, number, eventId: number + 1, plate, leg: 'AB', kind, address, from: at(from), to: at(to), path,
    precision: 6, source: kind === '缺口' ? '定位中断前后两次上报' : '车载定位 · 30 秒采样',
  });
  const observations = [
    event('bank-stop', 1, '停车', '滨水路段西侧', 30, 56, [stop]),
    event('bank-pass', 2, '经过', '滨水路段东侧', 60, 62, [[118.973,32.1656], pass, [118.979,32.165]]),
    event('track-gap', 3, '缺口', '东线区间', 85, 122, [lost, resumed]),
    event('receipt', 4, '停车', '资源化接收点B', 145, 170, [receiver]),
  ];
  observations[3].proof = {
    order: caseId, center: receiver, radius: 120, from: at(140), to: at(180),
    text: '16:00–16:40 接收预约、16:24 磅单 B-061 与本单匹配',
  };
  const boundaries: Boundary[] = [
    { id: 'bank', name: '滨水岸线', type: '水岸', source: '人工标注岸线', precision: 5,
      polygon: [[118.962,32.166604],[118.968,32.166604],[118.979,32.166],[118.980,32.169],[118.962,32.169]] },
    { id: 'yard', name: '接收点B围栏', type: '客户区域', source: '本单接收点登记范围', precision: 5,
      polygon: [[119.070,32.1363],[119.072,32.1363],[119.072,32.1377],[119.070,32.1377]] },
  ];
  return { observations, boundaries };
}

export function sampleTimeline(start: string): TimelineEvent[] {
  const { observations } = caseEvidence(Date.parse(start.replace(' ', 'T') + ':00+08:00'));
  return [
    { id: 1, type: 'normal', title: '重车出厂', place: '电厂A', time: start, desc: '装载粉煤灰，驶往资源化接收点B。' },
    ...observations.map((e, i): TimelineEvent => ({
      id: e.eventId!, title: ['计划外停车','沿岸行驶','定位中断','到厂停车'][i],
      type: i === 0 ? 'stop' : i === 2 ? 'risk' : 'normal', place: e.address,
      time: chinaTime(e.from).slice(11) + ' - ' + chinaTime(e.to).slice(11),
      desc: ['连续停车 26 分钟，未匹配到登记节点。','车辆持续行驶，无停车。','37 分钟无有效定位，区间行为未知。', e.proof?.text][i]!,
    })),
    { id: 6, type: 'normal', title: '完成签收', place: '资源化接收点B', time: '16:32', desc: '已收到签收回执。' },
  ];
}
