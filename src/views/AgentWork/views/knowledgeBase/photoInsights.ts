import { RECOGNITION_ITEMS, SLOT_LIBRARY, isRecOn } from './auditRules';
import type { AuditWaybill, PhotoSlot } from './auditMockData';

/**
 * 照片/视频 AI 识别卡（航哥 2026-11-28 三轮定稿 · 与《运单审核-照片视频AI识别结构表》同口径）。
 *
 * 识别流水线（呈现顺序与此一致）：
 * ① **定性**：这是什么——类型最多 5 个字（车辆照片 / 卸货照片 / 地磅照片 / 单据 / 唛头 / 聊天截图 / 卸货视频 / 无归类）。
 *    ⚠️ **卸货照片是独立类型，不并入车辆照片**（航哥 2026-11-30 深夜明确）：
 *    车辆照片是绕车四周拍、要判篷布与方位；卸货照片是卸货现场、只判车牌号与方位，骨架不同。
 *    可带子类型（磅单、盖前·左前…）。文件只有图片、视频两种格式。
 * ② **框定审核范围**：`verify` 参与核验 / `noNeed` 无需识别 / `unclassified` 无归类
 *    （后两态都不参与核验判定，但照样识别内容；区别见 InsightCls 的注释）。
 *    另给 **`phase` 种类**：装货 / 卸货——装卸货对称后同类型两侧都有，光看类型分不清是哪一侧。
 *    无归类含三种情形：连类型都认不出（自拍/风景）、类型认得出但本单节点范围没有、
 *    对应识别项本次未启用（规则没让识别但传了）。
 * ③ **内容识别**（与结构表两列一一对应）：
 *    - **识别维度 dims**：对应审核规则里的识别项——方位、是否盖篷布、审批意见、时长…规则勾了才识别；
 *    - **核心字段 fields**：车牌号、挂车号、运单号、批次号、件数、重量等重点编号，结构化提取并带比对命中标记；
 *    - **OCR 全文 ocr**：有文字的一律逐行全量识别（单据/地磅照片/唛头/聊天截图）；
 *    - 视频以抽帧形式识别，不识别方位与篷布。
 * ④ **一句话描述**：≤20 字。
 *
 * 识别属性在**入单时定稿**（内置样本写死，导入单提交识别时按当时规则生成），展示时不重算——与「规则不回溯」同一语义。
 * 缩略图下方不挂任何文字注释，信息统一由悬停识别卡承载。
 */

/**
 * 审核范围**三态**（航哥 2026-11-30 深夜恢复）。
 *
 * ⚠️ 这里反复过一次，留痕以免再翻：
 *   - 最初三态：verify / noNeed / unclassified
 *   - 11-30 白天航哥定「三态并两态」，把 noNeed 并入 unclassified，理由是
 *     「反正都不参与核验，多一个态只是让人多记一个词」
 *   - 11-30 深夜航哥**改回三态**：「参与核验、无需识别、无归类」
 *
 * 为什么三态确实比两态有用（这次不是多记一个词）：两态下「无需识别」和「无归类」
 * 的**处理动作不同却长得一样**——
 *   noNeed（无需识别）：类型认得出来，只是本单节点范围没有 / 该识别项没启用
 *                       → 是**规则配置**问题，该提示运营，**不该提示司机补拍**
 *   unclassified（无归类）：压根认不出是什么（自拍 / 风景）
 *                       → 是**上传内容**问题，可以提示司机别传无关图
 * 合并成一态就没法区分该提示谁，界面上只能给一句笼统的「不参与核验」。
 */
export type InsightCls = 'verify' | 'noNeed' | 'unclassified';

export const INSIGHT_CLS_LABEL: Record<InsightCls, string> = {
  verify: '参与核验',
  noNeed: '无需识别',
  unclassified: '无归类',
};

/**
 * 种类：这张图属于**装货**还是**卸货**（航哥 2026-11-30 深夜新增）。
 * 装卸货对称后同一类型（车辆照片 / 单据照片…）在两侧都会出现，
 * 光看类型分不清是哪一侧的，必须单独给一个种类维度。
 */
export type InsightPhase = 'load' | 'unload';

export const PHASE_LABEL: Record<InsightPhase, string> = {
  load: '装货',
  unload: '卸货',
};
/** 比对命中标记：ok 一致（绿）/ warn 存疑（琥珀）/ none 中性事实 */
/**
 * 字段值状态。对应 v2.5 §02 契约的五值（一致 / 不一致 / 未识别出 / 无基准 / 不适用），
 * 原型用四个短码承载：`ok`=一致、`bad`=**不一致（确定的错 → R2 驳回）**、
 * `warn`=**存疑（形近掉位这类系统分不清的 → R5 转人工）**、`none`=未识别出 / 无基准 / 不适用。
 *
 * ⚠️ `bad` 与 `warn` 必须分开（航哥 2026-12-01 加图级结论时暴露）：
 * 混用一个 warn 会让「识别值与登记明确不符」和「末位形近疑掉位」判出同一个结论，
 * 而两者的去向相反——前者驳回司机，后者转人工。**图级结论也会跟着与项级打架。**
 */
export type InsightFactHit = 'ok' | 'warn' | 'bad' | 'none';

export interface InsightFact {
  label: string;
  value: string;
  hit?: InsightFactHit;
  /**
   * 值来源（航哥 2026-11-28）：'ai' = 表单未录入、由 AI 识别补挂的值 → 展示时打「AI」标。
   * 规则：录入值直接展示；AI 识别值与其他材料/系统**一致才挂**；不一致的 AI 值**不显示**
   * （insightOf 出口会兜底过滤 src:'ai' 且 hit:'warn' 的行），核验结论照常报。
   */
  src?: 'ai';
  /** 固定骨架补位行：该字段未识别出（cardRows 生成，渲染为灰色「未识别出」） */
  miss?: boolean;
  /**
   * 未检出归因（v2.5 §09）：A1 画面确无此项（正常，判不适用）/ A2 成像不达标 / A3 构图受限 / A4 识别失败。
   * **这是「AI 没读出来」与「画面本来就没有」的分水岭**——A2/A3/A4 都转人工，A1 不算异常。
   * ⚠️ 演示数据大多没标 attr（无法从现有样本可靠推断是 A1 还是 A4），未标时**不参与图级结论推导**；
   * 正式返参里 `hit=未识别出` 时 attr **必填**，缺了接口即不合格。
   */
  attr?: 'A1' | 'A2' | 'A3' | 'A4';
}

/**
 * 识别卡固定字段骨架（航哥 2026-11-28 第五轮：悬停信息必须统一）。
 * 同类型识别卡的字段行集合与顺序完全一致；识别不出的行保留并显示「未识别出」，不允许整行消失。
 * 规格文档：需求文档/运单审核-悬停识别卡固定字段规格与样例-v1.html
 */
