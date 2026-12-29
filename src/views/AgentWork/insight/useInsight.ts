import { computed, reactive, ref, watch } from 'vue';
import { useOrderInsight } from '@/pinia/orderInsight';
import { useRiskLibrary } from '@/pinia/riskLibrary';
import { longEnough, timeRule } from './assessment';
import type { Inputs } from './context';
import { active, type Finding, type InsightView, type PlaceDraft, type Point } from './model';
import { acceptsRules, asksAboutRules, confirmText, definesRule, filterOf, referenceOf, ruleChange, ruleText, wantsNewAnalysis } from './conversation';
import { draftPoint, reportsPoint } from './pointDialogue';
import { service } from './service';

export function useInsight(input: () => Inputs) {
  const store = useOrderInsight();
  const library = useRiskLibrary();
  const book = library.open(input().scope);
  const ctx = computed(() => service.read({ ...input(), privatePlaces:book.places }));
  const savedRule = computed(() => book.rules[ctx.value.route]);
  const currentPoint = ref('');
  const editingPoint = ref(false);
  const session = store.open(ctx.value.scope);
  const view = reactive<InsightView>({
    open: false, selected: '', reference: '', verify: '', filter: '全部', focus: 0, draft: '',
    version: session.plan?.base || undefined,
  });
  const latest = computed(() => session.runs[0]);
  const plan = computed(() => session.plan);
  const run = computed(() => session.runs.find(r => r.version === view.version) || latest.value);
  const results = computed(() => run.value?.findings || []);
  const stale = computed(() => !!run.value && run.value.context.revision !== ctx.value.revision);
  const prompts = computed(() => service.recommend(ctx.value));
  const rows = computed(() => results.value.filter(f => view.filter === '全部' ||
    (view.filter === '长时间停车' ? f.event.kind === '停车' && longEnough(f.event,run.value.rules) : f.priority === view.filter)));
  const picked = computed(() => rows.value.find(f => f.id === view.selected));
  const error = ref('');
  const asking = ref(false);
  const sending = ref('');
  function respond(question: string, reply: string) {
    const current = run.value;
    if (session.plan) session.plan.turns.push({ role:'user', text:question },{ role:'agent', text:reply });
    else if (current) current.exchanges.push({ question, reply });
    else (session.intro ||= []).push({ role:'user', text:question },{ role:'agent', text:reply });
    store.save(session);
  }
  function savePoint(value: PlaceDraft & {position:Point}) {
    if (!session.point || value.route !== ctx.value.route) return;
    const place = library.put(ctx.value.scope, value, ctx.value.scope.order);
    currentPoint.value = place.id;
    session.point = undefined;
    editingPoint.value = false;
    respond('确认“' + place.name + '”，半径 ' + place.radius + ' 米。',
      '已存入“' + place.route + '”的风险点知识库。' + (session.plan ? '要按刚才的条件继续查吗？' :
        '以后核查这条线路时，我会把它作为客户敏感区域。' + (run.value ? '要用新位置重新查一次吗？' : '')));
  }
  const reveal = ref(0);
  function select(item: Finding, scrollToPoint = true) {
    view.selected = view.reference = item.id;
    view.focus++;
    if (scrollToPoint) reveal.value++;
  }
  function reset() {
    view.selected = view.reference = view.verify = '';
    view.filter = '全部';
    view.draft = '';
    error.value = '';
  }
  function best() {
    const item = rows.value.find(f => f.priority === '优先核查') || rows.value.find(f => f.priority === '需关注') || rows.value[0];
    if (item) select(item, false);
  }
  watch(() => run.value?.analysisId, () => { reset(); if (!active(run.value)) best(); }, { immediate: true });
  watch(() => run.value?.status, (status, previous) => {
    if (status && previous && !active(run.value) && !view.verify && !picked.value && status !== '已取消') best();
  });
  watch(() => view.filter, () => {
    if (!picked.value) { view.reference = view.selected = ''; best(); }
  });
  function discuss(text: string) {
    const context = ctx.value;
    const previous = session.plan;
    const current = run.value;
    const rules = previous?.rules || savedRule.value || current?.rules || context.rules;
    const question = !!previous && asksAboutRules(text);
    const { next, valid, changed } = ruleChange(question ? '' : session.awaitingRule ? '规则：' + text : text, rules);
    const turns = previous?.turns || [];
    turns.push({ role:'user', text });
    if (previous && acceptsRules(text)) {
      store.start(context, rules, turns[0].text);
      view.version = undefined;
      return;
    }
    const saveRule = !/仅本次|只查这单|不保存/.test(text) && (previous?.saveRule || session.awaitingRule || definesRule(text));
    session.awaitingRule = false;
    let reply = confirmText(context, valid ? next : rules, !!previous && changed);
    if (!valid) {
      reply = '这次没有改动条件。请用 1 到 5000 米、1 到 1440 分钟之间的整数。\n' + ruleText(rules) + '按原条件查吗？';
    } else if (previous && !changed && (!saveRule || question)) {
      reply = question
        ? '这两个数只用来筛选值得核对的停靠，不是行业统一标准。光是经过、定位中断，或有匹配凭证的停靠，都不会仅凭距离判为异常。\n' + ruleText(rules) + '按这个范围查吗？'
        : '我还没有开始核查。可以说“改成停车 30 分钟”或“只看水岸”，也可以回复“确认”沿用刚才的条件。';
    }
    if (saveRule && valid && !question) reply = '我理解的规则是：' + ruleText(next);
    if (valid && next.area === '仅风险点' && !context.boundaries.some(b=>b.privatePoint)) {
      reply += '\n这条线路还没有确认过的风险点。可以先告诉我地点。';
    }
    if (saveRule) reply += '\n保存为“' + context.route + '”的线路规则，并核查本单吗？';
    turns.push({ role:'agent', text:reply });
    session.plan = { base:current?.version || 0, rules:valid ? next : rules, turns, saveRule };
    store.save(session);
  }
  function discard(text: string) {
    const turns = session.plan?.turns;
    if (!turns) return;
    turns.push({ role:'user', text }, { role:'agent', text:run.value ? '好，先不重新查。刚才的结果还在，可以接着问。' : '好，先不查。需要时再告诉我想查什么。' });
    const current = run.value;
    if (current) {
      for (let i = 0; i < turns.length; i += 2) {
        current.exchanges.push({ question:turns[i].text, reply:turns[i+1].text });
      }
    } else session.intro = [...(session.intro || []), ...turns];
    session.plan = undefined;
    store.save(session);
    error.value = '';
  }
  function locate(item: Finding) {
    if (!rows.value.some(f => f.id === item.id)) view.filter = '全部';
    select(item, false);
  }
  async function send(input = view.draft) {
    const text = input.trim();
    if (!text || asking.value || active(latest.value)) return;
    if (text === view.draft.trim()) view.draft = '';
    const current = run.value;
    error.value = '';
    if (session.point || reportsPoint(text)) {
      if (session.point && /^(取消|算了|先不|暂不)/.test(text)) {
        session.point = undefined;
        return respond(text,'没有保存这个地点。');
      }
      if (session.point && acceptsRules(text)) {
        editingPoint.value = true;
        return;
      }
      const { draft, reply } = draftPoint(text, ctx.value, session.point, view.reference ? picked.value?.event : undefined);
      session.point = draft;
      return respond(text,reply);
    }
    if (!session.plan && /(?:查看|显示|当前|已保存|用的是什么).{0,8}规则|规则是什么/.test(text)) {
      const rules = savedRule.value;
      return respond(text, rules ? '这条线路已保存的规则是：' + ruleText(rules) : '这条线路还没有自定义规则。' + ruleText(current?.rules || ctx.value.rules));
    }
    if (!session.plan && /^(?:请|我|想|要|帮我|再|来|新建|添加|自定义|定|设置|新增|创建|加|改|修改|一条|一个|条|个|风险|处理|判断)+规则[。！!]*$/.test(text)) {
      session.awaitingRule = true;
      return respond(text,'什么情况下需要核查，发现后希望怎么处理？比如“水岸 100 米内停车超过 20 分钟，通知运营负责人”。');
    }
    if (session.awaitingRule && /^(取消|算了|先不)/.test(text)) {
      session.awaitingRule = false;
      return respond(text,'好的，线路规则不变。');
    }
    if (session.plan && /^(取消|算了|先不查|暂不分析|不用查|先不分析|暂时不查)/.test(text)) return discard(text);
    if (session.plan || session.awaitingRule || !current || definesRule(text) || wantsNewAnalysis(text)) return discuss(text);
    const filter = filterOf(text);
    const named = referenceOf(text, current.findings);
    const unknown = !named && /(?:第|#|编号)\s*[一二两三四五六七八九十\d]+/.test(text);
    const overview = /摘要|总结|汇总|整单|全程/.test(text);
    if (!filter && named) locate(named);
    const findingId = filter || overview || unknown ? undefined : view.reference;
    asking.value = true;
    sending.value = text;
    try {
      let reply: string;
      if (filter) {
        view.filter = filter;
        const matches = rows.value.map(f => '#' + f.event.number + ' ' + f.event.address);
        reply = !matches.length ? '没有符合条件的记录。回复“查看全部”可以恢复所有点位。'
          : (filter === '全部' ? '已恢复全部线索' : '地图上已筛出' + (filter === '长时间停车' ? '停车' + timeRule(current.rules) + '的记录' : '“' + filter + '”的记录')) +
            '，共 ' + matches.length + ' 处：' + matches.join('、') + '。';
      } else if (unknown) {
        reply = '本次分析没有这个编号，请核对地图上的点位编号。';
      } else {
        reply = await service.ask(current, text, findingId);
      }
      current.exchanges.push({ question: text, reply, findingId });
      store.save(session);
    } catch {
      error.value = '本次追问未完成，请重试。';
      if (!view.draft) view.draft = text;
    } finally {
      sending.value = '';
      asking.value = false;
    }
  }
  return reactive({ ctx, session, latest, run, stale, plan, view, prompts, rows, picked, asking, sending, error, reveal, select, locate,
    savedRule, savePoint, currentPoint, editingPoint,
    send, cancel: () => store.cancel(latest.value), save: () => store.save(session) });
}

export type Insight = ReturnType<typeof useInsight>;
