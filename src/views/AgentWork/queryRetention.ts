const day=24*60*60*1000;
export function monthBefore(now:number){const offset=8*60*60*1000,d=new Date(now+offset),date=d.getUTCDate();d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()-1);const last=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate();d.setUTCDate(Math.min(date,last));return d.getTime()-offset;}
export function queryExpired(created:number,historical:boolean,now=Date.now()){return !Number.isFinite(created)||created<(now-(historical?30:7)*day);}
export function queryDateRange(month=false,now=Date.now()):[string,string]{const end=new Date(now),start=new Date(month?monthBefore(now):now-6*day);return [start,end].map(d=>d.toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'})) as [string,string];}
export function inTaskDateRange(created:number,range:string[]|null){if(!range?.length)return true;const date=new Date(created).toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'});return date>=range[0]&&date<=range[1];}

// Count covered calendar dates in China Standard Time, including both endpoints.
export function queryVehicleDays(start:string,end:string=start){
 const parse=(value:string)=>Date.parse(/[zZ]$|[+-]\d{2}:?\d{2}$/.test(value)?value:value.replace(' ','T')+'+08:00');
 const first=parse(start),last=parse(end);
 if(!Number.isFinite(first)||!Number.isFinite(last)||last<first)return 0;
 return Math.floor((last+8*3600000)/day)-Math.floor((first+8*3600000)/day)+1;
}

export function completionDateBounds(now=Date.now()):[string,string]{
 const date=(time:number)=>new Date(time+8*3600000).toISOString().slice(0,10);
 return [date(now-30*day),date(now)];
}
