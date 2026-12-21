import type { TransportNode, TransportPolicy, TransportStage, TransportWaybill } from '@/views/AgentWork/interface';
function time(value: string | undefined) { if (!value) return NaN; return Date.parse(value.replace(' ', 'T') + (value.includes('+') || value.endsWith('Z') ? '' : '+08:00')); }
function first(values: (string | undefined)[]) { return values.filter((v): v is string => Boolean(v)).sort((a,b)=>time(a)-time(b))[0] || ''; }
function last(values: (string | undefined)[]) { return values.filter((v): v is string => Boolean(v)).sort((a,b)=>time(a)-time(b)).at(-1) || ''; }
export function transportStages(order: TransportWaybill, policy: TransportPolicy): TransportStage[] {
  const loads=order.nodes.filter(n=>n.role==='装货'); const unloads=order.nodes.filter(n=>n.role==='卸货');
  const loadDone=loads.length>0&&loads.every(n=>n.status==='已完成'); const unloadDone=unloads.length>0&&unloads.every(n=>n.status==='已完成');
  const departureStart=first(loads.map(n=>n.arrived||n.started));
  const departureEnd=loadDone&&loads.every(n=>n.departed)?last(loads.map(n=>n.departed)):'';
  const arrivalStart=first(unloads.map(n=>n.arrived||n.started));
  const arrivalEnd=unloadDone&&unloads.every(n=>n.departed||n.finished)?last(unloads.map(n=>n.departed||n.finished)):'';
  function stage(id:TransportStage['id'],name:TransportStage['name'],start:string,end:string,limit:number,enabled:boolean,nodes:TransportNode[],started:boolean,done:boolean):TransportStage {
    let status:TransportStage['status']=done?'已完成':started?'进行中':'未开始';
    const finish=end||order.coverage;const elapsed=(time(finish)-time(start))/60000;
    const minutes=start&&Number.isFinite(elapsed)&&elapsed>=0?Math.round(elapsed):null;
    if((started||done)&&(!start||!Number.isFinite(elapsed)||elapsed<0||(done&&!end)))status='待核验';
    const overtime=enabled&&minutes!==null&&minutes>limit;
    return {id,name,start,end,limit,minutes,status,nodeIds:nodes.map(n=>n.id),judgment:!enabled?'未启用阶段超时校验':status==='待核验'?'阶段时间证据不足或冲突':minutes===null?'等待阶段开始':overtime?`整体阶段超时${minutes-limit}分钟`:`整体阶段时长在${limit}分钟要求内`};
  }
  const loadNodeOver=policy.loadNodeTimeoutEnabled?loads.filter(n=>{const start=time(n.arrived||n.started);const end=time(n.departed||n.finished||order.coverage);return Number.isFinite(start)&&Number.isFinite(end)&&(end-start)/60000>policy.loadNodeTimeoutMinutes;}):[];
  const stages=[stage('departure','发车',departureStart,departureEnd,policy.loadStageTimeoutMinutes,policy.loadStageTimeoutEnabled,loads,loads.some(n=>n.status!=='待执行'),loadDone),stage('transport','运输',departureEnd,arrivalStart,policy.transportStageTimeoutMinutes,policy.transportStageTimeoutEnabled,order.nodes.filter(n=>['必经','建议','限制'].includes(n.role)),loadDone,Boolean(arrivalStart)),stage('arrival','到达',arrivalStart,arrivalEnd,policy.unloadStageTimeoutMinutes,policy.unloadStageTimeoutEnabled,unloads,Boolean(arrivalStart)||unloads.some(n=>n.status!=='待执行'),unloadDone)];
  if(loadNodeOver.length)stages[0]!.judgment+=`；装货节点超时：${loadNodeOver.map(n=>n.name).join('、')}，超过${policy.loadNodeTimeoutMinutes}分钟`;
  const unloadNodeOver=policy.unloadNodeTimeoutEnabled?unloads.filter(n=>{const start=time(n.arrived||n.started);const end=time(n.departed||n.finished||order.coverage);return Number.isFinite(start)&&Number.isFinite(end)&&(end-start)/60000>policy.unloadNodeTimeoutMinutes;}):[];
  if(unloadNodeOver.length)stages[2]!.judgment+=`；卸货节点超时：${unloadNodeOver.map(n=>n.name).join('、')}，超过${policy.unloadNodeTimeoutMinutes}分钟`;
  return stages;
}
