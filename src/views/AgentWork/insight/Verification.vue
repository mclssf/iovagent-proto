<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { Icon } from '@packages/icon';
import { strokeIconPaths as icons } from '../strokeIconPaths';
import { chinaTime } from '../waste/records';
import { anchor, clock, duration } from './assessment';
import { priorities, reviewStates, type Review } from './model';
import type { Insight } from './useInsight';
import { service } from './service';
import Satellite from './Satellite.vue';

const { insight: ai } = defineProps<{ insight: Insight }>();
const dialog = ref<HTMLDialogElement>();
const evidence = ref<HTMLElement>();
const satellite = ref<InstanceType<typeof Satellite>>();
const showText = ref(false);
const previousFocus = document.activeElement as HTMLElement | null;
const run = ai.run;
const current = computed(() => ai.rows.find(f => f.id === ai.view.verify)!);
const index = computed(() => ai.rows.indexOf(current.value));
const event = computed(() => current.value.event);
const records = computed(() => run.reviews.filter(r => r.findingId === ai.view.verify));
const state = ref<Review['state']>('待核查');
const note = ref('');
const saving = ref(false);
const error = ref('');
const drafts = new Map<string, { state: Review['state']; note: string }>();
function step(delta: number) {
  drafts.set(ai.view.verify, { state: state.value, note:note.value });
  ai.view.verify = ai.rows[index.value+delta].id;
}
watch(() => ai.view.verify, id => {
  if (!id) return;
  error.value = '';
  const draft = drafts.get(id);
  state.value = draft?.state || records.value.slice(-1)[0]?.state || '待核查';
  note.value = draft?.note || '';
  if (evidence.value) evidence.value.scrollTop = 0;
}, { immediate:true });
async function save() {
  if (saving.value) return;
  const findingId = ai.view.verify;
  saving.value = true;
  try {
    const record = await service.record(run, { findingId, at:Date.now(), state:state.value, note:note.value.trim() });
    run.reviews.push(record);
    ai.save();
    if (findingId === ai.view.verify) { note.value = ''; error.value = ''; }
  } catch { error.value = '保存失败，请重试。'; }
  finally { saving.value = false; }
}
function close(sync: boolean) {
  if (sync) ai.select(current.value);
  ai.view.verify = '';
}
function locate() {
  showText.value = false;
  nextTick(() => satellite.value?.load());
}
onMounted(() => dialog.value?.showModal());
onBeforeUnmount(() => {
  dialog.value?.close();
  nextTick(() => {
    if (!dialog.value && ai.view.open) {
      const trigger = previousFocus !== document.body && previousFocus?.isConnected
        ? previousFocus : document.querySelector<HTMLElement>('.ri-thumb, .ri-spot.picked');
      trigger?.focus({ preventScroll:true });
    }
  });
});
</script>