export const CARD_FIELDS: Record<string, string[]> = {
  车辆照片: ['车牌号', '挂车号', '方位', '是否盖篷布'],
  地磅照片: ['重量'],
  // 重量从唛头挪到单据（航哥 2026-11-30 晚）：唛头上的净重是单件包装规格（250kg/包），
  // 单据上的毛重才是整车口径（航哥 11-30 深夜定：重量只返一个值，就是毛重）。
  // 骨架必须与审核规则的字段挂载一一对应（有交叉校验断言守着）。
  单据照片: ['运单号', '车牌号', '挂车号', '批次号', '件数', '重量'],
  // 唛头骨架一路收窄：批次号/件数/重量 → 批次号/件数 → **只剩批次号**（航哥 2026-11-30）。
  // 件数改由单据承担，重量是单件包装规格不能用。票面其余文字仍走 OCR 全文段。
  唛头照片: ['批次号'],
  // 聊天截图骨架（航哥 2026-11-30 口述规格）：只要「审批内容、审批意见」两项。
  // 原为 审批人/审批意见/审批时间 三项——审批人与时间不是核验要件，
  // 且**纯运输沟通截图（无审批表态）归「无归类」不参与核验**，不需要靠时间字段判。
  聊天截图: ['审批内容', '审批意见'],
  // 卸货动作已删（航哥 2026-11-30）：取值从来没有封闭枚举，实际数据是「叉车作业中/接近尾声/已完成」
  // 这类自由文本，与规格文档写的「卸货中/已卸完/货厢开启」两边都对不上，索性不要这一行。
  卸货照片: ['车牌号', '方位'],
  装卸货视频: ['时长', '车牌号', '挂车号'],
  // 无归类**无字段要求**（v2.3 §03）：内容类型就是 `sub`（如「疑似自拍」）、内容描述就是 `desc`，
  // 再单列两行等于把同一信息展示两遍，而接口并不返回这两个字段 → 骨架置空，卡上不出现「识别信息」段。
  无归类: [],
};
/** 数据里旧标签 → 骨架行的别名归一（骨架行名为准） */
const LABEL_ALIAS: Record<string, string[]> = {
  是否盖篷布: ['篷布'],
  时长: ['时长连续性'],
};
/** 无归类的「内容描述」行限 20 字（航哥 2026-11-30） */
export const CARD_DESC_MAX = 20;
/**
 * 内容类型封闭枚举：**8 个值**（航哥 2026-11-30 口述规格）。
 * 之前 `kind` 是自由字符串、8 个值只隐式存在于 CARD_FIELDS 的键里，改一个地方就可能漂；
 * 这里显式声明，并加断言守住「CARD_FIELDS 的键 == 本枚举」。
 *
 * ⚠️ 改名留痕（航哥 2026-11-30 深夜：「第二个 也要改」）：
 *   单据 → **单据照片**；唛头 → **唛头照片**；卸货视频 → **装卸货视频**。
 * 改名只动 `kind` 值与按 kind 索引的表；**审核维度名**（DIM_RULES 的「唛头」「单据信息」「地磅重量」）
 * 与**拍摄节点名**（槽位「卸货视频」「磅单」）是另外两个轴，不跟着改。
 */
export const INSIGHT_KINDS = [
  '车辆照片', '卸货照片', '地磅照片', '单据照片', '唛头照片', '聊天截图', '装卸货视频', '无归类',
] as const;

/** OCR 全文必有的类型：识别不出文字也要保留段落显示占位 */
/**
 * OCR 全文必有的类型（航哥 2026-11-30 深夜定：唛头、单据、聊天截图三类）。
 * ⚠️ 地磅照片**不在内**——航哥原话「地磅不能算 OCR 吧？」。原先误把地磅列进来（四类），已移出。
 * 识别不出文字也要保留段落并给占位文案，段落不许整段消失。
 */
export const CARD_OCR_REQUIRED: ReadonlySet<string> = new Set(['单据照片', '唛头照片', '聊天截图']);
export const MISS_TEXT = '未识别出';

/**
 * 清晰度**五值封闭枚举**（《AI 大模型接口返参规格 v2.3》§2.3）。
 *
 * 航哥 2026-12-01：「鼠标触碰到图片展示的信息，返参里没返的都要去掉。」
 * 此前原型用的是自由文本（图像清晰 / 截图清晰 / 画面清晰、连续 / 图像可读，未检出业务信息），
 * **模型永远不会返回这些值**，客户在识别卡上看到的枚举与接口契约对不上。已全部收敛为封闭五值。
 *
 * 三个语义组的分流（v2.3 §2.3）：
 *   清晰 = 达标；模糊 / 夜间 = 成像不达标 → 触发整单图片质量门槛；
 *   远景 / 拍摄不全 = 构图受限 → 只影响该图字段可检出性（归因 A3），不触发整单门槛。
 */
export const INSIGHT_QUALITY = ['清晰', '模糊', '远景', '拍摄不全', '夜间'] as const;

/**
 * 唛头子类型：**只看批次号唛**（航哥 2026-11-30 深夜裁定）。
 *
 * 原来是 5 类封闭枚举（批次号唛 / 件重唛 / 品名唛 / 标识牌 / 其他唛头），带来一个麻烦：
 * 只有前两类印批号，品名唛、标识牌版面上根本没有批号栏。于是「批次号 = null」有两种可能——
 * 「这是品名唛，本来就没批号」（正常，A1）／「这是批次号唛却没读出来」（模型失败，A4），
 * 光看返回值分不出来，必须靠子类型才能机器判定。
 *
 * **收窄到只看批次号唛后这个歧义直接消失**：唛头照片一旦参与核验，批次号就是
 * **恒应检出、没有 A1 例外**；返回 null 只能是 A2（模糊/夜间）/ A3（远景/拍摄不全）/ A4（识别失败），
 * 三者都转人工审核。
 */
export const MARK_SUBTYPES = ['批次号唛'] as const;

/**
 * 不在审核范围内的唛头 / 标识类型。
 * 上传了照样识别、照样出识别卡，但 cls 判 **noNeed（无需识别）**、不进判定分母——
 * 属「类型认得出但不在审核范围」，是规则范围问题，**不该提示司机补拍**。
 */
export const MARK_OUT_OF_SCOPE = ['件重唛', '品名唛', '标识牌', '其他唛头'] as const;

/**
 * 按固定骨架生成识别信息行：骨架字段逐一取数（fields 优先于 dims，支持别名），
 * 取不到补「未识别出」；骨架外的数据行（如票号、挂车号核验）追加在后，信息不丢。
 * 无骨架的类型（兜底'照片'）保持 dims+fields 原样。
 */
export function cardRows(i: PhotoInsight): InsightFact[] {
  const schema = CARD_FIELDS[i.kind];
  const pool = [...(i.fields ?? []), ...(i.dims ?? [])];
  if (!schema) return pool;
  const used = new Set<InsightFact>();
  const rows: InsightFact[] = schema.map((label) => {
    const names = [label, ...(LABEL_ALIAS[label] ?? [])];
    const found = pool.find((f) => names.includes(f.label) && !used.has(f));
    if (found) {
      used.add(found);
      return { ...found, label };
    }
    return { label, value: MISS_TEXT, hit: 'none', miss: true };
  });
  // 骨架外的行**不再追加**（航哥 2026-12-01：「返参里没返的信息都要去掉」）。
  // v2.3 §02/§03 只返 fields 骨架行，演示数据里的 车斗状态 / 装载状态 / 挂车号核验 / 节点覆盖 /
  // 场景 / 系统记录 / 单据信息 / 垛位号 / 签收 / 合计核对 / 货物状态 / 现场 / 抽帧 / 截图类型 /
  // 申请事由 / 地磅称重 等 16 类额外行都不在契约里，一律不上卡。
  // ⚠️ 数据层保留不动（`dims` 仍是骨架行的取值来源之一），收敛点只在这一处，改回来也只改这里。
  return rows;
}

// ============ 图级结论（v2.5 §02，航哥 2026-12-01：「有没有说某一张图片到底是合格还是不合格」）============

/** 图级结论四态。⚠️ 与识别项的五态不同：图片没有「无法判定」，读不出来就落到存疑 */
export type FileVerdict = '合格' | '不合格' | '存疑' | '不适用';
export interface FileIssue { code: string; field?: string; text: string }

