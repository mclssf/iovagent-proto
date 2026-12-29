import {unzipSync,strFromU8} from 'fflate';
import {read,utils} from 'xlsx';
import type {DailyTask,TaskRun} from './dailyTasks';
import type {HistoryVehicle} from './historyTypes';
import {hasHistoryTaskIntent} from './ordinaryTaskSkills';
export function isHistoricalAnalysisTask(task:Pick<DailyTask,'name'|'prompt'|'historyTaskId'|'agentDecision'|'attachments'>,run?:TaskRun){return !!task.historyTaskId||!!task.agentDecision?.historicalIndexes.length||!!run?.skills?.some(s=>s.id==='history-business-quality')||/历史(?:业务)?质量分析/.test(task.name+' '+task.prompt)||!!task.attachments?.some(file=>/历史(?:业务)?质量分析/.test(file.name));}
export function isTrajectoryTask(task: DailyTask) {
  if (task.wasteReport || task.scenario === 'waybill-evidence' || task.trigger === 'email') return false;
  if (task.historyTaskId || task.runs?.some(run => run.trajectoryVehicles)) return true;
  if (/历史(?:业务)?质量分析/.test(task.name + ' ' + task.prompt) ||
      task.attachments?.some(file => /历史(?:业务)?质量分析/.test(file.name))) return true;

  // An Excel routing decision can use the history service for just a few rows.
  // It does not turn a waybill report or a legacy archive package into a map.
  if (!task.projectId || !hasHistoryTaskIntent(task.prompt)) return false;
  if (/运单/.test(task.prompt) && /打包|结果包|生成文件/.test(task.prompt)) return false;
  return true;
}
export function taskTrajectoryVehicles(task:DailyTask,run:TaskRun):HistoryVehicle[]{
  if(run.trajectoryVehicles?.length)return run.trajectoryVehicles;
  const entries=new Map<string,string>();
  for(const file of run.files||[]){
    try{
      const bytes=file.encoding==='base64'?Uint8Array.from(atob(file.content),c=>c.charCodeAt(0)):null;
      if(/\.zip$/i.test(file.name)&&bytes){for(const [name,value] of Object.entries(unzipSync(bytes)))if(/\.(html|csv)$/i.test(name))entries.set(name,strFromU8(value));}
      else if(/\.(html|csv)$/i.test(file.name))entries.set(file.name,bytes?strFromU8(bytes):file.content);
    }catch{/* Invalid legacy result files do not discard other valid results. */}
  }
  const vehicles:HistoryVehicle[]=[];
  for(const [name,content] of entries){
    try{
      if(/\.html$/i.test(name)){
        const json=content.match(/<script[^>]*id="track-data"[^>]*>([\s\S]*?)<\/script>/i)?.[1];
        if(!json)continue;const v=JSON.parse(json) as HistoryVehicle;
        if(v.plate&&Array.isArray(v.points)&&v.points.length)vehicles.push({...v,id:`${task.id}:${vehicles.length}`,taskId:task.id,projectId:task.projectId});
      }else{
        const book=read(content,{type:'string'}),rows=utils.sheet_to_json<Record<string,string>>(book.Sheets[book.SheetNames[0]],{defval:''});
        const plate=rows[0]?.['车牌号'];if(!plate)continue;
        const points=rows.map(r=>({at:r['定位时间']||r['上报时间'],lng:Number(r['经度']),lat:Number(r['纬度']),km:null,location:r['地点']||r['位置描述']||'',stop:Number(r['停车时长(分钟)'])||0,offline:Number(r['离线时长(分钟)'])||0})).filter(p=>p.at&&Number.isFinite(p.lng)&&Number.isFinite(p.lat));
        if(points.length)vehicles.push({id:`${task.id}:${vehicles.length}`,taskId:task.id,projectId:task.projectId,plate,start:points[0].at,end:points[points.length-1].at,points,error:'',source:name,row:2});
      }
    }catch{/* Keep available vehicles when a legacy file cannot be parsed. */}
  }
  return [...new Map(vehicles.map(v=>[`${v.plate}|${v.start}|${v.end}`,v])).values()];
}
