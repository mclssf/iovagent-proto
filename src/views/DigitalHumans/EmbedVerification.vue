<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import AppDialog from '@/components/AppDialog.vue';
import { chatResource, useEmbedSystems, type EmbedSystem } from '@/pinia/embedSystems';
import { embedUrl } from './embed';
const props = defineProps<{ system: EmbedSystem; resources: { id: string; name: string }[] }>();
const emit = defineEmits<{ close: [] }>();
const access = useEmbedSystems(), router = useRouter();
const choice = ref(props.resources[0]?.id || chatResource);
const secret = ref(''), frame = ref<HTMLIFrameElement>(), url = ref(''), error = ref(''), success = ref(false), busy = ref(false);
let token = '', request = 0, timer: ReturnType<typeof setTimeout> | undefined;
function reset() { request++; clearTimeout(timer); token = ''; url.value = ''; success.value = false; error.value = ''; busy.value = false; }
watch(choice, reset);
watch(() => props.system.revision, () => { reset(); error.value = '访问授权已失效。'; });
async function verify() {
  reset(); const current = request; busy.value = true;
  try {
    const ticket = await access.issue(props.system.id, secret.value, choice.value);
    if (current !== request) return;
    token = ticket; secret.value = ''; url.value = embedUrl(router, props.system, choice.value);
    timer = setTimeout(() => { reset(); error.value = '连接超时，请重新验证。'; }, 12_000);
  } catch (e) { if (current === request) { error.value = (e as Error).message; busy.value = false; } }
}
function receive(e: MessageEvent) {
  if (!frame.value || e.source !== frame.value.contentWindow || e.origin !== location.origin ||
      e.data?.app !== props.system.id || e.data.resource !== choice.value) return;
  if (e.data.type === 'iov-human:ready' && token) {
    frame.value.contentWindow?.postMessage({ type: 'iov-human:authorize', ticket: token }, location.origin);
    token = '';
  } else if (e.data.type === 'iov-human:verified') {
    clearTimeout(timer); busy.value = false; success.value = e.data.ok === true;
    if (!success.value) { error.value = '访问票据验证失败，请重新验证。'; url.value = ''; }
  }
}
const allowed = computed(() => props.system.enabled && !!access.design(props.system, choice.value));
watch(allowed, yes => { if (!yes && (url.value || success.value)) { reset(); error.value = '访问授权已失效。'; } });
onMounted(() => window.addEventListener('message', receive));
onBeforeUnmount(() => { reset(); window.removeEventListener('message', receive); });
</script>
<template><AppDialog :model-value="true" title="验证接入" width="620px" @update:model-value="emit('close')">
  <form class="dh-access-form" @submit.prevent="verify">
    <p class="dh-muted">{{system.name}} · {{system.id}}</p>
    <label>验证功能<select v-model="choice"><option v-for="r in resources" :key="r.id" :value="r.id">{{r.name}}</option></select></label>
    <label>App Secret<input v-model.trim="secret" type="password" autocomplete="off" placeholder="输入接入系统密钥" maxlength="160"/></label>
    <button type="submit" class="dh-btn primary" :disabled="busy || !secret || !system.enabled">{{busy?'正在验证…':'验证身份'}}</button>
    <p v-if="error" class="dh-access-error" role="alert">{{error}}</p>
    <p v-if="success" class="dh-access-ok" role="status">验证通过 · 已打开项目功能</p>
    <iframe v-if="url" ref="frame" class="dh-verify-frame" :src="url" title="项目功能预览"/>
  </form>
  <template #footer><button class="dh-btn" @click="emit('close')">关闭</button></template>
</AppDialog></template>
