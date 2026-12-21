<script lang="ts" setup>
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { agentWorkData } from '@/pinia/agentWork';
import { describeProject, useTransportV2 } from '@/pinia/transportV2';
import type { ProjectOverviewVersion } from '@/views/AgentWork/interface';
import ProjectCreate from '@/views/AgentWork/views/projectCreate.view.vue';
import RuleAssistant from '@/views/Phase1/RuleAssistant.vue';import {usePhase1} from '@/pinia/phase1';import type {RuleProposal} from '@/views/Phase1/ruleLanguage';
import PolicyEditor from './PolicyEditor.vue';

const route = useRoute();
const router = useRouter();
const work = agentWorkData();
const transport = useTransportV2();const monitoring=usePhase1();
function applyMonitorProposal(proposal:RuleProposal){if(!project.value)return;if(monitoring.saveConfig(project.value.id,proposal.config,proposal.config.version)){if(proposal.name)work.renameProject(project.value.id,proposal.name);feedback.value='已保存项目配置与任务规则';}else feedback.value=monitoring.error;}
const tabs = ['项目概览', '技能', '项目配置'] as const;
type DetailTab = (typeof tabs)[number];
function tabFromQuery(value: unknown): DetailTab {
  const tab = Array.isArray(value) ? value[0] : value;
  if (tab === 'config' || tab === '项目配置') return '项目配置';
  if (tab === 'skills' || tab === '技能') return '技能';
  return '项目概览';
}
const tab = ref<DetailTab>(tabFromQuery(route.query.tab));
const text = ref('');
const feedback = ref('');
const selectedVersion = ref(0);const historyOpen=ref(false);const historyBase=ref(0);
function openHistory(){historyBase.value=transport.effective(project.value!.id).version;selectedVersion.value=versions.value.filter(v=>v.version!==latestVersion.value).at(-1)?.version||0;historyOpen.value=true;}
function applyHistory(){if(project.value&&transport.applyOverviewVersion(project.value.id,selectedVersion.value,historyBase.value)){feedback.value='已应用历史配置并生成新版本。';historyOpen.value=false;}else feedback.value=transport.error;}
const nameDraft = ref('');
const project = computed(() => work.projects.find(p => p.id === (route.query.projectId || work.currentProjectId)));
const versions = computed<ProjectOverviewVersion[]>(() => {
  if (!project.value) return [];
  const saved = transport.projectOverviews[project.value.id];
  if (saved?.length) return saved;
  const policy = transport.effective(project.value.id);
  return [{ version: policy.version, policy, description: describeProject(policy), source: '初始版本', summary: '按当前项目配置生成概览', savedAt: '' }];
});
const viewing = computed(() => versions.value.find(item => item.version === selectedVersion.value) || versions.value.at(-1));
const latestVersion = computed(() => versions.value.at(-1)?.version || 1);
const pending = computed(() => transport.configProposals.find(item => item.scope === '项目' && item.targetId === project.value?.id && item.status === '待确认'));
const nameLength = computed(() => Array.from(nameDraft.value).length);
watch(versions, (list) => {
  if (!list.some(item => item.version === selectedVersion.value)) selectedVersion.value = list.at(-1)?.version || 1;
}, { immediate: true });
watch(() => route.query.tab, (value) => { tab.value = tabFromQuery(value); });
watch(project, (item) => { nameDraft.value = item?.name ?? ''; }, { immediate: true });
function selectTab(item: DetailTab) {
  tab.value = item;
  const queryTab = item === '项目配置' ? 'config' : item === '技能' ? 'skills' : undefined;
  router.replace({ path: '/index/projects/detail', query: { ...route.query, projectId: project.value?.id, tab: queryTab } });
}
function saveName() {
  if (!project.value) return;
  const name = Array.from(nameDraft.value).slice(0, 20).join('').trim();
  nameDraft.value = name || project.value.name;
  if (!name || name === project.value.name) return;
  work.renameProject(project.value.id, name);
}
function parse() {
  if (!project.value || !text.value.trim()) return;
  if (text.value.includes('客户默认')) { feedback.value = '这里只调整当前项目。客户默认模板请到客户知识库修改。'; return; }
  const utterance = text.value.includes('项目') ? text.value : `当前项目${text.value}`;
  feedback.value = transport.proposeConfig(utterance, project.value.id);
}
function confirm() {
  if (!pending.value) return;
  const ok = transport.confirmConfig(pending.value.id);
  feedback.value = ok ? '已确认。概览描述和项目配置已更新到新版本。' : transport.error || '未保存';
  if (ok) text.value = '';
}
</script>
<template>
  <div class="project-detail" :class="{ 'is-skills': tab === '技能' }">
    <div class="v2-page">
      <header>
        <h1>项目详情 · {{ project?.name || '项目不存在' }}</h1>
        <button @click="router.push('/index/projects')">返回项目管理</button>
      </header>
      <template v-if="project">
        <nav>
          <button v-for="item in tabs" :key="item" :class="{ active: tab === item }" @click="selectTab(item)">{{ item }}</button>
        </nav>
        <section v-if="tab === '项目概览'">
          <h2>项目概览</h2>
          <label class="overview-name">项目名称
            <input :value="nameDraft" maxlength="20" aria-label="项目名称" @input="nameDraft = ($event.target as HTMLInputElement).value" @change="saveName" />
            <small>{{ nameLength }}/20</small>
          </label>
          <div class="section-head"><p>当前版本 {{ latestVersion }}</p><button @click="openHistory">查看历史版本</button></div>
          <article class="overview-copy"><p>项目名称：{{project.name}}。</p><p>{{describeProject(transport.effective(project.id))}}</p><small>{{versions.at(-1)?.summary}}</small></article>
          <div v-if="historyOpen" class="v2-overlay"><section class="v2-dialog" role="dialog" aria-modal="true" aria-label="历史版本"><header><h2>历史版本</h2><button @click="historyOpen=false">关闭</button></header><label>选择版本<select v-model.number="selectedVersion" aria-label="选择历史版本"><option v-for="item in versions.filter(v=>v.version!==latestVersion)" :key="item.version" :value="item.version">版本 {{item.version}} · {{item.source}} · {{item.savedAt}}</option></select></label><template v-if="viewing&&selectedVersion"><h3>版本 {{viewing.version}}</h3><p>{{viewing.description}}</p><small>{{viewing.summary}}</small><p v-if="!viewing.policy">此记录只有历史描述，未保存完整配置，暂不能应用。</p><p>应用后生成新版本，历史研判记录和既有监听截止时间保留。</p><button :disabled="!viewing.policy" @click="applyHistory">应用此版本</button></template><p v-else>暂无历史版本。保存配置后可在这里查看并应用。</p></section></div>
          <RuleAssistant :config="monitoring.config(project.id)" @confirm="applyMonitorProposal"/><form class="overview-adjust" @submit.prevent="parse">
            <label>用自然语言调整<textarea v-model="text" rows="3" placeholder="例如：最长监听调整为48小时，关闭装货节点超时"></textarea></label>
            <button type="submit" :disabled="!text.trim()">解析调整</button>
          </form>
          <p role="status">{{ feedback }}</p>
          <p v-if="transport.error" role="alert">{{ transport.error }}</p>
          <article v-if="pending" class="v2-row">
            <h2>调整内容</h2>
            <p>{{ pending.summary }}</p>
            <h2>确认后的概览 · 版本 {{ pending.baseVersion + 1 }}</h2>
            <p>项目名称：{{ project.name }}。</p>
            <p>{{ describeProject(pending.draft) }}</p>
            <small>基于版本 {{ pending.baseVersion }}。确认后同时更新概览描述和项目配置；取消不改变当前版本。</small>
            <button @click="confirm">确认调整</button>
            <button @click="pending.status = '已取消'">取消</button>
          </article>
        </section>
        <PolicyEditor v-if="tab === '项目配置'" :key="`${project.id}-${latestVersion}`" :project-id="project.id" customer-side />
      </template>
      <p v-else>请返回项目管理选择有效项目。</p>
    </div>
    <ProjectCreate v-if="project && tab === '技能'" :key="project.id" :project-id="project.id" embedded />
  </div>
</template>
<style src="./transport.css"></style>
<style>
.project-detail { height: 100%; min-height: 0; }
.project-detail.is-skills { display: flex; flex-direction: column; }
.project-detail.is-skills .v2-page { height: auto; overflow: visible; flex: 0 0 auto; padding-bottom: 0; }
.project-detail.is-skills .project-create-page { flex: 1; min-height: 0; }
.overview-name { display: flex; align-items: center; gap: 8px; max-width: 520px; }
.overview-name input { flex: 1; margin-left: 0; }
.overview-name small { margin: 0; }
</style>
