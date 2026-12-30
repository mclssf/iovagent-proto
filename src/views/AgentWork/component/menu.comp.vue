<script lang="ts" setup>
import { computed, nextTick, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessageBox } from 'element-plus';
import { Icon } from '@packages/icon';

import { agentWorkData } from '@/pinia/agentWork';
import { useAgentDailyTasks } from '@/pinia/agentDailyTasks';
import { useTransportV2 } from '@/pinia/transportV2';
import { removeToken } from '@/utils/auth';

import { useMyHumans } from '@/views/DigitalHumans/access';
import EmployeeAvatar from '@/views/DigitalEmployees/EmployeeAvatar.vue';
import { roles } from '@/views/DigitalEmployees/catalog';
import { employeeStatus, useEmployeeSessions } from '@/views/DigitalEmployees/session';
import ReviewMarker from '@/views/PrototypeReview/ReviewMarker.vue';

import type { AgentConversation, PageId, Project } from '../interface';
import { strokeIconPaths } from '../strokeIconPaths';
import { agentWorkRouteName } from '../useAgentWorkNav';
import { badgeToneClass, projectStatusTone } from '../utils';

const store = agentWorkData();
const dailyTasks = useAgentDailyTasks();
const transport = useTransportV2();
const { installed, installedEdition } = useMyHumans();
const employees = useEmployeeSessions();
const route = useRoute();
const router = useRouter();
const isUserMenuOpen = ref(false);
const featuresOpen = ref(true);
const humansOpen = ref(true);
const employeeShortcuts = computed(() => roles.map(role => {
  const session = employees.projects[store.currentProjectId]?.[role.id];
  return { ...role, status: employeeStatus(role.id, session), unread: role.id === 'tracking' ? session?.unread ?? 0 : 0 };
}));
const employeeUnread = computed(() => employeeShortcuts.value.reduce((total, role) => total + role.unread, 0));
const generatedPages = computed(() => installed.value.flatMap(person => {
  const design = installedEdition(person)?.design;
  return design ? [{ id: person.id, name: design.name, icon: design.boards[0]?.kind }] : [];
}));
const activeEmployee = computed(() => route.name === agentWorkRouteName.digitalEmployees ? route.query.role : null);
const activeGeneratedPage = computed(() => route.name === 'agent-work-installed-human' ? route.params.id : null);
watch(activeEmployee, employee => {
  if (employee) humansOpen.value = true;
});
watch(activeGeneratedPage, id => {
  if (id) featuresOpen.value = true;
});

const currentUserName = computed(
  () => localStorage.getItem('iovagent_login_user') || import.meta.env.VITE_APP_DEFAULT_LOGIN_USERNAME || '演示用户',
);
const currentProject = computed(() => store.currentProject);
const projectSummary = computed(() => {
  if (!currentProject.value) return '';
  const id = currentProject.value.id;
  if (id === 'P-HX') return '10 单 · 2 提 2 卸';
  const orders = transport.orders.filter(order => order.projectId === id);
  const flagged = orders.filter(order => order.facts.some(fact => ['异常', '待复核', '预警'].includes(fact.verdict)));
  return `${orders.length} 单 · ${flagged.length} 异常运单`;
});

const primaryNav = [
  { id: 'agent', label: '新对话', icon: strokeIconPaths.plus },
  { id: 'knowledgeBase', label: '我的知识库', icon: strokeIconPaths.book },
  { id: 'humans', label: '我的数字人', icon: strokeIconPaths.bot },
  { id: 'dailyTasks', label: '做任务', icon: strokeIconPaths.fileText },
] satisfies { icon: string; id: PageId; label: string }[];

const personalTaskUnreadCount = computed(() =>
  dailyTasks.tasks
    .filter(task => !task.projectId)
    .reduce((total, task) => total + (dailyTasks.unreadResultsByTask[task.id] ?? 0), 0),
);
const recentConversations = computed(() => store.recentConversations.filter(item => item.projectId === store.currentProjectId));
const showAllConversations = ref(false);
const visibleConversations = computed(() => showAllConversations.value
  ? recentConversations.value : recentConversations.value.slice(0, 5));