/** 图级角标配色：只给不合格与存疑打标，合格是默认态不标（同「参与核验不标」的原则，避免满屏徽章） */
export const FILE_VERDICT_TONE: Record<FileVerdict, string> = {
  合格: 'border-emerald-300 bg-emerald-50/90 text-emerald-700',
  不合格: 'border-red-300 bg-red-50/90 text-red-700',
  存疑: 'border-amber-300 bg-amber-50/90 text-amber-700',
  不适用: 'border-slate-300 bg-slate-100/90 text-slate-500',
};
/** 要不要在照片墙上打标 */
export function fileBadgeOf(v: FileVerdict): boolean {
  return v === '不合格' || v === '存疑';
}

/**
 * 图级结论：**由该图的作假 / 清晰度 / 字段状态自下而上推导，不手写**。
 * 优先级（v2.5 §10.3）：作废（重复）> 成像不达标 > 内容不一致 > 识别不到 > 合格。
 *
 * ⚠️ 推导只用**可靠已知**的信息：
 *   - `dup` / `valid` → R3 作废；
 *   - `quality ∈ {模糊, 夜间}` → R4 不合格（成像不达标，该图上所有判断都不可信）；
 *   - 字段 `hit === 'warn'` → R5 存疑（识别值与登记不符或形近存疑，交人判断）；
 *   - 字段 `miss && attr ∈ {A2,A3,A4}` → R5 存疑；**attr 缺失或 A1 不计**（A1 是画面本来就没有，属正常）。
 * 所以演示数据里大量「未识别出」的骨架行不会把每张图都判成存疑——**没有归因就不猜**，
 * 这正是契约要求 attr 必填的原因。
 */
export function fileVerdictOf(i: PhotoInsight | null): { verdict: FileVerdict; issues: FileIssue[] } {
  if (!i) return { verdict: '不适用', issues: [] };
  if (i.dup && i.dup !== 'none') {
    return {
      verdict: '不合格',
      issues: [{
        code: 'R3',
        text: i.dup === 'crossGroup' ? '跨组重复，已废弃' : '同组重复，已废弃',
      }],
    };
  }
  if (i.valid === false) return { verdict: '不适用', issues: [] };
  if (i.cls !== 'verify') return { verdict: '不适用', issues: [] };

  const issues: FileIssue[] = [];
  if (i.quality === '模糊' || i.quality === '夜间') {
    issues.push({ code: 'R4', text: `图片${i.quality}，成像不达标` });
  }
  for (const f of [...(i.fields ?? []), ...(i.dims ?? [])]) {
    if (f.hit === 'bad') {
      issues.push({ code: 'R2', field: f.label, text: `${f.label}与登记不符` });
    } else if (f.hit === 'warn') {
      issues.push({ code: 'R5', field: f.label, text: `${f.label}存疑，疑形近掉位` });
    } else if (f.miss && f.attr && f.attr !== 'A1') {
      issues.push({ code: 'R5', field: f.label, text: `${f.label}未识别出（${f.attr}）` });
    }
  }
  if (!issues.length) return { verdict: '合格', issues: [] };
  // 优先级：R4 成像不达标 / R2 内容不一致 → 不合格；只有 R5 识别不到或存疑 → 存疑
  const verdict: FileVerdict = issues.some((x) => x.code === 'R4' || x.code === 'R2') ? '不合格' : '存疑';
  return { verdict, issues };
}

/** OCR 段：有文字逐行显示；必有 OCR 的类型识别不出文字时保留段落并给占位文案 */
export function cardOcr(i: PhotoInsight): string[] | null {
  if (i.ocr?.length) return i.ocr;
  if (CARD_OCR_REQUIRED.has(i.kind)) return ['未识别出可读文字'];
  return null;
}
export interface PhotoInsight {
  /** 类型定性，≤5 字：车辆照片 / 卸货照片 / 地磅照片 / 单据 / 唛头 / 聊天截图 / 卸货视频 / 无归类 */
  kind: string;
  /** 子类型：磅单 / 盖前·左前 / 审批豁免 / 棉包唛头…（可选） */
  sub?: string;
  /** 审核范围三态：参与核验 / 无需识别 / 无归类 */
  cls: InsightCls;
  /**
   * 种类：装货 / 卸货（航哥 2026-11-30 深夜新增）。
   * 装卸货对称后同类型两侧都有，光看 kind 分不清是哪一侧，必须单独给。
   */
  phase?: InsightPhase;
  /** 清晰度结论 */
  quality: string;
  /** 一句话描述，≤20 字 */
  desc: string;
  /** 识别维度：对应审核规则识别项——方位 / 篷布 / 审批意见 / 抽帧… */
  dims?: InsightFact[];
  /** 核心字段：车牌号 / 挂车号 / 运单号 / 批次号 / 件数 / 重量 + 票号等重点编号 */
  fields?: InsightFact[];
  /** OCR 全文：有文字的内容逐行全量识别 */
  ocr?: string[];
  /**
   * 重复判定（v2.5 §08，航哥 2026-12-01：「凡是重复的，我们都直接废弃」）：
   * `sameGroup` = 同一侧内部重复（废弃后出现的那张，先出现的保留）；
   * `crossGroup` = 装货侧与卸货侧出现同一张图（**两侧都废弃**，并按 R3 检出作假驳回）。
   * ⚠️ 检测分工：**图像哈希比对归平台**（更准更便宜），模型只判翻拍屏幕与 AI 生成痕迹。
   * 原型用「文件名 + 字节数」作哈希代理。同节点连拍两张相似但不同的照片是合法的，不算重复。
   */
  dup?: 'none' | 'sameGroup' | 'crossGroup';
  /** 与哪个文件重复：同组指向先出现的那张，跨组指向对侧那张 */
  dupOf?: string;
  /**
   * 是否为**有效材料**。重复废弃 / 不参与核验 → false：
   * 仍返回完整识别信息（归档留痕、便于人工查证），但**不计入实到张数、不参与任何判定与汇总**。
   */
  valid?: boolean;
  /**
   * 核验去向（v2.3 §02 唯一的一个「去向」字段）：
   * 参与核验 → 写判定标准名；**不参与核验 → 必须写明具体成因**（§03.3）。
   * ⚠️ 原先另有一个 `reason` 字段专放「为什么不参与核验」，但接口返参里没有这个字段，
   * 已并入 usedBy（航哥 2026-12-01：返参没返的信息不要显示）。
   */
  usedBy?: string;
}

// ============ 内置两张真实影像样本：26 个文件逐一写死识别内容 ============
// 数值与虚构化后的运单数据自洽（冀A8827D / 72088140095 / 152 件 / 毛重 38.60 吨等），
// OCR 全文同为虚构演示文本，不抄客户真实单据。改样本数据时必须同步改这里。

