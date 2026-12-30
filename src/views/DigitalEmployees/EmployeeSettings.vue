<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import { Icon } from '@packages/icon';
import AppDialog from '@/components/AppDialog.vue';
import { strokeIconPaths } from '@/views/AgentWork/strokeIconPaths';
import type { ProjectSkill } from '@/views/AgentWork/projectSkillCatalog';
import EmployeeAvatar from './EmployeeAvatar.vue';
import { employeeChannels, type EmployeeConfig, type EmployeeRole } from './catalog';

import { validReminderSchedule, type ReminderSchedule } from './notificationRules';

const props = defineProps<{
  role: EmployeeRole;
  name: string;
  status: string;
  config: EmployeeConfig;
  skills: ProjectSkill[];
  schedule: ReminderSchedule;
}>();
const emit = defineEmits<{ close: []; save: [config: EmployeeConfig, schedule: ReminderSchedule]; toggle: []; demo: [] }>();

const nav = [
  { id: 'basic', name: '基础配置', icon: strokeIconPaths.edit },
  { id: 'skills', name: '选择技能', icon: strokeIconPaths.zap },
  { id: 'reminders', name: '提醒设置', icon: strokeIconPaths.bellRing },
  { id: 'channels', name: '通道配置', icon: strokeIconPaths.messages },
] as const;
const current = ref<(typeof nav)[number]['id']>('basic');
const draft = reactive({ prompt: props.config.prompt, skillIds: [...props.config.skillIds] });
const schedule = reactive({ ...props.schedule });
const scheduleValid = computed(() => validReminderSchedule(schedule));
const selectedCount = computed(() => props.skills.filter(skill => draft.skillIds.includes(skill.id)).length);
const paused = computed(() => props.status === '已暂停');
const channels = [
  { name: employeeChannels[0], detail: '接收监控简报', icon: strokeIconPaths.messageText },
  { name: employeeChannels[1], detail: '接收重点告警', icon: strokeIconPaths.bellRing },
  { name: employeeChannels[2], detail: '接收协同提醒', icon: strokeIconPaths.messages },
  { name: employeeChannels[3], detail: '接收群内提醒', icon: strokeIconPaths.msg },
];

function save() {
  if (!draft.prompt.trim()) {
    current.value = 'basic';
    return;
  }
  if (!scheduleValid.value) {
    current.value = 'reminders';
    return;
  }
  emit('save', { prompt: draft.prompt.trim(), skillIds: [...draft.skillIds], channels: [] }, { ...schedule });
}
</script>

<template>
  <AppDialog :model-value="true" title="数字人配置" width="min(660px, calc(100vw - 24px))" @update:model-value="emit('close')">
    <form id="employee-config-form" class="employee-settings" @submit.prevent="save">
      <div class="config-identity">
        <EmployeeAvatar :role="role" />
        <div><strong>{{ name }}</strong><span class="config-status" :data-status="status"><i></i>{{ status }}</span></div>
        <button v-if="status === '运行中' || paused || status === '待命'" type="button" class="settings-secondary state-control" @click="emit('toggle')">
          <Icon :svg="paused ? strokeIconPaths.play : strokeIconPaths.pause" :size="14" />{{ paused ? '恢复运行' : '暂停运行' }}
        </button>
      </div>
      <nav class="settings-nav" aria-label="数字人配置分类">
        <button v-for="tab in nav" :key="tab.id" type="button" :aria-pressed="current === tab.id" @click="current = tab.id">
          <Icon :svg="tab.icon" :size="15" />{{ tab.name }}
          <span v-if="tab.id === 'skills'">{{ selectedCount }}</span>
        </button>
      </nav>
      <section v-if="current === 'basic'" class="settings-pane">
        <label class="prompt-label" for="employee-description">角色描述与提示词</label>
        <textarea id="employee-description" v-model="draft.prompt" required maxlength="800" rows="6" />
        <div class="prompt-meta"><span>写明负责的工作、重点关注的情况和处理方式。</span><span>{{ draft.prompt.length }} / 800</span></div>
      </section>
      <section v-else-if="current === 'skills'" class="settings-pane">
        <div class="skill-toolbar">
          <span>已选择 {{ selectedCount }} / {{ skills.length }} 项技能</span>
          <button type="button" class="text-button" @click="draft.skillIds = selectedCount === skills.length ? [] : skills.map(skill => skill.id)">
            {{ selectedCount === skills.length ? '取消全选' : '全选' }}
          </button>
        </div>
        <div class="skills-options">
          <label v-for="skill in skills" :key="skill.id">
            <input v-model="draft.skillIds" type="checkbox" :value="skill.id" :aria-label="skill.name" />
            <div><strong>{{ skill.name }}</strong><span>{{ skill.description }}</span></div>
          </label>
        </div>
      </section>
      <section v-else-if="current === 'reminders'" class="settings-pane">
        <p class="channel-note">汇总待处理的高风险停车、离线和线路偏离。按北京时间执行。</p>
        <div class="schedule-inputs">
          <label>开始时间<input v-model="schedule.start" type="time" required /></label>
          <label>结束时间<input v-model="schedule.end" type="time" required /></label>
          <label>频率（分钟）<input v-model.number="schedule.intervalMinutes" type="number" min="1" max="1440" required /></label>
        </div>
        <p v-if="!scheduleValid" role="alert" class="channel-note">结束时间应不早于开始时间，频率须为 1–1440 分钟的整数。</p>
      </section>
      <section v-else class="settings-pane">
        <p class="channel-note">敬请期待</p>
        <div class="channel-options">
          <label v-for="channel in channels" :key="channel.name">
            <span class="channel-icon"><Icon :svg="channel.icon" :size="18" /></span>
            <span><strong>{{ channel.name }}</strong><small>{{ channel.detail }}</small></span>
            <input type="checkbox" disabled :aria-label="channel.name" />
          </label>
        </div>
      </section>
    </form>
    <template #footer>
      <div class="settings-footer">
        <button v-if="role === 'tracking'" type="button" class="text-button" @click="emit('demo')">演示初始化</button>
        <div>
          <button type="button" class="settings-secondary" @click="emit('close')">取消</button>
          <button type="submit" class="settings-primary" form="employee-config-form" :disabled="!draft.prompt.trim()">保存配置</button>
        </div>
      </div>
    </template>
  </AppDialog>
