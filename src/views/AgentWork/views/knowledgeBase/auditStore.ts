// 运单 AI 审核 · 交互状态（模块级 reactive 单例，与 assetMapStore / sensitiveAreaStore 同一套约定）
import { computed, reactive } from 'vue';

import {
  CRITERIA, CRIT_GROUPS, DIM_LABEL, activeCriterionIds, isCriterionOn, resolveRules, unmetDetails,
  worstCoveredDim,
} from './auditRules';
import {
  computeKpi,
  getAuditWaybills,
  DISPOSITION_LABEL,
  type AiFeedback,
  type AuditDisposition,
  type AuditVerdict,
  type AuditWaybill,
  type AuditDimension,
  type HumanDecision,
} from './auditMockData';

/** 队列筛选 */
export type AuditFilter = 'all' | 'pass' | 'reject' | 'review' | 'queued';

/** 筛选档位（航哥 2026-11-27 定：只留这五类，按 AI 审核结论分） */
export const AUDIT_FILTERS: { id: AuditFilter; label: string }[] = [
  { id: 'all', label: '全部' },
  { id: 'pass', label: 'AI审核通过' },
  { id: 'reject', label: 'AI审核驳回' },
  { id: 'review', label: '需人工审核' },
  { id: 'queued', label: '待识别' },
];

export const auditState = reactive({
  waybills: getAuditWaybills(),
  selectedId: '',
  /** 默认只列需要人处理的单：AI 已通过的不在视野里，只在 KPI 上给个数 */
  filter: 'all' as AuditFilter,
});

/** KPI 全部从样本池实时推导：点一次审批，四张卡立刻刷新 */
export const auditKpi = computed(() => computeKpi(auditState.waybills));

function matchFilter(w: AuditWaybill, filter: AuditFilter): boolean {
  // 待识别 = 还没出结论的单（含 queued 与 recognizing 两个中间态）
  if (filter === 'queued') return w.status !== 'audited';
  if (filter === 'all') return true;
  // 其余三档直接按 AI 审核结论分：通过 / 驳回 / 需人工审核
  return w.status === 'audited' && w.disposition === filter;
}

/** 每个筛选档的单数（chip 上直接显示，让人一眼看到"只有 N 单要我管"） */
export const auditFilterCounts = computed(() => {
  const counts = {} as Record<AuditFilter, number>;
  AUDIT_FILTERS.forEach((f) => {
    counts[f.id] = auditState.waybills.filter((w) => matchFilter(w, f.id)).length;
  });
  return counts;
});

// ============ 识别进度（航哥 2026-11-27：审核不会那么快，队列里要能看到待识别 / 识别中）============

/** 识别阶段文案，与导入弹窗原来的四步保持同一套口径，多加一步核验 */
export const RECOG_STAGES = [
  '解析文件与拍摄信息',
  '按拍照节点自动归位',
  '识别车牌、篷布与唛头',
  '核验单据与地磅重量',
  '生成审核结论',
];
const RECOG_STEP_MS = 900;

/**
 * 定时器走一层间接：浏览器里用 window.*，Node 断言环境里没有 window。
 * 不这么做的话，识别流程完全无法在断言里验证——而它恰恰是最容易被改坏的部分。
 */
const setInt: (fn: () => void, ms: number) => number =
  typeof window !== 'undefined' ? (fn, ms) => window.setInterval(fn, ms) : (fn, ms) => setInterval(fn, ms) as unknown as number;
const clearInt: (id: number) => void =
  typeof window !== 'undefined' ? (id) => window.clearInterval(id) : (id) => clearInterval(id);

/** 每单的识别进度：0-100 与当前阶段文案。出结论后即删除，不留垃圾状态 */
export const recogState = reactive({
  progress: {} as Record<string, number>,
  stage: {} as Record<string, string>,
});

const recogTimers = new Map<string, number>();

/** 判定依据的展示模型：两种来源统一成一个形状，组件不用关心单据是导入的还是内置样本 */
export interface VerdictBasis {
  /** true = 有第③层引擎算出的完整过程（导入单）；false = 内置样本，只有定稿结论与异常事实 */
  evaluated: boolean;
  disposition: AuditDisposition;
  countedCount: number;
  metCount: number;
  hasExemption: boolean;
  /** 图片质量不合格/存疑（转人工的触发条件之一） */
  hasQualityIssue: boolean;
  /** 存疑 / 识别不到 / 无法比对的项（转人工的触发条件之一，航哥 2026-11-30） */
  uncertain: string[];
  reason: string;
  /** sub（齐全/识别小类）已随两小类合并删除，与 UnmetDetail 保持一致 */
  items: { id: string; label: string; group: string; detail?: string }[];
}

