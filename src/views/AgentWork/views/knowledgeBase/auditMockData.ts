/**
 * 运单审核演示数据层：48 单样本池（2 单含完整影像 + 46 单常规样本）+ 导入单的维度合成 + KPI 聚合。
 * 数据全部虚构，与真实客户无关；真实客户关键词一个都不许出现（有断言守着）。
 *
 * ⚠️ 本文件于 2026-11-30 因误操作被覆盖，由 esbuild bundle + dist 全量构建重建。
 * 重建时丢失又补回的内容：TS 类型标注、export 关键字、import 头，
 * 以及被 tree-shake 掉的 9 个导出（FIELD_SOURCE_LABEL / fieldSource / VERDICT_LABEL /
 * DISPOSITION_LABEL / HUMAN_LABEL / FEEDBACK_LABEL / SAMPLE_IMAGE_RATIOS / photoRatio / auditImageUrl）。
 * 代码逻辑、演示数据与注释由 bundle 原样保留（esbuild 不剥注释）。
 */
import {
  CRITERIA,
  DIM_LABEL,
  DIM_RULES,
  criterionVerdictOf,
  dimHasActiveCriterion,
  evaluatePass,
  isCriterionOn,
  type CriterionResult,
  type PassEvaluation,
} from './auditRules';
// 仅类型导入，编译期擦除，不构成运行时循环依赖
import type { PhotoInsight } from './photoInsights';

// ============ 基础类型 ============

/** 维度判定五态 */
export type AuditVerdict = 'pass' | 'fail' | 'warn' | 'undetermined' | 'skipped';
/** 单据结论三态 */
export type AuditDisposition = 'pass' | 'reject' | 'review';
/** 单据在流水线里的状态：已出结论 / 排队待识别 / 识别中 */
export type AuditStatus = 'audited' | 'queued' | 'recognizing';
/** 人工处理结论 */
export type HumanDecision = 'pending' | 'approved' | 'rejected' | 'offline';
/** 人工对 AI 判定的反馈；'' 表示还没给 */
export type AiFeedback = '' | 'correct' | 'wrong' | 'offline';

export interface AuditDimension {
  dim: string;
  label: string;
  important: boolean;
  verdict: AuditVerdict;
  /** 一句话本单事实，≤22 字，句式「对象 + 判定 + 关键值」；不写规则解释、不写识别过程 */
  detail: string;
  confidence: number;
  /** 补充标识，例如「系统未传车牌号」——结论仍判一致，但要让人看出没真比对过 */
  notice?: string;
}

export interface PhotoSlot {
  slot: string;
  /** 对应审核规则里的槽位 id（内置样本有；导入单的部分槽位可缺省） */
  ruleId?: string;
  /** 材料归类：mark 唛头 / doc 单据 …… 用于照片区按材料分块 */
  kind?: string;
  files: string[];
  count: number;
  missing?: boolean;
  note?: string;
}

export interface AuditWaybill {
  id: string;
  plate: string;
  trailerPlate: string;
  /** 字段来源：AI 识别补全 / 人工录入 / 客户系统推送。只有非 push 才在界面上打标 */
  fieldSources: Partial<Record<'plate' | 'trailerPlate' | 'batchNo', FieldSource>>;
  cargo: string;
  batchNo: string;
  pieces: string;
  /** 运单登记重量。**必须是毛重口径**（航哥 2026-11-30 深夜定：重量只返一个值，就是毛重） */
  weight: string;
  loadPlace: string;
  unloadPlace: string;
  carrier: string;
  loadTime: string;
  pushTime: string;
  status: AuditStatus;
  /**
   * 出结论时的审核规则快照。已出结论的单**展示与结论都按这份快照**，不跟随后续规则调整；
   * 只有待识别 / 识别中的单才跟随当前规则（见 auditStore.activeIdsOf）。
   */
  ruleSnapshot?: string[];
  hasImages: boolean;
  loadSlots: PhotoSlot[];
  unloadSlots: PhotoSlot[];
  videos: { file: string; label: string; duration: string }[];
  disposition: AuditDisposition;
  summary: string;
  dimensions: AuditDimension[];
  human: HumanDecision;
  feedback: AiFeedback;
  comment: string;
  auditor: string;
  auditedAt: string;
  /** 来源：客户系统推送 / 本地导入。内置样本不写（视为推送） */
  origin?: 'push' | 'import';
  /** 导入单才有：由 synthesizeAudit 现算并存下的判定过程。内置样本留空，由 store 按同一口径现算 */
  evaluation?: PassEvaluation;
  /** 单张图片的宽高比覆盖（导入单用 blob 实测值），缺省查 SAMPLE_IMAGE_RATIOS */
  ratios?: Record<string, number>;
  /** 导入单逐张图的识别结论（键为文件名）。内置样本留空，查 photoInsights 的 SAMPLE_INSIGHTS */
  insights?: Record<string, PhotoInsight>;
}

export function routeText(w: Pick<AuditWaybill, 'loadPlace' | 'unloadPlace'>): string {
  return w.loadPlace && w.unloadPlace ? `${w.loadPlace} → ${w.unloadPlace}` : '未提供';
}

export function piecesText(w: Pick<AuditWaybill, 'pieces' | 'weight'>): string {
  if (!w.pieces && !w.weight) return '未提供';
  return `${w.pieces || '—'} · ${w.weight || '—'}`;
}

export function plateText(w: Pick<AuditWaybill, 'plate'>): string {
  return w.plate || '未提供';
}

// ============ 字段来源标识 ============

export type FieldSource = 'ai' | 'manual' | 'push';

export const FIELD_SOURCE_LABEL: Record<FieldSource, string> = {
  ai: 'AI',
  manual: '人工',
  push: '系统推送',
};

