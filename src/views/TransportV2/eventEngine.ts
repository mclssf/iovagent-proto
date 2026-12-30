import {monitoringConfig} from '@/views/Phase1/configBridge';
import {assessmentConfig,simulateAssessment} from '@/views/Phase1/eventAssessment';
import type {P1Event} from '@/views/AgentWork/interface';
import type { CustomerPoi, EventListeners, ListenerCategory, TransportFact, TransportNode, TransportPolicy, TransportWaybill } from '@/views/AgentWork/interface';
import type { DailyTask } from '@/views/AgentWork/dailyTasks';
export const defaultListeners: EventListeners = {
  parking: { enabled: true, minutes: 30, locationCheck: true, whitelist: true, rangeMeters: 500 },
  offline: { enabled: true, minutes: 30, locationCheck: true, whitelist: true, rangeMeters: 500 },
  fence: { enabled: true, roles: ['装货', '卸货', '必经', '建议', '限制'] },
  deviation: { enabled: true, meters: 1000 },
  system: { enabled: true, actions: ['发车', '到达', '信息调整'] },
};
export function listeners(policy: TransportPolicy): EventListeners {
  return JSON.parse(JSON.stringify(policy.listeners || defaultListeners));
}
export function category(fact: TransportFact): ListenerCategory {
  if(fact.monitorType==='weather')return '天气';
  if (fact.category) return fact.category;
  if (/停车/.test(fact.kind)) return '停车';
  if (/离线|中断/.test(fact.kind)) return '离线';
  if (/偏移|偏离/.test(fact.kind)) return '轨迹偏移';
  return '围栏';
}
export function distanceMeters(a: {lat: number; lon: number}, b: {lat: number; lon: number}) {
  const rad = Math.PI / 180;
  const h = Math.sin((b.lat-a.lat)*rad/2)**2 + Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin((b.lon-a.lon)*rad/2)**2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1-h));
}
export function collectionReason(fact: TransportFact, order: TransportWaybill, policy: TransportPolicy): string {
  const cfg = listeners(policy); const type = category(fact); const monitoring = monitoringConfig(policy);
  if (type === '天气') return monitoring.selectedSkills.includes('p1-weather') && monitoring.weather.enabled ? '' : '天气监听关闭';
  const skill = type === '停车' ? 'p1-parking' : type === '离线' ? 'p1-offline' : type === '轨迹偏移' ? 'p1-deviation' : '';
  if (skill && !monitoring.selectedSkills.includes(skill as import('@/views/AgentWork/interface').P1SkillId)) return `${type}任务已停止`;
  if (type === '停车' || type === '离线') {
    const setting = type === '停车' ? cfg.parking : cfg.offline;
    if (!setting.enabled) return `${type}监听已关闭`;
    if (!Number.isFinite(fact.duration) || fact.duration < setting.minutes) return `未达到${type}采集时长`;
  } else if (type === '轨迹偏移') {
    if (!cfg.deviation.enabled) return '轨迹偏移监听已关闭';
    if (!Number.isFinite(fact.deviationMeters) || fact.deviationMeters! <= cfg.deviation.meters) return '未达到偏离距离';
    const minimum = monitoring.deviation.minimumMinutes ?? 0;
    if (minimum && (!Number.isFinite(fact.duration) || fact.duration < minimum)) return '未达到偏离持续时长';
  } else if (type === '客户系统') {
    if (!cfg.system.enabled || !fact.systemAction || !cfg.system.actions.includes(fact.systemAction)) return '未订阅该客户系统事件';
  } else {
    const node = order.nodes.find(n => n.id === fact.nodeId);
    if (!cfg.fence.enabled || !node || !cfg.fence.roles.includes(node.role)) return '未订阅该围栏类型或节点无效';
  }
  return '';
}
export function taskMatches(task: DailyTask, fact: TransportFact): boolean {
  if (!task.enabled || task.trigger !== 'event') return false;
  if(fact.monitorType)return task.monitorSkillId===(fact.monitorType==='weather'?'p1-weather':'p1-late');
  if(task.monitorSkillId==='p1-weather'||task.monitorSkillId==='p1-late')return false;
  if (task.assessmentRole === '状态') return category(fact) === '围栏' || category(fact) === '客户系统';
  if (task.assessmentRole === '循环') return category(fact) === '围栏' && fact.movement === '离开';
  const mapped = category(fact) === '客户系统' ? fact.systemAction==='发车'?'system-departure':fact.systemAction==='到达'?'system-arrival':'system-update' : category(fact) === '停车' ? 'parking' : category(fact) === '离线' ? 'offline' : category(fact) === '轨迹偏移' ? 'deviation' : fact.movement === '离开' ? 'fence-exit' : 'fence-enter';
  return task.eventType === mapped && (!task.fenceId || task.fenceId === fact.nodeId) && (!['parking','offline','deviation'].includes(mapped) || (mapped==='deviation' ? (fact.deviationMeters||0)/1000 : fact.duration) >= task.threshold);
}
function nearby(fact: TransportFact, pois: CustomerPoi[], owner: string, categories: CustomerPoi['categories'][number][], rangeMeters: number) {
  if (!Number.isFinite(fact.lat) || !Number.isFinite(fact.lon)) return undefined;
  return pois.find(p => p.customerId === owner && p.categories.some(c => categories.includes(c)) && distanceMeters({lat:fact.lat!,lon:fact.lon!}, p) <= Math.min(p.radius, rangeMeters));
}
export function orderViolation(policy: TransportPolicy, nodes: TransportNode[], nodeId: string): string {
  const index = nodes.findIndex(n => n.id === nodeId);
  if (index < 0) return '';
  const watched: TransportNode['role'][] = [...(policy.orderedLoading ? ['装货' as const] : []), ...(policy.orderedUnloading ? ['卸货' as const] : []), ...(policy.requiredVia ? ['必经' as const] : [])];
  if (nodes.slice(0, index).some(n => watched.includes(n.role) && n.status !== '已完成')) return '节点顺序不满足：前置必需节点未完成，未更新节点及阶段。';
  return '';
}
export function judgeTask(task: DailyTask, fact: TransportFact, order: TransportWaybill, policy: TransportPolicy, pois: CustomerPoi[], owner: string, whitelist: {poiId?:string;customerId:string;projectId:string;place:string;maxMinutes:number;expires:string}[] = []): { verdict: TransportFact['verdict']; reason: string } {
  const prompt = task.prompt; const type = category(fact);
  if(task.monitorSkillId){
   if(fact.monitorType&&['stage_timeout','node_timeout','late_departure','late_arrival','missing_origin','missing_destination'].includes(fact.monitorType))return {verdict:'异常',reason:fact.reason||fact.evidence};
   if(type==='天气')return {verdict:'异常',reason:'恶劣天气事件直接生成异常。'};
   if(type==='停车'||type==='离线'){const c=monitoringConfig(policy);const k=type==='停车'?'parking':'offline';const a=assessmentConfig(c,k);
    if(!a.enabled)return {verdict:'异常',reason:`${type}持续${fact.duration}分钟达到${c[k].thresholdMinutes}分钟；未开启POI研判。`};
    const event:P1Event={id:fact.id,orderId:order.id,projectId:order.projectId,type:k,phase:'started',occurredAt:Date.parse(fact.time.replace(' ','T')+'+08:00'),receivedAt:Date.now(),address:fact.place,durationMinutes:fact.duration,distanceMeters:0,poiEvidence:fact.poiEvidence,result:'',taskIds:[task.monitorSkillId],configVersion:policy.version};
    fact.poiAssessment=simulateAssessment(event,a);return {verdict:fact.poiAssessment.verdict==='reasonable'?'合理':'待复核',reason:`POI与LLM研判（模拟）：${fact.poiAssessment.reason}`};
   }
   if(type==='轨迹偏移')return {verdict:'异常',reason:`偏离${fact.deviationMeters}米，超过项目容许半径。`};
  }

  const threshold = prompt.match(/(?:超过|超出|达到|满)\s*(\d+)\s*分钟/)?.[1];
  const minutes = threshold ? Number(threshold) : task.threshold;
  const white = type==='停车' && policy.parkingExcludeWhitelist && /白名单/.test(prompt) && Number.isFinite(fact.lat) && Number.isFinite(fact.lon)
    ? pois.find(p => p.customerId === owner && p.categories.includes('白名单') && whitelist.some(w=>w.customerId===owner&&(!w.projectId||w.projectId===order.projectId)&&(w.poiId===p.id||w.place===p.name)&&w.expires>=fact.time.slice(0,10)&&fact.duration<=w.maxMinutes) && distanceMeters({lat:fact.lat!,lon:fact.lon!},p) <= Math.min(p.radius, policy.parkingRangeMeters)) : undefined;
  if (white) return {verdict:'待复核',reason:`位于白名单POI“${white.name}”检测范围，且满足项目、有效期及时长条件；仍需核验授权时段、业务原因及独立证据。白名单位置本身不证明事件合理。`};
  if (type==='离线') {
    const keyword = (policy.offlineExcludeKeywords || '').split(/[,，、\s]+/).map(item => item.trim()).filter(Boolean).find(item => fact.place.includes(item) || fact.evidence.includes(item));
    if (keyword) return {verdict:'合理',reason:`离线地点或证据命中排除关键字“${keyword}”，不作为离线异常。`};
    const poi = policy.offlineExcludePoi ? nearby(fact, pois, owner, ['装货地','卸货地','必经点','建议途经点','限制点','白名单'], policy.offlineRangeMeters) : undefined;
    if (poi) return {verdict:'合理',reason:`位于POI“${poi.name}”排除范围（${policy.offlineRangeMeters}米）内，不作为离线异常。`};
    return {verdict:'待复核',reason:`按任务描述核验${fact.duration}分钟定位缺口；当前缺少独立心跳和隧道证据，无法确定断电或合理失联。`};
  }
  if (type==='停车' && /服务区|吃饭|加油/.test(prompt) && /服务区/.test(fact.place) && /连续/.test(fact.evidence) && fact.duration<Math.max(minutes,1)*2) return {verdict:'合理',reason:'任务要求排除合理休息；服务区位置、连续定位和短时停靠支持休息判断。'};
  const suggest = type==='停车' && policy.parkingSuggestNotify ? nearby(fact, pois, owner, ['建议途经点'], policy.parkingRangeMeters) : undefined;
  if (suggest) return {verdict:'预警',reason:`位于建议途经点“${suggest.name}”${policy.parkingRangeMeters}米范围内，按研判配置通知，不直接认定为异常停车。`};
  if (type==='停车' && fact.duration>=minutes && /异常|预警/.test(prompt)) return {verdict:/异常/.test(prompt)?'异常':'预警',reason:`按任务描述阈值${minutes}分钟，实际停车${fact.duration}分钟。${fact.evidence}`};
  if (type==='轨迹偏移' && /异常|预警/.test(prompt)) return {verdict:/异常/.test(prompt)?'异常':'预警',reason:`任务要求核验轨迹偏移，实际偏离${fact.deviationMeters}米。${fact.evidence}`};
  const node=order.nodes.find(n=>n.id===fact.nodeId);
  if (node?.role==='限制' && /限制|禁入/.test(prompt)) return {verdict:'异常',reason:`任务要求禁止进入限制点；${node.name}发生${fact.movement}事件。`};
  if (node?.role==='建议' && /建议/.test(prompt)) return {verdict:'合理',reason:'按任务描述记录建议途经点通行，不强制认定违规。'};
  return {verdict:'待复核',reason:'该任务描述没有可确定的结论规则；保留证据供人工复核。原型仅支持展示的规则语义，未调用生产大模型。'};
}
export function updateNode(order: TransportWaybill, fact: TransportFact, policy: TransportPolicy): string {
  const node = order.nodes.find(n => n.id === fact.nodeId);
  if (!node || !fact.movement) return '客户系统事实已记录；没有节点级证据，保持节点状态。';
  if (['建议','限制'].includes(node.role)) return '记录途经事件，不纳入装卸必需节点完成条件。';
  const config=monitoringConfig(policy);const state=node.role==='装货'?(fact.movement==='进入'?'loading':'in_transit'):(fact.movement==='进入'?'arrived':'completed');if((node.role==='装货'||node.role==='卸货')&&!config.statusUpdates.includes(state))return '该自动状态更新未勾选，围栏事实保留，节点及阶段显示状态不变。';
  const violation = orderViolation(policy, order.nodes, node.id);
  if (violation) return violation;
  if (node.arrived && fact.time < node.arrived || node.departed && fact.time < node.departed) return '收到早于当前节点状态的历史事件，保留事实，未回退节点。';
  const previousStatus = node.status;
  if (fact.movement === '进入') { node.arrived ||= fact.time; if(node.status!=='已完成') node.status = '执行中'; }
  else { if(!node.arrived) return '缺少进入时间，无法确认离开及节点完成，需复核。'; node.departed ||= fact.time; node.status = '已完成'; }
  if (order.nodes.filter(n=>n.role==='装货').every(n=>n.status==='已完成')) order.actualStart=order.nodes.filter(n=>n.role==='装货').map(n=>n.departed||'').sort().at(-1)||order.actualStart;
  order.coverage = fact.time > order.coverage ? fact.time : order.coverage;
  const required = order.nodes.filter(n => ['装货','卸货','必经'].includes(n.role));
  const done = required.every(n => n.status === '已完成') && order.legs.every(l => l.status === '已完成');
  order.phase = done ? '已结束' : '执行中'; order.monitor = done ? '已结束' : order.monitor;
  if (node.status !== previousStatus) fact.statusChangedTo = state;
  return `${node.name}已记录${fact.movement}时间${fact.time}；节点${node.status}。围栏出入作为节点完成依据，实际装卸作业时间仍需业务记录校验。`;
}
export function roleName(role: TransportNode['role']) { return {装货:'装货地',卸货:'卸货地',必经:'必经点',建议:'建议途经点',限制:'限制点'}[role]; }
