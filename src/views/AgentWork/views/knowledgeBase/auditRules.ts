// 运单审核规则层：槽位库 + 核验维度 + 货类模板 + 用户勾选
// 规则说明文案（guide 给司机看 / check 给审核员看）由产品侧预置，客户可在规则面板里改
// 生效范围（航哥 2026-11-19 定）：货类模板 + 全局兜底——运单命中哪个货类自动套那套规则，未命中走通用模板

import { computed, reactive } from 'vue';

export type Phase = 'load' | 'unload';

/** 拍照槽位规则 */
export interface SlotRule {
  id: string;
  label: string;
  phase: Phase;
  /** 必拍 / 选拍 */
  required: boolean;
  /** 给司机的拍摄说明（预置，可改） */
  guide: string;
  /** 给审核员的核验说明（预置，可改） */
  check: string;
  /** 归属货类模板标签，用于面板分组展示 */
  group: string;
}

/** 核验维度规则 */
export interface DimRule {
  dim: string;
  label: string;
  /** 判定说明（预置，面板里展示，帮客户理解这一维在查什么） */
  desc: string;
  /** 默认是否重要项（影响 disposition 收敛） */
  defaultImportant: boolean;
}

/** 货类模板 */
export interface AuditTemplate {
  id: string;
  name: string;
  /** 历史字段：命中该模板的货类关键词。已不区分货类，统一模板为空数组 */
  match: string[];
  slots: string[];
  dims: string[];
  note: string;
}

// ============ 核验维度库（9 项，与接口出参枚举一致）============
// 标签与说明按航哥 2026-11-27 口述口径重写：规则面板就是一个勾选清单，
// 每项一句「识别什么」的大白话，不用行业术语（材料完整性 → 拍照方位识别）。
export const DIM_RULES: DimRule[] = [
  { dim: 'completeness', label: '拍照方位识别', defaultImportant: true, desc: '识别装货环节拍了哪些方位（空车 / 车头 / 车尾 / 盖前盖后四角），必拍节点是否齐全' },
  { dim: 'tarp', label: '篷布覆盖', defaultImportant: true, desc: '识别是否盖了篷布' },
  { dim: 'mark', label: '唛头', defaultImportant: true, desc: '识别唛头照片，以及提取唛头或标识牌信息' },
  { dim: 'doc', label: '单据信息', defaultImportant: true, desc: '识别磅单、出库单、送货单上的车号、批号、件数与重量，与运单逐项比对' },
  { dim: 'weighbridge', label: '地磅重量', defaultImportant: true, desc: '识别地磅称重记录上的毛重（重量只取毛重一个值）' },
  // 号牌检出（航哥 2026-11-30 从 plate 拆出）：只管"照片里能不能识别到车牌号/挂车号、几张图识别到"，
  // 不管"识别到的对不对"。两者必须分开——否则「车牌号、挂车号识别」与「车牌号一致」两张卡
  // 会显示同一句理由，看的人分不清各自判什么。
  { dim: 'plateDetect', label: '号牌检出', defaultImportant: false, desc: '识别装货/卸货照片里能不能读到车牌号与挂车号，以及有几张图读到' },
  { dim: 'plate', label: '车牌号', defaultImportant: true, desc: '识别车头号牌，与运单登记车牌及随车单据互比' },
  { dim: 'batch', label: '批次号', defaultImportant: true, desc: '识别唛头与单据上的批号，与系统录入批次号比对' },
  { dim: 'pieces', label: '件数', defaultImportant: true, desc: '识别唛头与单据上所载件数并互比；有系统录入件数时再与之比对' },
  { dim: 'trailer', label: '挂车号', defaultImportant: true, desc: '识别车尾挂车牌并组内互比；与系统记录不一致时提示不否决' },
  { dim: 'antifake', label: '防作假检测', defaultImportant: true, desc: '识别跨槽位或跨运单重复图、翻拍屏幕、AI 生成图痕迹' },
  { dim: 'video', label: '视频识别', defaultImportant: false, desc: '识别装货 / 卸货视频是否上传，抽帧能否检出车牌号等信息' },
  { dim: 'exemption', label: '线下审批截图', defaultImportant: false, desc: '识别随车材料中的线下审批截图，判断缺项是否已获领导同意豁免' },
  { dim: 'quality', label: '图片质量检测', defaultImportant: false, desc: '识别清晰度、亮度与遮挡是否达标' },
];

/**
 * 默认项：始终开启，面板里锁死不可取消（航哥 2026-11-27：图片质量检测和防作假检测属于默认项）。
 * 这两项不依赖货类，也不该被客户误关——关掉就等于放弃防重复图和防翻拍。
 */
export const ALWAYS_ON_DIMS = ['quality', 'antifake'];

/**
 * 勾选清单分组（航哥 2026-11-27 口述顺序）：装货 6 项 + 卸货 1 项 + 默认项 2 项 = 9 项，
 * 与 DIM_RULES 一一对应，不新增维度、不改接口枚举。
 */
/**
 * ⚠️ 旧「维度级」分组（早于三层规则模型），分的是 12 个**核验维度**，只被 CHECKABLE_DIMS 消费。
 * 与 RecognitionItem.group（装货/卸货/其他，分的是**识别项**）**不是一套东西，不要混用**。
 * CHECKABLE_DIMS 目前只被下面几个已弃用的 dim 级开关和断言引用，界面上没有入口。
 */
export const DIM_GROUPS: { group: string; note: string; dims: string[] }[] = [
  { group: '装货', note: '装货环节需要识别的内容', dims: ['completeness', 'tarp', 'mark', 'doc', 'weighbridge', 'plateDetect', 'plate', 'trailer', 'batch', 'pieces'] },
  { group: '卸货', note: '卸货环节需要识别的内容', dims: ['video'] },
  { group: '豁免', note: '缺项能否按线下审批放行', dims: ['exemption'] },
  { group: '默认项', note: '始终开启，不可取消', dims: ['quality', 'antifake'] },
];

/** 可勾选（非默认）项：至少保留一个 */
export const CHECKABLE_DIMS = DIM_GROUPS.filter((g) => g.group !== '默认项').flatMap((g) => g.dims);