/**
 * 取一单的判定依据。
 *
 * 【2026-11-28 起 UI 休眠】航哥把详情页的「判定依据」块删了，结果区只留
 * AI识别结果（原「核验结果」）。本函数保留（同
 * stepAuditWaybill 先例，断言仍在 test/auditStore.check.ts 里跑），勿当死代码删。
 *
 * ⚠️ 内置样本**不能**用当前规则重算：面板上明确写着「已出结论的运单按当时的规则定稿，
 * 不回溯改动」，而 46 张内置样本是旧引擎（按 important 分级驳回）手写的定稿数据。
 * 实测拿新引擎重算有 20 张对不上（14 张因「图片质量合格」由 pass 翻成 reject），
 * 直接渲染就会出现「横幅写通过、判定依据写未达标 1 条」的自相矛盾。
 * 所以内置样本只摆事实：本单结论 + 哪些维度不合格，不编造引擎计算过程。
 */
export function verdictBasisOf(w: AuditWaybill): VerdictBasis {
  const ev = w.evaluation;
  if (ev) {
    return {
      evaluated: true,
      disposition: ev.disposition,
      countedCount: ev.countedCount,
      metCount: ev.metCount,
      hasExemption: ev.hasExemption,
      hasQualityIssue: ev.hasQualityIssue,
      uncertain: ev.uncertain,
      reason: ev.reason,
      items: unmetDetails(ev),
    };
  }
  const bad = w.dimensions.filter(
    (d) => d.verdict === 'fail' || d.verdict === 'warn' || d.verdict === 'undetermined');
  return {
    evaluated: false,
    disposition: w.disposition,
    countedCount: 0,
    metCount: 0,
    hasExemption: w.dimensions.some((d) => d.dim === 'exemption' && d.verdict === 'pass'),
    hasQualityIssue: w.dimensions.some((d) => d.dim === 'quality'
      && (d.verdict === 'fail' || d.verdict === 'warn' || d.verdict === 'undetermined')),
    uncertain: w.dimensions
      .filter((d) => d.verdict === 'warn' || d.verdict === 'undetermined')
      .map((d) => d.dim),
    reason: bad.length
      ? `${bad.length} 项核验未通过：${bad.map((d) => d.detail).join('；')}`
      : '各项核验均未检出异常',
    items: bad.map((d) => ({
      id: d.dim,
      label: DIM_LABEL[d.dim] ?? d.label,
      group: '',
      sub: '',
      detail: d.detail,
    })),
  };
}

export function recogProgress(id: string): number {
  return recogState.progress[id] ?? 0;
}
export function recogStage(id: string): string {
  return recogState.stage[id] ?? RECOG_STAGES[0];
}
/** 队列/详情统一的状态文案 */
export function recogLabel(w: AuditWaybill): string {
  if (w.status === 'queued') return '待识别';
  if (w.status === 'recognizing') return '识别中';
  return '已识别';
}

/**
 * 让一单从「待识别」跑到「已识别」。
 * 第一拍翻成 recognizing，之后每拍推进一个阶段；跑完调用 apply 落结论并置 audited。
 * apply 延后执行是刻意的——结论在识别跑完那一刻才出现，界面上才看得到"系统正在审"。
 */
export function beginRecognition(id: string, apply: () => void, stepMs = RECOG_STEP_MS) {
  const w = auditState.waybills.find((x) => x.id === id);
  if (!w) return;
  const prev = recogTimers.get(id);
  if (prev) clearInt(prev);
  w.status = 'queued';
  recogState.progress[id] = 0;
  recogState.stage[id] = RECOG_STAGES[0];
  let step = 0;
  const timer = setInt(() => {
    step += 1;
    if (step === 1) w.status = 'recognizing';
    if (step > RECOG_STAGES.length) {
      clearInt(timer);
      recogTimers.delete(id);
      apply();
      w.status = 'audited';
      delete recogState.progress[id];
      delete recogState.stage[id];
      return;
    }
    recogState.stage[id] = RECOG_STAGES[step - 1];
    recogState.progress[id] = Math.round((step / RECOG_STAGES.length) * 100);
  }, stepMs);
  recogTimers.set(id, timer);
}

