<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { Icon } from '@packages/icon';
import { strokeIconPaths } from '@/views/AgentWork/strokeIconPaths';
import { changes, changeDestinations, demoBoundary, pages, requirementSummary, reviewVersion, versionScope, type ChangeId } from './content';

const showChanges = defineModel<boolean>('showChanges', { required: true });
const route = useRoute();
const router = useRouter();
const opened = defineModel<boolean>('opened', { required: true });
const scope = ref<'current' | 'all'>('current');
const documentButton = ref<HTMLButtonElement>();
const closeButton = ref<HTMLButtonElement>();
const content = ref<HTMLElement>();
const locating = ref<ChangeId>();
const locationError = ref('');
let highlighted: HTMLElement | undefined;
let highlightTimer: ReturnType<typeof setTimeout> | undefined;

const routeName = computed(() => String(route.name ?? ''));
const available = computed(() => !['', 'main', 'login', 'tms-dispatch-detail'].includes(routeName.value));
const currentPage = computed(() => pages.find(page => Object.hasOwn(page.routes, routeName.value)));
const visibleChanges = computed(() => scope.value === 'all'
  ? Object.keys(changes) as ChangeId[]
  : currentPage.value?.changes ?? []);

watch(available, value => {
  if (!value) {
    opened.value = false;
    showChanges.value = false;
  }
});
watch([scope, () => route.fullPath], () => {
  locationError.value = '';
  content.value?.scrollTo(0, 0);
});
watch(showChanges, visible => { if (!visible) clearHighlight(); });
onBeforeUnmount(clearHighlight);

async function openDocument() {
  opened.value = true;
  locationError.value = '';
  scope.value = 'current';
  await nextTick();
  closeButton.value?.focus();
}

async function closeDocument() {
  opened.value = false;
  await nextTick();
  documentButton.value?.focus();
}

function clearHighlight() {
  clearTimeout(highlightTimer);
  highlighted?.classList.remove('review-located');
  highlighted = undefined;
}

function findVisible(selector: string) {
  return Array.from(document.querySelectorAll<HTMLElement>(selector)).find(element => element.getClientRects().length);
}

async function findChange(id: ChangeId) {
  const selector = '[data-review-change="' + id + '"]';
  const existing = findVisible(selector);
  if (existing) return existing;

  if (id === 'merge' || id === 'sync') {
    findVisible('[data-review-monitor]')?.click();
    await nextTick();
    if (!findVisible(selector)) {
      findVisible('[data-review-task-list]')?.dispatchEvent(new Event('review-show-tasks'));
    }
  }
  if (id === 'missedStop' || id === 'confirmLocation') {
    findVisible('[data-review-events]')?.click();
    await nextTick();
    if (id === 'confirmLocation') {
      const eventAction = findVisible('[data-review-open-event]');
      if (eventAction) eventAction.click();
      else findVisible('[data-review-editable]')?.dispatchEvent(new Event('review-open-location'));
    }
  }
  await nextTick();
  return findVisible(selector);
}

async function locateChange(id: ChangeId) {
  if (locating.value) return;
  locating.value = id;
  locationError.value = '';
  showChanges.value = true;
  clearHighlight();
  try {
    await nextTick();
    let marker = currentPage.value?.changes?.includes(id) ? await findChange(id) : undefined;
    const destination = changeDestinations[id];
    if (!marker && router.resolve(destination).fullPath !== route.fullPath) {
      await router.push(destination);
      await nextTick();
      marker = await findChange(id);
    }
    if (!marker) {
      locationError.value = '当前筛选下没有可定位的条目，请调整筛选条件。';
      return;
    }
    highlighted = marker.closest<HTMLElement>('.review-target');
    highlighted?.classList.add('review-located');
    highlightTimer = setTimeout(clearHighlight, 2400);
    marker.scrollIntoView({ block: 'center', inline: 'nearest' });
    const control = highlighted?.querySelector<HTMLElement>('[data-review-location-action], [data-review-open-event], .poi-flag, .poi-address');
    (control ?? marker).focus({ preventScroll: true });
  } catch {
    locationError.value = '暂时无法定位，请重试。';
  } finally {
    locating.value = undefined;
  }
}
</script>