// ============ 槽位库 ============
export const SLOT_LIBRARY: SlotRule[] = [
  // —— 通用（各货类都要拍）——
  { id: 'empty', label: '空车', phase: 'load', required: true, group: '通用', guide: '装货前拍车厢内部，证明车斗清洁、无上一单残留', check: '车厢是否清洁无残留；铺底材料（垫布/托盘）也计入本节点' },
  { id: 'plate_front', label: '车头号牌', phase: 'load', required: true, group: '通用', guide: '正对车头拍一张，号牌完整清晰、不反光', check: '号牌字符与运单登记一致，与单据上的车号互比' },
  { id: 'plate_rear', label: '车尾号牌', phase: 'load', required: true, group: '通用', guide: '正对车尾拍一张，含主车牌与挂车牌', check: '挂车牌与运单登记比对；组内多张互比是否同一台挂车' },
  { id: 'doc_common', label: '随车单据', phase: 'load', required: true, group: '通用', guide: '磅单、出库单、送货单等逐张平拍，四角完整、文字可读', check: '单据上的车号、批号、件数、重量与运单记录逐项比对' },
  { id: 'unload_video', label: '卸货视频', phase: 'unload', required: true, group: '通用', guide: '卸货过程连续录制，需拍到车辆号牌与卸货动作', check: '视频是否存在、时长是否合理、抽帧能否检出车牌号等信息' },
  { id: 'unload_photo', label: '卸货照片', phase: 'unload', required: false, group: '通用', guide: '卸货完成后的货物与现场各拍一张', check: '货物状态与装载时是否一致，有无短少或破损' },

  // —— 怕湿怕潮类（棉花/棉纱/纸品/粮食/化肥）——
  { id: 'tarp_before_lf', label: '盖前·左前', phase: 'load', required: true, group: '篷布覆盖', guide: '站在车辆左前侧、正对车头拍，货物装载状态可见', check: '货物装载是否平整、有无超高；方位以车辆自身左右为准' },
  { id: 'tarp_before_rf', label: '盖前·右前', phase: 'load', required: true, group: '篷布覆盖', guide: '站在车辆右前侧、正对车头拍', check: '与左前照互比是否同一台车、同一批货' },
  { id: 'tarp_before_rl', label: '盖前·后左', phase: 'load', required: true, group: '篷布覆盖', guide: '站在车尾左侧拍，含车尾与挂车牌', check: '装载状态与车尾号牌可读性' },
  { id: 'tarp_before_rr', label: '盖前·后右', phase: 'load', required: true, group: '篷布覆盖', guide: '站在车尾右侧拍', check: '与后左照互比，确认车尾两侧装载一致' },
  { id: 'tarp_after_lf', label: '盖后·左前', phase: 'load', required: true, group: '篷布覆盖', guide: '盖好篷布后，站车辆左前侧正对车头拍', check: '车头侧是否已盖篷布' },
  { id: 'tarp_after_rf', label: '盖后·右前', phase: 'load', required: true, group: '篷布覆盖', guide: '盖好篷布后，站车辆右前侧正对车头拍', check: '右侧是否已盖篷布' },
  { id: 'tarp_after_rl', label: '盖后·后左', phase: 'load', required: true, group: '篷布覆盖', guide: '盖好篷布后，站车尾左侧拍', check: '车尾左侧是否已盖篷布' },
  { id: 'tarp_after_rr', label: '盖后·后右', phase: 'load', required: true, group: '篷布覆盖', guide: '盖好篷布后，站车尾右侧拍', check: '车尾右侧是否已盖篷布、货物有无外露' },
  { id: 'strap', label: '绑带特写', phase: 'load', required: false, group: '篷布覆盖', guide: '拍一处绑带收紧节点，看清绳索与卡扣', check: '绑带收紧节点特写，作为已盖篷布的辅助证据' },
  { id: 'mark', label: '唛头特写', phase: 'load', required: true, group: '标识与单据', guide: '对准货物唛头正面拍，批次号清晰可读', check: '批次号与系统记录比对；形近字符或掉位降级为存疑' },
  { id: 'doc_weight', label: '磅单', phase: 'load', required: true, group: '标识与单据', guide: '磅单平拍，毛重皮重件数批号全部入镜', check: '批号、车号、件数与运单和出库单交叉比对' },
  { id: 'doc_outbound', label: '出库单', phase: 'load', required: true, group: '标识与单据', guide: '出库单平拍，含垛位号与司机栏', check: '批次、垛位号、司机栏挂车牌与运单比对' },
  { id: 'doc_delivery', label: '送货单', phase: 'unload', required: false, group: '标识与单据', guide: '卸货后收货方签字的送货单平拍', check: '收货方、批次、上车号与运单一致性' },
  { id: 'doc_receipt', label: '收货确认书', phase: 'unload', required: false, group: '标识与单据', guide: '收货方盖章确认的清单平拍', check: '车号、数量与运单比对；拼车多抬头需逐份核对' },
  { id: 'doc_exempt', label: '线下审批截图', phase: 'load', required: false, group: '标识与单据', guide: '领导同意缺项放行的审批截图或聊天记录平拍', check: '审批内容与审批意见是否清晰可读' },

  // —— 钢材 / 建材 / 重件 ——
  { id: 'bundle', label: '捆扎特写', phase: 'load', required: true, group: '钢材建材', guide: '拍捆扎带全貌，看清道数与收紧状态', check: '捆扎道数是否达标、有无松动或断裂' },
  { id: 'sleeper', label: '垫木托架', phase: 'load', required: true, group: '钢材建材', guide: '拍货物与车厢接触处的垫木', check: '垫木是否放置到位、能否防止滚动与磕碰' },
  { id: 'anti_roll', label: '防滚楔', phase: 'load', required: false, group: '钢材建材', guide: '卷类货物拍防滚楔固定状态', check: '防滚楔是否顶紧、卷体轴向是否正确' },
  { id: 'over_size', label: '超限标识', phase: 'load', required: false, group: '钢材建材', guide: '超长超宽货物拍警示标识', check: '标识是否齐全、悬挂位置是否可见' },

  // —— 散装颗粒 ——
  { id: 'base_cloth', label: '铺底布', phase: 'load', required: true, group: '散装颗粒', guide: '装货前拍铺底布铺设状态', check: '铺底是否完整覆盖车厢、有无与上单残留混杂风险' },
  { id: 'load_level', label: '装载沿口', phase: 'load', required: true, group: '散装颗粒', guide: '平视车厢沿口拍一张，看出装载高度', check: '装载是否平整、有无偏载或超沿口装载' },
  { id: 'top_close', label: '密闭顶盖', phase: 'load', required: true, group: '散装颗粒', guide: '盖好顶盖或篷布后拍全貌', check: '顶盖是否密闭、有无撒漏风险' },
  { id: 'discharge', label: '卸货口阀门', phase: 'load', required: false, group: '散装颗粒', guide: '拍卸货口或阀门关闭状态', check: '阀门是否关闭到位、有无残留渗漏' },

  // —— 化工 / 危险品 ——
  { id: 'lead_seal', label: '铅封特写', phase: 'load', required: true, group: '化工危险品', guide: '对准铅封正面拍，编号清晰可读', check: '铅封是否完好未被拆动，编号与运单登记一致' },
  { id: 'danger_label', label: '危险品标识', phase: 'load', required: true, group: '化工危险品', guide: '拍车身危险品标牌与反光条', check: '标识品类与运单货物一致、是否清晰完好' },
  { id: 'valve_cap', label: '阀门人孔盖', phase: 'load', required: true, group: '化工危险品', guide: '拍阀门与人孔盖关闭状态', check: '是否关闭到位、有无渗漏痕迹' },
  { id: 'leak_check', label: '罐体检查', phase: 'load', required: false, group: '化工危险品', guide: '沿罐体拍一张，覆盖焊缝与接口', check: '有无渗漏、凹陷或修补痕迹' },
  { id: 'doc_cert', label: '随车证件', phase: 'load', required: true, group: '化工危险品', guide: '押运员证、运输单据等平拍', check: '证件是否在有效期、与运单信息一致' },

  // —— 集装箱 / 甩挂 ——
  { id: 'container_no', label: '箱号特写', phase: 'load', required: true, group: '集装箱', guide: '对准箱号拍一张，字符完整清晰', check: '箱号与运单登记一致，有无涂改痕迹' },
  { id: 'container_seal', label: '箱铅封', phase: 'load', required: true, group: '集装箱', guide: '拍铅封编号与封体状态', check: '铅封编号一致、封体完好未拆' },
  { id: 'container_body', label: '箱体状况', phase: 'load', required: false, group: '集装箱', guide: '箱体两侧与顶部各拍一张', check: '有无凹陷、破洞、锈蚀穿孔' },
  { id: 'door_lock', label: '门锁状态', phase: 'load', required: false, group: '集装箱', guide: '拍箱门锁杆落锁状态', check: '门锁是否到位、锁杆有无变形' },
];

// ============ 货类模板（预置 6 套，含通用兜底）============
const TARP_SLOTS = ['empty', 'plate_front', 'plate_rear', 'tarp_before_lf', 'tarp_before_rf', 'tarp_before_rl', 'tarp_before_rr', 'tarp_after_lf', 'tarp_after_rf', 'tarp_after_rl', 'tarp_after_rr', 'strap', 'mark', 'doc_weight', 'doc_outbound',  'doc_delivery', 'doc_exempt', 'unload_video', 'unload_photo'];
// plateDetect（号牌检出）是 2026-11-30 从 plate 拆出来的：cr_l_vehicle / cr_u_vehicle 判"能不能识别到号牌"，
// cr_plate 判"识别到的与登记是否一致"。**漏加这里会让新维度不进模板**，
// 于是「车牌号、挂车号识别」永远显示"不适用"，而测试只报"维度数 14→13"这种看不出根因的错。
const BASE_DIMS = ['completeness', 'tarp', 'mark', 'doc', 'weighbridge', 'plateDetect', 'plate', 'batch', 'pieces', 'trailer', 'antifake', 'video', 'exemption', 'quality'];

/**
 * 统一审核模板（航哥 2026-11-30：「你当没有货类这块，所以无需区分货类，整体都不用区分货类」）。
 *
 * ⚠️ 这里**只有一套**模板，不再按货类匹配。原来是 7 套（棉花 / 粮食 / 钢材 / 散装 / 化工 / 集装箱 / 通用），
 * 其中钢材、散装、化工、集装箱四套的 dims 不含 `mark`（唛头）——等于同一批照片在不同货类下查的项不一样，
 * 散装货还因此不查件数。取消区分后：所有运单共用同一套 13 个维度、同一套必拍节点。
 *
 * 货类字段本身保留（运单信息照常显示、唛头文案里当货物名用），但它**不再决定查什么**。
 * slots 沿用原 cotton 的 TARP_SLOTS（最全的一套），保证导入弹窗的应拍清单不因这次改动缩水。
 */
export const UNIFIED_TEMPLATE: AuditTemplate = {
  id: 'unified', name: '统一审核模板（不区分货类）', match: [],
  slots: TARP_SLOTS, dims: BASE_DIMS,
  note: '所有运单共用同一套判定项，不按货类分叉',
};

/**
 * 数组形态保留（多处按 `.find((t) => t.id === …)` 取用），但**永远只有统一模板这一项**。
 * 不要再往里加第二套——加回去就等于重新按货类分叉。
 */
export const AUDIT_TEMPLATES: AuditTemplate[] = [UNIFIED_TEMPLATE];


// ============ 用户可改的配置（reactive 单例）============
export interface SlotOverride {
  required?: boolean;
  guide?: string;
  check?: string;
}

export const auditRuleState = reactive({
  /**
   * 生效模板 id。已不区分货类，恒为 'unified'（航哥 2026-11-30）。
   * 保留这个字段是因为 templateSlots 按模板 id 存用户的槽位改动，删了会丢「恢复预置」能力。
   */
  defaultTemplateId: 'unified',
  /** 用户勾选启用的维度（在模板基础上再收窄） */
  disabledDims: [] as string[],
  /** 重要项覆盖：dim → 重要与否 */
  importantOverrides: {} as Record<string, boolean>,
  /** 槽位说明文案与必拍属性的用户改动（按槽位 id） */
  slotOverrides: {} as Record<string, SlotOverride>,
  /**
   * 每套模板的生效槽位清单（templateId → slotId[]）。
   * 未设置时取模板预置值——增删槽位写在这里，绝不改 AUDIT_TEMPLATES 常量，
   * 否则「恢复预置」救不回被改坏的模板。
   */
  templateSlots: {} as Record<string, string[]>,
});

/** 某模板当前生效的槽位 id 清单 */
export function templateSlotIds(templateId: string): string[] {
  return auditRuleState.templateSlots[templateId]
    ?? AUDIT_TEMPLATES.find((t) => t.id === templateId)?.slots
    ?? [];
}

export const SLOT_MAP: Record<string, SlotRule> = Object.fromEntries(SLOT_LIBRARY.map((s) => [s.id, s]));
export const DIM_MAP: Record<string, DimRule> = Object.fromEntries(DIM_RULES.map((d) => [d.dim, d]));

/**
 * dim → 统一显示名。审核台与规则面板共用这一个口径（禅模式已下线），
 * 内置 48 单的 dimensions 里存着旧标签（材料完整性、装载防护…），显示时一律用这张表覆盖，
 * 免得改了面板名字、单据详情还是旧名字。
 */
