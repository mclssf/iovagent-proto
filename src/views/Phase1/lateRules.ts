import type { DailyTask } from '@/views/AgentWork/dailyTasks';
import type { P1Config, TransportFact, TransportWaybill } from '@/views/AgentWork/interface';
import { dateText } from './catalog';
import { monitorLog, stamp } from './monitorRuntime';

function passage(order: TransportWaybill, role: '装货' | '卸货') {
  return order.facts.some((fact) => !fact.retired && fact.category === '围栏' && order.nodes.some((node) => node.id === fact.nodeId && node.role === role) && Boolean(fact.movement));
}

function anomaly(order: TransportWaybill, tasks: DailyTask[], type: NonNullable<TransportFact['monitorType']>, name: string, at: number, evidence: string, version: number) {
  const id = `${order.id}-${type}`;
  if (order.facts.some((fact) => fact.id === id)) return;
  const fact: TransportFact = {
    id, monitorType: type, category: '客户系统', kind: name, place: '', time: dateText(at), duration: 0,
    verdict: '异常', evidence, reason: evidence, disposition: '待处理', revision: 1,
    taskNames: ['晚发晚到监听'], listenerVersion: version,
  };
  order.facts.push(fact);
  monitorLog(tasks, order, 'p1-late', '结果', `${id}：${evidence}`, at, `late-${id}`);
}

export function checkLateTimers(order: TransportWaybill, config: P1Config, tasks: DailyTask[], now: number) {
  if (!config.selectedSkills.includes('p1-late') || !order.initialized || order.monitor !== '运行中') return;
  const loads = order.nodes.filter((node) => node.role === '装货');
  const unloads = order.nodes.filter((node) => node.role === '卸货');
  const departure = loads.map((node) => stamp(node.planned)).filter(Boolean).sort((a, b) => b - a)[0];
  const arrival = unloads.map((node) => stamp(node.planned)).filter(Boolean).sort((a, b) => b - a)[0];
  const departed = Boolean(order.actualStart || loads.some((node) => node.departed) || order.facts.some((fact) => fact.systemAction === '发车'));
  const arrived = Boolean(unloads.some((node) => node.arrived || node.departed) || order.facts.some((fact) => fact.systemAction === '到达') || order.phase === '已结束');
  if (config.lateDeparture.enabled && departure && !config.fenceTargets.includes('origin')) monitorLog(tasks, order, 'p1-late', '失败', '起始地围栏未启用，晚发计时未执行。', now, `late-source-${order.id}-origin-v${config.version}`);
  if (config.lateArrival.enabled && arrival && !config.fenceTargets.includes('destination')) monitorLog(tasks, order, 'p1-late', '失败', '目的地围栏未启用，晚到计时未执行。', now, `late-source-${order.id}-destination-v${config.version}`);
  if (config.lateDeparture.enabled && config.fenceTargets.includes('origin') && departure && now > departure + config.lateDeparture.graceMinutes * 60000 && !departed && !arrived) {
    anomaly(order, tasks, 'late_departure', '晚发', now, `计划出发${dateText(departure)}，宽限${config.lateDeparture.graceMinutes}分钟，尚无发车事实。`, config.version);
  }
  if (config.lateArrival.enabled && config.fenceTargets.includes('destination') && arrival && now > arrival + config.lateArrival.graceMinutes * 60000 && !arrived) {
    anomaly(order, tasks, 'late_arrival', '晚到', now, `计划到达${dateText(arrival)}，宽限${config.lateArrival.graceMinutes}分钟，尚无到达事实。`, config.version);
  }
}

export function checkPassage(order: TransportWaybill, config: P1Config, tasks: DailyTask[], now: number) {
  if (!config.selectedSkills.includes('p1-late') || !order.initialized || order.monitoringSession?.stoppedAt) return;
  const checks = config.passageChecks || { origin: true, destination: true };
  const started = order.nodes.some((node) => node.role === '装货' && node.status !== '待执行') || Boolean(order.actualStart);
  const arrived = order.nodes.some((node) => node.role === '卸货' && node.status !== '待执行') || order.phase === '已结束';
  if (checks.origin && started && !passage(order, '装货')) anomaly(order, tasks, 'missing_origin', '未抵达起点', now, '状态已推进，尚未取得起始地进出围栏记录。', config.version);
  if (checks.destination && arrived && !passage(order, '卸货')) anomaly(order, tasks, 'missing_destination', '未抵达终点', now, '状态已推进，尚未取得目的地进出围栏记录。', config.version);
}

export function correctLateTimers(order: TransportWaybill, config: P1Config) {
  const milestones = [
    { type: 'late_departure', time: order.actualStart || order.nodes.filter((node) => node.role === '装货').map((node) => node.departed).filter(Boolean).sort().at(-1), planned: order.nodes.filter((node) => node.role === '装货').map((node) => stamp(node.planned)).sort((a, b) => b - a)[0], grace: config.lateDeparture.graceMinutes },
    { type: 'late_arrival', time: order.nodes.filter((node) => node.role === '卸货').map((node) => node.arrived).filter(Boolean).sort()[0], planned: order.nodes.filter((node) => node.role === '卸货').map((node) => stamp(node.planned)).sort((a, b) => b - a)[0], grace: config.lateArrival.graceMinutes },
  ];
  for (const item of milestones) {
    const fact = order.facts.find((candidate) => candidate.monitorType === item.type && !candidate.corrected);
    if (!fact || !item.time || !item.planned || stamp(item.time) > item.planned + item.grace * 60000) continue;
    fact.history ||= [];
    fact.history.push({ revision: fact.revision, verdict: fact.verdict, reason: fact.reason, policyVersion: fact.listenerVersion || config.version });
    fact.corrected = true;
    fact.verdict = '合理';
    fact.disposition = '已结案';
    fact.revision++;
    fact.reason = `补录的实际时间${item.time}证明原晚点判断不成立；原结论保留在历史记录中。`;
  }
}
