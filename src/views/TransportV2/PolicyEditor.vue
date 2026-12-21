<script lang="ts" setup>
import ConfigEditor from '@/views/Phase1/ConfigEditor.vue';import {applyMonitoring,monitoringConfig} from '@/views/Phase1/configBridge';
import ListenerEditor from './ListenerEditor.vue';
import { listeners } from './eventEngine';
import { computed, reactive, ref, watch, nextTick } from 'vue';
import { useAgentOpsStore } from '@/pinia/agentOps';
import { defaultPolicy, useTransportV2 } from '@/pinia/transportV2';
const props = defineProps<{ projectId?: string; embedded?: boolean; customerSide?: boolean }>();
const configTab=ref('基本配置');const configTabs=['基本配置','监听事件','研判配置'];
const monitorEditor=ref<InstanceType<typeof ConfigEditor>>();
const store = useTransportV2(); const ops=useAgentOpsStore(); const override = ref(false); const saved = ref(''); const customerId = ref('ent-demo');
const draft = reactive({ ...defaultPolicy, listeners:listeners(defaultPolicy) });
watch(() => props.projectId, () => {
  customerId.value = props.projectId ? store.projectCustomers[props.projectId] || 'ent-demo' : store.customer.id;
  Object.assign(draft, props.projectId ? store.effective(props.projectId) : store.customer.policy);
  draft.listeners=listeners(draft);nextTick(()=>monitorEditor.value?.applyDraft(monitoringConfig(draft)));
  override.value = Boolean(props.projectId && store.projectPolicies[props.projectId]);
}, { immediate: true });
const isProject = computed(() => Boolean(props.projectId || props.embedded));
const inherited = computed(() => customerId.value === store.customer.id ? store.customer.policy : store.customerPolicies[customerId.value] || defaultPolicy);
const effective = computed(() => draft);
const locked = computed(() => false);
function validate() { if(monitorEditor.value&&!monitorEditor.value.validate())return false;return [draft.parkingMinutes,draft.gapMinutes,draft.intervalMinutes,draft.historyHours,draft.maxListenHours,draft.operationMinutes,draft.loadNodeTimeoutMinutes,draft.unloadNodeTimeoutMinutes,draft.loadStageTimeoutMinutes,draft.unloadStageTimeoutMinutes,draft.transportStageTimeoutMinutes,draft.parkingRangeMeters,draft.offlineRangeMeters].every(value=>Number.isFinite(value)&&value>0); }
function commit(projectId?: string) {
  const targetId=projectId||props.projectId;if(targetId&&store.effective(targetId).version!==draft.version){saved.value='配置已被更新，请重新打开页面后保存。';return false;}
  draft.strictOrder = draft.orderedLoading || draft.orderedUnloading;
  if (!validate()) { saved.value = '请填写正数参数'; return false; }
  const monitorDraft=monitorEditor.value?.getDraft()||monitoringConfig(draft);monitorDraft.fenceTargets=draft.listeners.fence.enabled?[...(draft.listeners.fence.roles.includes('装货')?['origin' as const]:[]),...(draft.listeners.fence.roles.includes('卸货')?['destination' as const]:[])]:[];
  monitorDraft.lateDeparture={enabled:draft.loadStageTimeoutEnabled,graceMinutes:draft.loadStageTimeoutMinutes};monitorDraft.lateArrival={enabled:draft.unloadStageTimeoutEnabled,graceMinutes:draft.unloadStageTimeoutMinutes};
  monitorDraft.stageRules=monitoringConfig(draft).stageRules;
  const finalDraft=applyMonitoring({...draft},monitorDraft);
  const success=store.savePolicy(projectId || props.projectId,finalDraft,override.value,customerId.value);
  saved.value=success?'配置已保存；后续研判使用新配置，历史记录保持原版本。':'配置未保存'; return success;
}
defineExpose({ commit, validate });
</script>
<template>
  <section class="v2-policy">
    <h2>{{ isProject ? '项目运输与判断策略' : '客户默认业务配置' }}</h2>
    <p>客户默认仅用于新项目初始化；实际执行读取项目独立配置，修改客户默认不会影响已有项目。</p>
    <label v-if="isProject && !customerSide">归属客户<select v-model="customerId"><option v-for="c in ops.customers" :key="c.id" :value="c.id">{{c.name}}</option></select></label>
    <button v-if="isProject" type="button" @click="Object.assign(draft,{...JSON.parse(JSON.stringify(inherited)),version:draft.version});draft.listeners=listeners(draft);monitorEditor?.applyDraft(monitoringConfig(draft))">从客户默认重新填充草稿</button>
    <nav aria-label="配置分类"><button v-for="item in configTabs" :key="item" type="button" :class="{active:configTab===item}" @click="configTab=item">{{item}}</button></nav><form @submit.prevent="commit()">
      <fieldset v-show="configTab==='基本配置'" class="config-block"><legend>项目基本配置</legend><div class="config-fields">
        <label>装卸模式<select v-model="draft.loadingMode" :disabled="locked"><option>一装一卸</option><option>一装多卸</option><option>多装一卸</option><option>多装多卸</option></select></label>
        <label>路线偏好<select v-model="draft.routePreference" :disabled="locked"><option>时间优先</option><option>距离优先</option><option>更多人选择</option></select></label>
        <label class="check"><input v-model="draft.cycle" type="checkbox" :disabled="locked"/>是否循环单</label>
        <label>历史数据不全窗口（小时）<input v-model.number="draft.historyHours" type="number" min="1" :disabled="locked"/></label>
        <label>最长监听时效（不超过72小时）<input v-model.number="draft.maxListenHours" type="number" min="1" max="72" :disabled="locked"/></label>
        <label>单节点作业参考时长（分钟）<input v-model.number="draft.operationMinutes" type="number" min="1" :disabled="locked"/></label>
        <label>采集周期（分钟）<input v-model.number="draft.intervalMinutes" type="number" min="1" :disabled="locked"/></label>
      </div></fieldset>
      <ListenerEditor v-show="configTab==='监听事件'" v-model="draft.listeners"/><ConfigEditor v-show="configTab!=='基本配置'" ref="monitorEditor" :project-id="projectId" :section="configTab" embedded/>
      <fieldset v-show="configTab==='研判配置'" class="config-block"><legend>运输节点与阶段</legend>
        <h3>状态调整</h3>
        <div class="config-fields">
          <label class="check"><input v-model="draft.orderedLoading" type="checkbox" :disabled="locked"/>是否启用有序装货校验</label>
          <label class="check"><input v-model="draft.orderedUnloading" type="checkbox" :disabled="locked"/>是否启用有序卸货校验</label>
        </div>
        <h3>装货节点超时异常</h3>
        <div class="config-fields">
          <label class="check"><input v-model="draft.loadNodeTimeoutEnabled" type="checkbox" :disabled="locked"/>启用</label>
          <label>超时时间（分钟）<input v-model.number="draft.loadNodeTimeoutMinutes" type="number" min="1" :disabled="locked||!draft.loadNodeTimeoutEnabled"/></label>
        </div>
        <h3>卸货节点超时异常</h3><div class="config-fields"><label class="check"><input v-model="draft.unloadNodeTimeoutEnabled" type="checkbox"/>启用卸货节点超时</label><label>卸货节点超时时间（分钟）<input v-model.number="draft.unloadNodeTimeoutMinutes" type="number" min="1" :disabled="!draft.unloadNodeTimeoutEnabled"/></label></div>
        <h3>卸货阶段超时异常</h3>
        <div class="config-fields">
          <label class="check"><input v-model="draft.unloadStageTimeoutEnabled" type="checkbox" :disabled="locked"/>启用</label>
          <label>超时时间（分钟）<input v-model.number="draft.unloadStageTimeoutMinutes" type="number" min="1" :disabled="locked||!draft.unloadStageTimeoutEnabled"/></label>
        </div>
        <h3>装货阶段超时异常</h3>
        <div class="config-fields">
          <label class="check"><input v-model="draft.loadStageTimeoutEnabled" type="checkbox" :disabled="locked"/>启用</label>
          <label>超时时间（分钟）<input v-model.number="draft.loadStageTimeoutMinutes" type="number" min="1" :disabled="locked||!draft.loadStageTimeoutEnabled"/></label>
        </div>
        <h3>运输阶段超时异常</h3>
        <div class="config-fields">
          <label class="check"><input v-model="draft.transportStageTimeoutEnabled" type="checkbox" :disabled="locked"/>启用</label>
          <label>超时时间（分钟）<input v-model.number="draft.transportStageTimeoutMinutes" type="number" min="1" :disabled="locked||!draft.transportStageTimeoutEnabled"/></label>
        </div>
        <h3>必经点校验</h3>
        <div class="config-fields"><label class="check"><input v-model="draft.requiredVia" type="checkbox" :disabled="locked"/>是否启用必经点校验</label></div>
        <h3>V2途经点与白名单</h3><div class="config-fields"><label class="check"><input v-model="draft.parkingExcludeWhitelist" type="checkbox"/>保留客户白名单证据</label><label class="check"><input v-model="draft.parkingSuggestNotify" type="checkbox"/>建议途经点通知</label></div><p class="muted">白名单和途经点保留为证据；停车与离线是否合理按上方研判配置判断，不再仅凭POI名称自动过滤。</p>
      </fieldset>
    </form>
    <p>当前草稿：{{ effective.loadingMode }} · {{ effective.routePreference }} · {{ effective.cycle?'循环单':'非循环单' }} · 历史窗口 {{ effective.historyHours }} 小时 · {{ effective.orderedLoading?'有序装货':'不校验装货顺序' }} · {{ effective.orderedUnloading?'有序卸货':'不校验卸货顺序' }} · 来源 {{ isProject ? '项目独立配置' : '客户默认模板' }}</p>
    <button v-if="!embedded" @click="commit()">保存配置</button><p role="status">{{ saved }}</p>
  </section>
</template>
<style src="./transport.css"></style>