export const DIM_LABEL: Record<string, string> = Object.fromEntries(DIM_RULES.map((d) => [d.dim, d.label]));

/** 货类 → 模板；未命中走通用兜底 */
/**
 * 取生效模板。**cargo 参数保留但完全忽略**——已不区分货类（航哥 2026-11-30）。
 * 留着参数是为了不改几十处调用点；传 '棉花'、'钢材'、'' 结果都一样。
 */
export function matchTemplate(_cargo?: string): AuditTemplate {
  return AUDIT_TEMPLATES.find((t) => t.id === auditRuleState.defaultTemplateId) ?? UNIFIED_TEMPLATE;
}

export interface ResolvedRules {
  template: AuditTemplate;
  /** 生效槽位（含用户改动），按装货 / 卸货分组 */
  slots: SlotRule[];
  loadSlots: SlotRule[];
  unloadSlots: SlotRule[];
  /** 生效维度（用户未勾选的已剔除） */
  dims: DimRule[];
  requiredSlotCount: number;
}

/** 解析某货类下真正生效的规则 */
export function resolveRules(_cargo?: string): ResolvedRules {
  const template = matchTemplate();
  const slots = templateSlotIds(template.id)
    .map((id) => SLOT_MAP[id])
    .filter((s): s is SlotRule => !!s)
    .map((s) => {
      const o = auditRuleState.slotOverrides[s.id] ?? {};
      return {
        ...s,
        required: o.required ?? s.required,
        guide: o.guide ?? s.guide,
        check: o.check ?? s.check,
      };
    });
  const dims = template.dims
    .filter((d) => !auditRuleState.disabledDims.includes(d))
    .map((d) => DIM_MAP[d])
    .filter((d): d is DimRule => !!d)
    .map((d) => ({ ...d, defaultImportant: auditRuleState.importantOverrides[d.dim] ?? d.defaultImportant }));
  return {
    template,
    slots,
    loadSlots: slots.filter((s) => s.phase === 'load'),
    unloadSlots: slots.filter((s) => s.phase === 'unload'),
    dims,
    requiredSlotCount: slots.filter((s) => s.required).length,
  };
}

/** 某维度在该货类下是否启用 */
export function isDimEnabled(dim: string, _cargo?: string): boolean {
  return resolveRules().dims.some((d) => d.dim === dim);
}

/** 某维度是否重要项（决定 fail 是否触发驳回） */
export function isDimImportant(dim: string, _cargo?: string): boolean {
  const found = resolveRules().dims.find((d) => d.dim === dim);
  return found ? found.defaultImportant : DIM_MAP[dim]?.defaultImportant ?? true;
}

/**
 * 勾选 / 取消一个核验项（航哥 2026-11-27：勾哪个就识别哪个）。
 * 两道护栏，返回 false 表示被拒绝、状态未变：
 *   ① 默认项（图片质量 / 防作假）锁死不可取消；
 *   ② 可勾选项至少保留一个，不允许全部取消（航哥：必须勾选一个）。
 */
export function toggleDim(dim: string): boolean {
  if (ALWAYS_ON_DIMS.includes(dim)) return false;
  if (!CHECKABLE_DIMS.includes(dim)) return false;
  const idx = auditRuleState.disabledDims.indexOf(dim);
  if (idx >= 0) {
    auditRuleState.disabledDims.splice(idx, 1);
    return true;
  }
  const stillOn = CHECKABLE_DIMS.filter((d) => d !== dim && !auditRuleState.disabledDims.includes(d));
  if (stillOn.length === 0) return false;
  auditRuleState.disabledDims.push(dim);
  return true;
}

/** 当前生效的勾选数（可勾选项 + 默认项），面板头部用 */
export const enabledDimCount = computed(
  () => DIM_RULES.length - auditRuleState.disabledDims.filter((d) => CHECKABLE_DIMS.includes(d)).length,
);

/** 规则面板用的分组视图 */
export const slotGroups = computed(() => {
  const groups = new Map<string, SlotRule[]>();
  SLOT_LIBRARY.forEach((s) => {
    const list = groups.get(s.group) ?? [];
    list.push(s);
    groups.set(s.group, list);
  });
  return [...groups.entries()].map(([group, slots]) => ({ group, slots }));
});

/** 规则概览（审核台顶部展示当前生效范围） */
export function ruleSummary(_cargo?: string): string {
  const r = resolveRules();
  return `${r.template.name}｜${r.slots.length} 个拍照节点（必拍 ${r.requiredSlotCount}）｜${r.dims.length} 项核验`;
}


// ============ 三层联动规则模型（2026-11-27 航哥定）============
// ①信息识别（识别什么）→ ②判定标准（怎么算对）→ ③通过标准（怎样算通过）
// 三层严格级联：上层没勾，下层自动失效并连带取消。
// 面板里全部是勾选/档位，**没有任何文本输入框**（航哥：不能有人工输入，全部都要勾选）。

/** 判定标准的结果四态：满足 / 不满足 / 无从判断 / 本轮不适用 */
export type CriterionVerdict = 'met' | 'notMet' | 'uncertain' | 'na';

/**
 * 「车辆拍照方位」的九个子项（航哥 2026-11-27：子项是**可选的**，不是纯展示）。
 * 至少保留一个；方位以车辆自身左右为准。
 */
export const POSITION_ITEMS: { id: string; label: string }[] = [
  { id: 'pos_empty', label: '空车' },
  { id: 'pos_head', label: '车头' },
  { id: 'pos_tail', label: '车尾' },
  { id: 'pos_lf', label: '左前' },
  { id: 'pos_rf', label: '右前' },
  { id: 'pos_lb', label: '左后' },
  { id: 'pos_rb', label: '右后' },
  { id: 'pos_left', label: '左侧' },
  { id: 'pos_right', label: '右侧' },
];
export const POSITION_MAP: Record<string, { id: string; label: string }> = Object.fromEntries(
  POSITION_ITEMS.map((p) => [p.id, p]),
);

/**
 * 支持「区分盖篷布前 / 后」的方位（航哥 2026-11-28）。
 * 只有车身四角与左右两侧需要区分——空车、车头、车尾与篷布状态无关，不给这个开关。
 */
export const TARP_SPLITTABLE = ['pos_lf', 'pos_rf', 'pos_lb', 'pos_rb', 'pos_left', 'pos_right'];

/**
 * 默认开启区分的方位：四角。
 * 依据是槽位库里 tarp_before_{lf,rf,rl,rr} 与 tarp_after_{lf,rf,rl,rr} 共 8 个槽位全部
 * `required: true` —— 现行口径本来就要求四角各拍盖前、盖后两张。
 * 左侧 / 右侧在槽位库里没有对应的篷布槽位，所以默认关闭，需要时手动打开。
 */
export const TARP_SPLIT_DEFAULT_ON = ['pos_lf', 'pos_rf', 'pos_lb', 'pos_rb'];

/** 「区分」开关的备注，按航哥口述原话落到界面上 */
export const TARP_SPLIT_NOTE = '若区分，则是两张：盖篷布前一张、盖篷布后一张，并识别是否盖篷布。';

/**
 * 信息识别项。
 * ⚠️ 面板已不再单独渲染这一层（航哥 2026-11-27 八次定：只留判定标准与通过标准两栏）。
 * 识别项仍然保留，因为它们是「判定标准 → 核验维度」之间的桥：
 * 生效状态由判定标准派生（见 isRecOn），维度启停仍由识别项驱动（见 syncDisabledDims）。
 */
export interface RecognitionItem {
  id: string;
  label: string;
  /** 识别什么（面板说明） */
  desc: string;
  /**
   * 所属环节。⚠️ 面板已去掉「信息识别」栏（航哥 2026-11-27 八次定），
   * 这个字段不再用于界面分组，只作为识别项的归属说明与断言依据。
   */
  group: '装货' | '卸货' | '其他';
  /** 结论落到哪个既有核验维度上展示（多个识别项可共用一个维度） */
  dim: string;
  /** 默认项：始终开启，不可取消 */
  alwaysOn?: boolean;
  /** 该项下的可勾选子项 id（目前只有「车辆拍照方位」用，指向 POSITION_ITEMS） */
  positions?: string[];
  /** 该项下方的补充说明 */
  note?: string;
}

/**
 * 第①栏「信息识别与判定」的条目（历史名叫 Criterion，界面已不再叫「判定标准」）。
 * 一条 = 一类材料，下面可挂 fields（可识别字段）或对应的方位子项。
 */