/**
 * 车牌 / 挂车 / 批次号的来源。默认 'push'（客户系统推送，不打标）。
 * ⚠️ 会上定的规则（00:24:07）是"客户没填 + AI 识别到**且一致**才挂 AI 标；
 * 识别到但不一致则不挂值、显示『系统未传』"——当前 fieldSources 由造数/导入链路直接给出，
 * "是否一致才挂"这层判断还没在导入链路里落实，接口对接时要补。
 */
export function fieldSource(w: AuditWaybill, key: 'plate' | 'trailerPlate' | 'batchNo'): FieldSource {
  return w.fieldSources?.[key] ?? 'push';
}

export const SLOT_DEFS = [
  "空车",
  "盖前·左前",
  "盖前·右前",
  "盖前·后左",
  "盖前·后右",
  "盖后·左前",
  "盖后·右前",
  "盖后·后左",
  "盖后·后右"
];
export const DIM_DEFS = DIM_RULES.map((d) => ({ dim: d.dim, label: d.label, important: d.defaultImportant }));
export const ALL_CRITERION_IDS = CRITERIA.filter((c) => !c.notOnline).map((c) => c.id);

// ============ 展示用标签表 ============

export const VERDICT_LABEL: Record<AuditVerdict, string> = {
  pass: '通过',
  fail: '不合格',
  warn: '存疑',
  undetermined: '无法判定',
  skipped: '不适用',
};

export const DISPOSITION_LABEL: Record<AuditDisposition, string> = {
  pass: 'AI审核通过',
  reject: 'AI审核驳回',
  review: '需人工审核',
};

export const HUMAN_LABEL: Record<HumanDecision, string> = {
  pending: '待人工确认',
  approved: '人工已通过',
  rejected: '人工已驳回',
  offline: '线下已协商',
};

export const FEEDBACK_LABEL: Record<Exclude<AiFeedback, ''>, string> = {
  correct: '判得对',
  wrong: '判错了',
  offline: '线下已协商',
};

/**
 * 内置两单含真实影像的样本，每张图的宽高比（用于照片区占位，避免加载时跳动）。
 * 键为 `${运单号}/${文件名}`。缺省值 0.75（竖拍）。
 */
export const SAMPLE_IMAGE_RATIOS: Record<string, number> = {
  'WB20261114007/L01.jpg': 0.75,
  'WB20261114007/L02.jpg': 0.6,
  'WB20261114007/L03.jpg': 0.6,
  'WB20261114007/L04.jpg': 0.6,
  'WB20261114007/L05.jpg': 0.6,
  'WB20261114007/L06.jpg': 0.6,
  'WB20261114007/L07.jpg': 0.6,
  'WB20261114007/L08.jpg': 0.6,
  'WB20261114007/L09.jpg': 0.6,
  'WB20261114007/L10.jpg': 0.6,
  'WB20261114007/L11.jpg': 0.6,
  'WB20261114007/L12.jpg': 0.97,
  'WB20261114007/U01.jpg': 0.6,
  'WB20261116012/L01.jpg': 1.78,
  'WB20261116012/L02.jpg': 0.56,
  'WB20261116012/L03.jpg': 0.56,
  'WB20261116012/L04.jpg': 0.56,
  'WB20261116012/L05.jpg': 0.56,
  'WB20261116012/L06.jpg': 0.56,
  'WB20261116012/L07.jpg': 0.56,
  'WB20261116012/L08.png': 3.9,
  'WB20261116012/U01.jpg': 1.78,
  'WB20261116012/U02.jpg': 0.56,
  'WB20261116012/U03.jpg': 0.56,
  'WB20261116012/U04.jpg': 0.56
};

/** 取某张图的宽高比：单据自带 ratios 优先（导入单是 blob 实测值），否则查内置表，再否则 0.75 */
export function photoRatio(w: AuditWaybill, file: string): number {
  return w.ratios?.[file] ?? SAMPLE_IMAGE_RATIOS[`${w.id}/${file}`] ?? 0.75;
}

