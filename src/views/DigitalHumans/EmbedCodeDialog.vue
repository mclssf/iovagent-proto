<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import AppDialog from '@/components/AppDialog.vue';
import { chatResource, useEmbedSystems } from '@/pinia/embedSystems';
import { workspaceUser } from '../AgentWork/projectWorkspace';
import { useMyHumans } from './access';
import { embedSnippet } from './embed';
const props = defineProps<{ resource: string; projectId: string; appId?: string }>();
const emit = defineEmits<{ close: [] }>();
const { work, customer } = useMyHumans(), access = useEmbedSystems(), router = useRouter();
const selected = ref(''), field = ref<HTMLTextAreaElement>();
const choices = computed(() => Object.values(access.systems).filter(s => s.enabled && s.cid === customer.value.cid &&
  s.projectId === props.projectId && s.owner === workspaceUser() && access.design(s, props.resource)));
watch([choices, () => props.appId, () => props.resource], () => {
  if (!choices.value.some(s => s.id === selected.value)) selected.value = choices.value.find(s => s.id === props.appId)?.id || choices.value[0]?.id || '';
}, { immediate: true });
const code = computed(() => {
  const s = choices.value.find(s => s.id === selected.value);
  return s ? embedSnippet(router, s, props.resource) : '';
});
async function copy() {
  try { await navigator.clipboard.writeText(code.value); ElMessage.success('iframe 嵌入代码已复制'); }
  catch { field.value?.focus(); field.value?.select(); ElMessage.info('请手动复制已选中的代码。'); }
}
function manage() {
  const p = work.projects.find(p => p.id === props.projectId);
  emit('close');
  if (p && work.currentProjectId !== p.id) work.switchProject(p);
  router.push({ name: 'agent-work-embed-management' });
}
</script>
<template>
  <AppDialog :model-value="true" title="iframe 嵌入代码" width="620px" @update:model-value="emit('close')">
    <div v-if="code" class="dh-access-form">
      <label>接入系统<select v-model="selected"><option v-for="s in choices" :key="s.id" :value="s.id">{{s.name}}</option></select></label>
      <textarea ref="field" readonly class="dh-code" aria-label="iframe 嵌入代码" :value="code" spellcheck="false"/>
      <details><summary>接入说明</summary><p>将代码放入客户系统。{{resource===chatResource?'项目聊天以悬浮窗口打开。':'功能页面在当前位置打开。'}}嵌入代码不含密钥，单独打开不会显示业务数据。</p>
        <p>客户系统应先确认员工访问权限。宿主页收到所嵌入窗口的 <code>iov-human:ready</code> 后，核对窗口和来源，将一次性访问票据以 <code>{ type: 'iov-human:authorize', ticket }</code> 发给该 iframe，目标为其确切来源。可在“验证接入”中联调。</p></details>
    </div>
    <p v-else>暂无可用的嵌入代码。请确认项目有已启用的接入系统，且所选功能仍可用。</p>
    <template #footer><div class="dh-dialog-actions"><button class="dh-btn" @click="emit('close')">关闭</button><button v-if="code" class="dh-btn primary" @click="copy">复制</button><button v-else class="dh-btn primary" @click="manage">前往嵌入管理</button></div></template>
  </AppDialog>
</template>