export interface Criterion {
  id: string;
  label: string;
  /** 这条标准判什么 */
  desc: string;
  /** 依赖的识别项（AND）：任一未勾选，本标准自动失效（级联） */
  requires?: string[];
  /** 依赖的识别项（OR）：装货或卸货任一侧勾了就能用——一致性类不区分装卸货，所以用它 */
  requiresAny?: string[];
  dim: string;
  /** 分组名必须与 CRIT_GROUPS 一致：装货 / 卸货 / 一致性 / 通用 */
  group: '装货' | '卸货' | '一致性' | '通用';
  /**
   * 父标准 id：本条嵌套在父条下面渲染，父条关掉则本条一并失效。
   * 航哥 2026-11-28：「方位正确、必拍齐全」放到父条下边——父条底下内容多，
   * 车牌号/挂车号是一块，方位识别对不对是另一块。
   * ⚠️ 父条 2026-11-30 由「车辆照片识别」改名为「车牌号、挂车号识别」（航哥：它回答的是能不能识别到号牌、
   * 几张图识别到，不是泛泛的"车辆照片"）。层级关系不变，方位仍是它的子条。
   */
  parent?: string;
  /**
   * 本条**额外**覆盖的核验维度（dim 之外的）。
   * 航哥 2026-11-28 删掉独立的「篷布已盖」条目之后，篷布是否盖好并入
   * 「方位正确、必拍齐全」——盖前/盖后照片本来就归它管，备注里也写了"并识别是否盖篷布"。
   * 没有这个字段，tarp 维度会因为没有任何标准挂载而被 syncDisabledDims 永久下线，
   * 「篷布覆盖」卡片会从全部运单上消失，且"车尾未盖篷布"再也判不出驳回。
   */
  alsoDims?: string[];
  /**
   * 始终开启、不可取消（图片质量合格 / 无作假痕迹）。
   * 不要用 group 来判断锁定：一致性组 4 条、装货卸货 16 条都可以取消，只有通用组这 2 条锁死。
   * 「属于哪一组」与「能不能取消」是两件事，必须靠这个显式字段区分——
   * 11-27 通用与一致性曾短暂合并过，当时靠组名判锁定会误锁 4 条一致性标准。
   */
  locked?: boolean;
  /**
   * **暂未上线**：置灰、不可勾选、不计入任何统计与展示（航哥 2026-11-30）。
   * 与 `locked` 正好相反——locked 是"锁死开启、取消不掉"，notOnline 是"锁死关闭、勾不上"。
   * 两者都必须用显式字段，不能靠 group 或 kind 推断（见 locked 的注释）。
   *
   * ⚠️ 上线时只删这个标记即可，`isCriterionOn` / `isFieldAvailable` / `isRecOn` /
   * `activeCriterionIds` 全部经由它派生，会自动跟着恢复。
   */
  notOnline?: boolean;
  /** exists 存在性 / match 一致性 / quality 质量 */
  kind: 'exists' | 'match' | 'quality';
  /**
   * 本条能从这类材料里识别出的字段（子字段可单独勾选，见 FIELD_ITEMS）。
   * 航哥 2026-11-27 九次定：第①栏改名「信息识别与判定」，组织方式从「字段维度」改成「材料维度」——
   * 视频 / 唛头照片 / 单据照片 / 地磅照片 / 车辆照片 各一条，每条挂自己能读出的字段。
   * 原「齐全 / 识别」两小类已合并（sub 字段随之删除），三条「XX已上传」已去掉。
   */
  fields?: string[];
  /** 缺项类标准：线下审批截图可抵消的范围（车牌不符、作假这类实质问题不可抵消） */
  missingKind?: boolean;
  /** 该条标准下方的补充声明 */
  note?: string;
  /** 默认是否关键项（关键项不满足 → 直接驳回） */
  defaultKey: boolean;
}

export const RECOGNITION_ITEMS: RecognitionItem[] = [
  {
    id: 'rec_l_position', label: '拍照方位', desc: '识别照片是从哪个方位拍的、必拍方位是否齐全',
    group: '装货', dim: 'completeness',
    positions: POSITION_ITEMS.map((p) => p.id),
    note: '方位以车辆自身左右为准。',
  },
  {
    id: 'rec_l_video', label: '视频识别', desc: '识别装卸货视频的时长与连续性，并从中抽帧检出号牌',
    group: '装货', dim: 'video' },
  {
    id: 'rec_l_mark', label: '唛头照片识别', desc: '识别批次号唛上的批次号（只看批次号唛；件数改由单据识别，重量为单件包装规格不可用）',
    group: '装货', dim: 'mark' },
  {
    id: 'rec_l_doc', label: '单据照片识别', desc: '识别磅单、出库单、送货单上的运单号、车牌号、挂车号、批次号、件数与重量',
    group: '装货', dim: 'doc' },
  {
    id: 'rec_l_weigh', label: '地磅照片识别', desc: '识别地磅称重记录上的重量',
    group: '装货', dim: 'weighbridge' },
  {
    id: 'rec_l_vehicle', label: '车牌号、挂车号识别', desc: '识别车辆照片上的车牌号与挂车号',
    // dim 跟着条目一起从 plate 挪到 plateDetect（2026-11-30 拆维度）：本识别项对应的是
    // "能不能读到号牌"，不是"读到的对不对"。只改 label 不改 dim 会留下半套口径。
    group: '装货', dim: 'plateDetect' },
  {
    id: 'rec_l_exempt', label: '线下审批截图', desc: '识别随车材料里有没有线下审批截图；没有就是没有，不影响其他项判定',
    group: '装货', dim: 'exemption' },
  {
    id: 'rec_u_position', label: '拍照方位', desc: '识别照片是从哪个方位拍的、必拍方位是否齐全',
    group: '卸货', dim: 'completeness',
    positions: POSITION_ITEMS.map((p) => p.id),
    note: '方位以车辆自身左右为准。',
  },
  {
    id: 'rec_u_video', label: '视频识别', desc: '识别装卸货视频的时长与连续性，并从中抽帧检出号牌',
    group: '卸货', dim: 'video' },
  {
    id: 'rec_u_mark', label: '唛头照片识别', desc: '识别批次号唛上的批次号（只看批次号唛；件数改由单据识别，重量为单件包装规格不可用）',
    group: '卸货', dim: 'mark' },
  {
    id: 'rec_u_doc', label: '单据照片识别', desc: '识别磅单、出库单、送货单上的运单号、车牌号、挂车号、批次号、件数与重量',
    group: '卸货', dim: 'doc' },
  {
    id: 'rec_u_weigh', label: '地磅照片识别', desc: '识别地磅称重记录上的重量',
    group: '卸货', dim: 'weighbridge' },
  {
    id: 'rec_u_vehicle', label: '车牌号、挂车号识别', desc: '识别车辆照片上的车牌号与挂车号',
    group: '卸货', dim: 'plateDetect' },
  {
    id: 'rec_u_exempt', label: '线下审批截图', desc: '识别随车材料里有没有线下审批截图；没有就是没有，不影响其他项判定',
    group: '卸货', dim: 'exemption' },
  { id: 'rec_quality', label: '图片质量', desc: '识别清晰度、亮度与遮挡是否达标', group: '其他', dim: 'quality', alwaysOn: true },
  { id: 'rec_antifake', label: '防作假', desc: '识别重复图、翻拍屏幕、AI 生成痕迹', group: '其他', dim: 'antifake', alwaysOn: true },
];

/**
 * 条目清单。**数组顺序即面板呈现顺序**，装货 / 卸货两组都把「车牌号、挂车号识别」放在第一位，
 * 紧随其后的是它的子标准「方位正确、必拍齐全」（靠 `parent` 挂上去，不在顶层渲染）。
 * 航哥 2026-11-28：父条底下内容多——车牌号/挂车号是一块，方位识别对不对是另一块。
 */
