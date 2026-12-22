<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { Icon } from '@packages/icon';
import { strokeIconPaths } from '@/views/AgentWork/strokeIconPaths';
import MonitorTaskFields from '@/views/Phase1/MonitorTaskFields.vue';
import { phaseSkills } from '@/views/Phase1/catalog';
import { stageLabels } from '@/views/Phase1/ruleLanguage';
import { enabledSetupTasks, monitoringTasks, type MonitorSetupDraft } from './monitorSetup';

const props = defineProps<{ draft: MonitorSetupDraft; busy: boolean; error: string }>();
const emit = defineEmits<{ next: []; back: []; cancel: []; save: [] }>();
const selected = computed(() => enabledSetupTasks(props.draft));
const phaseTasks = computed(() => phaseSkills.filter(task => props.draft.config.selectedSkills.includes(task.id)));
const openTasks = ref<string[]>([]);
watch(() => props.draft.step, step => {
  if (step === 'parameters' && !openTasks.value.some(id => selected.value.some(task => task.id === id))) {
    openTasks.value = selected.value.length ? [selected.value[0].id] : [];
  }
}, { immediate: true });

function checked(id: typeof monitoringTasks[number]['id']) {
  return id === 'merge' || id === 'sync' ? props.draft.poi[id] : props.draft.config.selectedSkills.includes(id);
}
function toggle(id: typeof monitoringTasks[number]['id']) {
  if (id === 'merge' || id === 'sync') props.draft.poi[id] = !props.draft.poi[id];
  else {
    const ids = props.draft.config.selectedSkills;
    props.draft.config.selectedSkills = ids.includes(id) ? ids.filter(skill => skill !== id) : [...ids, id];
  }
}

function selectAll() {
  const next = selected.value.length !== monitoringTasks.length;
  props.draft.config.selectedSkills = next ? phaseSkills.map(task => task.id) : [];
  props.draft.poi.merge = next;
  props.draft.poi.sync = next;
}

function toggleSection(id: string) {
  openTasks.value = openTasks.value.includes(id) ? openTasks.value.filter(value => value !== id) : [...openTasks.value, id];
}
</script>

<template>
  <form class="monitor-setup" novalidate @submit.prevent="draft.step === 'skills' ? emit('next') : emit('save')">
    <nav class="setup-steps" aria-label="监控配置步骤">
      <span :aria-current="draft.step === 'skills' ? 'step' : undefined"><b>1</b>选择检查项</span>
      <Icon :svg="strokeIconPaths.chevron" :size="13" />
      <span :aria-current="draft.step === 'parameters' ? 'step' : undefined"><b>2</b>配置参数</span>
    </nav>
    <template v-if="draft.step === 'skills'">
      <div class="setup-heading">
        <h2>选择在途监控检查项</h2>
        <button type="button" class="text-action" @click="selectAll">{{ selected.length === monitoringTasks.length ? '取消全选' : '全选' }}</button>
      </div>
      <div class="setup-options">
        <label v-for="task in monitoringTasks" :key="task.id">
          <input type="checkbox" :checked="checked(task.id)" :aria-label="task.name" @change="toggle(task.id)" />
          <span><strong>{{ task.name }}</strong><small>{{ task.description }}</small></span>
        </label>
      </div>
    </template>
    <template v-else>
      <div class="setup-heading">
        <h2>配置所选检查项</h2>
        <button type="button" class="text-action" @click="openTasks = openTasks.length === selected.length ? [] : selected.map(task => task.id)">
          {{ openTasks.length === selected.length ? '收起全部' : '展开全部' }}
        </button>
      </div>
      <label class="scope-field">监控范围
        <select v-model="draft.scope"><option value="all">全部运单</option><option value="open">未完成运单</option></select>
      </label>
      <section v-for="task in phaseTasks" :key="task.id" class="task-params">
        <button type="button" :aria-expanded="openTasks.includes(task.id)" @click="toggleSection(task.id)">
          {{ task.name }}<Icon :svg="strokeIconPaths.chevron" :size="14" :svg-class="openTasks.includes(task.id) ? 'rotate-90' : ''" />
        </button>
        <div v-if="openTasks.includes(task.id)" class="params-body">
          <MonitorTaskFields :draft="draft.config" :task-id="task.id" />
          <fieldset v-if="task.id === 'p1-late' && draft.config.stageRules" class="stage-settings">
            <legend>节点与阶段超时</legend>
            <div v-for="[key, label] in stageLabels" :key="key" class="stage-setting">
              <label><input v-model="draft.config.stageRules[key].enabled" type="checkbox" />{{ label }}</label>
              <input v-model.number="draft.config.stageRules[key].minutes" :aria-label="`${label}（分钟）`" type="number" min="1" :disabled="!draft.config.stageRules[key].enabled" />
              <span>分钟</span>
            </div>
          </fieldset>
        </div>
      </section>
      <section v-for="task in selected.filter(item => item.id === 'merge' || item.id === 'sync')" :key="task.id" class="task-params">
        <button type="button" :aria-expanded="openTasks.includes(task.id)" @click="toggleSection(task.id)">
          {{ task.name }}<Icon :svg="strokeIconPaths.chevron" :size="14" :svg-class="openTasks.includes(task.id) ? 'rotate-90' : ''" />
        </button>
        <div v-if="openTasks.includes(task.id)" class="params-body">
          <label v-if="task.id === 'merge'" class="scope-field">合并距离（米）
            <input v-model.number="draft.poi.radius" type="number" min="1" max="10000" />
          </label>
          <p v-else>启动客户系统 POI 同步任务。可在「做任务 → 在途监听」里执行模拟同步。</p>
        </div>
      </section>
    </template>
    <p v-if="error" class="setup-error" role="alert">{{ error }}</p>
    <footer class="setup-footer">
      <span>{{ selected.length }} / {{ monitoringTasks.length }} 项已选</span>
      <button type="button" class="secondary" @click="emit('cancel')">取消</button>
      <button v-if="draft.step === 'parameters'" type="button" class="secondary" @click="emit('back')">上一步</button>
      <button type="submit" class="submit" :disabled="busy || !selected.length">
        {{ draft.step === 'skills' ? '下一步：配置参数' : draft.mode === 'initialize' ? '确认并开始监控' : '保存规则' }}
      </button>
    </footer>
  </form>