export const SAMPLE_INSIGHTS: Record<string, PhotoInsight> = {
  // ---- WB20261114007（棉花 · 唐山→济南 · 建议驳回：缺盖后·后右、唛头批号存疑、挂车牌不一致）----
  'WB20261114007/L01.jpg': {
    kind: '车辆照片', sub: '空车车斗', cls: 'verify', quality: '清晰', phase: 'load',
    desc: '车斗清洁，铺底完好无残留',
    dims: [
      { label: '方位', value: '空车节点（装前）' },
      { label: '篷布', value: '不适用（装前）' },
      { label: '车斗状态', value: '清洁、无上一单残留', hit: 'ok' },
    ],
    usedBy: '拍照方位（空车节点）',
  },
  'WB20261114007/L02.jpg': {
    kind: '车辆照片', sub: '盖前·右前', cls: 'verify', quality: '清晰', phase: 'load',
    desc: '车头号牌清晰，装载平整',
    dims: [
      { label: '方位', value: '盖前·右前' },
      { label: '篷布', value: '未盖（盖前基线）' },
      { label: '装载状态', value: '平整、无超高', hit: 'ok' },
    ],
    fields: [{ label: '车牌号', value: '冀A8827D · 与系统一致', hit: 'ok' }],
    usedBy: '拍照方位 · 车牌号一致',
  },
  'WB20261114007/L03.jpg': {
    kind: '车辆照片', sub: '盖前·左前', cls: 'verify', quality: '清晰', phase: 'load',
    desc: '与右前照同车同批货',
    dims: [
      { label: '方位', value: '盖前·左前' },
      { label: '篷布', value: '未盖（盖前基线）' },
    ],
    fields: [{ label: '车牌号', value: '冀A8827D · 与系统一致', hit: 'ok' }],
    usedBy: '拍照方位 · 车牌号一致',
  },
  'WB20261114007/L04.jpg': {
    kind: '车辆照片', sub: '车尾·盖前左后', cls: 'verify', quality: '清晰', phase: 'load',
    desc: '车尾照，挂车牌可读',
    dims: [
      { label: '方位', value: '盖前·后左' },
    ],
    // 登记挂车号 冀A2051挂（auditMockData 007），车尾照 AI 读到 冀A2057挂 → **明确不符（bad → R2 驳回）**。
    // 字段已录入 → 展示比对结果、不打 AI 标（AI 标只给"系统未录入、AI 补挂且一致"的值）。
    // 原来这行写成骨架外标签「挂车号核验」+ hit:'warn'，既不上卡（骨架外行已按契约移除）、
    // 又把"明确不符"混成了"存疑"，两处都已修正。
    fields: [
      { label: '挂车号', value: '冀A2057挂 · 与登记不符', hit: 'bad' },
    ],
    usedBy: '车牌号、挂车号识别 / 挂车号一致',
  },
  'WB20261114007/L05.jpg': {
    kind: '车辆照片', sub: '车尾·盖前后右', cls: 'verify', quality: '清晰', phase: 'load',
    desc: '车尾未盖篷布，装载中状态',
    dims: [
      { label: '方位', value: '盖前·后右' },
      { label: '篷布', value: '未盖（盖前基线）' },
    ],
    fields: [{ label: '挂车号', value: '位置与后左照一致', hit: 'none' }],
    usedBy: '拍照方位 · 篷布覆盖（盖前基线）',
  },
  'WB20261114007/L06.jpg': {
    kind: '车辆照片', sub: '盖后·右前', cls: 'verify', quality: '清晰', phase: 'load',
    desc: '右前侧篷布已完全覆盖',
    dims: [
      { label: '方位', value: '盖后·右前' },
      { label: '篷布', value: '已盖、无货物外露', hit: 'ok' },
    ],
    fields: [{ label: '车牌号', value: '冀A8827D · 与系统一致', hit: 'ok' }],
    usedBy: '篷布覆盖核验',
  },
  'WB20261114007/L07.jpg': {
    kind: '车辆照片', sub: '盖后·左前', cls: 'verify', quality: '清晰', phase: 'load',
    desc: '左前侧篷布覆盖，边缘收拢',
    dims: [
      { label: '方位', value: '盖后·左前' },
      { label: '篷布', value: '已盖、边缘收拢到位', hit: 'ok' },
    ],
    fields: [{ label: '车牌号', value: '冀A8827D · 与系统一致', hit: 'ok' }],
    usedBy: '篷布覆盖核验',
  },
  'WB20261114007/L08.jpg': {
    kind: '车辆照片', sub: '车尾·盖后后左', cls: 'verify', quality: '清晰', phase: 'load',
    desc: '车尾篷布已盖，绑带可见',
    dims: [
      { label: '方位', value: '盖后·后左' },
      { label: '篷布', value: '已盖、绑带收口可见', hit: 'ok' },
      { label: '挂车号核验', value: 'AI 识别与系统记录不一致 · 值不采用', hit: 'warn' },
    ],
    usedBy: '篷布覆盖核验',
  },
  'WB20261114007/L09.jpg': {
    kind: '车辆照片', sub: '车尾·盖后后左', cls: 'verify', quality: '清晰', phase: 'load',
    desc: '后左补拍，篷布完整',
    dims: [
      { label: '方位', value: '盖后·后左（第 2 张）' },
      { label: '篷布', value: '已盖、无货物外露', hit: 'ok' },
      { label: '节点覆盖', value: '盖后·后右 仍缺失', hit: 'warn' },
    ],
    usedBy: '篷布覆盖核验',
  },
  'WB20261114007/L10.jpg': {
    kind: '唛头照片', sub: '批次号唛', cls: 'verify', quality: '清晰', phase: 'load',
    desc: '批号末位与系统形近，存疑',
    // 重量行已删（唛头不再挂 f_weight）。OCR 全文里的「净重 250kg/包」保留——
    // 契约就是"唛头上的其余文字不单列字段，全部走 OCR 全文段"，这里正好是活样例。
    fields: [
      { label: '批次号', value: '7208814009S · 与系统记录（…5）末位形近存疑', hit: 'warn' },
    ],
    ocr: [
      '棉包唛头',
      '批次号 7208814009S',
      '产地：河北唐山',
      '净重 250kg/包',
    ],
    usedBy: '唛头 · 批次号核验',
  },
  'WB20261114007/L11.jpg': {
    // ⚠️ 口径修正（航哥 2026-12-01，v2.5 §07 成因③）：地磅照片识别**暂未上线**，
    // 这张磅单原先却按 cls:'verify' 参与核验、还被当成「重量一致」的判定证据——与"暂未上线"直接矛盾。
    // 现改为「无需识别 + 非有效材料」：照常识别内容、照常出识别卡，但不进判定分母、不计入实到张数，
    // 在照片区落到「不参与核验照片」分组。**重量改由单据照片（出库单 L12）的毛重承担。**
    kind: '地磅照片', sub: '磅单', cls: 'noNeed', valid: false, quality: '清晰', phase: 'load',
    desc: '票面完整，字段与运单一致',
    dims: [{ label: '地磅称重', value: '毛重 38.60t 已读出', hit: 'ok' }],
    fields: [
      { label: '重量', value: '毛重 38.60 吨 · 与登记一致', hit: 'ok' },
    ],
    // 地磅照片**不返 OCR**（v2.3 §02：OCR 仅唛头 / 单据 / 聊天截图三类必有，其余返 null；
    // V1.7 航哥原话「地磅不能算 OCR 吧？」）。票面上的毛重只作结构化「重量」字段返回。
    usedBy: '地磅照片识别暂未上线，仅归档展示，不参与核验判定',
  },
  'WB20261114007/L12.jpg': {
    kind: '单据照片', sub: '出库单', cls: 'verify', quality: '清晰', phase: 'load',
    desc: '批次垛位清晰，司机栏一致',
    dims: [{ label: '单据信息', value: '版面完整、明细栏可读' }],
    // 出库单 OCR 里确实印着「毛重：38.60 吨」，所以给值；
    // 送货单 / 收货确认书的 OCR 里没有毛重，就**不给**——让骨架如实显示「未识别出」，
    // 这比硬编一个假重量诚实，也顺带演示了字段值五态里的 miss。
    fields: [
      { label: '批次号', value: '72088140095 · 一致', hit: 'ok' },
      { label: '垛位号', value: 'A 区 07 垛', hit: 'none' },
      { label: '件数', value: '152 件 · 一致', hit: 'ok' },
      { label: '车牌号', value: '冀A8827D（司机栏）· 一致', hit: 'ok' },
      { label: '重量', value: '毛重 38.60 吨', hit: 'ok' },
    ],
    ocr: [
      '唐山棉花出库单',
      '出库单号：CK-2026-1114-07',
      '提货单位：济南棉纺仓库',
      '批次：72088140095　垛位号：A 区 07 垛',
      '件数：152 件　毛重：38.60 吨',
      '车号：冀A8827D　司机：（已脱敏）',
      '出库时间：2026-11-14 08:12',
    ],
    usedBy: '单据信息核验',
  },
  'WB20261114007/U01.jpg': {
    kind: '单据照片', sub: '送货单', cls: 'verify', quality: '清晰', phase: 'unload',
    desc: '收货方签收信息与运单一致',
    dims: [
      { label: '单据信息', value: '收货方与运单卸货地一致', hit: 'ok' },
      { label: '签收', value: '已签收', hit: 'ok' },
    ],
    fields: [
      { label: '批次号', value: '72088140095 · 一致', hit: 'ok' },
      { label: '车牌号', value: '冀A8827D（上车号）· 一致', hit: 'ok' },
    ],
    ocr: [
      '送货单',
      '编号：SH-2026-1114',
      '收货单位：济南棉纺仓库',
      '批次：72088140095　件数：152 件',
      '上车号：冀A8827D',
      '收货人签字：（已脱敏）　日期：2026-11-14',
    ],
    usedBy: '单据信息核验',
  },
  'WB20261114007/U.mp4': {
    // 视频识别**暂未上线** → 与磅单同理（v2.5 §07 成因③）：照常识别内容、照常出识别卡，
    // 但判「无需识别 + 非有效材料」，不进判定分母。原先写 cls:'verify' 与"暂未上线"直接矛盾。
    kind: '装卸货视频', cls: 'noNeed', valid: false, quality: '清晰', phase: 'unload',
    desc: '卸货过程连续，动作完整',
    dims: [
      { label: '时长', value: '00:14', hit: 'none' },
    ],
    fields: [{ label: '车牌号', value: '冀A8827D · 抽帧检出', hit: 'ok' }],
    usedBy: '视频识别暂未上线，仅归档展示，不参与核验判定',
  },

  // ---- WB20261116012（纺织品 · 徐州→杭州 · 建议驳回：缺盖前四面与唛头、无视频；检出审批豁免截图）----
  'WB20261116012/L01.jpg': {
    kind: '车辆照片', sub: '车尾·盖后后右', cls: 'verify', quality: '清晰', phase: 'load',
    desc: '车尾篷布已盖，未见挂车牌',
    dims: [
      { label: '方位', value: '盖后·后右' },
      { label: '篷布', value: '已盖、无货物外露', hit: 'ok' },
    ],
    fields: [{ label: '挂车号', value: '画面未拍到 · 本项不适用', hit: 'none' }],
    usedBy: '篷布覆盖核验',
  },
  'WB20261116012/L02.jpg': {
    kind: '车辆照片', sub: '车尾·盖后后左', cls: 'verify', quality: '清晰', phase: 'load',
    desc: '车尾远景，篷布已盖',
    dims: [
      { label: '方位', value: '盖后·后左' },
      { label: '篷布', value: '已盖', hit: 'ok' },
      { label: '场景', value: '整车与库房月台同框' },
    ],
    usedBy: '篷布覆盖核验',
  },
  'WB20261116012/L03.jpg': {
    kind: '车辆照片', sub: '盖后·右前', cls: 'verify', quality: '清晰', phase: 'load',
    desc: '车头号牌清晰，AI 补全来源',
    dims: [
      { label: '方位', value: '盖后·右前' },
      { label: '篷布', value: '已盖', hit: 'ok' },
      { label: '系统记录', value: '未传车牌号' },
    ],
    fields: [{ label: '车牌号', value: '苏K92T51 · 与左前照互比一致', src: 'ai', hit: 'ok' }],
    usedBy: '车牌号核验（AI 补全）',
  },
  'WB20261116012/L04.jpg': {
    kind: '车辆照片', sub: '盖后·左前', cls: 'verify', quality: '清晰', phase: 'load',
    desc: '与右前照同车同批货',
    dims: [
      { label: '方位', value: '盖后·左前' },
      { label: '篷布', value: '已盖', hit: 'ok' },
    ],
    fields: [{ label: '车牌号', value: '苏K92T51 · 与右前照一致', src: 'ai', hit: 'ok' }],
    usedBy: '车牌号核验（AI 补全）',
  },
  'WB20261116012/L05.jpg': {
    kind: '车辆照片', sub: '空车车斗', cls: 'verify', quality: '清晰', phase: 'load',
    desc: '装前铺底，车斗清洁',
    dims: [
      { label: '方位', value: '空车节点（装前）' },
      { label: '车斗状态', value: '清洁、已铺底', hit: 'ok' },
    ],
    usedBy: '拍照方位（空车节点）',
  },
  'WB20261116012/L06.jpg': {
    kind: '单据照片', sub: '收货确认书', cls: 'verify', quality: '清晰', phase: 'load',
    desc: '车号数量一致，签章齐全',
    dims: [{ label: '单据信息', value: '收货方签章齐全', hit: 'ok' }],
    fields: [
      { label: '车牌号', value: '苏K92T51 · 一致', hit: 'ok' },
      { label: '件数', value: '36 件 · 与运单一致', hit: 'ok' },
    ],
    ocr: [
      '收货确认书',
      '车号：苏K92T51',
      '品名：纺织品　数量：36 件',
      '收货方（盖章）：（已脱敏）',
      '日期：2026-11-16',
    ],
    usedBy: '单据信息核验',
  },
  'WB20261116012/L07.jpg': {
    kind: '单据照片', sub: '收货确认书·拼车', cls: 'verify', quality: '清晰', phase: 'load',
    desc: '拼车第二抬头，合计相符',
    dims: [
      { label: '单据信息', value: '拼车第二抬头', hit: 'none' },
      { label: '合计核对', value: '两份合计与运单相符', hit: 'ok' },
    ],
    fields: [{ label: '车牌号', value: '苏K92T51 · 一致', hit: 'ok' }],
    ocr: [
      '收货确认书（拼车第二抬头）',
      '车号：苏K92T51',
      '数量：与第一份合计 36 件',
      '收货方（盖章）：（已脱敏）',
    ],
    usedBy: '单据信息核验',
  },
  'WB20261116012/L08.png': {
    kind: '聊天截图', sub: '审批豁免', cls: 'verify', quality: '清晰', phase: 'load',
    desc: '领导同意缺项放行',
    dims: [
      { label: '审批内容', value: '同意缺盖后·后右照片，先行放行', hit: 'ok' },
      { label: '审批意见', value: '同意', hit: 'ok' },
      { label: '截图类型', value: '微信聊天记录' },
      { label: '申请事由', value: '照片视频不完整' },
    ],
    ocr: [
      '「照片视频不完整，请领导同意审批」',
      '「同意」',
    ],
    usedBy: '线下审批截图核验',
  },
  'WB20261116012/U01.jpg': {
    kind: '卸货照片', sub: '卸货现场①', cls: 'verify', quality: '清晰', phase: 'unload',
    desc: '货物码放入库，现场整洁',
    dims: [
      { label: '货物状态', value: '码放入库、无短少迹象', hit: 'ok' },
    ],
    usedBy: '卸货现场核验',
  },
  'WB20261116012/U02.jpg': {
    kind: '卸货照片', sub: '卸货现场②', cls: 'verify', quality: '清晰', phase: 'unload',
    desc: '叉车卸货中，包体完好',
    dims: [
      { label: '货物状态', value: '包体完好、无破损', hit: 'ok' },
    ],
    usedBy: '卸货现场核验',
  },
  'WB20261116012/U03.jpg': {
    kind: '卸货照片', sub: '卸货现场③', cls: 'verify', quality: '清晰', phase: 'unload',
    desc: '空托盘码放，接近尾声',
    dims: [
      { label: '现场', value: '空托盘与垫材已码放' },
    ],
    usedBy: '卸货现场核验',
  },
  'WB20261116012/U04.jpg': {
    kind: '卸货照片', sub: '卸货现场④', cls: 'verify', quality: '清晰', phase: 'unload',
    desc: '库门月台，货物已入库',
    dims: [
      { label: '现场', value: '库门卸货月台、货物全部入库', hit: 'ok' },
    ],
    usedBy: '卸货现场核验',
  },
};

