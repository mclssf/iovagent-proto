// All aggregates use the same project snapshot.
import {library} from './waybillMetrics';
import { fieldKeys, type Field } from './model';
// T29 reports events and distinct vehicles. The chart labels vehicles separately.
const catalog=library.map(m=>[m.name,m.unit.split('·')[0]]);
const iso=t=>new Date(t).toISOString().slice(0,10);
export function normalizedReportDate(input: string) {
  const match = /^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})(?!\d)/.exec(input.trim());
  if (!match) return '';
  const [, y, m, d] = match;
  const date = [y, m.padStart(2, '0'), d.padStart(2, '0')].join('-');
  const timestamp = Date.parse(date);
  return Number.isFinite(timestamp) && iso(timestamp) === date ? date : '';
}
export const reportDate=(time=new Date())=>iso(time.getTime()+8*3600000);
export function reportHours(input: string) {
  const value = input.trim().replace(/[,，]/g, '');
  if (/^\d+(?:\.\d+)?$/.test(value)) return Number(value);
  const duration = /^(?:(\d+(?:\.\d+)?)\s*(?:小时|时))?\s*(?:(\d+(?:\.\d+)?)\s*分(?:钟)?)?$/.exec(value);
  if (!duration || (!duration[1] && !duration[2])) return NaN;
  return Number(duration[1] || 0) + Number(duration[2] || 0) / 60;
}
const types='偏航 停车超时 离线 围栏异常'.split(' ');
const status='在途 待发车 装货中 已到达 已完成'.split(' '),risk=['高风险','低风险','无风险'];
export const filterOptions = {risk, status, types};
export interface ReportWaybill {
  id: string; date: string; plate: string; carrier: string; status: string; listening: boolean|null;
  risk: string; events: string[]; connected: boolean|null; km: number; hours: number;
  home: string; homeProvince: string; homeCity: string;
  from: string; fromProvince: string; fromCity: string;
  to: string; toProvince: string; toCity: string; route: string; provinces: string;
}
export function formatWaybillCell(row: ReportWaybill, field: Field) {
  if (field === '监听状态') return row.listening == null ? '—' : row.listening ? '监听中' : '未监听';
  if (field === '是否入网') return row.connected == null ? '—' : row.connected ? '是' : '否';
  if (field === '异常类型') return row.events.join('、') || '—';
  const value = row[fieldKeys[field]];
  return Number.isNaN(value) ? '—' : value;
}
// City-level GCJ-02 anchors for planning only, never GPS evidence or facility positions.
const cityCenters: Record<string,[number,number]>={
  武汉:[30.5931,114.3054],宜昌:[30.6920,111.2865],南京:[32.0603,118.7969],苏州:[31.2990,120.5853],
  上海:[31.2304,121.4737],合肥:[31.8206,117.2272],长沙:[28.2282,112.9388],广州:[23.1291,113.2644],
  深圳:[22.5431,114.0579],厦门:[24.4798,118.0894],郑州:[34.7466,113.6254],济南:[36.6512,117.1201],
  成都:[30.5728,104.0668],杭州:[30.2741,120.1551],宁波:[29.8683,121.5440],邢台:[37.0706,114.5048]
};
export function reportRoute(row:ReportWaybill){
  return [cityCenters[row.fromCity],cityCenters[row.toCity]];
}

export type Scope={idOnly?:boolean;risk?:string;status?:string;abnormal?:boolean;event?:string;q?:string;page?:number;tab?:number};
export const tracks=['运单概况','车辆承运','企业与线路','里程与时长','异常分布'];
const groups=[[1,2,3,4,5,6,7,8,9,23],[10,11,12,13,16,14,15],[17,18,19,20,21,22,24],[25,26,27,28],[29,30,31]];

