<script setup lang="ts">
import type { P1Config, P1SkillId, P1State } from '@/views/AgentWork/interface';
import { stateNames } from './catalog';
import { defaultOfflineFilter, defaultParkingFilter } from './eventAssessment';

defineProps<{ draft: P1Config; taskId: P1SkillId }>();
const states: Exclude<P1State, 'pending'>[] = ['loading', 'in_transit', 'arrived', 'completed'];
const assessments = ['parking', 'offline'] as const;
</script>

<template>
  <div class="monitor-fields">
  <template v-if="taskId === 'p1-status'">
    <div v-for="target in (['origin', 'destination'] as const)" :key="target" class="fence-row">
      <label><input v-model="draft.fenceTargets" type="checkbox" :value="target" />{{ target === 'origin' ? '起始地围栏' : '目的地围栏' }}</label>
      <label class="form-row">半径（米）<input v-model.number="draft.fenceRadii![target]" type="number" min="100" max="50000" step="100" :disabled="!draft.fenceTargets.includes(target)" /></label>
    </div>
    <h3>自动更新状态</h3>
    <label v-for="state in states" :key="state" class="check-row"><input v-model="draft.statusUpdates" type="checkbox" :value="state" />{{ stateNames[state] }}</label>
  </template>
  <template v-else-if="taskId === 'p1-parking' || taskId === 'p1-offline'">
    <label class="form-row">{{ taskId === 'p1-parking' ? '停车' : '离线' }}时长（分钟）<input v-model.number="draft[taskId === 'p1-parking' ? 'parking' : 'offline'].thresholdMinutes" type="number" min="10" max="4320" step="1" /></label>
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
    <label class="form-row">偏离持续时长（分钟）<input v-model.number="draft.deviation.minimumMinutes" type="number" min="0" max="1440" step="1" placeholder="0" /></label>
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
  <p v-else-if="taskId === 'p1-weather'" class="muted">天气订阅预计在次日 0 点生效，监听最长 72 小时，运单结束时提前停止。</p>
  <p v-else class="muted">识别驶入或驶出高速，按车辆道路状态触发。</p>
  </div>
</template>

<style scoped>
.monitor-fields { color: #466171; font-size: 12px; line-height: 1.55; }
h3 { font-weight: 650; color: #294859; margin: 9px 0 3px; }
.form-row { display: block; margin: 7px 0 9px; }
.form-row input, .form-row textarea { display: block; width: 100%; min-width: 0; padding: 6px 8px; margin-top: 3px; border: 1px solid #d5e2e8; border-radius: 5px; background: #fff; color: #203b4d; font: inherit; }
.form-row input:disabled, .form-row textarea:disabled { background: #edf3f5; color: #71828d; }
.form-row textarea { resize: vertical; }
.check-row { display: inline-flex; align-items: center; gap: 5px; margin: 5px 9px 5px 0; }
input[type="checkbox"] { accent-color: #276762; }
.fence-row { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: 10px; }
.fence-row label:first-child { display: flex; align-items: center; gap: 4px; }
.muted { margin: 5px 0; color: #546d7b; }
</style>
