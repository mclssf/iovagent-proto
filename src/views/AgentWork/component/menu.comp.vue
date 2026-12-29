<script lang="ts" setup>
import type { PageId, Project } from '../interface';
import { computed, nextTick, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { Icon } from '@packages/icon';
import { ElMessage, ElMessageBox, ElSelect, ElOption } from 'element-plus';
import {useProjectTaskNotices} from '@/pinia/projectTaskNotices';
import { agentWorkData } from '@/pinia/agentWork';
import { useMyHumans } from '@/views/DigitalHumans/access';
import { removeToken } from '@/utils/auth';
import { strokeIconPaths } from '../strokeIconPaths';
import { agentWorkRouteName, useAgentWorkNav } from '../useAgentWorkNav';
import { usePhase1 } from '@/pinia/phase1';
import { useWaste } from '@/pinia/solidWaste';
import { dateOf } from '../waste/records';
import { dateText } from '@/views/Phase1/catalog';
import { badgeToneClass, projectStatusTone } from '../utils';

const store=agentWorkData(),route=useRoute(),router=useRouter();
const { goPage } = useAgentWorkNav();
const { installed,installedEdition } = useMyHumans();
function openInstalled(id:string) {
  emit('navigate');
  router.push({name:'agent-work-installed-human',params:{id}});
}
const monitoring = usePhase1();
const taskNotices=useProjectTaskNotices();
const counts = computed(() => {
  const project = store.currentProject;
  if (project.solidWaste) {
    const today = dateOf(useWaste().now);
    const orders = store.currentProjectOrders.filter(o => o.startTime.startsWith(today));
    return { total: orders.length, risk: orders.filter(o => o.risk !== '无风险').length };
  }
  if (project.id !== 'MONITOR-EAST') return project;
  const today = dateText(monitoring.now).slice(0, 10);
  const orders = monitoring.orders.filter(o => o.projectId === project.id && dateText(o.createdAt).slice(0, 10) === today);
  return { total: orders.length, risk: orders.filter(o => o.network?.status === 'unregistered' || monitoring.anomalies.some(a => a.orderId === o.id && a.status === 'active')).length };
});
const emit=defineEmits<{navigate:[]}>();
const isUserMenuOpen=ref(false),featuresOpen=ref(true),limit=ref(5);
const editingConversationId=ref(''),editingConversationTitle=ref('');
const conversationTitleInputRef=ref<HTMLInputElement | HTMLInputElement[] | null>(null);
const currentUserName=computed(()=>localStorage.getItem('iovagent_login_user') || import.meta.env.VITE_APP_DEFAULT_LOGIN_USERNAME || '物流运营员');
const history=computed(()=>store.recentConversations.filter(c=>c.projectId===store.currentProjectId));
const sidebarConversations=computed(()=>history.value.slice(0,limit.value));
const sortedProjects=computed(()=>[...store.projects].sort((a,b)=>Number(b.id===store.defaultProjectId)-Number(a.id===store.defaultProjectId)));
watch(()=>store.currentProjectId,()=>{limit.value=5;editingConversationId.value='';});
const mainNavs=[
  {id:'agent',label:'新对话',icon:strokeIconPaths.plus},
  {id:'skills',label:'数字人技能',icon:strokeIconPaths.zap},
  {id:'knowledgeBase',label:'企业知识库',icon:strokeIconPaths.book},
  {id:'humans',label:'我的数字人',icon:strokeIconPaths.bot},
  {id:'dailyTasks',label:'做任务',icon:strokeIconPaths.file},
] as const;
const projectNavs: { icon: string; id: PageId; label: string }[] = [
  { id: 'orders', label: '运单列表', icon: strokeIconPaths.list },
  { id: 'risk', label: '异常运单列表', icon: strokeIconPaths.shield },
  {id:'historyVehicles',label:'历史车辆位置轨迹',icon:strokeIconPaths.route},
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
    ...projectNavs,
    ...capacityProjectNavs.filter((item) => item.skillIds.some((skillId) => enabledSkillIds.includes(skillId))),
  ];
}