<template>
  <dialog ref="dialog" class="ri ri-dialog" aria-label="影像与分析依据" @cancel.prevent="close(false)">
    <header class="ri-row">
      <h2><Icon :svg="icons.map" :size="16" />影像与分析依据 <span class="ri-muted">{{ run.scope.order }} · V{{ run.version }}</span></h2>
      <button aria-label="关闭影像核验" class="ri-close" autofocus @click="close(false)"><Icon :svg="icons.x" :size="16" /></button>
    </header>
    <nav><button :aria-pressed="!showText" @click="showText = false">地图</button><button :aria-pressed="showText" @click="showText = true">分析依据</button></nav>
    <main :class="[{ reading:showText }, priorities[current.priority].tone]">
      <div class="ri-visual">
        <Satellite :key="current.id" ref="satellite" :finding="current" :run="run"/>
        <div class="ri-caption">#{{ event.number }} {{ event.address }} · {{ clock(event) }}<br/>
          {{ current.area ? current.area.source + ' · 蓝色边界' : event.kind === '缺口' ? '仅标出已知端点，不推算缺口路径' : '无匹配区域边界' }}
        </div>
      </div>
      <section ref="evidence">
        <div class="ri-row"><h3>#{{ event.number }} {{ event.address }}</h3><span class="ri-tag">{{ current.priority }}</span></div>
        <strong class="ri-lead">{{ current.summary }}</strong>
        <h3>车辆事实</h3>
        <p>{{ event.plate }} · {{ chinaTime(event.from).slice(0,10) }} {{ clock(event) }}<br/>{{ event.kind }} {{ duration(event) }} 分钟 · {{ event.source }}</p>
        <button v-if="anchor(event)" class="ri-link" @click="locate"><Icon :svg="icons.locate" :size="14"/>定位{{ event.kind === '缺口' ? '中断区间' : '关联位置' }}</button>
        <h3>环境特征</h3>
        <p>{{ current.environment }}</p>
        <p class="ri-muted">GCJ-02 · {{ event.path.length ? '定位精度约 ' + event.precision + ' 米' : '定位缺失' }}{{ current.area ? ' · 边界精度约 ' + current.area.precision + ' 米' : '' }}</p>
        <h3>业务匹配</h3><p>{{ current.business }}</p>
        <h3>判断条件 · {{ run.ruleVersion }}</h3><p>{{ current.rule }}</p>
        <h3>反向证据与限制</h3><p>{{ current.limits }}</p>
        <p class="ri-muted">演示数据 · 未接入影像识别，非现场取证。</p>
        <h3>核查建议</h3><p>{{ current.advice }}</p>
        <form @submit.prevent="save">
          <h3>人工核查</h3>
          <p v-for="r in records" :key="r.at" class="ri-muted">{{ chinaTime(r.at) }} · {{ r.state }} {{ r.note }}</p>
          <select v-model="state" aria-label="核查状态"><option v-for="s in reviewStates" :key="s">{{ s }}</option></select>
          <textarea v-model="note" rows="2" maxlength="600" aria-label="核查备注" placeholder="补充核查依据或备注" />
          <p v-if="error" role="alert">{{ error }}</p>
          <button type="submit" class="ri-primary" :disabled="saving">保存核查记录</button>
        </form>
      </section>
    </main>
    <footer class="ri-row">
      <div class="ri-row">
        <button class="ri-link" :disabled="!index || saving" @click="step(-1)">上一处</button>
        <span class="ri-muted">{{ index+1 }} / {{ ai.rows.length }}</span>
        <button class="ri-link" :disabled="index === ai.rows.length - 1 || saving" @click="step(1)">下一处</button>
      </div>
      <button class="ri-primary" @click="close(true)">在主地图定位</button>
    </footer>
  </dialog>
</template>

<style scoped>
.ri-dialog { margin:auto; width:min(1380px,95vw); height:92dvh; max-width:none; max-height:none; padding:0; border:0; border-radius:8px; overflow:hidden; background:#fff; }
.ri-dialog[open] { display:flex; flex-direction:column; }
.ri-dialog::backdrop { background:#14223866; }
header,footer { flex:none; padding:0 16px; }
header { height:48px; border-bottom:1px solid var(--line); }
h2,.ri-close { display:flex; align-items:center; gap:8px; }
.ri-close { justify-content:center; width:32px; height:32px; }
.ri-close:hover { background:#edf4ff; border-radius:6px; }
nav { display:none; }
main { flex:1; min-height:0; display:grid; grid-template-columns:minmax(0,1fr) clamp(360px,34%,440px); }
.ri-visual { position:relative; min-height:0; }
.ri-caption { position:absolute; left:12px; bottom:52px; max-width:calc(100% - 24px); padding:8px 12px; border-radius:6px; color:white; font-size:12px; line-height:18px; background:#142238e6; pointer-events:none; }
section { padding:16px 20px 24px; overflow:auto; overscroll-behavior:contain; border-left:1px solid var(--line); }
.ri-lead { display:block; margin-top:12px; font-size:16px; line-height:24px; }
section > h3 { margin:16px 0 4px; }
form { margin-top:16px; padding-top:12px; display:grid; gap:8px; justify-items:start; border-top:1px solid var(--line); }
form select { width:100%; }
footer { height:60px; border-top:1px solid var(--line); }
@media(max-width:800px) {
  .ri-dialog { width:100vw; height:100dvh; border-radius:0; }
  nav { display:flex; border-bottom:1px solid var(--line); }
  nav button { flex:1; min-height:44px; border-bottom:2px solid transparent; }
  nav button[aria-pressed=true] { border-color:var(--action); color:var(--action); }
  main { grid-template-columns:1fr; grid-template-rows:minmax(0,1fr); }
  section,.ri-visual { grid-area:1/1; }
  main:not(.reading) > section,main.reading > .ri-visual { visibility:hidden; }
  footer { padding:0 10px; }
  .ri-close { width:44px; height:44px; }
}
</style>
