import type { P1Config, Order, TimelineEvent } from '../interface';
import { simulateAssessment } from '@/views/Phase1/eventAssessment';
import { chinaTime, dateOf, day, minute, origin, type Trip } from './records';

export const defaultRules = {
  radius: 200, days: 30, minDays: 2, minVehicles: 2, minTrips: 3, notify: true,
  duty: '13800000018', manager: '13900000029', timeout: 15,
};
export type WasteRules = typeof defaultRules;
export interface Place {
  name: string; lon: number; lat: number; radius: number; focus?: boolean;
  permit?: { material: string; purpose: string; until: string; since: number };
}
export const initialPlaces = (): Place[] => [
  { name: '南线 03 号点', lon: 118.874, lat: 32.009, radius: 80 },
  { name: '东线 02 号点', lon: 118.986, lat: 32.151, radius: 80, focus: true },
];
export interface Notice {
  level: '当班运营' | '值班主管'; at: number; phone: string; body: string; status: '已送达' | '失败' | '未发送'; reason: string;
}
export type Conclusion = '合理停靠' | '异常去向已核实' | '证据不足继续跟进';
export interface Review {
  event: string; order: string; site: string; at: number; deadline: number; reason: string;
  notices: Notice[]; taken?: number; closed?: number; conclusion?: Conclusion;
  history: { time: number; operator: string; text: string }[];
}
export const phase = (r: Review) => r.closed ? '已办结' : r.taken ? '核查中' : '待接手';
export const duration = (t: Trip, now: number) => !t.stop ? 0 : t.ongoing
  ? Math.max(0, Math.floor((now - t.stop.occurredAt) / minute)) : t.stop.durationMinutes;

function distance(a: Place, b: { lon: number; lat: number }) {
  return 111320 * Math.hypot((a.lon - b.lon) * Math.cos(b.lat * Math.PI / 180), a.lat - b.lat);
}

export function matchPlace(places: Place[], t: Trip, rules: WasteRules): Place | undefined {
  const stop = t.stop!;
  const pos = stop.position;
  if (!pos) return;
  const nearest = places.map(place => ({ place, meters: distance(place, pos) })).sort((a,b) => a.meters - b.meters);
  const match = nearest.find(p => p.meters <= p.place.radius) ?? nearest.find(p => p.meters <= rules.radius);
  if (match) return match.place;
  const place = { ...pos, name: stop.address, radius: 0 };
  places.push(place);
  return place;
}

export type Finding = { trip: Trip; site?: string; reason: string; status: '合理停靠' | '资料待核' | '观察中' | '优先核查' | '待核查' };
export function investigate(trips: Trip[], places: Place[], reviews: Record<string, Review>, config: P1Config, now: number) {
  const rules = config.waste ?? defaultRules;
  const findings: Finding[] = [];
  const seen = new Set<string>();
  for (const trip of trips.filter(t => t.stop).sort((a,b) => a.stop!.occurredAt - b.stop!.occurredAt)) {
    const stop = trip.stop!;
    if (seen.has(stop.id) || !trip.depart || stop.occurredAt < trip.depart ||
      (!reviews[trip.id] && duration(trip, now) < config.parking.thresholdMinutes)) continue;
    seen.add(stop.id);
    if (!stop.position) {
      findings.push({ trip, status: '资料待核', reason: '有效定位不足，不能确认停车地点' });
      continue;
    }
    const assessment = simulateAssessment(stop, config.assessments.parking);
    if (config.assessments.parking.enabled && assessment.verdict === 'reasonable') {
      findings.push({ trip, status: '合理停靠', reason: '预约单与候场记录相符，停留时长合理' });
      continue;
    }
    const place = matchPlace(places, trip, rules)!;
    const site = place.name;
    const permit = place.permit;
    const permitted = permit && permit.since <= stop.occurredAt && permit.until >= dateOf(stop.occurredAt)
      && permit.material === trip.material && distance(place, stop.position) <= place.radius;
    if (reviews[trip.id]?.conclusion === '合理停靠' || permitted) {
      const conflict = permitted && (trip.offline || trip.deviation);
      findings.push({ trip, site, status: conflict ? '资料待核' : '合理停靠', reason: conflict ? '停靠许可与运输证据冲突' : permitted ? permit.purpose : '运营已核实合理停靠' });
      continue;
    }
    const matches = findings.filter(f => f.site === site && !['合理停靠','资料待核'].includes(f.status)
      && f.trip.stop!.occurredAt >= stop.occurredAt - rules.days * day).map(f => f.trip).concat(trip);
    const repeated = new Set(matches.map(t => t.id)).size >= rules.minTrips &&
      new Set(matches.map(t => t.plate)).size >= rules.minVehicles &&
      new Set(matches.map(t => dateOf(t.stop!.occurredAt))).size >= rules.minDays;
    const evidence = trip.deviation ? '持续偏航 ' + trip.deviation + ' 公里' : trip.offline ? '异常离线后恢复' : '';
    const priority = place.focus || repeated && evidence;
    findings.push({ trip, site, status: priority ? '优先核查' : repeated ? '待核查' : '观察中',
      reason: [place.focus ? '命中重点关注点位' : repeated ? '多车重复停靠' : '首次或零散停靠', evidence].filter(Boolean).join('，') });
  }
  return findings;
}