/**
 * 取一个文件的识别卡。
 * 优先级：单据自带（导入单在提交识别时定稿）→ 内置样本手写表 → 按槽位兜底。
 * 兜底只给中性描述，不编造引擎过程。
 * 出口兜底过滤（航哥 2026-11-28）：AI 识别且比对不一致的核心字段值一律不显示——
 * 一致才挂（带 AI 标），不一致只留核验结论，不展示 AI 值误导人。
 */
export function insightOf(w: AuditWaybill | null, file: string, slot?: PhotoSlot): PhotoInsight | null {
  if (!w) return null;
  const own = w.insights?.[file] ?? SAMPLE_INSIGHTS[`${w.id}/${file}`];
  if (own) {
    // AI 补挂的值只有与其他材料/登记**一致**才允许展示；不一致（bad）与存疑（warn）都不挂值，
    // 否则等于让界面认下一个没被采纳的号码。不一致的事实只在核验结论里报。
    const fields = own.fields?.filter((f) => !(f.src === 'ai' && (f.hit === 'warn' || f.hit === 'bad')));
    return fields === own.fields ? own : { ...own, fields };
  }
  // ⚠️ 原先这里会**伪造一张识别卡**兜底（kind:'照片'、quality:'—'、desc 取槽位备注）。
  // 航哥 2026-12-01：「返参里没返的信息都要去掉。」这三样接口一个都不返——
  // `kind:'照片'` 不在 8 值封闭枚举里、`'—'` 不在清晰度五值里、槽位备注是平台侧文案不是模型识别结果。
  // 改为返回 null，由识别卡自己的空态渲染「识别明细未随单推送」，不拿假数据充数。
  void slot;
  return null;
}