/** 演示影像的静态路径（脱敏后的样本图） */
export function auditImageUrl(waybillId: string, file: string) {
  return `/demo/audit-images/${waybillId}/${file}`;
}
const IMAGE_SAMPLE_1: AuditWaybill = {
  id: "WB20261114007",
  plate: "冀A8827D",
  // ⚠️ 口径修正（航哥 2026-12-01，v2.5 §12 暴露）：这里原先是空串，但本单 summary 与挂车号维度
  // 都写着「车尾挂车牌与系统记录不一致」——**登记为空就没有"系统值"可不符**，自相矛盾。
  // 根因是一个字段兼作「后台登记值」与「界面展示值」两种语义（2026-11-28 为了演示
  // "AI 识别与系统不一致就不挂值" 而置空）。v2.5 把两者拆开后歧义消失：
  // **本字段就是后台登记基准**（磅单票面印的 冀A2051挂），AI 从车尾照读到的值放在识别卡的字段行里带值状态，
  // "不挂值"只是前台展示规则。故此处恢复登记值，挂车号一致按「识别值与登记不符」判不合格（R2 驳回）。
  trailerPlate: "冀A2051挂",
  fieldSources: {},
  cargo: "棉花",
  batchNo: "72088140095",
  pieces: "152 件",
  // ⚠️ 口径：**毛重** 38.60 吨（航哥 2026-11-30 深夜定：「就 毛重」，重量只返一个值）。
  // 地磅票面三个值是 毛重 38.60t / 皮重 4.80t / 净重 33.80t（33.80 + 4.80 = 38.60）。
  // **历史反复过一次，别再翻**：V1.5 曾裁定用净重 33.80，理由是"单据净重才是整车口径"；
  // 当晚航哥改口只用毛重。关键在于**登记值与识别值必须同源**——两侧都是毛重才自洽，
  // 若一侧毛重一侧净重，凭空 12% 偏差会把每一单的「重量一致」都判成不合格（规则 100% 失效）。
  // 本轮已同步：登记重量、地磅识别值、单据识别值、单据 OCR 票面文字，全部改毛重。
  // 注：唛头上的「净重 250kg/包」是**单件包装规格**，与整车毛重不是一个量纲，保持原样不改。
  weight: "38.60 吨",
  loadPlace: "河北唐山市",
  unloadPlace: "山东济南市",
  carrier: "恒畅物流有限公司",
  loadTime: "2026-11-14 08:12",
  pushTime: "2026-11-14 16:20",
  status: "audited",
  ruleSnapshot: ALL_CRITERION_IDS,
  hasImages: true,
  loadSlots: [
    { slot: "空车", ruleId: "empty", files: ["L01.jpg"], count: 1, note: "车斗清洁无残留" },
    { slot: "盖前·右前", ruleId: "tarp_before_rf", files: ["L02.jpg"], count: 1, note: "车头号牌清晰" },
    { slot: "盖前·左前", ruleId: "tarp_before_lf", files: ["L03.jpg"], count: 1, note: "车头号牌清晰" },
    { slot: "盖前·后左", ruleId: "tarp_before_rl", files: ["L04.jpg"], count: 1, note: "车尾挂车牌可读" },
    { slot: "盖前·后右", ruleId: "tarp_before_rr", files: ["L05.jpg"], count: 1, note: "车尾，未盖篷布" },
    { slot: "盖后·左前", ruleId: "tarp_after_lf", files: ["L07.jpg"], count: 1, note: "篷布已覆盖" },
    { slot: "盖后·右前", ruleId: "tarp_after_rf", files: ["L06.jpg"], count: 1, note: "篷布已覆盖" },
    { slot: "盖后·后左", ruleId: "tarp_after_rl", files: ["L08.jpg", "L09.jpg"], count: 2, note: "车尾篷布已盖（2 张）" },
    { slot: "盖后·后右", ruleId: "tarp_after_rr", files: [], count: 0, missing: true, note: "缺失" },
    { slot: "唛头特写", ruleId: "mark", kind: "mark", files: ["L10.jpg"], count: 1, note: "批号与系统记录末位形近 → 存疑" },
    // 磅单（类型=地磅照片）识别**暂未上线** → 按 v2.5 §07 成因③ 落「不参与核验」分支：
    // 照常识别、照常出识别卡（悬停可见票面信息），但**不作为有效材料、不计入单据张数**。
    // 原先它挂在 doc_weight 单据槽位里当有效证据，与"暂未上线"直接矛盾；重量改由出库单毛重承担。
    { slot: "不参与核验照片（装货区）", kind: "unclassified", files: ["L11.jpg"], count: 1, note: "地磅照片识别暂未上线，仅归档展示" },
    { slot: "出库单", ruleId: "doc_outbound", kind: "doc", files: ["L12.jpg"], count: 1, note: "批次 ✓｜垛位号可读｜司机栏挂车牌与系统一致" }
  ],
  unloadSlots: [
    { slot: "送货单", ruleId: "doc_delivery", kind: "doc", files: ["U01.jpg"], count: 1, note: "批次 ✓｜上车号 ✓｜收货方与运单一致" }
  ],
  videos: [{ file: "U.mp4", label: "卸货照片 / 视频", duration: "00:14" }],
  disposition: "reject",
  summary: "缺盖后·后右照片；唛头批号与系统记录存疑（末位形近）；车尾挂车牌与系统记录不一致（同为超牌、号码不同）。建议驳回补传。",
  dimensions: [
    { dim: "completeness", label: "拍照方位识别", important: true, verdict: "fail", detail: "缺盖后·后右照片", confidence: 88 },
    { dim: "batch", label: "批次号", important: true, verdict: "warn", detail: "批号与系统不符，疑掉位", confidence: 72 },
    { dim: "pieces", label: "件数", important: true, verdict: "pass", detail: "单据件数与登记一致", confidence: 95 },
    // 识别值与登记值明确不符（冀A2057挂 vs 登记 冀A2051挂）→ **不合格 R2 驳回**，不是存疑。
    // 存疑只留给形近掉位那种"系统分不清真错还是误识"的情形（对照本单批次号 warn）。
    { dim: "trailer", label: "挂车号", important: true, verdict: "fail", detail: "挂车牌与登记不符，疑换挂", confidence: 88 },
    { dim: "tarp", label: "篷布覆盖", important: true, verdict: "pass", detail: "盖后 3 面已盖篷布", confidence: 93 },
    { dim: "mark", label: "唛头", important: true, verdict: "pass", detail: "1 张，包装标识清晰", confidence: 98 },
    { dim: "doc", label: "单据信息", important: true, verdict: "pass", detail: "单据齐全，各项一致", confidence: 96 },
    // 重量来源改为**单据毛重**（出库单 L12 票面 38.60 吨）：地磅照片识别暂未上线，
    // 磅单 L11 已按 v2.5 §07 成因③ 判「无需识别、非有效材料」，不能再拿它当判定证据。
    { dim: "weighbridge", label: "地磅重量", important: true, verdict: "pass", detail: "单据毛重38.6t与登记一致", confidence: 95 },
    // 号牌检出与号牌一致性是两条独立的卡（航哥 2026-11-30 拆维度）：
    // 前者说"几张图读到号牌"，后者说"读到的对不对"。
    { dim: "plateDetect", label: "号牌检出", important: false, verdict: "pass", detail: "5图检出车牌号", confidence: 96 },
    { dim: "plate", label: "车牌号", important: true, verdict: "pass", detail: "冀A8827D与登记一致", confidence: 98 },
    { dim: "antifake", label: "防作假检测", important: true, verdict: "pass", detail: "14个文件无重复，未见AI痕迹", confidence: 99 },
    { dim: "video", label: "视频识别", important: false, verdict: "pass", detail: "1 段，抽帧检出车牌号", confidence: 99 },
    { dim: "exemption", label: "线下审批截图", important: false, verdict: "skipped", detail: "材料齐全，无需豁免", confidence: 100 },
    { dim: "quality", label: "图片质量检测", important: false, verdict: "pass", detail: "全部清晰", confidence: 95 }
  ],
  human: "pending",
  feedback: "",
  comment: "",
  auditor: "",
  auditedAt: ""
};
const IMAGE_SAMPLE_2: AuditWaybill = {
  id: "WB20261116012",
  plate: "苏K92T51",
  trailerPlate: "苏K3308挂",
  // 该单系统未推车牌，由 AI 从车头照片与确认书识别 → 界面上打「AI」标
  fieldSources: { plate: "ai", trailerPlate: "ai" },
  cargo: "纺织品",
  batchNo: "",
  pieces: "36 件",
  weight: "19.20 吨",
  loadPlace: "江苏徐州市",
  unloadPlace: "浙江杭州市",
  carrier: "通达供应链管理有限公司",
  loadTime: "2026-11-16 07:40",
  pushTime: "2026-11-16 09:05",
  status: "audited",
  ruleSnapshot: ALL_CRITERION_IDS,
  hasImages: true,
  loadSlots: [
    { slot: "空车", ruleId: "empty", files: ["L05.jpg"], count: 1, note: "装前铺底，计入空车槽位" },
    { slot: "盖前·左前", ruleId: "tarp_before_lf", files: [], count: 0, missing: true, note: "缺失" },
    { slot: "盖前·右前", ruleId: "tarp_before_rf", files: [], count: 0, missing: true, note: "缺失" },
    { slot: "盖前·后左", ruleId: "tarp_before_rl", files: [], count: 0, missing: true, note: "缺失" },
    { slot: "盖前·后右", ruleId: "tarp_before_rr", files: [], count: 0, missing: true, note: "缺失" },
    { slot: "盖后·左前", ruleId: "tarp_after_lf", files: ["L04.jpg"], count: 1, note: "车头号牌清晰" },
    { slot: "盖后·右前", ruleId: "tarp_after_rf", files: ["L03.jpg"], count: 1, note: "车头号牌清晰" },
    { slot: "盖后·后左", ruleId: "tarp_after_rl", files: ["L02.jpg"], count: 1, note: "车尾远景，篷布已盖" },
    { slot: "盖后·后右", ruleId: "tarp_after_rr", files: ["L01.jpg"], count: 1, note: "车尾已盖篷布" },
    { slot: "收货确认书①", ruleId: "doc_receipt", kind: "doc", files: ["L06.jpg"], count: 1, note: "车号 ✓｜清单数量与运单一致" },
    { slot: "收货确认书②", ruleId: "doc_receipt", kind: "doc", files: ["L07.jpg"], count: 1, note: "车号 ✓｜拼车第二抬头" },
    { slot: "线下审批截图", kind: "exempt", files: ["L08.png"], count: 1, note: "「照片视频不完整，请领导同意审批」→「同意」" }
  ],
  unloadSlots: [
    { slot: "卸货照片①", ruleId: "unload_photo", files: ["U01.jpg"], count: 1, note: "卸货现场" },
    { slot: "卸货照片②", ruleId: "unload_photo", files: ["U02.jpg"], count: 1, note: "卸货现场" },
    { slot: "卸货照片③", ruleId: "unload_photo", files: ["U03.jpg"], count: 1, note: "卸货现场" },
    { slot: "卸货照片④", ruleId: "unload_photo", files: ["U04.jpg"], count: 1, note: "卸货现场" }
  ],
  videos: [],
  disposition: "reject",
  summary: "缺盖前四面、无唛头、无卸货视频；已检出线下审批截图。建议驳回补传。",
  dimensions: [
    { dim: "completeness", label: "拍照方位识别", important: true, verdict: "fail", detail: "缺盖前四面与唛头", confidence: 91 },
    { dim: "mark", label: "唛头", important: true, verdict: "fail", detail: "未检出唛头", confidence: 94 },
    { dim: "doc", label: "单据信息", important: true, verdict: "pass", detail: "单据齐全，车号批次一致", confidence: 94 },
    { dim: "weighbridge", label: "地磅重量", important: true, verdict: "skipped", detail: "未检出地磅单，本项不适用", confidence: 100 },
    { dim: "video", label: "视频识别", important: false, verdict: "fail", detail: "无视频，仅4张卸货照", confidence: 99 },
    { dim: "batch", label: "批次号", important: true, verdict: "pass", detail: "批次号一致", confidence: 100, notice: "系统未传批次号" },
    { dim: "pieces", label: "件数", important: true, verdict: "skipped", detail: "未检出唛头，无从比对", confidence: 100 },
    { dim: "trailer", label: "挂车号", important: true, verdict: "skipped", detail: "未拍到挂车牌", confidence: 100 },
    { dim: "tarp", label: "篷布覆盖", important: true, verdict: "pass", detail: "盖后四面已盖篷布", confidence: 92 },
    { dim: "plateDetect", label: "号牌检出", important: false, verdict: "pass", detail: "2图检出车牌号", confidence: 95 },
    { dim: "plate", label: "车牌号", important: true, verdict: "pass", detail: "苏K92T51与登记一致", confidence: 97 },
    { dim: "antifake", label: "防作假检测", important: true, verdict: "pass", detail: "12文件无重复，含审批截图", confidence: 98 },
    { dim: "exemption", label: "线下审批截图", important: false, verdict: "pass", detail: "检出审批截图，可豁免", confidence: 96 },
    { dim: "quality", label: "图片质量检测", important: false, verdict: "pass", detail: "全部清晰", confidence: 95 }
  ],
  human: "pending",
  feedback: "",
  comment: "",
  auditor: "",
  auditedAt: ""
};
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = a + 1831565813 >>> 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
const CARGO = ["建材", "粮食", "煤炭", "钢材", "化肥", "纸制品", "机械设备", "日用品", "饲料", "化工品", "棉花", "纺织品"];
const PLATE_HEAD = ["冀A", "鲁Q", "豫N", "苏K", "皖M", "浙B", "晋M", "辽P", "湘A", "赣C", "鄂H", "川Z"];
const TRAILER_HEAD = ["冀A", "鲁Q", "豫N", "苏K", "皖M", "浙B"];
const LANES = [
  ["河北唐山市", "山东济南市"],
  ["江苏徐州市", "浙江杭州市"],
  ["河南郑州市", "湖北武汉市"],
  ["山西太原市", "河北石家庄市"],
  ["内蒙古呼和浩特市", "北京市"],
  ["安徽合肥市", "江苏南京市"],
  ["湖南长沙市", "广东广州市"],
  ["四川成都市", "重庆市"],
  ["辽宁沈阳市", "吉林长春市"],
  ["江西宜春市", "福建厦门市"],
  ["云南昆明市", "贵州贵阳市"],
  ["陕西西安市", "甘肃兰州市"]
];
const CARRIERS = [
  "恒畅物流有限公司",
  "中远陆运有限公司",
  "通达供应链管理有限公司",
  "华骏货运有限公司",
  "联晟物流有限公司",
  "宏泰运输有限公司",
  "顺泽物流有限公司"
];
const REVIEW_TEMPLATES: { dim: string; detail: string; confidence: number }[] = [
  { dim: "batch", detail: "批号与系统不符", confidence: 68 },
  { dim: "trailer", detail: "挂车牌与系统不符", confidence: 74 },
  { dim: "quality", detail: "2张夜间照亮度不足", confidence: 61 },
  { dim: "completeness", detail: "盖后两面角度临界", confidence: 66 }
];
const REJECT_TEMPLATES: { dim: string; detail: string; summary: string }[] = [
  { dim: "completeness", detail: "缺空车与盖后·后右", summary: "缺空车照与盖后·后右照片。建议驳回补传。" },
  { dim: "tarp", detail: "车尾未盖篷布，货物外露", summary: "车尾未盖篷布，货物外露。建议驳回。" },
  { dim: "antifake", detail: "盖前后为同一文件", summary: "同一张照片用于盖前与盖后槽位。建议驳回核实。" }
];
const DEFAULT_DETAIL: Record<string, (cargo: string, plate: string, trailer: string, batch: string) => string> = {
  completeness: () => "9/9槽位齐全",
  tarp: () => "已盖篷布",
  mark: (cargo) => `1张，${cargo}标识清晰`,
  doc: () => "单据齐全，各项一致",
  weighbridge: () => "毛重与登记一致",
  // 号牌检出（航哥 2026-11-30 从 plate 拆出）：只说"几张图读到号牌"，不说对不对。
  // ≤15 字，与理由长度上限一致。
  plateDetect: () => "9图检出车牌号",
  plate: (cargo, plate) => `${plate}，与登记一致`,
  batch: (cargo, plate, trailer, batch) => batch ? `${batch} 一致` : `批次号一致`,
  pieces: () => "单据件数与登记一致",
  trailer: (cargo, plate, trailer) => `${trailer}，组内一致`,
  antifake: () => "文件无重复，未见AI痕迹",
  video: () => "1段，抽帧检出车牌号",
  // ⚠️ plateDetect 必须在 DIM_DEFS 里有对应项，否则 passDims 造不出这个维度，
  // 「车牌号、挂车号识别」会永远显示「不适用」。DIM_DEFS 从 DIM_RULES 派生，已自动包含。
  exemption: () => "材料齐全，无需豁免",
  quality: () => "全部清晰"
};
function syntheticSlots(rng: () => number, missing: string[], photoBase: number): PhotoSlot[] {
  return SLOT_DEFS.map((slot) => {
    if (missing.includes(slot)) {
      return { slot, files: [], count: 0, missing: true, note: "缺失" };
    }
    const extra = rng() > 0.82 ? 1 : 0;
    return { slot, files: [], count: photoBase > 0 ? 1 + extra : 1, note: "" };
  });
}
function buildSynthetic(): AuditWaybill[] {
  const rng = mulberry32(20261118);
  const list: AuditWaybill[] = [];
  const plan: AuditDisposition[] = [
    ...Array(37).fill('pass') as AuditDisposition[],
    ...Array(3).fill('reject') as AuditDisposition[],
    ...Array(4).fill('review') as AuditDisposition[],
  ];
  plan.forEach((planned, i) => {
    let disposition: AuditDisposition = planned;
    const n = i + 1;
    const lane = LANES[Math.floor(rng() * LANES.length)];
    const head = PLATE_HEAD[Math.floor(rng() * PLATE_HEAD.length)];
    const plate = `${head}${String(10000 + Math.floor(rng() * 89999))}`;
    const tHead = TRAILER_HEAD[Math.floor(rng() * TRAILER_HEAD.length)];
    const trailerPlate = `${tHead}${String(1000 + Math.floor(rng() * 8999))}${rng() > 0.5 ? "挂" : "超"}`;
    const cargo = CARGO[Math.floor(rng() * CARGO.length)];
    const hasBatch = !["煤炭", "钢材", "建材"].includes(cargo);
    const batchNo = hasBatch ? `720${String(10000000 + Math.floor(rng() * 89999999)).slice(0, 8)}` : "";
    const day = 10 + Math.floor(rng() * 7);
    const seq = String(100 + n).padStart(3, "0");
    const id = `WB202611${String(day).padStart(2, "0")}${seq}`;
    let missing: string[] = [];
    let dims: AuditDimension[] = [];
    let summary = '';
    const passDims = (overrides: Partial<Record<string, Partial<AuditDimension>>> = {}): AuditDimension[] =>
      DIM_DEFS.map((d, di) => {
      const base: AuditDimension = {
        dim: d.dim,
        label: d.label,
        important: d.important,
        verdict: d.dim === "exemption" ? "skipped" : "pass",
        detail: DEFAULT_DETAIL[d.dim](cargo, plate, trailerPlate, batchNo),
        confidence: 90 + (n * 3 + di * 5) % 9,
        // 系统未传批次号 → 仍判一致，只加标识
        ...d.dim === "batch" && !hasBatch ? { notice: "系统未传批次号" } : {}
      };
      return { ...base, ...overrides[d.dim] ?? {} };
    });
    if (disposition === "pass") {
      const qualityWarn = rng() > 0.85;
      dims = passDims(qualityWarn ? { quality: { verdict: "warn", detail: "1张盖后照轻微逆光", confidence: 71 } } : {});
      if (qualityWarn) {
        disposition = "review";
        summary = "材料齐全、篷布车牌批次均无差异，但 1 张盖后照轻微逆光、图片质量存疑 → 转人工审核。";
      } else {
        summary = "9 槽位齐全，篷布、车牌、批次均无差异，卸货视频 1 段。建议通过。";
      }
    } else if (disposition === "reject") {
      const tpl = REJECT_TEMPLATES[i % REJECT_TEMPLATES.length];
      missing = tpl.dim === "completeness" ? ["空车", "盖后·后右"] : [];
      dims = passDims({
        [tpl.dim]: { verdict: "fail", detail: tpl.detail, confidence: 86 + Math.floor(rng() * 8) },
        ...missing.length ? { exemption: { detail: "存在缺项，未检出线下审批截图" } } : {}
      });
      summary = tpl.summary;
    } else {
      const tpl = REVIEW_TEMPLATES[i % REVIEW_TEMPLATES.length];
      const isQuality = tpl.dim === "quality";
      dims = passDims({
        [tpl.dim]: { verdict: isQuality ? "fail" : "warn", detail: tpl.detail, confidence: tpl.confidence }
      });
      summary = isQuality ? "夜间照亮度不足（非重要项）→ 转人工确认篷布状态。" : `${DIM_DEFS.find((d) => d.dim === tpl.dim)?.label ?? ""}存疑，未达驳回标准 → 转人工复核。`;
    }
    let human: HumanDecision = 'pending';
    let feedback: AiFeedback = '';
    let auditor = '';
    let auditedAt = '';
    let comment = '';
    if (disposition === "pass" && i < 30) {
      human = "approved";
      feedback = "correct";
    } else if (disposition === "reject" && i < 39) {
      human = "rejected";
      feedback = "correct";
      comment = "已电话通知司机补传缺失照片后重新提交。";
    } else if (disposition === "review" && i === 40) {
      human = "offline";
      feedback = "offline";
      comment = "业务员已与司机协商一致，缺项按线下流程放行。";
    } else if (disposition === "review" && i === 41) {
      human = "offline";
      feedback = "offline";
    } else if (disposition === "review" && i === 42) {
      human = "approved";
      feedback = "wrong";
      comment = "系统判定过于保守：批号形近字符实为同一批次，人工核对无误直接通过。";
    }
    if (human !== "pending") {
      auditor = ["张磊", "李慧", "王涛", "陈静"][i % 4];
      auditedAt = `2026-11-${String(day).padStart(2, "0")} ${String(9 + i % 9).padStart(2, "0")}:${String(10 + i % 49).padStart(2, "0")}`;
    }
    list.push({
      id,
      plate,
      trailerPlate,
      cargo,
      batchNo,
      pieces: `${18 + Math.floor(rng() * 180)} 件`,
      weight: `${(12 + rng() * 24).toFixed(2)} 吨`,
      loadPlace: lane[0],
      unloadPlace: lane[1],
      carrier: CARRIERS[Math.floor(rng() * CARRIERS.length)],
      loadTime: `2026-11-${String(day).padStart(2, "0")} ${String(6 + Math.floor(rng() * 12)).padStart(2, "0")}:${String(Math.floor(rng() * 60)).padStart(2, "0")}`,
      pushTime: `2026-11-${String(day).padStart(2, "0")} ${String(14 + Math.floor(rng() * 8)).padStart(2, "0")}:${String(Math.floor(rng() * 60)).padStart(2, "0")}`,
      status: "audited",
      ruleSnapshot: ALL_CRITERION_IDS,
      hasImages: false,
      // 车牌/挂车牌：部分单系统未推，由 AI 从车头、车尾照片识别补全（确定性分配，不用随机）
      fieldSources: {
        ...i % 5 === 0 ? { plate: "ai" } : {},
        ...i % 3 === 0 && trailerPlate ? { trailerPlate: "ai" } : {}
      },
      loadSlots: syntheticSlots(rng, missing, 1),
      unloadSlots: [{ slot: "卸货照片", files: [], count: 1 + Math.floor(rng() * 3), note: "" }],
      videos: rng() > 0.15 ? [{ file: "", label: "卸货照片 / 视频", duration: `00:${String(8 + Math.floor(rng() * 40)).padStart(2, "0")}` }] : [],
      disposition,
      summary,
      dimensions: dims,
      human,
      feedback,
      comment,
      auditor,
      auditedAt
    });
  });
  for (let k = 0; k < 2; k += 1) {
    const lane = LANES[(k * 5 + 3) % LANES.length];
    list.push({
      id: `WB20261117${201 + k}`,
      plate: `${PLATE_HEAD[k]}${20135 + k * 7}`,
      trailerPlate: `${TRAILER_HEAD[k]}${3312 + k}挂`,
      cargo: CARGO[k],
      batchNo: `720392511${20 + k}`,
      pieces: "—",
      weight: "—",
      loadPlace: lane[0],
      unloadPlace: lane[1],
      carrier: CARRIERS[k],
      loadTime: "2026-11-17 17:02",
      pushTime: "2026-11-17 17:41",
      status: "queued",
      hasImages: false,
      fieldSources: {},
      loadSlots: syntheticSlots(rng, [], 1),
      unloadSlots: [{ slot: "卸货照片", files: [], count: 0, note: "" }],
      videos: [],
      disposition: "review",
      summary: "系统识别中，预计 1 分钟内出结论。",
      dimensions: [],
      human: "pending",
      feedback: "",
      comment: "",
      auditor: "",
      auditedAt: ""
    });
  }
  return list;
}