export function notify(review: Review, config: P1Config, at: number, level: Notice['level'], retry = false) {
  if (review.closed || (!retry && review.notices.some(n => n.level === level))) return;
  const rules = config.waste ?? defaultRules;
  const phone = level === '当班运营' ? rules.duty : rules.manager;
  const reason = !rules.notify ? '未开启短信' : !phone ? '未配置联系人' : '';
  const failed = !retry && level === '当班运营' && review.order === 'GF-018';
  review.notices.push({
    level, at, phone: phone ? phone.slice(0,3) + '****' + phone.slice(-4) : '—',
    body: `【华东一厂】${review.order} 在${review.site}停车达到 ${config.parking.thresholdMinutes} 分钟，${review.reason}。请进入异常运单核查去向。`,
    status: reason ? '未发送' : failed ? '失败' : '已送达', reason: reason || (failed ? '运营商回执超时' : ''),
  });
}

export function presentOrder(t: Trip, review?: Review, finding?: Finding): Order {
  const active = review && !review.closed;
  const check = !review && ['资料待核','待核查'].includes(finding?.status);
  return {
    id: t.id, plate: t.plate, driver: t.driver, carrier: t.carrier, route: origin.name + ' → ' + t.receiver.name,
    factory: origin.name, status: t.acceptance === '已签收' ? '已完成' : t.acceptance === '在途' ? '在途' : '已到达',
    risk: active ? '高风险' : check ? '低风险' : '无风险',
    issue: review ? phase(review) + ' · ' + (review.conclusion || review.reason) : finding?.reason || '—',
    source: t.stop ? '智能轨迹分析' : '地磅记录', startTime: chinaTime(t.depart),
    updated: chinaTime(review?.closed ?? t.stop?.receivedAt ?? t.depart), eta: chinaTime(t.depart + 150 * minute),
  };
}

export function timeline(t: Trip, now: number, finding?: Finding, review?: Review): TimelineEvent[] {
  const list: TimelineEvent[] = [{ id: 1, type: 'normal', title: '重车出厂', time: chinaTime(t.depart), place: origin.name, desc: t.material + ' ' + t.weight.toFixed(2) + ' 吨' }];
  if (t.stop) list.push({ id: 3, type: 'stop', title: '在途停车', time: chinaTime(t.stop.occurredAt), place: t.stop.address,
    desc: `停留 ${duration(t, now)} 分钟 · ${review?.conclusion || finding?.reason || '停车记录'}`,
    agentVerdict: review ? phase(review) : finding?.status, agentTone: review && !review.closed ? 'red' : 'gray' });
  if (t.acceptance !== '在途') list.push({ id: 6, type: 'normal', title: t.acceptance, time: chinaTime(t.depart + 150 * minute), place: t.receiver.name, desc: t.received == null ? '收货重量待核对' : '实收 ' + t.received.toFixed(2) + ' 吨' });
  return list;
}
