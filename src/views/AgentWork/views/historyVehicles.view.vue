<script setup lang="ts">
import {computed,ref,watch,onBeforeUnmount} from 'vue';
import {ElPagination,ElConfigProvider} from 'element-plus';
import zhCn from 'element-plus/es/locale/lang/zh-cn';
import {Icon} from '@packages/icon';
import WorkspaceHeadingIcon from '../component/workspaceHeadingIcon.vue';
import {strokeIconPaths} from '../strokeIconPaths';
import DateRangeFilter from '../component/dateRangeFilter.comp.vue';
import {queryDateRange,inTaskDateRange,queryVehicleDays,completionDateBounds} from '../queryRetention';
import {useRouter,useRoute} from 'vue-router';
import {agentWorkData} from '@/pinia/agentWork';
import {useHistoryQuality} from '@/pinia/historyQuality';
import {useVehicleQueryArchive} from '@/pinia/vehicleQueryArchive';
import {useAgentDailyTasks} from '@/pinia/agentDailyTasks';
const work=agentWorkData(),history=useHistoryQuality(),archive=useVehicleQueryArchive(),router=useRouter(),route=useRoute();
const taskStore=useAgentDailyTasks();
watch(()=>taskStore.tasks.map(t=>t.id+':'+t.runs[0]?.id+':'+t.runs[0]?.status).join('|'),()=>taskStore.tasks.forEach(t=>archive.syncTask(t)),{immediate:true});
watch(()=>route.query.projectId,id=>{const project=work.projects.find(p=>p.id===id);if(project&&(work.currentProjectId!==id||work.workspaceMode!=='project'))work.switchProject(project);},{immediate:true});
const dateBounds=ref(completionDateBounds());
const type=ref('全部'),keyword=ref(''),range=ref<[string,string]>(queryDateRange()),page=ref(1);
const pageSize=ref(15),tableContainer=ref<HTMLElement>(),keywordInput=ref<HTMLInputElement>();

