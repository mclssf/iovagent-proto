import type { TransportWaybill } from '@/views/AgentWork/interface';
import { eventEvidence, evidenceLine, factPriority } from './priorityIssues';
import { vehiclePlates, type Coordinate, type DispatchEvent } from '@/views/Dispatch/dispatchDemo';
import { useMonitoringDemo } from '@/views/Dispatch/monitoringDemo';
import { sensitiveAreaState } from '@/views/AgentWork/views/knowledgeBase/sensitiveAreaStore';
import type { DispatchScenario, ScenarioStop } from '@/views/Dispatch/dispatchScenarios';
import { areaDisplayName } from '@/views/AgentWork/views/knowledgeBase/mockData';
import { poiDistance, poiLabel, usePoiDemo } from '@/views/Dispatch/poiDemo';
import type { MonitorRules, MonitoredOrder, MonitorIssue, IssueGroup, IssueLocation, IssueLocationCard, IssueNoticeCardData } from './types';

const minute = 60_000;
const time = (date?: string) => date ? Date.parse(date.replace(' ', 'T') + '+08:00') : NaN;
const eventTime = (at: string) => time(`2026-${at.slice(0, 11)}`);
export const stages = ['待开始', '装货中', '在途', '已到达', '已完成'] as const;

function stopForecast(dispatch: DispatchScenario, stop: ScenarioStop | undefined, events: DispatchEvent[]) {
  if (!stop) return;
  const eta = dispatch.etaByStop?.[stop.id];
  const hasReached = events.some(event => event.place === stop.name && (event.kind === 'station' || event.kind === 'fence'));
  if (!eta || hasReached) return;
  const stopPlan = dispatch.events.find(event => event.place === stop.name && event.kind === 'station' && event.plannedAt)?.plannedAt;
  const plannedAt = stopPlan ? `${dispatch.plannedStart.slice(0, 4)}-${stopPlan.slice(0, 11)}`
    : stop.role === '提货' ? dispatch.plannedStart : dispatch.plannedEnd;
  return { place: stop.name, plannedAt, eta };
}

export interface MonitorSnapshot { orders: MonitoredOrder[]; issues: MonitorIssue[] }