const count=a=>a.length,distinct=(a,k='plate')=>new Set(a.map(r=>r[k]).filter(v=>v && v!=='—')).size;
const sum=(a,k)=>a.reduce((v,r)=>v+r[k],0);
const avg=(x,n)=>n?x/n:null;
function group(a,key,vehicles=false){
  const g=new Map();
  for(const r of a){
    const k=key(r);
    if(!g.has(k))g.set(k,[]);
    g.get(k).push(r);
  }
  return Array.from(g,([label,list])=>({label,value:list.length,...(vehicles?{vehicles:distinct(list)}:{})}))
    .sort((a,b)=>b.value-a.value||String(a.label).localeCompare(String(b.label),'zh'));
}
function compute(i,a,p){
  if(i===23&&a.some(r=>r.listening==null))return null;
  if(i>=10&&i<=13&&a.some(r=>r.connected==null))return null;
  if(i===14&&a.some(r=>r.home==='—')||i===21&&a.some(r=>r.provinces==='—'))return null;
  if(i===1)return a.length;
  if(i<=6)return a.filter(r=>r.status===status[i-2]).length;
  if(i<=9)return a.filter(r=>r.risk===risk[i-7]).length;
  if(i<=13)return (i<12?count:distinct)(a.filter(r=>r.connected===(i%2===0)));
  if(i===14)return group([...new Map(a.map(r=>[r.plate,r])).values()],r=>r.home);
  if(i===15){
    const bins = ['1次','2次','3-5次','6-10次','>10次'].map(label=>({label,value:0}));
    for (const {value:n} of group(a,r=>r.plate)) bins[n<=2?n-1:n<=5?2:n<=10?3:4].value++;
    return bins;
  }
  if(i===16)return avg(a.length,distinct(a));
  if(i<=18)return distinct(a,i===17?'from':'to');
  if(i===23)return a.filter(r=>r.listening).length;
  if(i<=24)return group(a,r=>r[({19:'from',20:'to',21:'provinces',22:'route',24:'carrier'})[i]],i===21||i===22).slice(0,p.topN??10);
  if(i<=28){
    const rows = i%2 ? a : a.filter(r=>r.status==='已完成');
    const field=i<=26?'km':'hours';
    if(rows.some(r=>!Number.isFinite(r[field])))return null;
    const total=sum(rows,field);
    return i%2?total:avg(total,rows.length);
  }
  if(i<=31){
    const events=a.flatMap(r=>r.events.filter(e=>!p.event||e===p.event).map(e=>({e,plate:r.plate})));
    return i===31 ? events.length : group(events,r=>r.e,i===29);
  }
  return null;
}

export function waybill_query(source:ReportWaybill[],p:Scope,codes?:number[]){
  const {page=1,q=''}=p;
  if (codes?.length === 0) {
    return { matched: [], ...filterOptions, metrics: [], total: 0, rows: [] };
  }
  const list=source.filter(r=>(!p.abnormal||r.events.length)&&(!p.status||r.status===p.status)&&(!p.risk||r.risk===p.risk)&&(!p.event||r.events.includes(p.event))&&
    (!q||(p.idOnly?[r.id]:[r.id,r.plate,r.carrier,r.route,r.from,r.to]).some(x=>x.includes(q.trim()))));
  const requested=codes??groups[p.tab||0]??[];
  const codesToShow=requested.filter(i=>Number.isInteger(i)&&i>=1&&i<=library.length);
  const metrics=codesToShow.map(i=>{
    const [name,unit]=catalog[i-1];
    const value=compute(i,list,p);
    const bars=Array.isArray(value)?value as {label:string;value:number;vehicles?:number}[]:null;
    return {code:i,name,unit,bars,max:bars?Math.max(1,...bars.map(x=>x.value)):1,value:typeof value==='number'&&Number.isFinite(value)?+value.toFixed(2):'—'};
  });
  return {matched:list,status,risk,types:[...new Set(source.flatMap(r=>r.events))],metrics,total:list.length,rows:list.slice((page-1)*10,page*10)};
}