// ============ 导入单：提交识别时生成识别卡（当时规则定稿，不回溯） ============

const SLOT_LABEL: Record<string, string> = Object.fromEntries(SLOT_LIBRARY.map((s) => [s.id, s.label]));

/** 槽位 → 单据子类型名 */
const DOC_SUB: Record<string, string> = {
  doc_weight: '磅单',
  doc_outbound: '出库单',
  doc_delivery: '送货单',
  doc_receipt: '收货确认书',
  doc_common: '随车单据',
  doc_cert: '随车证件',
};

/** 槽位 → 类型定性（≤5 字）+ 子类型。地磅照片是独立类型（航哥 2026-11-28），不并进单据 */
function kindOf(slotId: string): { kind: string; sub?: string } {
  if (slotId === 'unload_video') return { kind: '装卸货视频' };
  if (slotId === 'doc_exempt') return { kind: '聊天截图', sub: '审批豁免' };
  // ⚠️ 原来这里默认给 '其他唛头'，但「只看批次号唛」后其他唛头**不参与核验**，
  // 默认值给错会把该判 noNeed 的照片判成 verify。唛头槽位收到的一律按批次号唛处理。
  if (slotId === 'mark') return { kind: '唛头照片', sub: '批次号唛' };
  if (slotId === 'doc_weight') return { kind: '地磅照片', sub: '磅单' };
  if (slotId.startsWith('doc_')) return { kind: '单据照片', sub: DOC_SUB[slotId] ?? '其他单据' };
  if (slotId === 'unload_photo') return { kind: '卸货照片', sub: SLOT_LABEL[slotId] };
  return { kind: '车辆照片', sub: SLOT_LABEL[slotId] };
}

/** 槽位 → 对应的信息识别项：全部未启用则归「无归类」（任一启用即参与核验） */
function recIdsForSlot(slotId: string, cat: 'load' | 'unload'): string[] {
  const s = cat === 'load' ? 'l' : 'u';
  if (slotId === 'unload_video') return ['rec_u_video'];
  if (slotId === 'mark') return [`rec_${s}_mark`];
  if (slotId === 'doc_exempt') return [`rec_${s}_exempt`];
  if (slotId === 'doc_weight') return [`rec_${s}_doc`, `rec_${s}_weigh`];
  if (slotId.startsWith('doc_')) return [`rec_${s}_doc`];
  return [`rec_${s}_position`];
}

function recLabel(id: string): string {
  return RECOGNITION_ITEMS.find((r) => r.id === id)?.label ?? id;
}

function isDocSlot(slotId: string): boolean {
  return slotId.startsWith('doc_') || slotId === 'mark';
}

export interface BuildInsightInput {
  fileName: string;
  slotId: string;
  /** 文件名关键词是否命中槽位（false = 未归位到任何槽位） */
  matched: boolean;
  /** 文件名命中的原始语义槽位 id（可能不在本单槽位池，如磅单→doc_weight）；认不出类型时为空 */
  semId?: string;
  cat: 'load' | 'unload';
  isVideo: boolean;
  /** 表单录入的车牌/批次（可比对基准） */
  plate: string;
  batchNo: string;
  /**
   * 唛头子类型（航哥 2026-11-30：只看批次号唛）。
   * 传了且不在 MARK_SUBTYPES 内（件重唛 / 品名唛 / 标识牌 / 其他唛头）→ 判 **noNeed 无需识别**，
   * 照常识别内容但不进判定分母。缺省按批次号唛处理（唛头槽位的默认口径）。
   */
  markSubtype?: string;
}

/** 核心字段基准（航哥 2026-11-28）：录入了就报一致（不打 AI 标）；没录入则挂 AI 识别值 + AI 标；
 *  AI 值与基准不一致的行由 insightOf 出口统一过滤，不显示 */
function refFields(plate: string, batchNo: string): InsightFact[] {
  const one = (label: string, v: string): InsightFact =>
    v
      ? { label, value: `${v} · 与录入一致`, hit: 'ok' }
      : { label, value: 'AI 识别已提取 · 表单未录入，无比对基准', src: 'ai', hit: 'none' };
  return [one('车牌号', plate), one('批次号', batchNo)];
}