export const CRITERIA: Criterion[] = [
  // 航哥 2026-11-30：这一条的核心不是"有没有车辆照片"，而是**号牌能不能识别到、几张图识别到**。
  // 原来它与「车牌号一致」共用 plate 维度，两张卡显示同一句理由，看不出各自判什么——
  // 所以拆出独立的 plateDetect 维度：本条管"检出覆盖"，cr_plate 管"与登记是否一致"。
  { id: 'cr_l_vehicle', label: '车牌号、挂车号识别', desc: '装货照片里能不能识别到车牌号与挂车号，几张图识别到', requires: ['rec_l_vehicle'], fields: ['f_plate', 'f_trailer'],
    dim: 'plateDetect', group: '装货', kind: 'quality', defaultKey: false,
    note: '只判"能不能识别到"，不判"对不对"——识别到的号牌与登记是否一致由一致性组的「车牌号一致」「挂车号一致」判。纯侧面照看不到车头车尾，识别不到号牌是正常的，不算问题。' },
  { id: 'cr_l_position', label: '方位正确、必拍齐全',
    desc: '必拍方位一张不缺、照片与方位对得上；盖前/盖后照片同时用于识别篷布有没有盖上',
    requires: ['rec_l_position'], parent: 'cr_l_vehicle',
    dim: 'completeness', alsoDims: ['tarp'], group: '装货', kind: 'exists', defaultKey: true },
  // 暂未上线（航哥 2026-11-30）：视频识别与地磅照片识别当前不提供，置灰不可选
  { id: 'cr_l_video', label: '视频识别', desc: '从视频中抽帧检出号牌，视频需连续未中断', requires: ['rec_l_video'], fields: ['f_plate', 'f_trailer'],
    dim: 'video', group: '装货', kind: 'quality', defaultKey: false, notOnline: true },
  // 唛头的可识别字段一路收窄（航哥 2026-11-30）：批次号+件数+重量 → 批次号+件数 → **只剩批次号**。
  // 重量是单件包装规格（250kg/包），与整车登记毛重不是一个口径；件数改由单据承担（见 cr_pieces）。
  // 唛头票面上的重量、件数文字仍会出现在识别卡的 OCR 全文段里（原样抄录），
  // 只是不作为结构化字段返回、不参与判定。
  { id: 'cr_l_mark', label: '唛头照片识别', desc: '从批次号唛上读出批次号（只看批次号唛，其余唛头不参与核验）', requires: ['rec_l_mark'], fields: ['f_batch'],
    dim: 'mark', group: '装货', kind: 'quality', defaultKey: false },
  { id: 'cr_l_doc', label: '单据照片识别', desc: '从磅单、出库单、送货单上读出运单号、车牌号、挂车号、批次号、件数与重量', requires: ['rec_l_doc'],    // ⚠️ 重量挂载的三次反复（航哥 2026-11-30 一天内）：
    //   ① 11-28 加上 f_weight → ② 11-30 下午去掉（"以地磅为准，避免两个重量打架"）
    //   → ③ 11-30 晚加回来，同时把 f_weight 从**唛头**摘掉。
// 原因：地磅照片识别改为暂未上线，重量失去了唯一来源；唛头上的净重是单件包装规格
// （如 250kg/包），与整车登记毛重不是一个口径，不能拿来比对。
// 单据（出库单/送货单）上的毛重才是整车口径，所以重量归到单据。
// ⚠️ 口径为**毛重**（航哥 2026-11-30 深夜定，重量只返一个值）。V1.5 曾定为净重，当晚改口。
    // 登记值与识别值必须同源，否则凭空 12% 偏差会让「重量一致」100% 判不合格。
    // 别再按②的理由把它删掉——那个理由的前提（地磅可用）已经不成立。
    fields: ['f_waybill', 'f_plate', 'f_trailer', 'f_batch', 'f_pieces', 'f_weight'],
    dim: 'doc', group: '装货', kind: 'quality', defaultKey: false },
  { id: 'cr_l_weigh', label: '地磅照片识别', desc: '从地磅称重记录上读出重量', requires: ['rec_l_weigh'], fields: ['f_weight'],
    dim: 'weighbridge', group: '装货', kind: 'quality', defaultKey: false, notOnline: true },
  // 条目名三次演进（航哥 2026-11-30 一天内）：「检出审批豁免证据」→「检出线下审批截图」→**「聊天截图识别」**。
  // 最终跟其它材料类条目统一成「XX识别」的命名（当时叫车辆照片识别 / 唛头照片识别 / 单据照片识别 /
  // 地磅照片识别 / 聊天截图识别），也与识别卡的文件类型名「聊天截图」对齐。
  // "可作豁免证据""检出即转人工"这些**用途**全部放进问号说明，不占条目名。
  { id: 'cr_l_exempt', label: '聊天截图识别', desc: '识别聊天截图里的审批内容与审批意见', requires: ['rec_l_exempt'],
    dim: 'exemption', group: '装货', kind: 'exists', defaultKey: false,
    note: '识别的就是线下审批截图——领导同意缺项放行的审批记录，微信聊天截图平拍也算。检出后不直接驳回：它可以作为豁免证据，转人工审核由人判断是否放行。没有截图是常态，不会因为"没检出"而扣分。' },
  { id: 'cr_u_vehicle', label: '车牌号、挂车号识别', desc: '卸货照片里能不能识别到车牌号与挂车号，几张图识别到', requires: ['rec_u_vehicle'], fields: ['f_plate', 'f_trailer'],
    dim: 'plateDetect', group: '卸货', kind: 'quality', defaultKey: false,
    note: '只判"能不能识别到"，不判"对不对"——识别到的号牌与登记是否一致由一致性组的「车牌号一致」「挂车号一致」判。纯侧面照看不到车头车尾，识别不到号牌是正常的，不算问题。' },
  { id: 'cr_u_position', label: '方位正确、必拍齐全',
    desc: '必拍方位一张不缺、照片与方位对得上；盖前/盖后照片同时用于识别篷布有没有盖上',
    requires: ['rec_u_position'], parent: 'cr_u_vehicle',
    dim: 'completeness', alsoDims: ['tarp'], group: '卸货', kind: 'exists', defaultKey: true },
  { id: 'cr_u_video', label: '视频识别', desc: '从视频中抽帧检出号牌，视频需连续未中断', requires: ['rec_u_video'], fields: ['f_plate', 'f_trailer'],
    dim: 'video', group: '卸货', kind: 'quality', defaultKey: false, notOnline: true },
  { id: 'cr_u_mark', label: '唛头照片识别', desc: '从批次号唛上读出批次号（只看批次号唛，其余唛头不参与核验）', requires: ['rec_u_mark'], fields: ['f_batch'],
    dim: 'mark', group: '卸货', kind: 'quality', defaultKey: false },
  { id: 'cr_u_doc', label: '单据照片识别', desc: '从磅单、出库单、送货单上读出运单号、车牌号、挂车号、批次号、件数与重量', requires: ['rec_u_doc'],    // ⚠️ 重量挂载的三次反复（航哥 2026-11-30 一天内）：
    //   ① 11-28 加上 f_weight → ② 11-30 下午去掉（"以地磅为准，避免两个重量打架"）
    //   → ③ 11-30 晚加回来，同时把 f_weight 从**唛头**摘掉。
// 原因：地磅照片识别改为暂未上线，重量失去了唯一来源；唛头上的净重是单件包装规格
// （如 250kg/包），与整车登记毛重不是一个口径，不能拿来比对。
// 单据（出库单/送货单）上的毛重才是整车口径，所以重量归到单据。
// ⚠️ 口径为**毛重**（航哥 2026-11-30 深夜定，重量只返一个值）。V1.5 曾定为净重，当晚改口。
    // 登记值与识别值必须同源，否则凭空 12% 偏差会让「重量一致」100% 判不合格。
    // 别再按②的理由把它删掉——那个理由的前提（地磅可用）已经不成立。
    fields: ['f_waybill', 'f_plate', 'f_trailer', 'f_batch', 'f_pieces', 'f_weight'],
    dim: 'doc', group: '卸货', kind: 'quality', defaultKey: false },
  { id: 'cr_u_weigh', label: '地磅照片识别', desc: '从地磅称重记录上读出重量', requires: ['rec_u_weigh'], fields: ['f_weight'],
    dim: 'weighbridge', group: '卸货', kind: 'quality', defaultKey: false, notOnline: true },
  { id: 'cr_u_exempt', label: '聊天截图识别', desc: '识别聊天截图里的审批内容与审批意见', requires: ['rec_u_exempt'],
    dim: 'exemption', group: '卸货', kind: 'exists', defaultKey: false,
    note: '识别的就是线下审批截图——领导同意缺项放行的审批记录，微信聊天截图平拍也算。检出后不直接驳回：它可以作为豁免证据，转人工审核由人判断是否放行。没有截图是常态，不会因为"没检出"而扣分。' },
  { id: 'cr_plate', label: '车牌号一致', desc: '照片号牌与登记车牌互比一致', requiresAny: ['rec_l_vehicle', 'rec_u_vehicle'],
    dim: 'plate', group: '一致性', kind: 'match', defaultKey: true },
  { id: 'cr_trailer', label: '挂车号一致', desc: '车尾挂车牌组内互比一致', requiresAny: ['rec_l_vehicle', 'rec_u_vehicle'],
    dim: 'trailer', group: '一致性', kind: 'match', defaultKey: true },
  { id: 'cr_batch', label: '批次号一致', desc: '识别到的批号与系统录入一致', requiresAny: ['rec_l_mark', 'rec_u_mark'],
    dim: 'batch', group: '一致性', kind: 'match', defaultKey: true },
  // 航哥 2026-11-28 新增。件数由唛头照片与单据照片识别（见 cr_*_mark / cr_*_doc 的 f_pieces），
  // 口径与「挂车号一致」相同——**组内互比**，不需要系统录入基准就能判，
  // 因此不会像「重量一致」那样在导入单上因无基准而自动废弃。
  // 唛头不再识别件数（航哥 2026-11-30），件数唯一来源变成单据；
  // 所以这条从"唛头与单据组内互比"改成"单据件数与登记件数比对"，requiresAny 里去掉唛头两项。
  { id: 'cr_pieces', label: '件数一致', desc: '单据上识别到的件数与登记件数比对一致', requiresAny: ['rec_l_doc', 'rec_u_doc'], dim: 'pieces', group: '一致性', kind: 'match', defaultKey: true },
  { id: 'cr_weigh', label: '重量一致', desc: '毛重与运单登记重量的偏差在允许范围内', requiresAny: ['rec_l_weigh', 'rec_u_weigh'],
    dim: 'weighbridge', group: '一致性', kind: 'match', defaultKey: true },
  { id: 'cr_quality', label: '图片质量合格', desc: '识别清晰度、亮度与遮挡是否达标', requires: ['rec_quality'], dim: 'quality', group: '通用', kind: 'quality', locked: true, defaultKey: false, note: '照片是本单唯一的核验依据。凡拍摄效果或图片质量影响识别与判断的——模糊、过暗或过曝、逆光、遮挡、角度倾斜、距离过远、关键信息出框——一律判不合格。' },
  { id: 'cr_antifake', label: '无作假痕迹', desc: '无重复图、翻拍屏幕、AI 生成痕迹', requires: ['rec_antifake'], dim: 'antifake', group: '通用', kind: 'quality', locked: true, defaultKey: true },
];

/**
 * 可识别字段库（航哥 2026-11-27 九次定）。
 * 一个字段可能被多类材料读到（车牌号在视频、单据、车辆照片里都有），
 * 所以字段是共享枚举，由各条判定标准用 fields 声明自己覆盖哪些。
 */
export const FIELD_ITEMS: { id: string; label: string }[] = [
  { id: 'f_waybill', label: '运单号' },
  { id: 'f_plate', label: '车牌号' },
  { id: 'f_trailer', label: '挂车号' },
  { id: 'f_batch', label: '批次号' },
  { id: 'f_pieces', label: '件数' },
  { id: 'f_weight', label: '重量' },
];
export const FIELD_MAP: Record<string, { id: string; label: string }> = Object.fromEntries(FIELD_ITEMS.map((f) => [f.id, f]));

export const REC_MAP: Record<string, RecognitionItem> = Object.fromEntries(RECOGNITION_ITEMS.map((r) => [r.id, r]));
export const CRITERION_MAP: Record<string, Criterion> = Object.fromEntries(CRITERIA.map((c) => [c.id, c]));

/**
 * 暂未上线的角标文案（航哥 2026-11-30）：置灰 + 不可选 + 这句话说明原因。
 * ⚠️ 必须定义在 toggleCriterion 之前——const 不提升，放后面会触发 TS
 * "Block-scoped variable used before its declaration"，也让读代码的人以为它还没定义。
 */
export const NOT_ONLINE_TEXT = '暂未上线';

/**
 * 第③层通过标准（航哥 2026-11-27 定稿）：**固定三条，不做成可配置档位**。
 * 「关注哪些标准」由第②层勾选本身表达——勾了的就必须满足，没勾的识别了也不影响通过判断，
 * 所以不需要「关键项」标记，也不需要满足比例阈值。
 */