export function monitorSnapshot(projectId: string, rules: MonitorRules, transportOrders: TransportWaybill[], observedAt: string,
  demo: ReturnType<typeof useMonitoringDemo>, poi: ReturnType<typeof usePoiDemo>, skillIds?: string[], timing?: { load: boolean; unload: boolean }): MonitorSnapshot {
  const orders = new Map<string, MonitoredOrder>();
  const issues = new Map<string, MonitorIssue>();

  function addOrder(order: MonitoredOrder) {
    if (rules.scope === 'open' && order.status === '已完成') return false;
    orders.set(order.id, order);
    return true;
  }

  function addIssue(orderId: string, key: string, category: MonitorIssue['category'], place: string, description: string, high = false, skillId = 'route-risk-expert', context: Pick<MonitorIssue, 'poiId' | 'coordinate' | 'driverPlate' | 'location' | 'typeLabel' | 'priority' | 'evidence'> = {}) {
    if (skillIds && !skillIds.includes(skillId)) return;
    const id = JSON.stringify([orderId, category === '异常停车' ? '敏感点风险' : category, key]);
    issues.set(id, { id, orderId, category, place, description, high, ...context });
  }

  function checkSensitiveStop(orderId: string, eventId: string, coordinate: Coordinate | undefined, evidence: MonitorIssue['evidence'], driverPlate?: string) {
    if (!coordinate || !coordinate.every(Number.isFinite) || (skillIds && !skillIds.includes('p1-parking'))) return;
    for (const area of sensitiveAreaState.areas) {
      if (area.status !== 'active' || (area.stayThresholdMin > 0 && (evidence?.minutes ?? 0) < area.stayThresholdMin)) continue;
      const distance = poiDistance(coordinate, [area.lng, area.lat]);
      if (distance > area.radiusM) continue;
      const description = `车辆停车位置命中敏感区域，距离中心 ${distance} 米，区域半径 ${area.radiusM} 米。`;
      addIssue(orderId, `${eventId}:${area.id}`, '敏感点异常', areaDisplayName(area), description, true, 'p1-parking',
        { priority: '敏感点异常', poiId: area.id, coordinate, driverPlate, location: { address: area.address, coordinate },
          evidence });
    }
  }

  function dwell(orderId: string, key: string, place: string, loading: boolean, began: number, ended: number, location?: IssueLocation) {
    if (timing && !(loading ? timing.load : timing.unload)) return;
    const length = Math.floor((ended - began) / minute);
    const limit = loading ? rules.loadMinutes : rules.unloadMinutes;
    if (length >= limit) addIssue(orderId, key, loading ? '装货地超时' : '卸货地超时', place, `在场 ${length} 分钟，达到 ${limit} 分钟时效阈值。`, true, 'p1-late', { location });
  }

  if (projectId === 'P-HX') for (const dispatch of demo.dispatches) {
    const cutoff = Math.min(time(demo.observedAt(dispatch)), time(demo.windowFor(dispatch).end));
    for (const order of dispatch.waybills) {
      const pickup = dispatch.stops.find(stop => stop.id === order.pickupId);
      const delivery = dispatch.stops.find(stop => stop.id === order.deliveryId);
      const events = demo.eventsForWaybill(dispatch, order.pickupId, order.deliveryId);
      if (!addOrder({ id: order.id, dispatchId: dispatch.id, status: demo.statusForWaybill(dispatch, order.pickupId, order.deliveryId),
        route: [pickup?.city, delivery?.city].filter(Boolean).join(' → ') || '线路待补录',
        forecasts: { load: stopForecast(dispatch, pickup, events), unload: stopForecast(dispatch, delivery, events) },
        plate: dispatch.currentVehicle?.plate ?? dispatch.plate, driver: dispatch.driver, carrier: dispatch.carrier })) continue;
      for (const stop of [pickup, delivery]) {
        if (!stop) continue;
        const point = poi.resolve(dispatch.id, stop);
        const label = poiLabel(point);
        const location = { address: point.address, coordinate: point.coordinate, mapCoordinate: point.mapCoordinate };
        const entered = events.find(event => event.place === stop.name && event.kind === 'station');
        const poiId = poi.placeId(point.key) ?? undefined;
        const passedPoints = events.flatMap(event => event.place === stop.name && event.coordinate ? [event.coordinate] : []);
        // The timed-out waybill has one replay point outside the original address match.
        if (point.key === 'D26102707106:U1') passedPoints.push([119.01514, 42.35225]);
        if (point.missedAt) addIssue(order.id, point.key + ':missed', '其他在途异常', label,
          `监控截止时未触发${stop.role === '提货' ? '起点装货地' : '终点卸货地'}围栏，请核对车辆实际经过的位置。`, true, 'p1-late',
          { poiId, location, priority: '未经过起终点', typeLabel: stop.role === '提货' ? '未经过起点' : '未经过终点',
            evidence: { at: point.missedAt, passedPoints } });
        if (point.risk === '高风险') addIssue(order.id, point.key, '地址解析高风险', label,
          '运单地址缺少定位信息，候选位置需人工核验。', true, 'route-risk-expert',
          { poiId, location: { ...location, candidate: true }, evidence: { passedPoints } });
        if (!entered) continue;
        const left = events.find(event => event.place === stop.name && event.title.includes('驶离') && eventTime(event.at) >= eventTime(entered.at));
        dwell(order.id, point.key + entered.id, label, stop.role === '提货', eventTime(entered.at), left ? eventTime(left.at) : cutoff, location);
      }

      for (const event of events) {
        const driverPlate = event.plate ?? (event.vehicle ? vehiclePlates[event.vehicle] : undefined);
        const context = eventEvidence(event);
        if (event.kind === 'parking') {
          checkSensitiveStop(order.id, event.id, context.coordinate, context.evidence, driverPlate);
          const length = Number(event.detail.match(/(\d+)\s*分钟/)?.[1]);
          if (dispatch.id === 'D26102306604' && event.id === 'parking-a') {
            addIssue(order.id, event.id, '异常停车', '平度工业园临停区',
              `车牌 ${vehiclePlates.A} 在非计划地点停留 ${length} 分钟，请核实停车原因。`, true, 'p1-parking',
              { ...context, driverPlate, priority: '超时停车' });
          } else if (length >= rules.parkingMinutes) {
            addIssue(order.id, event.id, '超时停车风险', event.place,
              `停车 ${length} 分钟，阈值 ${rules.parkingMinutes} 分钟。${event.poiAssessment?.basis ?? ''}`, event.risk === '高风险', 'p1-parking',
              { ...context, driverPlate, priority: '超时停车' });
          }
        } else if (event.risk && event.risk !== '无风险') {
          const skillId = event.title === '监控超时' || event.kind === 'late' ? 'p1-late' : event.kind === 'gap' ? 'p1-offline'
            : event.kind === 'deviation' ? 'p1-deviation' : 'route-risk-expert';
          const priority = event.title === '监控超时' ? undefined : event.kind === 'late' ? '晚发晚到' : event.kind === 'gap' ? '在途离线' : event.kind === 'deviation' ? '线路偏离' : undefined;
          addIssue(order.id, event.id, '其他在途异常', event.place, event.detail, event.risk === '高风险', skillId,
            { ...context, driverPlate, typeLabel: event.title, priority });
        }
      }
    }
  }

  for (const order of transportOrders) {
    if (order.projectId !== projectId || orders.has(order.id)) continue;
    const pickups = order.nodes.filter(node => node.role === '装货');
    const deliveries = order.nodes.filter(node => node.role === '卸货');
    const moved = Boolean(order.actualStart) || pickups.some(node => node.departed);
    const status = order.phase === '已结束' ? '已完成' : deliveries.some(node => node.arrived) ? '已到达'
      : moved ? '在途' : pickups.some(node => node.arrived || node.started) ? '装货中' : '待开始';
    if (!addOrder({ id: order.id, route: [pickups[0]?.name, deliveries.at(-1)?.name].filter(Boolean).join(' → ') || '线路待补录', plate: order.plate, status })) continue;
    for (const node of [...pickups, ...deliveries]) {
      const end = node.departed || node.finished || (node.status === '执行中' ? observedAt : undefined);
      dwell(order.id, node.id, node.name, node.role === '装货', time(node.arrived), time(end), { coordinate: node.lon || node.lat ? [node.lon, node.lat] : undefined });
    }
    for (const fact of order.facts) {
      if (fact.retired || fact.corrected || fact.disposition === '已结案') continue;
      const coordinate = fact.lon != null && fact.lat != null ? [fact.lon, fact.lat] as [number, number] : undefined;
      const evidence = { at: fact.time, minutes: fact.duration, distanceMeters: fact.deviationMeters,
        nearby: fact.poiEvidence?.pois ?? fact.poiAssessment?.pois };
      const parking = fact.category === '停车' || /停车/.test(fact.kind);
      if (parking) checkSensitiveStop(order.id, fact.id, coordinate, evidence);
      if (fact.verdict === '合理') continue;
      if (parking && (fact.duration >= rules.parkingMinutes || fact.verdict === '异常')) {
        addIssue(order.id, fact.id, fact.verdict === '异常' ? '异常停车' : '超时停车风险', fact.place, fact.evidence,
          fact.verdict === '异常', 'p1-parking', { coordinate, location: { coordinate }, priority: '超时停车', evidence });
      } else if (!parking && !['node_timeout', 'stage_timeout'].includes(fact.monitorType) && ['异常', '预警', '待复核'].includes(fact.verdict)) {
        const priority = factPriority(fact);
        const skillId = priority === '恶劣天气' ? 'p1-weather'
          : fact.monitorType ? 'p1-late'
          : /离线|定位更新中断|轨迹缺失/.test(fact.kind) ? 'p1-offline'
          : /偏移|偏离/.test(fact.kind) ? 'p1-deviation' : 'route-risk-expert';
        const origin = fact.monitorType === 'late_departure' || fact.monitorType === 'missing_origin';
        const endpoint = priority === '晚发晚到' || priority === '未经过起终点';
        const node = endpoint ? (order.nodes.find(item => item.id === fact.nodeId) ?? (origin ? pickups : deliveries)
          .slice().sort((left, right) => time(right.planned) - time(left.planned))[0]) : undefined;
        const place = node ? poi.records.find(point => point.type === (origin ? '装货地' : '卸货地')
          && (!point.projectId || point.projectId === projectId) && [point.name, ...point.aliases].includes(node.name)) : undefined;
        const entered = node ? order.facts.find(item => item.nodeId === node.id && item.category === '围栏' && item.movement === '进入') : undefined;
        const plannedAt = time(node?.planned);
        const grace = fact.evidence.match(/宽限(\d+)分钟/);
        const thresholdAt = grace ? plannedAt + Number(grace[1]) * minute : NaN;
        const atThreshold = Number.isFinite(thresholdAt) ? order.facts.find(item => time(item.time) === thresholdAt
          && item.lat != null && item.lon != null && item.category !== '围栏') : undefined;
        const late = priority === '晚发晚到' && Number.isFinite(plannedAt) ? {
          kind: origin ? 'lateDeparture' as const : 'lateArrival' as const,
          plannedAt, thresholdAt, enteredAt: time(entered?.time ?? node?.arrived) || undefined,
          thresholdPoint: atThreshold ? [atThreshold.lon!, atThreshold.lat!] as [number, number] : undefined,
        } : undefined;
        const passedPoints = node ? order.facts.flatMap(item =>
          item.nodeId === node.id && item.movement === '进入' && item.lat != null && item.lon != null ? [[item.lon, item.lat] as [number, number]] : []) : undefined;
        const location = place?.coordinate ? { coordinate: place.coordinate, mapCoordinate: place.mapCoordinate, address: place.address }
          : { coordinate: coordinate ?? (node && (node.lon || node.lat) ? [node.lon, node.lat] as [number, number] : undefined) };
        addIssue(order.id, fact.id, '其他在途异常', fact.place || node?.name || '地点待核对', fact.evidence, fact.verdict === '异常', skillId,
          { typeLabel: fact.kind, priority, evidence: { ...evidence, late, passedPoints }, poiId: place?.id, location });
      }
    }
  }
  return { orders: [...orders.values()], issues: [...issues.values()] };
}