function createQueryConversation(){
  const recent=work.recentConversations.find(conversation=>conversation.projectId===work.currentProjectId);
  if(recent)work.openConversation(recent.id);else work.startNewConversation();
  void router.push({name:'agent-work-agent'});
}
function clearKeyword(){keyword.value='';keywordInput.value?.focus();}
const types=['车辆定位查询','车辆轨迹查询','历史业务质量分析'];
const owner=computed(()=>work.currentProjectId);
const timer=setInterval(()=>{history.tick();const bounds=completionDateBounds();if(bounds[1]!==dateBounds.value[1])dateBounds.value=bounds;},1000);onBeforeUnmount(()=>clearInterval(timer));
watch(()=>history.tasks.map(t=>t.id).join('|'),()=>{history.tasks.forEach(t=>archive.numberFor(t.id,t.projectId));},{immediate:true});
const tasks=computed(()=>[
 ...history.tasks.map(t=>({id:t.id,number:archive.numberFor(t.id,t.projectId),type:'历史业务质量分析',taskType:'长任务',projectId:t.projectId,completedAt:t.runs[0]?.finished||0,created:t.created,source:'历史业务质量分析',vehicles:history.vehicles.filter(v=>v.taskId===t.id),status:t.runs[0]?.status||'running'})),
 ...archive.records.map(t=>({id:t.id,number:archive.numberFor(t.id,t.projectId),type:t.type==='历史质量分析'?'历史业务质量分析':t.type,taskType:t.taskType||'普通任务',projectId:t.projectId,completedAt:t.completedAt||(t.status!=='running'?t.created:0),created:t.created,source:t.source,vehicles:t.targets.map(i=>i.vehicle),status:t.status||'completed'}))
].sort((a,b)=>b.created-a.created));
watch(()=>route.query.taskNumber,value=>{
  if(typeof value==='string')keyword.value=value;
},{immediate:true});
watch(keyword,value=>{
  if(typeof route.query.taskNumber==='string'&&value!==route.query.taskNumber){
    const query={...route.query};delete query.taskNumber;
    void router.replace({query});
  }
});
const filtered=computed(()=>tasks.value.filter(t=>t.projectId===owner.value&&(!t.completedAt||inTaskDateRange(t.completedAt,range.value))&&(type.value==='全部'||t.type===type.value)&&[t.number,...t.vehicles.map(v=>v.plate)].join(' ').includes(keyword.value.trim().toUpperCase())));
const metrics=computed(()=>types.map(label=>({label,unit:'车/天',value:filtered.value.filter(t=>t.type===label).reduce((sum,t)=>sum+t.vehicles.reduce((count,v)=>{
 return count+queryVehicleDays(v.start,label==='车辆定位查询'?v.start:v.end);
},0),0)})));
watch([type,keyword,pageSize,()=>range.value.join('|')],()=>page.value=1);
const pages=computed(()=>Math.max(1,Math.ceil(filtered.value.length/pageSize.value))),shown=computed(()=>filtered.value.slice((page.value-1)*pageSize.value,page.value*pageSize.value));
function open(id:string){router.push({name:'agent-work-query-detail',query:{taskId:id,projectId:owner.value}});}
watch(pages,total=>{page.value=Math.min(page.value,total);});
watch([page,pageSize],()=>{if(tableContainer.value)tableContainer.value.scrollTop=0;});
const plateText=(t:typeof tasks.value[number])=>[...new Set(t.vehicles.map(v=>v.plate))].join('、')||'—';
const timeText=(t:typeof tasks.value[number])=>t.vehicles.map(v=>(t.vehicles.length>1?v.plate+' · ':'')+v.start+(t.type==='车辆定位查询'?'':' 至 '+v.end)).join('；')||'—';
const completedText=(value:number)=>value?new Date(value).toLocaleString('sv-SE',{timeZone:'Asia/Shanghai'}):'—';
</script>
<template>
  <section class="history-main history-vehicle-list order-list-page">
    <header class="list-header">
      <h1><WorkspaceHeadingIcon :svg="strokeIconPaths.list" :size="16" />历史车辆位置轨迹</h1>
      <button type="button" class="history-button" @click="createQueryConversation">通过对话查询</button>
    </header>
    <section class="list-summary"><div class="summary-metrics"><div v-for="metric in metrics" :key="metric.label" class="summary-item"><span>{{metric.label}}</span><div class="summary-value"><strong>{{metric.value}}</strong><span>{{metric.unit}}</span></div></div></div><p class="retention-note">车辆定位查询、车辆轨迹查询记录保留7天，历史业务质量分析记录保留30天。</p></section>
    <div class="filter-scroll"><form class="history-filters" @submit.prevent="page=1">
      <label>任务类型<select v-model="type" class="history-field" aria-label="任务类型筛选"><option>全部</option><option v-for="t in types" :key="t">{{t}}</option></select></label>
      <label><span>任务完成时间</span><DateRangeFilter v-model:start="range[0]" v-model:end="range[1]" :min="dateBounds[0]" :max="dateBounds[1]" /></label>
      <label class="keyword-filter">任务编号 / 车牌号<div class="keyword-field"><Icon :svg="strokeIconPaths.search" :size="16" /><input ref="keywordInput" v-model="keyword" placeholder="搜索任务编号或车牌号" aria-label="任务编号或车牌号" /><button v-if="keyword" type="button" class="clear-keyword" aria-label="清空任务编号或车牌号" title="清空" @click="clearKeyword"><Icon :svg="strokeIconPaths.x" :size="14" /></button></div></label>
      <button type="submit" class="query-button">查询</button>
    </form></div>
    <div ref="tableContainer" class="order-list-table">
      <table class="history-table">
        <colgroup><col style="width:12%" /><col style="width:17%" /><col style="width:16%" /><col style="width:27%" /><col style="width:18%" /><col style="width:10%" /></colgroup>
        <thead><tr><th title="RW加六位递增流水号，从RW000001开始">任务编号</th><th>任务类型</th><th>车牌号</th><th>查询时间点 / 时间段</th><th>任务完成时间</th><th>操作</th></tr></thead>
        <tbody><tr v-for="t in shown" :key="t.id">
          <td><span class="cell-text task-number" :title="t.number">{{t.number}}</span></td>
          <td><span class="cell-text" :title="t.type">{{t.type}}</span></td>
          <td><span class="cell-text" :title="plateText(t)">{{plateText(t)}}</span></td>
          <td><span class="cell-text" :title="timeText(t)">{{timeText(t)}}</span></td>
          <td><span class="cell-text" :title="completedText(t.completedAt)">{{completedText(t.completedAt)}}</span></td>
          <td><div class="row-actions"><button type="button" class="history-button" :disabled="t.status==='running'" @click="open(t.id)">{{t.status==='running'?'任务执行中':'查看详情'}}</button></div></td>
        </tr><tr v-if="!shown.length"><td colspan="6" class="empty-cell">暂无匹配的查询任务</td></tr></tbody>
      </table>
    </div>
    <footer class="list-pagination"><span>共 {{filtered.length}} 条</span><ElConfigProvider :locale="zhCn"><ElPagination v-model:current-page="page" v-model:page-size="pageSize" :page-sizes="[15,30,50,100]" :total="filtered.length" :pager-count="7" background layout="sizes, prev, pager, next, jumper" /></ElConfigProvider></footer>
  </section>
