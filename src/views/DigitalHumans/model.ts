export type Kind = 'arrival' | 'risk' | 'shipment' | 'waybill';
type Group = '线路' | '承运商' | '日期';
export interface Job {id:string;started:number;scope:import('./waybillData').Scope;state:'asking'|'running'|'done'|'stopped'}
export const fieldKeys = {
  运单号:'id', 车牌号:'plate', 线路:'route', 承运商:'carrier', 运单状态:'status', 风险等级:'risk',
  异常类型:'events', 开始日期:'date', 车辆籍贯:'home', 运输里程:'km', 运输时长:'hours', 起点:'from', 终点:'to',
  风险状态:'risk', 监听状态:'listening', 是否入网:'connected', 起始地企业:'from', 目的地企业:'to',
  起始省:'fromProvince', 起始市:'fromCity', 目的省:'toProvince', 目的市:'toCity', 籍贯省:'homeProvince', 地市:'homeCity',
  行驶里程:'km', 监控时长:'hours'
} as const;
export type Field = keyof typeof fieldKeys;
export interface Board {
  intent?:import('./waybillSkill').Intent;
  fields?: Field[];
  logic?: string;
  appearance?: import('./pageStyle').PageStyle;
  style?: '简洁' | '商务蓝' | '紧凑';
  reviewed?: boolean;
 requirements?:import('./metricReview').Requirement[]; format?:'列表'|'报表'|'报表及运单列表'; scope?:Job['scope']; id: string; name: string; kind: Kind; days?: number; group: Group; chart: '条形图'|'趋势图'|'表格'; searchable?:boolean; downloadable?:boolean }
