import { queryExpired } from '@/views/AgentWork/queryRetention';
import { defineStore } from 'pinia';
import { ref, watch } from 'vue';
import type { HistoryVehicle } from '@/views/AgentWork/historyTypes';
import type {DailyTask,TaskRun} from '@/views/AgentWork/dailyTasks';
import {isTrajectoryTask,isHistoricalAnalysisTask,taskTrajectoryVehicles} from '@/views/AgentWork/taskTrajectory';
export type VehicleQueryType = '历史质量分析' | '车辆定位查询' | '车辆轨迹查询';
export interface VehicleQueryTarget { vehicle: HistoryVehicle; locationUrl?: string }
export interface VehicleQueryRecord { id:string; status?:string; completedAt?:number; taskType?:'普通任务'|'长任务'; type:VehicleQueryType; created:number; source:string; projectId:string; targets:VehicleQueryTarget[]; taskName?:string; runId?:string; summary?:string }
export const useVehicleQueryArchive=defineStore('vehicleQueryArchive',()=>{
 const records=ref<VehicleQueryRecord[]>([]),numbers=ref<Record<string,string>>({});
 const owners=ref<Record<string,string>>({}),counters=ref<Record<string,number>>({});
 const serial=(value:string)=>{const match=/^(?:RW)?(\d{1,6})$/i.exec(String(value));return match?Number(match[1]):0;};
 const pool=(projectId:string)=>projectId?'project:'+projectId:'personal';
 try{const s=JSON.parse(localStorage.getItem('iovagent-query-archive-v1:v21:'+encodeURIComponent(localStorage.getItem('iovagent_login_user')||'local'))||'null');if(s){records.value=s.records||[];numbers.value=s.numbers||{};owners.value=s.owners||{};counters.value=s.counters||{};}}catch{}
 // Recover ownership before assigning new numbers, including tasks not yet opened.
 const register=(task:{id:string;projectId?:string})=>{owners.value[task.id]=task.projectId||'';};
 records.value.forEach(r=>{register(r);if(/历史(?:业务)?质量分析/.test(r.taskName||''))r.type='历史质量分析';});
 for(const key of ['iovagent-history-quality-v1','iovagent-ordinary-tasks-v2','iovagent-mailbox-tasks-v1']){
   try{const saved=JSON.parse(localStorage.getItem(key)||'null');const tasks=Array.isArray(saved)?saved:saved?.tasks;if(Array.isArray(tasks))tasks.forEach(task=>{register(task);if(isHistoricalAnalysisTask(task,task.runs?.[0])){const record=records.value.find(r=>r.id===task.id);if(record)record.type='历史质量分析';}});}catch{}
 }
 for(const [id,owner] of Object.entries(owners.value)){const key=pool(owner);counters.value[key]=Math.max(counters.value[key]||0,serial(numbers.value[id]));}
 watch([records,numbers,owners,counters],()=>{try{localStorage.setItem('iovagent-query-archive-v1:v21:'+encodeURIComponent(localStorage.getItem('iovagent_login_user')||'local'),JSON.stringify({records:records.value,numbers:numbers.value,owners:owners.value,counters:counters.value}));}catch{}},{deep:true,immediate:true});
 function prune(now=Date.now()){const kept=records.value.filter(r=>r.status==='running'||!queryExpired(r.completedAt||r.created,r.type==='历史质量分析',now));if(kept.length!==records.value.length)records.value=kept;}
 prune();
 function numberFor(id:string,projectId?:string){
   const owner=owners.value[id]??projectId??records.value.find(r=>r.id===id)?.projectId??'';
   owners.value[id]=owner;
   const key=pool(owner);
   const existing=serial(numbers.value[id]);
   if(existing>0){
     const formatted='RW'+String(existing).padStart(6,'0');
     if(numbers.value[id]!==formatted)numbers.value[id]=formatted;
     counters.value[key]=Math.max(counters.value[key]||0,existing);
     return formatted;
   }
   const next=Math.max(counters.value[key]||0,...Object.entries(numbers.value).filter(([taskId])=>owners.value[taskId]===owner).map(([,value])=>serial(value)))+1;
   if(next>999999)throw new Error('任务编号已达到上限');
   numbers.value[id]='RW'+String(next).padStart(6,'0');
   counters.value[key]=next;
   return numbers.value[id];
 }
 function add(record:Omit<VehicleQueryRecord,'id'|'created'>){const value={...record,id:crypto.randomUUID(),created:Date.now()};numberFor(value.id,value.projectId);records.value.unshift(value);return records.value[0]!;}
 function splitRecord(record:VehicleQueryRecord){
   if(record.type==='车辆定位查询'||record.targets.length<=1)return [record];
   const targets=[...record.targets];
   const values=targets.map((target,index)=>{
     const id=index===0?record.id:record.id+':vehicle:'+index;
     numberFor(id,record.projectId);
     target.vehicle.taskId=id;
     return {...record,id,targets:[target]};
   });
   records.value=records.value.filter(r=>!r.id.startsWith(record.id+':vehicle:'));
   const index=records.value.findIndex(r=>r.id===record.id);
   if(index>=0)records.value.splice(index,1,...values);
   return values.map(value=>records.value.find(r=>r.id===value.id)!);
 }
 function addBatch(record:Omit<VehicleQueryRecord,'id'|'created'>){return splitRecord(add(record));}
 records.value.slice().forEach(splitRecord);
 function syncTask(task:DailyTask,run:TaskRun=task.runs[0]){
   if(!run||task.historyTaskId||!isTrajectoryTask(task)||!['complete','partial','failed','stopped'].includes(run.status))return;
   const historical=isHistoricalAnalysisTask(task,run);
   const completedAt=run.finishedAt||run.startedAt;
   if(queryExpired(completedAt,historical))return;
   const previous=records.value.find(r=>r.id===task.id);
   if(previous?.runId===run.id){if(historical)previous.type='历史质量分析';return previous;}
   const value:VehicleQueryRecord={id:task.id,created:task.createdAt,completedAt,projectId:task.projectId,taskType:'长任务',type:historical?'历史质量分析':'车辆轨迹查询',source:task.projectContext?.name||'做任务',taskName:task.name,runId:run.id,summary:run.result,status:run.status==='failed'?'failed':'completed',targets:taskTrajectoryVehicles(task,run).map(vehicle=>({vehicle}))};
   numberFor(task.id,task.projectId);
   if(previous)Object.assign(previous,value);else records.value.unshift(value);
   splitRecord(value);
   return records.value.find(r=>r.id===task.id);
 }
 return {records,numbers,numberFor,add,addBatch,prune,syncTask};
});
