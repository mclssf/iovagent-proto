/** Historical analysis accepts only the inclusive window three years to six months ago (UTC+8). */
export function historyQueryDateError(start:string,end:string,now=Date.now()){
  const parse=(value:string)=>Date.parse(/[zZ]$|[+-]\d{2}:?\d{2}$/.test(value)?value:value.replace(' ','T')+'+08:00');
  const shiftMonths=(months:number)=>{
    const date=new Date(now+8*3600000),day=date.getUTCDate();
    date.setUTCDate(1);date.setUTCMonth(date.getUTCMonth()+months);
    const last=new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,0)).getUTCDate();
    date.setUTCDate(Math.min(day,last));return date.getTime()-8*3600000;
  };
  const first=parse(start),last=parse(end);
  if(!Number.isFinite(first)||!Number.isFinite(last)||last<=first)return '查询起止时间无效，结束时间须晚于开始时间';
  if(first<shiftMonths(-36))return '历史业务质量分析开始时间不能早于3年前';
  if(last>shiftMonths(-6))return '历史业务质量分析结束时间须在半年前或更早';
  return '';
}
