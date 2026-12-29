<script setup lang="ts">
import { computed, ref } from 'vue';
import { ElCheckbox, ElCheckboxGroup, ElForm, ElFormItem, ElInput, ElInputNumber, ElMessage, ElOption, ElSelect, ElSwitch } from 'element-plus';
import AppDialog from '@/components/AppDialog.vue';
import { agentWorkData } from '@/pinia/agentWork';
import { clone, p1ConfigError, usePhase1 } from '@/pinia/phase1';
import type { P1Config, P1SkillId } from '@/views/AgentWork/interface';
import { phaseSkills, stateNames } from './catalog';
import { routeStrategies } from './routePlanning';
import { defaultOfflineFilter, defaultParkingFilter } from './eventAssessment';
import { defaultRules } from '@/views/AgentWork/waste/risk';

const props = defineProps<{ projectId: string; skillId: P1SkillId; draft?: P1Config; draftOnly?: boolean }>();
const emit = defineEmits<{ close: []; saved: [config: P1Config] }>();
const store = usePhase1();
const draft = ref(clone(props.draft ?? store.config(props.projectId)));
if (props.skillId === 'p1-parking' && agentWorkData().projects.find(p => p.id === props.projectId)?.solidWaste) {
  draft.value.waste ??= { ...defaultRules };
}
draft.value.deviation.routeStrategy ??= '更多人选择';
const baseline = draft.value.version;
const error = ref('');
const skill = computed(() => phaseSkills.find(item => item.id === props.skillId)!);
const eventType = computed(() => props.skillId === 'p1-parking' ? 'parking' : 'offline');
const stateOptions = ['loading', 'in_transit', 'arrived', 'completed'] as const;
function save() {
  error.value = p1ConfigError(draft.value);
  const rule = draft.value.waste;
  if (rule && props.skillId === 'p1-parking') {
    if ([rule.radius, rule.days, rule.minDays, rule.minTrips, rule.minVehicles, rule.timeout].some(n => !Number.isInteger(n) || n < 1)
      || rule.days < rule.minDays) error.value = '请填写完整的正整数参数，回看周期不得短于停靠天数。';
    if ([rule.duty, rule.manager].some(phone => phone && !/^1\d{10}$/.test(phone))) error.value = '请填写 11 位手机号或留空。';
  }
  if (error.value) return;
  if (!props.draftOnly) {
    if (!store.saveConfig(props.projectId, draft.value, baseline)) { error.value = store.error; return; }
    const project = agentWorkData().projects.find(item => item.id === props.projectId);
    if (project) project.skillIds = [...new Set([...(project.skillIds ?? []), ...draft.value.selectedSkills])];
    ElMessage.success('监听配置已保存');
  }
  emit('saved', clone(draft.value));
  emit('close');
}
</script>

