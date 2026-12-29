<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { Icon } from '@packages/icon';
import { strokeIconPaths as icons } from '../strokeIconPaths';
import type { Order } from '../interface';
import { chinaTime } from '../waste/records';
import { active, priorities, stages, type Analysis, type Finding } from './model';
import { conclusion, guidance, narrative, ruleText } from './conversation';
import { timeRule } from './assessment';
import { useAgentWorkNav } from '../useAgentWorkNav';
import PointMap from './PointMap.vue';
import PointEditor from './PointEditor.vue';
import type { Insight } from './useInsight';
import Verification from './Verification.vue';
import './insight.scss';

const { insight: ai } = defineProps<{ insight: Insight; order: Order }>();
const v = ai.view;
const { goPage } = useAgentWorkNav();
const point = computed(() => ai.session.point);
const center = computed(() => ai.ctx.observations.find(e=>e.path.length)?.path[0]);
function openLibrary() {
  goPage('knowledgeBase', { tab:'riskPoints', route:ai.ctx.route, point:ai.currentPoint });
}
const input = ref<HTMLTextAreaElement>();
const scroll = ref<HTMLElement>();
const following = ref(true);
const busy = computed(() => active(ai.latest));
const thread = computed(() => ai.session.runs.filter(r => r.version <= ai.run.version).reverse());
const points = new Map<string, HTMLElement>();
const userRequest = computed(() => ai.ctx.rules.scene === '固废运输' ? '帮我排查这趟运输沿水岸的异常停靠。' : '帮我检查这趟运输的异常停车和沿途敏感区域。');
const questions = computed(() => {
  if (!ai.run) return [];
  if (v.filter !== '全部') return ['查看全部线索','生成本单核查摘要'];
  const f = v.reference && ai.picked;
  const question = !f ? '' : f.event.kind === '缺口' ? '这段缺口怎么核实？' :
    f.priority === '优先核查' ? '为什么要优先核查这里？' : '这里有哪些正常解释？';
  return [question, '只看长时间停车','生成本单核查摘要'].filter(Boolean);
});
function fill(prompt: string) {
  v.draft = prompt;
  input.value?.focus();
}
function locate(f: Finding, inspect = false) {
  if (inspect) {
    if (!ai.rows.some(row => row.id === f.id)) v.filter = '全部';
    v.verify = f.id;
  } else ai.locate(f);
}
function rememberPoint(f: Finding, el: unknown) {
  if (el instanceof HTMLElement) points.set(f.id,el);
  else points.delete(f.id);
}
function moveToPoint() {
  if (!v.open || !scroll.value || ai.plan) return;
  const el = points.get(v.selected);
  if (!el) return;
  const rail = scroll.value.getBoundingClientRect(), rect = el.getBoundingClientRect();
  if (rect.top < rail.top || rect.bottom > rail.bottom) scroll.value.scrollTop += rect.top - rail.top - 42;
}
function atBottom() {
  const el = scroll.value;
  if (el) following.value = el.scrollHeight - el.clientHeight - el.scrollTop < 48;
}
function bottom() {
  following.value = true;
  nextTick(() => { if (scroll.value) scroll.value.scrollTop = scroll.value.scrollHeight; });
}
async function say(text?: string) {
  if (busy.value || ai.asking) return;
  const pending = ai.send(text);
  bottom();
  await pending;
  if (following.value) bottom();
  if (!busy.value && !window.matchMedia('(pointer:coarse)').matches) input.value?.focus({preventScroll:true});
}
function enter(e: KeyboardEvent) {
  if (e.isComposing) return;
  e.preventDefault();
  void say();
}
function review(run: Analysis, f: Finding) {
  return run.reviews.filter(r => r.findingId === f.id).slice(-1)[0];
}
function switchTo(version: number) {
  v.version = version;
  bottom();
}
watch(() => ai.reveal, () => nextTick(moveToPoint));
watch(() => ai.run?.stage, () => {
  if (!following.value || !v.open) return;
  if (busy.value) return bottom();
  nextTick(() => {
    const rail = scroll.value;
    const answer = rail?.querySelectorAll<HTMLElement>('.ri-findings');
    const last = answer?.[answer.length - 1];
    if (!rail || !last) return;
    // Keep the conclusion in view when a full reply is taller than the reading area.
    rail.scrollTop += last.getBoundingClientRect().top - rail.getBoundingClientRect().top - 12;
  });
});
watch(() => v.open, open => {
  if (!open) return;
  if (following.value) bottom();
  if (window.matchMedia('(max-width:700px)').matches) {
    nextTick(() => scroll.value?.parentElement?.scrollIntoView({ block:'end' }));
  }
});
</script>