<template>
  <div v-if="available" class="review-panel" :class="{ 'is-open': opened }">
    <aside v-if="opened" id="prototype-review-docs" class="review-drawer" aria-labelledby="prototype-review-heading" @keydown.esc.stop="closeDocument">
      <header class="review-header">
        <h2 id="prototype-review-heading">{{ reviewVersion }} 原型文档</h2>
        <button ref="closeButton" type="button" class="review-close" aria-label="关闭文档" @click="closeDocument">×</button>
      </header>
      <nav class="review-tabs" aria-label="文档范围">
        <button type="button" :aria-pressed="scope === 'current'" @click="scope = 'current'">当前页面</button>
        <button type="button" :aria-pressed="scope === 'all'" @click="scope = 'all'">全部文档</button>
      </nav>
      <div ref="content" class="review-content">
        <template v-if="scope === 'current'">
          <h3>{{ currentPage?.routes[routeName] ?? '当前页面' }}</h3>
          <p v-if="currentPage">{{ currentPage.summary }}</p>
          <p v-if="!visibleChanges.length">此页面没有本版业务变更。</p>
          <RouterLink v-if="currentPage?.example" :to="currentPage.example.to">{{ currentPage.example.label }}</RouterLink>
        </template>
        <template v-else>
          <h3>版本范围</h3>
          <p>{{ versionScope }}</p>
          <section class="review-section">
            <h3>需求摘要</h3>
            <ul class="review-pages">
              <li v-for="item in requirementSummary" :key="item.title">
                <strong>{{ item.title }}</strong>
                <p>{{ item.summary }}</p>
              </li>
            </ul>
          </section>
        </template>

        <section v-if="visibleChanges.length" class="review-section">
          <h3>变更说明</h3>
          <p v-if="locationError" class="review-location-error" role="status">{{ locationError }}</p>
          <article v-for="id in visibleChanges" :key="id" class="review-change">
            <h4>
              <button type="button" class="review-change-link" :disabled="Boolean(locating)" :aria-label="'定位到' + changes[id].title" @click="locateChange(id)">
                <span class="review-kind" :class="{ 'review-kind-new': changes[id].kind === '新增' }">{{ changes[id].kind }}</span>
                <span>{{ changes[id].title }}</span>
                <Icon :svg="strokeIconPaths.locate" :size="15" class="review-locate-icon" />
              </button>
            </h4>
            <p>{{ changes[id].summary }}</p>
            <ul><li v-for="rule in changes[id].rules" :key="rule">{{ rule }}</li></ul>
          </article>
        </section>
        <template v-if="scope === 'all'">
          <section class="review-section">
            <h3>页面清单</h3>
            <ul class="review-pages">
              <li v-for="page in pages" :key="page.summary">
                <strong>{{ Object.values(page.routes).join('、') }}</strong>
                <p>{{ page.summary }}</p>
                <RouterLink v-if="page.example" :to="page.example.to" @click="scope = 'current'">{{ page.example.label }}</RouterLink>
              </li>
            </ul>
          </section>
          <section class="review-section">
            <h3>演示范围</h3>
            <p>{{ demoBoundary }}</p>
          </section>
        </template>
      </div>
    </aside>
    <div class="review-toolbar" aria-label="原型说明工具">
      <button v-if="!opened" ref="documentButton" type="button" class="review-document-button" aria-expanded="false" @click="openDocument">
        <Icon :svg="strokeIconPaths.file" :size="16" />
        显示文档
      </button>
      <button type="button" role="switch" :aria-checked="showChanges" class="review-switch-button" @mousedown.prevent @click="showChanges = !showChanges">
        <span aria-hidden="true" class="review-switch"></span>显示变更
      </button>
    </div>
  </div>
</template>

