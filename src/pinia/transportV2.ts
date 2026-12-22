import {makePreparation,verifyNodeTime,findCustomerPoi,parseTime,formatTime,type PreparationMode} from '@/views/TransportV2/preparation';
import {listeners} from '@/views/TransportV2/eventEngine';
import {applyMonitoring} from '@/views/Phase1/configBridge';import {parseRuleRequest} from '@/views/Phase1/ruleLanguage';
import {ensureMonitorTasks,monitorLog,tickMonitoring,session,stopSession} from '@/views/Phase1/monitorRuntime';
import {checkPassage,correctLateTimers} from '@/views/Phase1/lateRules';
import {monitoringConfig} from '@/views/Phase1/configBridge';
import {taskRule} from '@/views/Phase1/ruleLanguage';
import { useAgentDailyTasks } from './agentDailyTasks';
import { category, collectionReason, defaultListeners, judgeTask, orderViolation, taskMatches, updateNode } from '@/views/TransportV2/eventEngine';
import { transportStages } from '@/views/TransportV2/stages';
import { defineStore } from 'pinia';
import type { CustomerPoi, PoiCategory, ProjectOverviewVersion, TransportConfigProposal, TransportFact, TransportNode, TransportPolicy, TransportScenario, TransportWaybill } from '@/views/AgentWork/interface';