function goNav(page:PageId, query: Record<string, string> = {}) {
  emit('navigate');
  return goPage(page, query);
}
function startNewConversation(){store.startNewConversation();goNav('agent');}
function openConversation(id:string){store.openConversation(id);goNav('agent');}
function switchProject(projectId:string){
  const project=store.projects.find(p=>p.id===projectId);
  if(project){store.switchProject(project);goNav('agent');}
}
function isNavActive(page:PageId){
  if (page === 'historyVehicles' && ['agent-work-query-detail', 'agent-work-history-detail'].includes(String(route.name))) return true;
  if(page==='humans' && route.name==='agent-work-embed-management')return true;
  if(page==='knowledgeBase' && route.name===agentWorkRouteName.knowledgeBaseEmpty)return true;
  return route.name===agentWorkRouteName[page];
}
function startConversationTitleEdit(conversationId: string, title: string) {
  editingConversationId.value = conversationId;
  editingConversationTitle.value = title;
  nextTick(() => {
    const inputRef = Array.isArray(conversationTitleInputRef.value)
      ? conversationTitleInputRef.value[0]
      : conversationTitleInputRef.value;
    inputRef?.focus();
    inputRef?.select();
  });
}

function commitConversationTitleEdit() {
  if (!editingConversationId.value) return;
  store.renameConversation(editingConversationId.value, editingConversationTitle.value);
  editingConversationId.value = '';
  editingConversationTitle.value = '';
}

function cancelConversationTitleEdit() {
  editingConversationId.value = '';
  editingConversationTitle.value = '';
}