</template>

<style scoped>
.employee-settings { color: #20394a; }
.config-identity { display: flex; align-items: center; gap: 10px; padding: 10px 11px; background: #f3f7f8; border: 1px solid #e0e9ec; border-radius: 7px; }
.config-identity > div { display: grid; gap: 2px; min-width: 0; }
.config-identity strong { color: #19394b; font-size: 15px; }
.config-status { display: flex; align-items: center; gap: 5px; color: #566c78; font-size: 11px; }
.config-status i { width: 6px; height: 6px; border-radius: 50%; background: #8798a4; }
.config-status[data-status="运行中"] { color: #216258; }
.config-status[data-status="运行中"] i { background: #348f78; }
.config-status[data-status="已暂停"] { color: #8a5520; }
.config-status[data-status="已暂停"] i { background: #be7a32; }
.state-control { margin-left: auto; }
.settings-nav { display: flex; gap: 4px; margin-top: 14px; border-bottom: 1px solid #e1e9ec; }
.settings-nav button { display: flex; align-items: center; gap: 5px; padding: 8px 8px 9px; min-width: 0; color: #546d7b; font-size: 12px; border-bottom: 2px solid transparent; }
.settings-nav button[aria-pressed="true"] { border-color: #216761; color: #216761; font-weight: 650; }
.settings-nav button > span { padding-inline: 4px; background: #edf4f4; border-radius: 4px; font-variant-numeric: tabular-nums; }
.settings-pane { min-height: 185px; padding-top: 13px; }
.prompt-label { display: block; color: #254659; font-size: 13px; font-weight: 650; margin-bottom: 7px; }
textarea { display: block; width: 100%; max-height: 220px; resize: vertical; background: #fbfcfc; color: #254051; border: 1px solid #dbe7eb; border-radius: 6px; padding: 9px 10px; line-height: 1.75; font-size: 13px; }
.prompt-meta, .skill-toolbar { display: flex; justify-content: space-between; gap: 6px; font-size: 11px; color: #566e7c; margin-top: 5px; }
.prompt-meta span:last-child { flex: none; }
.skill-toolbar { align-items: center; margin: 0 0 7px; }
.skills-options { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; max-height: min(340px, 45vh); overflow-y: auto; padding: 2px; }
.skills-options label, .channel-options label { display: flex; align-items: flex-start; gap: 7px; border: 1px solid #e0e9ed; background: #fff; border-radius: 6px; padding: 8px; cursor: pointer; color: #29485c; }
.skills-options label:has(input:checked), .channel-options label:has(input:checked) { border-color: #afd0c9; background: #f3f9f7; }
.skills-options input, .channel-options input { accent-color: #216761; margin-top: 2px; flex: none; }
.skills-options strong, .channel-options strong { display: block; font-size: 12px; font-weight: 650; line-height: 1.35; }
.skills-options span, .channel-options small { display: block; margin-top: 3px; color: #566e7c; font-size: 11px; line-height: 1.5; }
.schedule-inputs { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 12px; }
.schedule-inputs label { display: grid; gap: 5px; font-size: 12px; }
.schedule-inputs input { border: 1px solid #dce7eb; padding: 5px; border-radius: 5px; }
.channel-options label { cursor: default; opacity: .65; }
.channel-note { color: #546c7b; font-size: 12px; margin-bottom: 10px; }
.channel-options { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 7px; }
.channel-options label { align-items: center; }
.channel-options .channel-icon { display: grid; place-items: center; flex: none; width: 32px; aspect-ratio: 1; margin: 0; color: #39647e; background: #edf4f8; border-radius: 6px; }
.channel-options input { margin-left: auto; }
.settings-footer { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px; }
.settings-footer > div { margin-left: auto; display: flex; gap: 7px; }
.settings-secondary, .settings-primary { min-height: 34px; padding: 5px 10px; border-radius: 5px; display: inline-flex; align-items: center; justify-content: center; gap: 5px; border: 1px solid #dce7eb; background: #fff; color: #315568; font-size: 12px; white-space: nowrap; }
.settings-primary { background: #216761; color: #fff; border-color: #216761; font-weight: 650; }
.settings-primary:disabled { opacity: .55; }
.text-button { color: #216761; padding: 4px 2px; font-size: 12px; }
.text-button:hover { text-decoration: underline; }
:is(button, textarea, input):focus-visible { outline: 2px solid #347398; outline-offset: 1px; }
@media (max-width: 470px) { .skills-options { grid-template-columns: minmax(0, 1fr); } }
</style>
