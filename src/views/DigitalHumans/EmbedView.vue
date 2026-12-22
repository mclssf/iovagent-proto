<script setup lang="ts">
import { computed, nextTick, onErrorCaptured, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { chatPageId, chatResource, useEmbedSystems } from '@/pinia/embedSystems';
import type { Design } from './model';
import { useDigitalHumans } from '@/pinia/digitalHumans';
import HumanWidget from './HumanWidget.vue';
import Experience from './Experience.vue';
import DeployedPage from './DeployedPage.vue';
const route = useRoute(), access = useEmbedSystems();
const humans=useDigitalHumans();
const claimedApp = ref('');
const app = computed(() => String(route.query.app || claimedApp.value));
const isChat = computed(() => route.name === 'project-chat-embed');
const chatProjects=ref<Design[]>([]);
const chatProject = computed(() => isChat.value && route.params.id ? String(route.params.id) : undefined);
const resource = computed(() => isChat.value ? (chatProject.value?chatResource:chatPageId(String(route.params.cid))) : String(route.params.id));
const system = computed(() => access.systems[app.value]);
const validRoute = computed(() => !route.hash && !!app.value && (!isChat.value ||
  system.value?.cid === route.params.cid));
const revision = ref<number>(), error = ref(''), sequence = ref(0);
const design = computed(() => {
  const s = system.value;
  if(!validRoute.value || !s?.enabled || s.revision !== revision.value)return;
  return isChat.value ? chatProjects.value[0] : access.design(s,resource.value);
});
const offline=computed(()=>!isChat.value && !!humans.records[resource.value]?.offlineAt);
const release=computed(()=>!isChat.value&&design.value?humans.records[resource.value]?.published:undefined);
const notice = computed(() => route.hash || (!app.value&&parent===window) ? '请从客户系统进入，单独打开页面地址不能访问业务数据。'
  : error.value || (revision.value ? '访问授权已失效，请从客户系统重新进入。' : '等待客户系统验证身份'));
let timeout: ReturnType<typeof setTimeout> | undefined;
function notify(type: string, fields: Record<string, unknown> = {}) {
  // The readiness/resize messages contain no credential or business data.
  if (parent !== window) parent.postMessage({ type, app: app.value, resource: resource.value, ...fields }, '*');
}
let rendering = false;
onErrorCaptured(() => {
  if (!rendering) return;
  rendering = false;
  error.value = '页面内容加载失败。'; revision.value = undefined;
  notify('iov-human:load-failed');
  return false;
});
async function authenticate(e: MessageEvent) {
  if(parent===window || e.source!==parent)return;
  if(e.data?.type==='iov-human:unavailable'){
    sequence.value++;revision.value=undefined;clearTimeout(timeout);
    error.value=e.data.reason==='offline'?'功能已下线。':e.data.reason==='expired'?'访问已到期，请重新登录客户系统。':'当前员工没有页面访问权限。';
    return;
  }
  if (e.data?.type !== 'iov-human:authorize' ||
      typeof e.data.ticket !== 'string' || route.hash) return;
  if(!route.query.app && !claimedApp.value && typeof e.data.app==='string')claimedApp.value=e.data.app;
  if(!validRoute.value){notify('iov-human:verified',{ok:false});return;}
  const request = ++sequence.value;
  try {
    const version = await access.redeem(app.value, resource.value, e.data.ticket, chatProject.value);
    if (request !== sequence.value) return;
    rendering = true;
    chatProjects.value=version.chats;
    revision.value = version.revision; error.value = '';
    clearTimeout(timeout);
    timeout = setTimeout(() => { revision.value = undefined; error.value = '访问已到期，请重新验证。'; notify('iov-human:expired'); }, 15 * 60_000);
    notify('iov-human:verified', { ok: true });
    await nextTick();
    if (request !== sequence.value || !rendering) return;
    const loaded = !!design.value;
    rendering = false;
    if(!loaded || !release.value?.deploymentUrl)notify(loaded ? 'iov-human:loaded' : 'iov-human:load-failed');
  } catch {
    if (request !== sequence.value) return;
    revision.value = undefined; error.value = offline.value?'功能已下线。':'身份验证未通过，请重新获取访问票据。';
    notify('iov-human:verified', { ok: false, reason:offline.value?'offline':'denied' });
  }
}
function reset() {
  rendering = false; sequence.value++; revision.value = undefined; error.value = ''; claimedApp.value='';clearTimeout(timeout);
  if (!route.hash) notify('iov-human:ready');
}
watch(() => route.fullPath, reset);
watch(design, (value, previous) => {
  if (value || !previous) return;
  if (revision.value) { revision.value = undefined; error.value = humans.records[resource.value]?.offlineAt?'功能已下线。':'访问授权已失效，请从客户系统重新进入。';notify('iov-human:verified',{ok:false,reason:offline.value?'offline':'denied'}); }
  notify('iov-human:size', { open: false });
});
onMounted(() => { window.addEventListener('message', authenticate); reset(); });
onBeforeUnmount(() => { sequence.value++; clearTimeout(timeout); window.removeEventListener('message', authenticate); });
</script>
<template><main class="dh-embed">
  <HumanWidget v-if="design && isChat" :key="sequence" :projects="chatProjects" @resize="open => notify('iov-human:size', { open })"/>
  <DeployedPage v-else-if="release?.deploymentUrl" :key="release.at" :edition="release" @loaded="release && notify('iov-human:loaded')"/>
  <Experience v-else-if="design" :key="resource+':'+humans.records[resource]?.published?.version" :design="design"/>
  <p v-else class="dh-unavailable" role="status">{{notice}}</p>
</main></template>
<style>
html:has(.dh-embed),body:has(.dh-embed){min-width:0;background:transparent;overflow:hidden}
.dh-embed{position:relative;width:100%;height:100dvh;background:transparent}
.dh-embed>.dh-experience{height:100%;border:0;border-radius:0}
.dh-unavailable{font:13px/1.5 system-ui;color:#475569;padding:8px}
</style>