/**
 * 第②栏「通过标准」的固定三条规则（航哥 2026-11-30 深夜二次定稿）。
 *
 * 这一版把**驳回与人工审核的边界重新划了**，是本轮最实质的改动：
 *   驳回  = 只有两种确定的错：**缺图片** / **内容不对、内容不一致**
 *   人工  = 一切"系统拿不准"的情况：检出线下审批截图、图片不清晰或识别不清、
 *           **识别不到、无法比对**
 * 关键变化：「识别不到、无法比对」原来归在驳回里（旧 note 就写着"含识别不到、无法比对的情况"），
 * 现在**移到人工审核**——AI 没读出来不等于司机没拍，直接驳回会误伤。
 *
 * 实现上正好对上五态：`fail`（明确不合格）→ 驳回；`warn`（存疑）/`undetermined`（无法判定）
 * → 人工审核；`skipped`（不适用）不计入。图片质量是唯一例外：连 `fail` 也走人工（见质量门槛）。
 *
 * ⚠️ 三条 verdict 里有两条…不，本版 verdict 各不相同（pass/reject/review），但 :key 仍用 id，
 * 因为人工审核那条承载了多个触发原因，将来若拆回多行 verdict 会重复。
 */
export const PASS_RULES: { id: string; verdict: 'pass' | 'reject' | 'review'; label: string; note: string }[] = [
  // ⚠️ 原文案是「勾选的判定标准全部满足」，但 V2.0 起产品已无规则配置动作（判定标准内置固定），
  // "勾选"这个词会让客户去找一个不存在的配置入口。文档侧已全文清零，原型这处是漏网的。
  { id: 'pass', verdict: 'pass', label: '判定标准全部满足', note: '→ AI审核通过，不需要人工介入' },
  { id: 'reject', verdict: 'reject', label: '缺图片，或识别出的内容不对、不一致', note: '→ AI审核驳回。只有这两种确定的错才驳回' },
  { id: 'review', verdict: 'review', label: '检出线下审批截图 / 图片不清晰、识别不清 / 识别不到、无法比对', note: '→ 需人工审核。系统拿不准的一律交给人，不直接驳回' },
];
/** 质量门槛条目：只有它判「合格」才允许直接出通过/驳回结论 */
export const QUALITY_GATE_ID = 'cr_quality';

/**
 * 「区分盖篷布前后」的默认开启集合（两侧各四个角）。
 * ⚠️ 必须定义在 passRuleState 之前：它被 reactive 初始化直接调用，放后面会踩 TDZ 白屏。
 */
function defaultTarpSplitKeys(): string[] {
  return RECOGNITION_ITEMS
    .filter((r) => (r.positions ?? []).length > 0)
    .flatMap((r) => (r.positions ?? [])
      .filter((p) => TARP_SPLIT_DEFAULT_ON.includes(p))
      .map((p) => `${r.id}__${p}`));
}

export const passRuleState = reactive({
  /**
   * 取消勾选的判定标准。
   * ⚠️ 这里**没有** offRecognition：面板已去掉「信息识别」栏（航哥 2026-11-27 八次定），
   * 识别项不再由用户单独勾选，而是由判定标准派生 —— 见 isRecOn()。
   */
  offCriteria: [] as string[],
  /** 「拍照方位」下被取消的子项，键为 `${recId}__${posId}` */
  offPositions: [] as string[],
  /** 材料类判定标准下被取消的可识别字段，键为 `${criterionId}__${fieldId}` */
  offFields: [] as string[],
  /**
   * 已开启「区分盖篷布前 / 后」的方位，键与 offPositions 同构：`${recId}__${posId}`。
   * 注意这是**白名单**（列出开启的），不是黑名单——因为默认并非全开：四角开、左右侧关。
   */
  tarpSplitPositions: defaultTarpSplitKeys(),
});

/** 子项是否可勾：所属的那个「拍照方位」识别项必须开着 */
export function isPositionAvailable(recId: string, id: string): boolean {
  return !!POSITION_MAP[id] && isRecOn(recId);
}

/**
 * 子项是否勾选。父项关掉时子项一律视为未生效，但**不清空 offPositions**——
 * 子项是父项的内部选项（不是独立一层），重新勾回父项时恢复原选择，比连带清空更符合直觉。
 */
export function isPositionOn(recId: string, id: string): boolean {
  return isPositionAvailable(recId, id) && !passRuleState.offPositions.includes(`${recId}__${id}`);
}

export function activePositionCount(recId: string): number {
  return POSITION_ITEMS.filter((p) => isPositionOn(recId, p.id)).length;
}

// ============ 方位的「区分盖篷布前 / 后」开关（航哥 2026-11-28）============

/** 这个方位能不能区分：本身在可区分名单里，且该方位子项是勾上的 */
export function isTarpSplitAvailable(recId: string, posId: string): boolean {
  return TARP_SPLITTABLE.includes(posId) && isPositionOn(recId, posId);
}

export function isTarpSplitOn(recId: string, posId: string): boolean {
  return isTarpSplitAvailable(recId, posId)
    && passRuleState.tarpSplitPositions.includes(`${recId}__${posId}`);
}

export function toggleTarpSplit(recId: string, posId: string): { ok: boolean; reason?: string } {
  if (!POSITION_MAP[posId]) return { ok: false, reason: '未知方位子项' };
  if (!TARP_SPLITTABLE.includes(posId)) {
    return { ok: false, reason: `「${POSITION_MAP[posId].label}」与篷布状态无关，不需要区分盖前盖后` };
  }
  if (!isPositionOn(recId, posId)) return { ok: false, reason: `需先勾选「${POSITION_MAP[posId].label}」方位` };
  const key = `${recId}__${posId}`;
  const i = passRuleState.tarpSplitPositions.indexOf(key);
  if (i >= 0) passRuleState.tarpSplitPositions.splice(i, 1);
  else passRuleState.tarpSplitPositions.push(key);
  return { ok: true };
}

/**
 * 该侧一共要求几张照片：每个生效方位 1 张，开了「区分」的方位算 2 张。
 * 这就是备注「若区分，则是两张」的可核对结果，面板上直接显示这个数。
 */
export function requiredPhotoCount(recId: string): number {
  return POSITION_ITEMS.reduce((n, p) => {
    if (!isPositionOn(recId, p.id)) return n;
    return n + (isTarpSplitOn(recId, p.id) ? 2 : 1);
  }, 0);
}

/** 开了区分的方位有几个（面板计数用） */
export function tarpSplitCount(recId: string): number {
  return POSITION_ITEMS.filter((p) => isTarpSplitOn(recId, p.id)).length;
}

// ============ 材料类标准下的「可识别字段」子项（航哥 2026-11-27 九次定）============
// 与方位子项完全同一套模式：父条关掉则子字段一律失能但**不清空选择**，重新勾回父条即恢复。

/** 子字段是否可勾：所属那条判定标准必须开着 */
export function isFieldAvailable(critId: string, fieldId: string): boolean {
  return !!FIELD_MAP[fieldId] && (CRITERION_MAP[critId]?.fields ?? []).includes(fieldId) && isCriterionOn(critId);
}

export function isFieldOn(critId: string, fieldId: string): boolean {
  return isFieldAvailable(critId, fieldId) && !passRuleState.offFields.includes(`${critId}__${fieldId}`);
}

export function activeFieldCount(critId: string): number {
  return (CRITERION_MAP[critId]?.fields ?? []).filter((f) => isFieldOn(critId, f)).length;
}

export function toggleField(critId: string, fieldId: string): { ok: boolean; reason?: string } {
  const c = CRITERION_MAP[critId];
  if (!c) return { ok: false, reason: '未知判定标准' };
  if (!FIELD_MAP[fieldId]) return { ok: false, reason: '未知字段' };
  if (!(c.fields ?? []).includes(fieldId)) return { ok: false, reason: `「${c.label}」识别不出${FIELD_MAP[fieldId].label}` };
  if (!isCriterionOn(critId)) return { ok: false, reason: `需先勾选「${c.label}」` };
  const key = `${critId}__${fieldId}`;
  if (isFieldOn(critId, fieldId)) {
    if (activeFieldCount(critId) <= 1) return { ok: false, reason: '至少要保留一个可识别字段' };
    passRuleState.offFields.push(key);
  } else {
    const i = passRuleState.offFields.indexOf(key);
    if (i >= 0) passRuleState.offFields.splice(i, 1);
  }
  return { ok: true };
}

export function togglePosition(recId: string, id: string): { ok: boolean; reason?: string } {
  if (!POSITION_MAP[id]) return { ok: false, reason: '未知方位子项' };
  if (!isRecOn(recId)) {
    // 识别项由判定标准派生，这里提示要说"哪条标准"而不是"哪个识别项"
    const owner = CRITERIA.find((c) => (c.requires ?? []).includes(recId));
    return { ok: false, reason: `需先勾选「${owner?.label ?? REC_MAP[recId]?.label ?? recId}」` };
  }
  const key = `${recId}__${id}`;
  if (isPositionOn(recId, id)) {
    if (activePositionCount(recId) <= 1) return { ok: false, reason: '至少要保留一个拍照方位' };
    passRuleState.offPositions.push(key);
  } else {
    const i = passRuleState.offPositions.indexOf(key);
    if (i >= 0) passRuleState.offPositions.splice(i, 1);
  }
  return { ok: true };
}


/** 第①层是否勾选（默认项恒为 true） */
/**
 * 识别项是否生效——**由判定标准派生，不再单独存储勾选态**。
 *
 * 面板去掉「信息识别」栏之后，用户唯一的控制面是判定标准。识别项的存在意义是
 * ① 撑起核验维度（syncDisabledDims）② 挂方位子项 ③ 在导入弹窗列出"将识别哪些信息"。
 * 所以规则改成：只要还有一条生效的判定标准依赖它，它就开着；依赖它的标准全被取消，它自动下线，
 * 进而带下对应的核验维度。这样"客户勾了什么就只呈现什么"的行为跟以前一致，控制面却只剩一个。
 *
 * ⚠️ isCriterionOn() 里绝不能反过来调 isRecOn()，否则互相递归。
 */