const editingConversationId = ref('');
const editingTitle = ref('');
const titleInput = ref<HTMLInputElement>();
watch(() => store.currentProjectId, () => {
  showAllConversations.value = false;
  editingConversationId.value = '';
});

const projectNavs: { icon: string; id: PageId; label: string }[] = [
  { id: 'dispatches', label: '调度单', icon: strokeIconPaths.route },
  { id: 'orders', label: '运单列表', icon: strokeIconPaths.list },
  { id: 'risk', label: '异常运单列表', icon: strokeIconPaths.shield },
];

const capacityProjectNavs: Array<{ icon: string; id: PageId; label: string; skillIds: string[] }> = [
  {
    id: 'cargoSources',
    label: '我发布的货源',
    icon: strokeIconPaths.packageSearch,
    skillIds: ['huadong-cargo-connector', 'capacity-cargo-normalization', 'capacity-cargo-publish'],
  },
  {
    id: 'cargoQuotes',
    label: '报价抢单',
    icon: strokeIconPaths.receipt,
    skillIds: ['capacity-quote-collection'],
  },
  {
    id: 'privateCapacity',
    label: '私有运力池',
    icon: strokeIconPaths.usersRound,
    skillIds: ['capacity-private-fleet'],
  },
];

function projectNavsFor(project: Project) {
  const enabledSkillIds = project.skillIds ?? [];
  return [
    ...projectNavs.filter(item => item.id !== 'dispatches' || project.id === 'P-HX'),
    ...capacityProjectNavs.filter((item) => item.skillIds.some((skillId) => enabledSkillIds.includes(skillId))),
  ];
}

const featureNav = computed(() => currentProject.value ? projectNavsFor(currentProject.value) : []);

function goNav(page: PageId, query: Record<string, string> = {}) {
  if (page === 'projectCreate') {
    return router.push({ name: agentWorkRouteName[page], query: { from: route.fullPath } });
  }
  return router.push({ name: agentWorkRouteName[page], query });
}

function isNavActive(page: PageId) {
  if (page === 'agent') return route.name === agentWorkRouteName.agent && !store.currentConversationId;
  if (page === 'dispatches') return route.name === agentWorkRouteName.dispatches || route.name === 'agent-work-dispatch-detail';
  if (page === 'humans') return route.name === agentWorkRouteName.humans || route.name === 'agent-work-embed-management';
  if (page === 'knowledgeBase') return route.name === agentWorkRouteName.knowledgeBase || route.name === agentWorkRouteName.knowledgeBaseEmpty;
  return route.name === agentWorkRouteName[page];
}

function openPrimary(page: PageId) {
  if (page === 'agent') store.startNewConversation();
  return goNav(page, page === 'dailyTasks' ? { scope: 'personal' } : {});
}

function openRecent(conversation: AgentConversation) {
  store.openConversation(conversation.id);
  void goNav('agent');
}

async function editTitle(conversation: AgentConversation) {
  editingConversationId.value = conversation.id;
  editingTitle.value = conversation.title;
  await nextTick();
  titleInput.value?.focus();
  titleInput.value?.select();
}

function captureTitleInput(element: unknown) {
  if (element instanceof HTMLInputElement) titleInput.value = element;
}

function saveTitle() {
  if (!editingConversationId.value) return;
  store.renameConversation(editingConversationId.value, editingTitle.value);
  editingConversationId.value = '';
}

async function deleteRecent(conversation: AgentConversation) {
  try {
    await ElMessageBox.confirm(`删除「${conversation.title}」？`, '删除对话', {
      confirmButtonText: '删除', cancelButtonText: '取消', type: 'warning',
    });
    store.deleteConversation(conversation.id);
  } catch { /* Keep the conversation when the dialog is dismissed. */ }
}

function selectProject(event: Event) {
  const id = (event.target as HTMLSelectElement).value;
  const project = store.projects.find(item => item.id === id);
  if (!project || project.id === store.currentProjectId) return;
  store.switchProject(project);
  void goNav('agent');
}

function openDownloads() {
  isUserMenuOpen.value = false;
  void goNav('downloads');
}