export const scenarios: TransportScenario[] = ['一装一卸', '一装多卸', '多装一卸', '多装多卸', '必经点', '倒短', '换车中转', '循环单', '后补单'];
export function describeProject(policy: TransportPolicy): string {
  const on = (enabled: boolean) => enabled ? '启用' : '未启用';
  const listeners = policy.listeners;
  return [
    `本项目按${policy.loadingMode}组织装卸，路线偏好为${policy.routePreference}，${policy.cycle ? '按循环单执行' : '不是循环单'}。`,
    `历史数据不全窗口为${policy.historyHours}小时，最长监听时效为${policy.maxListenHours}小时。`,
    `有序装货校验${on(policy.orderedLoading)}，有序卸货校验${on(policy.orderedUnloading)}，必经点校验${on(policy.requiredVia)}。`,
    listeners ? `事件监听中，停车${on(listeners.parking.enabled)}，离线${on(listeners.offline.enabled)}，围栏${on(listeners.fence.enabled)}，轨迹偏移${on(listeners.deviation.enabled)}，客户系统事件${on(listeners.system.enabled)}。` : '',
    ...monitoringConfig(policy).selectedSkills.map(id=>taskRule(monitoringConfig(policy),id)),
  ].filter(Boolean).join('');
}
export function applyPolicyText(text: string, base: TransportPolicy): { draft: TransportPolicy; changes: string[] } | string {
  if (/-\s*\d/.test(text)) return '参数不能为负数，草稿未创建。';
  const draft = JSON.parse(JSON.stringify(base)) as TransportPolicy;
  const changes: string[] = [];
  const fields: { label: string; key: 'parkingMinutes' | 'gapMinutes' | 'intervalMinutes' | 'historyHours' | 'maxListenHours' | 'unloadNodeTimeoutMinutes' | 'loadNodeTimeoutMinutes' | 'loadStageTimeoutMinutes' | 'unloadStageTimeoutMinutes' | 'transportStageTimeoutMinutes'; unit: string }[] = [{ label: '卸货节点超时', key: 'unloadNodeTimeoutMinutes', unit: '分钟' }, { label: '停车阈值', key: 'parkingMinutes', unit: '分钟' }, { label: '定位缺口', key: 'gapMinutes', unit: '分钟' }, { label: '采集周期', key: 'intervalMinutes', unit: '分钟' }, { label: '历史窗口', key: 'historyHours', unit: '小时' }, { label: '最长监听', key: 'maxListenHours', unit: '小时' }, { label: '装货节点超时', key: 'loadNodeTimeoutMinutes', unit: '分钟' }, { label: '装货阶段超时', key: 'loadStageTimeoutMinutes', unit: '分钟' }, { label: '卸货阶段超时', key: 'unloadStageTimeoutMinutes', unit: '分钟' }, { label: '运输阶段超时', key: 'transportStageTimeoutMinutes', unit: '分钟' }];
  for (const field of fields) { const match = text.match(new RegExp(field.label + '(?:[^0-9\\n]{0,12})([0-9]+)\\s*' + field.unit)); if (match) { const value = Number(match[1]); if (value < 1 || value > 100000) return '参数需要为1至100000的正整数，草稿未创建。'; if (draft[field.key] !== value) { draft[field.key] = value; changes.push(`${field.label}：${base[field.key]} → ${value}${field.unit}`); } } }
  for (const value of ['距离优先', '时间优先', '更多人选择'] as const) if (text.includes(value) && draft.routePreference !== value) { draft.routePreference = value; changes.push(`路线偏好：${base.routePreference} → ${value}`); }
  const mode = text.match(/装卸模式[^，。；]{0,8}(多装多卸|一装多卸|多装一卸|一装一卸)/)?.[1] as TransportPolicy['loadingMode'] | undefined;
  if (mode && draft.loadingMode !== mode) { draft.loadingMode = mode; changes.push(`装卸模式：${base.loadingMode} → ${mode}`); }
  const switches: { label: string; key: 'strictOrder' | 'orderedLoading' | 'orderedUnloading' | 'requiredVia' | 'cycle' | 'parkingExcludeWhitelist' | 'parkingSuggestNotify' | 'offlineExcludePoi' | 'unloadNodeTimeoutEnabled' | 'loadNodeTimeoutEnabled' | 'loadStageTimeoutEnabled' | 'unloadStageTimeoutEnabled' | 'transportStageTimeoutEnabled' }[] = [{ label: '卸货节点超时', key: 'unloadNodeTimeoutEnabled' }, { label: '严格顺序', key: 'strictOrder' }, { label: '有序装货', key: 'orderedLoading' }, { label: '有序卸货', key: 'orderedUnloading' }, { label: '必经点', key: 'requiredVia' }, { label: '循环单', key: 'cycle' }, { label: '排除白名单', key: 'parkingExcludeWhitelist' }, { label: '建议途经点通知', key: 'parkingSuggestNotify' }, { label: 'POI排除', key: 'offlineExcludePoi' }, { label: '装货节点超时', key: 'loadNodeTimeoutEnabled' }, { label: '装货阶段超时', key: 'loadStageTimeoutEnabled' }, { label: '卸货阶段超时', key: 'unloadStageTimeoutEnabled' }, { label: '运输阶段超时', key: 'transportStageTimeoutEnabled' }];
  for (const option of switches) { if ((text.includes('启用' + option.label) || text.includes('开启' + option.label)) && !draft[option.key]) { draft[option.key] = true; changes.push(`启用${option.label}`); } else if ((text.includes('关闭' + option.label) || text.includes('停用' + option.label)) && draft[option.key]) { draft[option.key] = false; changes.push(`关闭${option.label}`); } }
  if (changes.some(item => item.includes('严格顺序'))) { draft.orderedLoading = draft.strictOrder; draft.orderedUnloading = draft.strictOrder; }
  else draft.strictOrder = draft.orderedLoading || draft.orderedUnloading;
  draft.listeners ||= structuredClone(defaultListeners);
  for (const [label, key] of [['停车', 'parking'], ['离线', 'offline'], ['围栏', 'fence'], ['轨迹偏移', 'deviation'], ['客户系统', 'system']] as const) { if (text.includes('关闭' + label + '监听') && draft.listeners[key].enabled) { draft.listeners[key].enabled = false; changes.push('关闭' + label + '监听'); } if (text.includes('开启' + label + '监听') && !draft.listeners[key].enabled) { draft.listeners[key].enabled = true; changes.push('开启' + label + '监听'); } }
  const monitorClauses=text.split(/[，,。；;\n]/).filter(clause=>!/装卸模式|有序装货|有序卸货|必经点|最长监听|历史窗口|采集周期|装货阶段|卸货阶段|运输阶段|装货节点|路线偏好/.test(clause)&&/停车|离线|偏离|天气|晚发|晚到|提醒|研判|过滤规则/.test(clause)).join('；');
  if(monitorClauses){const proposal=parseRuleRequest(monitorClauses,monitoringConfig(draft));if(proposal.unresolved.length)return proposal.unresolved.join('；');if(proposal.changes.length){Object.assign(draft,applyMonitoring(draft,proposal.config));changes.push(...proposal.changes);}}
  draft.departureMinutes = draft.loadStageTimeoutMinutes; draft.transportMinutes = draft.transportStageTimeoutMinutes; draft.arrivalMinutes = draft.unloadStageTimeoutMinutes;
  return { draft, changes };
}
export function projectOverviewText(description: string, policy: TransportPolicy) {
  const body = description.trim().replace(/[。．\s]+$/u, '');
  return `${body}。${describeProject(policy)}`;
}
export const defaultPolicy: TransportPolicy = { version: 1, parkingMinutes: 30, gapMinutes: 30, intervalMinutes: 2, historyHours: 72, maxListenHours: 72, routePreference: '时间优先', strictOrder: true, orderedLoading: true, orderedUnloading: true, confirmNotification: true, loadingMode: '一装一卸', requiredVia: true, shunting: false, cycle: false, operationMinutes: 60, notificationRecipient: '项目调度负责人', departureMinutes: 120, transportMinutes: 480, arrivalMinutes: 120, unloadNodeTimeoutEnabled: false, unloadNodeTimeoutMinutes: 60, loadNodeTimeoutEnabled: false, loadNodeTimeoutMinutes: 60, loadStageTimeoutEnabled: true, loadStageTimeoutMinutes: 120, unloadStageTimeoutEnabled: true, unloadStageTimeoutMinutes: 120, transportStageTimeoutEnabled: true, transportStageTimeoutMinutes: 480, parkingExcludeWhitelist: true, parkingSuggestNotify: false, parkingRangeMeters: 500, offlineExcludePoi: false, offlineExcludeKeywords: '', offlineRangeMeters: 500, listeners: structuredClone(defaultListeners) };
function nodes(scenario: TransportScenario): TransportNode[] {
  const base: TransportNode[] = [
    { id: 'load-1', name: '上海嘉定工厂', role: '装货', lat: 31.374, lon: 121.265, planned: '2026-10-12 08:00', arrived: '2026-10-12 07:50', started: '2026-10-12 08:00', finished: '2026-10-12 08:30', departed: '2026-10-12 08:40', status: '已完成' },
    { id: 'unload-1', name: '南京江宁仓', role: '卸货', lat: 31.95, lon: 118.84, planned: '2026-10-12 15:00', status: '待执行' },
  ];
  if (['多装一卸', '多装多卸'].includes(scenario)) base.splice(1, 0, { id: 'load-2', name: '苏州集货仓', role: '装货', lat: 31.3, lon: 120.6, planned: '2026-10-12 10:00', status: '执行中' });
  if (['一装多卸', '多装多卸'].includes(scenario)) base.push({ id: 'unload-2', name: '南京栖霞仓', role: '卸货', lat: 32.12, lon: 118.92, planned: '2026-10-12 17:00', status: '待执行' });
  if (scenario === '必经点') base.splice(1, 0,
    { id: 'via-1', name: '无锡交接站', role: '必经', lat: 31.57, lon: 120.3, planned: '2026-10-12 12:00', status: '待执行' },
    { id: 'suggest-1', name: '常州服务区', role: '建议', lat: 31.76, lon: 119.95, planned: '2026-10-12 13:00', status: '待执行' },
    { id: 'restrict-1', name: '非合同中转区域', role: '限制', lat: 31.8, lon: 119.7, planned: '', status: '待执行' });
  return base;
}
function facts(index: number): TransportFact[] {
  return [
    { id: `F${index}-1`, kind: '停车', place: '苏州高速服务区', lat: 31.52, lon: 120.47, time: '2026-10-12 11:10', duration: 35, verdict: '待研判', evidence: '连续低速位置聚合35分钟；位于服务区范围；下一卸货时间窗尚充足。', reason: '', disposition: '待处理', revision: 0 },
    { id: `F${index}-2`, kind: '定位更新中断', place: '常州高速路段', lat: 31.78, lon: 119.96, time: '2026-10-12 12:00', duration: 22, verdict: '待研判', evidence: '最后定位时间12:00；22分钟无新增定位；独立心跳、供电及隧道几何未取得。', reason: '', disposition: '待处理', revision: 0 },
    { id: `F${index}-3`, kind: '停车', place: '非合同物流园', lat: 31.82, lon: 119.62, time: '2026-10-12 13:00', duration: 94, verdict: '待研判', evidence: '非计划节点停留94分钟；偏离当前分段计划12公里；不属于允许停靠点。', reason: '', disposition: '待处理', revision: 0 },
  ];
}
function seeds(): TransportWaybill[] {
  return scenarios.map((scenario, i) => ({
    id: `V2-WB${String(i + 1).padStart(3, '0')}`, projectId: 'P001', scenario, plate: `沪A${12345 + i}`, source: ['SaaS同步', '上游系统', 'Excel导入', '自然语言'][i % 4]!, recordedAt: scenario === '后补单' ? '2026-10-12 18:00' : '2026-10-12 07:00', actualStart: '2026-10-12 08:40', phase: '执行中', initialized: scenario !== '后补单', history: scenario === '后补单' ? '等待历史初始化' : '已覆盖实际发车至当前数据时间', monitor: scenario === '后补单' ? '已暂停' : '运行中', coverage: '2026-10-12 14:34', nodes: nodes(scenario), facts: [...facts(i), ...(scenario === '必经点' ? [{id:`F${i}-4`,kind:'必经点超时',place:'无锡交接站',time:'2026-10-12 14:34',duration:154,verdict:'待研判' as const,evidence:'计划必经时间12:00；演示数据时间14:34；未发现通过证据。',reason:'',disposition:'待处理' as const,revision:0},{id:`F${i}-5`,kind:'进入限制区域',place:'非合同中转区域',time:'2026-10-12 13:10',duration:0,verdict:'待研判' as const,evidence:'轨迹位于有效限制围栏内部；该行为无适用白名单。',reason:'',disposition:'待处理' as const,revision:0}] : scenario === '一装多卸' ? [{id:`F${i}-4`,kind:'预计晚到',place:'南京栖霞仓',time:'2026-10-12 14:34',duration:20,verdict:'待研判' as const,evidence:'计划17:00到达；模拟当前路程预计17:20；尚未实际超过约定时间。',reason:'',disposition:'待处理' as const,revision:0}] : [])],
    legs: scenario === '倒短' ? [{ id: `V2-WB${String(i + 1).padStart(3, '0')}-S1`, name: '倒短：工厂至集货仓', plate: `沪A${12345 + i}`, status: '已完成' }, { id: `V2-WB${String(i + 1).padStart(3, '0')}-S2`, name: '干线：集货仓至目的仓', plate: '苏B21680', status: '执行中' }] : scenario === '换车中转' ? [{ id: 'L1', name: '第一段：上海至苏州', plate: `沪A${12345 + i}`, status: '已完成' }, { id: 'L2', name: '第二段：苏州至南京', plate: '苏B21680', status: '执行中' }] : [],
    proposals: scenario === '循环单' ? [{ id: 'cycle', title: '循环趟次拆分建议', original: '原始来源单覆盖两次装卸循环', inferred: '保留原单，关联第1趟及第2趟', evidence: '历史节点序列重复，两个独立装卸区间；需确认业务边界。', accepted: false }] : scenario === '后补单' ? [{ id: 'time', title: '实际发车时间纠正', original: '来源未填写发车时间；录入时间18:00', inferred: '2026-10-12 08:40', evidence: '装货节点离开轨迹时间08:40，录入时间不作为发车依据。', accepted: false }] : [],
  }));
}

