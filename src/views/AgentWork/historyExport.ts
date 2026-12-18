import { strToU8, zipSync } from 'fflate';
import type { HistoryVehicle } from './historyTypes';
import {historyH5} from './historyH5';
export function historyTimestamp() {return new Date().toLocaleString('sv-SE',{timeZone:'Asia/Shanghai'}).replace(/[-:]/g,'').replace(' ','_')+'_'+String(new Date().getMilliseconds()).padStart(3,'0');}
const cell=(value:unknown)=>'"'+String(value??'').replace(/"/g,'""')+'"';
export function historyCsv(vehicle:HistoryVehicle) {
  return '\uFEFF'+[['车牌号','开始时间','结束时间','上报时间','经度','纬度','GPS里程(km)','位置描述','停车时长(分钟)','离线时长(分钟)'],...vehicle.points.map(p=>[vehicle.plate,vehicle.start,vehicle.end,p.at,p.lng,p.lat,p.km,p.location,p.stop,p.offline])].map(row=>row.map(cell).join(',')).join('\r\n');
}
export async function historyArchive(vehicles:HistoryVehicle[], image?:{name:string;bytes:Uint8Array}) {
  const ready=vehicles.filter(v=>v.points.length);
  if(!ready.length)throw new Error('暂无可导出的轨迹');
  const files:Record<string,Uint8Array>={};
  const manifest=[];
  const stamp=historyTimestamp();
  for(const [index,v] of ready.entries()){const name=`车辆轨迹/${String(index+1).padStart(2,'0')}_${v.plate}_${stamp}.html`;const bytes=strToU8(historyH5(v));files[name]=bytes;const digest=await crypto.subtle.digest('SHA-256',bytes);manifest.push({plate:v.plate,start:v.start,end:v.end,file:name,sha256:Array.from(new Uint8Array(digest)).map(b=>b.toString(16).padStart(2,'0')).join('')});}
  if(image) files[image.name]=image.bytes;
  files['存证清单.json']=strToU8(JSON.stringify({exportedAt:new Date().toISOString(),vehicles:manifest},null,2));
  return zipSync(files);
}
export function saveHistoryFile(bytes:Uint8Array,name:string,type='application/zip') {const url=URL.createObjectURL(new Blob([bytes as BlobPart],{type}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);}
