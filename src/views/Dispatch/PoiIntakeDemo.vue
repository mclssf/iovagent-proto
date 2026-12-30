<script setup lang="ts">
import { computed, ref } from 'vue';
import { ElButton, ElDialog } from 'element-plus';
import { poiLabel, usePoiDemo } from './poiDemo';
import { poiSampleDispatch, poiSampleProject, poiWaybillSamples } from './poiWaybillSamples';

const emit = defineEmits<{ close: []; created: [id: string] }>();
const poi = usePoiDemo();
const sampleIndex = ref(0);
const older = ref(false);
const busy = ref(false);
const error = ref('');
const selected = computed(() => poiWaybillSamples[sampleIndex.value]!);
const dispatchId = computed(() => poiSampleDispatch(selected.value, older.value).id);
const created = computed(() => poi.sampleDispatches.find(dispatch => dispatch.id === dispatchId.value));
const changedStop = computed(() => created.value?.stops[selected.value.id === 'late-pickup' ? 0 : 1]);
const poiPoint = computed(() => created.value && changedStop.value ? poi.resolve(created.value.id, changedStop.value) : undefined);
const receipt = computed(() => poiPoint.value && poi.intake[poiPoint.value.key]);
const merge = computed(() => poi.settingsFor(poiSampleProject));
const events = computed(() => created.value ? poi.effectivePoiEvents(created.value) : []);

async function create() {
  busy.value = true;
  error.value = '';
  try {
    const dispatch = await poi.createSampleWaybill(selected.value, older.value);
    emit('created', dispatch.waybills[0]!.id);
  } catch (failure) {
    error.value = (failure as Error).message;
  } finally {
    busy.value = false;
  }
}

async function simulate(type: '进入' | '驶离' | '晚发' | '晚到') {
  if (!created.value) return;
  busy.value = true;
  error.value = '';
  try {
    await poi.simulatePoiEvent(created.value, type);
  } catch (failure) {
    error.value = (failure as Error).message;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <ElDialog :model-value="true" title="运单地点解析演示" width="min(600px, 94vw)" append-to-body @close="emit('close')">
    <form class="intake-form" @submit.prevent="create">
      <label>运单样例
        <select v-model.number="sampleIndex" :disabled="busy">
          <option v-for="(sample, index) in poiWaybillSamples" :key="sample.id" :value="index">{{ sample.label }}</option>
        </select>
      </label>
      <label class="check"><input v-model="older" type="checkbox" :disabled="busy" />使用超过 7 天的历史运单</label>
      <p class="intake-note">{{ merge.merge ? `青岛海信运输管理 · POI 合并已开启 · 匹配范围 ${merge.radius} 米` : '青岛海信运输管理 · POI 合并已暂停' }}</p>
      <ElButton v-if="!created" native-type="submit" type="primary" :loading="busy">创建样例运单</ElButton>
    </form>
    <section v-if="created && poiPoint && receipt" class="intake-result" aria-label="地点关联结果" aria-live="polite">
      <h3>{{ created.waybills[0]?.id }} · {{ receipt.result }}</h3>
      <p>{{ changedStop?.role === '提货' ? '装货地' : '卸货地' }}已关联 {{ poiLabel(poiPoint) }}</p>
      <p>{{ poiPoint.coordinate.join('，') }} <strong v-if="poiPoint.risk === '高风险'" class="intake-error">高风险</strong></p>
      <div class="intake-actions">
        <ElButton :disabled="busy" @click="simulate('进入')">模拟进入围栏</ElButton>
        <ElButton :disabled="busy" @click="simulate('驶离')">模拟驶离围栏</ElButton>
        <template v-if="selected.id === 'late-pickup'">
          <ElButton :disabled="busy" @click="simulate('晚发')">模拟晚发</ElButton>
          <ElButton :disabled="busy" @click="simulate('晚到')">模拟晚到</ElButton>
        </template>
      </div>
      <ul v-if="events.length">
        <li v-for="event in events" :key="event.id">{{ event.title }} · {{ event.at }}</li>
      </ul>
    </section>
    <p v-if="error" class="intake-error" role="alert">{{ error }}</p>
    <template #footer><ElButton @click="emit('close')">返回运单列表</ElButton></template>
  </ElDialog>
</template>

<style scoped>
.intake-form, .intake-result { display: grid; gap: 10px; }
.intake-form label { display: grid; gap: 4px; }
.intake-form select { min-height: 34px; padding: 4px 8px; border: 1px solid #d5dbe1; border-radius: 4px; }
.intake-form .check { display: flex; align-items: center; }
.intake-form .el-button { justify-self: start; }
.intake-note { color: #586974; }
.intake-result { margin-top: 14px; padding: 12px; border: 1px solid #dce3e8; border-radius: 6px; }
.intake-result h3 { font-weight: 650; color: #203849; }
.intake-actions { display: flex; flex-wrap: wrap; gap: 6px; }
.intake-actions .el-button { margin-left: 0; }
.intake-error { color: #ad2f29; margin-top: 4px; }
</style>