export function groupIssues(issues: MonitorIssue[]): IssueGroup[] {
  const groups = new Map<string, MonitorIssue[]>();
  for (const issue of issues) {
    const key = issue.category === '地址解析高风险' && issue.poiId ? JSON.stringify([issue.category, issue.poiId])
      : JSON.stringify(issue.category === '其他在途异常' && issue.priority
      ? [issue.category, issue.place, issue.poiId, issue.priority, issue.evidence?.late?.kind]
      : [issue.category, issue.place, issue.poiId]);
    const items = groups.get(key) ?? [];
    items.push(issue);
    groups.set(key, items);
  }
  return [...groups.entries()].map(([id, items]) => ({
    id, category: items[0].category, place: items[0].place, issues: items,
    orderIds: [...new Set(items.map(item => item.orderId))],
    description: [...new Set(items.map(item => item.description))].slice(0, 2).join(' '),
    high: items.some(item => item.high),
  })).sort((a, b) => Number(b.high) - Number(a.high) || b.orderIds.length - a.orderIds.length);
}

export function issueLocationCards(groups: IssueGroup[]): IssueLocationCard[] {
  return groups.flatMap(group => {
    const locations = group.issues.flatMap(issue => issue.location ? [issue.location] : []);
    const location = locations.find(item => item.coordinate) ?? locations[0];
    if (!location) return [];
    return [{ ...location, id: group.id, name: group.place, category: group.category, count: group.orderIds.length }];
  });
}

export function issueNoticeCards(groups: IssueGroup[]): IssueNoticeCardData[] {
  const locations = new Map(issueLocationCards(groups).map(location => [location.id, location]));
  return groups.map(group => {
    const types = [...new Set(group.issues.flatMap(issue => issue.typeLabel ? [issue.typeLabel] : []))];
    return {
      id: group.id, category: group.category, riskType: types.length && (group.issues[0].priority === '晚发晚到' || group.issues[0].priority === '未经过起终点') ? types.join('、')
        : group.issues[0].priority ?? (types.join('、') || group.category),
      etaByOrder: group.issues[0].priority === '晚发晚到'
        ? Object.fromEntries(group.issues.flatMap(issue => issue.evidence?.eta ? [[issue.orderId, issue.evidence.eta]] : [])) : undefined,
      priority: group.issues[0].priority,
      detail: evidenceLine(group.issues[0]),
      place: group.place, high: group.high, description: group.description,
      orderIds: group.orderIds, location: locations.get(group.id),
    };
  });
}