// ============ 导入单的维度合成 ============

export interface SynthesizeInput {
  cargo: string;
  plate: string;
  trailerPlate: string;
  batchNo: string;
  /** 当前规则下生效的维度（客户没勾的不出现在结论里） */
  dims: string[];
  /** 重要项集合，决定 fail 是否触发驳回 */
  importantDims: string[];
  /** 规则要求的必拍节点 */
  requiredSlots: { id: string; label: string }[];
  /** 实际归位到节点的 id 集合 */
  coveredSlots: string[];
  imageCount: number;
  videoCount: number;
  /** 是否检出线下审批截图（可作豁免证据） */
  hasExemptDoc?: boolean;
  /**
   * 运单登记重量（「重量一致」的比对基准）。
   * 导入链路不收这个字段（航哥 2026-11-27 定的字段瘦身），留空即表示无基准 → 该项自动废弃；
   * 客户系统推送单若能带上，就能正常判定。
   */
  registeredWeight?: string;
  /**
   * 运单登记件数（「件数一致」的比对基准）。
   * 航哥 2026-11-30 把件数从唛头摘掉后，件数唯一来源是单据，于是这一项**开始需要基准**——
   * 以前唛头与单据组内互比，不需要系统录入。导入链路不收件数，留空即无基准 → 该项判「不适用」，
   * 与 registeredWeight 的处理完全同款。客户系统推送单若能带上就能正常判。
   */
  /**
   * 重复图计数（v2.5 §08，航哥 2026-12-01：「凡是重复的，我们都直接废弃」）。
   * crossGroup > 0 → 防作假判**不合格**（R3 驳回，不受图片质量门槛压制）；
   * sameGroup 只废弃该张、不单独驳回（若因此缺图，由完整性判定按 R1 处理）。
   */
  crossGroupDupCount?: number;
  sameGroupDupCount?: number;
  pieces?: string;
}