/** 导入单入队：先以「待识别」出现，识别跑完再落结论（不再在弹窗里假装跑进度） */
export function addImportedWaybillsPending(
  list: AuditWaybill[],
  results: Record<string, { dimensions: AuditDimension[]; disposition: AuditDisposition; summary: string }>,
  stepMs = RECOG_STEP_MS,
) {
  if (!list.length) return;
  auditState.waybills.unshift(...list);
  // 切到「待识别」，让导入的单立刻进入视野并能看到进度跑动
  auditState.filter = 'queued';
  auditState.selectedId = list[0].id;
  list.forEach((w) => beginRecognition(w.id, () => {
    const r = results[w.id];
    if (!r) return;
    w.dimensions = r.dimensions;
    w.disposition = r.disposition;
    w.summary = r.summary;
    // 出结论这一刻快照当前勾选：之后规则再改，这单的结论与展示都不跟着变（航哥 2026-11-30）
    w.ruleSnapshot = activeCriterionIds();
  }, stepMs));
}

/** 当前筛选下的队列；待确认优先、其次异常、最后按运单号倒序 */
export const auditQueue = computed(() => {
  const rank = (w: AuditWaybill) => {
    if (w.status === 'queued') return 3;
    if (w.human === 'pending' && w.disposition !== 'pass') return 0;
    if (w.human === 'pending') return 1;
    return 2;
  };
  return auditState.waybills
    .filter((w) => matchFilter(w, auditState.filter))
    .slice()
    .sort((a, b) => rank(a) - rank(b) || b.id.localeCompare(a.id));
});

export const selectedWaybill = computed(
  () => auditState.waybills.find((w) => w.id === auditState.selectedId) ?? auditQueue.value[0] ?? null,
);

/**
 * 队列卡上的「异常 N 项」。**必须与详情页 AI识别结果同口径**，
 * 否则同一单会出现"队列卡写异常 3 项、详情只列 2 项"的自相矛盾。
 * 详情已改为按条目展示（displayChecks），这里就跟着走 checkIssueCount。
 */
export function abnormalDimCount(w: AuditWaybill): number {
  return checkIssueCount(w);
}

// ============ AI识别结果：与「审核规则」逐条镜像（航哥 2026-11-30 定）============

/**
 * AI识别结果里一条记录 = 审核规则里的一个条目。
 *
 * 之前是按**维度**展示（13 张卡、DIM_LABEL 命名、DIM_ORDER 排序），与规则面板
 * （21 个条目、criterion label 命名、CRITERIA 排序）是两套完全不同的口径，
 * 同一件事两个名字：规则叫「重量一致」，结果叫「地磅重量」；规则叫「无作假痕迹」，
 * 结果叫「防作假检测」。现在统一成"规则里有什么、这里就显示什么"。
 */
export interface AuditCheck {
  /** 判定标准 id，与规则面板一一对应 */
  id: string;
  /** 显示名。装货/卸货两组条目同名，加「装货·」「卸货·」前缀区分 */
  label: string;
  group: string;
  verdict: AuditVerdict;
  /** 理由，**≤15 字**（航哥 2026-11-30：理由一定要控制在最长 15 个字以内） */
  reason: string;
  notice?: string;
}

/** 理由字数上限。超了就在源头改文案，不要靠截断兜底——截断只会把话说半句 */
export const REASON_MAX = 15;

/** 兜底截断：源头文案应当已经合规，这里只防未来有人写了超长文案把版式撑坏 */
export function clampReason(s: string): string {
  const t = (s ?? '').replace(/\s+/g, ' ').trim();
  const chars = [...t];
  return chars.length <= REASON_MAX ? t : chars.slice(0, REASON_MAX - 1).join('') + '…';
}

/**
 * 条目显示名：**直接用审核规则里的条目名，不加任何前缀**（航哥 2026-11-30）。
 * 曾给装货/卸货两组的同名条目加「装货·」「卸货·」前缀，理由是两边重名会混；
 * 但条目已经分组渲染在「装货」「卸货」两个组标题下面了，前缀属于重复信息，去掉更干净。
 * 函数保留（而不是各处直接写 c.label）是为了口径单点：将来若要恢复前缀只改这一处。
 */
export function checkLabelOf(c: { label: string; group: string }): string {
  return c.label;
}

