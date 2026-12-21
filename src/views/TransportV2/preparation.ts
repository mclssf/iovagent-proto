import type {CustomerPoi,TransportNode,TransportWaybill,TransportPolicy} from '@/views/AgentWork/interface';
export type PreparationMode='normal'|'address'|'time_conflict'|'future'|'gap'|'completed'|'route_missing';
export interface PreparationIssue {nodeId:string;field:string;message:string;resolved?:boolean}
export interface TimeVerification {nodeId:string;name:string;reference:string;basis:'实际时间'|'计划时间'|'缺失';entered:string;left:string;result:string;evidence:string}
export interface PreparationRun {id:string;status:'待澄清'|'待核实'|'已完成';mode:PreparationMode;cutoff:string;configVersion:number;rawNodes:TransportNode[];steps:{name:string;status:'完成'|'受阻'|'等待';detail:string}[];issues:PreparationIssue[];times:TimeVerification[];historyIds:string[];coverage:string;listeners:{type:string;status:string;reason:string}[];changes:string[];tools:{name:string;label:string;result:string}[]}
export const parseTime=(s:string|undefined)=>s?Date.parse(s.replace(' ','T')+(/Z$|[+]\d\d:/.test(s)?'':'+08:00')):NaN;
export const formatTime=(n:number)=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}).format(n);
export function verifyNodeTime(node:TransportNode,observed:{entered?:string;left?:string;covered:boolean},cutoff:string):TimeVerification {
 const actual=node.arrived||node.departed;const reference=actual||node.planned;const basis=actual?'实际时间':node.planned?'计划时间':'缺失';
 const base={nodeId:node.id,name:node.name,reference:reference||'未填写',basis,entered:observed.entered||'',left:observed.left||'',evidence:'本地模拟历史轨迹与围栏；非生产接口'} as TimeVerification;
 if([node.arrived,node.departed,observed.entered,observed.left].some(value=>value&&!Number.isFinite(parseTime(value))))return {...base,entered:'',left:'',result:'实际或围栏时间格式无效，待核实'};
 if(basis==='缺失'&&!observed.entered)return {...base,result:'缺少实际和计划时间，待核实'};
 if(actual&&parseTime(actual)>parseTime(cutoff))return {...base,entered:'',left:'',result:'实际时间晚于当前时间，待客户核实'};
 if(!observed.covered)return {...base,entered:'',left:'',result:'数据覆盖不足，不能判断未到达'};
 if(observed.left&&!observed.entered||observed.entered&&observed.left&&parseTime(observed.entered)>parseTime(observed.left))return {...base,entered:'',left:'',result:'进出顺序冲突，待核实'};
 if(reference&&!Number.isFinite(parseTime(reference)))return {...base,result:'时间格式无效，待核实'};
 if(observed.entered&&parseTime(observed.entered)>parseTime(cutoff)||observed.left&&parseTime(observed.left)>parseTime(cutoff))return {...base,entered:'',left:'',result:'围栏证据时间异常，待核实'};
 if(observed.entered){const changed=actual&&(node.arrived&&node.arrived!==observed.entered||node.departed&&node.departed!==observed.left);return {...base,result:changed?'填报时间不符，已核验前后围栏并修订实际时间':!actual&&parseTime(reference)>parseTime(cutoff)?'围栏证明提前到达':'围栏核验通过'};}
 return {...base,result:actual?'未找到填报实际时间的到场证据，待核实':reference&&parseTime(reference)>parseTime(cutoff)?'计划未到，暂按未到达':'查询范围内未到达（轨迹覆盖完整）'};
}
export function findCustomerPoi(pois:CustomerPoi[],customerId:string,name:string){const key=name.trim();return pois.filter(p=>p.customerId===customerId&&(p.name===key||p.alias.split(/[,，、]/).includes(key)));}
export function makePreparation(order:TransportWaybill,policy:TransportPolicy,mode:PreparationMode,cutoff:string):PreparationRun{return {id:`S00-${order.id}-${(order.preparationHistory?.length||0)+(order.preparation?2:1)}`,status:'待核实',mode,cutoff,configVersion:policy.version,rawNodes:JSON.parse(JSON.stringify(order.nodes)),steps:['读取与校验','地点补全','时间与围栏核验','状态初始化','历史事件回补','实时监听交接'].map(name=>({name,status:'等待',detail:''})),issues:[],times:[],historyIds:[],coverage:'尚未查询',listeners:[],changes:[],tools:[]};}
