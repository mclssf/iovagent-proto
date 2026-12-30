<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { ElDialog } from 'element-plus';
import { Icon } from '@packages/icon';
import { strokeIconPaths as icons } from '../AgentWork/strokeIconPaths';
import { createPlan, promptGroups } from './metricReview';
import SampleNotice from './SampleNotice.vue';
import WaybillBoard from './WaybillBoard.vue';
import ReportCharts from './ReportCharts.vue';
import { makePreviewWaybills } from './waybillPreviewData';
import { formatWaybillCell, reportDate, waybill_query } from './waybillData';

type Prompt = typeof promptGroups[number]['cards'][number];
const props = defineProps<{ cards: Prompt[]; project: string; projectName?: string }>();
const emit = defineEmits<{ use: [text: string, name: string] }>();
const active = ref('');
const selected = ref('');
const today = reportDate();
const thumbnailRows = makePreviewWaybills(today);
const templates = computed(() => props.cards.map(card => {
  const board = createPlan(card.text, props.project, card.name);
  const { metrics, total, rows } = waybill_query(thumbnailRows, board.scope ?? {}, card.codes);
  return { ...card, board, metrics, total, rows: rows.slice(0, 2) };
}));
const preview = computed(() => templates.value.find(t => t.name === selected.value));
const opened = ref(false);
const pending = ref<Prompt>();
watch(templates, () => {
  opened.value = false;
  active.value = selected.value = '';
  pending.value = undefined;
});
function show(name: string) {
  selected.value = name;
  opened.value = true;
}
function use(card: Prompt) {
  active.value = '';
  if (opened.value) {
    pending.value = card;
    opened.value = false;
  } else emit('use', card.text, card.name);
}
function closed() {
  if (pending.value) emit('use', pending.value.text, pending.value.name);
  selected.value = '';
  pending.value = undefined;
}
</script>

<template>
  <div class="gallery" aria-live="polite">
    <article v-for="t in templates" :key="t.name" :class="{ active:active === t.name }"
      @mouseleave="active=''" @focusout="active=''"
      @keydown.esc="active=''">
      <div class="cover">
        <div class="screen" aria-hidden="true">
          <header class="cover-heading">
            <span class="cover-title">{{t.name}}</span>
            <SampleNotice class="cover-sample"/>
            <span class="cover-guide">指标说明</span>
          </header>
          <ReportCharts :metrics="t.metrics" :appearance="t.style" thumbnail/>
          <section v-if="t.board.fields?.length" class="cover-detail">
            <header>
              <b>运单明细 · {{t.total}} 单</b>
              <span class="cover-search">运单号</span>
              <span v-if="t.board.fields.includes('运单状态')">全部状态</span>
              <span v-if="t.board.fields.includes('风险状态')">全部风险</span>
              <span v-if="t.board.fields.includes('异常类型')">全部类型</span>
              <span>重置</span>
            </header>
            <table>
              <colgroup><col class="cover-id"><col v-for="f in t.board.fields.slice(1)" :key="f"/></colgroup>
              <thead><tr><th v-for="f in t.board.fields" :key="f" scope="col">{{f}}</th></tr></thead>
              <tbody><tr v-for="r in t.rows" :key="r.id">
                <td v-for="f in t.board.fields" :key="f" :class="{'cover-risk': f === '风险状态' && r.risk === '高风险'}">
                  {{formatWaybillCell(r, f)}}
                </td>
              </tr></tbody>
            </table>
          </section>
        </div>
        <button type="button" class="mask" :aria-label="'显示操作：'+t.name" :aria-pressed="active===t.name"
          @click="active=t.name"/>
        <div class="actions">
          <button type="button" :aria-label="'预览'+t.name" title="预览" @click="show(t.name)"><Icon :svg="icons.eye" :size="17"/></button>
          <button type="button" @click="use(t)"><Icon :svg="icons.zap" :size="14"/>做同款</button>
        </div>
      </div>
      <strong>{{ t.name }}</strong>
      <p>{{ t.summary }}</p>
    </article>
  </div>
  <ElDialog v-model="opened" append-to-body destroy-on-close width="min(1080px,96vw)" top="5vh"
    class="dh-template-dialog" :title="preview?.name" @closed="closed">
    <template #header>
      <div class="preview-head"><b>{{preview?.name}}</b><span class="preview-project">{{projectName}}</span></div>
    </template>
    <div v-if="preview" class="preview-content">
      <WaybillBoard :key="preview.board.id" :board="preview.board" :project="project" surface="template"/>
    </div>
    <template #footer>
      <div v-if="preview" class="preview-foot">
        <p>{{preview.text}}</p>
        <button type="button" class="dh-btn primary" @click="use(preview)"><Icon :svg="icons.zap" :size="15"/>生成同款</button>
      </div>
    </template>
  </ElDialog>