/**
 * AI识别结果的全部条目：**顺序 = CRITERIA 顺序 = 规则面板顺序**，
 * 未勾选的条目不出现（与规则面板勾选实时联动）。
 */
/**
 * 这单该按哪一批判定标准展示。
 *
 * **已出结论的运单一律按出结论时的快照**（航哥 2026-11-30：「不变，并且展示也不应该跟随」）——
 * 规则后来取消勾选、甚至删条目，老单的识别结果都不动，否则同一单今天看 21 项、明天看 19 项，
 * 结论与卡片也会互相打脸。只有还没出结论的（待识别 / 识别中）才跟随当前规则，
 * 因为那时展示的是「将会查哪些项」。
 */
function activeIdsOf(w: AuditWaybill): Set<string> {
  return new Set(w.ruleSnapshot ?? activeCriterionIds());
}

export function displayChecks(w: AuditWaybill): AuditCheck[] {
  // 双保险：即便某个旧快照里存了未上线条目的 id，也不显示——功能没上线就不该出现空卡
  return CRITERIA.filter((c) => !c.notOnline && activeIdsOf(w).has(c.id)).map((c) => {
    const d = worstCoveredDim(c, w.dimensions);
    return {
      id: c.id,
      label: checkLabelOf(c),
      group: c.group,
      verdict: (d?.verdict ?? 'skipped') as AuditVerdict,
      reason: clampReason(d?.detail ?? ''),
      ...(d?.notice ? { notice: d.notice } : {}),
    };
  });
}

/** 某一组的条目（UI 按 装货 / 卸货 / 一致性 / 通用 四组分别加小标题） */
export function checksOfGroup(w: AuditWaybill, group: string): AuditCheck[] {
  return displayChecks(w).filter((c) => c.group === group);
}

/**
 * 按 CRIT_GROUPS 顺序分好组、且**空组不出现**的条目清单，供 UI 直接 v-for。
 * 审核台详情用它做展示映射（原来两处各写一遍 map/filter，
 * 分组顺序或"空组要不要显示"改一处漏一处就会两边不一致。
 */
export function checkGroups(w: AuditWaybill): { group: string; items: AuditCheck[] }[] {
  return CRIT_GROUPS.map((g) => ({ group: g, items: checksOfGroup(w, g) })).filter((x) => x.items.length > 0);
}

/** 异常条目数（fail / warn / undetermined，skipped 不算） */
export function checkIssueCount(w: AuditWaybill): number {
  return displayChecks(w).filter((c) => c.verdict === 'fail' || c.verdict === 'warn' || c.verdict === 'undetermined').length;
}

export function checkSkippedCount(w: AuditWaybill): number {
  return displayChecks(w).filter((c) => c.verdict === 'skipped').length;
}

/**
 * AI识别结果的**分组折叠视图**（航哥 2026-12-01）。
 *
 * 起因：17 项条目全部铺开有 6~7 行方块，把下方「照片」区顶得很远，看单要一直往下划。
 * 做法不是砍信息，而是**按组折叠**：
 *   - 有异常的组默认展开（要看的就是它）；全合格的组默认收起，收成一行摘要；
 *   - 收起状态下仍能看到问题——异常组把理由去重后写进 preview（前 2 条 + 「等 N 条」），
 *     全合格组写「N 项合格 · M 项不适用」。**折叠只是省地方，不是藏结论。**
 * 审核台详情用它做分组折叠，口径只此一处（禅模式已下线）。
 */
export interface CheckGroupView {
  group: string;
  items: AuditCheck[];
  /** 组内异常条目数（fail / warn / undetermined，skipped 不算） */
  issueCount: number;
  /** 组内不适用条目数 */
  skippedCount: number;
  /** 组内没有异常 → 默认折叠 */
  allPass: boolean;
  /** 折叠时显示的一句摘要 */
  preview: string;
}

export function checkGroupViews(w: AuditWaybill): CheckGroupView[] {
  return checkGroups(w).map((g) => {
    const issues = g.items.filter((c) => c.verdict === 'fail' || c.verdict === 'warn' || c.verdict === 'undetermined');
    const skippedCount = g.items.filter((c) => c.verdict === 'skipped').length;
    const passCount = g.items.length - issues.length - skippedCount;
    // 异常组：理由去重后给前 2 条（装卸货同名条目理由相同，不去重会刷屏）
    const reasons = [...new Set(issues.map((c) => c.reason).filter(Boolean))];
    const preview = issues.length
      ? reasons.slice(0, 2).join('；') + (reasons.length > 2 ? ` 等 ${reasons.length} 条` : '')
      : [passCount ? `${passCount} 项合格` : '', skippedCount ? `${skippedCount} 项不适用` : ''].filter(Boolean).join(' · ') || '本轮无判定项';
    return { group: g.group, items: g.items, issueCount: issues.length, skippedCount, allPass: issues.length === 0, preview };
  });
}