<template>
  <div class="ri ri-panel">
    <header class="ri-meta">
      <div class="ri-row">
        <strong>{{ order.id }} · {{ order.plate }}</strong>
        <select v-if="ai.session.runs.length > 1" aria-label="分析历史版本" :value="ai.run.version"
          :disabled="!!point || !!ai.plan || busy || ai.asking" @change="switchTo(+($event.target as HTMLSelectElement).value)">
          <option v-for="r in ai.session.runs" :key="r.analysisId" :value="r.version">V{{ r.version }} · {{ r.status }}</option>
        </select>
        <span v-else class="ri-muted">{{ order.status }}</span>
      </div>
      <div class="ri-row ri-muted"><span>{{ order.route }}{{ ai.ctx.cargo ? ' · ' + ai.ctx.cargo : '' }}</span>
        <span v-if="ai.session.runs.length > 1">{{ order.status }}</span>
      </div>
    </header>
    <div ref="scroll" class="ri-content" role="log" aria-label="本单洞察对话" @scroll.passive="atBottom">
      <div class="ri-speaker"><Icon :svg="icons.bot" :size="16" />大卡数字人
        <span title="尚未接入生产分析服务和影像识别">本地分析 · 截至 {{ chinaTime(ai.plan || !ai.run ? ai.ctx.cutoff : ai.run.context.cutoff) }}</span>
      </div>
      <p v-if="ai.ctx.rules.scene === '固废运输'">这趟车运的是{{ ai.ctx.cargo || '固废' }}。我可以帮你看看，沿途有没有在水岸附近停过，哪些停靠有凭证，哪些还需要核实。</p>
      <p v-else>我可以帮你核对这趟车的停靠记录和沿途敏感区域，看看有没有计划外停车。</p>
      <p v-for="(line,i) in ai.session.intro" :key="'intro'+i" :class="line.role === 'user' ? 'ri-user' : 'ri-reply'">{{ line.text }}</p>
      <template v-if="!ai.plan && !ai.run && !point && !ai.session.awaitingRule">
        <p class="ri-next">想先查什么？<span class="ri-muted">{{ ai.prompts.source }}</span></p>
        <button class="ri-suggestion" @click="say(userRequest)">开始分析<Icon :svg="icons.arrowUp" :size="14" /></button>
        <button v-for="(q,i) in ai.prompts.prompts" :key="q" class="ri-suggestion" :title="q" @click="fill(q)">
          {{ i === 0 && q.length > 32 ? '排查水岸附近的异常停车' : q.replace(/。$/, '') }}<Icon :svg="icons.arrowUp" :size="14" />
        </button>
        <p v-if="ai.savedRule" class="ri-muted ri-hint">本线路已保存规则：{{ ruleText(ai.savedRule) }}</p>
      </template>

      <template v-for="r in thread" :key="r.analysisId">
        <template v-if="r.dialogue?.length">
          <p v-for="(line,i) in r.dialogue" :key="i" :class="line.role === 'user' ? 'ri-user' : 'ri-reply'">{{ line.text }}</p>
        </template>
        <p v-else class="ri-user">{{ r.request || userRequest }}</p>
        <p v-if="r.savedRule" class="ri-reply">已保存这条线路的规则。{{ ruleText(r.rules) }}</p>
        <div class="ri-row ri-step">
          <details>
            <summary>{{ active(r) ? stages[r.stage] + '…' : 'V' + r.version + ' · ' + (r.status === '已取消' || r.status === '失败' ? r.status : '已核对本单') }}</summary>
            <div v-for="(step,i) in stages" :key="step" class="ri-row ri-muted">
              <span>{{ step }}</span><span>{{ i < r.stage ? '已完成' : active(r) && r.stage === i ? '进行中' : '未完成' }}</span>
            </div>
            <p>截至 {{ chinaTime(r.context.cutoff) }} · {{ r.rules.scene }} · {{ r.rules.area }} · {{ r.rules.meters }} 米内 · 停车{{ timeRule(r.rules) }}</p>
            <p v-if="r.rules.action">处置建议：{{ r.rules.action }}</p>
            <p v-if="r.rules.manual">人工复核：{{ r.rules.manual }}</p>
            <p>{{ r.context.plans.join('；') || '未取得停靠凭证' }}</p>
            <p>规则 {{ r.ruleVersion }} · 分析 ID：{{ r.analysisId }}</p>
          <p>仅核对本地记录，未接入影像识别。GCJ-02 坐标，北京时间。</p>
          </details>
          <button v-if="active(r)" class="ri-link" @click="ai.cancel">取消分析</button>
          <button v-else-if="r !== ai.run && !busy && !ai.plan" class="ri-link" @click="switchTo(r.version)">查看这版地图</button>
        </div>
        <p v-if="r === ai.run && ai.stale" class="ri-note">这单有了新记录，之前的判断可能需要更新。</p>
        <div v-if="r.status !== '分析中'" class="ri-reply ri-findings">
          <strong>{{ conclusion(r) }}</strong>
          <p v-for="f in r.findings" :key="f.id"
             :ref="el => { if (r === ai.run) rememberPoint(f,el) }" :class="priorities[f.priority].tone">
            <button v-if="r === ai.run" class="ri-spot" :class="{ picked:v.selected === f.id }"
              :title="'定位到' + f.event.address + ' · ' + f.priority" :aria-pressed="v.selected === f.id" @click="locate(f)">
              <span>{{ f.event.number }}</span>{{ f.event.address }}<Icon :svg="icons.locate" :size="14" />
            </button>
            <b v-else>{{ f.event.address }}</b>
            {{ narrative(f,r.rules) }}
            <button v-if="r === ai.run" class="ri-evidence" @click="locate(f,true)">{{ f.event.path.length ? '查看影像' : '查看依据' }}<Icon :svg="icons.chevron" :size="12" /></button>
            <span v-if="review(r,f)" class="ri-muted ri-review">核查记录：{{ review(r,f)?.state }} {{ review(r,f)?.note }}</span>
          </p>
          <p v-if="!active(r) && guidance(r)">{{ guidance(r) }}</p>
          <p v-if="!active(r) && r.context.missing.length" class="ri-muted">{{ r.context.missing.join('；') }}</p>
          <button v-if="r === ai.run && !active(r) && !ai.plan && !point" class="ri-link ri-redo" @click="say('请重新分析这张运单')">
            <Icon :svg="icons.refresh" :size="14" />{{ r.status === '失败' ? '重试分析' : '调整条件再查' }}
          </button>
        </div>
        <template v-for="(m,i) in r.exchanges" :key="'q'+i">
          <p class="ri-user">{{ m.question }}</p>
          <p class="ri-reply">{{ m.reply }}</p>
        </template>
      </template>

      <p v-if="ai.sending" class="ri-user">{{ ai.sending }}</p>
      <template v-if="ai.plan">
        <p v-for="(line,i) in ai.plan.turns" :key="'plan'+i" :class="line.role === 'user' ? 'ri-user' : 'ri-reply'">{{ line.text }}</p>
      </template>
      <template v-if="point">
        <button class="ri-point" @click="ai.editingPoint = true">
          <PointMap compact :key="point.name" :position="point.position" :center="center" :radius="point.radius" />
          <span class="ri-row"><strong>{{ point.name || '在地图上选择地点' }}</strong><span>待确认<Icon :svg="icons.chevron" :size="14" /></span></span>
          <small>{{ point.position ? point.position.join(', ') + ' · 半径 ' + point.radius + ' 米' : point.route }}</small>
        </button>
        <div class="ri-choices">
          <button class="ri-suggestion confirm" @click="ai.editingPoint = true">核对地图位置</button>
          <button class="ri-suggestion" @click="say('取消标注')">取消标注</button>
        </div>
      </template>
      <template v-else-if="ai.plan">
        <p class="ri-muted ri-hint">本次条件可以调整，不是行业统一标准。</p>
        <div class="ri-choices">
          <button class="ri-suggestion confirm" @click="say(ai.plan.saveRule ? '保存并核查' : '按这个规则查')">{{ ai.plan.saveRule ? '保存并核查' : '按这个规则查' }}</button>
          <button class="ri-suggestion" @click="fill('停车改成 ' + (ai.plan.rules.minutes === 30 ? 15 : 30) + ' 分钟')">改停车时长</button>
          <button class="ri-suggestion" @click="say('先不查')">先不查</button>
        </div>
      </template>
      <div v-else-if="ai.session.awaitingRule" class="ri-choices">
        <button class="ri-suggestion" @click="fill('水岸 100 米内停车超过 20 分钟，通知运营负责人')">使用示例规则<Icon :svg="icons.arrowUp" :size="14" /></button>
        <button class="ri-suggestion" @click="say('取消')">取消</button>
      </div>
      <div v-else-if="ai.run && !busy && !ai.asking" class="ri-choices">
        <button v-for="q in questions" :key="q" class="ri-suggestion" @click="fill(q)">{{ q }}<Icon :svg="icons.arrowUp" :size="14" /></button>
      </div>
    </div>
    <footer>
      <button v-if="!following" class="ri-bottom" title="回到最新消息" aria-label="回到最新消息" @click="bottom"><Icon :svg="icons.arrowUp" :size="16" /></button>
      <p v-if="ai.error" role="alert" class="ri-note">{{ ai.error }}</p>
      <div v-if="!busy && !point && !ai.session.awaitingRule" class="ri-tools">
        <button v-if="!ai.plan" class="ri-link" @click="say('我想添加一条规则')"><Icon :svg="icons.shield" :size="14" />自定义规则</button>
        <button class="ri-link" @click="say('我想标注一个高危风险点')"><Icon :svg="icons.locate" :size="14" />标注风险点</button>
        <button class="ri-link" @click="openLibrary"><Icon :svg="icons.book" :size="14" />风险点知识库</button>
      </div>
      <div class="ri-input">
        <button v-if="v.reference && ai.picked && !ai.plan && !point" class="ri-link ri-reference" aria-label="取消引用线索" @click="v.reference = ''">
          #{{ ai.picked.event.number }} {{ ai.picked.event.address }} <Icon :svg="icons.x" :size="14" />
        </button>
        <div class="ri-compose">
          <textarea ref="input" v-model="v.draft" rows="2" :disabled="ai.asking"
            :placeholder="point ? '补充地名、坐标或风险说明…' : ai.plan ? '回复确认，或说「只看水岸，改为 50 米」' : busy ? '分析完成后可发送…' : '针对本单提问…'"
            aria-label="针对本单追问" @keydown.enter.exact="enter" />
          <button class="ri-send" aria-label="发送本单问题" :disabled="!v.draft.trim() || busy || ai.asking" @click="say()"><Icon :svg="icons.arrowUp" :size="16" /></button>
        </div>
      </div>
    </footer>
    <Verification v-if="v.verify && ai.run" :insight="ai" />
    <PointEditor v-if="ai.editingPoint && point" :draft="point" :center="center"
      @close="ai.editingPoint=false" @save="value => { ai.savePoint(value); bottom(); }" />
  </div>
</template>