</template>
<style scoped>
.history-vehicle-list{height:100%;min-height:0;min-width:0;background:#fff;color:#334155}.list-header{height:48px;flex-shrink:0;display:flex;align-items:center;justify-content:space-between;padding:0 16px;border-bottom:1px solid #e2e6ea}.list-header h1{display:flex;align-items:center;gap:8px;font-size:14px;line-height:20px;font-weight:600;color:#172b4d}.header-icon{display:flex;align-items:center;justify-content:center;width:28px;height:28px;background:#f5f5f3;border-radius:6px}.list-summary{padding:12px 16px;border-bottom:1px solid #e2e6ea;flex-shrink:0}.summary-metrics{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}.retention-note{margin:8px 0 0;font-size:12px;color:#566474}.summary-item{padding:12px;background:#f7f7f5;border-radius:6px;font-size:12px;color:#566474}.summary-value{display:flex;align-items:baseline;gap:6px;margin-top:4px}.summary-value>span{font-size:12px;color:#566474}.summary-item strong{display:block;font-size:22px;line-height:28px;font-weight:600;color:#172b4d;font-variant-numeric:tabular-nums}.filter-scroll{flex-shrink:0;overflow-x:auto;border-bottom:1px solid #e2e6ea}.history-filters{display:grid;grid-template-columns:180px 320px minmax(180px,1fr) 64px;align-items:end;gap:12px;padding:12px 16px;min-width:820px}.history-filters>label{display:flex;min-width:0;flex-direction:column;gap:6px;font-size:12px;line-height:16px;color:#566474}.history-field,.keyword-field{box-sizing:border-box;height:40px;border:1px solid #b9c2cd;border-radius:6px;background:#fbfbfa;color:#334155;font-size:14px;padding:8px 12px;min-width:0}.history-filters :deep(input[type=date]){font-size:14px}.history-filters :deep(label>div){height:40px}.keyword-field{display:flex;gap:8px;align-items:center;color:#94a3b8}.clear-keyword{display:grid;place-items:center;flex-shrink:0;width:22px;height:22px;border-radius:50%;color:#94a3b8}.clear-keyword:hover{color:#334155;background:#eef0f3}.clear-keyword:focus-visible{outline:2px solid #4775af;outline-offset:1px}.keyword-field input{width:100%;min-width:0;outline:none;background:transparent;color:#334155;font-size:14px}.query-button{height:40px;padding:0 16px;border-radius:6px;background:#0f172a;color:white;font-size:14px;cursor:pointer}.query-button:hover{background:#334155}.order-list-table{flex:1;min-width:0;min-height:0;overflow:auto;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:#cbd5e1 transparent}.history-table{width:100%;min-width:960px;table-layout:fixed;border-collapse:collapse}.history-table thead{position:sticky;top:0;z-index:1}.history-table th{padding:12px;background:#f7f7f5;font-size:12px;font-weight:600;color:#566474;white-space:nowrap}.history-table td{height:72px;padding:12px;font-size:14px;color:#334155;vertical-align:middle;white-space:nowrap;border-bottom:1px solid #ededea}.history-table tbody tr:hover{background:#f7f7f5}.cell-text{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;line-height:20px}.task-number{font-weight:600;color:#0f172a}.row-actions{display:flex;align-items:center;gap:8px;white-space:nowrap}.history-vehicle-list .history-button{flex-shrink:0;border:1px solid #deded9;border-radius:6px;background:white;padding:6px 10px;font-size:14px;line-height:20px;white-space:nowrap}.history-vehicle-list .history-button:hover:not(:disabled){background:#0f172a;color:white;border-color:#0f172a}.history-vehicle-list .history-button:disabled{opacity:.45;cursor:not-allowed}.history-table .empty-cell{text-align:center;height:140px;color:#94a3b8}.list-pagination{min-height:60px;flex-shrink:0;display:flex;align-items:center;justify-content:flex-end;gap:16px;padding:12px 16px;border-top:1px solid #e2e6ea;overflow-x:auto;font-size:12px;color:#566474;white-space:nowrap}.list-pagination :deep(.el-pagination){--el-color-primary:#0f172a;flex-shrink:0}.list-pagination :deep(.el-pager li),.list-pagination :deep(.btn-prev),.list-pagination :deep(.btn-next){border-radius:7px}.list-pagination :deep(.el-select){width:108px}.list-pagination :deep(.el-input__wrapper),.list-pagination :deep(.el-select__wrapper){box-shadow:0 0 0 1px #deded9 inset;border-radius:6px}.list-pagination :deep(.el-pager li.is-active){background:#0f172a}
.history-filters :focus-within:is(.keyword-field, label > div), .history-field:focus-visible {
  outline: 2px solid #245dba;
  outline-offset: 2px;
}
@media (max-width: 700px) {
  .summary-metrics { gap: 6px; }
  .summary-item { padding: 8px; }
  .summary-value { gap: 3px; }
  .summary-value > span { white-space: nowrap; }
  .history-filters { grid-template-columns: minmax(0, 1fr) auto; min-width: 0; gap: 8px; }
  .history-filters > label:not(.keyword-filter) { grid-column: 1 / -1; }
  .list-pagination { justify-content: flex-start; }
}
</style>
