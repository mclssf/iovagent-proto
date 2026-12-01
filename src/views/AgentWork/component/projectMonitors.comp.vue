<script lang="ts" setup>
import { computed } from 'vue';
import { monitoringSkillEnabled, usePhase1 } from '@/pinia/phase1';
import { phaseSkills } from '@/views/Phase1/catalog';
import { Icon } from '@packages/icon';
import { useAgentDailyTasks } from '@/pinia/agentDailyTasks';
import type { DailyTask } from '../dailyTasks';
import { formatTaskTime, getTaskStatus, monitorDefinitions, waybillPhases, taskStatusLabels } from '../dailyTasks';
import { strokeIconPaths } from '../strokeIconPaths';
import { useAgentWorkNav } from '../useAgentWorkNav';
import '../dailyTasks.css';

const props = defineProps<{ projectId: string; conversationId?: string }>();
const tasks = useAgentDailyTasks();
const monitoring = usePhase1();
const systemTasks = computed(() => props.conversationId !== undefined ? [] : phaseSkills.filter(skill => monitoring.configs[props.projectId]?.selectedSkills.includes(skill.id)));
const { goPage } = useAgentWorkNav();
const runtime = computed(() => props.conversationId === undefined ? tasks.projects[props.projectId] : undefined);
const monitors = computed(() => monitorDefinitions.map((definition) => {
  const running = runtime.value?.monitors.find((item) => item.id === definition.id);
  const enabled = runtime.value?.skillIds.includes(definition.skillId);
  const status = !enabled ? '未启用' : !runtime.value?.connected ? '待连接' : !runtime.value.orders.length ? '待运单' : definition.id === 'fence' ? runtime.value.fences.length ? '订阅中' : '待围栏' : '运行中';
  return { ...definition, ...running, status, enabled };
}));
const enabledMonitors = computed(() => monitors.value.filter((item) => item.enabled));
const dailyTasks = computed(() => tasks.tasks.filter(task => task.projectId === props.projectId && (props.conversationId === undefined || task.conversationId === props.conversationId)));
const visibleTasks = computed(() => dailyTasks.value.filter(task => task.trigger === 'email' ? task.enabled : ['ready', 'running', 'stopping'].includes(task.runs[0]?.status ?? '')).slice(0, 4));

function dailyStatus(task: DailyTask) {
  return taskStatusLabels[getTaskStatus(task)];
}
</script>

<template>
  <section class="dt-surface dt-monitor" aria-label="任务执行">
    <header class="dt-monitor-header">
      <div class="dt-title"><h2>任务执行</h2></div>
      <button v-if="runtime" type="button" class="dt-icon" title="配置判断技能" aria-label="配置判断技能" @click="goPage('projectCreate', { projectId })"><Icon :svg="strokeIconPaths.settings" :size="16" /></button>
    </header>
    <div class="dt-monitor-meta"><span>{{ runtime ? `${runtime.total} 条运单` : '当前对话' }}</span><span>{{ visibleTasks.length }} 项处理中</span></div>
    <section v-if="runtime && !systemTasks.length" class="dt-monitor-group" aria-label="运单判断任务">
      <h3>运单判断 <span>{{ enabledMonitors.length }}</span></h3>
      <div v-for="item in enabledMonitors" :key="item.id" class="dt-monitor-row" :title="`${item.name} · ${item.events ?? 0} 个事件${item.lastRun ? ` · 最近 ${formatTaskTime(item.lastRun)}` : ''}`">
        <Icon :svg="strokeIconPaths[item.icon]" :size="15" />
        <div class="dt-monitor-name"><strong>{{ item.name }}</strong><small>{{ item.required ? '必选 · ' : '' }}{{ item.seconds ? `每 ${item.seconds / 60} 分钟` : '围栏事件订阅' }}</small></div>
        <span class="dt-state" :class="{ live: item.status === '运行中' || item.status === '订阅中' }">{{ item.status }}</span>
      </div>
      <details class="dt-monitor-phases"><summary>运单状态流转</summary><div class="dt-phase-flow"><template v-for="(phase, index) in waybillPhases" :key="phase"><Icon v-if="index" :svg="strokeIconPaths.chevron" :size="10" /><span>{{ phase }}</span></template></div></details>
    </section>
    <section v-if="systemTasks.length" class="dt-monitor-group" aria-label="在途监听任务"><div class="dt-monitor-group-title"><h3>在途监听 <span>{{ systemTasks.length }}</span></h3><button class="dt-icon" title="查看监听任务" aria-label="查看监听任务" @click="goPage('dailyTasks', { monitor: '1', projectId })"><Icon :svg="strokeIconPaths.chevron" :size="14" /></button></div><button v-for="skill in systemTasks" :key="skill.id" class="dt-monitor-row dt-monitor-task" @click="goPage('dailyTasks', { monitor: '1', taskId: skill.id, projectId })"><Icon :svg="strokeIconPaths[skill.icon]" :size="15" /><div class="dt-monitor-name"><strong>{{ skill.name }}</strong><small>{{ monitoring.logs.filter(log => log.projectId === projectId && log.taskId === skill.id && log.kind === '结果').length }} 条结果</small></div><span class="dt-state" :class="{ live: monitoringSkillEnabled(monitoring.config(projectId), skill.id) }">{{ monitoringSkillEnabled(monitoring.config(projectId), skill.id) ? '运行中' : '已暂停' }}</span></button></section>
    <section class="dt-monitor-group" aria-label="做任务摘要">
      <div class="dt-monitor-group-title"><h3>做任务 <span>{{ dailyTasks.length }}</span></h3><button type="button" class="dt-icon" title="管理做任务" aria-label="管理做任务" @click="goPage('dailyTasks')"><Icon :svg="strokeIconPaths.chevron" :size="14" /></button></div>
      <button v-for="task in visibleTasks" :key="task.id" type="button" class="dt-monitor-row dt-monitor-task" :title="task.name" @click="goPage('dailyTasks', { taskId: task.id })">
        <Icon :svg="task.trigger === 'email' ? strokeIconPaths.messageText : strokeIconPaths.file" :size="15" />
        <div class="dt-monitor-name"><strong>{{ task.name }}</strong><small>{{ task.trigger === 'email' ? '持续监听邮箱' : task.runs[0]?.steps[task.runs[0].activeStep]?.title }}<template v-if="task.runs[0]?.progress"> · {{ task.runs[0].progress.processed }}/{{ task.runs[0].progress.total }}</template></small></div>
        <span class="dt-task-status">{{ dailyStatus(task) }}</span>
      </button>
      <button v-if="!visibleTasks.length" type="button" class="dt-text-button" @click="goPage('dailyTasks')">{{ dailyTasks.length ? '查看全部任务' : '创建任务' }}<Icon :svg="strokeIconPaths.chevron" :size="12" /></button>
      <button v-if="dailyTasks.length > visibleTasks.length && visibleTasks.length" type="button" class="dt-text-button" @click="goPage('dailyTasks')">查看全部 {{ dailyTasks.length }} 项</button>
    </section>
  </section>
</template>