export interface SynthesizeResult {
  dimensions: AuditDimension[];
  disposition: AuditDisposition;
  summary: string;
  evaluation: PassEvaluation;
}

const LABEL: Record<string, string> = DIM_LABEL;
export function synthesizeAudit(input: SynthesizeInput): SynthesizeResult {
  const covered = new Set(input.coveredSlots);
  const missing = input.requiredSlots.filter((s) => !covered.has(s.id));
  const dimensions: AuditDimension[] = [];
  const push = (dim: string, verdict: AuditVerdict, detail: string, confidence: number, notice?: string) => {
    if (!input.dims.includes(dim)) return;
    dimensions.push({
      dim,
      label: LABEL[dim] ?? dim,
      important: input.importantDims.includes(dim),
      verdict,
      detail,
      confidence,
      ...notice ? { notice } : {}
    });
  };
  push(
    "completeness",
    missing.length ? "fail" : "pass",
    missing.length ? missing.length === 1 ? `缺 ${missing[0].label}` : `缺 ${missing[0].label} 等${missing.length}项` : `${input.requiredSlots.length}/${input.requiredSlots.length} 节点齐全`,
    missing.length ? 89 : 96
  );
  const tarpCovered = [...covered].some((id) => id.startsWith("tarp_after") || ["bundle", "top_close", "lead_seal", "container_seal"].includes(id));
  push(
    "tarp",
    tarpCovered ? "pass" : input.requiredSlots.some((s) => s.id.startsWith("tarp_after") || s.id === "bundle" || s.id === "top_close") ? "undetermined" : "skipped",
    tarpCovered ? "已盖篷布" : "未归位到篷布类节点，无法判定",
    tarpCovered ? 92 : 55
  );
  push(
    "mark",
    covered.has("mark") ? "pass" : "fail",
    covered.has("mark") ? "1张，标识清晰可读" : "未检出唛头",
    covered.has("mark") ? 97 : 93
  );
  const docSlots = [...covered].filter((id) => id.startsWith("doc_") && id !== "doc_exempt");
  const hasWaybillRef = !!(input.plate || input.trailerPlate || input.batchNo);
  const docComparable = docSlots.length > 0 && hasWaybillRef;
  push(
    "doc",
    docComparable ? "pass" : "skipped",
    docComparable ? `${docSlots.length}张单据，各项一致` : docSlots.length ? "无录入信息，无从比对" : "未检出随车单据",
    docComparable ? 95 : 100,
    docSlots.length && !hasWaybillRef ? "导入未录入运单信息" : undefined
  );
  const wbCovered = covered.has("doc_weight");
  const wbComparable = wbCovered && !!input.registeredWeight;
  push(
    "weighbridge",
    wbComparable ? "pass" : "skipped",
    wbComparable ? "毛重与登记一致" : wbCovered ? "无登记重量，无从比对" : "未检出地磅单",
    wbComparable ? 94 : 100,
    wbCovered && !input.registeredWeight ? "导入未录入登记重量" : undefined
  );
  const plateShots = ["plate_front", "plate_rear"].filter((id) => covered.has(id)).length;
  push(
    "plateDetect",
    plateShots > 0 ? "pass" : "skipped",
    plateShots > 0 ? `${plateShots}图检出车牌号` : "无车头车尾照，本项不适用",
    plateShots > 0 ? 96 : 100
  );
  push(
    "plate",
    "pass",
    input.plate ? `${input.plate}与登记一致` : "车牌号一致",
    input.plate ? 96 : 100,
    input.plate ? undefined : "系统未传车牌号"
  );
  push(
    "batch",
    "pass",
    input.batchNo ? "唛头/单据批号与系统记录一致" : "批次号一致",
    input.batchNo ? 95 : 100,
    input.batchNo ? undefined : "系统未传批次号"
  );
  const hasDocForPieces = docSlots.length > 0;
  const piecesComparable = hasDocForPieces && !!input.pieces;
  push(
    "pieces",
    piecesComparable ? "pass" : "skipped",
    piecesComparable ? "单据件数与登记一致" : hasDocForPieces ? "无登记件数，无从比对" : "未检出单据，件数无从比对",
    piecesComparable ? 93 : 100,
    hasDocForPieces && !input.pieces ? "导入未录入件数" : undefined
  );
  push(
    "trailer",
    "pass",
    input.trailerPlate ? "车尾挂车牌组内互比一致" : "挂车号一致",
    input.trailerPlate ? 94 : 100,
    input.trailerPlate ? undefined : "系统未传挂车号"
  );
  // 跨组重复 = 拿一张图充装货与卸货两个槽位，是典型作假手法 → 不合格（R3），且不受质量门槛压制
  const crossDup = input.crossGroupDupCount ?? 0;
  const sameDup = input.sameGroupDupCount ?? 0;
  push(
    "antifake",
    crossDup > 0 ? "fail" : "pass",
    crossDup > 0
      ? `检出跨组重复图 ${crossDup} 张，已废弃`
      : sameDup > 0
        ? `${sameDup} 张同组重复已废弃，其余无重复`
        : `${input.imageCount + input.videoCount}个文件无重复`,
    98,
  );
  push(
    "video",
    input.videoCount > 0 ? "pass" : "fail",
    input.videoCount > 0 ? `${input.videoCount}段，抽帧检出车牌号` : "无卸货视频",
    input.videoCount > 0 ? 98 : 99
  );
  push(
    "exemption",
    input.hasExemptDoc ? "pass" : "skipped",
    input.hasExemptDoc ? "检出审批截图，可豁免" : missing.length ? "有缺项，无审批截图" : "材料齐全，无需豁免",
    input.hasExemptDoc ? 96 : 100
  );
  push("quality", "pass", "全部清晰可读", 95);
  dimensions.forEach((d) => {
    if (!dimHasActiveCriterion(d.dim)) {
      d.verdict = "skipped";
      d.detail = "未启用该判定标准";
      d.confidence = 100;
    }
  });
  const criterionResults: CriterionResult[] = CRITERIA.filter((c) => isCriterionOn(c.id)).map((c) => ({
    id: c.id,
    verdict: criterionVerdictOf(c, dimensions)
  }));
  const evaluation = evaluatePass(criterionResults);
  const disposition = evaluation.disposition;
  const problems = dimensions.filter((d) => d.verdict === "fail" || d.verdict === "warn" || d.verdict === "undetermined");
  const problemText = problems.slice(0, 3).map((d) => d.detail).join("；");
  let facts: string;
  if (disposition === "pass") {
    facts = `${input.requiredSlots.length} 个拍照节点齐全，${evaluation.reason}`;
  } else if (problemText && evaluation.hasExemption) {
    facts = `${problemText}；检出线下审批截图`;
  } else if (problemText) {
    facts = problemText;
  } else {
    facts = evaluation.reason;
  }
  const tail = disposition === "pass" ? "建议通过。" : disposition === "reject" ? "建议驳回补传。" : "建议转人工审核。";
  const summary = `${facts}。${tail}`;
  return { dimensions, disposition, summary, evaluation };
}
export function getAuditWaybills(): AuditWaybill[] {
  return [IMAGE_SAMPLE_1, IMAGE_SAMPLE_2, ...buildSynthetic()];
}

