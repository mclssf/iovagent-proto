import { historyQueryDateError } from '@/views/AgentWork/historyQueryWindow';
import { queryCompanyVehicle } from '@/api/companyVehicle';
import { queryExpired } from '@/views/AgentWork/queryRetention';
import { useVehicleQueryArchive } from './vehicleQueryArchive';
import { computed, ref, watch } from 'vue';
import { defineStore } from 'pinia';
import * as XLSX from 'xlsx';
import { ElNotification } from 'element-plus';
import { agentWorkData } from './agentWork';
import type { Project } from '@/views/AgentWork/interface';
import { historyProjectName, historySkillId, type HistoryInput, type HistoryIssue, type HistoryTask, type HistoryVehicle, type HistoryPoint } from '@/views/AgentWork/historyTypes';

export function parseHistoryRows(rows: Record<string, unknown>[], source: string, historical=true) {
  const records: HistoryInput[] = [], issues: HistoryIssue[] = [];
  const field = (row: Record<string, unknown>, names: string[]) => String(Object.entries(row).find(([k]) => names.includes(k.replace(/\s/g, '')))?.[1] ?? '').trim();
  const date = (value: string) => {
    if (/^\d+(\.\d+)?$/.test(value)) { const d = XLSX.SSF.parse_date_code(Number(value)); return d ? `${d.y}-${String(d.m).padStart(2,'0')}-${String(d.d).padStart(2,'0')} ${String(d.H).padStart(2,'0')}:${String(d.M).padStart(2,'0')}:${String(d.S).padStart(2,'0')}` : ''; }
    const normalized=value.replace(/年|月|\//g,'-').replace('日','').replace('T',' ');
    const match=/^(\d{4})-(\d{1,2})-(\d{1,2})(?: (\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(normalized);
    if(!match)return '';
    const [year,month,day,hour,minute,second]=match.slice(1).map(v=>Number(v||0));
    const parsed=new Date(year,month-1,day,hour,minute,second);
    if(parsed.getFullYear()!==year||parsed.getMonth()+1!==month||parsed.getDate()!==day||hour>23||minute>59||second>59)return '';
    return `${year}-${String(month).padStart(2,'0')}-${String(day).padStart(2,'0')} ${String(hour).padStart(2,'0')}:${String(minute).padStart(2,'0')}:${String(second).padStart(2,'0')}`;
  };
  rows.forEach((row, index) => {
    const plate = field(row, ['车牌号','车牌','车辆信息','车辆牌照','车辆号码']).toUpperCase();
    const start = date(field(row, ['开始时间','起始时间','运输开始时间','轨迹开始时间']));
    const end = date(field(row, ['结束时间','截止时间','运输结束时间','轨迹结束时间']));
    const reason = !/^[京津沪渝冀豫云辽黑湘皖鲁新苏浙赣鄂桂甘晋蒙陕吉闽贵粤青藏川宁琼][A-Z][A-Z0-9]{5,6}$/.test(plate) ? '车牌号无效' : !start || !end ? '开始时间或结束时间无效' : Date.parse(end) <= Date.parse(start) ? '结束时间须晚于开始时间' : Date.parse(end) > Date.now() ? '结束时间不能晚于当前时间' : historical ? historyQueryDateError(start,end) : '';
    const plateColor = field(row, ['车牌颜色','号牌颜色']);
    if (reason) issues.push({ source, row: index + 2, reason, plate });
    else records.push({ plate, plateColor, start, end, source, row: index + 2 });
  });
  return { records, issues };
}
export async function readHistoryFiles(files: File[]) {
  const records: HistoryInput[] = [], issues: HistoryIssue[] = [];
  for (const file of files) {
    if (!/\.(xlsx?|csv)$/i.test(file.name)) { issues.push({source:file.name,row:0,reason:'请上传 Excel 或 CSV 文件'}); continue; }
    try {
      const book = XLSX.read(await file.arrayBuffer(), { type:'array', cellDates:false });
      let hasRows = false;
      for (const name of book.SheetNames) {
        const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(book.Sheets[name], { defval:'' });
        if (!rows.length) continue;
        hasRows = true;
        if (rows.length > 10000) { issues.push({source:file.name,row:0,reason:'数据超过单次读取范围（10000行），未提交，请缩小处理范围'}); continue; }
        const parsed = parseHistoryRows(rows, file.name); records.push(...parsed.records); issues.push(...parsed.issues);
      }
      if (!hasRows) issues.push({source:file.name,row:0,reason:'文件中没有可导入的车辆记录'});
    } catch { issues.push({source:file.name,row:0,reason:'文件无法读取，请检查格式或文件是否损坏'}); }
  }
  return { records, issues };
}

// Deterministic local provider for the frontend prototype. No vehicle API is connected.
export function createHistoryPoints(input: HistoryInput): HistoryPoint[] {
  const places = [[113.58,37.87,'阳泉市郊区'],[113.54,37.96,'阳泉北收费站'],[113.46,38.08,'盂县南枢纽'],[113.38,38.17,'盂县服务区'],[113.30,38.29,'盂县北收费站']] as const;
  return Array.from({length:25}, (_,i) => {
    const segment = Math.min(3, Math.floor(i / 6)), ratio = (i - segment * 6) / 6, a=places[segment], b=places[segment+1];
    return { at:new Date(Date.parse(input.start)+(Date.parse(input.end)-Date.parse(input.start))*i/24).toLocaleString('sv-SE'), lng:a[0]+(b[0]-a[0])*ratio, lat:a[1]+(b[1]-a[1])*ratio, km:Math.round(i*2.6*10)/10, location:a[2], stop:i===12?45:0, offline:i===18?12:0 };
  });
}
export const useHistoryQuality = defineStore('historyQuality', () => {
  const work = agentWorkData();
  const projects = ref<Project[]>([]), vehicles = ref<HistoryVehicle[]>([]), tasks = ref<HistoryTask[]>([]);
  const pending = ref<{records:HistoryInput[];issues:HistoryIssue[];projectId?:string}|null>(null);
  watch(()=>work.currentProjectId,()=>{pending.value=null;});
  const storageKey='iovagent-history-quality-v1:v21:'+encodeURIComponent(localStorage.getItem('iovagent_login_user')||'local');
  try { const saved=JSON.parse(localStorage.getItem(storageKey)||'null'); if (saved && Array.isArray(saved.projects)&&Array.isArray(saved.vehicles)&&Array.isArray(saved.tasks)) { projects.value=saved.projects;vehicles.value=saved.vehicles;tasks.value=saved.tasks; } } catch { /* Keep usable empty state if local storage is damaged. */ }
  // Split saved batches locally without reissuing vehicle requests.
  tasks.value=tasks.value.flatMap(task=>{
    if(task.vehicleIds.length<=1)return [task];
    return task.vehicleIds.map((vehicleId,index)=>{
      const id=index===0?task.id:task.id+':vehicle:'+index;
      const vehicle=vehicles.value.find(v=>v.id===vehicleId);
      if(vehicle)vehicle.taskId=id;
      useVehicleQueryArchive().numberFor(id,task.projectId);
      return {...task,id,name:`历史业务质量分析（${vehicle?.plate||'车辆'}）`,vehicleIds:[vehicleId],runs:task.runs.map(r=>({...r,processed:Math.min(1,r.processed)}))};
    });
  });
  // One explicitly requested success example per local user; never calls a vehicle API.
  const exampleKey=storageKey+':success-example-20261211';
  if(work.currentProjectId&&!localStorage.getItem(exampleKey)){
    const taskId='history-success-example-20261211',vehicleId=taskId+':vehicle';
    if(!tasks.value.some(t=>t.id===taskId)){
      const now=Date.now();
      const input:HistoryInput={plate:'晋C00557D',plateColor:'黄色',start:'2025-12-10 23:00:00',end:'2025-12-11 02:00:00',source:'历史业务质量分析成功案例.xlsx',row:2};
      const points=createHistoryPoints(input).map(p=>({...p,stop:p.stop?5:0,offline:0}));
      vehicles.value.push({...input,id:vehicleId,projectId:work.currentProjectId,taskId,points,mileage:62.4,error:''});
      tasks.value.unshift({id:taskId,example:true,projectId:work.currentProjectId,name:'历史业务质量分析成功案例 · 晋C00557D',created:now-120000,vehicleIds:[vehicleId],runs:[{id:taskId+':run',started:now-120000,finished:now-1000,status:'completed',processed:1,phase:6}]});
      useVehicleQueryArchive().numberFor(taskId,work.currentProjectId);
    }
    localStorage.setItem(exampleKey,'1');
    localStorage.setItem(storageKey,JSON.stringify({projects:projects.value,vehicles:vehicles.value,tasks:tasks.value}));
  }
  const exampleDateKey=exampleKey+':december-2025';
  if(!localStorage.getItem(exampleDateKey)){
    const example=tasks.value.find(t=>t.id==='history-success-example-20261211');
    for(const vehicle of vehicles.value.filter(v=>example?.vehicleIds.includes(v.id))){
      vehicle.start='2025-12-10 23:00:00';vehicle.end='2025-12-11 02:00:00';
      vehicle.points=createHistoryPoints(vehicle).map(p=>({...p,stop:p.stop?5:0,offline:0}));
    }
    if(example){localStorage.setItem(exampleDateKey,'1');localStorage.setItem(storageKey,JSON.stringify({projects:projects.value,vehicles:vehicles.value,tasks:tasks.value}));}
  }
  function restoreProjects() {}
  function sync() {}
  watch([projects,vehicles,tasks],()=>{ sync(); try {localStorage.setItem(storageKey,JSON.stringify({projects:projects.value,vehicles:vehicles.value,tasks:tasks.value}));} catch { /* Existing session remains available. */ } },{deep:true});
  function prune(now=Date.now()) {
    const expired=new Set(tasks.value.filter(t=>t.runs[0]?.status !== 'running' && queryExpired(t.runs[0]?.finished || t.created,true,now)).map(t=>t.id));
    if(expired.size){tasks.value=tasks.value.filter(t=>!expired.has(t.id));vehicles.value=vehicles.value.filter(v=>!expired.has(v.taskId));sync();}
    useVehicleQueryArchive().prune(now);
  }
  prune();
  const currentVehicles=computed(()=>vehicles.value.filter(v=>v.projectId===work.currentProjectId));
  function importRecords(mode:'create'|'merge', projectId='') {
    if(pending.value?.projectId&&pending.value.projectId!==work.currentProjectId)throw new Error('项目已切换，请在当前项目重新上传车辆列表');
    if(!pending.value?.records.length) throw new Error('没有可导入的车辆记录');
    const invalid=pending.value.records.map(v=>historyQueryDateError(v.start,v.end)).find(Boolean);
    if(invalid)throw new Error(invalid);
    const ownerId = work.workspaceMode === 'project' ? work.currentProjectId : '';
    const project = { id: ownerId };
    const key=(v:HistoryInput)=>`${v.plate}|${Date.parse(v.start)}|${Date.parse(v.end)}`;
    const existing=new Set(vehicles.value.filter(v=>v.projectId===project!.id).map(key));
    const accepted:HistoryInput[]=[];let duplicates=0;
    for(const record of pending.value.records) { if(existing.has(key(record))) {duplicates++;continue;} existing.add(key(record));accepted.push(record); }
    if(!accepted.length) throw new Error('车辆及查询时间均已存在，没有新增记录');
    const created=accepted.map(v=>{
      const taskId=crypto.randomUUID();
      const vehicle:HistoryVehicle={...v,id:crypto.randomUUID(),projectId:project.id,taskId,points:[],error:''};
      vehicles.value.push(vehicle);
      const task:HistoryTask={id:taskId,projectId:project.id,name:`历史业务质量分析（${v.plate}）`,created:Date.now(),vehicleIds:[vehicle.id],runs:[],rejectedVehicles:[]};
      useVehicleQueryArchive().numberFor(task.id,task.projectId);
      tasks.value.unshift(task);
      const saved=tasks.value.find(t=>t.id===task.id)!;
      run(saved);
      return saved;
    });
    const task=created[0]!;
    sync();
    pending.value=null;
    return {task,tasks:created,duplicates};
  }
  const activeRequests=new Set<string>();
  function run(task:HistoryTask,onlyUnresolved=false) {
    if(task.runs[0]?.status==='running')return;
    const execution:import('@/views/AgentWork/historyTypes').HistoryRun={id:crypto.randomUUID(),started:Date.now(),finished:0,status:'running',processed:0,phase:0};
    task.runs.unshift(execution);activeRequests.add(execution.id);
    void (async()=>{
      let success=0;
      for(const id of task.vehicleIds){
        if(execution.status!=='running')break;
        const vehicle=vehicles.value.find(v=>v.id===id);if(!vehicle)continue;
        if(onlyUnresolved&&vehicle.points.length){success++;execution.processed++;continue;}
        const dateError=historyQueryDateError(vehicle.start,vehicle.end);
        if(dateError){vehicle.error=dateError;execution.processed++;continue;}
        if(!vehicle.plateColor?.trim()&&!task.plateColor?.trim()){vehicle.error='缺少车牌颜色，未提交';execution.processed++;continue;}
        execution.phase=4;
        try{
          const result=await queryCompanyVehicle({kind:'track',plate:vehicle.plate,color:vehicle.plateColor||task.plateColor,start:vehicle.start,end:vehicle.end});
          if(execution.status!=='running')break;
          vehicle.points=result.points;vehicle.error=result.error;vehicle.queriedAt=result.queriedAt;vehicle.mileage=result.mileage;if(result.points.length)success++;
        }catch(e){vehicle.error=e instanceof Error?e.message:'车辆轨迹查询失败';}
        execution.processed++;
      }
      if(execution.status==='running'){execution.status=success?'completed':'failed';execution.finished=Date.now();execution.phase=6;ElNotification.info({title:'历史轨迹查询已结束',message:`已获取 ${success} 辆车辆轨迹，请查看任务结果。`});}
      activeRequests.delete(execution.id);
    })();
  }
  function tick(now=Date.now()) {
    prune(now);
    for(const task of tasks.value){const execution=task.runs[0];if(execution?.status==='running'&&!activeRequests.has(execution.id)){execution.status='failed';execution.finished=now;for(const v of vehicles.value.filter(v=>v.taskId===task.id&&!v.points.length))v.error='查询中断，结果尚未确认，请核实后手动重新执行';}}
  }
  function stop(task:HistoryTask) {tick();const run=task.runs[0];if(run?.status==='running'){run.status='stopped';run.finished=Date.now();}}
  return {projects,vehicles,tasks,pending,currentVehicles,restoreProjects,importRecords,run,tick,stop,prune};
});
