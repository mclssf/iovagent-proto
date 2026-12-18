<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { Icon } from '@packages/icon';
import { strokeIconPaths } from '../strokeIconPaths';
import AppDialog from '@/components/AppDialog.vue';
import { useHistoryQuality } from '@/pinia/historyQuality';
const history = useHistoryQuality(), router=useRouter();
const fileNames=computed(()=>[...new Set(history.pending?.records.map(r=>r.source)||[])]);
const error=ref('');
watch(()=>history.pending,()=>{error.value='';});
function confirm(){try{const {task}=history.importRecords('merge');router.push({name:'agent-work-daily-tasks',query:{...(task.projectId?{projectId:task.projectId}:{scope:'personal'}),taskId:task.id}});}catch(e){error.value=(e as Error).message;}}
</script>
<template>
  <AppDialog :model-value="!!history.pending" title="导入历史车辆" width="640px" @update:model-value="history.pending=null">
    <p class="dialog-description">查询时间须在3年前至半年前。确认后按每辆车分别创建查询任务、独立编号并自动执行。</p>
    <div class="space-y-5">
      <div class="flex items-center gap-3 bg-[#f7f7f5] px-3.5 py-3"><span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-white text-emerald-700 shadow-sm"><Icon :svg="strokeIconPaths.fileSpreadsheet" :size="18" /></span><div class="min-w-0 flex-1"><div class="truncate text-sm font-medium text-slate-900">{{fileNames.join('、')||'车辆列表'}}</div><div class="mt-0.5 text-xs text-slate-500">识别 {{history.pending?.records.length||0}} 条车辆记录</div></div><span class="shrink-0 text-xs font-medium text-emerald-700">识别完成</span></div>
      <div v-if="history.pending?.issues.length" class="max-h-32 overflow-auto rounded border border-amber-200 bg-amber-50 p-3 text-sm" role="alert"><p v-for="(issue,index) in history.pending.issues" :key="index">{{issue.source}} · {{issue.row ? '第 '+issue.row+' 行' : '文件'}}：{{issue.reason}}</p></div>
    </div><p v-if="error" role="alert" class="mt-3 text-sm text-red-600">{{error}}</p>
    <template #footer><div class="dialog-footer"><span class="dialog-note">历史业务质量分析记录保留30天</span><div class="dialog-actions"><button type="button" class="dialog-button" @click="history.pending=null">暂不保存</button><button type="button" class="dialog-button dialog-primary" :disabled="!history.pending?.records.length" @click="confirm">创建任务并执行</button></div></div></template>
  </AppDialog>
</template>