export function buildImportInsight(o: BuildInsightInput): PhotoInsight {
  // ① 未归位到槽位的文件分两种：类型认得出来、与完全认不出（自拍/风景）。
  //    两种都归「无归类」，都照常识别内容，只是不参与核验判定（航哥 2026-11-30 三态并两态）。
  if (!o.matched && !o.isVideo) {
    if (o.semId) {
      const { kind, sub } = kindOf(o.semId);
      const recIds = recIdsForSlot(o.semId, o.cat);
      const active = recIds.filter((id) => isRecOn(id));
      return {
        kind,
        sub,
        // 类型认得出来，只是本单节点范围没有 → **无需识别**，不是无归类。
        // 区别在于该提示谁：这是规则配置问题（该提示运营），不是司机传错图。
        cls: 'noNeed',
        phase: o.cat,
        quality: '清晰',
        desc: '类型已识别，不在审核范围',
        fields: isDocSlot(o.semId) ? refFields(o.plate, o.batchNo) : undefined,
        ocr: isDocSlot(o.semId) ? [`${sub ?? '单据'}版面文字已全量识别`, '重点编号已提取（见核心字段）', '其余文字行已归档'] : undefined,
        // v2.3 §02 没有 `reason` 字段：不参与核验的**具体成因写在 usedBy 里**（§03.3 要求）
        usedBy: active.length
          ? '本单拍摄节点范围不含该项（或该节点已有照片），不参与核验，仅归档展示'
          : `「${recIds.map(recLabel).join(' / ')}」识别项本次未启用，照片仅归档展示，不参与核验判定`,
      };
    }
    return {
      kind: '无归类',
      sub: '疑似自拍',
      // 压根认不出是什么（自拍 / 风景 / 仪表盘）→ **无归类**。
      // 这类才是「上传内容问题」，可以提示司机别传无关图。
      cls: 'unclassified',
      phase: o.cat,
      quality: '清晰',
      desc: '未检出业务照片类型',
      // 无字段行、无 OCR（v2.3 §03：无归类无字段要求；§02：OCR 仅三类必有）。
      // 「内容类型」由 sub 承载、「内容描述」由 desc 承载，不再重复占两行。
      usedBy: '疑似自拍、风景或与本单无关的截图；不参与节点归位与核验判定，仅归档留痕',
    };
  }

  // ② 已归位：类型定性优先按文件名语义（磅单别名到随车单据槽也报「地磅照片·磅单」）
  const typeOf = o.semId ?? o.slotId;
  const { kind, sub } = kindOf(typeOf);
  const label = SLOT_LABEL[o.slotId] ?? o.slotId;

  // ②b 唛头只看批次号唛（航哥 2026-11-30）：件重唛 / 品名唛 / 标识牌 / 其他唛头
  //     类型认得出但不在审核范围 → **无需识别**（noNeed），不是无归类。
  //     照常识别内容、照常做 OCR，只是不进判定分母；提示对象是运营（范围没配），不是司机。
  if (o.markSubtype && !(MARK_SUBTYPES as readonly string[]).includes(o.markSubtype)) {
    return {
      kind, sub: o.markSubtype,
      cls: 'noNeed',
      phase: o.cat,
      quality: '清晰',
      desc: '非批次号唛，不在审核范围',
      ocr: [`${o.markSubtype}版面文字已全量识别`, '本版只核验批次号唛，其余唛头仅归档'],
      usedBy: `本单只核验「批次号唛」，该文件为「${o.markSubtype}」，不参与核验判定，仅归档展示`,
    };
  }

  // ③ 框定审核范围：对应识别项全部未启用 → **无需识别**（三态恢复后不再并入无归类）
  const recIds = o.isVideo ? ['rec_u_video'] : recIdsForSlot(o.slotId, o.cat);
  const active = recIds.filter((id) => isRecOn(id));
  if (!active.length) {
    return {
      kind,
      sub,
      // 归位成功、类型也认得，只是客户没勾这条识别项 → **无需识别**（配置问题，不该提示司机补拍）
      cls: 'noNeed',
      phase: o.cat,
      quality: '清晰',
      desc: '类型已识别，不在审核范围',
      fields: isDocSlot(o.slotId) ? refFields(o.plate, o.batchNo) : undefined,
      usedBy: `「${recIds.map(recLabel).join(' / ')}」识别项本次未启用，仅归档展示，不参与核验判定`,
    };
  }

  // ④ 参与核验：识别维度对应审核规则识别项，核心字段结构化提取，有文字的全量 OCR
  if (o.isVideo) {
    return {
      kind: '装卸货视频',
      cls: 'verify', phase: o.cat,
      quality: '清晰',
      desc: '抽帧识别完成',
      dims: [
        { label: '时长', value: '以文件登记为准', hit: 'none' },
        { label: '抽帧', value: '逐秒抽帧' },
      ],
      fields: [
        { label: '车牌号', value: o.plate ? `${o.plate} · 抽帧检出` : '帧内未检出可比对车牌', hit: o.plate ? 'ok' : 'none' },
      ],
      usedBy: '视频识别',
    };
  }
  if (o.slotId === 'doc_exempt') {
    return {
      kind, sub, cls: 'verify', phase: o.cat, quality: '清晰',
      desc: '检出线下审批截图',
      dims: [
        { label: '截图类型', value: '聊天/审批记录' },
        { label: '审批内容', value: '已提取 · 含审批表态', hit: 'ok' },
        { label: '审批意见', value: '已提取 · 同意类意见', hit: 'ok' },
      ],
      ocr: ['版面文字已全量识别', '申请事由与审批意见已提取'],
      usedBy: '线下审批截图核验',
    };
  }
  if (isDocSlot(o.slotId)) {
    return {
      kind, sub, cls: 'verify', phase: o.cat, quality: '清晰',
      desc: '版面完整，字段已提取',
      dims: o.slotId === 'doc_weight'
        ? [{ label: '地磅称重', value: '重量已提取', hit: o.plate || o.batchNo ? 'ok' : 'none' }]
        : [{ label: '单据信息', value: '版面完整、明细栏可读' }],
      fields: refFields(o.plate, o.batchNo),
      // OCR 必有性由契约集合单点把关（v2.3 §02：仅唛头 / 单据 / 聊天截图三类）。
      // ⚠️ 这里曾用 isDocSlot 判定，而 isDocSlot 把 doc_weight（地磅照片）也算进去，
      // 于是地磅照片凭空多出 OCR 段——V1.7 已裁定「地磅不能算 OCR」，改为读 CARD_OCR_REQUIRED。
      ocr: CARD_OCR_REQUIRED.has(kind) ? [
        `${sub ?? '单据'}版面文字已全量识别`,
        `车牌号：${o.plate || '（表单未录入，无比对基准）'}`,
        `批次号：${o.batchNo || '（表单未录入，无比对基准）'}`,
        '其余文字行已归档',
      ] : undefined,
      usedBy: o.slotId === 'mark' ? '唛头批次号核验' : o.slotId === 'doc_weight' ? '地磅重量 · 单据信息核验' : '单据信息核验',
    };
  }
  return {
    kind, sub, cls: 'verify', phase: o.cat, quality: '清晰',
    desc: `已归位「${label}」节点`,
    dims: [{ label: '方位', value: label }],
    fields: [
      o.plate
        ? { label: '车牌号', value: `${o.plate} · 与录入一致`, hit: 'ok' }
        : { label: '车牌号', value: 'AI 识别已提取 · 表单未录入，无比对基准', src: 'ai', hit: 'none' },
    ],
    usedBy: `拍照方位（${label}节点）`,
  };
}


// ============ 契约投影（航哥 2026-12-01：悬停卡显示的每一项都必须能在大模型返参里找到对应字段）============
//
// 背景：演示数据是早期按"好看"写的，与《AI大模型接口返参规格 v2.5》有四处系统性偏差——
//   ① `usedBy` 写的是自造文案（「篷布覆盖核验」「单据信息核验」），契约要求写**判定标准名**；
//   ② `fields[].value` 把判定结论拼进了值里（「冀A8827D · 与系统一致」），契约里 value 只放识别值、
//      结论由 `hit` 单独承载；「位置与后左照一致」这类交叉引用说明更是根本不是识别值；
//   ③ 车辆照片的骨架行名叫「方位」，契约 §03 是「车辆方位」（卸货照片才叫「方位」）；
//   ④ 方位 / 是否盖篷布 / 时长这些行没有 `hit`，契约要求 hit 必填五值之一。
// 修正方式不是改数据（旧版页签要原样保留），而是**在渲染前做一次投影**：只在新版页签生效。
// 正式链路由模型直接返契约字段，本投影仅为演示数据对齐口径。