<template>
  <AppDialog :model-value="true" :title="skill.name" width="580px" @update:model-value="emit('close')">
    <ElForm label-position="top" class="monitor-config" @submit.prevent="save">
      <template v-if="skillId === 'p1-parking' || skillId === 'p1-offline'">
        <div class="monitor-form-grid">
          <ElFormItem :label="eventType === 'parking' ? '停车时长（分钟）' : '离线时长（分钟）'"><ElInputNumber v-model="draft[eventType].thresholdMinutes" :min="10" :max="4320" :step="10" controls-position="right" /></ElFormItem>
          <ElFormItem label="重复提醒间隔（分钟）"><ElInputNumber v-model="draft[eventType].repeatMinutes" :min="1" :max="1440" controls-position="right" /></ElFormItem>
        </div>
        <ElFormItem label="环境辅助研判"><ElSwitch v-model="draft.assessments[eventType].enabled" aria-label="环境辅助研判" /></ElFormItem>
        <template v-if="draft.assessments[eventType].enabled">
          <ElFormItem label="周边 POI 查询范围（米）"><ElInputNumber v-model="draft.assessments[eventType].radiusMeters" :min="50" :max="5000" :step="50" controls-position="right" /></ElFormItem>
          <ElFormItem label="过滤规则"><ElInput v-model="draft.assessments[eventType].filterRule" type="textarea" :rows="4" :maxlength="2000" :placeholder="eventType === 'parking' ? defaultParkingFilter : defaultOfflineFilter" /></ElFormItem>
          <p class="dialog-note">仅在附近存在相关场所，不足以判定合理；证据不足时保留异常待复核。</p>
        </template>
        <template v-if="skillId === 'p1-parking' && draft.waste">
          <h3 class="mb-3 mt-4 border-t border-slate-200 pt-4 text-sm font-semibold">倾倒窝点风险洞察</h3>
          <div class="monitor-form-grid">
            <ElFormItem label="点位归并距离（米）"><ElInputNumber v-model="draft.waste.radius" :min="10" :max="5000" controls-position="right" /></ElFormItem>
            <ElFormItem label="回看周期（天）"><ElInputNumber v-model="draft.waste.days" :min="1" :max="90" controls-position="right" /></ElFormItem>
            <ElFormItem label="最少停靠天数"><ElInputNumber v-model="draft.waste.minDays" :min="1" controls-position="right" /></ElFormItem>
            <ElFormItem label="最少车辆数"><ElInputNumber v-model="draft.waste.minVehicles" :min="1" controls-position="right" /></ElFormItem>
            <ElFormItem label="最少运单数"><ElInputNumber v-model="draft.waste.minTrips" :min="1" controls-position="right" /></ElFormItem>
            <ElFormItem label="接手时限（分钟）"><ElInputNumber v-model="draft.waste.timeout" :min="1" :max="1440" controls-position="right" /></ElFormItem>
            <ElFormItem label="当班运营手机号"><ElInput v-model.trim="draft.waste.duty" maxlength="11" clearable /></ElFormItem>
            <ElFormItem label="升级联系人手机号"><ElInput v-model.trim="draft.waste.manager" maxlength="11" clearable /></ElFormItem>
          </div>
          <ElFormItem label="运营短信"><ElSwitch v-model="draft.waste.notify" aria-label="运营短信" /></ElFormItem>
        </template>
      </template>
      <div v-else-if="skillId === 'p1-deviation'" class="monitor-form-grid">
        <ElFormItem label="线路策略" style="grid-column:1/-1"><ElSelect v-model="draft.deviation.routeStrategy" aria-label="线路策略"><ElOption v-for="strategy in routeStrategies" :key="strategy" :label="strategy" :value="strategy" /></ElSelect><p class="dialog-note">先规划路线，再监听偏离。保存后仅对新运单生效，已有运单继续使用原路线。</p></ElFormItem>
        <ElFormItem label="偏离距离（米）"><ElInputNumber v-model="draft.deviation.radiusMeters" :min="100" :max="10000" :step="100" controls-position="right" /></ElFormItem>
        <ElFormItem label="重复提醒间隔（分钟）"><ElInputNumber v-model="draft.deviation.repeatMinutes" :min="1" :max="1440" controls-position="right" /></ElFormItem>
      </div>
      <template v-else-if="skillId === 'p1-late'">
        <div class="monitor-form-grid">
          <ElFormItem label="晚发检查"><ElSwitch v-model="draft.lateDeparture.enabled" aria-label="晚发检查" /></ElFormItem>
          <ElFormItem label="晚到检查"><ElSwitch v-model="draft.lateArrival.enabled" aria-label="晚到检查" /></ElFormItem>
          <ElFormItem v-if="draft.lateDeparture.enabled" label="晚发容许时间（分钟）"><ElInputNumber v-model="draft.lateDeparture.graceMinutes" :min="0" :max="1440" controls-position="right" /></ElFormItem>
          <ElFormItem v-if="draft.lateArrival.enabled" label="晚到容许时间（分钟）"><ElInputNumber v-model="draft.lateArrival.graceMinutes" :min="0" :max="1440" controls-position="right" /></ElFormItem>
        </div>
        <ElFormItem label="经过记录检查"><ElCheckbox v-model="draft.missingPass!.origin">未经过起始地</ElCheckbox><ElCheckbox v-model="draft.missingPass!.destination">未经过目的地</ElCheckbox></ElFormItem>
        <p class="dialog-note">仅在运输状态变化时检查。缺少经过记录不等于证实车辆未经过，需结合运输事实复核。</p>
      </template>
      <template v-else-if="skillId === 'p1-status'">
        <ElFormItem label="围栏监听范围">
          <div class="monitor-fence-fields">
            <div v-for="target in (['origin', 'destination'] as const)" :key="target" class="monitor-fence-field">
              <ElCheckbox :model-value="draft.fenceTargets.includes(target)" @change="enabled => draft.fenceTargets = enabled ? [...new Set([...draft.fenceTargets, target])] : draft.fenceTargets.filter(item => item !== target)">{{ target === 'origin' ? '起始地' : '目的地' }}</ElCheckbox>
              <ElInputNumber v-if="draft.fenceTargets.includes(target)" v-model="draft.fenceRadii[target]" :aria-label="`${target === 'origin' ? '起始地' : '目的地'}围栏半径（米）`" :min="100" :max="50000" :step="100" controls-position="right" />
            </div>
          </div>
        </ElFormItem>
        <ElFormItem label="自动更新运输状态"><ElCheckboxGroup v-model="draft.statusUpdates"><ElCheckbox v-for="state in stateOptions" :key="state" :value="state">{{ stateNames[state] }}</ElCheckbox></ElCheckboxGroup></ElFormItem>
        <p class="dialog-note">关闭某项状态更新后，仍保留已采集的围栏事实。</p>
      </template>
      <template v-else>
        <ElFormItem label="恶劣天气监听"><ElSwitch v-model="draft.weather.enabled" aria-label="恶劣天气监听" /></ElFormItem>
        <p class="dialog-note">预计次日零点生效。有效天气事件直接生成异常，运单结束或监听满 72 小时后停止。</p>
      </template>
      <p v-if="error" class="text-xs text-red-700" role="alert">{{ error }}</p>
    </ElForm>
    <template #footer><div class="dialog-footer"><span class="dialog-note">{{ draftOnly ? '项目完成保存后生效' : '调整不会延长原监听期限' }}</span><div class="dialog-actions"><button type="button" class="dialog-button" @click="emit('close')">取消</button><button type="button" class="dialog-button dialog-primary" @click="save">{{ draftOnly ? '确认' : '保存' }}</button></div></div></template>
  </AppDialog>
</template>

<style scoped>
.monitor-config{font-size:13px}.monitor-form-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 20px}.monitor-config :deep(.el-input-number){width:100%}.monitor-config :deep(.el-form-item__label){font-size:13px}.monitor-config :deep(.el-checkbox__label){font-size:13px}.monitor-config .dialog-note{line-height:1.8}@media(max-width:560px){.monitor-form-grid{grid-template-columns:1fr}}
.monitor-fence-fields{display:flex;flex-wrap:wrap;width:100%;gap:12px 20px}.monitor-fence-field{display:flex;flex:1 1 220px;align-items:center;gap:12px;min-width:0}.monitor-fence-field :deep(.el-input-number){flex:1;min-width:0}
</style>