</template>

<style scoped>
.gallery{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px;container-type:inline-size}
article{min-width:0;--tone:#176b64;--paper:#ddece9}
article:nth-child(4n+2){--tone:#a36224;--paper:#ede7df}
article:nth-child(4n+3){--tone:#3265a1;--paper:#dfe9f3}
article:nth-child(4n){--tone:#655796;--paper:#e9e5f1}
.cover{position:relative;container-type:inline-size;aspect-ratio:1.50;overflow:hidden;border:1px solid color-mix(in srgb,var(--tone) 15%,var(--paper));border-radius:8px;background:var(--paper);transition:transform .18s,box-shadow .18s}
.screen{position:absolute;inset:7.5% 5% auto;display:flex;flex-direction:column;gap:1.55cqw;padding:2cqw;background:#fff;border:1px solid color-mix(in srgb,var(--tone) 19%,white);border-top:2px solid var(--tone);border-radius:5px;box-shadow:0 5px 16px #1c32391a;font-size:1.78cqw;line-height:1.25}
.cover-heading,.cover-detail header{display:flex;align-items:center;gap:1.15cqw;min-width:0}
.cover-heading{justify-content:space-between;min-height:4.5cqw}
.cover-title{min-width:0;font-size:2.28cqw;font-weight:650;color:var(--tone);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cover-guide,.cover-detail header span{flex:none;white-space:nowrap;border:1px solid color-mix(in srgb,var(--paper) 66%,#fff);border-radius:2px;padding:.35cqw .85cqw;color:#51626d}
.cover-detail header{margin-bottom:1cqw;font-size:1.62cqw}
.cover-detail b{color:var(--tone);white-space:nowrap}
.cover-detail .cover-search{width:16%;min-width:0}
.cover-detail table{width:100%;border-collapse:collapse;table-layout:fixed;color:#455661;font-variant-numeric:tabular-nums}
.cover-detail .cover-id{width:32%}
.cover-detail th,.cover-detail td{padding:.7cqw 1cqw;text-align:left;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cover-detail th{background:color-mix(in srgb,var(--paper) 65%,#fff);color:#3c4e58;font-weight:600}
.cover-detail tbody tr:nth-child(even){background:color-mix(in srgb,var(--paper) 40%,#fff)}
.cover-detail .cover-risk{color:#b34036}
.mask{position:absolute;inset:0;width:100%;background:transparent;border:0;transition:background .18s}
.actions{position:absolute;bottom:9px;right:9px;display:flex;gap:5px;opacity:0;transform:translateY(5px);pointer-events:none;transition:opacity .18s,transform .18s}
.actions button{display:inline-flex;align-items:center;justify-content:center;gap:4px;background:#17212bd9;color:white;backdrop-filter:blur(6px);border:1px solid #ffffff40;border-radius:100px;height:30px;padding:0 10px;font-size:12px;white-space:nowrap}
.actions button:first-child{width:30px;padding:0}
.actions button:hover{background:#121a21}
article:is(:hover,:focus-within,.active) .cover{transform:translateY(-3px);box-shadow:0 5px 13px #1c343622}
article:is(:hover,:focus-within,.active) .mask{background:#15253424}
article:is(:hover,:focus-within,.active) .actions{opacity:1;transform:none;pointer-events:auto}
.actions button:focus-visible{outline:2px solid #4979bb;outline-offset:1px}
strong{display:block;margin:8px 2px 2px;font-size:14px;font-weight:600}
p{font-size:12px;color:#59696d;margin:0 2px}
.preview-head,.preview-foot{display:flex;gap:12px;align-items:center;text-align:left}
.preview-head b{font-size:16px;flex-shrink:0}
.preview-head{flex-wrap:wrap;gap:6px 12px}.preview-project{min-width:0;max-width:40%;font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#61716d}
.preview-foot{justify-content:space-between}
.preview-foot p{line-height:1.6;max-height:12dvh;overflow:auto;white-space:pre-line}
.preview-content{overflow:auto;max-height:58dvh;border-block:1px solid #e6ebe9;--dh-accent:#17685b}
@media(max-width:1080px){.gallery{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:500px){.gallery{gap:14px 10px}.actions{right:5px;bottom:6px}.preview-foot{flex-direction:column;align-items:stretch}.preview-content{max-height:50dvh}.preview-content :deep(.wb){padding:10px}}
@media(max-width:340px){.gallery{grid-template-columns:1fr}}
@media(prefers-reduced-motion:reduce){.cover,.actions,.mask{transition:none}}
.cover-heading :deep(.cover-sample){font-size:1.7cqw;line-height:1.35;padding:.3cqw .65cqw;border-radius:.65cqw}
</style>