export function isRecOn(id: string): boolean {
  const r = REC_MAP[id];
  if (!r) return false;
  if (r.alwaysOn) return true;
  return CRITERIA.some((c) => isCriterionOn(c.id)
    && ((c.requires ?? []).includes(id) || (c.requiresAny ?? []).includes(id)));
}

/**
 * 判定标准挂着的「拍照方位」识别项 id；该标准下要渲染九个子项时用它。
 * 没有方位依赖的标准返回空串。
 */
export function positionRecOf(criterionId: string): string {
  const c = CRITERION_MAP[criterionId];
  if (!c) return '';
  return [...(c.requires ?? []), ...(c.requiresAny ?? [])]
    .find((r) => (REC_MAP[r]?.positions ?? []).length > 0) ?? '';
}


/**
 /**
  * 某条判定标准是否覆盖某个核验维度（dim 本身，或 alsoDims 里额外挂的）。
  *
  * ⚠️ **全项目只能用这一个函数判断覆盖关系**。曾经 syncDisabledDims 认 alsoDims、
  * 而 auditMockData 的 dimHasCriterion 只认 c.dim，两边分叉的直接后果是：
  * 删掉「篷布已盖」后，导入单的篷布维度被无条件打成 skipped +「未启用该判定标准」，
  * 而篷布其实正由「方位正确、必拍齐全」的 alsoDims 核验着。651 条断言全绿也没抓到，
  * 因为没有任何测试走 synthesizeAudit 去查 tarp 维度。
  */
 export function criterionCoversDim(c: Criterion, dim: string): boolean {
  return c.dim === dim || (c.alsoDims ?? []).includes(dim);
}

 /** 某维度当前是否有生效的判定标准覆盖（面板与合成链路共用） */
 export function dimHasActiveCriterion(dim: string): boolean {
  return CRITERIA.some((c) => criterionCoversDim(c, dim) && isCriterionOn(c.id));
 }

 /** 子标准是否可勾：父标准必须开着。
 * 没有父标准的（绝大多数）恒可勾；locked 的由 toggleCriterion 另行拦。
 */
export function isCriterionAvailable(id: string): boolean {
  const c = CRITERION_MAP[id];
  if (!c) return false;
  if (c.notOnline) return false;   // 暂未上线 → 不可勾
  return c.parent ? isCriterionOn(c.parent) : true;
}

/** 挂在某条标准下面的子标准（当前只有「方位正确、必拍齐全」挂在「车牌号、挂车号识别」下） */
export function childrenOf(id: string): Criterion[] {
  return CRITERIA.filter((c) => c.parent === id);
}

/**
 * 判定标准是否生效。
 * 看两件事：① 自己没被取消；② **父标准还开着**（嵌套子条随父条一起失效）。
 * 不再拿识别项当前置条件——识别项现在是由标准反推出来的（见 isRecOn），
 * 再拿它当门槛就是自己等自己。
 *
 * ⚠️ 父条关掉 → 子条 isCriterionOn 为 false → evaluatePass 的分母自动少一项、
 * syncDisabledDims 也会把 completeness 维度下线。三处行为靠这一个函数保持一致，
 * 不要在别处再单独判 offCriteria。
 */
export function isCriterionOn(id: string): boolean {
  const c = CRITERION_MAP[id];
  if (!c) return false;
  // 暂未上线的条目恒为关闭——放在 locked 之前判断，两个标记同时存在时以"不可用"为准
  if (c.notOnline) return false;
  if (c.locked) return true;
  if (c.parent && !isCriterionOn(c.parent)) return false;
  return !passRuleState.offCriteria.includes(id);
}

/**
 * 把第①栏的勾选同步到 auditRuleState.disabledDims：
 * **只要还有一条生效的判定标准落在这个维度上，该维度就生效。**
 *
 * ⚠️ 推导源必须是判定标准，不能是识别项。识别项现在是派生量（见 isRecOn），
 * 而且一个识别项只挂一个 dim —— 改成「材料维度」之后，`trailer` / `batch`
 * 这两个维度已经没有任何识别项直接映射（挂车号、批次号变成车辆照片/唛头/单据下的子字段了），
 * 继续按识别项推导会把这两个维度永久下线，核验结果里再也看不到它们。
 * 这条是实测断言「每个核验维度都有覆盖」抓出来的，不是推演。
 */
export function syncDisabledDims() {
  const off = DIM_RULES
    .map((d) => d.dim)
    .filter((dim) => !CRITERIA.some((c) => criterionCoversDim(c, dim) && isCriterionOn(c.id)));
  auditRuleState.disabledDims = off;
  return off;
}


/** 勾/取消第②层 */
export function toggleCriterion(id: string): { ok: boolean; reason?: string } {
  const c = CRITERION_MAP[id];
  if (!c) return { ok: false, reason: '未知判定标准' };
  if (c.notOnline) return { ok: false, reason: `${c.label}${NOT_ONLINE_TEXT}，当前不可选` };
  if (c.locked) return { ok: false, reason: `${c.label}是通用项，始终开启` };
  // 嵌套子条：父条关着的时候不许单独勾它，否则会出现"父条没开但子条在算"的悬空状态
  if (!isCriterionAvailable(id)) {
    return { ok: false, reason: `需先勾选「${CRITERION_MAP[c.parent!]?.label ?? '父项'}」` };
  }
  if (isCriterionOn(id)) {
    const survivors = CRITERIA.filter((x) => isCriterionOn(x.id) && x.id !== id);
    if (survivors.length === 0) return { ok: false, reason: '至少要保留一条判定标准' };
    passRuleState.offCriteria.push(id);
  } else {
    const i = passRuleState.offCriteria.indexOf(id);
    if (i >= 0) passRuleState.offCriteria.splice(i, 1);
  }
  // 识别项由标准派生，标准一变就要重算哪些核验维度还生效
  syncDisabledDims();
  return { ok: true };
}

export function resetPassRule() {
  passRuleState.offCriteria = [];
  passRuleState.offPositions = [];
  passRuleState.offFields = [];
  // 「区分」是白名单且有非全开的默认值，恢复默认要还原成四角开启，不能清空
  passRuleState.tarpSplitPositions = defaultTarpSplitKeys();
  syncDisabledDims();
}

/** 面板分组视图 */
/** 信息识别分组（航哥 2026-11-27：只分 装货 / 卸货 / 其他；线下审批截图归到装货和卸货里各自可选） */
/** 判定标准分组（航哥 2026-11-27 定：装货 / 卸货 / 一致性 / 通用 四类）
 *  装货、卸货里既有「缺不缺项」也有「有没有做到」；一致性单独成类且不区分装卸货；通用 = 图片质量 + 防作假 */
/**
 * 条目分组（航哥 2026-11-28 十一次定：一致性重新单拉一组）。
 * ⚠️ 这是对 11-27「通用与一致性合并成一类」的**反转**——合并只维持了一天。
 * 装货 / 卸货 = 材料维度条目（每条挂自己能识别的字段）；
 * 一致性 = 5 条跨装卸货的比对（车牌号 / 挂车号 / 批次号 / 件数 / 重量）；
 * 通用 = 图片质量合格、无作假痕迹两条始终开启项。
 */
export const CRIT_GROUPS = ['装货', '卸货', '一致性', '通用'] as const;
export function criteriaOf(group: string) { return CRITERIA.filter((c) => c.group === group); }
/** 暂未上线的条目（当前：视频识别、地磅照片识别，装卸货各一条共 4 项） */
export const notOnlineCriteria = computed(() => CRITERIA.filter((c) => c.notOnline));
/** 可选条目数 = 总数 - 暂未上线数。分母用这个，否则"已勾 17 / 21"会让人以为自己漏勾了 4 条 */
export const selectableCriterionCount = computed(() => CRITERIA.filter((c) => !c.notOnline).length);
export const activeCriterionCount = computed(() => CRITERIA.filter((c) => isCriterionOn(c.id)).length);

/**
 * 当前勾选的判定标准 id，**按 CRITERIA 顺序**。
 * 出结论时把它快照到运单上，之后规则再怎么改，这单的展示都不跟着变（航哥 2026-11-30）。
 */
export function activeCriterionIds(): string[] {
  return CRITERIA.filter((c) => isCriterionOn(c.id)).map((c) => c.id);
}
export const activeRecCount = computed(() => RECOGNITION_ITEMS.filter((r) => isRecOn(r.id)).length);

// ============ 第③层：通过标准的判定（隔离成单一函数，换口径只改这里）============

export interface CriterionResult { id: string; verdict: CriterionVerdict }
export interface PassEvaluation {
  disposition: 'pass' | 'reject' | 'review';
  /**
   * **明确**达不到标准的项 → 驳回依据。只有"缺图片""内容不对/不一致"这类确定的错。
   * ⚠️ 不再包含「识别不到、无法比对」——那类归到 uncertain，走人工审核（航哥 2026-11-30）。
   */
  unmet: string[];
  /** 存疑 / 无法判定 / 识别不到 / 无法比对的项 → 转人工审核依据 */
  uncertain: string[];
  /** 是否检出线下审批截图 */
  hasExemption: boolean;
  /** 图片质量是否不合格/存疑（航哥 2026-11-30：质量有问题一律转人工，不直接判通过或驳回） */
  hasQualityIssue: boolean;
  metCount: number;
  countedCount: number;
  reason: string;
}

