<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { ElMessage, ElMessageBox } from 'element-plus';
import { Icon } from '@packages/icon';
import AppDialog from '@/components/AppDialog.vue';
import { chatResource, prepareEmbedCredentials, useEmbedSystems, type EmbedSystem } from '@/pinia/embedSystems';
import WorkspaceHeadingIcon from '../AgentWork/component/workspaceHeadingIcon.vue';
import { strokeIconPaths as icons } from '../AgentWork/strokeIconPaths';
import { workspaceUser } from '../AgentWork/projectWorkspace';
import { useMyHumans } from './access';
import { timeLabel } from './model';
import EmbedCodeDialog from './EmbedCodeDialog.vue';
import EmbedVerification from './EmbedVerification.vue';
import './studio.css';
const { work, store, customer, chat } = useMyHumans(), access = useEmbedSystems(), router = useRouter();
const pid = computed(() => work.currentProjectId), cid = computed(() => customer.value.cid);
const rows = computed(() => Object.values(access.systems).filter(s => s.cid === cid.value && s.projectId === pid.value && s.owner === workspaceUser()));
const resources = computed(() => [
  ...(chat.value ? [{ id: chatResource, name: '项目聊天' }] : []),
  ...store.list.filter(r => r.cid === cid.value && !r.offlineAt && r.published?.design.projectId === pid.value)
    .map(r => ({ id: r.id, name: r.published!.design.name })),
]);
type Mode = '' | 'create' | 'edit' | 'secret' | 'verify' | 'pick' | 'code';
const mode = ref<Mode>(''), selected = ref(''), name = ref(''), picked = ref('');
const draft = ref<Awaited<ReturnType<typeof prepareEmbedCredentials>>>();
const rotatedSecret = ref(''), revealed = computed(() => draft.value?.secret || rotatedSecret.value);
const secretField = ref<HTMLInputElement>(), error = ref('');
const current = computed(() => rows.value.find(s => s.id === selected.value));
let generation = 0;
function close() { generation++; mode.value = ''; selected.value = ''; draft.value = undefined; rotatedSecret.value = ''; error.value = ''; }
watch([cid, pid], close);
watch(current, (s, previous) => { if (!s && previous && selected.value === previous.id) close(); });
onBeforeUnmount(close);
function open(action: Mode, s?: EmbedSystem) {
  close(); selected.value = s?.id || ''; mode.value = action; name.value = s?.name || '';
  picked.value = resources.value[0]?.id || '';
  if (action === 'pick' && resources.value.length === 1) mode.value = 'code';
}
async function openCreate() {
  open('create');
  const run = generation;
  try {
    const credentials = await prepareEmbedCredentials();
    if (run === generation) draft.value = credentials;
  } catch (e) { if (run === generation) error.value = (e as Error).message; }
}
function submit() {
  if (!chat.value) return;
  error.value = '';
  try {
    if (mode.value === 'edit' && current.value) {
      access.configure(current.value.id, cid.value, pid.value, name.value); close(); ElMessage.success('配置已保存');
    } else if (mode.value === 'create' && draft.value) {
      access.create(cid.value, chat.value, name.value, draft.value); close(); ElMessage.success('接入系统已创建');
    }
  } catch (e) { error.value = (e as Error).message; }
}
async function confirmAction(s: EmbedSystem, action: 'rotate' | 'status' | 'delete') {
  const run = generation;
  const title = action === 'delete' ? '删除接入系统' : action === 'rotate' ? '更换密钥' : s.enabled ? '停用接入系统' : '启用接入系统';
  const description = action === 'delete' ? '删除后无法恢复。此系统的 App ID、密钥和嵌入代码将永久失效。项目聊天、已发布功能和其他接入系统不受影响。'
    : action === 'rotate' ? '旧密钥及现有访问会话将失效，请同步更新客户系统。'
    : s.enabled ? '已有访问会话将失效，其他接入系统和项目内预览不受影响。' : '恢复接入后，员工需要重新验证才能访问。';
  try { await ElMessageBox.confirm(s.name + '：' + description, title, { confirmButtonText: '确认' + title.slice(0,2), cancelButtonText: '取消', type: 'warning', autofocus: action !== 'delete' }); }
  catch { return; }
  if (run !== generation) return;
  try {
    if (action === 'delete') {
      access.deleteDisabled(s.id, cid.value, pid.value); close(); ElMessage.success('接入系统已删除');
    } else if (action === 'rotate') {
      const secret = await access.rotate(s.id, cid.value, pid.value);
      if (run !== generation) return;
      open('secret', s); rotatedSecret.value = secret;
    } else { access.setEnabled(s.id, cid.value, pid.value, !s.enabled); close(); ElMessage.success(s.enabled ? '接入系统已停用' : '接入系统已启用'); }
  } catch (e) { ElMessage.error((e as Error).message); }
}
async function copySecret() {
  try { await navigator.clipboard.writeText(revealed.value); ElMessage.success('密钥已复制'); }
  catch { secretField.value?.select(); ElMessage.info('请手动复制已选中的密钥。'); }
}
</script>
<template><div class="dh-page">
  <header class="dh-header"><WorkspaceHeadingIcon :svg="icons.shield"/><h1>嵌入管理</h1><span class="dh-muted dh-truncate">{{chat?.projectName}}</span><div class="dh-spacer"></div>
    <button class="dh-btn" @click="router.push({name:'agent-work-humans'})">返回我的数字人</button></header>
  <section class="dh-library"><header class="dh-library-head"><h2>接入系统 <small>{{rows.length}}</small></h2>
    <button class="dh-btn primary" :disabled="!chat" @click="openCreate"><Icon :svg="icons.plus" :size="14"/>添加接入系统</button></header>
    <div v-if="!rows.length" class="dh-first dh-access-empty"><Icon :svg="icons.shield" :size="28"/><h3>尚无接入系统</h3><p>添加企业系统后，可凭密钥接入本项目的聊天和已发布功能。</p></div>
    <div v-else class="dh-table-wrap"><table class="dh-table"><thead><tr><th>接入系统 / App ID</th><th>状态</th><th>最近成功访问</th><th>操作</th></tr></thead>
      <tbody><tr v-for="s in rows" :key="s.id"><td><strong>{{s.name}}</strong><small>{{s.id}}</small></td>
        <td><span class="dh-status" :data-state="s.enabled&&s.lastUsed?'已发布':''">{{!s.enabled?'已停用':s.lastUsed?'已启用':'未接入'}}</span></td>
        <td>{{s.lastUsed?timeLabel(s.lastUsed):'尚无'}}</td><td>
          <button class="dh-link" @click="open('edit',s)">配置</button>
          <button class="dh-link" :disabled="!s.enabled" @click="open('verify',s)">验证接入</button>
          <button class="dh-link" :disabled="!s.enabled||!resources.length" @click="open('pick',s)">嵌入代码</button>
          <button class="dh-link" @click="confirmAction(s,'status')">{{s.enabled?'停用':'启用'}}</button>
          <button v-if="!s.enabled" class="dh-link dh-delete" @click="confirmAction(s,'delete')"><Icon :svg="icons.trash" :size="13"/>删除</button>
        </td></tr></tbody></table></div>
  </section>
  <AppDialog v-if="mode==='create'||mode==='edit'||mode==='secret'" :model-value="true" :title="mode==='create'?'添加接入系统':mode==='edit'?'配置接入系统':'接入凭证'" @update:model-value="close">
    <form id="embed-system-form" class="dh-access-form" @submit.prevent="submit">
      <label v-if="mode!=='secret'"><span>系统名称 <span class="dh-muted">（必填）</span></span><input v-model="name" maxlength="50" placeholder="例如：运输管理 TMS" required/></label>
      <template v-if="mode==='create'||mode==='secret'">
        <label>App ID<input readonly :value="draft?.id || selected" spellcheck="false"/></label>
        <label>App Secret<input ref="secretField" readonly :value="revealed" autocomplete="off" spellcheck="false"/></label>
        <p class="dh-muted">{{mode==='create'?'创建后凭证生效，取消则作废。':''}}请在关闭前保存密钥，之后不可查看。</p>
      </template>
      <div v-if="current && mode==='edit'" class="dh-credential-row"><span>App ID <code>{{current.id}}</code></span><button type="button" class="dh-btn" @click="confirmAction(current,'rotate')">更换密钥</button></div>
      <p v-if="error" role="alert" class="dh-access-error">{{error}}</p>
    </form>
    <template #footer><div class="dh-dialog-actions"><button v-if="mode!=='secret'" class="dh-btn" @click="close">取消</button>
      <button v-if="revealed" class="dh-btn" @click="copySecret">复制密钥</button>
      <button v-if="mode==='secret'" class="dh-btn primary" @click="close">完成</button>
      <button v-else type="submit" form="embed-system-form" class="dh-btn primary" :disabled="!name.trim()||(mode==='create'&&!draft)">{{mode==='create'?'创建':'保存配置'}}</button></div></template>
  </AppDialog>
  <AppDialog v-if="mode==='pick'" :model-value="true" title="选择嵌入功能" @update:model-value="close">
    <div class="dh-access-form"><label>嵌入功能<select v-model="picked"><option v-for="r in resources" :key="r.id" :value="r.id">{{r.name}}</option></select></label></div>
    <template #footer><div class="dh-dialog-actions"><button class="dh-btn" @click="close">取消</button><button class="dh-btn primary" @click="mode='code'">查看代码</button></div></template>
  </AppDialog>
  <EmbedCodeDialog v-if="mode==='code'&&current" :resource="picked" :project-id="pid" :app-id="current.id" @close="close"/>
  <EmbedVerification v-if="mode==='verify'&&current" :system="current" :resources="resources" @close="close"/>
</div></template>
