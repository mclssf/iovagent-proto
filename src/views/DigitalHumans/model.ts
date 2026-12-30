import type { DataReview, ReportMaterials, WaybillReviewSample } from './reportReview';

export type Kind = 'arrival' | 'risk' | 'shipment';
type Group = '线路' | '承运商' | '日期';
export interface Board { id: string; name: string; kind: Kind; days: number; group: Group; chart: '条形图'|'趋势图'|'表格'; searchable?:boolean; downloadable?:boolean; requirement?:string }
export interface Message { role:'user'|'agent'; text:string }
export interface Design {
  name: string; projectId: string; projectName: string; company: string; logo: string; color: string;
  sourceUrl: string; radius?:number; compact?:boolean; boards: Board[]; skills: {id:string;name:string}[];
  total: number; risk: number; asOf: string;
}
export interface Edition { version: number; at: string; design: Design; reviewedBy?:string; reviewedAt?:string; note?:string; deploymentNote?:string; deploymentUrl?:string }
export type Stage = '待提交'|'数据校验'|'校验失败'|'数据缺失'|'已提交'|'待发布'|'已发布'|'已退回'|'已下线';
export interface ReleaseEvent { at:string; actor:string; action:string; version:number; note:string }
export interface DigitalHuman {
  id:string; owner:string; cid:string; stage:Stage; draft:Design; working?:Design; messages:Message[];
  candidate?:Edition; published?:Edition; offlineAt?:string; offlineBy?:string; reviewer?:string; feedback?:string; updated:string;
  releases?:Edition[]; submissions?:Edition[]; events?:ReleaseEvent[]; lastVersion?:number;
  dataReview?:DataReview; reviewSample?:WaybillReviewSample; materials?:ReportMaterials; materialsSeenVersion?:number;
}
export const inReview=(stage:Stage)=>stage==='已提交'||stage==='待发布';
export const canEditDraft=(stage:Stage)=>stage==='待提交'||stage==='校验失败'||stage==='数据缺失';
export function deploymentAddress(value:string) {
  const input=value.trim();
  if(!/^https?:\/\//i.test(input)||/[\s\\]/.test(input))return '';
  try {
    const url=new URL(input);
    if(url.username||url.password)return '';
    return url.href;
  }catch{return '';}
}
export const hasPreview=(r:DigitalHuman)=>!!r.candidate && inReview(r.stage) &&
  (!r.offlineAt || r.candidate.at>r.offlineAt);
// Editions keep their original integer identity for historical records and rollback.
export const versionLabel=(sequence?:number)=>sequence!==undefined&&Number.isSafeInteger(sequence)&&sequence>0 ? `1.${sequence-1}` : '-';
export const online=(r:DigitalHuman)=>r.offlineAt ? undefined : r.published;
export const candidateLabel=(r:DigitalHuman)=>r.stage==='已提交'?'待审核':['已发布','已下线'].includes(r.stage)?'—':r.stage;
export const userStatus=(r:DigitalHuman)=>inReview(r.stage)?'待审核':
  r.stage==='数据校验'||r.stage==='校验失败'||r.stage==='数据缺失'||r.stage==='已退回'?r.stage:
  r.stage==='已发布'&&online(r)?'已发布':'草稿';
export function menuEdition(r:DigitalHuman):Edition|undefined {
  return online(r) || (hasPreview(r) ? r.candidate : undefined);
}
export const templates = [
  { kind:'arrival', name:'到货准时看板', icon:'alarmClock', description:'准时率、到货单量与履约分布', color:'#287b70' },
  { kind:'risk', name:'偷串货风险看板', icon:'shield', description:'疑似跨区流向与待核查运单', color:'#a16b2f' },
  { kind:'shipment', name:'发货统计', icon:'truck', description:'发货量、线路与承运商分布', color:'#456fa1' },
] as const;
export const copy = <T>(value:T):T => JSON.parse(JSON.stringify(value));
export const uid = () => globalThis.crypto?.randomUUID?.() || Date.now().toString(36)+Math.random().toString(36).slice(2);
export const now = () => new Date().toISOString();
export const timeLabel = (value:string) => new Date(value).toLocaleString('zh-CN',{hour12:false,month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'});
export function makeBoard(kind:Kind, name:string = templates.find(t=>t.kind===kind)!.name):Board {
  return {id:uid(),kind,name,days:7,group:'线路',chart:'条形图'};
}
export function topics(text:string):Kind[] {
  const patterns: Record<Kind,RegExp> = {arrival:/准时|准点|晚到|到货|时效|履约/,risk:/偷货|串货|窜货|跨区|风险|轨迹|GPS|偏航/i,shipment:/发货|发运|出货|运单(?:量|数|统计)|运输量/};
  return templates.filter(t=>patterns[t.kind].test(text)).map(t=>t.kind);
}
function options(text:string,b:Board) {
  if(/搜索|筛选框/.test(text))b.searchable=!/关闭|去掉|移除|不要/.test(text);
  if(/导出|下载按钮/.test(text))b.downloadable=!/关闭|去掉|移除|不要/.test(text);
  if (/承运商|物流公司/.test(text)) b.group='承运商';
  else if (/按日|按天|日期|每日/.test(text)) b.group='日期';
  else if (/线路|路线/.test(text)) b.group='线路';
  if (/折线|趋势/.test(text)) b.chart='趋势图';
  else if (/表格|明细表/.test(text)) b.chart='表格';
  else if (/条形|柱状|柱形/.test(text)) b.chart='条形图';
  const days=text.match(/(?:近|最近|过去)\s*(\d{1,2})\s*[天日]/);
  if(days) b.days=Math.min(90,Math.max(1,Number(days[1])));
  else if(/一周|本周/.test(text)) b.days=7;
  else if(/一个月|本月/.test(text)) b.days=30;
}
export function interpret(boards:Board[],text:string,focus:string): {boards:Board[];focus:string;reply:string;changed:boolean} {
  const replacement=text.match(/^(?:请\s*)?(?:将|把)?(?:报表)?需求(?:调整|改|修改)为[：:\s]*(.+)$/s);
  if(replacement) return interpret([],replacement[1]!,'');
  const next=copy(boards), kinds=topics(text);
  let selected=next.find(b=>text.includes(b.name)) ?? next.find(b=>b.kind===kinds[0]) ?? next.find(b=>b.id===focus) ?? next.at(-1);
  const result=(reply:string,changed=false)=>({boards:next,focus:selected?.id||'',reply,changed});
  if(/删除|去掉|移除/.test(text) && !/按钮|搜索|筛选框|导出/.test(text)) {
    if(!selected || (!text.includes(selected.name) && !kinds.includes(selected.kind) && !/当前|这个|该页/.test(text))) return result('请指定要移除的页面名称。');
    const name=selected.name;
    next.splice(next.indexOf(selected),1); selected=next.at(-1); return result('已移除「'+name+'」，其他菜单不变。',true);
  }
  const rename=text.match(/(?:改名为|重命名为|更名为|名称改为)\s*[「“]?([^」”，。]{1,24})/);
  if(rename && selected) { selected.name=rename[1]!.trim();return result('页面名称已改为「'+selected.name+'」。',true); }
  const named=text.match(/(?:新增|创建|添加|增加|新建)(?:一个|一张)?(?:名为|叫作|叫做|叫)?[「“]([^」”]{1,24})[」”]/);
  const custom=text.match(/(?:新增|创建|添加|增加|新建)(?:一个|一张)?[「“]?([^，。、「」”]{1,20}?)(?:看板|页面)/);
  const targets:Board[]=[];
  if(named){
    const name=named[1]!.trim();let b=next.find(row=>row.name===name);
    if(!b){b=makeBoard(kinds[0]||'shipment',name);b.requirement=text;next.push(b);}
    targets.push(b);
  }
  for(const kind of named?[]:kinds){
    let b=next.find(row=>row.kind===kind&&text.includes(row.name)) ?? next.find(row=>row.kind===kind);
    if(!b){
      b=makeBoard(kind, kind==='risk'&&/轨迹完整率/.test(text)?'轨迹完整率':undefined);
      b.requirement=text;next.push(b);
    }
    targets.push(b);
  }
  if(!targets.length && custom){const name=custom[1]!.trim()+'看板';let b=next.find(row=>row.name===name);if(!b){b=makeBoard('shipment',name);b.requirement=text;next.push(b);}targets.push(b);}
  if(!targets.length && selected && /搜索|筛选框|导出|下载按钮|承运商|物流公司|线路|日期|按日|按天|折线|趋势|表格|条形|柱状|柱形|近\s*\d|过去|本周|本月/.test(text))targets.push(selected);
  if(!targets.length) return result('可以告诉我要新增哪种看板，或指定已有页面的统计周期、分组和图表类型。');
  if(next.length>12)return {boards,focus,reply:'最多可配置 12 个页面，请先移除不再使用的页面。',changed:false};
  targets.forEach(b=>options(text,b));selected=targets.at(-1);
  return result(targets.map(b=>'「'+b.name+'」：近 '+b.days+' 天，按'+b.group+'展示'+b.chart+(b.searchable?'，支持搜索':'')+(b.downloadable?'，可导出报表':'')+'。').join('\n'),true);
}

// Project-scoped reporting fixtures. No waybill identifiers, addresses or order rows enter the embed.
export function report(d:Design,b:Board) {
  const weights=[0.33,0.27,0.23,0.17], count=Math.round(d.total*Math.min(b.days/30,1));
  const risk=Math.min(count,Math.round(d.risk*0.4*Math.min(b.days/30,1)));
  const arrived=Math.floor(count*.82), timely=Math.max(0,arrived-Math.min(risk,Math.round(arrived*.09)));
  const total=b.kind==='risk'?risk:b.kind==='arrival'?timely:count;
  const labels=b.group==='线路'?['华东干线','华南干线','华北干线','其他线路']:b.group==='承运商'?['安捷物流','顺达运输','华通物流','其他承运商']:Array.from({length:Math.min(b.days,4)},(_,i)=>{
    const bins=Math.min(b.days,4),start=Math.floor(i*b.days/bins),end=Math.floor((i+1)*b.days/bins)-1;
    const label=(n:number)=>{const date=new Date(d.asOf);date.setUTCDate(date.getUTCDate()-b.days+1+n);return date.toISOString().slice(5,10);};
    return start===end?label(start):label(start)+'~'+label(end);
  });
  const split=(n:number)=>{let prev=0;const sum=weights.slice(0,labels.length).reduce((a,v)=>a+v,0);return labels.map((_,i)=>{const cur=Math.round(n*weights.slice(0,i+1).reduce((a,v)=>a+v,0)/sum);const v=cur-prev;prev=cur;return v;});};
  const values=split(total);
  const metrics=b.kind==='arrival'?[['到货准时率',arrived?(timely/arrived*100).toFixed(1)+'%':'—'],['已到货',arrived+' 单'],['延迟到货',arrived-timely+' 单']]:
    b.kind==='risk'?[['待核查运单',risk+' 单'],['风险占比',count?(risk/count*100).toFixed(1)+'%':'—'],['统计运单',count+' 单']]:
    [['发货总量',count+' 单'],['已到货',arrived+' 单'],['运输中',count-arrived+' 单']];
  return {metrics,rows:labels.map((name,i)=>({name,value:values[i]!})),total,label:b.kind==='arrival'?'准时到货':b.kind==='risk'?'疑似风险':'发货量'};
}