/**
 * 第③层通过标准（航哥 2026-11-27 定稿，三条固定规则，不做成可配置档位）：
 *   ① 检出线下审批截图 → **转人工审核**（系统不自行放行，由人判断该不该过）
 *   ② 勾选的判定标准全部满足 → **通过**
 *   ③ 任一项达不到（不满足 / 识别不到无从比对）→ **驳回**
 * 「本轮不适用」(na) 不进分母也不拦通过——例如系统未传批次号，「批次号一致」这条就不参与判定。
 * 「检出线下审批截图」本身不算必须满足的标准：没有审批截图是常态，不能因此驳回。
 */
/**
 * 维度判定 → 判定标准四态 → 通过标准。
 * 内置的 48 单样本只存了 dimensions、没存 evaluation，用这个函数按**与导入链路完全相同的口径**现算，
 * 保证「系统推送单」与「人工导入单」在详情页给出的判定依据一致。
 */
export function evaluationFromDimensions(dims: { dim: string; verdict: string }[]): PassEvaluation {
  const results: CriterionResult[] = CRITERIA
    .filter((c) => isCriterionOn(c.id))
    .map((c) => ({ id: c.id, verdict: criterionVerdictOf(c, dims) }));
  return evaluatePass(results);
}

/**
 * 未达标项的展示信息：标准名 + 所属类，让人一眼看出是哪一类标准没过。
 * 原来还带 sub（齐全/识别），两小类已按航哥 2026-11-27 九次定合并，字段随之删除。
 */
export interface UnmetDetail { id: string; label: string; group: string }
export function unmetDetails(ev: PassEvaluation): UnmetDetail[] {
  return ev.unmet.map((id) => {
    const c = CRITERION_MAP[id];
    return { id, label: c?.label ?? id, group: c?.group ?? '' };
  });
}

/**
 * 「判定依据」栏顶部那行结论的展示文案。
 * ⚠️ 必须与 PASS_RULES 同口径 —— 二者说的是同一件事，只是 PASS_RULES 是规则说明（长）、
 * 这里是结论条（短）。航哥定的规矩：同一个东西不许存在两套叫法。
 * review 有**三个**触发原因（线下审批截图 / 图片质量 / 识别不到无法比对），
 * 以前这里只写了第一个，面板上会让人误以为只有截图才转人工。
 */
export const DISPOSITION_REASON: Record<PassEvaluation['disposition'], string> = {
  pass: '全部满足 → 通过',
  reject: '缺图片 / 内容不一致 → 驳回',
  review: '审批截图 / 图片不清 / 识别不到 → 人工审核',
};

export function evaluatePass(results: CriterionResult[]): PassEvaluation {
  const vOf = (id: string): CriterionVerdict => results.find((r) => r.id === id)?.verdict ?? 'na';
  const active = CRITERIA.filter((c) => isCriterionOn(c.id));
  // 线下审批截图在装货、卸货各有一条判定标准，任一侧检出即算「有线下审批截图」→ 转人工审核
  const EXEMPT_IDS = ['cr_l_exempt', 'cr_u_exempt'];
  const hasExemption = EXEMPT_IDS.some((id) => isCriterionOn(id) && vOf(id) === 'met');

  // 聊天截图（审批豁免证据）本身不是「必须满足」的标准：没有截图是常态，不能因此驳回，所以不进分母
  const judged = active.filter((c) => !EXEMPT_IDS.includes(c.id) && vOf(c.id) !== 'na');
  /**
   * 五态分流（航哥 2026-11-30 深夜定）：
   *   notMet（明确不合格：缺图 / 内容不一致 / 作假）  → unmet     → 驳回
   *   uncertain（存疑 / 无法判定 / 识别不到 / 无法比对）→ uncertain → 人工审核
   * 这两类以前混在一起全进 unmet 走驳回，导致"AI 没读出来"被当成"司机没拍"直接驳回。
   */
  const unmet = judged.filter((c) => vOf(c.id) === 'notMet').map((c) => c.id);
  const uncertain = judged.filter((c) => vOf(c.id) === 'uncertain').map((c) => c.id);
  const metCount = judged.length - unmet.length - uncertain.length;
  const countedCount = judged.length;
  /**
   * 未达标项的文案。装卸货对称后两侧标准**同名**，直接 join 会出现
   * 「方位正确、必拍齐全、挂车号可识别、批次号可识别、方位正确、必拍齐全、…」这种重复串；
   * 而且标签自带顿号（「方位正确、必拍齐全」），再用顿号做分隔会读不出断句。
   * 所以：同一条标准在两侧的失败合并成「装货/卸货「XX」」，条目之间用分号，标签用书名号包住。
   */
  const names = (ids: string[]) => {
    const byLabel = new Map<string, string[]>();
    ids.forEach((x) => {
      const c = CRITERION_MAP[x];
      const label = c?.label ?? x;
      const g = c?.group ?? '';
      const arr = byLabel.get(label) ?? [];
      if (g && !arr.includes(g)) arr.push(g);
      byLabel.set(label, arr);
    });
    return [...byLabel.entries()]
      .map(([label, groups]) => `${groups.length ? `${groups.join('/')}「${label}」` : `「${label}」`}`)
      .join('；');
  };
  /**
   * 质量门槛（航哥 2026-11-30）：图片质量**必须全部合格**才允许直接判通过/驳回。
   * 合格 = 'met'；'notMet'（不合格）/ 'uncertain'（存疑、无法判定）都算"碰到质量问题"→ 转人工。
   * 'na' 放行：本轮确实没有图片可判时不该把单子卡在人工队列里。
   * ⚠️ 这个判断必须在 unmet → reject **之前**，否则质量不合格会被当成普通未达标项直接驳回，
   * 而航哥要的是"先给人看"。
   */
  const qv = vOf(QUALITY_GATE_ID);
  const hasQualityIssue = isCriterionOn(QUALITY_GATE_ID) && qv !== 'met' && qv !== 'na';
  const base = { unmet, uncertain, hasExemption, hasQualityIssue, metCount, countedCount };

  // 人工审核的三个触发原因，**全部优先于驳回**：系统拿不准时不替人做决定，也不误伤司机
  if (hasExemption || hasQualityIssue || uncertain.length) {
    // reason 只写事实，"建议转人工审核"由摘要尾句统一给，避免同一句里出现两遍
    const rs: string[] = [];
    if (hasExemption) rs.push('检出线下审批截图');
    if (hasQualityIssue) rs.push(qv === 'notMet' ? '图片质量不合格' : '图片质量存疑');
    if (uncertain.length) rs.push(`${uncertain.length} 项识别不到或无法比对`);
    return { ...base, disposition: 'review', reason: rs.join('、') };
  }
  if (unmet.length) {
    return { ...base, disposition: 'reject', reason: `未达标 ${unmet.length} 条 —— ${names(unmet)}` };
  }
  return {
    ...base, disposition: 'pass',
    reason: countedCount === 0 ? '本轮无需判定项，默认通过' : `${countedCount} 项判定标准全部满足`,
  };
}

/** 维度五态的严重程度排序，用于在一条标准覆盖多个维度时取最严重的那个 */
export const VERDICT_RANK: Record<string, number> = { fail: 4, warn: 3, undetermined: 3, pass: 2, skipped: 1 };

/**
 * 一条标准覆盖的维度里**判定最严重**的那一条（连同它的 detail / notice 一起返回）。
 *
 * 这是「某条标准结论如何」的唯一来源：判定四态（criterionVerdictOf）、
 * AI识别结果里的结论标签与理由（displayChecks）、驳回结论的编号条目（conclusionText）
 * 全部由它派生。三处各算一次必然分叉——分叉过一次（alsoDims 只在规则层认、
 * 合成层不认），导入单的篷布维度就被误标成"未启用"。
 *
 * 覆盖范围 = c.dim + c.alsoDims。取最严重而不是取第一个：
 * 「方位正确、必拍齐全」同时覆盖 completeness 与 tarp，若只看 completeness，
 * completeness=pass 会把 tarp=fail 盖掉，"车尾未盖篷布"会被判通过。
 */
export function worstCoveredDim<T extends { dim: string; verdict: string; detail?: string; notice?: string }>(
  c: Criterion,
  dims: T[],
): T | null {
  let best: T | null = null;
  let rank = 0;
  for (const dim of [c.dim, ...(c.alsoDims ?? [])]) {
    const d = dims.find((x) => x.dim === dim);
    if (!d) continue;
    const r = VERDICT_RANK[d.verdict] ?? 0;
    if (r > rank) { rank = r; best = d; }
  }
  return best;
}

/**
 * 一条判定标准的四态 = 它覆盖的所有维度（dim + alsoDims）里**最严重**的那个。
 *
 * 必须取最严重、不能取第一个：「方位正确、必拍齐全」现在同时覆盖 completeness 与 tarp，
 * 若按 `dims.find(d => d.dim === c.dim)` 只取 completeness，completeness=pass 会把
 * tarp=fail 盖掉——"车尾未盖篷布、货物外露"的单会被判成通过。
 *
 * 内置样本与导入单两条链路（evaluationFromDimensions / synthesizeAudit）都必须走这个函数，
 * 否则同一张单在详情页与导入回执里会给出不同结论。
 */
export function criterionVerdictOf(c: Criterion, dims: { dim: string; verdict: string }[]): CriterionVerdict {
  return verdictToCriterion(worstCoveredDim(c, dims)?.verdict ?? 'skipped');
}

/** 维度判定 → 判定标准四态 */
export function verdictToCriterion(v: string): CriterionVerdict {
  if (v === 'pass') return 'met';
  if (v === 'fail') return 'notMet';
  if (v === 'warn' || v === 'undetermined') return 'uncertain';
  return 'na';
}

/** 统计：模板启用情况，用于面板头部 */
export const ruleStats = computed(() => ({
  templates: AUDIT_TEMPLATES.length,
  slots: SLOT_LIBRARY.length,
  dims: DIM_RULES.length,
  disabledDims: auditRuleState.disabledDims.length,
  overriddenSlots: Object.keys(auditRuleState.slotOverrides).length,
}));