<style scoped>
.review-panel { display: contents; }
.review-panel.is-open {
  display: flex;
  flex: 0 0 var(--review-sidebar-width);
  min-width: 0;
  flex-direction: column;
  border-left: 1px solid #dbe3ee;
  background: #fff;
}
.review-toolbar {
  position: fixed;
  right: 16px;
  bottom: 16px;
  /* Keep the review switch actionable above Element Plus modal overlays. */
  z-index: 10000;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  padding: 4px;
  border: 1px solid #dbe3ee;
  border-radius: 8px;
  background: #fff;
  color: #172033;
  box-shadow: 0 8px 30px rgb(15 23 42 / 14%);
}
.is-open .review-toolbar {
  position: relative;
  inset: auto;
  justify-content: space-between;
  border-width: 1px 0 0;
  border-radius: 0;
  box-shadow: none;
}
.review-toolbar button, .review-header button, .review-tabs button {
  font: inherit;
  border: 0;
  cursor: pointer;
}
.review-toolbar button { display: inline-flex; align-items: center; gap: 7px; padding: 7px 10px; border-radius: 6px; font-size: 13px; line-height: 20px; }
.review-toolbar button:hover { background: #eff6ff; color: #1d4ed8; }
.review-document-button { color: #1e40af; font-weight: 650 !important; }
.review-switch-button { color: #334155; }
.review-switch { position: relative; width: 27px; height: 15px; border-radius: 20px; background: #64748b; }
.review-switch::after { content: ''; position: absolute; top: 2px; left: 2px; height: 11px; width: 11px; border-radius: 50%; background: white; }
[aria-checked="true"] .review-switch { background: #2563eb; }
[aria-checked="true"] .review-switch::after { left: 14px; }
.review-drawer {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  color: #172033;
  font-size: 13px;
  line-height: 1.6;
}
.review-header { padding: 12px 18px; display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid #e2e8f0; }
.review-header h2 { margin: 0; font-size: 17px; font-weight: 700; }
.review-header .review-close { padding: 0 7px; color: #475569; font-size: 23px; line-height: 28px; border-radius: 5px; }
.review-close:hover { background: #f1f5f9; }
.review-tabs { display: flex; gap: 18px; padding-inline: 18px; border-bottom: 1px solid #e2e8f0; }
.review-tabs button { padding: 9px 0; border-bottom: 2px solid transparent; color: #475569; }
.review-tabs button[aria-pressed="true"] { border-color: #2563eb; color: #1d4ed8; font-weight: 650; }
.review-content { min-height: 0; overflow: auto; overscroll-behavior: contain; padding: 15px 18px 20px; }
.review-content h3 { margin: 0 0 5px; font-size: 15px; font-weight: 700; }
.review-content h4 { display: flex; align-items: baseline; flex-wrap: wrap; gap: 6px; margin: 0; font-size: 13px; font-weight: 700; }
.review-content p { margin: 4px 0 6px; color: #475569; }
.review-content a { color: #1d4ed8; text-decoration: underline; text-underline-offset: 2px; }
.review-content ul { margin: 4px 0 0; padding-left: 18px; list-style: disc; }
.review-content li + li { margin-top: 5px; }
.review-section { margin-top: 15px; padding-top: 12px; border-top: 1px solid #e2e8f0; }
.review-content .review-location-error { color: #9a3412; }
.review-change-link {
  display: flex;
  width: 100%;
  align-items: center;
  gap: 6px;
  color: #1d4ed8;
  text-align: left;
  cursor: pointer;
}
.review-change-link:hover { text-decoration: underline; text-underline-offset: 2px; }
.review-change-link:disabled { cursor: wait; }
.review-locate-icon { flex: none; margin-left: auto; }
.review-kind { flex: none; }
.review-change { margin-top: 10px; padding: 10px; border: 1px solid #e2e8f0; border-radius: 7px; }
.review-kind { padding: 1px 5px; border-radius: 4px; background: #eef2ff; color: #3730a3; font-size: 11px; }
.review-kind-new { background: #ecfdf5; color: #065f46; }
.review-content .review-pages { list-style: none; padding: 0; }
.review-pages li { padding: 7px 0; }
.review-pages strong { font-weight: 650; }
@media (max-width: 640px) {
  .review-header { padding-inline: 8px; }
  .review-header h2 { min-width: 0; font-size: 14px; }
  .review-tabs { gap: 8px; padding-inline: 8px; }
  .review-content { padding-inline: 8px; overflow-wrap: anywhere; }
  .review-change { padding: 6px; }
  .review-change-link { flex-wrap: wrap; }
}
.review-drawer :focus-visible, .review-toolbar :focus-visible { outline: 2px solid #2563eb; outline-offset: 2px; }
</style>