/** 契约 hit 五值（v2.5 §02）。原型内部用 ok/bad/warn/none 四短码，投影时翻译成契约值。
 *  ⚠️ 「存疑」不是 hit 的取值：字段级只有「不一致」，存疑是**审核项级**的 verdict，
 *  由 issues[].code 区分去向（R2 驳回 / R5 转人工）。所以 bad 与 warn 都投影成「不一致」。 */
export type ContractHit = '一致' | '不一致' | '未识别出' | '无基准' | '不适用';
const HIT_TO_CONTRACT: Record<string, ContractHit> = { ok: '一致', bad: '不一致', warn: '不一致', none: '未识别出' };

/** 骨架行名对齐契约 §03：车辆照片用「车辆方位」，卸货照片才用「方位」 */
const CONTRACT_LABEL: Record<string, Record<string, string>> = { 车辆照片: { 方位: '车辆方位' } };

/** 契约里 value 只放识别值，判定结论由 hit 承载。这些尾巴是早期把结论拼进值里的残留 */
const JUDGMENT_TAIL = /\s*·\s*(?:与(?:系统|登记)[^·]*|一致|不一致|存疑|抽帧检出|位置与[^·]*)$/;
/** 口径 / 票面栏位括注：（司机栏）（上车号）（盖前基线）（装前）（第 2 张）（…5） */
const PAREN_TAIL = /（[^（）]*）$/;
/** 号牌样式：省简称 + 大写字母。号牌行的值不符合此样式，说明它不是识别值（是说明文案） */
const PLATE_LIKE = /[京津沪渝冀豫云辽黑湘皖鲁新苏浙赣鄂桂甘晋蒙陕吉闽贵粤青藏川宁琼][A-Z]/;
const PLATE_ROWS = new Set(['车牌号', '挂车号']);
/** 这些"值"其实是没有值 */
const NULLISH = new Set([MISS_TEXT, '不适用', '无', '—']);
/** 契约规定只展示不比对的行（v2.5 §03：视频时长只展示、不与登记值比对） */
const NO_COMPARE = new Set(['时长']);

/** 把演示数据里的 value 剥成契约要求的"纯识别值"；剥完不是值的返回 null（= 未识别出） */
export function contractValue(label: string, raw: string | null | undefined): string | null {
  if (raw == null) return null;
  let v = String(raw).trim().replace(JUDGMENT_TAIL, '').replace(PAREN_TAIL, '').replace(/^毛重\s*/, '').trim();
  if (!v || NULLISH.has(v)) return null;
  if (PLATE_ROWS.has(label) && !PLATE_LIKE.test(v)) return null; // 「位置与后左照一致」不是挂车号
  return v;
}

/** 补全 hit：原型缺失时按契约口径推。attr=A1 → 不适用（画面确无此项） */
export function contractHitOf(label: string, f: InsightFact, value: string | null): ContractHit {
  if (NO_COMPARE.has(label)) return '不适用';
  if (f.attr === 'A1') return '不适用';
  if (value == null) return f.attr ? '未识别出' : '未识别出';
  if (f.hit && HIT_TO_CONTRACT[f.hit]) return HIT_TO_CONTRACT[f.hit];
  return '一致'; // 方位 / 是否盖篷布这类观测行：读到了就是与应拍节点相符
}

/** `usedBy` 自造文案 → 契约要求的判定标准名（17 条生效判定项之一，多个用「 / 」分隔） */
function contractUsedBy(i: PhotoInsight): string {
  const u = i.usedBy ?? '';
  const load = i.phase === 'load';
  const MAP: Record<string, string> = {
    '拍照方位（空车节点）': '方位正确、必拍齐全',
    '拍照方位 · 车牌号一致': `车牌号、挂车号识别 / 方位正确、必拍齐全${load ? ' / 车牌号一致' : ''}`,
    '拍照方位 · 篷布覆盖（盖前基线）': '方位正确、必拍齐全',
    '篷布覆盖核验': '方位正确、必拍齐全',
    '唛头 · 批次号核验': `唛头照片识别${load ? ' / 批次号一致' : ''}`,
    '单据信息核验': `单据照片识别${load ? ' / 件数一致 / 重量一致' : ''}`,
    '卸货现场核验': '车牌号、挂车号识别 / 方位正确、必拍齐全',
    '线下审批截图核验': '聊天截图识别',
    '车牌号核验（AI 补全）': `车牌号、挂车号识别${load ? ' / 车牌号一致' : ''}`,
    '视频识别': '视频识别（暂未上线）',
  };
  // 不在表里的（如"地磅照片识别暂未上线，仅归档展示…"）本身就是契约要求的**成因说明**，原样保留
  return MAP[u] ?? u;
}

/** 契约投影后的字段行 */
export interface ContractRow { label: string; value: string | null; hit: ContractHit; attr?: string | null; src?: 'ai' }
/** 契约投影后的整卡：字段名与 v2.5 §02 的 L3 逐张明细一一对应 */
export interface ContractCard {
  id: string; slot: string; type: '图片' | '视频'; kind: string; sub: string | null;
  phase: string | null; cls: string; quality: string; desc: string; valid: boolean;
  verdict: FileVerdict; issues: FileIssue[];
  fake: { duplicate: string; duplicateOf: string | null; reshoot: boolean; aiGenerated: boolean };
  rows: ContractRow[]; ocr: string[] | null; usedBy: string;
}

/** 把一条演示识别卡投影成契约视图。fileName / slotName / isVideo 由调用方（悬停浮层）给。 */
export function contractCard(i: PhotoInsight, fileName: string, slotName: string, isVideo: boolean): ContractCard {
  const v = fileVerdictOf(i);
  const rows: ContractRow[] = cardRows(i).map((f) => {
    const label = CONTRACT_LABEL[i.kind]?.[f.label] ?? f.label;
    const value = f.miss ? null : contractValue(f.label, f.value);
    return { label, value, hit: contractHitOf(label, f, value), attr: f.attr ?? null, src: f.src };
  });
  return {
    id: fileName || '—', slot: slotName, type: isVideo ? '视频' : '图片',
    kind: i.kind, sub: i.sub ?? null,
    phase: i.phase ? PHASE_LABEL[i.phase] : null,
    cls: INSIGHT_CLS_LABEL[i.cls], quality: i.quality, desc: i.desc,
    valid: i.valid !== false,
    verdict: v.verdict, issues: v.issues,
    // 作假四项：重复来自 dup/dupOf；翻拍与 AI 生成由模型判，演示样本均未检出
    fake: { duplicate: i.dup ?? 'none', duplicateOf: i.dupOf ?? null, reshoot: false, aiGenerated: false },
    rows, ocr: cardOcr(i), usedBy: contractUsedBy(i),
  };
}

/** 作假字段的展示文案：全 none 时明确写"未检出"，不留空 */
export function contractFakeText(f: ContractCard['fake']): string {
  const parts: string[] = [];
  if (f.duplicate === 'sameGroup') parts.push(`同组重复（与 ${f.duplicateOf ?? '—'} 相同）`);
  if (f.duplicate === 'crossGroup') parts.push(`跨组重复（与 ${f.duplicateOf ?? '—'} 相同）`);
  if (f.reshoot) parts.push('翻拍屏幕');
  if (f.aiGenerated) parts.push('AI 生成痕迹');
  return parts.length ? parts.join(' / ') : '未检出';
}
