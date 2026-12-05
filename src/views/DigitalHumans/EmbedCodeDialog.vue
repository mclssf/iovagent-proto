<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import AppDialog from '@/components/AppDialog.vue';
import { chatResource, rememberProjectChat, useEmbedSystems } from '@/pinia/embedSystems';
import { online, versionLabel } from './model';
import { useMyHumans } from './access';
import { embedSnippet, pageUrl } from './embed';
const props = defineProps<{ resource: string; projectId: string }>();
const emit = defineEmits<{ close: [] }>();
const { work, customer, store, chat } = useMyHumans(), access = useEmbedSystems(), router = useRouter();
const mode=ref<'iframe'|'js'>('iframe');
const release=computed(()=>{const r=store.records[props.resource];return r&&online(r)});
const ready=computed(()=>props.resource===chatResource||!!release.value);
const url=computed(()=>pageUrl(router,customer.value.cid,props.projectId,props.resource));
const selected = ref(''), field = ref<HTMLTextAreaElement>();
watch([chat, () => props.resource, () => props.projectId], ([design, resource, project]) => {
  if (resource === chatResource && design?.projectId === project) rememberProjectChat(customer.value.cid, design);
}, {immediate:true});
const choices = computed(() => Object.values(access.systems).filter(s => s.enabled && s.cid === customer.value.cid &&
  access.design(s, props.resource, props.projectId)));
watch([choices, () => props.resource], () => {
  if (!choices.value.some(s => s.id === selected.value)) selected.value = choices.value[0]?.id || '';
}, { immediate: true });
const code = computed(() => {
  const s = choices.value.find(s => s.id === selected.value);
  return s ? embedSnippet(router, s, props.resource,props.projectId,mode.value) : '';
});
async function copy() {
  try { await navigator.clipboard.writeText(code.value); ElMessage.success('嵌入代码已复制'); }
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
  <AppDialog :model-value="true" title="嵌入数字人" width="680px" @update:model-value="emit('close')">
    <div v-if="ready" class="dh-access-form">
      <p>{{release?.design.name||'项目聊天'}} · {{release?.design.projectName||work.currentProject.name}} · {{release?'正式版 '+versionLabel(release.version):'项目内置'}}</p>
      <label v-if="resource!==chatResource">页面 ID<input readonly :value="resource"/></label>
      <label>嵌入 URL<input readonly :value="url" @focus="($event.target as HTMLInputElement).select()"/></label>
      <template v-if="code">
      <label>接入系统<select v-model="selected"><option v-for="s in choices" :key="s.id" :value="s.id">{{s.name}}</option></select></label>
      <label>嵌入方式<select v-model="mode"><option value="iframe">iframe</option><option value="js">JS API</option></select></label>
      <textarea ref="field" readonly class="dh-code" aria-label="嵌入代码" :value="code" spellcheck="false"/>
      </template>
      <p v-else class="dh-muted">尚无可用接入系统。项目内使用无需凭证，要嵌入客户系统时再登记。</p>
    </div>
    <p v-else>当前没有可接入的正式版本。</p>
    <template #footer><div class="dh-dialog-actions"><button class="dh-btn" @click="emit('close')">关闭</button><button v-if="code" class="dh-btn primary" @click="copy">复制嵌入代码</button><button v-else-if="ready" class="dh-btn primary" @click="manage">管理接入系统</button></div></template>
  </AppDialog>
</template>