export function createPoiSeeds(): CustomerPoi[] { return [
  {id:'P003',customerId:'ent-demo',name:'苏州工业园区集散点',alias:'',address:'苏州工业园区集散点',type:'制造业',count:74,lat:31.316,lon:120.7488,radius:500,categories:['卸货地']},
  {id:'P001',customerId:'ent-demo',name:'上海外高桥物流中心',alias:'',address:'上海外高桥物流中心',type:'仓储物流',count:86,lat:31.3226,lon:121.601,radius:500,categories:['装货地']},
  {id:'P004',customerId:'ent-demo',name:'南京江宁物流园',alias:'',address:'南京江宁物流园',type:'仓储物流',count:58,lat:31.9533,lon:118.7975,radius:500,categories:['卸货地']},
  {id:'P008',customerId:'ent-demo',name:'深圳盐田物流园',alias:'',address:'深圳盐田物流园',type:'仓储物流',count:52,lat:22.5944,lon:114.2363,radius:500,categories:['卸货地']},
  {id:'P005',customerId:'ent-demo',name:'宁波北仑港',alias:'',address:'宁波北仑港',type:'港口航运',count:45,lat:29.9194,lon:121.8458,radius:500,categories:['装货地']},
  {id:'P002',customerId:'ent-demo',name:'杭州钱塘智造园',alias:'',address:'杭州钱塘智造园',type:'制造业',count:62,lat:30.2828,lon:120.3748,radius:500,categories:['装货地']},
  {id:'P006',customerId:'ent-demo',name:'合肥经开产业区',alias:'',address:'合肥经开产业区',type:'制造业',count:38,lat:31.7988,lon:117.2108,radius:500,categories:['装货地']},
  {id:'P007',customerId:'ent-demo',name:'广州白云物流园',alias:'',address:'广州白云物流园',type:'仓储物流',count:35,lat:23.1291,lon:113.2644,radius:500,categories:['装货地']},
  {id:'P009',customerId:'ent-demo',name:'天津港保税区',alias:'',address:'天津港保税区',type:'港口航运',count:32,lat:39.0842,lon:117.2009,radius:500,categories:['卸货地']},
  {id:'P010',customerId:'ent-demo',name:'成都双流物流园',alias:'',address:'成都双流物流园',type:'仓储物流',count:30,lat:30.5728,lon:104.0668,radius:500,categories:['卸货地']},
]; }

const projectPolicyStorageKey = 'iovagent-v31-project-transport-policies';

function storedProjectPolicies(): Record<string, TransportPolicy> {
  try {
    return JSON.parse(localStorage.getItem(projectPolicyStorageKey) ?? '{}') ?? {};
  } catch {
    return {};
  }
}

function persistProjectPolicy(projectId: string, policy: TransportPolicy) {
  try {
    const projects = storedProjectPolicies();
    projects[projectId] = policy;
    localStorage.setItem(projectPolicyStorageKey, JSON.stringify(projects));
  } catch { /* The current prototype session can still use the in-memory policy. */ }
}

