<script setup lang="ts">
import { computed, ref } from 'vue';
import { ElButton, ElDialog, ElMessage } from 'element-plus';
import { usePhase1, clone } from '@/pinia/phase1';
import { agentWorkData } from '@/pinia/agentWork';
import type { P1SkillId, P1State } from '@/views/AgentWork/interface';
import { phaseSkills, stateNames } from './catalog';
import { taskRule } from './ruleLanguage';
import { defaultOfflineFilter, defaultParkingFilter } from './eventAssessment';

const props = defineProps<{ projectId: string; taskId: P1SkillId }>();
const emit = defineEmits<{ close: [] }>();
const store = usePhase1();
const work = agentWorkData();
const baseline = store.config(props.projectId).version;
const draft = ref(clone(store.config(props.projectId)));
const task = computed(() => phaseSkills.find((item) => item.id === props.taskId)!);
const error = ref('');
const states: Exclude<P1State, 'pending'>[] = ['loading', 'in_transit', 'arrived', 'completed'];
const assessments = ['parking', 'offline'] as const;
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
        <template v-if="taskId === 'p1-status'">
          <div v-for="target in (['origin', 'destination'] as const)" :key="target" class="fence-row">
            <label><input v-model="draft.fenceTargets" type="checkbox" :value="target" />{{ target === 'origin' ? '起始地围栏' : '目的地围栏' }}</label>
            <label class="form-row">半径（米）<input v-model.number="draft.fenceRadii![target]" type="number" min="100" max="50000" step="100" :disabled="!draft.fenceTargets.includes(target)" /></label>
          </div>
          <h3>自动更新状态</h3>
          <label v-for="state in states" :key="state" class="check-row"><input v-model="draft.statusUpdates" type="checkbox" :value="state" />{{ stateNames[state] }}</label>
        </template>
        <template v-else-if="taskId === 'p1-parking' || taskId === 'p1-offline'">
          <label class="form-row">{{ taskId === 'p1-parking' ? '停车' : '离线' }}时长（分钟）<input v-model.number="draft[taskId === 'p1-parking' ? 'parking' : 'offline'].thresholdMinutes" type="number" min="10" max="4320" step="10" /></label>
          <label class="form-row">重复提醒间隔（分钟）<input v-model.number="draft[taskId === 'p1-parking' ? 'parking' : 'offline'].repeatMinutes" type="number" min="1" max="1440" step="1" /></label>
          <div v-for="type in assessments.filter((item) => taskId === `p1-${item}`)" :key="type">
            <label class="check-row"><input v-model="draft.assessments[type].enabled" type="checkbox" />启用 POI 研判</label>
            <label class="form-row">POI 查询范围（米）<input v-model.number="draft.assessments[type].radiusMeters" type="number" min="50" max="5000" step="50" :disabled="!draft.assessments[type].enabled" /></label>
            <label class="form-row">过滤规则<textarea v-model="draft.assessments[type].filterRule" rows="3" maxlength="2000" :disabled="!draft.assessments[type].enabled" :placeholder="type === 'parking' ? defaultParkingFilter : defaultOfflineFilter" /></label>
          </div>
        </template>
        <template v-else-if="taskId === 'p1-transfer' && draft.parking.transferDetection">
          <label class="form-row">相对距离（米）<input v-model.number="draft.parking.transferDetection.distanceMeters" type="number" min="1" max="5000" step="1" /></label>
          <label class="form-row">两车停车重合时长（分钟）<input v-model.number="draft.parking.transferDetection.overlapMinutes" type="number" min="1" max="1440" step="1" /></label>
          <p class="muted">根据同一调度单两辆车的停车记录推断交会时间和位置；需要车辆变更或交接记录确认实际换车。</p>
        </template>
        <template v-else-if="taskId === 'p1-deviation'">
          <label class="form-row">偏离半径（米）<input v-model.number="draft.deviation.radiusMeters" type="number" min="100" max="10000" step="100" /></label>
          <label class="form-row">重复提醒间隔（分钟）<input v-model.number="draft.deviation.repeatMinutes" type="number" min="1" max="1440" step="1" /></label>
        </template>
        <template v-else-if="taskId === 'p1-late'">
          <label class="check-row"><input v-model="draft.lateDeparture.enabled" type="checkbox" />晚发判断</label>
          <label class="form-row">晚发宽限（分钟）<input v-model.number="draft.lateDeparture.graceMinutes" type="number" min="0" max="1440" step="1" :disabled="!draft.lateDeparture.enabled" /></label>
          <label class="check-row"><input v-model="draft.lateArrival.enabled" type="checkbox" />晚到判断</label>
          <label class="form-row">晚到宽限（分钟）<input v-model.number="draft.lateArrival.graceMinutes" type="number" min="0" max="1440" step="1" :disabled="!draft.lateArrival.enabled" /></label>
          <label class="check-row"><input v-model="draft.passageChecks!.origin" type="checkbox" />检查未经过起始地</label>
          <label class="check-row"><input v-model="draft.passageChecks!.destination" type="checkbox" />检查未经过目的地</label>
        </template>
        <p v-else class="muted">恶劣天气预警无额外研判参数。</p>
      </fieldset>
      <p v-if="error" class="form-error" role="alert">{{ error }}</p>
    </div>
    <template #footer><ElButton @click="emit('close')">取消</ElButton><ElButton type="primary" @click="save">保存任务</ElButton></template>
  </ElDialog>
</template>

<style scoped>
.monitor-form{font-size:13px;line-height:1.6}.monitor-form h3{font-size:13px;font-weight:600;margin:8px 0}.monitor-form fieldset{border:1px solid #e2e2dc;border-radius:6px;padding:12px 16px;margin-top:14px}.monitor-form legend{padding:0 5px;font-weight:600}.form-row{display:block;margin:11px 0;color:#475569}.form-row input,.form-row textarea{display:block;width:100%;margin-top:5px;padding:7px 9px;border:1px solid #deded9;border-radius:5px;background:#fff;color:#1e293b;font:inherit}.form-row input:disabled,.form-row textarea:disabled{background:#f5f5f4;color:#94a3b8}.form-row textarea{resize:vertical}.check-row{display:inline-flex;align-items:center;gap:6px;margin:8px 16px 8px 0}.fence-row{display:flex;align-items:center;gap:20px}.fence-row>label:first-child{min-width:120px}.fence-row .form-row{flex:1}.rule-copy{padding:10px 12px;background:#f7f7f5;border-radius:5px}.rule-copy p{margin:0;color:#475569}.muted{color:#64748b}.form-error{color:#dc2626;margin:12px 0}
</style>
