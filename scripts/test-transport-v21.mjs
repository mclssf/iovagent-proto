import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { createPinia,setActivePinia } from 'pinia';
const root=fileURLToPath(new URL('../',import.meta.url));
const server=await createServer({configFile:false,root,resolve:{alias:{'@':`${root}src`}},optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'});
try {
const {useTransportV2,defaultPolicy,scenarios}=await server.ssrLoadModule('/src/pinia/transportV2.ts');
const {useAgentDailyTasks}=await server.ssrLoadModule('/src/pinia/agentDailyTasks.ts');
const {listeners,judgeTask}=await server.ssrLoadModule('/src/views/TransportV2/eventEngine.ts');
const {aggregateRiskOrders}=await server.ssrLoadModule('/src/views/TransportV2/events.ts');
setActivePinia(createPinia());const s=useTransportV2();const tasks=useAgentDailyTasks();s.ensureAssessmentTasks('P001');
assert.equal(new Set(s.orders.map(o=>o.scenario)).size,scenarios.length);
const o=s.orders[0];o.facts=[];
const fact=(id,category,extra={})=>({id,category,kind:category,place:'非合同物流园',time:'2026-10-12 14:40',duration:90,verdict:'待研判',evidence:'连续定位显示停留',reason:'',disposition:'待处理',revision:0,...extra});
let cfg={...s.effective('P001'),listeners:listeners(defaultPolicy)};
for(const [key,category,extra] of [['parking','停车',{}],['offline','离线',{}],['fence','围栏',{nodeId:'unload-1',movement:'进入'}],['deviation','轨迹偏移',{deviationMeters:2000}],['system','客户系统',{systemAction:'发车'}]]) {
 cfg.listeners[key].enabled=false;s.savePolicy('P001',cfg,true);const count=o.facts.length;assert(s.collect(o.id,fact(`disabled-${key}`,category,extra)));assert.equal(o.facts.length,count);cfg.listeners[key].enabled=true;
}
s.savePolicy('P001',cfg,true);assert(s.collect(o.id,fact('short','停车',{duration:29})));assert(s.collect(o.id,fact('near','轨迹偏移',{deviationMeters:999})));
cfg.listeners.fence.roles=['装货'];s.savePolicy('P001',cfg,true);assert(s.collect(o.id,fact('not-subscribed','围栏',{nodeId:'unload-1',movement:'进入'})));cfg.listeners.fence.roles=['装货','卸货','必经','建议','限制'];
cfg.listeners.system.actions=['发车'];s.savePolicy('P001',cfg,true);assert(s.collect(o.id,fact('system-not-subscribed','客户系统',{systemAction:'到达'})));
const parking={id:'PARK',projectId:'P001',enabled:true,trigger:'event',eventType:'parking',threshold:30,fenceId:'',name:'停车研判任务',prompt:'停车超过60分钟判断异常，核验白名单，排除服务区吃饭加油。',runs:[],confirmBeforeSend:true};tasks.tasks.push(parking);
assert.equal(s.collect(o.id,fact('park','停车')),'');assert.equal(o.facts[0].verdict,'异常');assert.deepEqual(o.facts[0].taskNames,['停车研判任务']);assert.equal(parking.runs.length,1);assert(s.collect(o.id,fact('park','停车')));assert.equal(parking.runs.length,1);
parking.prompt='停车超过120分钟预警，证据不足待复核';s.assess(o.id,'park');assert.equal(o.facts[0].verdict,'待复核');assert.match(o.facts[0].taskSnapshots[0].prompt,/120/);assert.equal(o.facts[0].history.at(-1).verdict,'异常');
assert.equal(s.collect(o.id,fact('no-task','离线')),'');assert.equal(o.facts.at(-1).verdict,'待研判');
tasks.tasks.push({...parking,id:'OFF',eventType:'offline',name:'离线核验',prompt:'核验隧道和独立心跳，缺少证据时待复核',runs:[]});s.assess(o.id,'no-task');assert.equal(o.facts.at(-1).verdict,'待复核');
const multi=s.orders.find(o=>o.scenario==='多装多卸');multi.facts=[];
assert.equal(s.collect(multi.id,fact('skip','围栏',{nodeId:'unload-1',movement:'进入'})),'');assert.equal(multi.nodes.find(n=>n.id==='unload-1').status,'待执行');assert.equal(multi.facts[0].verdict,'待复核');
assert.equal(s.collect(multi.id,fact('load-in','围栏',{nodeId:'load-2',movement:'进入',time:'2026-10-12 10:00'})),'');assert.equal(s.collect(multi.id,fact('load-out','围栏',{nodeId:'load-2',movement:'离开',time:'2026-10-12 10:30'})),'');assert.equal(multi.stageStates[0].status,'已完成');
for(const [i,n] of multi.nodes.filter(n=>n.role==='卸货').entries()) {for(const [j,m] of ['进入','离开'].entries()) assert.equal(s.collect(multi.id,fact(`${n.id}-${m}`,'围栏',{nodeId:n.id,movement:m,time:`2026-10-12 ${15+i}:0${j}`})),'');}
assert.equal(multi.phase,'已结束');assert.equal(multi.stageStates[2].status,'已完成');
const cycle=s.orders.find(o=>o.scenario==='循环单');cycle.facts=[];cycle.cycleLimit=2;cycle.cycleIndex=1;
assert.equal(s.collect(cycle.id,fact('cycle-in','围栏',{nodeId:'unload-1',movement:'进入',time:'2026-10-12 15:00'})),'');assert.equal(s.collect(cycle.id,fact('cycle-out','围栏',{nodeId:'unload-1',movement:'离开',time:'2026-10-12 15:30'})),'');
assert(cycle.nextOrderId);const next=s.orders.find(o=>o.id===cycle.nextOrderId);assert.equal(next.cycleIndex,2);assert.equal(next.monitor,'运行中');assert.deepEqual(next.nodes.map(n=>n.name),cycle.nodes.map(n=>n.name));assert(next.nodes.every(n=>n.status==='待执行'&&!n.arrived));const count=s.orders.length;s.assess(cycle.id,'cycle-out');assert.equal(s.orders.length,count);
next.phase='已结束';assert.match(s.continueCycle(next.id),/达到/);assert.equal(s.orders.length,count);
const timed={...structuredClone(JSON.parse(JSON.stringify(cycle))),id:'TIME',nextOrderId:undefined,cycleLimit:100,cycleEnd:'2026-10-12 15:00'};s.orders.push(timed);assert.match(s.continueCycle('TIME'),/达到/);
s.customer.policy.listeners.parking.enabled=false;s.initializeProjectPolicy('NEW','ent-demo');s.customer.policy.listeners.parking.enabled=true;assert.equal(s.effective('NEW').listeners.parking.enabled,false);assert.equal(s.effective('P001').listeners.parking.enabled,true);
assert.equal(s.savePolicy('P001',{...cfg,listeners:{...cfg.listeners,deviation:{enabled:true,meters:-1}}},true),false);
const importCount=s.orders.length;s.importRows('IMPORT,沪A99999,多装多卸');assert.equal(s.orders.length,importCount+1);assert.equal(s.orders.at(-1).facts.length,0);assert(s.orders.at(-1).nodes.every(n=>n.status==='待执行'));
const before=JSON.stringify(o.facts);cfg.listeners.parking.enabled=false;s.savePolicy('P001',cfg,true);assert.equal(JSON.stringify(o.facts),before);
const aggregate=aggregateRiskOrders(s.orders);assert.equal(new Set(aggregate.map(x=>x.order.id)).size,aggregate.length);assert(aggregate.every(x=>x.events.every(f=>['异常','预警','待复核'].includes(f.verdict))));
// Audit: persisted task order must not change state-before-cycle execution.
setActivePinia(createPinia());const audit=useTransportV2();const auditTasks=useAgentDailyTasks();audit.ensureAssessmentTasks('P001');auditTasks.tasks.reverse();
const reordered=audit.orders.find(o=>o.scenario==='循环单');reordered.cycleLimit=2;reordered.facts=[];
assert.equal(audit.collect(reordered.id,fact('reordered-in','围栏',{nodeId:'unload-1',movement:'进入',time:'2026-10-12 15:00'})),'');
assert.equal(audit.collect(reordered.id,fact('reordered-out','围栏',{nodeId:'unload-1',movement:'离开',time:'2026-10-12 15:30'})),'');
assert(reordered.nextOrderId,'cycle task runs after state update even when task list is reversed');
const projectCycle=audit.orders.find(o=>o.scenario==='一装一卸');projectCycle.cycleLimit=2;projectCycle.phase='已结束';
audit.projectPolicies.P001.cycle=true;
assert.match(audit.continueCycle(projectCycle.id),/已生成/,'project cyclic configuration drives repeat generation');
console.log('V2.1 passed: five switches, thresholds, fence/system subsets, task prompts, run history, deduplication, node ordering, stage completion, cycle limits/deadline, config isolation, clean imports and risk aggregation.');
}finally{await server.close();}