export interface AuditKpi {
  total: number;
  audited: number;
  queued: number;
  /** 已出结论但人工还没确认的单数（页签红点用的就是它） */
  pending: number;
  processed: number;
  /** AI 判为驳回或需人工审核的单数（AI 结论口径，不随人工改判变化） */
  abnormal: number;
  rejectCount: number;
  reviewCount: number;
  passCount: number;
  passRate: number;
  offlineCount: number;
  wrongCount: number;
}

export function computeKpi(list: AuditWaybill[]): AuditKpi {
  const audited = list.filter((w) => w.status === "audited");
  const rejectCount = audited.filter((w) => w.disposition === "reject").length;
  const reviewCount = audited.filter((w) => w.disposition === "review").length;
  const passCount = audited.filter((w) => w.disposition === "pass").length;
  const processed = audited.filter((w) => w.human !== "pending").length;
  return {
    total: list.length,
    audited: audited.length,
    queued: list.length - audited.length,
    pending: audited.length - processed,
    processed,
    abnormal: rejectCount + reviewCount,
    rejectCount,
    reviewCount,
    passCount,
    passRate: audited.length ? passCount / audited.length : 0,
    offlineCount: list.filter((w) => w.feedback === "offline").length,
    wrongCount: list.filter((w) => w.feedback === "wrong").length
  };
}
