import type { TransportFact, TransportWaybill } from '@/views/AgentWork/interface';
export const riskVerdicts = ['异常', '待复核', '预警'] as const;
export function verdictLabel(verdict: string) { return verdict === '异常' ? '确认异常' : verdict; }
export function riskEvents(order: TransportWaybill): TransportFact[] { return order.facts.filter(f=>riskVerdicts.some(v=>v===f.verdict)); }
export function aggregateRiskOrders(orders: TransportWaybill[], verdict = '') {
  return orders.map(order=>{
    const events=riskEvents(order);
    const counts={abnormal:events.filter(f=>f.verdict==='异常').length,review:events.filter(f=>f.verdict==='待复核').length,warning:events.filter(f=>f.verdict==='预警').length};
    const priority=counts.abnormal?3:counts.review?2:1;
    return {order,events,counts,priority,latest:events.map(f=>f.time).sort().at(-1)||''};
  }).filter(row=>row.events.length&&(!verdict||row.events.some(f=>f.verdict===verdict))).sort((a,b)=>b.priority-a.priority||b.latest.localeCompare(a.latest));
}
