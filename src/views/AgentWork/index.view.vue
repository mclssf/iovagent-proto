<script lang="ts" setup>
import {usePhase1} from '@/pinia/phase1';
import { computed, onBeforeUnmount, onMounted, watch } from 'vue';
import { useRoute } from 'vue-router';
import { agentWorkData } from '@/pinia/agentWork';
import { useTransportV2 } from '@/pinia/transportV2';
import { useEmployeeMonitor } from '@/views/DigitalEmployees/employeeMonitor';
import { useAgentDailyTasks } from '@/pinia/agentDailyTasks';

import MenuComp from './component/menu.comp.vue';

const route = useRoute();
const isFullBleedRoute = computed(() => ['agent-work-agent', 'agent-work-long-tasks', 'agent-work-daily-tasks', 'agent-work-digital-employees'].includes(String(route.name)));
const work = agentWorkData();
const tasks = useAgentDailyTasks();
const employees = useEmployeeMonitor();
const digitalHumanRoute = computed(() => ['agent-work-skills', 'agent-work-humans', 'agent-work-digital-employees',
  'agent-work-embed-management', 'agent-work-installed-human'].includes(String(route.name)));
const transport=useTransportV2();const monitor=usePhase1();
watch(()=>work.currentProjectId,id=>transport.ensureAssessmentTasks(id),{immediate:true});
watch(() => work.projects, (projects) => tasks.syncProjects(projects, work.ordersSeed), { immediate: true, deep: true });
watch(()=>transport.orders,orders=>{for(const runtime of Object.values(tasks.projects)) {
 const own=orders.filter(o=>o.projectId===runtime.projectId);runtime.total=own.length;
 runtime.orders=own.map(o=>({id:o.id,plate:o.plate,driver:'项目司机',phone:'未提供',route:o.nodes.map(n=>n.name).join(' → '),phase:o.phase==='已结束'?'卸货结束':'行程在途',phaseChangedAt:Date.now()}));
 const nodes=[...new Map(own.flatMap(o=>o.nodes).map(n=>[n.id,n])).values()];runtime.fences=nodes.map(n=>({id:n.id,name:`${n.role} · ${n.name}`,latitude:n.lat,longitude:n.lon,radius:500}));
}}, {immediate:true,deep:true});
let taskClock: ReturnType<typeof setInterval> | undefined;
onMounted(() => { taskClock = setInterval(() => {tasks.tick();monitor.tick();employees.tick();}, 1000); });
onBeforeUnmount(() => { if (taskClock) clearInterval(taskClock); });
</script>

<template>
  <div class="v22-workspace grid h-screen grid-cols-[280px_minmax(0,1fr)] overflow-hidden bg-[#f7f7f6] text-slate-900" :class="{ 'digital-human-layout': digitalHumanRoute, 'transport-layout': ['agent-work-orders','agent-work-detail','agent-work-events','agent-work-risk','agent-work-transport-orders','agent-work-transport-detail','agent-work-transport-risk','agent-work-project-detail','agent-work-dispatches','agent-work-dispatch-detail','agent-work-dispatch-waybill-detail'].includes(String(route.name)), 'dispatch-embed-layout': ['agent-work-dispatch-detail','agent-work-dispatch-waybill-detail'].includes(String(route.name)) && route.query.embed === '1', 'knowledge-base-layout': ['agent-work-knowledge-base', 'agent-work-knowledge-base-empty'].includes(String(route.name)), 'daily-tasks-layout': route.name === 'agent-work-daily-tasks', 'agent-workbench-layout': route.name === 'agent-work-agent', 'project-create-layout': route.name === 'agent-work-project-create' }">
    <MenuComp class="project-navigation" />

    <main class="h-full overflow-hidden" :class="[isFullBleedRoute ? 'bg-[#fcfcfc] p-0' : 'bg-[#f7f7f5] p-3', { 'digital-employee-main': route.name === 'agent-work-digital-employees' }]">
      <RouterView />
    </main>
  </div>
</template>

<style lang="scss" scoped>
.digital-employee-main { container: employee-workspace / inline-size; }
.dispatch-embed-layout { grid-template-columns: minmax(0, 1fr); }
:global(html:has(.knowledge-base-layout, .digital-human-layout)), :global(body:has(.knowledge-base-layout, .digital-human-layout)) { min-width: 0; }
.dispatch-embed-layout > .project-navigation { display: none; }
@container prototype-preview (max-width: 860px) {
  .v22-workspace:not(.dispatch-embed-layout) { grid-template-columns: 200px minmax(0, 1fr); }
}
@container prototype-preview (max-width: 680px) {
  .v22-workspace:not(.dispatch-embed-layout) { grid-template-columns: minmax(0, 1fr); }
  .project-navigation { display: none; }
}
@media (max-width: 700px) {
  :global(html:has(.transport-layout)), :global(body:has(.transport-layout)) { min-width: 0; }
  :global(html:has(.project-create-layout)), :global(body:has(.project-create-layout)) { min-width: 0; }
  .grid {grid-template-columns:minmax(0,1fr);height:100dvh;}
  .project-navigation{display:none;}
  .knowledge-base-layout, .daily-tasks-layout, .agent-workbench-layout, .project-create-layout { grid-template-columns: minmax(0, 1fr); height: 100dvh; }
  .knowledge-base-layout > .project-navigation, .daily-tasks-layout > .project-navigation, .agent-workbench-layout > .project-navigation, .project-create-layout > .project-navigation { display: none; }
}
</style>