/** 默认折叠的组：全合格的收起，有异常的展开 */
export function defaultCollapsedGroups(w: AuditWaybill): string[] {
  return checkGroupViews(w).filter((g) => g.allPass).map((g) => g.group);
}

/** ①-⑳。航哥 2026-11-30：结论不限条数，异常有几条就列几条，所以编号池要够用 */
const CIRCLED = Array.from({ length: 20 }, (_, i) => String.fromCharCode(0x2460 + i));

/**
 * AI审核结论的**固定格式**（航哥 2026-11-30 定：单行编号）。
 *
 *   AI审核驳回：① 缺盖后·后右照片 ② 唛头批号与系统不符 ③ 挂车号与系统不符
 *   AI审核通过：19 项标准全部满足
 *   需人工审核：① 检出线下审批截图 ② 批次号存疑
 *
 * 组装规则（三个输入全部来自 displayChecks，不另算一套）：
 *   1. 前缀 = DISPOSITION_LABEL[disposition]，与队列卡右上角、KPI 用词一致；
 *   2. 条目 = 异常项（fail/warn/undetermined），**按规则面板顺序全部列出**，
 *      每条就是该条目的 reason（≤15 字）。不限条数（航哥 2026-11-30），不再写「等 N 项」；
 *   3. **必须按理由去重**：装货/卸货同名条目读的是同一个维度、理由完全一样，
 *      不去重会出现「① 缺盖后·后右照片 ② 缺盖后·后右照片」这种自我重复；
 *   4. 转人工审核时，若检出线下审批截图，它固定排在 ①——那是这单转人工而不是驳回的原因；
 *   5. 通过时不编号，直接写满足了几项（skipped 的不计入，本轮没判的不算"满足"）。
 */
export function conclusionText(w: AuditWaybill): string {
  if (w.status !== 'audited') return w.summary;   // 待识别 / 识别中：还没有结论，沿用原文案
  const label = DISPOSITION_LABEL[w.disposition];
  const checks = displayChecks(w);
  if (w.disposition === 'pass') {
    const judged = checks.filter((c) => c.verdict !== 'skipped').length;
    return `${label}：${judged} 项标准全部满足`;
  }
  const items: string[] = [];
  const exemptHit = checks.some((c) => c.id.endsWith('_exempt') && c.verdict === 'pass');
  if (w.disposition === 'review' && exemptHit) items.push('检出线下审批截图');
  // ⚠️ 必须按理由文本去重：装货与卸货的同名条目读的是**同一个维度**
  // （completeness / plate / mark …都是每单一份，不分装卸货），所以两条的 reason 完全相同。
  // 不去重就会出现「① 缺盖后·后右照片 ② 缺盖后·后右照片」，而且「等 N 项」把重复也算进去
  // ——实测 WB20261114007 只有 3 个真问题，却报成「等 4 项」。
  const seen = new Set<string>();
  for (const c of checks) {
    if (c.verdict !== 'fail' && c.verdict !== 'warn' && c.verdict !== 'undetermined') continue;
    if (!c.reason || seen.has(c.reason)) continue;
    seen.add(c.reason);
    items.push(c.reason);
  }
  if (!items.length) items.push('未达通过标准');
  // 不限条数（航哥 2026-11-30）：全部列出，不再截断成 3 条 +「等 N 项」。
  // ⚠️ 编号池用尽时**不能退回「·」**：理由文本自带间隔号（如「缺盖后·后右照片」），
  // 用「·」当编号会让"按编号切分"的断言把一条理由切成两段（实测切出 7 段、实际 5 条）。
  // 退回「N.」形式，与理由里的任何字符都不冲突。①-⑳ 共 20 个，21 条判定项全异常才会用到兜底。
  return `${label}：${items.map((s, i) => `${CIRCLED[i] ?? `${i + 1}.`} ${s}`).join(' ')}`;
}

