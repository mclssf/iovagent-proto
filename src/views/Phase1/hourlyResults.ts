import type { P1Log, P1SkillId, TransportFact, TransportWaybill } from '@/views/AgentWork/interface';
import { parseLocal } from './catalog';

const hour = 3_600_000;
const highVerdicts = ['异常', '待复核', '预警'];
type RiskRow = { id: string; orderId: string; type: string; parameters: string; at: number; risk: '高风险' | '低风险'; basis: string };

function activeDuring(logs: P1Log[], start: number, end: number) {
  let openedAt = 0;
  for (const log of [...logs].sort((a, b) => a.at - b.at || (a.kind === '结束' ? -1 : b.kind === '结束' ? 1 : 0))) {
    if (log.kind === '开始' && !openedAt) openedAt = log.at;
    if (log.kind === '结束' && openedAt) {
      if (openedAt < end && log.at > start) return true;
      openedAt = 0;
    }
  }
  return openedAt > 0 && openedAt < end;
}

function firstVerdict(fact: TransportFact) {
  return fact.history?.find((item) => highVerdicts.includes(item.verdict) || item.verdict === '合理')?.verdict || fact.verdict;
}

function riskRow(order: TransportWaybill, fact: TransportFact): RiskRow | undefined {
  if (/恢复|解除/.test(fact.kind)) return;
  const verdict = firstVerdict(fact);
  if (verdict !== '合理' && !highVerdicts.includes(verdict)) return;
  return {
    id: fact.id, orderId: order.id, type: fact.kind,
    parameters: [fact.place, fact.duration ? '持续' + fact.duration + '分钟' : '', fact.deviationMeters ? '偏离' + fact.deviationMeters + '米' : ''].filter(Boolean).join(' · '),
    at: parseLocal(fact.time), risk: verdict === '合理' ? '低风险' : '高风险',
    basis: fact.history?.[0]?.reason || fact.reason || fact.evidence,
  };
}

export function hourlyResults(logs: P1Log[], orders: TransportWaybill[], projectId: string, taskId: P1SkillId, now: number, orderId = '') {
  const scopedOrders = orders.filter((order) => order.projectId === projectId && (!orderId || order.id === orderId));
  const byOrder = new Map(scopedOrders.map((order) => [order.id, order]));
  const scopedLogs = logs.filter((log) => log.projectId === projectId && log.taskId === taskId && byOrder.has(log.orderId));
  if (!scopedLogs.length) return [];
  const lastEnd = Math.floor(now / hour) * hour;
  const first = Math.floor(Math.min(...scopedLogs.map((log) => log.at)) / hour) * hour;
  const reports = [];
  for (let start = first; start < lastEnd; start += hour) {
    const end = start + hour;
    const within = (at: number) => at >= start && at < end;
    const hourLogs = scopedLogs.filter((log) => within(log.at));
    const orderIds = scopedOrders.filter((order) => activeDuring(scopedLogs.filter((log) => log.orderId === order.id), start, end) || hourLogs.some((log) => log.orderId === order.id && log.kind === '基础事件')).map((order) => order.id);
    const eventLogs = hourLogs.filter((log) => log.kind === '基础事件');
    const eventCount = new Set(eventLogs.map((log) => {
      const factId = log.text.split(' · ')[0];
      return byOrder.get(log.orderId)?.facts.some((fact) => fact.id === factId) ? log.orderId + ':' + factId : log.id;
    })).size;
    const facts = [...new Map(eventLogs.map((log) => {
      const order = byOrder.get(log.orderId)!;
      const fact = order.facts.find((item) => item.id === log.text.split(' · ')[0]);
      return [log.orderId + '-' + (fact?.id || log.id), { log, order, fact }] as const;
    })).values()].filter((item) => item.fact);
    const updateRows = taskId === 'p1-status' ? facts.filter(({ fact }) => Boolean(fact?.statusChangedTo)).map(({ log, fact }) => ({
      orderId: log.orderId, fence: fact!.place, direction: fact!.movement || '围栏事件', state: fact!.statusChangedTo || '', at: parseLocal(fact!.time),
    })) : [];
    const riskRows: RiskRow[] = taskId === 'p1-status' || taskId === 'p1-late' || taskId === 'p1-weather' ? [] : facts.flatMap(({ order, fact }) => {
      const row = riskRow(order, fact!);
      return row ? [row] : [];
    });
    if (taskId === 'p1-late' || taskId === 'p1-weather') for (const order of scopedOrders) for (const fact of order.facts) {
      if (!within(parseLocal(fact.time))) continue;
      if (taskId === 'p1-weather' ? fact.monitorType !== 'weather' : !['late_departure', 'late_arrival', 'missing_origin', 'missing_destination'].includes(fact.monitorType || '')) continue;
      const row = riskRow(order, fact);
      if (row && !riskRows.some((item) => item.id === row.id && item.orderId === row.orderId)) riskRows.push(row);
    }
    if (!orderIds.length && !eventLogs.length && !riskRows.length && !updateRows.length) continue;
    reports.push({ id: projectId + '-' + taskId + '-' + start, start, end, orderIds, events: eventCount, updates: updateRows.length,
      highRisk: riskRows.filter((row) => row.risk === '高风险').length, lowRisk: riskRows.filter((row) => row.risk === '低风险').length, updateRows, riskRows });
  }
  return reports.reverse();
}