async function deleteConversation(conversationId: string, title: string) {
  try {
    await ElMessageBox.confirm(`确定删除对话「${title}」吗？删除后无法继续打开该会话。`, '删除对话', {
      confirmButtonText: '删除',
      cancelButtonText: '取消',
      confirmButtonClass: 'dialog-danger',
      type: 'warning',
    });
  } catch {
    return;
  }
  if(store.deleteConversation(conversationId))ElMessage.success('对话已删除');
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
  <aside class="work-nav flex h-full min-h-0 flex-col overflow-hidden border-r border-[#e7e7e4]">
    <div class="shrink-0 px-4 pt-4 pb-3">
      <div class="flex h-9 items-center gap-2.5">
        <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[#deded9] bg-white text-slate-700">
          <Icon :svg="strokeIconPaths.truck" :size="18" />
        </span>
        <span class="truncate text-sm font-semibold text-slate-950">物流通用智能体</span>
      </div>
    </div>


    <div class="shrink-0 px-3 pb-3">
      <div class="nav-project-heading">
        <label for="workspace-project" class="nav-caption">当前项目</label>
        <div class="flex items-center gap-0.5">
          <button type="button" class="project-action" aria-label="新建项目" title="新建项目" @click="goNav('projectCreate')"><Icon :svg="strokeIconPaths.plus" :size="13" />新建</button>
          <button type="button" class="project-action" :class="{ 'is-active': isNavActive('projects') }" aria-label="项目管理" title="项目管理" @click="goNav('projects')"><Icon :svg="strokeIconPaths.settings" :size="13" />管理</button>
        </div>
      </div>
      <ElSelect id="workspace-project" class="project-switcher" aria-label="切换项目" :model-value="store.currentProjectId" filterable placeholder="选择项目" no-match-text="未找到匹配的项目" no-data-text="暂无项目" popper-class="project-switcher-popper" placement="bottom-start" @change="switchProject">
        <ElOption v-for="p in sortedProjects" :key="p.id" :value="p.id" :label="p.name">
          <div class="project-option"><Icon :svg="strokeIconPaths.folder" :size="14" /><span :title="p.name">{{p.name}}</span><Icon v-if="p.id===store.currentProjectId" :svg="strokeIconPaths.check" :size="14" class="project-option-check" /></div>
        </ElOption>
      </ElSelect>
      <div class="mt-1 flex items-center justify-between gap-2 px-2.5">
        <span class="truncate text-[11px] leading-4 text-slate-500">今日 {{ counts.total }} 单 · {{ counts.risk }} 异常</span>
        <span class="shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-medium leading-3.5" :class="badgeToneClass(projectStatusTone(store.currentProject.status))">{{ store.currentProject.status }}</span>
      </div>
    </div>
    <div class="nav-body flex min-h-0 flex-1 flex-col">
    <nav aria-label="主导航" class="nav-stack mx-3 shrink-0">
      <button v-for="item in mainNavs" :key="item.id" type="button" :aria-label="item.label"
        class="nav-entry nav-primary"
        :aria-current="isNavActive(item.id) && (item.id !== 'agent' || !store.currentConversationId) ? 'page' : undefined"
        @click="item.id === 'agent' ? startNewConversation() : goNav(item.id)">
        <span class="nav-glyph"><Icon :svg="item.icon" :size="16" /></span><span class="nav-label">{{ item.label }}</span><span v-if="item.id==='dailyTasks' && taskNotices.count(store.currentProjectId)" role="status" :aria-label="taskNotices.count(store.currentProjectId)+'个任务完成未读'" class="ml-auto rounded-full bg-red-500 px-1.5 text-xs text-white">{{taskNotices.count(store.currentProjectId)}}</span>
      </button>
    </nav>
    <div class="sidebar-scroll min-h-0 flex-1 overflow-y-auto px-3 pb-4">
      <section class="nav-section">
        <h2 class="nav-caption">最近对话</h2>
        <div class="nav-stack">
          <div
            v-for="conversation in sidebarConversations"
            :key="conversation.id"
            class="group nav-history flex min-h-8 items-center"
            :class="{ 'is-current': store.currentConversationId === conversation.id && isNavActive('agent') }"
          >
            <template v-if="editingConversationId === conversation.id">
              <input
                ref="conversationTitleInputRef"
                v-model="editingConversationTitle"
                type="text"
                maxlength="40"
                class="nav-history-editor min-w-0 flex-1 rounded-md border border-blue-400 bg-white text-slate-900 outline-none ring-2 ring-blue-100"
                aria-label="编辑对话标题"
                @blur="commitConversationTitleEdit"
                @keydown.enter.prevent="commitConversationTitleEdit"
                @keydown.esc.prevent="cancelConversationTitleEdit"
              />
            </template>
            <template v-else>
              <button
                type="button"
                class="nav-history-title flex min-w-0 flex-1 items-center text-left"
                :title="conversation.title"
                :aria-current="store.currentConversationId === conversation.id && isNavActive('agent') ? 'page' : undefined"
                @click="openConversation(conversation.id)"
              >
                <span class="min-w-0 flex-1 truncate">{{ conversation.title }}</span>
              </button>
              <button
                type="button"
                class="conversation-action flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-400 opacity-0 transition hover:bg-[#eeeeeb] hover:text-slate-800 focus:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100"
                :aria-label="`修改对话标题：${conversation.title}`"
                title="修改标题"
                @click="startConversationTitleEdit(conversation.id, conversation.title)"
              >
                <Icon :svg="strokeIconPaths.edit" :size="13" />
              </button>
              <button
                type="button"
                class="conversation-action mr-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-400 opacity-0 transition hover:bg-[#eeeeeb] hover:text-red-600 focus:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100"
                :aria-label="`删除对话：${conversation.title}`"
                title="删除对话"
                @click="deleteConversation(conversation.id, conversation.title)"
              >
                <Icon :svg="strokeIconPaths.trash" :size="13" />
              </button>
            </template>
          </div>

        </div>
      </section>


      <div class="flex gap-3 px-3">
        <button v-if="history.length>limit" class="py-1 text-xs text-slate-600 hover:underline" @click="limit+=10">更多...</button>
        <button v-if="limit>5" class="py-1 text-xs text-slate-600 hover:underline" @click="limit=5">收起</button>
        <p v-if="!history.length" class="py-1 text-xs text-slate-500">暂无对话</p>
      </div>
      <section class="nav-section">
        <button type="button" class="nav-caption nav-disclosure" :aria-expanded="featuresOpen" aria-controls="project-features" @click="featuresOpen = !featuresOpen">
          数字人功能<Icon :svg="strokeIconPaths.chevron" :size="13" :svg-class="featuresOpen ? 'rotate-90' : ''" />
        </button>
        <nav v-if="featuresOpen" id="project-features" aria-label="数字人功能" class="nav-stack">
          <button v-for="item in projectNavsFor(store.currentProject)" :key="item.id" type="button" class="nav-entry nav-secondary"
            :aria-current="isNavActive(item.id) ? 'page' : undefined" @click="goNav(item.id)">
            <Icon :svg="item.icon" :size="16" /><span class="nav-label">{{ item.label }}</span>
          </button>
          <button v-for="r in installed" :key="r.id" type="button" class="nav-entry nav-secondary"
            :aria-current="route.name==='agent-work-installed-human' && route.params.id===r.id ? 'page' : undefined" @click="openInstalled(r.id)">
            <Icon :svg="strokeIconPaths.panels" :size="16"/><span class="nav-label" :title="installedEdition(r)?.design.name">{{installedEdition(r)?.design.name}}</span><small v-if="installedEdition(r)!==r.published" class="nav-badge">预览</small>
          </button>
          <button type="button" class="nav-entry nav-secondary" :aria-current="isNavActive('downloads') ? 'page' : undefined" @click="goNav('downloads')">
            <Icon :svg="strokeIconPaths.download" :size="16"/><span class="nav-label">下载</span>
          </button>
        </nav>
      </section>
    </div>
    </div>
    <div class="relative shrink-0 border-t border-[#e7e7e4] p-3">
      <div
        v-if="isUserMenuOpen"
        class="absolute right-3 bottom-full left-3 z-20 mb-2 overflow-hidden rounded-md border border-[#deded9] bg-white shadow-[0_12px_28px_rgba(15,23,42,0.12)]"
      >
        <button type="button" class="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-slate-700 hover:bg-[#f7f7f5]" @click="logout">
          <Icon :svg="strokeIconPaths.x" :size="15" />
          退出登录
        </button>
      </div>
      <button
        type="button"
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

<style lang="scss" scoped>
.work-nav { --nav-inset:12px; background: #F9F9F9; color: #333432; }
.nav-stack { display:grid; grid-template-columns:minmax(0,1fr); gap:2px; }
.nav-section { padding-top:16px; }
.nav-entry,.nav-history-title,.nav-history-editor { font-size:14px; line-height:20px; font-weight:400; }
.nav-entry { display:flex; width:100%; min-width:0; align-items:center; text-align:left; }
.nav-label { flex:1; min-width:0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.nav-badge { flex:none; font-size:11px; line-height:16px; color:#646863; }
.nav-primary { height:40px; gap:8px; padding:2px; border-radius:20px; }
.nav-glyph { display:grid; place-items:center; flex:none; width:36px; height:36px; background:white; border-radius:50%; }
.nav-secondary { height:34px; gap:12px; border-radius:8px; padding:0 var(--nav-inset); }
.nav-secondary > svg { flex:none; }
.nav-history { border-radius:8px; }
.nav-history-title,.nav-history-editor { height:32px; padding-inline-start:var(--nav-inset); }
.nav-history-editor { padding-inline-start:calc(var(--nav-inset) - 1px); }
.nav-entry:hover,.nav-history:hover,.nav-disclosure:hover { background:#efefed; }
.nav-entry[aria-current="page"],.nav-history.is-current { background:#e8e9e6; color:#20211f; }
.nav-caption { display:flex; align-items:center; height:28px; padding:0 var(--nav-inset); margin-bottom:3px; color:#696c68; font-size:13px; line-height:20px; font-weight:400; }
.nav-project-heading { display:flex; align-items:center; justify-content:space-between; margin-bottom:3px; }
.nav-project-heading .nav-caption { margin-bottom:0; }
.nav-disclosure { width:100%; justify-content:space-between; border-radius:6px; }
.work-nav button:focus-visible { outline:2px solid #4775af; outline-offset:-2px; }
@media (max-height:650px) {
  .nav-body { overflow-y:auto; }
  .sidebar-scroll { flex:none; overflow:visible; }
}
.project-switcher{width:100%}.project-switcher :deep(.el-select__wrapper){min-height:36px;padding:6px 12px;border-radius:6px;background:white;box-shadow:0 0 0 1px #b9c2cd inset}.project-switcher :deep(.el-select__selected-item){font-size:14px;color:#172b4d}.project-switcher :deep(.el-select__wrapper.is-focused){box-shadow:0 0 0 1px #245dba inset}.project-option{display:flex;align-items:center;gap:9px;min-width:0}.project-option>span{flex:1;min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}.project-option-check{color:#245dba;flex-shrink:0}:global(.project-switcher-popper){max-width:calc(100vw - 24px);border-radius:6px!important}:global(.project-switcher-popper .el-select-dropdown__wrap){max-height:300px}:global(.project-switcher-popper .el-select-dropdown__item){height:36px;line-height:36px;padding:0 12px;font-size:14px}:global(.project-switcher-popper .el-select-dropdown__item.is-selected){color:#172b4d;background:#edf4ff;font-weight:500}
.project-action { display: inline-flex; height: 28px; align-items: center; gap: 4px; padding: 0 8px; border-radius: 6px; font-size: 12px; color: #64748b; }
.project-action:hover, .project-action.is-active { background: white; color: #0f172a; }
@media (hover: none) {
  .conversation-action {
    opacity: 1;
  }
}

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