export const useTransportV2 = defineStore('transport-v2', {
  state: () => ({ monitorNow:Date.parse('2026-10-12T14:34:00+08:00'),orders: seeds(), customer: { id: 'ent-demo', name: '演示企业', policy: structuredClone(defaultPolicy) }, projectPolicies: { ...Object.fromEntries(['P001','P002','P003','P004','P005','P006','P007'].map(id=>[id,structuredClone(defaultPolicy)])), ...storedProjectPolicies() } as Record<string, TransportPolicy>, projectOverviews: {} as Record<string, ProjectOverviewVersion[]>, configProposals: [] as TransportConfigProposal[], notices: [] as { id: string; orderId: string; factId: string; status: string; content: string }[], logs: [] as string[], error: '', customerPolicies: {} as Record<string, TransportPolicy>, whitelist: [] as {id:string;poiId?:string;customerId:string;projectId:string;place:string;action:'停车';maxMinutes:number;expires:string}[], projectCustomers: { P001: 'ent-demo', P002: 'ent-jinyu', P003: 'ent-southwest' } as Record<string,string>, pois: createPoiSeeds() }),
  getters: { preparationNow: state => formatTime(state.monitorNow) },
  actions: {
    cancelPreparationMonitoring(id:string){const o=this.orders.find(o=>o.id===id);if(!o?.monitoringSession)return;stopSession(o,this.effective(o.projectId),useAgentDailyTasks().tasks,this.monitorNow,'用户取消监听');o.monitoringSession.listeners=o.monitoringSession.listeners?.map(l=>({...l,status:'已结束',reason:'用户取消监听，历史结果保留；重新初始化不会恢复会话'}));this.logs.unshift(`${id} 用户取消S00监听`);},
    advancePreparationClock(hours:number){if(!Number.isFinite(hours)||hours<=0)return;this.monitorNow+=hours*3600000;for(const o of this.orders)tickMonitoring(o,this.effective(o.projectId),useAgentDailyTasks().tasks,this.monitorNow);for(const id of Object.keys(this.projectPolicies))this.refreshPreparationListeners(id);},
    refreshPreparationListeners(projectId:string){const p=this.effective(projectId);const conf=listeners(p);for(const order of this.orders.filter(o=>o.projectId===projectId&&o.monitoringSession)){const session=order.monitoringSession!;const stopped=session.stoppedAt||order.phase==='已结束'||parseTime(this.preparationNow)>=session.expiresAt;if(stopped&&!session.stoppedAt)stopSession(order,p,useAgentDailyTasks().tasks,this.monitorNow,'达到固定截止或运输已完成');session.configVersion=p.version;session.listeners=(['parking','offline','deviation','fence','system'] as const).map(k=>({type:({parking:'停车',offline:'离线',deviation:'偏航',fence:'围栏',system:'客户系统'})[k],status:stopped?'已结束':!conf[k].enabled?'未开启':order.monitor==='已暂停'?'已暂停':k==='deviation'&&order.preparation?.mode==='route_missing'?'待补线路':'监听中（模拟）',reason:`仅同步配置v${p.version}；不重新清洗、回补或延长截止${formatTime(session.expiresAt)}`}));session.listeners.push({type:'恶劣天气',status:stopped?'已结束':!monitoringConfig(p).weather.enabled?'未开启':session.weatherEffectiveAt&&this.monitorNow>=session.weatherEffectiveAt?'监听中（模拟）':'等待生效（模拟）',reason:`与其他事件共用截止${formatTime(session.expiresAt)}；${session.weatherEffectiveAt?'预计'+formatTime(session.weatherEffectiveAt)+'生效':'按项目配置交接'}`});if(stopped)order.monitor='已结束';}this.logs.unshift(`${projectId}仅更新S00监听计划，历史初始化未重跑`);},
    ensurePreparationTask(projectId:string){const tasks=useAgentDailyTasks();const id=`v22-${projectId}-s00`;if(!tasks.tasks.some(t=>t.id===id))tasks.tasks.unshift({id,projectId,name:'运单准备',prompt:'S00 运单准备与监听编排：验证并补全信息；实际时间优先、缺失时按计划核验；初始化状态；回补历史事件；交接实时监听。仅配置更新时只调整监听，不重复初始化。',trigger:'once',eventType:'parking',threshold:1,fenceId:'',time:'09:00',confirmBeforeSend:true,enabled:true,createdAt:Date.now(),lastScheduledDay:'',runs:[]});},
    prepareOrder(id:string,mode:PreparationMode='normal',cutoff?:string) {
      cutoff ||= this.preparationNow;
      const order=this.orders.find(o=>o.id===id);if(!order)return '运单不存在';if(!Number.isFinite(parseTime(cutoff)))return '请填写有效的初始化截止时间';
      const policy=this.effective(order.projectId);const run=makePreparation(order,policy,mode,cutoff);const owner=this.projectCustomers[order.projectId]||'ent-demo';
      if(order.preparation)(order.preparationHistory??=[]).push(JSON.parse(JSON.stringify(order.preparation)));order.preparation=run;
      const step=(i:number,status:'完成'|'受阻'|'等待',detail:string)=>Object.assign(run.steps[i],{status,detail});
      const tool=(name:string,label:string,result:string)=>run.tools.push({name,label,result});
      const finish=()=>{if(run.status!=='已完成'&&order.monitoringSession)order.monitoringSession.listeners=order.monitoringSession.listeners?.map(l=>({...l,status:'已暂停',reason:'本次准备受阻，等待客户澄清或核实；原截止不变'}));this.ensurePreparationTask(order.projectId);const task=useAgentDailyTasks().tasks.find(t=>t.id===`v22-${order.projectId}-s00`)!;task.runs.unshift({id:run.id,startedAt:parseTime(cutoff),finishedAt:parseTime(cutoff),status:'complete',source:'manual',prompt:task.prompt,activeStep:6,nextStepAt:0,steps:run.steps.map(s=>({title:`${s.name} · ${s.status}`,text:s.detail})),result:`${id}｜${run.status}｜${order.phase}；历史事件${run.historyIds.length}条；${run.issues.map(i=>i.message).join('；')||run.listeners.map(l=>`${l.type}：${l.status}`).join('；')}（本地模拟）`});return run.status;};
      tool('get_order_initialization_context','获取运单初始化上下文',`配置v${policy.version}，截止${cutoff}，保留原始节点快照`);
      if(!order.plate.trim()||!order.nodes.some(n=>n.role==='装货')||!order.nodes.some(n=>n.role==='卸货')){run.issues.push({nodeId:'',field:'基础字段',message:'缺少车辆或装卸节点，请客户补充'});step(0,'受阻',run.issues[0].message);run.status='待澄清';order.initialized=false;order.monitor='已暂停';return finish();}step(0,'完成','运单、车辆、客户归属和项目配置校验通过');
      for(const node of order.nodes){const matches=findCustomerPoi(this.pois,owner,node.name);tool('search_customer_pois','查询客户地点',`${node.name}：${matches.length}个同客户匹配`);
        if(mode==='address'&&node.id===order.nodes[0].id){run.issues.push({nodeId:node.id,field:'地址',message:`${node.name}存在多个候选，请确认详细地址及坐标`});continue;}
        if(matches.length>1){run.issues.push({nodeId:node.id,field:'地址',message:`${node.name}匹配多个客户POI`});continue;}
        const poi=matches[0];if(poi){node.lat=poi.lat;node.lon=poi.lon;node.name=poi.name;run.changes.push(`${node.id}复用客户地点${poi.name}`);}
        else if(Number.isFinite(node.lat)&&Number.isFinite(node.lon)&&node.lat!==0&&node.lon!==0&&Math.abs(node.lat)<=90&&Math.abs(node.lon)<=180){const name=node.name.trim();if(!name){run.issues.push({nodeId:node.id,field:'地址',message:'地点名称缺失，请澄清'});continue;}const address=`${name}（演示地址解析结果，非生产定位）`;const error=this.savePoi({id:`S00-POI-${owner}-${name}`,customerId:owner,name,alias:name,address,lat:node.lat,lon:node.lon,type:'装卸场站',radius:500,count:1,categories:[node.role==='装货'?'装货地':node.role==='卸货'?'卸货地':node.role==='必经'?'必经点':node.role==='建议'?'建议途经点':'限制点']});if(error)run.issues.push({nodeId:node.id,field:'地址',message:error});else{tool('resolve_location_candidates','解析地址和地点候选',`${name}使用已有有效坐标，模拟补齐地址`);tool('upsert_customer_poi','保存客户地点',name);run.changes.push(`首次地点${name}已加入客户POI`);}}
        else run.issues.push({nodeId:node.id,field:'地址',message:`无法可靠识别${node.name}，请补充详细地址和有效经纬度`});
      }
      if(run.issues.length){step(1,'受阻',run.issues.map(i=>i.message).join('；'));tool('request_order_clarification','发起客户澄清','等待客户确认后从地点补全继续');run.status='待澄清';order.initialized=false;order.monitor='已暂停';return finish();}step(1,'完成','地点已按客户去重；新地点已入库，无法识别时不自动选择');
      for(const node of order.nodes.filter(n=>['装货','卸货','必经'].includes(n.role))){const observed={entered:node.arrived,left:node.departed,covered:mode!=='gap'};
        if(mode==='normal'||mode==='time_conflict'||mode==='completed'||mode==='route_missing'){if(node.role==='装货'&&!observed.entered){observed.entered='2026-10-12 10:20';observed.left='2026-10-12 10:55';}if(mode==='completed'&&node.role==='卸货'){observed.entered='2026-10-12 16:00';observed.left='2026-10-12 17:20';}}
        const input={...node};if(mode==='time_conflict'&&node.role==='装货')input.arrived='2026-10-12 07:00';if(mode==='future'&&node.role==='装货')input.arrived=formatTime(parseTime(cutoff)+3600000);
        const row=verifyNodeTime(input,observed,cutoff);run.times.push(row);if(/待|不足|无效|异常/.test(row.result)&&!row.result.startsWith('计划未到'))run.issues.push({nodeId:node.id,field:'时间',message:`${node.name}：${row.result}`});
      }
      tool('get_vehicle_track_range','获取历史轨迹',`${formatTime(Math.max(Math.min(parseTime(order.recordedAt),...order.nodes.map(n=>parseTime(n.arrived||n.planned)).filter(Number.isFinite)),parseTime(cutoff)-policy.historyHours*3600000))}—${cutoff}；${mode==='gap'?'存在数据缺口':'模拟数据覆盖完整'}`);tool('get_data_source_health','核验数据源健康','模拟接口正常；轨迹缺口不直接当作离线');tool('reconstruct_fence_visits','重建围栏访问记录',`${run.times.length}个节点，实际时间优先，否则按计划核验`);
      if(run.issues.length){step(2,'受阻','时间或轨迹证据不足，保留原始时间和原状态');run.status='待核实';order.initialized=false;order.monitor='已暂停';run.coverage='数据不完整，不能声明历史无异常';return finish();}step(2,'完成','时间已核验；计划时间保留，修订值可与原始值对照');
      for(const row of run.times){const node=order.nodes.find(n=>n.id===row.nodeId)!;if(order.facts.some(f=>f.id===`${order.id}-${node.id}-complete`))continue;if(row.entered){node.arrived=row.entered;if(row.left){node.departed=row.left;node.status='已完成';}else node.status='执行中';}}
      const required=order.nodes.filter(n=>['装货','卸货','必经'].includes(n.role));const loads=order.nodes.filter(n=>n.role==='装货');const done=required.every(n=>n.status==='已完成')&&order.legs.every(l=>l.status==='已完成');order.phase=done?'已结束':required.every(n=>n.status==='待执行')?'未开始':'执行中';if(loads.length&&loads.every(n=>n.departed))order.actualStart=loads.map(n=>n.departed!).sort().at(-1)!;order.initialized=true;order.coverage=cutoff;order.stageStates=transportStages(order,policy);step(3,'完成',`节点与阶段初始化为${order.phase}；装卸作业确认与到离场事实分开保存`);tool('commit_order_initialization','保存清洗与初始化结果',`当前状态${order.phase}`);
      const historyStart=Math.max(parseTime(order.actualStart||order.recordedAt),parseTime(cutoff)-policy.historyHours*3600000);const historyEnd=Math.min(parseTime(cutoff),...order.nodes.filter(n=>n.role==='卸货'&&n.arrived).map(n=>parseTime(n.arrived)));run.coverage=`${formatTime(historyStart)}—${formatTime(historyEnd)}（模拟，${historyStart>parseTime(order.actualStart||order.recordedAt)?'早期数据超出项目历史窗口':'区间覆盖完整'}）`;
      if(order.actualStart&&parseTime(order.actualStart)<=parseTime(cutoff)){const historical:TransportFact[]=[{id:`S00-${id}-parking`,category:'停车',kind:'停车',place:'模拟高速服务区',time:'2026-10-12 11:10',duration:35},{id:`S00-${id}-offline`,category:'离线',kind:'定位更新中断',place:'模拟高速路段',time:'2026-10-12 12:00',duration:22},{id:`S00-${id}-deviation`,category:'轨迹偏移',kind:'轨迹偏移',place:'模拟偏离路段',time:'2026-10-12 12:30',duration:10,deviationMeters:2500}].map(e=>({...e,verdict:'待研判',evidence:'历史模拟轨迹识别，沿用现有项目阈值；不补发过去提醒',reason:'',disposition:'待处理',revision:0,historical:true})) as TransportFact[];
        for(const candidate of historical){if(parseTime(candidate.time)<historyStart||parseTime(candidate.time)>historyEnd||mode==='route_missing'&&candidate.category==='轨迹偏移'||collectionReason(candidate,order,policy))continue;const old=order.facts.find(f=>category(f)===candidate.category&&f.time===candidate.time);const event=old||candidate;if(!old)order.facts.push(candidate);event.historical=true;run.historyIds.push(event.id);if(!event.revision)this.assess(id,event.id);event.nextReminderAt=undefined;}
        tool('backfill_order_events','回补历史基础事件',`${run.historyIds.length}条，复用已有研判任务；历史与实时按类别及时间去重`);step(4,'完成',`${run.historyIds.length}条历史事件，缺少研判任务则保留待研判，不发送历史提醒`);
      }else step(4,'完成','暂无有效发出证据，不回补在途事件');
      if(done){order.monitor='已结束';if(order.monitoringSession)order.monitoringSession.stoppedAt=parseTime(this.preparationNow);run.listeners=[{type:'全部监听',status:'不注册',reason:'运单已结束'}];}
      else{order.monitoringSession??={createdAt:parseTime(cutoff),expiresAt:parseTime(cutoff)+Math.min(72,policy.maxListenHours)*3600000};const session=order.monitoringSession;const expired=session.stoppedAt||parseTime(cutoff)>=session.expiresAt;const conf=listeners(policy);run.listeners=(['parking','offline','deviation','fence','system'] as const).map(key=>({type:({parking:'停车',offline:'离线',deviation:'偏航',fence:'围栏',system:'客户系统'})[key],status:!conf[key].enabled?'未开启':expired?'已结束':key==='deviation'&&mode==='route_missing'?'待补线路':'监听中（模拟）',reason:expired?'固定截止已到或会话已结束，不重新创建':key==='deviation'&&mode==='route_missing'?'缺少计划线路，不影响其他监听':`从${cutoff}按水位衔接；截止${formatTime(session.expiresAt)}`}));for(const l of run.listeners.filter(l=>l.status==='监听中（模拟）')){const names:Record<string,[string,string]>={'停车':['subscribe_parking_events','注册停车事件'],'离线':['subscribe_offline_events','注册离线事件'],'偏航':['subscribe_route_deviation_events','注册偏航事件'],'围栏':['subscribe_origin_destination_fence_events','注册围栏事件'],'客户系统':['subscribe_customer_system_events','注册客户系统事件']};const n=names[l.type];tool(n[0],n[1],l.reason);}
      session.listeners=JSON.parse(JSON.stringify(run.listeners));session.configVersion=policy.version;order.monitor=expired?'已结束':'运行中';tool('activate_order_watch_plan','激活实时监听计划','复用唯一会话，T0交接，重复运行不延长截止');}
      if(!done){const m=order.monitoringSession!;run.listeners.push({type:'恶劣天气',status:!monitoringConfig(policy).weather.enabled?'未开启':m.stoppedAt?'已结束':'等待生效（模拟）',reason:m.weatherEffectiveAt?`预计${formatTime(m.weatherEffectiveAt)}生效；共用固定截止${formatTime(m.expiresAt)}`:'按项目天气配置交接现有监控任务'});m.listeners=JSON.parse(JSON.stringify(run.listeners));}step(5,'完成',run.listeners.map(l=>`${l.type}${l.status}`).join('；'));run.status='已完成';tickMonitoring(order,policy,useAgentDailyTasks().tasks,this.monitorNow);order.history=`S00已完成清洗与初始化；历史覆盖${run.coverage}`;return finish();
    },
    clarifyPreparation(id:string,nodeId:string,address:string,lat:number,lon:number){const order=this.orders.find(o=>o.id===id);const node=order?.nodes.find(n=>n.id===nodeId);if(!order||!node)return '运单或节点不存在';const owner=this.projectCustomers[order.projectId]||'ent-demo';const error=this.savePoi({id:`S00-POI-${owner}-${node.name}`,customerId:owner,name:node.name,alias:node.name,address,lat,lon,type:'客户确认地点',radius:500,count:1,categories:[node.role==='装货'?'装货地':'卸货地']});if(error)return error;node.lat=lat;node.lon=lon;return this.prepareOrder(id,'normal',order.preparation?.cutoff);},


    recoverAssessments() { for(const order of this.orders) for(const fact of order.facts) if(fact.assessment?.status==='研判中'){fact.assessment.status='已中止';fact.assessment.error='页面刷新中断了本地研判，可重新执行；上一结论仍保留。';} },
    savePoi(poi:CustomerPoi, white?:{projectId:string;maxMinutes:number;expires:string}) {
      const categories:PoiCategory[]=['装货地','卸货地','必经点','建议途经点','限制点','白名单'];
      if(!poi.name.trim()||!poi.address.trim()||!Number.isFinite(poi.lat)||!Number.isFinite(poi.lon)||Math.abs(poi.lat)>90||Math.abs(poi.lon)>180||!Number.isFinite(poi.radius)||poi.radius<=0||!poi.categories.length||poi.categories.some(c=>!categories.includes(c)))return '请填写POI名称、地址、有效坐标、围栏半径和至少一个分类。';
      if(poi.categories.includes('白名单')&&(!white||!Number.isFinite(white.maxMinutes)||white.maxMinutes<1||!/^\d{4}-\d{2}-\d{2}$/.test(white.expires)))return '白名单需填写有效停车时长和有效期。';
      const existing=this.pois.findIndex(p=>p.id===poi.id&&p.customerId===poi.customerId);
      const previousName=existing>=0?this.pois[existing]!.name:poi.name;
      if(existing>=0)this.pois[existing]={...poi,categories:[...new Set(poi.categories)]};else this.pois.push({...poi,categories:[...new Set(poi.categories)]});
      this.whitelist=this.whitelist.filter(r=>r.customerId!==poi.customerId||!(r.poiId===poi.id||(!r.poiId&&(r.place===previousName||r.place===poi.name))));
      if(poi.categories.includes('白名单')&&white)this.whitelist.push({id:`WHITE-${poi.id}`,poiId:poi.id,customerId:poi.customerId,place:poi.name,action:'停车',...white});
      this.logs.unshift(`${poi.customerId} 保存POI ${poi.name}：${poi.categories.join('、')}`);return '';
    },
    selectCustomer(id: string, name: string) { this.customerPolicies[this.customer.id] = JSON.parse(JSON.stringify(this.customer.policy)); this.customer = { id, name, policy: { ...defaultPolicy, ...this.customerPolicies[id] } }; },
    basePolicy(projectId: string): TransportPolicy {
      const customerId = this.projectCustomers[projectId] || 'ent-demo';
      return { ...defaultPolicy, ...(customerId === this.customer.id ? this.customer.policy : this.customerPolicies[customerId] || defaultPolicy) };
    },
    effective(projectId: string): TransportPolicy { return JSON.parse(JSON.stringify({ ...defaultPolicy, ...this.projectPolicies[projectId] })); },
    rememberOverview(projectId: string, policy: TransportPolicy, source: ProjectOverviewVersion['source'], summary: string, description?: string) {
      const list = this.projectOverviews[projectId] ||= [];
      const existing=list.find(item=>item.version===policy.version);
      if(existing){existing.policy??=JSON.parse(JSON.stringify(policy));return;}
      list.push({ version: policy.version, description: description || describeProject(policy), policy: JSON.parse(JSON.stringify(policy)), source, summary, savedAt: new Date().toLocaleString('zh-CN', { hour12: false }) });
      list.sort((a, b) => a.version - b.version);
    },
    applyOverviewVersion(projectId:string,version:number,expectedVersion:number) {
      if(this.effective(projectId).version!==expectedVersion){this.error='当前配置已更新，请重新选择历史版本。';return false;}
      const historical=this.projectOverviews[projectId]?.find(v=>v.version===version);
      if(!historical?.policy){this.error='此历史记录未保存配置快照，无法应用。';return false;}
      const ok=this.savePolicy(projectId,{...defaultPolicy,...JSON.parse(JSON.stringify(historical.policy))},true);
      if(ok){const latest=this.projectOverviews[projectId]!.at(-1)!;latest.source='历史应用';latest.summary=`应用历史版本 ${version}，生成新版本 ${latest.version}`;}
      return ok;
    },
    seedProject(projectId: string, policy: TransportPolicy, overview: string) {
      const next = { ...JSON.parse(JSON.stringify(policy)), version: 1 };
      this.projectCustomers[projectId] = this.customer.id;
      this.projectPolicies[projectId] = next;
      this.rememberOverview(projectId, next, '初始版本', '按项目描述初始化', overview);
    },
    initializeProjectPolicy(projectId: string, customerId: string) { if (this.projectPolicies[projectId]) return; this.projectCustomers[projectId]=customerId; this.projectPolicies[projectId]={...JSON.parse(JSON.stringify(this.basePolicy(projectId))),version:1}; },
    savePolicy(projectId: string | undefined, draft: TransportPolicy, override: boolean, customerId?: string) {
      if(draft.maxListenHours>72||draft.maxListenHours<1)return false;
      if (draft.listeners && (![draft.listeners.parking.minutes,draft.listeners.offline.minutes,draft.listeners.parking.rangeMeters,draft.listeners.offline.rangeMeters,draft.listeners.deviation.meters].every(n=>Number.isFinite(n)&&n>0) || draft.listeners.fence.enabled&&!draft.listeners.fence.roles.length || draft.listeners.system.enabled&&!draft.listeners.system.actions.length)) return false;
      draft.departureMinutes = draft.loadStageTimeoutMinutes;
      draft.transportMinutes = draft.transportStageTimeoutMinutes;
      draft.arrivalMinutes = draft.unloadStageTimeoutMinutes;
      if (![draft.parkingMinutes, draft.gapMinutes, draft.intervalMinutes, draft.historyHours, draft.maxListenHours, draft.operationMinutes, draft.loadNodeTimeoutMinutes, draft.unloadNodeTimeoutMinutes, draft.loadStageTimeoutMinutes, draft.unloadStageTimeoutMinutes, draft.transportStageTimeoutMinutes, draft.parkingRangeMeters, draft.offlineRangeMeters].every(value=>Number.isFinite(value)&&value>0)) return false;
      if (projectId) {
        if (customerId) this.projectCustomers[projectId] = customerId;
        const previous = this.effective(projectId);
        this.rememberOverview(projectId, previous, '初始版本', '按当前项目配置生成概览');
        const next = { ...JSON.parse(JSON.stringify(draft)), version: previous.version + 1 };
        this.projectPolicies[projectId] = next;this.ensureAssessmentTasks(projectId);this.refreshPreparationListeners(projectId);
        this.rememberOverview(projectId, next, '手动修改', '手动修改项目配置');
        persistProjectPolicy(projectId, next);
      } else { this.customer.policy = { ...JSON.parse(JSON.stringify(draft)), version: this.customer.policy.version + 1 }; this.customerPolicies[this.customer.id] = JSON.parse(JSON.stringify(this.customer.policy)); }
      this.logs.unshift(`${projectId || this.customer.name} 保存配置版本；历史结果不回写`); return true;
    },
    proposeConfig(text: string, projectId: string, customerOverride?: string) {
      if (/-\s*\d/.test(text)) return '参数不能为负数，草稿未创建。';
      if (text.includes('同时') && text.includes('客户默认') && text.includes('项目')) return '请分别生成客户默认和项目修改草稿，明确每次修改范围。';
      const mentioned=text.match(/P\d{3,}/)?.[0]; if(mentioned&&mentioned!==projectId)return '请切换到目标项目后再调整配置，避免修改当前项目。';
      const scope = text.includes('客户默认') ? '客户默认' : text.includes('项目') ? '项目' : null;
      if (!scope) return '请明确修改“客户默认”或“当前项目”配置。';
      const customerId = customerOverride || this.projectCustomers[projectId] || 'ent-demo';
      const base = scope === '项目' ? this.effective(projectId) : { ...defaultPolicy, ...(customerId===this.customer.id?this.customer.policy:this.customerPolicies[customerId]) };
      const parsed = applyPolicyText(text, base);
      if (typeof parsed === 'string') return parsed;
      const { draft, changes } = parsed;
      if(!changes.length) return '未识别到支持的参数。例如：将当前项目停车阈值调整为45分钟；将客户默认运输阶段超时调整为600分钟。';
      const proposal:TransportConfigProposal={id:`CFG-${Date.now()}-${this.configProposals.length}`,scope,targetId:scope==='项目'?projectId:customerId,baseVersion:base.version,draft,summary:changes.join('；'),status:'待确认'};
      this.configProposals.unshift(proposal);return `已生成${scope}修改草稿：${proposal.summary}。确认保存后生效；客户默认变更仅影响后续新项目。`;
    },
    confirmConfig(id:string) {
      const proposal=this.configProposals.find(p=>p.id===id);if(!proposal||proposal.status!=='待确认')return false;
      const current=proposal.scope==='项目'?this.effective(proposal.targetId):proposal.targetId===this.customer.id?this.customer.policy:this.customerPolicies[proposal.targetId]||defaultPolicy;
      if(current.version!==proposal.baseVersion){this.error='配置版本已变化，请重新生成草稿，避免覆盖最新设置。';return false;}
      const next={...proposal.draft,version:current.version+1};
      if(proposal.scope==='项目') { this.rememberOverview(proposal.targetId, current, '初始版本', '按当前项目配置生成概览'); this.projectPolicies[proposal.targetId]=next; persistProjectPolicy(proposal.targetId, next); this.rememberOverview(proposal.targetId, next, '自然语言确认', proposal.summary); }
      else { this.customerPolicies[proposal.targetId]=next; if(this.customer.id===proposal.targetId)this.customer.policy={...next}; }
      if(proposal.scope==='项目')this.refreshPreparationListeners(proposal.targetId);proposal.status='已保存';this.error='';this.logs.unshift(`${proposal.scope}${proposal.targetId} 自然语言配置确认：${proposal.summary}`);return true;
    },
    reviewFact(id: string, factId: string, reason: string, verdict: '合理' | '预警' | '异常') {
      const order=this.orders.find(o=>o.id===id); const fact=order?.facts.find(f=>f.id===factId); if(!order||!fact||fact.retired||!reason.trim()||fact.assessment?.status==='研判中') return;
      const prefix = fact.verdict === '合理' || fact.verdict === '预警' ? '人工修正' : '人工处理';
      (fact.history ||= []).push({ revision: fact.revision, verdict: fact.verdict, reason: fact.reason, policyVersion: fact.assessment?.policyVersion||0 });
      fact.corrected=verdict==='合理';if(fact.corrected)fact.nextReminderAt=0;
      fact.verdict=verdict; fact.reason=`${prefix}：${reason.trim()}`; fact.revision++;
      const taskId=fact.monitorType==='weather'?'p1-weather':fact.monitorType?'p1-late':category(fact)==='停车'?'p1-parking':category(fact)==='离线'?'p1-offline':category(fact)==='轨迹偏移'?'p1-deviation':'p1-status';monitorLog(useAgentDailyTasks().tasks,order,taskId,'结果',`${fact.id}人工纠正为${verdict}：${reason.trim()}；原始事实和历史结论保留。`,this.monitorNow);
      if (verdict === '异常') fact.disposition = fact.disposition === '已结案' ? '已结案' : '待处理';
    },
    initialize(id:string){return this.prepareOrder(id);},
    completeLeg(id: string, legId: string) { const order = this.orders.find(o=>o.id===id); const leg=order?.legs.find(l=>l.id===legId); if (!order || !leg) return; leg.status='已完成'; if (order.legs.every(l=>l.status==='已完成') && order.nodes.filter(n=>['装货','卸货','必经'].includes(n.role)).every(n=>n.status==='已完成')) { order.phase='已结束'; order.monitor='已结束'; checkPassage(order,monitoringConfig(this.effective(order.projectId)),useAgentDailyTasks().tasks,this.monitorNow); } },
    completeNode(id: string, nodeId: string) {
      const order = this.orders.find((item) => item.id === id); const node = order?.nodes.find((item) => item.id === nodeId); if (!order || !node) return;
      const required = order.nodes.filter((item) => ['装货', '卸货', '必经'].includes(item.role));
      if (orderViolation(this.effective(order.projectId), order.nodes, nodeId)) { this.error = '请先完成前置节点，不能跳过已启用的顺序校验。'; return; }
      this.error = ''; node.status = '已完成';
      if (['装货', '卸货'].includes(node.role)) { node.finished ||= order.coverage; node.departed ||= node.finished; }
      else node.arrived ||= node.planned || order.coverage;
      this.logs.unshift(`${id} 人工确认${node.name}节点完成；原始计划保留`);
      if (!order.facts.some(f=>f.id===`${id}-${node.id}-complete`)) order.facts.push({id:`${id}-${node.id}-complete`,nodeId:node.id,kind:'节点完成',place:node.name,time:node.finished||node.arrived||order.coverage,duration:0,verdict:'合理',evidence:'用户在本地演示中确认节点执行完成；不由围栏进出自动认定装卸完成。',reason:'人工确认作业记录',disposition:'已结案',revision:1});
      if (required.every((item) => item.status === '已完成') && order.legs.every((leg) => leg.status === '已完成')) { order.phase = '已结束'; order.monitor = '已结束'; }
      checkPassage(order,monitoringConfig(this.effective(order.projectId)),useAgentDailyTasks().tasks,this.monitorNow);
      correctLateTimers(order,monitoringConfig(this.effective(order.projectId)));
    },
    ensureAssessmentTasks(projectId: string) {
      this.ensurePreparationTask(projectId);
      const tasks = useAgentDailyTasks();
      ensureMonitorTasks(tasks.tasks,projectId,this.effective(projectId));
      const defaults = [

        ...(this.effective(projectId).cycle || this.orders.some(o=>o.projectId===projectId&&o.scenario==='循环单') ? [{ key:'cycle',name:'循环单监控',role:'循环' as const,eventType:'fence-exit' as const,prompt:'循环单卸货完成后检查运单循环次数和结束时间；均未达到上限时生成相同装卸货地的新运单并监听。' }] : []),
      ];
      for (const item of defaults) if(!tasks.tasks.some(t=>t.id===`v21-${projectId}-${item.key}`)) tasks.tasks.push({ id:`v21-${projectId}-${item.key}`,projectId,name:item.name,prompt:item.prompt,assessmentRole:item.role,eventType:item.eventType,trigger:'event',threshold:1,fenceId:'',time:'09:00',confirmBeforeSend:true,enabled:true,createdAt:Date.now(),lastScheduledDay:'',runs:[] });
    },
    collect(id: string, candidate: TransportFact) {
      const order=this.orders.find(o=>o.id===id);if(!order)return '运单不存在';
      if(category(candidate)==='轨迹偏移'&&order.preparation?.mode==='route_missing')return '缺少计划线路，偏航监听尚未注册';
      if(order.monitor!=='运行中'||!order.initialized)return '运单尚未初始化或监听未运行';
      const policy=this.effective(order.projectId);
      const listenStart=Date.parse((order.actualStart||order.recordedAt).replace(' ','T')+'+08:00');
      const listenAt=Date.parse(candidate.time.replace(' ','T')+'+08:00');
      const m=session(order,policy);if(m.stoppedAt||listenAt>=m.expiresAt)return '监听已结束或超过固定72小时截止';
      if(candidate.monitorType==='weather'&&(!monitoringConfig(policy).weather.enabled||!m.weatherEffectiveAt||listenAt<m.weatherEffectiveAt))return '天气监听未开启或尚未生效';
      if(Number.isFinite(listenStart)&&Number.isFinite(listenAt)&&listenAt-listenStart>policy.maxListenHours*3600000)return '已超过项目最长监听时效';
      if(order.facts.some(f=>f.id===candidate.id||f.historical&&category(f)===category(candidate)&&f.time===candidate.time))return '重复事件，已忽略';
      if(!candidate.id||!candidate.place.trim()||!Number.isFinite(Date.parse(candidate.time.replace(' ','T')+'+08:00'))||candidate.category==='围栏'&&!candidate.movement)return '事件缺少有效标识、地点、时间或围栏出入类型';
      const rejected=collectionReason(candidate,order,policy);if(rejected)return rejected;
      const fact=JSON.parse(JSON.stringify({...candidate,category:category(candidate),verdict:'待研判',revision:0,reason:'',listenerVersion:policy.version})) as TransportFact;
      this.monitorNow=Math.max(this.monitorNow,listenAt);order.facts.push(fact);this.assess(id,fact.id);
      if (category(fact) === '围栏' && monitoringConfig(policy).selectedSkills.includes('p1-late')) monitorLog(useAgentDailyTasks().tasks,order,'p1-late','基础事件',`${fact.id} · ${fact.kind} · ${fact.place}`,this.monitorNow,`late-fence-${fact.id}`);
      correctLateTimers(order,monitoringConfig(policy));
      tickMonitoring(order,policy,useAgentDailyTasks().tasks,this.monitorNow);return '';
    },
    assess(id: string, factId?: string, snapshot?: TransportPolicy) {
      const order=this.orders.find(o=>o.id===id);if(!order)return;
      this.ensureAssessmentTasks(order.projectId);
      const policy=JSON.parse(JSON.stringify(snapshot||this.effective(order.projectId))) as TransportPolicy;
      const tasks=useAgentDailyTasks();
      for(const fact of order.facts.filter(f=>!f.retired&&(factId?f.id===factId:f.verdict==='待研判'))) {
        const matched=tasks.tasks.filter(t=>t.projectId===order.projectId&&taskMatches(t,fact)&&(!t.assessmentRole||t.assessmentRole!=='循环'||order.scenario==='循环单'||policy.cycle)).sort((a,b)=> { const priority=(role: typeof a.assessmentRole)=>role==='状态'?0:role==='循环'?2:1; return priority(a.assessmentRole)-priority(b.assessmentRole); });
        const hasCore=matched.some(t=>t.monitorSkillId);const matching=hasCore?matched.filter(t=>t.monitorSkillId||t.assessmentRole==='循环'):matched;
        if(!matching.length){if(fact.assessment?.status==='研判中'){fact.assessment.status='已中止';fact.assessment.error='没有匹配启用任务，研判未执行。';}fact.taskNames=[];fact.reason='没有匹配且启用的研判任务，请在做任务中配置事件触发规则和判断描述。';continue;}
        (fact.history ||= []).push({revision:fact.revision,verdict:fact.verdict,reason:fact.reason,policyVersion:fact.assessment?.policyVersion||0});
        fact.taskNames=matching.map(t=>t.name);fact.taskSnapshots=[];
        const judgments: {verdict:TransportFact['verdict'];reason:string}[]=[];
        for(const task of matching) {
          let judgment:{verdict:TransportFact['verdict'];reason:string};
          if(task.assessmentRole==='状态') {
            const result=updateNode(order,fact,policy);
            if (fact.statusChangedTo) checkPassage(order,monitoringConfig(policy),tasks.tasks,this.monitorNow);
            order.stageStates=transportStages(order,policy);
            judgment={verdict:/不满足|缺少|历史事件/.test(result)?'待复核':'合理',reason:result};
          } else if(task.assessmentRole==='循环') {
            judgment={verdict:'合理',reason:this.continueCycle(order.id)};
          } else judgment=judgeTask(task,fact,order,policy,this.pois,this.projectCustomers[order.projectId]||'ent-demo',this.whitelist);
          if(task.monitorSkillId)monitorLog(tasks.tasks,order,task.monitorSkillId,'基础事件',`${fact.id} · ${fact.kind} · ${fact.place} · ${fact.evidence}`,this.monitorNow,`fact-${fact.id}-${task.id}-${fact.revision}`);
          judgments.push(judgment);fact.taskSnapshots.push({id:task.id,name:task.name,prompt:task.prompt,result:judgment.reason});
          task.runs.unshift({id:`v21-run-${fact.id}-${task.id}-${fact.revision+1}`,startedAt:Date.now(),finishedAt:Date.now(),source:'event',status:'complete',prompt:task.prompt,activeStep:3,nextStepAt:0,steps:[{title:'读取事实',text:`${order.id} · ${fact.kind} · ${fact.evidence}`},{title:'按任务描述研判',text:task.prompt},{title:'记录结果',text:judgment.reason}],result:task.monitorSkillId?`${order.id}｜结果｜${fact.id} ${judgment.verdict}：${judgment.reason}`:`${order.id}｜${fact.id}｜${judgment.verdict}：${judgment.reason}`});
        }
        const rank:Record<string,number>={合理:0,待研判:1,预警:2,待复核:3,异常:4};
        fact.verdict=judgments.reduce((a,b)=>rank[b.verdict]!>rank[a.verdict]!?b:a).verdict;
        fact.reason=judgments.map((j,i)=>`${matching[i]!.name}：${j.reason}`).join('\n');fact.revision++;
        if(['停车','离线','轨迹偏移'].includes(category(fact))&&['异常','待复核','预警'].includes(fact.verdict)&&!fact.nextReminderAt){const k=category(fact)==='停车'?'parking':category(fact)==='离线'?'offline':'deviation';fact.nextReminderAt=this.monitorNow+monitoringConfig(policy)[k].repeatMinutes*60000;}
        fact.assessment={status:'已完成',step:3,steps:['匹配项目做任务配置','读取任务描述并核验事件证据','更新运单与记录任务结果'],policyVersion:policy.version,policy};
      }
    },
    continueCycle(id: string) {
      const order=this.orders.find(o=>o.id===id);if(!order||(order.scenario!=='循环单'&&!this.effective(order.projectId).cycle))return '非循环单，不生成后续运单。';
      if(order.nextOrderId)return `后续运单${order.nextOrderId}已生成，未重复创建。`;
      if(order.phase!=='已结束')return '本趟必需节点或运输分段尚未完成，继续监听本趟。';
      const index=order.cycleIndex||1;const limit=order.cycleLimit;const end=order.cycleEnd;
      if(limit!==undefined&&(!Number.isInteger(limit)||limit<1)||end&&!Number.isFinite(Date.parse(end.replace(' ','T')+'+08:00')))return '循环边界无效，请填写正整数次数或有效结束时间。';
      if(!limit&&!end)return '未配置循环次数或结束时间，等待配置，未自动创建无限循环。';
      if(limit&&index>=limit||end&&order.coverage>=end)return '已达到循环次数或结束时间，循环监控结束。';
      const next=JSON.parse(JSON.stringify(order)) as TransportWaybill;
      next.id=`${order.parentId||order.id}-C${index+1}`;next.parentId=order.parentId||order.id;next.cycleIndex=index+1;
      next.nodes=next.nodes.map(n=>({id:n.id,name:n.name,role:n.role,lat:n.lat,lon:n.lon,planned:'',status:'待执行'}));
      next.facts=[];next.proposals=[];next.legs=next.legs.map(l=>({...l,status:'待执行'}));next.phase='未开始';next.monitor='运行中';next.actualStart='';next.recordedAt=order.coverage;next.stageStates=[];delete next.nextOrderId;delete next.monitoringSession;delete next.preparation;delete next.preparationHistory;
      if(this.orders.some(o=>o.id===next.id)){order.nextOrderId=next.id;return `后续运单${next.id}已存在，未重复创建。`;}
      order.nextOrderId=next.id;this.orders.push(next);this.logs.unshift(`${id}生成循环第${index+1}趟${next.id}`);return `已生成${next.id}，装卸货地继承本趟，开始监听；计划时间等待调度补充。`;
    },
    accept(id: string, proposalId: string) {
      const order = this.orders.find((item) => item.id === id); const proposal = order?.proposals.find((item) => item.id === proposalId); if (!order || !proposal || proposal.accepted) return;
      proposal.accepted = true;
      if (proposalId === 'cycle') order.legs = [{ id: `${id}-T1`, name: '第1趟（原单关联）', plate: order.plate, status: '已完成' }, { id: `${id}-T2`, name: '第2趟（原单关联）', plate: order.plate, status: '执行中' }];
      if (proposalId === 'cycle') { order.phase = '执行中'; order.monitor = '运行中'; }
      if (proposalId === 'time') order.actualStart = proposal.inferred;
    },
    notification(id: string, factId: string) {
      const order = this.orders.find((item) => item.id === id); const fact = order?.facts.find((item) => item.id === factId); if (!order || !fact || fact.verdict !== '异常') return;
      if (this.notices.some((item) => item.factId === factId && item.orderId === id)) return;
      this.notices.push({ id: `N-${id}-${factId}`, orderId: id, factId, status: '待确认', content: `${id}｜${order.plate}｜${fact.place}：${fact.reason}` });
    },
    importRows(raw: string, projectId = 'P001') {
      this.initializeProjectPolicy(projectId,this.projectCustomers[projectId]||'ent-demo');
      const lines = raw.trim().split('\n').filter(Boolean); const results: string[] = [];
      for (const line of lines) {
        const [id, plate, scenario] = line.split(',').map((value) => value.trim());
        if (!id || !plate || !scenarios.includes(scenario as TransportScenario)) { results.push(`${id || '未命名行'}：失败，请填写运单号、车牌和有效场景`); continue; }
        if (this.orders.some((order) => order.id === id)) { results.push(`${id}：重复，未再次创建`); continue; }
        const template = seeds().find((order) => order.scenario === scenario)!;
        this.orders.push({ ...JSON.parse(JSON.stringify(template)), id, plate, projectId, initialized: false, monitor: '已暂停', phase: '待核验', source: 'Excel/文本导入', facts: [], nodes: template.nodes.map(n=>({id:n.id,name:n.name,role:n.role,lat:n.lat,lon:n.lon,planned:n.planned,status:'待执行' as const})) }); results.push(`${id}：${this.prepareOrder(id)}，已执行运单准备`);
      }
      return results;
    },
  },
});
