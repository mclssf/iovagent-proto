<script lang="ts" setup>
import { computed, nextTick, onBeforeUnmount, onMounted, provide, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { getActivePinia } from 'pinia';
import { agentWorkData } from '@/pinia/agentWork';
import { useAgentDailyTasks } from '@/pinia/agentDailyTasks';
import {useHistoryQuality} from '@/pinia/historyQuality';
import {useProjectTaskNotices} from '@/pinia/projectTaskNotices';
import { useVehicleQueryArchive } from '@/pinia/vehicleQueryArchive';
import { workspaceUser } from './projectWorkspace';
import './history.css';
import { usePhase1 } from '@/pinia/phase1';
import { useWaste } from '@/pinia/solidWaste';

import MenuComp from './component/menu.comp.vue';
import { useProjectSkills } from './projectSkillCatalog';
import { featuredConversationCases } from './sidebarExamples';
import { workspaceNavigation } from './workspaceNavigation';

const route = useRoute();
const isOrderListRoute = computed(() => ['agent-work-orders', 'agent-work-risk'].includes(String(route.name)));
const isFullBleedRoute = computed(() => ['agent-work-history-vehicles','agent-work-query-detail','agent-work-history-detail','agent-work-humans', 'agent-work-embed-management', 'agent-work-installed-human', 'agent-work-agent', 'agent-work-long-tasks', 'agent-work-daily-tasks', 'agent-work-downloads', 'agent-work-detail'].includes(String(route.name)) || isOrderListRoute.value);
const work = agentWorkData();
const navOpen = ref(false);
const phone = window.matchMedia('(max-width: 700px)');
const tablet = window.matchMedia('(max-width: 1000px)');
const phoneWidth = ref(phone.matches);
const tabletWidth = ref(tablet.matches);
const inCreator = computed(() => route.name === 'agent-work-humans' && typeof route.query.edit === 'string');
const compact = computed(() => phoneWidth.value || (tabletWidth.value && (inCreator.value || route.name === 'agent-work-detail')));
const studioNavClosed=ref(true);
watch(inCreator,()=>{studioNavClosed.value=true;});
const studioNavHidden=computed(()=>inCreator.value&&!compact.value&&studioNavClosed.value);
let drawerTrigger: HTMLElement | undefined;
function updateWidth() {
  phoneWidth.value = phone.matches;
  tabletWidth.value = tablet.matches;
  if (!compact.value) navOpen.value = false;
}
function dismissDrawer() {
  navOpen.value = false;
  nextTick(() => drawerTrigger?.focus());
}
provide(workspaceNavigation, {
  compact,
  dockable:computed(()=>inCreator.value&&!compact.value),
  collapsed:studioNavHidden,
  toggleDock(){studioNavClosed.value=!studioNavClosed.value;},
  open(trigger) {
    drawerTrigger = trigger;
    navOpen.value = true;
    nextTick(() => document.getElementById('workspace-project')?.focus());
  },
});
onMounted(() => {
  phone.addEventListener('change', updateWidth);
  tablet.addEventListener('change', updateWidth);
});
onBeforeUnmount(() => {
  phone.removeEventListener('change', updateWidth);
  tablet.removeEventListener('change', updateWidth);
});
const skills=useProjectSkills();
work.initializeWorkspace(skills.value.map(s=>s.id),featuredConversationCases.map(c=>({...c,updatedAt:''})));
watch([()=>work.agentMessages,()=>work.agentInput],()=>work.persistActiveConversationMessages(),{deep:true});
watch(()=>work.projects,()=>work.persistWorkspace(),{deep:true});
watch(()=>route.fullPath,()=>{navOpen.value=false;});
const tasks = useAgentDailyTasks();
const historyQuality=useHistoryQuality(),taskNotices=useProjectTaskNotices();
const archive = useVehicleQueryArchive();
const pinia = getActivePinia()!;
onBeforeUnmount(() => {
  // Logout is a client-side route change; the next account needs fresh stores.
  if (work.workspaceOwner === workspaceUser()) return;
  for (const store of [historyQuality, taskNotices, archive]) {
    store.$dispose();
    delete pinia.state.value[store.$id];
  }
});
watch(()=>[...tasks.tasks.map(t=>({id:t.id,projectId:t.projectId,runId:t.runs[0]?.id,status:t.runs[0]?.status})),...historyQuality.tasks.map(t=>({id:t.id,projectId:t.projectId,runId:t.runs[0]?.id,status:t.runs[0]?.status}))],items=>taskNotices.observe(items),{deep:true,immediate:true});
const monitoring = usePhase1();
const waste = useWaste();
watch(() => work.currentProject, project => {
  if (project.solidWaste && waste.project !== project.id) work.enterWasteProject();
}, { immediate: true });
watch(() => waste.orders, orders => {
  const project = work.projects.find(p => p.solidWaste && p.id === waste.project);
  if (project) {
    project.total = orders.length;
    project.risk = orders.filter(o => o.risk !== '无风险').length;
  }
}, { immediate: true });
watch(() => [monitoring.orders.map(order=>`${order.id}:${order.network?.status}`).join('|'), monitoring.anomalies.filter(item => item.status === 'active').length], () => {
  const project = work.projects.find(item => item.id === 'MONITOR-EAST');
  if (project) { project.total = monitoring.orders.filter(item => item.projectId === project.id).length; project.risk = new Set([...monitoring.orders.filter(order=>order.projectId===project.id&&order.network?.status==='unregistered').map(order=>order.id),...monitoring.anomalies.filter(item => item.status === 'active' && monitoring.orders.some(order => order.id === item.orderId && order.projectId === project.id)).map(item => item.orderId)]).size; }
}, { immediate: true });
watch(() => work.projects, (projects) => tasks.syncProjects(projects, work.ordersSeed), { immediate: true, deep: true });
let taskClock: ReturnType<typeof setInterval> | undefined;
onMounted(() => { taskClock = setInterval(() => { tasks.tick(); historyQuality.tick(); monitoring.now = Date.now(); monitoring.tick(); waste.tick(); }, 1000); });
onBeforeUnmount(() => { if (taskClock) clearInterval(taskClock); });
</script>

<template>
  <div class="grid h-screen grid-cols-[280px_minmax(0,1fr)] overflow-hidden bg-[#f7f7f6] text-slate-900" :class="{ 'compact-workspace': compact, 'knowledge-base-layout': ['agent-work-knowledge-base', 'agent-work-knowledge-base-empty'].includes(String(route.name)), 'daily-tasks-layout': route.name === 'agent-work-daily-tasks', 'downloads-layout': route.name === 'agent-work-downloads', 'agent-workbench-layout': route.name === 'agent-work-agent', 'project-create-layout': route.name === 'agent-work-project-create', 'order-detail-layout': route.name === 'agent-work-detail', 'order-list-layout': isOrderListRoute }">
    <button v-if="navOpen" class="nav-backdrop" tabindex="-1" aria-label="关闭导航" @click="dismissDrawer" />
    <MenuComp v-show="!studioNavHidden" id="project-navigation" class="project-navigation" :class="{ 'nav-open': navOpen }"
      @keydown.esc="dismissDrawer" @navigate="navOpen = false" />

    <main class="h-full min-w-0 overflow-hidden" :inert="navOpen" :class="[isFullBleedRoute ? 'bg-[#fcfcfc] p-0' : 'bg-[#f7f7f5] p-3',{'studio-wide-content':studioNavHidden}]">
      <RouterView :key="route.name === 'agent-work-agent' ? work.composerSession : route.name === 'agent-work-detail' ? route.fullPath : undefined" />
    </main>
  </div>
</template>

<style lang="scss" scoped>
.grid:has(> .studio-wide-content) { grid-template-columns:minmax(0,1fr); }
:global(html:has(.order-list-layout)), :global(body:has(.order-list-layout)) { min-width: 0; }

:global(html:has(.compact-workspace)), :global(body:has(.compact-workspace)) { min-width: 0; }
.compact-workspace { grid-template-columns: minmax(0, 1fr); height: 100dvh; }
.compact-workspace > .project-navigation { display: none; }
.compact-workspace > .project-navigation.nav-open {
  display: flex;
  position: fixed;
  inset: 0 auto 0 0;
  width: min(280px, 88vw);
  z-index: 51;
}
.nav-backdrop { position: fixed; inset: 0; z-index: 50; background: rgb(15 23 42 / 20%); }
</style>
