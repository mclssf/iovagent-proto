<script setup lang="ts">
import { computed, ref } from 'vue';
import { ElButton, ElDialog, ElMessage } from 'element-plus';
import { usePhase1, clone } from '@/pinia/phase1';
import { agentWorkData } from '@/pinia/agentWork';
import type { P1SkillId } from '@/views/AgentWork/interface';
import { phaseSkills } from './catalog';
import { taskRule } from './ruleLanguage';
import MonitorTaskFields from './MonitorTaskFields.vue';

const props = defineProps<{ projectId: string; taskId: P1SkillId }>();
const emit = defineEmits<{ close: [] }>();
const store = usePhase1();
const work = agentWorkData();
const baseline = store.config(props.projectId).version;
const draft = ref(clone(store.config(props.projectId)));
const task = computed(() => phaseSkills.find((item) => item.id === props.taskId)!);
const error = ref('');
function save() {
  if (!store.saveConfig(props.projectId, clone(draft.value), baseline)) {
    error.value = store.error;
    return;
  }
  const project = work.projects.find((item) => item.id === props.projectId);
  if (project) project.skillIds = [...(project.skillIds || []).filter((id) => !phaseSkills.some((item) => item.id === id)), ...store.config(props.projectId).selectedSkills];
  ElMessage.success('任务配置已保存');
  emit('close');
}
</script>

<template>
  <ElDialog :model-value="true" title="编辑系统任务" width="640px" style="max-width: calc(100vw - 32px)" :close-on-click-modal="false" @close="emit('close')">
    <div class="monitor-form">
      <label class="form-row">任务名称<input :value="task.name" readonly aria-label="任务名称" /></label>
      <section class="rule-copy"><h3>任务说明与规则</h3><p>{{ task.description }} {{ taskRule(draft, taskId) }}</p></section>
      <fieldset><legend>参数配置</legend>
        <MonitorTaskFields :draft="draft" :task-id="taskId" />
      </fieldset>
      <p v-if="error" class="form-error" role="alert">{{ error }}</p>
    </div>
    <template #footer><ElButton @click="emit('close')">取消</ElButton><ElButton type="primary" @click="save">保存任务</ElButton></template>
  </ElDialog>
</template>

<style scoped>
.monitor-form{font-size:13px;line-height:1.6}.monitor-form h3{font-size:13px;font-weight:600;margin:8px 0}.monitor-form fieldset{border:1px solid #e2e2dc;border-radius:6px;padding:12px 16px;margin-top:14px}.monitor-form legend{padding:0 5px;font-weight:600}.form-row{display:block;margin:11px 0;color:#475569}.form-row input,.form-row textarea{display:block;width:100%;margin-top:5px;padding:7px 9px;border:1px solid #deded9;border-radius:5px;background:#fff;color:#1e293b;font:inherit}.form-row input:disabled,.form-row textarea:disabled{background:#f5f5f4;color:#94a3b8}.form-row textarea{resize:vertical}.check-row{display:inline-flex;align-items:center;gap:6px;margin:8px 16px 8px 0}.fence-row{display:flex;align-items:center;gap:20px}.fence-row>label:first-child{min-width:120px}.fence-row .form-row{flex:1}.rule-copy{padding:10px 12px;background:#f7f7f5;border-radius:5px}.rule-copy p{margin:0;color:#475569}.muted{color:#64748b}.form-error{color:#dc2626;margin:12px 0}
</style>
