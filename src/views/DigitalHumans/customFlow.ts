import type { Scope } from './waybillData';
export type Extension={category?:string;delay?:number;amount?:number};
export type Binding={enabled:boolean[];threshold:number;grace:number;extraRows?:Record<string,Extension>;sample?:boolean;mapping?:string[];queries?:string[]};
export type Flow=Binding & {stage:number;scope:Scope;partial:boolean;defined:boolean;source?:string;verified?:boolean};
export function sampleRow(id:string):Extension{
  let h=7;
  for(const c of id)h=(h*31+c.charCodeAt(0))%100003;
  return {category:['空调','冰箱','洗衣机','电视'][h%4],delay:(h%12-8)*10,amount:1000+h%18000};
}
export function supplement(id:string,b:Binding){
  return b.sample?sampleRow(id):b.extraRows?.[id]||{};
}
export type RecordRow=ReturnType<typeof import('./waybillData').waybill_query>['rows'][number];
export function summarize(rows:RecordRow[],b:Binding){
  const categories=new Map<string,number>(),carriers=new Map<string,{n:number;ok:number}>();
  let abnormal=0,high=0,priced=0,arrived=0,onTime=0,classified=0;
  for(const r of rows){
    if(r.events.length)abnormal++;
    const {category,delay,amount}=supplement(r.id,b);
    if(category){classified++;categories.set(category,(categories.get(category)||0)+1);}
    if(amount!=null){priced++;if(amount>=b.threshold)high++;}
    if(delay!=null&&['已完成','已到达'].includes(r.status)){
      const c=carriers.get(r.carrier)||{n:0,ok:0};
      arrived++;c.n++;
      if(delay<=b.grace){onTime++;c.ok++;}
      carriers.set(r.carrier,c);
    }
  }
  return {total:rows.length,abnormal,high,priced,arrived,onTime,classified,categories:[...categories].sort((a,b)=>b[1]-a[1]),carriers:[...carriers]};
}
export const percent=(n:number,total:number)=>total?(100*n/total).toFixed(1)+'%':'—';
