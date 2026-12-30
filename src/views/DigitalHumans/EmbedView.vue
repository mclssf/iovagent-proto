<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { chatResource, useEmbedSystems } from '@/pinia/embedSystems';
import HumanWidget from './HumanWidget.vue';
import Experience from './Experience.vue';
const route = useRoute(), access = useEmbedSystems();
const app = computed(() => String(route.query.app || ''));
const isChat = computed(() => route.name === 'project-chat-embed');
const resource = computed(() => isChat.value ? chatResource : String(route.params.id));
const system = computed(() => access.systems[app.value]);
const validRoute = computed(() => !route.hash && !!app.value && (!isChat.value ||
  (system.value?.cid === route.params.cid && system.value?.projectId === route.params.id)));
const revision = ref<number>(), error = ref(''), sequence = ref(0);
const design = computed(() => {
  const s = system.value;
  return validRoute.value && s?.enabled && s.revision === revision.value
    ? access.design(s, resource.value) : undefined;
});
const notice = computed(() => !app.value || route.hash ? '请从嵌入管理获取新的接入代码。'
  : error.value || (revision.value ? '访问授权已失效，请联系系统管理员。' : '等待客户系统验证身份'));
let timeout: ReturnType<typeof setTimeout> | undefined;
function notify(type: string, fields: Record<string, unknown> = {}) {
  // The readiness/resize messages contain no credential or business data.
  if (parent !== window) parent.postMessage({ type, app: app.value, resource: resource.value, ...fields }, '*');
}
async function authenticate(e: MessageEvent) {
  if (parent === window || e.source !== parent || e.data?.type !== 'iov-human:authorize' ||
      typeof e.data.ticket !== 'string' || !validRoute.value) return;
  const request = ++sequence.value;
  try {
    const version = await access.redeem(app.value, resource.value, e.data.ticket);
    if (request !== sequence.value) return;
    revision.value = version; error.value = '';
    clearTimeout(timeout);
    timeout = setTimeout(() => { revision.value = undefined; error.value = '访问已到期，请重新验证。'; }, 15 * 60_000);
    notify('iov-human:verified', { ok: true });
  } catch {
    if (request !== sequence.value) return;
    revision.value = undefined; error.value = '身份验证未通过，请重新获取访问票据。';
    notify('iov-human:verified', { ok: false });
  }
}
function reset() {
  sequence.value++; revision.value = undefined; error.value = ''; clearTimeout(timeout);
  if (app.value && !route.hash) notify('iov-human:ready');
}
watch(() => route.fullPath, reset);
watch(design, (value, previous) => {
  if (value || !previous) return;
  if (revision.value) { revision.value = undefined; error.value = '访问授权已失效，请联系系统管理员。'; }
  notify('iov-human:size', { open: false });
});
onMounted(() => { window.addEventListener('message', authenticate); reset(); });
onBeforeUnmount(() => { sequence.value++; clearTimeout(timeout); window.removeEventListener('message', authenticate); });
</script>
<template><main class="dh-embed">
  <HumanWidget v-if="design && isChat" :design="design" @resize="open => notify('iov-human:size', { open })"/>
  <Experience v-else-if="design" :design="design" embedded/>
  <p v-else class="dh-unavailable" role="status">{{notice}}</p>
</main></template>
<style>
html:has(.dh-embed),body:has(.dh-embed){min-width:0;background:transparent;overflow:hidden}
.dh-embed{position:relative;width:100%;height:100dvh;background:transparent}
.dh-embed>.dh-experience{height:100%;border:0;border-radius:0}
.dh-unavailable{font:13px/1.5 system-ui;color:#475569;padding:8px}
</style>