export interface PlanRow { label: string; text: string }
export interface Message {
  role: 'user' | 'agent';
  text: string;
  plan?: { boardId: string; rows: PlanRow[] };
}
export interface Design {
  name: string; projectId: string; projectName: string; company: string; logo: string; color: string;
  sourceUrl: string; radius?:number; compact?:boolean; boards: Board[]; skills: {id:string;name:string}[];
  total: number; risk: number; asOf: string;
}
export interface Edition { version: number; at: string; design: Design; reviewedBy?:string; reviewedAt?:string }
export type Stage = '草稿'|'待审核'|'已发布'|'已退回';
export interface DigitalHuman {
  job?:Job; id:string; owner:string; cid:string; stage:Stage; draft:Design; messages:Message[];
  sequence?:number; releases?:Edition[]; actions?:{by:string;at:string;action:string;version:number}[];
  candidate?:Edition; published?:Edition; offlineAt?:string; offlineBy?:string; reviewer?:string; feedback?:string; updated:string;
}
export const versionText=(n?:number)=>n?'1.'+(n-1):'-';
export function menuEdition(r:DigitalHuman,user:string):Edition|undefined {
  if(r.published)return r.offlineAt?undefined:r.published;
  if(r.owner===user && r.stage==='待审核' && r.candidate)return r.candidate;
  return r.offlineAt ? undefined : r.published;
}
export const templates = [
  { kind:'arrival', name:'到货准时看板', icon:'alarmClock', description:'准时率、到货单量与履约分布', color:'#287b70' },
  { kind:'risk', name:'偷串货风险看板', icon:'shield', description:'疑似跨区流向与待核查运单', color:'#a16b2f' },
  { kind:'shipment', name:'发货统计', icon:'truck', description:'发货量、线路与承运商分布', color:'#456fa1' },
  { kind:'waybill', name:'运单列表应用', icon:'list', description:'运单明细、异常与线路统计', color:'#17685b' },
] as const;
export const copy = <T>(value:T):T => JSON.parse(JSON.stringify(value));
export const uid = () => globalThis.crypto?.randomUUID?.() || Date.now().toString(36)+Math.random().toString(36).slice(2);
export const now = () => new Date().toISOString();
export const timeLabel = (value:string) => new Date(value).toLocaleString('zh-CN',{hour12:false,month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'});
export function makeBoard(kind:Kind, name:string = templates.find(t=>t.kind===kind)!.name):Board {
  const board:Board={id:uid(),kind,name,group:'线路',chart:'条形图'};
  if(kind!=='waybill')board.days=7;
  return board;
}
export function topics(text:string):Kind[] {
  const patterns: Record<Kind,RegExp> = {waybill:/运单列表|运单看板|运单运营|运单清单|运单管理/,arrival:/准时|晚到|到货|时效|履约/,risk:/偷货|串货|窜货|跨区|风险/,shipment:/发货|发运|出货|发运量/};
  if(patterns.waybill.test(text))return ['waybill'];
  return templates.filter(t=>patterns[t.kind].test(text)).map(t=>t.kind);
}
function options(text:string,b:Board) {
  if(/搜索|筛选框/.test(text))b.searchable=!/关闭|去掉|移除|不要/.test(text);
  if(/导出|下载按钮/.test(text))b.downloadable=!/关闭|去掉|移除|不要/.test(text);
  if (/承运商|物流公司/.test(text)) b.group='承运商';
  else if (/按日|按天|日期|每日/.test(text)) b.group='日期';
  else if (/线路|路线/.test(text)) b.group='线路';
  else if (/表格|明细表/.test(text)) b.chart='表格';
  else if (/条形|柱状|柱形/.test(text)) b.chart='条形图';
  if(b.kind==='waybill')return;
  const days=text.match(/(?:近|最近|过去)\s*(\d{1,2})\s*[天日]/);
  if(days) b.days=Math.min(90,Math.max(1,Number(days[1])));
  else if(/一周|本周/.test(text)) b.days=7;
  else if(/一个月|本月/.test(text)) b.days=30;
}
export function interpret(boards:Board[],text:string,focus:string) {
  const next=copy(boards), kinds=topics(text);
  let selected=next.find(b=>text.includes(b.name)) ?? next.find(b=>b.kind===kinds[0]) ?? next.find(b=>b.id===focus) ?? next.slice(-1)[0];
  const result=(reply:string,changed=false)=>({boards:next,focus:selected?.id||'',reply,changed});
  if(/删除|去掉|移除/.test(text) && !/按钮|搜索|筛选框|导出/.test(text)) {
    if(!selected || (!text.includes(selected.name) && !kinds.includes(selected.kind) && !/当前|这个|该页/.test(text))) return result('请指定要移除的页面名称。');
    const name=selected.name;
    next.splice(next.indexOf(selected),1); selected=next.slice(-1)[0]; return result('已移除「'+name+'」，其他菜单不变。',true);
  }
  const rename=text.match(/(?:改名为|重命名为|更名为|名称改为)\s*[「“]?([^」”，。]{1,24})/);
  if(rename && selected) { selected.name=rename[1]!.trim();return result('页面名称已改为「'+selected.name+'」。',true); }
  const named=text.match(/(?:新增|创建|添加|增加|新建)(?:一个|一张)?(?:名为|叫作|叫做|叫)?[「“]([^」”]{1,24})[」”]/);
  const custom=text.match(/(?:新增|创建|添加|增加|新建)(?:一个|一张)?[「“]?([^，。、「」”]{1,20}?)(?:看板|页面)/);
  const targets:Board[]=[];
  if(named){
    const name=named[1]!.trim();let b=next.find(row=>row.name===name);
    if(!b){b=makeBoard(kinds[0]||'shipment',name);next.push(b);}
    targets.push(b);
  }
  for(const kind of named?[]:kinds){
    let b=next.find(row=>row.kind===kind&&text.includes(row.name)) ?? next.find(row=>row.kind===kind);
    if(!b){b=makeBoard(kind);next.push(b);}
    targets.push(b);
  }
  if(!targets.length && custom){const name=custom[1]!.trim()+'看板';let b=next.find(row=>row.name===name);if(!b){b=makeBoard('shipment',name);next.push(b);}targets.push(b);}
  if(!targets.length && selected && /搜索|筛选框|导出|下载按钮|承运商|物流公司|线路|日期|按日|按天|折线|趋势|表格|条形|柱状|柱形|近\s*\d|过去|本周|本月/.test(text))targets.push(selected);
  if(!targets.length) return result('可以告诉我要新增哪种看板，或指定已有页面的统计周期、分组和图表类型。');
  if(next.length>12)return {boards,focus,reply:'最多可配置 12 个页面，请先移除不再使用的页面。',changed:false};
  targets.forEach(b=>options(text,b));selected=targets.slice(-1)[0];
  return result(targets.map(b=>'「'+b.name+'」：近 '+b.days+' 天，按'+b.group+'展示'+b.chart+(b.searchable?'，支持搜索':'')+(b.downloadable?'，可导出报表':'')+'。').join('\n'),true);
}

// Project-scoped reporting fixtures. No waybill identifiers, addresses or order rows enter the embed.
export function report(d:Design,b:Board) {
  const days=b.days??7;
  const weights=[0.33,0.27,0.23,0.17], count=Math.round(d.total*Math.min(days/30,1));
  const risk=Math.min(count,Math.round(d.risk*0.4*Math.min(days/30,1)));
  const arrived=Math.floor(count*.82), timely=Math.max(0,arrived-Math.min(risk,Math.round(arrived*.09)));
  const total=b.kind==='risk'?risk:b.kind==='arrival'?timely:count;
  const labels=b.group==='线路'?['华东干线','华南干线','华北干线','其他线路']:b.group==='承运商'?['安捷物流','顺达运输','华通物流','其他承运商']:Array.from({length:Math.min(days,4)},(_,i)=>{
    const bins=Math.min(days,4),start=Math.floor(i*days/bins),end=Math.floor((i+1)*days/bins)-1;
    const label=(n:number)=>{const date=new Date(d.asOf);date.setUTCDate(date.getUTCDate()-days+1+n);return date.toISOString().slice(5,10);};
    return start===end?label(start):label(start)+'~'+label(end);
  });
  const split=(n:number)=>{let prev=0;const sum=weights.slice(0,labels.length).reduce((a,v)=>a+v,0);return labels.map((_,i)=>{const cur=Math.round(n*weights.slice(0,i+1).reduce((a,v)=>a+v,0)/sum);const v=cur-prev;prev=cur;return v;});};
  const values=split(total);
  const metrics=b.kind==='arrival'?[['到货准时率',arrived?(timely/arrived*100).toFixed(1)+'%':'—'],['已到货',arrived+' 单'],['延迟到货',arrived-timely+' 单']]:
    b.kind==='risk'?[['待核查运单',risk+' 单'],['风险占比',count?(risk/count*100).toFixed(1)+'%':'—'],['统计运单',count+' 单']]:
    [['发货总量',count+' 单'],['已到货',arrived+' 单'],['运输中',count-arrived+' 单']];
  return {metrics,rows:labels.map((name,i)=>({name,value:values[i]!})),total,label:b.kind==='arrival'?'准时到货':b.kind==='risk'?'疑似风险':'发货量'};
}
