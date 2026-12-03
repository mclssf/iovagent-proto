<script setup lang="ts">
import {computed,ref,watch,onBeforeUnmount} from 'vue';
import {useRoute,useRouter} from 'vue-router';
import {agentWorkData} from '@/pinia/agentWork';
import {useHistoryQuality} from '@/pinia/historyQuality';
import {useVehicleQueryArchive} from '@/pinia/vehicleQueryArchive';
import {useProjectTaskNotices} from '@/pinia/projectTaskNotices';
import HistoryDetail from './historyDetail.view.vue';
import MultiVehicleLocations from '../component/multiVehicleLocations.comp.vue';
const work=agentWorkData(),router=useRouter(),route=useRoute(),history=useHistoryQuality(),archive=useVehicleQueryArchive(),selected=ref('');
const retentionTimer=setInterval(()=>history.prune(),60000);onBeforeUnmount(()=>clearInterval(retentionTimer));
const record=computed(()=>archive.records.find(r=>r.id===route.query.taskId));
const historical=computed(()=>history.tasks.find(t=>t.id===route.query.taskId));
const notices=useProjectTaskNotices();
watch(()=>[record.value?.id,record.value?.runId,historical.value?.id,historical.value?.runs[0]?.id],()=>{
  if(record.value?.taskType==='长任务'&&record.value.status!=='running')notices.markRead(record.value.id,record.value.runId);
  const task=historical.value;if(task?.runs[0]?.status==='completed')notices.markRead(task.id,task.runs[0].id);
},{immediate:true});

const targets=computed(()=>record.value?.targets||history.vehicles.filter(v=>v.taskId===historical.value?.id).map(vehicle=>({vehicle,locationUrl:undefined})));
watch(()=>targets.value.map(t=>t.vehicle.id).join('|'),()=>selected.value=targets.value.find(t=>t.vehicle.id===route.query.vehicleId)?.vehicle.id||targets.value[0]?.vehicle.id||'',{immediate:true});
const target=computed(()=>targets.value.find(t=>t.vehicle.id===selected.value));
const isHistorical=computed(()=>record.value?.type==='历史质量分析'||!!historical.value);
function openWindow(){const url=new URL('/vehicle-query',window.location.origin);url.searchParams.set('taskId',String(route.query.taskId));if(selected.value)url.searchParams.set('vehicleId',selected.value);window.open(url.href,'_blank','noopener,noreferrer');}
function returnToList(){const projectId=record.value?.projectId||historical.value?.projectId||'';const destination={name:'agent-work-history-vehicles',query:projectId?{projectId}:{scope:'personal'}};if(window.parent!==window)window.parent.location.assign(router.resolve(destination).href);else void router.push(destination);}
const number=computed(()=>record.value||historical.value?archive.numberFor(String(route.query.taskId),record.value?.projectId||historical.value?.projectId||''):'');
</script>
<style scoped>
:global(html:has(.query-detail)),:global(body:has(.query-detail)){min-width:0}
</style>
<template>
  <div class="query-detail">
    <header v-if="isHistorical" class="task-header">
      <button class="history-button" @click="returnToList">返回列表</button>
      <strong>历史业务质量分析 · {{number}}</strong>
      <label>车牌号<select v-model="selected" aria-label="选择查询车辆"><option v-for="item in targets" :key="item.vehicle.id" :value="item.vehicle.id">{{item.vehicle.plate}}</option></select></label>
      <button class="history-button new-window" :disabled="!number" @click="openWindow">新窗口打开</button>
    </header>
    <section v-if="isHistorical && (record?.taskName || historical?.name)" class="task-information">
      <strong>{{record?.taskName || historical?.name}}</strong><p>任务编号：{{number}} · 车辆 {{targets.length}} 辆 · {{record?.status==='failed'?'查询失败':record?.status==='running'||historical?.runs[0]?.status==='running'?'任务执行中':'处理结束'}}</p>
      <details v-if="record?.summary"><summary>任务执行结果</summary><p>{{record.summary}}</p></details>
    </section>
    <MultiVehicleLocations v-if="record?.type==='车辆定位查询' && targets.length>0" :vehicles="targets.map(t=>t.vehicle)" :selected="selected" @select="selected=$event"><template #actions><button class="history-button" @click="returnToList">返回列表</button><button class="history-button" :disabled="!number" @click="openWindow">新窗口打开</button></template></MultiVehicleLocations>
    <iframe v-else-if="target?.locationUrl" :src="target.locationUrl" :title="record?.type||'车辆查询详情'" />
    <HistoryDetail v-else-if="target?.vehicle.points.length" :key="target.vehicle.id" :query-vehicle="target.vehicle" embedded>
      <template v-if="!isHistorical" #actions><button class="history-button" @click="returnToList">返回列表</button><select v-if="targets.length>1" v-model="selected" aria-label="选择查询车辆"><option v-for="item in targets" :key="item.vehicle.id" :value="item.vehicle.id">{{item.vehicle.plate}}</option></select><button class="history-button" :disabled="!number" @click="openWindow">新窗口打开</button></template>
    </HistoryDetail>
    <div v-else class="empty">{{!targets.length?'未找到查询任务':historical?.runs[0]?.status==='running'||record?.status==='running'?'任务执行中，暂无可查看的轨迹':target?.vehicle.error||'该车辆暂无可查看的轨迹'}}</div>
  </div>
</template>
<style scoped>
.query-detail{height:100dvh;display:flex;flex-direction:column;min-width:0;width:100%;overflow:hidden;background:white}.task-header{display:flex;align-items:center;justify-content:flex-start;flex-wrap:wrap;gap:16px;min-height:48px;padding:8px 14px;border-bottom:1px solid #e2e2dc;font-size:13px;color:#334155;flex-shrink:0}.query-detail :deep(.history-button){border:1px solid #deded9;border-radius:6px;background:#fff;padding:6px 10px;font-size:12px;line-height:18px;white-space:nowrap}.query-detail :deep(.history-button:hover:not(:disabled)){background:#f7f7f5}.new-window{margin-left:auto}.query-detail label{display:flex;align-items:center;gap:8px}.query-detail select{border:1px solid #deded9;border-radius:5px;padding:5px 10px;background:white}.query-detail>iframe{flex:1;width:100%;min-height:0;border:0}.query-detail>:deep(.history-detail){flex:1;height:auto;min-height:0}.empty{padding:40px;text-align:center;color:#64748b}.task-information{padding:12px 16px;border-bottom:1px solid #e2e2dc;font-size:12px;color:#64748b;flex-shrink:0}.task-information>strong{font-size:14px;color:#0f172a}.task-information p,.task-information details{margin-top:8px}.task-information details p{white-space:pre-wrap}.task-information summary{cursor:pointer}
</style>