function logout() {
  removeToken();
  localStorage.removeItem('token');
  localStorage.removeItem('iovagent_login_user');
  isUserMenuOpen.value = false;
  router.replace('/login');
}
</script>

<template>
  <aside class="flex h-full min-h-0 flex-col overflow-hidden border-r border-[#e7e7e4] bg-[#f5f5f3]">
    <div class="shrink-0 px-4 pt-4 pb-3">
      <div class="flex h-9 items-center gap-2.5">
        <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[#deded9] bg-white text-slate-700">
          <Icon :svg="strokeIconPaths.truck" :size="18" />
        </span>
        <span class="truncate text-sm font-semibold text-slate-950">物流通用智能体</span>
      </div>
    </div>

    <div class="sidebar-scroll min-h-0 flex-1 overflow-y-auto px-3 pb-4">
      <section aria-label="当前项目" class="pb-3">
        <div class="mb-1 flex min-h-7 items-center justify-between gap-1 px-2">
          <label for="workspace-project" class="text-xs font-medium text-slate-600">当前项目</label>
          <div class="flex items-center">
            <button type="button" aria-label="新建项目" class="project-action" @click="goNav('projectCreate')">
              <Icon :svg="strokeIconPaths.plus" :size="13" />新建
            </button>
            <button type="button" aria-label="项目管理" class="project-action" @click="goNav('projects')">
              <Icon :svg="strokeIconPaths.settings" :size="13" />管理
            </button>
          </div>
        </div>
        <div class="relative">
          <select id="workspace-project" :value="store.currentProjectId" :disabled="!store.projects.length" aria-label="切换项目"
            class="h-9 w-full appearance-none truncate rounded-md border border-[#deded9] bg-white px-2.5 pr-8 text-sm font-medium text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
            @change="selectProject">
            <option v-if="!store.projects.length" value="">暂无项目</option>
            <option v-for="project in store.projects" :key="project.id" :value="project.id">{{ project.name }}</option>
          </select>
          <span aria-hidden="true" class="pointer-events-none absolute inset-y-0 right-3 flex items-center text-slate-500">
            <Icon :svg="strokeIconPaths.chevron" :size="13" svg-class="rotate-90" />
          </span>
        </div>
        <div v-if="currentProject" class="mt-1.5 flex items-center justify-between gap-1 px-2 text-[11px] text-slate-500">
          <span class="truncate" :title="projectSummary">{{ projectSummary }}</span>
          <span class="shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-medium leading-3"
            :class="badgeToneClass(projectStatusTone(currentProject.status))">{{ currentProject.status }}</span>
        </div>
      </section>

      <nav class="space-y-1 pb-3" aria-label="主导航">
        <button v-for="item in primaryNav" :key="item.id" type="button" class="sidebar-item"
          :aria-current="isNavActive(item.id) && (item.id !== 'dailyTasks' || route.query.scope === 'personal') ? 'page' : undefined"
          @click="openPrimary(item.id)">
          <span class="primary-icon"><Icon :svg="item.icon" :size="16" /></span>
          {{ item.label }}
          <span v-if="item.id === 'dailyTasks' && personalTaskUnreadCount" class="unread-count"
            :aria-label="`${personalTaskUnreadCount} 条未读结果`">{{ personalTaskUnreadCount }}</span>
        </button>
      </nav>

      <section class="human-directory" aria-label="智能助理">
        <div class="human-directory-heading">
          <button type="button" class="human-folder" :aria-expanded="humansOpen" aria-controls="my-human-shortcuts" @click="humansOpen = !humansOpen">
            <Icon :svg="strokeIconPaths.chevron" :size="12" :svg-class="humansOpen ? 'rotate-90' : ''" />
            智能助理
            <span v-if="employeeUnread && !humansOpen" class="folder-unread" :aria-label="`${employeeUnread} 条未读消息`">{{ employeeUnread > 99 ? '99+' : employeeUnread }}</span>
          </button>
          <button type="button" class="human-directory-action" aria-label="召唤智能助理" title="召唤智能助理" @click="goNav('digitalEmployees')">
            <Icon :svg="strokeIconPaths.plus" :size="16" />
          </button>
        </div>
        <nav v-show="humansOpen" id="my-human-shortcuts" aria-label="智能助理快捷入口">
          <div class="human-grid">
            <button v-for="role in employeeShortcuts" :key="role.id" type="button" class="human-shortcut"
              :title="`${role.name} · ${role.status}${role.unread ? ` · ${role.unread} 条新消息` : ''}`"
              :disabled="role.id !== 'tracking'" :aria-label="role.name" :aria-description="`${role.status}${role.unread ? `，${role.unread} 条新消息` : ''}`"
              :aria-current="activeEmployee === role.id ? 'page' : undefined" :data-status="role.status" :data-unread="role.unread > 0 || undefined"
              @click="role.status === '未召唤' ? goNav('digitalEmployees') : goNav('digitalEmployees', { role: role.id })">
              <span class="human-frame">
                <EmployeeAvatar :role="role.id" />
                <span v-if="role.status === '运行中' || role.status === '已暂停'" class="avatar-status" :data-status="role.status" aria-hidden="true">
                  <Icon :svg="role.status === '已暂停' ? strokeIconPaths.pause : strokeIconPaths.play" :size="8" />
                </span>
                <span v-if="role.unread" class="avatar-unread" aria-hidden="true">{{ role.unread > 99 ? '99+' : role.unread }}</span>
              </span>
              <span class="human-name">{{ role.name }}</span>
              <span class="human-status" v-if="role.status !== '待命'" :data-status="role.status" aria-hidden="true">{{ role.status }}</span>
            </button>
          </div>
        </nav>
      </section>

      <section aria-labelledby="recent-conversations-title" class="pb-3">
        <h2 id="recent-conversations-title" class="px-2 py-1.5 text-xs font-medium text-slate-600">最近对话</h2>
        <p v-if="!visibleConversations.length" class="px-2 py-1.5 text-xs text-slate-500">暂无对话</p>
        <div v-for="conversation in visibleConversations" :key="conversation.id" class="conversation-row"
          :class="{ 'is-current': route.name === agentWorkRouteName.agent && store.currentConversationId === conversation.id }">
          <input v-if="editingConversationId === conversation.id" :ref="captureTitleInput" v-model="editingTitle"
            type="text" aria-label="编辑对话标题" class="conversation-title-input"
            @blur="saveTitle" @keydown.enter.prevent="saveTitle" @keydown.esc.prevent="editingConversationId = ''" />
          <template v-else>
            <button type="button" class="conversation-title" :title="conversation.title"
              :aria-current="route.name === agentWorkRouteName.agent && store.currentConversationId === conversation.id ? 'page' : undefined"
              @click="openRecent(conversation)">{{ conversation.title }}</button>
            <div class="conversation-actions">
              <button type="button" :aria-label="`修改对话标题：${conversation.title}`" title="修改标题" @click="editTitle(conversation)">
                <Icon :svg="strokeIconPaths.edit" :size="13" />
              </button>
              <button type="button" :aria-label="`删除对话：${conversation.title}`" title="删除对话" @click="deleteRecent(conversation)">
                <Icon :svg="strokeIconPaths.trash" :size="13" />
              </button>
            </div>
          </template>
        </div>
        <button v-if="recentConversations.length > 5" type="button" class="project-action mx-1"
          :aria-expanded="showAllConversations" @click="showAllConversations = !showAllConversations">
          {{ showAllConversations ? '收起' : '更多...' }}
        </button>
      </section>

      <section class="review-target generated-pages-review border-t border-[#e3e3df] pt-3">
        <button type="button" class="flex min-h-8 w-full items-center justify-between rounded-md px-2 text-xs font-medium text-slate-600 hover:bg-white/75"
          data-review-location-action :aria-expanded="featuresOpen" aria-controls="project-features" @click="featuresOpen = !featuresOpen">
          数字人功能
          <Icon :svg="strokeIconPaths.chevron" :size="13" :svg-class="featuresOpen ? 'rotate-90' : ''" />
        </button>
        <nav v-show="featuresOpen" id="project-features" aria-label="数字人功能" class="mt-1 space-y-0.5">
          <button v-for="item in featureNav" :key="item.id" type="button" class="sidebar-item feature-item"
            :aria-current="isNavActive(item.id) ? 'page' : undefined"
            @click="goNav(item.id)">
            <Icon :svg="item.icon" :size="15" />
            {{ item.label }}
          </button>
          <button v-for="page in generatedPages" :key="page.id" type="button" class="sidebar-item feature-item" :title="page.name"
            :aria-current="activeGeneratedPage === page.id ? 'page' : undefined"
            @click="router.push({ name: 'agent-work-installed-human', params: { id: page.id } })">
            <Icon :svg="page.icon === 'arrival' ? strokeIconPaths.alarmClock : page.icon === 'risk' ? strokeIconPaths.shield : strokeIconPaths.panels" :size="15" />
            <span class="min-w-0 truncate">{{ page.name }}</span>
          </button>
        </nav>
        <ReviewMarker change="generatedPageDirectory" />
      </section>
    </div>

    <div class="relative shrink-0 border-t border-[#e3e3df] bg-[#f5f5f3] p-3">
      <div
        v-if="isUserMenuOpen"
        id="workspace-user-menu"
        class="absolute right-3 bottom-full left-3 z-20 mb-2 overflow-hidden rounded-md border border-[#deded9] bg-white shadow-[0_12px_28px_rgba(15,23,42,0.12)]"
      >
        <button type="button" class="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-slate-700 hover:bg-[#f7f7f5]"
          :aria-current="isNavActive('downloads') ? 'page' : undefined" @click="openDownloads">
          <Icon :svg="strokeIconPaths.download" :size="15" />
          下载
        </button>
        <button type="button" class="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-slate-700 hover:bg-[#f7f7f5]" @click="logout">
          <Icon :svg="strokeIconPaths.x" :size="15" />
          退出登录
        </button>
      </div>
      <button
        type="button"
        :aria-expanded="isUserMenuOpen"
        aria-controls="workspace-user-menu"
        class="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-sm text-slate-700 transition hover:bg-white"
        @click="isUserMenuOpen = !isUserMenuOpen"
      >
        <span class="flex min-w-0 items-center gap-2">
          <span class="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[#deded9] bg-white text-slate-600">
            <Icon :svg="strokeIconPaths.user" :size="15" />
          </span>
          <span class="min-w-0">
            <span class="block text-[11px] leading-4 text-slate-400">当前用户</span>
            <span class="block truncate text-xs font-medium leading-4 text-slate-800">{{ currentUserName }}</span>
          </span>
        </span>
        <Icon :svg="strokeIconPaths.chevron" :size="14" :svg-class="isUserMenuOpen ? '-rotate-90 text-slate-500' : 'rotate-90 text-slate-400'" />
      </button>
    </div>
  </aside>
</template>

<style scoped>
.project-action { display: inline-flex; align-items: center; gap: 3px; min-height: 26px; padding: 0 4px; border-radius: 4px; color: #546375; font-size: 12px; white-space: nowrap; }
.project-action:hover, .sidebar-item:hover { background: #fff; color: #172533; }
.sidebar-item { display: flex; align-items: center; gap: 8px; width: 100%; min-height: 36px; text-align: left; padding: 3px 8px; border-radius: 6px; color: #334155; font-size: 13px; }
.sidebar-item[aria-current=page] { color: #172533; background: #e8e8e4; font-weight: 600; }
.primary-icon { display: grid; place-items: center; flex: none; width: 27px; height: 27px; border-radius: 50%; background: #fff; }
.human-directory { border-block: 1px solid #e2e6e5; padding: 6px 2px 8px; margin-bottom: 9px; }
.human-directory-heading { display: flex; align-items: center; gap: 3px; }
.human-folder { flex: 1; display: flex; gap: 6px; align-items: center; min-height: 31px; padding: 0 4px; text-align: left; font-size: 12px; font-weight: 600; color: #465866; border-radius: 5px; }
.human-directory-action { display: grid; place-items: center; width: 27px; height: 27px; color: #516371; border-radius: 5px; }
.human-directory-action:hover, .human-folder:hover { background: #fff; color: #203e55; }
.human-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); row-gap: 6px; }
.human-shortcut { min-width: 0; display: grid; justify-items: center; gap: 3px; padding: 2px 0 3px; color: #526374; border-radius: 7px; }
.human-name { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11px; }
.human-frame { position: relative; display: grid; place-items: center; width: 44px; aspect-ratio: 1; border: 1px solid transparent; border-radius: 50%; }
.human-frame :deep(.employee-avatar) { width: 36px; }
.avatar-status { position: absolute; right: -1px; bottom: 0; width: 15px; aspect-ratio: 1; display: grid; place-items: center; border: 2px solid #f5f5f3; border-radius: 50%; color: #fff; background: #267765; }
.avatar-status[data-status="已暂停"] { background: #9d611d; }
.human-status { color: #627683; font-size: 10px; line-height: 1.05; }
.human-status[data-status="运行中"] { color: #23685c; }
.human-status[data-status="已暂停"] { color: #87541e; }
.avatar-unread, .folder-unread { border-radius: 10px; background: #a9383e; color: #fff; padding: 1px 4px; text-align: center; font-size: 9px; line-height: 1.25; font-variant-numeric: tabular-nums; }
.avatar-unread { position: absolute; right: -5px; top: -3px; min-width: 15px; border: 1px solid #f5f5f3; }
.folder-unread { margin-left: auto; }
.human-shortcut:is([data-status="未召唤"], :disabled) .human-frame { border-color: #9bafba; border-style: dashed; }
.human-shortcut:is([data-status="未召唤"], :disabled) .employee-avatar { filter: grayscale(1); opacity: .54; }
.human-shortcut[data-unread=true] .human-frame { border-color: #aa4348; background: #fff3f3; }
.human-shortcut[data-unread=true] .human-name { color: #96343b; font-weight: 650; }
.human-shortcut:hover { background: #fff; }
.human-shortcut[aria-current=page] { color: #154f6d; font-weight: 650; }
.human-shortcut[aria-current=page] .human-frame { border-color: #3d6b8d; background: #fff; }
.human-empty { color: #63717a; font-size: 11px; margin: 2px 5px 3px 20px; }
.human-directory :is(button):focus-visible { outline: 2px solid #286b94; outline-offset: 1px; }
.feature-item { min-height: 34px; }
.feature-item svg { flex: none; }
.generated-pages-review > :deep(button.review-marker) { inset: 15px 28px auto auto; }
.unread-count { margin-left: auto; min-width: 17px; padding: 0 4px; border-radius: 9px; color: #fff; background: #2563eb; font-size: 10px; text-align: center; }
.conversation-row { display: flex; align-items: center; min-width: 0; min-height: 32px; border-radius: 6px; color: #334155; }
.conversation-row:hover, .conversation-row:focus-within { background: #fff; }
.conversation-row.is-current { background: #e8e8e4; font-weight: 600; }
.conversation-title, .conversation-title-input { flex: 1; min-width: 0; padding: 6px 8px; text-align: left; font-size: 13px; }
.conversation-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.conversation-title-input { border-radius: 4px; border: 1px solid #8ab1de; background: #fff; }
.conversation-actions { display: flex; align-items: center; flex: none; gap: 2px; padding-right: 4px; opacity: 0; }
.conversation-row:hover .conversation-actions, .conversation-row:focus-within .conversation-actions { opacity: 1; }
.conversation-actions button { display: grid; place-items: center; width: 22px; height: 22px; border-radius: 4px; }
.conversation-actions button:hover { background: #eceeeb; color: #172533; }
.conversation-actions button:last-child:hover { color: #b91c1c; }
@media (hover: none) { .conversation-actions { opacity: 1; } }
</style>

<style lang="scss">
.sidebar-scroll {
  scrollbar-color: #d4d4cf transparent;
  scrollbar-gutter: stable;
  scrollbar-width: thin;
}

.sidebar-scroll::-webkit-scrollbar {
  width: 6px;
}

.sidebar-scroll::-webkit-scrollbar-thumb {
  border-radius: 999px;
  background: #d4d4cf;
}
</style>