// ⚠️ 这里原有三个维度级函数（displayDimensions / passDimensions / effectiveDimensions），
// 2026-11-30 已删除。原因：v15 起 AI识别结果改为按**判定标准条目**展示（displayChecks），
// 这三个函数在 src 里已无任何调用点，只有测试在钉它们；而 displayDimensions 走的是
// 实时 isDimEnabled，与 abnormalDimCount 走的**快照**口径分叉，留着就是"同一单两处数字对不上"的隐患。
// 需要"定稿全量维度"时直接用 w.dimensions，不要再包一层。


export function setAuditFilter(filter: AuditFilter) {
  auditState.filter = filter;
  // 切筛选后若当前单不在队列里，落到队列首单
  if (!auditQueue.value.some((w) => w.id === auditState.selectedId)) {
    auditState.selectedId = auditQueue.value[0]?.id ?? '';
  }
}

export function selectAuditWaybill(id: string) {
  auditState.selectedId = id;
}

/** 上一单 / 下一单（在当前筛选队列内循环） */
export function stepAuditWaybill(delta: 1 | -1) {
  const queue = auditQueue.value;
  if (queue.length === 0) return;
  const idx = queue.findIndex((w) => w.id === (auditState.selectedId || queue[0]?.id));
  const next = (idx + delta + queue.length) % queue.length;
  auditState.selectedId = queue[next].id;
}

/** 跳到下一条待确认单（审批提交后自动前进）；没有则停在原单 */
export function gotoNextPending() {
  const queue = auditQueue.value;
  const idx = queue.findIndex((w) => w.id === auditState.selectedId);
  for (let i = 1; i <= queue.length; i += 1) {
    const cand = queue[(idx + i) % queue.length];
    if (cand.human === 'pending' && cand.status === 'audited') {
      auditState.selectedId = cand.id;
      return true;
    }
  }
  return false;
}

export interface AuditDecisionInput {
  decision: HumanDecision;
  feedback: AiFeedback;
  comment: string;
  auditor: string;
}

/** 落审批结论；返回受影响运单便于调用方做提示 */
export function submitAuditDecision(id: string, input: AuditDecisionInput): AuditWaybill | null {
  const target = auditState.waybills.find((w) => w.id === id);
  if (!target || target.status !== 'audited') return null;
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  target.human = input.decision;
  target.feedback = input.feedback;
  target.comment = input.comment.trim();
  target.auditor = input.auditor;
  target.auditedAt = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
  return target;
}

/** 撤销人工审批，回到待确认（演示时可反复走流程） */
export function resetAuditDecision(id: string) {
  const target = auditState.waybills.find((w) => w.id === id);
  if (!target) return;
  target.human = 'pending';
  target.feedback = '';
  target.comment = '';
  target.auditor = '';
  target.auditedAt = '';
}

export const DISPOSITION_TONE: Record<AuditDisposition, { label: string; bar: string; chip: string }> = {
  reject: { label: 'AI审核驳回', bar: 'bg-red-600', chip: 'border-red-200 bg-red-50 text-red-700' },
  review: { label: '需人工审核', bar: 'bg-amber-500', chip: 'border-amber-200 bg-amber-50 text-amber-700' },
  pass: { label: 'AI审核通过', bar: 'bg-emerald-600', chip: 'border-emerald-200 bg-emerald-50 text-emerald-700' },
};

// ============ 规则驱动：客户勾选什么，就只呈现什么 ============

/** 该单当前生效的规则（模板 + 槽位 + 维度） */
export function waybillRules(w: AuditWaybill) {
  return resolveRules(w.cargo);
}

// ============ 批量导入（照片 + 运单信息 → 识别 → 入队）============

export const importState = reactive({
  open: false,
  /** 解析中的进度文案（分步执行，与项目既有演示节奏一致） */
  stage: '' as string,
  running: false,
});

export function openImport() {
  importState.open = true;
}
export function closeImport() {
  if (importState.running) return;
  importState.open = false;
  importState.stage = '';
}

/** 导入的运单插到队列最前（状态为待识别）；筛选切回「全部」，保证新单一定在视野里 */
export function addImportedWaybills(list: AuditWaybill[]) {
  auditState.waybills.unshift(...list);
  auditState.filter = 'all';
  if (list[0]) auditState.selectedId = list[0].id;
  return list.length;
}

/** 导入单占比（审核台头部提示用） */
export const importedCount = computed(
  () => auditState.waybills.filter((w) => w.origin === 'import').length,
);
