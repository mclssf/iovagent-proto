import type { Order, P1Event, P1Order } from '../interface';
import type { Trip } from '../waste/records';
import type { Place, Review } from '../waste/risk';
import { duration } from '../waste/risk';
import { minute } from '../waste/records';
import { caseEvidence, caseId } from './sample';
import type { Boundary, OrderContext, Point, RiskPlace, Scope } from './model';

export interface Inputs {
  scope: Scope; order: Order; now: number; archived: boolean;
  trip?: Trip; review?: Review; places?: Place[];
  privatePlaces?: RiskPlace[];
  monitored?: P1Order; events: P1Event[]; coordinates: Record<string, Point>;
}
function registeredArea(place: Place): Boundary {
  const polygon = Array.from({ length: 48 }, (_, i): Point => {
    const angle = Math.PI * i / 24;
    return [place.lon + place.radius * Math.cos(angle) / (111320 * Math.cos(place.lat * Math.PI / 180)),
      place.lat + place.radius * Math.sin(angle) / 111320];
  });
  return { id: place.name, name: place.name, polygon, precision: 10, type: '客户区域', source: '企业知识库 · 重点关注围栏' };
}

export function readContext(input: Inputs): OrderContext {
  const { scope, order, now, monitored, trip, review } = input;
  const archive = input.archived && order.id === caseId;
  const start = archive ? Date.parse(order.startTime.replace(' ', 'T') + ':00+08:00')
    : trip?.depart ?? monitored?.departedAt ?? monitored?.enteredAt ?? 0;
  const end = archive ? start + 172 * minute : trip && trip.acceptance !== '在途'
    ? start + 150 * minute : monitored?.completedAt;
  const cutoff = Math.min(now, end || now);
  const leg = archive ? 'AB' : order.id + '-1';
  const cargo = archive ? '粉煤灰' : trip?.material || order.sourceFields?.find(f => /货物名称|物料/.test(f.label))?.value || '';
  const context: OrderContext = {
    scope, route: order.route, plate: order.plate, cargo, start, cutoff,
    legs: start && cutoff >= start ? [{ id: leg, order: order.id, plate: order.plate, from: start, to: cutoff }] : [],
    plans: [], missing: [], observations: [], boundaries: [],
    trackSource: archive || monitored?.actualTrack?.length ? '定位记录' : trip?.stop?.position ? '途经路线' : '无轨迹',
    rules: { scene: trip || archive || /固废|粉煤灰|炉渣|脱硫石膏/.test(cargo) ? '固废运输' : '通用运输',
      minutes: monitored?.config.parking.thresholdMinutes || 15, meters: 100, area: '水岸及客户区域' },
    rulesVersion: 'R' + (monitored?.config.version ?? 1), revision: '',
  };
  const { plans, missing, observations } = context;
  if (archive) {
    Object.assign(context, caseEvidence(start));
    plans.push('电厂A 出厂记录、接收点B 预约与磅单 B-061');
    missing.push('15:05–15:42 定位中断，临水停车缺现场记录');
  } else {
    context.boundaries = input.places?.filter(p => p.focus && p.radius > 0).map(registeredArea) || [];
    missing.push('未接入连续岸线数据');
    if (trip) {
      plans.push('约定接收：' + trip.receiver.name + (trip.received != null && !trip.conflict ? '，实收 ' + trip.received + ' 吨' : '，收方磅单待核'));
      const e = trip.stop;
      if (e?.orderId === order.id && e.projectId === scope.project && e.position && e.occurredAt <= cutoff) {
        const to = Math.min(cutoff, e.occurredAt + duration(trip, cutoff) * minute);
        const point: Point = [e.position.lon, e.position.lat];
        const confirmed = e.poiEvidence?.normalActivityConfirmed && e.poiEvidence.durationMatches
          ? '本单预约及排队时长已核对' : review?.conclusion === '合理停靠' ? review.history[review.history.length - 1]?.text : '';
        observations.push({ id: e.id, number: 1, leg, plate: order.plate, eventId: 3, kind: '停车', address: e.address,
          alert: review && !review.closed ? review.reason : undefined,
          path: [point], precision: 10, source: '本单停车事件', from: e.occurredAt, to,
          proof: confirmed ? { order: order.id, from: e.occurredAt, to: e.receivedAt, center: point, radius: 20, text: confirmed } : undefined });
        if (review) plans.push('点位核查：' + (review.conclusion || review.reason));
      }
      missing.push('无逐点原始轨迹，仅核对已定位的事件');
    } else if (monitored && monitored.projectId === scope.project && monitored.id === scope.order) {
      plans.push('装卸围栏：' + monitored.origin.name + '、' + monitored.destination.name);
      if (monitored.network?.status === 'unregistered') missing.push('车辆未入网');
      else input.events.forEach((e, i) => {
        if (e.projectId !== scope.project || e.orderId !== scope.order || e.phase !== 'started' || e.occurredAt > cutoff) return;
        const kind = e.type === 'offline' ? '缺口' : e.type === 'deviation' ? '偏离' : e.type === 'parking' ? '停车' : undefined;
        if (!kind) return;
        const position = input.coordinates[e.id] || (e.position && monitored.origin.coordinateSystem === 'gcj02'
          ? [e.position.lon, e.position.lat] as Point : undefined);
        const from = e.occurredAt - e.durationMinutes * minute;
        if (from < start) { missing.push('跨承运区间事件未计入'); return; }
        observations.push({ id: e.id, number: observations.length + 1, leg, plate: order.plate, eventId: i + 1,
          kind, address: e.address, from, to: e.occurredAt, precision: 10, source: '在途监听 · ' + e.result,
          path: position && kind !== '缺口' ? [position] : [] });
        if (e.assessment) plans.push(e.assessment.reason);
      });
      if (!monitored.actualTrack?.length) missing.push('无完整定位序列');
    }
    if (!start) missing.push('缺少可确认的本单承运起点');
    if (!context.boundaries.length) missing.push('无已登记的敏感区域边界');
    if (!observations.length) missing.push('缺少可关联的本单轨迹事件');
    else if (observations.some(e => !e.path.length)) missing.push('部分事件缺少有效坐标');
  }
  for (const p of input.privatePlaces || []) {
    if (!p.reported || p.route !== order.route) continue;
    const [lon,lat] = p.position;
    context.boundaries.push({
      ...registeredArea({ name:p.name, lon, lat, radius:p.radius }),
      id:p.id, source:'企业知识库 · 用户标注', privatePoint:true,
    });
  }
  if (context.boundaries.length) context.missing = missing.filter(m => m !== '无已登记的敏感区域边界');
  context.revision = JSON.stringify([order.startTime, order.status, context.rulesVersion, plans, context.boundaries, observations]);
  return context;
}

export const wasteQuestion = '分析这条固废运单沿途的水岸等敏感区域，结合异常停车和计划停靠，找出需要优先核查的倾倒风险线索，并在地图上说明依据。';
export const genericQuestions = ['检查沿途异常停车及周边敏感区域。', '核对计划外停靠与实际装卸地点。', '解释这条运单最需要关注的运输风险。'];
export function recommend(ctx: OrderContext) {
  return ctx.rules.scene === '固废运输'
    ? { source: '根据货物信息推荐', prompts: [wasteQuestion, ...genericQuestions.slice(1)] }
    : { source: '根据运输事件推荐', prompts: genericQuestions };
}