</template>

<style scoped>
.monitor-setup { margin: 10px 0 15px clamp(0px, 3.5cqi, 40px); max-width: 650px; color: #203848; border: 1px solid #d7e5e8; border-radius: 8px; background: #fff; overflow: hidden; padding: 12px; font-size: 12px; }
.setup-steps { display: flex; align-items: center; gap: 7px; color: #667a86; background: #f1f6f7; border-radius: 5px; padding: 7px 8px; }
.setup-steps span { display: inline-flex; align-items: center; gap: 4px; }
.setup-steps b { display: grid; place-items: center; width: 17px; aspect-ratio: 1; border-radius: 50%; background: #e1eaed; line-height: 1; }
.setup-steps [aria-current=step] { color: #205c56; font-weight: 650; }
.setup-steps [aria-current=step] b { background: #286d63; color: white; }
.setup-heading { display: flex; justify-content: space-between; align-items: center; gap: 6px; margin: 10px 0 8px; }
.setup-heading h2 { font-weight: 680; font-size: 14px; }
.text-action { color: #205d57; padding: 4px 3px; }
.text-action:hover { text-decoration: underline; }
.setup-options { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 5px; }
.setup-options > label { display: flex; align-items: start; gap: 6px; border: 1px solid #e3ecee; padding: 7px 8px; border-radius: 5px; cursor: pointer; }
.setup-options > label:has(input:checked) { background: #f2f8f6; border-color: #cde2dc; }
.setup-options input { flex: none; margin-top: 3px; accent-color: #286d63; }
.setup-options strong, .setup-options small { display: block; }
.setup-options strong { font-size: 12px; line-height: 1.4; font-weight: 650; }
.setup-options small { font-size: 11px; color: #5c717e; line-height: 1.45; margin-top: 2px; }
.scope-field { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; }
.scope-field :is(select, input), .stage-setting input[type=number] { min-width: 0; border: 1px solid #d6e4e9; border-radius: 4px; padding: 4px 6px; background: #fff; }
.task-params { border: 1px solid #dfe9ed; border-radius: 5px; margin-top: 5px; }
.task-params > button { display: flex; justify-content: space-between; align-items: center; gap: 6px; width: 100%; text-align: left; padding: 6px 9px; font-weight: 620; }
.task-params > button:hover, .task-params > button[aria-expanded=true] { background: #f0f6f6; }
.params-body { padding: 6px 10px; color: #496575; }
.stage-settings { border-top: 1px solid #dce9ec; margin-top: 8px; }
.stage-settings legend { font-weight: 650; padding-inline: 4px; }
.stage-setting { display: grid; grid-template-columns: minmax(0, 1fr) 70px auto; align-items: center; gap: 5px; margin: 4px 0; }
.stage-setting label { display: flex; gap: 5px; align-items: center; }
.stage-setting input:disabled { background: #f1f5f7; color: #71828d; }
.stage-setting input[type=checkbox] { accent-color: #286d63; }
.setup-error { margin-top: 7px; color: #a14130; }
.setup-footer { display: flex; align-items: center; flex-wrap: wrap; justify-content: end; gap: 5px; margin-top: 9px; }
.setup-footer > span { margin-right: auto; color: #58707e; }
.setup-footer > button { padding: 6px 8px; border: 1px solid #d8e5e9; border-radius: 5px; }
.setup-footer .submit { background: #24645e; border-color: #24645e; color: #fff; font-weight: 650; }
.setup-footer .submit:disabled { opacity: .5; }
.monitor-setup :is(button, input, select):focus-visible { outline: 2px solid #437e90; outline-offset: 1px; }
@container employee-workspace (max-width: 475px) { .setup-options { grid-template-columns: minmax(0, 1fr); } }
</style>
