// auditRules 断言：引用完整性 / 模板命中与兜底 / 勾选生效 / 重要项覆盖
import { readFileSync } from 'node:fs';
import {
  ALWAYS_ON_DIMS, AUDIT_TEMPLATES, CHECKABLE_DIMS, CRITERIA, CRITERION_MAP, CRIT_GROUPS, UNIFIED_TEMPLATE, activeCriterionIds,
  DIM_GROUPS, DIM_LABEL, DIM_MAP, DIM_RULES, FIELD_ITEMS, FIELD_MAP, PASS_RULES, RECOGNITION_ITEMS, REC_MAP,
  SLOT_LIBRARY, SLOT_MAP,
  activeCriterionCount, activeFieldCount, activePositionCount, activeRecCount, auditRuleState, childrenOf, criterionVerdictOf, criteriaOf,
  enabledDimCount, evaluatePass, isCriterionAvailable, passRuleState, positionRecOf, toggleField,
  isCriterionOn, isDimEnabled, isDimImportant, isFieldAvailable, isFieldOn, isPositionAvailable, isPositionOn,
  isTarpSplitAvailable, isTarpSplitOn, requiredPhotoCount, tarpSplitCount, toggleTarpSplit,
  TARP_SPLITTABLE, TARP_SPLIT_DEFAULT_ON, TARP_SPLIT_NOTE, isRecOn, matchTemplate,
  NOT_ONLINE_TEXT, notOnlineCriteria, selectableCriterionCount, QUALITY_GATE_ID,
  DISPOSITION_REASON, POSITION_ITEMS, POSITION_MAP, evaluationFromDimensions, resetPassRule, resolveRules,
  ruleSummary, syncDisabledDims, toggleCriterion, unmetDetails,
  toggleDim, togglePosition, verdictToCriterion,
} from '../src/views/AgentWork/views/knowledgeBase/auditRules';

// ===== 暂未上线基线（航哥 2026-11-30）=====
// 视频识别、地磅照片识别当前不提供：置灰、不可勾选、不计入统计与展示。装卸货各一条 = 4 项。
// ⚠️ 连带效应（实测）：video 维度因无任何生效标准而**永久下线**；
// weighbridge **不会**下线——「重量一致」(cr_weigh) 仍覆盖它且仍可勾，
// 但它的 requiresAny 是 rec_l_weigh / rec_u_weigh，地磅识别不上线它就永远拿不到毛重。
const NOT_ONLINE_IDS = ['cr_l_video', 'cr_u_video', 'cr_l_weigh', 'cr_u_weigh'];
const ONLINE_N = CRITERIA.length - NOT_ONLINE_IDS.length;   // 17
const ONLINE_FIELDS = 18;                                   // 24 - 视频(2×2) - 地磅(1×2)
const BASE_DISABLED_DIMS = ['video'];                       // 全勾稳态下唯一被下线的维度

let fail = 0;
let total = 0;
const ok = (c: boolean, m: string) => { total += 1; console.log(`${c ? '✅' : '❌'} ${m}`); if (!c) fail += 1; };

// 1. 引用完整性：模板里的 slot / dim 必须在库里存在
const badSlots: string[] = [];
const badDims: string[] = [];
AUDIT_TEMPLATES.forEach((t) => {
  t.slots.forEach((s) => { if (!SLOT_MAP[s]) badSlots.push(`${t.id}:${s}`); });
  t.dims.forEach((d) => { if (!DIM_MAP[d]) badDims.push(`${t.id}:${d}`); });
});
ok(badSlots.length === 0, `模板槽位 id 全部存在于槽位库（错误 ${badSlots.length}：${badSlots.join(',')}）`);
ok(badDims.length === 0, `模板维度 id 全部存在于维度库（错误 ${badDims.length}：${badDims.join(',')}）`);

// 2. 库规模与唯一性
ok(new Set(SLOT_LIBRARY.map((s) => s.id)).size === SLOT_LIBRARY.length, `槽位库 id 唯一（${SLOT_LIBRARY.length} 个）`);
ok(new Set(DIM_RULES.map((d) => d.dim)).size === DIM_RULES.length, `维度库 dim 唯一（${DIM_RULES.length} 个）`);
// 14 = 原 9 项 + 审批豁免 + 单据信息 + 地磅重量 + 件数 + **号牌检出**（2026-11-30 从 plate 拆出）
ok(DIM_RULES.length === 14, `维度库 = 14 项（含新拆出的 plateDetect 号牌检出，实际 ${DIM_RULES.length}）`);
ok(!!DIM_MAP['plateDetect'] && DIM_MAP['plateDetect'].label === '号牌检出', '新维度 plateDetect 名为「号牌检出」');
// 航哥 2026-11-28 新增「件数一致」，配套新增 pieces 维度（每条一致性项都有自己的专属维度，
// 否则它的判定会去读别的维度的结论——例如挂到 mark 上就会拿"唛头照片有没有"当"件数对不对"）
ok(!!DIM_MAP['pieces'] && DIM_MAP['pieces'].label === '件数', `pieces 维度已进维度库，名为「件数」`);
ok(DIM_RULES.findIndex((d) => d.dim === 'pieces') === DIM_RULES.findIndex((d) => d.dim === 'batch') + 1,
  'pieces 排在 batch 之后（AI识别结果按维度库顺序展示，件数紧挨批次号才符合阅读习惯）');
ok(AUDIT_TEMPLATES.every((t) => t.dims.includes('pieces')),
  `统一模板含 pieces（缺：${AUDIT_TEMPLATES.filter((t) => !t.dims.includes('pieces')).map((t) => t.name).join('、') || '无'}）`);
ok(DIM_GROUPS.find((g) => g.group === '装货')?.dims.includes('pieces'), 'pieces 归在「装货」维度分组下');
// 航哥 2026-11-30：「你当没有货类这块，所以无需区分货类，整体都不用区分货类」
// 原来 7 套（棉花/粮食/钢材/散装/化工/集装箱/通用），钢材·散装·化工·集装箱四套还不含 mark 维度，
// 等于同一批照片在不同货类下查的项不一样。现在塌缩成 1 套，所有运单查的项完全相同。
ok(AUDIT_TEMPLATES.length === 1, `只有 1 套统一模板，不再按货类分叉（实际 ${AUDIT_TEMPLATES.length}）`);
ok(AUDIT_TEMPLATES[0].id === 'unified' && AUDIT_TEMPLATES[0] === UNIFIED_TEMPLATE, '唯一模板就是 UNIFIED_TEMPLATE');
ok(AUDIT_TEMPLATES[0].dims.length === DIM_RULES.length,
  `统一模板覆盖全部 ${DIM_RULES.length} 个维度（实际 ${AUDIT_TEMPLATES[0].dims.length}）——原先 4 套缺 mark，现在不缺了`);
ok(AUDIT_TEMPLATES[0].dims.includes('mark') && AUDIT_TEMPLATES[0].dims.includes('pieces'),
  '唛头与件数对所有运单都要查（散装货也不例外）');
ok(AUDIT_TEMPLATES[0].match.length === 0, '统一模板不带货类关键词——没有"匹配"这回事了');

// 3. 每个槽位都有预置说明（guide / check 非空）
const noGuide = SLOT_LIBRARY.filter((s) => !s.guide.trim() || !s.check.trim());
ok(noGuide.length === 0, `全部槽位都有预置 guide + check 说明（缺 ${noGuide.length}）`);
const noDesc = DIM_RULES.filter((d) => !d.desc.trim());
ok(noDesc.length === 0, '全部维度都有预置判定说明');

// 4. 不区分货类：传任何货类（含空、含乱填）都返回同一套模板
const CARGOS = ['棉花', '棉纱', '钢卷', '塑料颗粒', '液化气', '集装箱', '粮食', '煤炭', '生鲜水果', '未识别', '', '随便写点什么'];
const matched = CARGOS.map((c) => matchTemplate(c).id);
ok(new Set(matched).size === 1 && matched[0] === 'unified',
  `${CARGOS.length} 种货类输入全部落到同一套模板（实际 ${[...new Set(matched)].join(',')}）`);
ok(matchTemplate('棉花').dims.length === matchTemplate('钢材').dims.length,
  '棉花与钢材查的维度数相同（原先钢材少一个 mark）`');
ok(matchTemplate().id === 'unified', '不传货类也一样——cargo 参数已是可选');
ok(CARGOS.every((c) => matchTemplate(c).dims.includes('mark')),
  '任何货类都含唛头维度（原先钢材/散装/化工/集装箱四套不含）');

// 5. resolveRules 自洽
const r = resolveRules('棉花');
ok(r.template.id === 'unified', '任何货类都解析出统一模板');
ok(r.slots.length === r.loadSlots.length + r.unloadSlots.length, `装货 ${r.loadSlots.length} + 卸货 ${r.unloadSlots.length} = 全部 ${r.slots.length}`);
ok(r.dims.length === DIM_RULES.length, `启用全部 ${DIM_RULES.length} 维（实际 ${r.dims.length}）`);
ok(r.requiredSlotCount <= r.slots.length, `必拍 ${r.requiredSlotCount} ≤ 总节点 ${r.slots.length}`);
// 货类不再改变解析结果：钢材与棉花必须解析出完全相同的维度与槽位
const steel = resolveRules('钢材');
ok(steel.dims.map((d) => d.dim).join(',') === r.dims.map((d) => d.dim).join(','),
  '钢材与棉花解析出的维度清单逐项相同');
ok(steel.slots.map((s) => s.id).join(',') === r.slots.map((s) => s.id).join(','),
  '钢材与棉花解析出的拍照节点逐项相同');
ok(steel.dims.some((d) => d.dim === 'mark'), '钢材现在也查唛头（不区分货类的直接后果）');
ok(resolveRules().slots.length === r.slots.length, '不传货类解析结果一致');

// 6. 用户勾选生效：禁用某维度后立即从解析结果消失
auditRuleState.disabledDims = ['batch'];
ok(!isDimEnabled('batch', '棉花'), '勾选取消「批次号比对」→ 该维度不再生效');
ok(resolveRules('棉花').dims.length === DIM_RULES.length - 1, `棉花维度数 ${DIM_RULES.length} → ${DIM_RULES.length - 1}`);
auditRuleState.disabledDims = [];
ok(isDimEnabled('batch', '棉花'), `恢复勾选后维度回到 ${DIM_RULES.length} 项`);

// 7. 重要项覆盖：把非重要项改成重要项
ok(!isDimImportant('quality', '棉花'), '图像质量默认非重要');
auditRuleState.importantOverrides = { quality: true };
ok(isDimImportant('quality', '棉花'), '覆盖后图像质量变重要项');
auditRuleState.importantOverrides = {};
ok(!isDimImportant('quality', '棉花'), '清除覆盖后恢复非重要');

// 8. autoByCargo 开关已随货类区分一起删除——只有一套模板，"按货类自动套"没有意义
ok(!('autoByCargo' in auditRuleState), 'auditRuleState 里不再有 autoByCargo 开关');
ok(auditRuleState.defaultTemplateId === 'unified', `defaultTemplateId 恒为 unified（实际 ${auditRuleState.defaultTemplateId}）`);
ok(activeCriterionIds().length === ONLINE_N,
  `默认全勾时 activeCriterionIds 返回 ${ONLINE_N} 条（总数 ${CRITERIA.length} 减去暂未上线 ${NOT_ONLINE_IDS.length}）`);
ok(NOT_ONLINE_IDS.every((id) => !activeCriterionIds().includes(id)),
  '暂未上线的 4 条不进快照——老单不会显示出永远不适用的空卡');
toggleCriterion('cr_weigh');
ok(activeCriterionIds().length === ONLINE_N - 1 && !activeCriterionIds().includes('cr_weigh'),
  `取消一条后快照里就没有它（${ONLINE_N} → ${activeCriterionIds().length}）`);
ok(activeCriterionIds().join(',') === CRITERIA.filter((c) => isCriterionOn(c.id)).map((c) => c.id).join(','),
  'activeCriterionIds 的顺序 == CRITERIA 顺序（快照展示要靠它保序）');
toggleCriterion('cr_weigh');

// 9. 槽位说明可改（客户自定义文案）
auditRuleState.slotOverrides = { strap: { required: true, check: '客户自定义：绑带必须双扣' } };
const custom = resolveRules().slots.find((s) => s.id === 'strap');
ok(custom?.check === '客户自定义：绑带必须双扣', '槽位核验说明可被客户覆盖');
ok(custom?.required === true, '槽位必拍属性可被客户覆盖');
auditRuleState.slotOverrides = {};
ok(resolveRules().slots.find((s) => s.id === 'strap')?.check !== '客户自定义：绑带必须双扣', '清除覆盖后恢复预置文案');

// 10. 概览文案
console.log('   概览示例:', ruleSummary(), '/', ruleSummary('钢材'));
ok(ruleSummary('棉花') === ruleSummary('钢材') && ruleSummary() === ruleSummary('钢材'),
  '概览文案与货类无关（任何输入都同一句）');
ok(ruleSummary().includes('统一审核模板'), `概览文案含统一模板名（实际「${ruleSummary()}」）`);

// 11. 导入弹窗依赖：货类不让用户填（2026-11-27 航哥定）。
// 2026-11-30 起已不区分货类，占位值传什么都不影响结果——不再存在"误套某货类专属节点"的风险。
ok(matchTemplate('未识别').id === 'unified', `占位货类也落到统一模板（实际 ${matchTemplate('未识别').id}）`);
ok(resolveRules('未识别').slots.length > 0 && resolveRules('未识别').dims.length > 0,
  `统一模板可解析：${resolveRules('未识别').slots.length} 个拍照节点 / ${resolveRules('未识别').dims.length} 项核验`);
ok(resolveRules('未识别').slots.length === resolveRules('棉花').slots.length,
  '导入链路与内置样本用的是同一套必拍节点（原先占位值走兜底、样本走货类模板，两套不一致）');

// 12. 勾选清单（2026-11-27 航哥定：货类选择去掉，只留一个通用勾选清单 + 每项一句说明）
const groupDims = DIM_GROUPS.flatMap((g) => g.dims);
ok(groupDims.length === DIM_RULES.length && new Set(groupDims).size === groupDims.length,
  `勾选清单 ${groupDims.length} 项 = ${DIM_RULES.length} 个核验维度，无重复无遗漏`);
ok(groupDims.every((d) => !!DIM_MAP[d]), '清单里每一项都在维度库中存在');
ok(DIM_RULES.every((d) => groupDims.includes(d.dim)), '维度库里每一项都在清单上（不存在勾不到的检测）');
ok(ALWAYS_ON_DIMS.join(',') === 'quality,antifake',
  `默认项 = 图片质量检测 + 防作假检测（实际 ${ALWAYS_ON_DIMS.join(',')}）`);
ok(DIM_GROUPS.find((g) => g.group === '默认项')?.dims.join(',') === ALWAYS_ON_DIMS.join(','),
  '「默认项」分组成员与 ALWAYS_ON_DIMS 一致');
ok(CHECKABLE_DIMS.length === 12 && CHECKABLE_DIMS.every((d) => !ALWAYS_ON_DIMS.includes(d)),
  `可勾选项 ${CHECKABLE_DIMS.length} 个（装货 10 + 卸货 1 + 豁免 1，含 plateDetect），与默认项不重叠`);
ok(DIM_GROUPS.map((g) => g.group).join(',') === '装货,卸货,豁免,默认项',
  `分组与口述顺序一致（实际 ${DIM_GROUPS.map((g) => g.group).join(',')}）`);

// 说明文案：统一「识别…」开头（航哥：拟一个简单的文字说明，说清楚我们要去识别什么）
const notShibie = DIM_RULES.filter((d) => !d.desc.startsWith('识别'));
ok(notShibie.length === 0,
  `${DIM_RULES.length} 项说明全部以「识别」开头（不合格：${notShibie.map((d) => d.label).join(',') || '无'}）`);
const maxLen = Math.max(...DIM_RULES.map((d) => d.desc.length));
ok(maxLen <= 45, `说明长度均 ≤45 字（最长 ${maxLen} 字）`);

// 命名与航哥口述逐字对齐（不用「材料完整性」「装载防护」这类行业术语）
const EXPECT: Record<string, string> = {
  completeness: '拍照方位识别', tarp: '篷布覆盖', mark: '唛头', plate: '车牌号',
  // video 维度原名「卸货照片 / 视频」，装货侧也加了「视频识别」后改成中性名（2026-11-27 装卸货对称重构）
  trailer: '挂车号', batch: '批次号', video: '视频识别', quality: '图片质量检测', antifake: '防作假检测',
  doc: '单据信息', weighbridge: '地磅重量', exemption: '线下审批截图',
};
const badNames = Object.entries(EXPECT).filter(([d, l]) => DIM_LABEL[d] !== l);
ok(badNames.length === 0,
  `勾选名与口述一致（不符：${badNames.map(([d, l]) => `${d}=${DIM_LABEL[d]}≠${l}`).join(',') || '无'}）`);
ok(Object.keys(DIM_LABEL).length === DIM_RULES.length, `DIM_LABEL 覆盖全部 ${DIM_RULES.length} 维（面板/审核台/禅模式共用一个口径）`);

// 说明文案逐字对齐航哥 2026-11-27 口述（篷布语义收窄为「只看有没有盖」）
const EXPECT_DESC: Record<string, string> = {
  tarp: '识别是否盖了篷布',
  mark: '识别唛头照片，以及提取唛头或标识牌信息',
  video: '识别装货 / 卸货视频是否上传，抽帧能否检出车牌号等信息',
};
const badDesc = Object.entries(EXPECT_DESC).filter(([d, t]) => DIM_MAP[d].desc !== t);
ok(badDesc.length === 0,
  `篷布/唛头/卸货三项说明与口述逐字一致（不符：${badDesc.map(([d, t]) => `${d}=「${DIM_MAP[d].desc}」≠「${t}」`).join('；') || '无'}）`);
ok(!/露白|松脱|绑带/.test(DIM_MAP['tarp'].desc),
  `篷布说明不再承诺判定露白/松脱/绑带——只看有没有盖（实际「${DIM_MAP['tarp'].desc}」）`);
ok(DIM_MAP['video'].desc.includes('车牌号等信息'), '卸货说明为「抽帧能否检出车牌号等信息」');

// 护栏①：默认项锁死，不可取消
auditRuleState.disabledDims = [];
ok(toggleDim('quality') === false && !auditRuleState.disabledDims.includes('quality'),
  '取消「图片质量检测」被拒，状态未变');
ok(toggleDim('antifake') === false && !auditRuleState.disabledDims.includes('antifake'),
  '取消「防作假检测」被拒，状态未变');
ok(enabledDimCount.value === DIM_RULES.length, `默认项锁死后生效数仍为 ${DIM_RULES.length}（实际 ${enabledDimCount.value}）`);

// 正常勾选 / 取消
ok(toggleDim('mark') === true && auditRuleState.disabledDims.includes('mark'), '取消勾选「唛头」成功');
ok(enabledDimCount.value === DIM_RULES.length - 1, `生效数 ${DIM_RULES.length} → ${DIM_RULES.length - 1}（实际 ${enabledDimCount.value}）`);
ok(!isDimEnabled('mark', '棉花'), '取消后「唛头」不再出现在审核结论里');
ok(toggleDim('mark') === true && !auditRuleState.disabledDims.includes('mark'), '再点一次恢复勾选');
ok(toggleDim('not_a_dim') === false, '未知维度 id 被拒（不会写脏 disabledDims）');

// 护栏②：必须勾选一个（航哥原话）
auditRuleState.disabledDims = CHECKABLE_DIMS.slice(0, -1);
const last = CHECKABLE_DIMS[CHECKABLE_DIMS.length - 1];
ok(toggleDim(last) === false && !auditRuleState.disabledDims.includes(last),
  `只剩「${DIM_LABEL[last]}」时不允许取消 —— 至少要留一个勾选项`);
ok(enabledDimCount.value === 1 + ALWAYS_ON_DIMS.length,
  `此时生效数 = 1 个勾选项 + ${ALWAYS_ON_DIMS.length} 个默认项（实际 ${enabledDimCount.value}）`);
auditRuleState.disabledDims = [];
// ⚠️ 这一段是**维度级勾选清单**的老 API 测试，直接给 disabledDims 赋值，不经过
// syncDisabledDims()，所以稳态就是"空数组 / 13 个维度全生效"——不要按 criterion 派生的
// BASE_DISABLED_DIMS(['video']) 来断言，那是另一条路径（toggleCriterion 才会触发同步）。
ok(enabledDimCount.value === DIM_RULES.length && auditRuleState.disabledDims.length === 0,
  `状态已还原为全部勾选（${enabledDimCount.value} / ${DIM_RULES.length}）`);

// 13. 审批豁免证据（2026-11-27 航哥要求：把"领导同意的审批截图"做成规则里的一项）
// 航哥 2026-11-30 改名：「审批豁免证据」→「线下审批截图」（名字说它是什么，用途放问号里讲）
ok(DIM_MAP['exemption']?.label === '线下审批截图',
  `维度名为「线下审批截图」（实际 ${DIM_MAP['exemption']?.label}）`);
ok(DIM_MAP['exemption']?.desc.startsWith('识别'), '线下审批截图说明同样以「识别」开头');
ok(DIM_MAP['exemption']?.defaultImportant === false,
  '线下审批截图为非重要项：只作放行依据，不会单独把单子打成驳回');
ok(DIM_GROUPS.find((g) => g.group === '豁免')?.dims.join(',') === 'exemption', '「豁免」组只含线下审批截图一项');
ok(AUDIT_TEMPLATES.every((t) => t.dims.includes('exemption')),
  `统一模板包含该维度（缺：${AUDIT_TEMPLATES.filter((t) => !t.dims.includes('exemption')).map((t) => t.id).join(',') || '无'}）`);
ok(AUDIT_TEMPLATES.every((t) => t.slots.includes('doc_exempt')),
  `统一模板的拍照节点含「线下审批截图」槽位（缺：${AUDIT_TEMPLATES.filter((t) => !t.slots.includes('doc_exempt')).map((t) => t.id).join(',') || '无'}）`);
ok(SLOT_MAP['doc_exempt']?.required === false,
  '线下审批截图槽位为选拍：不进必拍数，不会把材料完整性打成不合格');
ok(SLOT_MAP['doc_exempt']?.phase === 'load', '该槽位归在装货环节');
ok(toggleDim('exemption') === true && auditRuleState.disabledDims.includes('exemption'),
  '线下审批截图可被客户取消勾选（非默认项）');
ok(!isDimEnabled('exemption', '棉花'), '取消勾选后该维度不再出现在结论里');
auditRuleState.disabledDims = [];

// 14. 三层联动模型（2026-11-27 航哥定稿：信息识别 → 判定标准 → 通过标准）
resetPassRule();
ok(RECOGNITION_ITEMS.length === 16,
  `底层识别项 ${RECOGNITION_ITEMS.length} 个（装货 7 + 卸货 7 + 其他 2；界面已不单独渲染）`);
ok(CRITERIA.length === 21,
  `第①栏「信息识别与判定」${CRITERIA.length} 条（装货 7 + 卸货 7 + 一致性 5 + 通用 2）`);
// 航哥 2026-11-28：「篷布已盖」整条删掉——篷布是否盖好并入「方位正确、必拍齐全」
ok(!CRITERION_MAP['cr_l_tarp'] && !CRITERION_MAP['cr_u_tarp'], '「篷布已盖」两条判定标准已删除');
ok(!REC_MAP['rec_l_tarp'] && !REC_MAP['rec_u_tarp'], '配套的「是否盖篷布」识别项也一并删除（不留孤儿数据）');
ok(!CRITERIA.some((c) => c.label.includes('篷布已盖')), '面板上再也不会出现「篷布已盖」这一条');
// 识别项的 group 字段仍在（装货/卸货/其他），但 REC_GROUPS 常量已随「信息识别」栏一起删除
ok(new Set(RECOGNITION_ITEMS.map((r) => r.group)).size === 3
  && ['装货', '卸货', '其他'].every((g) => RECOGNITION_ITEMS.some((r) => r.group === g)),
  `识别项仍按 装货/卸货/其他 归属（实际 ${[...new Set(RECOGNITION_ITEMS.map((r) => r.group))].join(',')}）`);
// ⚠️ 口径反转：11-27 曾把「通用」与「一致性」合并成一类，11-28 航哥又要求把一致性单拉出来。
// 以最新指令为准，代码注释里也记了这次反转，别看到旧断言以为改错了。
ok(JSON.stringify([...CRIT_GROUPS]) === '["装货","卸货","一致性","通用"]',
  `条目分四组，一致性重新单拉一组（实际 ${CRIT_GROUPS.join(',')}）`);
// 「齐全 / 识别」两小类已合并（航哥 2026-11-27 九次定），CRIT_SUBS 与 Criterion.sub 一并删除
ok(CRITERIA.every((c) => c.sub === undefined), '所有条目都不再带 sub 字段（两小类已合并）');
ok(RECOGNITION_ITEMS.filter((r) => r.group === '装货').length === 7
  && RECOGNITION_ITEMS.filter((r) => r.group === '卸货').length === 7
  && RECOGNITION_ITEMS.filter((r) => r.group === '其他').length === 2, '识别项按 7 / 7 / 2 分成三组');
ok(CRITERIA.filter((c) => c.group === '装货').length === 7
  && CRITERIA.filter((c) => c.group === '卸货').length === 7
  && CRITERIA.filter((c) => c.group === '一致性').length === 5
  && CRITERIA.filter((c) => c.group === '通用').length === 2,
  `条目按 7 / 7 / 5 / 2 分成四组（一致性 ${CRITERIA.filter((c) => c.group === '一致性').length} + 通用 ${CRITERIA.filter((c) => c.group === '通用').length}）`);
// 通用组现在只剩两条始终开启项；一致性组全部可取消
ok(CRITERIA.filter((c) => c.group === '通用').every((c) => c.locked),
  '通用组只剩图片质量合格与无作假痕迹，且都是 locked');
ok(CRITERIA.filter((c) => c.group === '一致性').every((c) => !c.locked),
  '一致性组 4 条都可取消（没有被 locked 连累）');
ok(DIM_LABEL['trailer'] === '挂车号' && CRITERION_MAP['cr_trailer'].label === '挂车号一致',
  `「挂车牌号」已全局改名为「挂车号」（维度名 ${DIM_LABEL['trailer']} / 条目名 ${CRITERION_MAP['cr_trailer'].label}）`);
ok(!JSON.stringify(CRITERIA).includes('挂车牌号') && !JSON.stringify(DIM_LABEL).includes('挂车牌号'),
  '规则层不再出现「挂车牌号」字样');
ok(CRITERIA.filter((c) => c.group === '一致性').map((c) => c.label).sort().join(',') ===
  ['重量一致', '挂车号一致', '批次号一致', '件数一致', '车牌号一致'].sort().join(','),
  `一致性组五条（实际 ${CRITERIA.filter((c) => c.group === '一致性').map((c) => c.label).join('、')}）`);

// ===== 材料维度：每条 = 一类材料，下面挂它能识别出的字段 =====
const MATERIALS: [string, string, string[]][] = [
  ['video',   '视频识别',     ['f_plate', 'f_trailer']],
  // 重量已从唛头挪到单据（航哥 2026-11-30 晚）
  // 唛头只剩批次号（航哥 2026-11-30：件数整体去掉，改由单据承担）
  ['mark',    '唛头照片识别', ['f_batch']],
  // 单据不含 f_weight（航哥 2026-11-30 裁定：重量以地磅为准，避免两个重量打架）
  ['doc',     '单据照片识别', ['f_waybill', 'f_plate', 'f_trailer', 'f_batch', 'f_pieces', 'f_weight']],
  ['weigh',   '地磅照片识别', ['f_weight']],
  ['vehicle', '车牌号、挂车号识别', ['f_plate', 'f_trailer']],
];
for (const tag of ['l', 'u']) {
  const side = tag === 'l' ? '装货' : '卸货';
  for (const [key, label, fields] of MATERIALS) {
    const c = CRITERION_MAP[`cr_${tag}_${key}`];
    ok(!!c && c.label === label && c.group === side,
      `${side}有「${label}」（实际 ${c?.label ?? '缺失'}）`);
    ok(JSON.stringify(c?.fields ?? []) === JSON.stringify(fields),
      `${side}「${label}」挂 ${fields.map((f) => FIELD_MAP[f].label).join('、')}（实际 ${(c?.fields ?? []).map((f) => FIELD_MAP[f]?.label ?? f).join('、')}）`);
  }
  // 方位条不带 fields（它挂的是九个方位子项），篷布与豁免证据也不带
  ok(!!CRITERION_MAP[`cr_${tag}_position`] && !(CRITERION_MAP[`cr_${tag}_position`].fields ?? []).length
    && !!positionRecOf(`cr_${tag}_position`),
    `${side}「方位正确、必拍齐全」不带字段、改挂方位子项`);
  // 「篷布已盖」已删除，这里只剩豁免证据一条非材料类
  for (const k of ['exempt']) {
    ok(!!CRITERION_MAP[`cr_${tag}_${k}`] && !(CRITERION_MAP[`cr_${tag}_${k}`].fields ?? []).length,
      `${side}「${CRITERION_MAP[`cr_${tag}_${k}`]?.label}」不带子字段（不是材料识别类）`);
  }
}
const FIELD_TOTAL = CRITERIA.reduce((n, c) => n + (c.fields ?? []).length, 0);
// 明细随「重量从唛头挪到单据」变过（原 唛头3+单据5），总数 26 恰好抵消不变。
// 写死明细而不是只写总数，是为了将来任一侧改动都会在这里报出具体差在哪。
// 明细随「唛头件数去掉」再变一次：唛头 2→1。总数 26 → 24。
ok(FIELD_TOTAL === 24, `字段子项共 24 个 =（车辆2+唛头1+单据6+地磅1+视频2）× 两侧（实际 ${FIELD_TOTAL}）`);
ok(CRITERIA.flatMap((c) => c.fields ?? []).every((f) => !!FIELD_MAP[f]),
  '所有 fields 都指向 FIELD_ITEMS 里存在的字段（无孤儿 id）');
ok(FIELD_ITEMS.length === 6 && FIELD_ITEMS.map((f) => f.label).join(',') === '运单号,车牌号,挂车号,批次号,件数,重量',
  `字段库 6 个：运单号/车牌号/挂车号/批次号/件数/重量（实际 ${FIELD_ITEMS.map((f) => f.label).join(',')}）`);
// 三条「XX已上传」已删除
ok(!CRITERIA.some((c) => c.label.endsWith('已上传')),
  `三条「XX已上传」已删除（残留：${CRITERIA.filter((c) => c.label.endsWith('已上传')).map((c) => c.label).join('、') || '无'}）`);
ok(!!CRITERION_MAP['cr_l_position'] && CRITERION_MAP['cr_l_position'].label === '方位正确、必拍齐全',
  '「方位正确、必拍齐全」按航哥要求保留');
// 一致性标准改用「有 requiresAny」来识别，不再靠组名——组名合并后靠组名过滤会得到空集合，
// 而空集合上的 .every() 恒为 true，那是一条不会失败的假断言（本轮就中过一次）。
const CONSISTENT = CRITERIA.filter((c) => !!c.requiresAny);
ok(CONSISTENT.length === 5, `一致性标准 5 条（新增件数一致；单据信息与运单一致已删，实际 ${CONSISTENT.length}）`);
ok(!CRITERION_MAP['cr_doc'], '「单据信息与运单一致」（cr_doc）已彻底删除');
ok(CONSISTENT.every((c) => c.group === '一致性'), '有 requiresAny 的 5 条正好就是「一致性」组全部成员');
ok(CRITERIA.filter((c) => c.group === '一致性').every((c) => !!c.requiresAny),
  '反过来也成立：一致性组每条都是 OR 依赖（不区分装卸货，任一侧识别到即可比对）');
// ⚠️ 原来断言"恰好 2 个前置、[0] 装货 [1] 卸货"。新增的「件数一致」有 4 个前置
// （唛头 + 单据，各两侧）——那才是对的：关掉唛头识别但留着单据识别时，件数仍可比。
// 真正的不变量是"两侧都至少有一个来源"，不是"恰好两个"。按字面数量写断言会把正确的扩展判成错误。
ok(CONSISTENT.every((c) => (c.requiresAny ?? []).some((r) => r.startsWith('rec_l_'))
  && (c.requiresAny ?? []).some((r) => r.startsWith('rec_u_'))),
  '一致性每条都同时挂着装货侧与卸货侧前置（OR 依赖，任一侧识别到即可比对）');
// 唛头不再识别件数 → 件数唯一来源是单据，requiresAny 里去掉唛头两项
ok(JSON.stringify(CRITERION_MAP['cr_pieces'].requiresAny) === '["rec_l_doc","rec_u_doc"]',
  `件数一致的来源只剩单据两侧（实际 ${JSON.stringify(CRITERION_MAP['cr_pieces'].requiresAny)}）`);
ok(CONSISTENT.map((c) => c.label).sort().join(',') ===
  ['重量一致', '挂车号一致', '批次号一致', '件数一致', '车牌号一致'].sort().join(','),
  `一致性含车牌/挂车/批次/件数/重量 5 项（实际 ${CONSISTENT.map((c) => c.label).join('、')}）`);
// 航哥 2026-11-28：「地磅重量与登记一致」改名「重量一致」
ok(CRITERION_MAP['cr_weigh'].label === '重量一致', `cr_weigh 已改名为「重量一致」（实际 ${CRITERION_MAP['cr_weigh'].label}）`);
ok(!CRITERIA.some((c) => c.label.includes('地磅重量与登记一致')), '旧名「地磅重量与登记一致」已无残留');
ok(CRITERION_MAP['cr_pieces'].label === '件数一致' && CRITERION_MAP['cr_pieces'].dim === 'pieces'
  && CRITERION_MAP['cr_pieces'].group === '一致性',
  `「件数一致」落在 pieces 维度、一致性组（实际 ${CRITERION_MAP['cr_pieces'].dim} / ${CRITERION_MAP['cr_pieces'].group}）`);
ok(CRITERIA.filter((c) => c.group === '一致性').map((c) => c.label).join(',') ===
  '车牌号一致,挂车号一致,批次号一致,件数一致,重量一致',
  `一致性组呈现顺序：车牌号 → 挂车号 → 批次号 → 件数 → 重量（实际 ${CRITERIA.filter((c) => c.group === '一致性').map((c) => c.label).join(' → ')}）`);

// ⚠️ 关键回归：锁定必须靠 locked 字段，不能靠组名。
// 11-27 通用与一致性短暂合并过，当时靠组名判锁定会误锁 4 条一致性标准；
// 现在两组又分开了，但 locked 字段保留——分组还会再变，锁定语义不该跟着分组漂。
const LOCKED = CRITERIA.filter((c) => !!c.locked);
ok(LOCKED.length === 2 && LOCKED.every((c) => c.group === '通用'),
  `只有 2 条 locked（实际 ${LOCKED.map((c) => c.label).join('、')}）`);
ok(LOCKED.map((c) => c.label).sort().join(',') === '图片质量合格,无作假痕迹',
  'locked 的就是图片质量合格与无作假痕迹');
ok(CONSISTENT.every((c) => !c.locked), '一致性 4 条都没有 locked —— 合并没把它们锁死');
resetPassRule();
ok(CONSISTENT.every((c) => toggleCriterion(c.id).ok), '一致性 4 条都能被取消（可操作，不是只读）');
ok(CONSISTENT.every((c) => !isCriterionOn(c.id)), '取消后确实不再生效');
ok(LOCKED.every((c) => toggleCriterion(c.id).ok === false), '图片质量/防作假仍然取消不掉');
ok(LOCKED.every((c) => isCriterionOn(c.id)), 'locked 项始终生效');
resetPassRule();
// （通用组不带 sub 的断言已并入上面「所有条目都不再带 sub」）
// 装货与卸货现在**完全对称**（航哥 2026-11-27 七次定：装货里面也要有视频识别）。
// 注意槽位库里仍然只有 unload_video，装货视频是识别项层面的配置，没有对应的专属归位槽位。
const strip = (s: string) => s.replace(/^rec_[lu]_/, '').replace(/^cr_[lu]_/, '');
const lRec = RECOGNITION_ITEMS.filter((r) => r.group === '装货').map((r) => strip(r.id)).sort();
const uRec = RECOGNITION_ITEMS.filter((r) => r.group === '卸货').map((r) => strip(r.id)).sort();
ok(JSON.stringify(lRec) === JSON.stringify(uRec),
  `装货与卸货识别项完全对称（装货独有 ${lRec.filter((x) => !uRec.includes(x)).join(',') || '无'}／卸货独有 ${uRec.filter((x) => !lRec.includes(x)).join(',') || '无'}）`);
const lCr = CRITERIA.filter((c) => c.group === '装货').map((c) => strip(c.id)).sort();
const uCr = CRITERIA.filter((c) => c.group === '卸货').map((c) => strip(c.id)).sort();
ok(JSON.stringify(lCr) === JSON.stringify(uCr), '装货与卸货判定标准完全对称');
ok(!!REC_MAP['rec_l_video'] && REC_MAP['rec_l_video'].label === '视频识别',
  '装货组里确实有「视频识别」');
ok(!!CRITERION_MAP['cr_l_video'] && !!CRITERION_MAP['cr_u_video'],
  '装货与卸货各有一条「视频识别」');
ok(!CRITERION_MAP['cr_l_video_up'] && !CRITERION_MAP['cr_l_mark_photo'] && !CRITERION_MAP['cr_l_weigh_photo'],
  '旧的「视频已上传 / 唛头照片已上传 / 地磅照片已上传」三条已全部删除');
// 线下审批截图在装货和卸货里都有（航哥：让他去选择就行，不放通用）
ok(RECOGNITION_ITEMS.some((r) => r.id === 'rec_l_exempt') && RECOGNITION_ITEMS.some((r) => r.id === 'rec_u_exempt'),
  '装货与卸货各自都有「线下审批截图」');
ok(RECOGNITION_ITEMS.filter((r) => r.id.includes('exempt')).every((r) => r.label === '线下审批截图'),
  '识别项也已改名，不留第二套叫法');
ok(!RECOGNITION_ITEMS.some((r) => r.group === '其他' && r.id.includes('exempt')),
  '线下审批截图不在「其他」组里（其他组只有图片质量与防作假）');

// 航哥 2026-11-27 四次定：「有无」类识别项全部去掉（有无不是识别目的），括号后缀全部去掉（组名已说明是哪一侧）
const youwu = [...RECOGNITION_ITEMS, ...CRITERIA].filter((x) => x.label.includes('有无'));
ok(youwu.length === 0, `识别项与判定标准的名称里不再出现「有无」（残留：${youwu.map((x) => x.label).join(',') || '无'}）`);
const bracket = [...RECOGNITION_ITEMS, ...CRITERIA].filter((x) => /（装货）|（卸货）/.test(x.label));
ok(bracket.length === 0, `名称里不再出现「（装货）」「（卸货）」括号后缀（残留：${bracket.map((x) => x.label).join(',') || '无'}）`);
const prefixInGroup = RECOGNITION_ITEMS.filter((r) => (r.group === '装货' || r.group === '卸货') && r.label.startsWith(r.group));
ok(prefixInGroup.length === 0,
  `装货/卸货组内条目名不再重复带组名前缀，方位项也已改成「拍照方位」（残留：${prefixInGroup.map((x) => x.label).join(',') || '无'}）`);
ok(REC_MAP['rec_l_position']?.label === '拍照方位' && REC_MAP['rec_u_position']?.label === '拍照方位',
  '装货与卸货的方位项都叫「拍照方位」，靠组名区分');
ok((REC_MAP['rec_l_position']?.positions ?? []).length === 9 && (REC_MAP['rec_u_position']?.positions ?? []).length === 9,
  '两侧的「拍照方位」各带 9 个子项');
// 唛头改成「材料维度」：条目叫「唛头照片识别」，能读出的字段挂在 fields 里。
// ⚠️ 口径反转记录：航哥 11-27 曾说「唛头上没有件数，把件数干掉」，11-27 晚些时候又明确
// 「唛头照片识别后边挂上批次号、件数、重量这几个子字段」。以最新指令为准，件数已回归。
ok(REC_MAP['rec_l_mark']?.label === '唛头照片识别' && REC_MAP['rec_u_mark']?.label === '唛头照片识别',
  `唛头条目改名为「唛头照片识别」（实际 ${REC_MAP['rec_l_mark']?.label}）`);
ok(JSON.stringify(CRITERION_MAP['cr_l_mark']?.fields ?? []) === '["f_batch"]',
  `唛头照片识别只挂 批次号 一个子字段（实际 ${(CRITERION_MAP['cr_l_mark']?.fields ?? []).map((f) => FIELD_MAP[f]?.label).join('、')}）`);
ok(!CRITERION_MAP['cr_l_mark']!.fields!.includes('f_pieces') && !CRITERION_MAP['cr_u_mark']!.fields!.includes('f_pieces'),
  '唛头两侧都**不挂**件数——件数改由单据识别');
ok(!CRITERION_MAP['cr_l_mark']!.fields!.includes('f_weight') && !CRITERION_MAP['cr_u_mark']!.fields!.includes('f_weight'),
  '唛头两侧都**不挂**重量——唛头上的净重是单件包装规格（250kg/包），与整车登记毛重不是一个口径');
const markSlot = SLOT_LIBRARY.find((s) => s.id === 'mark');
ok(!!markSlot && !markSlot.guide.includes('件数') && !markSlot.check.includes('件数'),
  '唛头特写槽位的拍摄指引与核验口径也去掉了「件数」');
ok(!!markSlot && markSlot.guide.includes('批次号'), '唛头槽位指引改为「批次号清晰可读」');
// 一致性类不区分装卸货：用 requiresAny（OR），装货或卸货任一侧勾了就能用
// （一致性 5 条的断言已上移到分组断言处，改用 requiresAny 识别，避免组名合并后过滤出空集合）
// 航哥 2026-11-30 二次定稿：通过标准收回**三条**，但人工审核那条承载三个触发原因。
// 驳回的边界收窄成"只有两种确定的错"：缺图片 / 内容不对、不一致。
// 「识别不到、无法比对」从驳回**移到人工审核**——AI 没读出来不等于司机没拍。
ok(PASS_RULES.length === 3 && PASS_RULES.map((p) => p.verdict).join(',') === 'pass,reject,review',
  `第②栏通过标准三条：通过 / 驳回 / 人工审核（实际 ${PASS_RULES.map((p) => p.verdict).join(',')}）`);
ok(new Set(PASS_RULES.map((p) => p.id)).size === PASS_RULES.length, 'PASS_RULES 每条 id 唯一（Vue :key 用它）');
ok(PASS_RULES.map((p) => p.id).join(',') === 'pass,reject,review', 'id 命名固定，别随手改');
const REJ = PASS_RULES.find((p) => p.id === 'reject')!;
const REV = PASS_RULES.find((p) => p.id === 'review')!;
ok(/缺图片/.test(REJ.label) && /不一致/.test(REJ.label),
  `驳回条只写两种确定的错：缺图片 / 内容不一致（实际「${REJ.label}」）`);
ok(!/识别不到|无法比对/.test(REJ.label + REJ.note),
  `驳回条**不再**包含"识别不到、无法比对"（已移走；实际「${REJ.note}」）`);
ok(['线下审批截图', '不清晰', '识别不到', '无法比对'].every((k) => REV.label.includes(k)),
  `人工审核条写明三个触发原因（实际「${REV.label}」）`);

// 引用完整性：识别项与判定标准都必须落在既有维度上，不允许出现孤儿
ok(RECOGNITION_ITEMS.every((x) => !!DIM_MAP[x.dim]),
  `识别项全部映射到已有维度（孤儿：${RECOGNITION_ITEMS.filter((x) => !DIM_MAP[x.dim]).map((x) => x.id).join(',') || '无'}）`);
ok(CRITERIA.every((c) => !!DIM_MAP[c.dim]),
  `判定标准全部映射到已有维度（孤儿：${CRITERIA.filter((c) => !DIM_MAP[c.dim]).map((c) => c.id).join(',') || '无'}）`);
ok(CRITERIA.every((c) => ((c.requires ?? []).length > 0 || (c.requiresAny ?? []).length > 0)
  && (c.requires ?? []).every((rq) => !!REC_MAP[rq])
  && (c.requiresAny ?? []).every((rq) => !!REC_MAP[rq])),
  '每条判定标准都声明了前置识别项（AND 或 OR 至少一种），且前置项真实存在（级联才有依据）');
// ⚠️ 维度覆盖必须按**判定标准**查，不能按识别项查：改成材料维度后 trailer / batch
// 已经没有任何识别项直接映射（挂车号、批次号变成了车辆照片/唛头/单据下的子字段），
// 按识别项查会误报"维度无覆盖"。syncDisabledDims 的推导源也已同步改成判定标准。
// ⚠️ 覆盖判断必须同时看 dim 与 alsoDims：删掉「篷布已盖」后 tarp 只由方位条的 alsoDims 承载，
// 只查 c.dim 会误报"tarp 无覆盖"——而这恰好是删条目时最容易漏掉、又最难在界面上看出来的回归。
const dimCovered = (dim: string) => CRITERIA.some((c) => c.dim === dim || (c.alsoDims ?? []).includes(dim));
ok(DIM_RULES.every((d) => dimCovered(d.dim)),
  `每个核验维度都有判定标准覆盖，含 alsoDims（缺：${DIM_RULES.filter((d) => !dimCovered(d.dim)).map((d) => d.dim).join(',') || '无'}）`);
ok(JSON.stringify(CRITERION_MAP['cr_l_position'].alsoDims) === '["tarp"]'
  && JSON.stringify(CRITERION_MAP['cr_u_position'].alsoDims) === '["tarp"]',
  '两侧「方位正确、必拍齐全」都通过 alsoDims 额外覆盖 tarp 维度');
ok(CRITERIA.filter((c) => (c.alsoDims ?? []).length).length === 2, '全库只有方位两条带 alsoDims');
ok(JSON.stringify(syncDisabledDims()) === JSON.stringify(BASE_DISABLED_DIMS),
  `全勾时只有 video 下线（视频识别暂未上线，无任何生效标准覆盖它）；实际 ${JSON.stringify(syncDisabledDims())}`);
ok(!syncDisabledDims().includes('weighbridge'),
  'weighbridge 没被下线——「重量一致」仍覆盖它（但它的数据源地磅识别未上线，见 3.2 待裁定）');
// 航哥举的例子必须在里面：唛头拆成"有无照片"和"内容识别"两件事
// 航哥 2026-11-27 四次定：「有无」本身不是识别目的，目的是识别出内容再做判断。
// 所以原来的「唛头照片有无 + 唛头内容识别」两项合并成一项「唛头批次号识别」。
ok(!REC_MAP['rec_l_mark_photo'] && !REC_MAP['rec_l_mark_content']
  && !REC_MAP['rec_u_mark_photo'] && !REC_MAP['rec_u_mark_content'],
  '唛头的「照片有无」与「内容识别」两个旧识别项已合并删除');
ok(!!REC_MAP['rec_l_mark'] && !!REC_MAP['rec_u_mark'], '装货、卸货各保留一个「唛头批次号识别」');
ok(!CRITERION_MAP['cr_l_mark_readable'] && !CRITERION_MAP['cr_l_mark_photo'],
  '旧的「唛头信息可读」「唛头照片已上传」都已删除（合并成一条「唛头照片识别」+ 子字段）');
ok(CRITERION_MAP['cr_l_mark']?.requires?.join(',') === 'rec_l_mark'
  && CRITERION_MAP['cr_u_mark']?.requires?.join(',') === 'rec_u_mark',
  '「唛头照片识别」各自只依赖本侧的唛头识别项');
// 同理：所有「XX照片有无」识别项与「XX已上传」判定标准都该清零（上面已断言 label，这里查 id）
ok(!RECOGNITION_ITEMS.some((x) => x.id.endsWith('_photo')),
  `不再有 *_photo 这类纯有无识别项（残留：${RECOGNITION_ITEMS.filter((x) => x.id.endsWith('_photo')).map((x) => x.id).join(',') || '无'}）`);

// ===== 派生级联（航哥 2026-11-27 八次定：去掉「信息识别」栏，判定标准成为唯一控制面）=====
// 方向与旧模型相反：以前是「关识别项 → 连带关标准」，现在是「关标准 → 识别项自动下线 → 维度下线」。
// 篷布级联现在走「方位正确、必拍齐全」：它一条覆盖 completeness + tarp 两个维度
ok(isRecOn('rec_l_position') && isCriterionOn('cr_l_position'), '初始状态：装货方位识别项与标准均生效');
ok(isDimEnabled('tarp', '棉花') && isDimEnabled('completeness', '棉花'),
  '默认 tarp 与 completeness 两个维度都生效（tarp 靠 alsoDims 保住，没被永久下线）');
ok(toggleCriterion('cr_l_position').ok && !isCriterionOn('cr_l_position'), '取消装货「方位正确、必拍齐全」成功');
ok(!isRecOn('rec_l_position'), '没有标准再依赖它 → rec_l_position 自动下线（派生，不是单独存的勾选态）');
// ⚠️ 一个维度对应两侧标准：**只关一侧，维度不下线**（另一侧还覆盖着）
ok(!auditRuleState.disabledDims.includes('tarp') && !auditRuleState.disabledDims.includes('completeness'),
  `只关切货侧时 tarp / completeness 仍生效（实际 disabledDims=${JSON.stringify(auditRuleState.disabledDims)}）`);
ok(isCriterionOn('cr_u_position') && isRecOn('rec_u_position'), '卸货侧标准与识别项不受装货侧取消的影响');
ok(isDimEnabled('tarp', '棉花'), 'resolveRules 仍输出 tarp 维度');
// 两侧标准都关，两个维度才真正下线
toggleCriterion('cr_u_position');
ok(!isRecOn('rec_u_position'), '卸货方位识别项也随标准下线');
ok(auditRuleState.disabledDims.includes('tarp') && auditRuleState.disabledDims.includes('completeness'),
  `两侧都取消后 tarp 与 completeness 一起进 disabledDims（实际 ${JSON.stringify(auditRuleState.disabledDims)}）`);
ok(!isDimEnabled('tarp', '棉花') && !isDimEnabled('completeness', '棉花'),
  '同步后 resolveRules 不再输出这两个维度 → 既有引擎不用改');
// 勾回标准：派生是实时的，识别项与维度立刻回来
toggleCriterion('cr_l_position'); toggleCriterion('cr_u_position');
ok(isRecOn('rec_l_position') && isRecOn('rec_u_position'), '重新勾回标准 → 两侧识别项自动回来');
ok(!auditRuleState.disabledDims.includes('tarp') && !auditRuleState.disabledDims.includes('completeness'),
  '两个维度也自动回到生效');
ok(JSON.stringify(auditRuleState.disabledDims) === JSON.stringify(BASE_DISABLED_DIMS), '全部勾回后只剩 video 下线');
resetPassRule();

// ===== criterionVerdictOf：一条标准覆盖多维度时取**最严重**的那个 =====
// 这是删掉「篷布已盖」后最关键的一条：不能因为 completeness=pass 就把 tarp=fail 盖掉，
// 否则"车尾未盖篷布、货物外露"的单会被判成通过。
const CPOS = CRITERION_MAP['cr_l_position'];
ok(criterionVerdictOf(CPOS, [{ dim: 'completeness', verdict: 'pass' }, { dim: 'tarp', verdict: 'pass' }]) === 'met',
  '两个维度都 pass → met');
ok(criterionVerdictOf(CPOS, [{ dim: 'completeness', verdict: 'pass' }, { dim: 'tarp', verdict: 'fail' }]) === 'notMet',
  '⚠️ completeness=pass 但 tarp=fail → 仍判 notMet（取最严重，不被 pass 盖掉）');
ok(criterionVerdictOf(CPOS, [{ dim: 'completeness', verdict: 'fail' }, { dim: 'tarp', verdict: 'pass' }]) === 'notMet',
  'completeness=fail、tarp=pass → notMet（反向同样成立）');
ok(criterionVerdictOf(CPOS, [{ dim: 'completeness', verdict: 'pass' }, { dim: 'tarp', verdict: 'warn' }]) === 'uncertain',
  'tarp=warn → uncertain（严重度 fail > warn > pass > skipped）');
ok(criterionVerdictOf(CPOS, [{ dim: 'completeness', verdict: 'pass' }, { dim: 'tarp', verdict: 'skipped' }]) === 'met',
  'tarp=skipped 不拉低结论，仍按 completeness 的 pass 判 met');
ok(criterionVerdictOf(CPOS, []) === 'na', '两个维度都缺数据 → na（本轮不适用，不进分母）');
ok(criterionVerdictOf(CRITERION_MAP['cr_l_video'], [{ dim: 'video', verdict: 'pass' }]) === 'met',
  '没有 alsoDims 的条目行为不变（只看自己的 dim）');
// 端到端：内置样本里"车尾未盖篷布"那类单必须仍判驳回。
// ⚠️ 其余维度不能一律填 pass：exemption（审批豁免证据）= pass 会触发
// "检出线下审批截图 → 转人工审核"，而它的优先级高于驳回，会把这条断言带偏。
// 没有审批截图才是常态，应填 skipped。
const tarpRejectEv = evaluationFromDimensions([
  { dim: 'completeness', verdict: 'pass' }, { dim: 'tarp', verdict: 'fail' },
  ...DIM_RULES.filter((d) => !['completeness', 'tarp', 'exemption'].includes(d.dim))
    .map((d) => ({ dim: d.dim, verdict: 'pass' })),
  { dim: 'exemption', verdict: 'skipped' },
]);
ok(tarpRejectEv.disposition === 'reject' && tarpRejectEv.unmet.includes('cr_l_position'),
  `未盖篷布仍判驳回，未达标项指向方位条（实际 ${tarpRejectEv.disposition} / ${tarpRejectEv.unmet.join(',')}）`);
// 反过来：exemption=pass 时同一张单应转人工审核，优先级高于驳回
const tarpReviewEv = evaluationFromDimensions([
  { dim: 'completeness', verdict: 'pass' }, { dim: 'tarp', verdict: 'fail' },
  ...DIM_RULES.filter((d) => !['completeness', 'tarp'].includes(d.dim)).map((d) => ({ dim: d.dim, verdict: 'pass' })),
]);
ok(tarpReviewEv.disposition === 'review',
  `检出审批截图时转人工审核优先于驳回（实际 ${tarpReviewEv.disposition}）`);
resetPassRule();

// 一致性类是 OR 依赖（requiresAny）：只要「车牌号一致」还开着，两侧识别项就都不能下线。
// 车牌号现在的来源是「车牌号、挂车号识别」（cr_*_vehicle → rec_*_vehicle）。
toggleCriterion('cr_l_vehicle');
ok(!isCriterionOn('cr_l_vehicle'), '取消装货「车牌号、挂车号识别」');
ok(isRecOn('rec_l_vehicle'), 'rec_l_vehicle 仍生效——「车牌号一致」用 requiresAny 依赖它');
ok(isCriterionOn('cr_plate') && !auditRuleState.disabledDims.includes('plate'),
  '「车牌号一致」与 plate 维度都不受影响');
toggleCriterion('cr_u_vehicle');
ok(isRecOn('rec_l_vehicle') && isRecOn('rec_u_vehicle'), '两侧「车牌号、挂车号识别」都关了，一致性标准仍依赖 → 识别项还在');
ok(!auditRuleState.disabledDims.includes('plate'), 'plate 维度此时仍未下线');
toggleCriterion('cr_plate');
// ⚠️ 识别项此时**仍应生效**：「挂车号一致」也 requiresAny 依赖 rec_*_vehicle（挂车号同样出自车辆照片）。
// 这条断言最初按"关掉车牌一致识别项就该下线"写，是错的——OR 依赖下有多个消费者时不能只看一个。
ok(isRecOn('rec_l_vehicle') && isRecOn('rec_u_vehicle'),
  '关掉「车牌号一致」后车牌号、挂车号识别项仍生效——「挂车号一致」还依赖它（多个 OR 消费者）');
ok(auditRuleState.disabledDims.includes('plate'),
  'plate 维度此时下线（它的三条标准 cr_l_vehicle/cr_u_vehicle/cr_plate 全关了）');
ok(!auditRuleState.disabledDims.includes('trailer'), 'trailer 维度仍生效（cr_trailer 还开着）');
// 把最后一个消费者也关掉，识别项与 trailer 维度才一起下线
toggleCriterion('cr_trailer');
ok(!isRecOn('rec_l_vehicle') && !isRecOn('rec_u_vehicle'), '所有依赖方都关掉后，两侧车牌号、挂车号识别项才一起下线');
ok(auditRuleState.disabledDims.includes('trailer'), 'trailer 维度只挂在「挂车号一致」上，关掉即下线');
resetPassRule();
ok(isCriterionOn('cr_plate') && JSON.stringify(auditRuleState.disabledDims) === JSON.stringify(BASE_DISABLED_DIMS),
  '恢复默认后一致性类回到生效，维度只剩 video 下线');

// 锁定项：不可取消，且其识别项永远生效
ok(toggleCriterion('cr_quality').ok === false, '「图片质量合格」不可取消（locked）');
ok(toggleCriterion('cr_antifake').ok === false, '「无作假痕迹」不可取消（locked）');
ok(isRecOn('rec_quality') && isRecOn('rec_antifake'), 'alwaysOn 识别项始终生效，不受标准勾选影响');
// 识别项由标准派生：视频识别两侧下线 → 16 项识别少 2 项；地磅识别项因 cr_weigh 的 requiresAny 仍被点亮
ok(activeCriterionCount.value === ONLINE_N,
  `恢复默认后 ${ONLINE_N} 条标准生效（实际 ${activeCriterionCount.value}）`);
ok(activeRecCount.value === RECOGNITION_ITEMS.length - 2 && !isRecOn('rec_l_video') && !isRecOn('rec_u_video'),
  `识别项 ${RECOGNITION_ITEMS.length} → ${activeRecCount.value}（视频识别两侧下线，实际 ${activeRecCount.value}）`);

// 第③层：三条固定规则的判定函数
// 注意：两条豁免证据标准默认必须是 'na'（没有审批截图是常态）；若默认 'met' 会直接触发「转人工审核」，
// 后面几条断言就全跑偏了——真实链路里 synthesizeAudit 给的正是 skipped → na。
const EXEMPT = ['cr_l_exempt', 'cr_u_exempt'];
const mk = (over: Record<string, string> = {}) => CRITERIA.map((c) => ({
  id: c.id,
  verdict: (over[c.id] ?? (EXEMPT.includes(c.id) ? 'na' : 'met')) as 'met' | 'notMet' | 'uncertain' | 'na',
}));
ok(evaluatePass(mk()).disposition === 'pass', '① 全部满足 → 通过');
ok(evaluatePass(mk({ cr_plate: 'notMet' })).disposition === 'reject', '② 车牌号不一致 → 驳回');
// ⚠️ 口径已反转（航哥 2026-11-30 深夜）：识别不到 / 无法比对 / 存疑 → **人工审核**，不再驳回。
// 驳回只留给两种确定的错：缺图片、内容不对或不一致。
ok(evaluatePass(mk({ cr_plate: 'uncertain' })).disposition === 'review',
  '② 车牌号识别不到（存疑）→ **人工审核**（不再驳回）');
ok(evaluatePass(mk({ cr_l_exempt: 'met' })).disposition === 'review', '③ 装货侧检出线下审批截图 → 转人工审核');

// ⚠️ 全条目扫描：把「存疑 → 人工审核」这条口径锁死。
// 只测 cr_plate 一条时，把 uncertain 数组改成空（=退回旧行为全进驳回）只会被 1 条断言抓住，
// 锁得太松。这里对**每一个**非豁免条目单独置 uncertain，全部必须是 review。
{
  // 只扫**已开启**的条目：视频识别、地磅照片识别是 notOnline（锁死关闭），
  // 给它们置 uncertain 不会有任何效果 —— evaluatePass 的 active 集合里根本没有它们。
  // 把它们算进来会让这条断言恒红，且掩盖真正的回归。
  const targets = CRITERIA.filter((c) => !EXEMPT.includes(c.id) && isCriterionOn(c.id));
  const bad = targets
    .map((c) => ({ id: c.id, d: evaluatePass(mk({ [c.id]: 'uncertain' })).disposition }))
    .filter((x) => x.d !== 'review')
    .map((x) => `${x.id}→${x.d}`);
  ok(bad.length === 0,
    `每一条**已开启**的判定标准单独判存疑都必须转人工审核（共 ${targets.length} 条；` +
    `视频/地磅 notOnline 不在扫描范围）`, bad.join(', '));
  ok(targets.length === 15, `已开启的非豁免条目应为 15 条（实际 ${targets.length}）`);
}
// 存疑与驳回同时命中：存疑优先，仍走人工审核（系统拿不准时不替人做决定）
{
  const d = evaluatePass(mk({ cr_plate: 'uncertain', cr_batch: 'notMet' }));
  ok(d.disposition === 'review', `存疑 + 另一条不达标 → 人工审核（存疑优先于驳回，实际 ${d.disposition}）`);
  ok(d.uncertain.includes('cr_plate') && d.unmet.includes('cr_batch'),
    `uncertain/unmet 两个桶各归各位（uncertain=${d.uncertain.join('|')} unmet=${d.unmet.join('|')}）`);
  ok(d.reason.includes('识别不到或无法比对'),
    `reason 要写明是「识别不到或无法比对」而非笼统的存疑（实际「${d.reason}」）`);
  ok(d.metCount === d.countedCount - 2,
    `存疑项计入分母但不计入达标数（metCount=${d.metCount} countedCount=${d.countedCount}）`);
}
// 多条同时存疑：reason 里要报出条数，不能只报一条
{
  const d = evaluatePass(mk({ cr_plate: 'uncertain', cr_batch: 'uncertain', cr_trailer: 'uncertain' }));
  ok(d.disposition === 'review' && d.uncertain.length === 3, `3 条同时存疑 → 人工审核且全部计入（实际 ${d.uncertain.length}）`);
  ok(d.reason.includes('3 项'), `reason 报出存疑条数「3 项」（实际「${d.reason}」）`);
}

// ===== 图片质量门槛：质量有问题一律转人工，不直接判通过或驳回（航哥 2026-11-30）=====
// 原话：「只有图片质量全部合格，我们才会按规则直接判定到底是通过还是驳回。
//        只要碰到图片质量问题，或者有线下审批截图的，我们全部都放到人工审核这里。」
resetPassRule();
const qGate = (qv: string, extra: Record<string, string> = {}) =>
  evaluatePass(mk({ cr_quality: qv, ...extra }));
ok(qGate('met').disposition === 'pass' && qGate('met').hasQualityIssue === false,
  '图片质量合格 + 无其他问题 → 通过');
ok(qGate('notMet').disposition === 'review' && qGate('notMet').hasQualityIssue === true,
  `图片质量不合格 → **人工审核**（不是驳回！实际 ${qGate('notMet').disposition}）`);
ok(qGate('uncertain').disposition === 'review' && qGate('uncertain').hasQualityIssue === true,
  `图片质量存疑/难以识别 → 人工审核（实际 ${qGate('uncertain').disposition}）`);
ok(qGate('na').disposition === 'pass' && qGate('na').hasQualityIssue === false,
  '图片质量「本轮不适用」不拦路（没有图片可判时不该把单子卡在人工队列）');
// **质量门槛优先于驳回**：这是本次改动的核心，质量不合格 + 别的项也不达标 → 仍是 review
ok(qGate('notMet', { cr_plate: 'notMet' }).disposition === 'review',
  `质量不合格 + 车牌不符 → 人工审核（质量门槛优先于驳回，实际 ${qGate('notMet', { cr_plate: 'notMet' }).disposition}）`);
ok(qGate('met', { cr_plate: 'notMet' }).disposition === 'reject',
  '质量合格 + 车牌不符 → 驳回（对照组：证明是质量在起作用）');
// 两个 review 触发条件同时命中
const both = qGate('notMet', { cr_l_exempt: 'met' });
ok(both.disposition === 'review' && both.hasExemption && both.hasQualityIssue,
  '审批截图 + 质量不合格同时命中 → 人工审核，两个标记都置上');
ok(both.reason.includes('检出线下审批截图') && both.reason.includes('图片质量不合格'),
  `reason 同时写明两个原因（实际「${both.reason}」）`);
ok(qGate('uncertain').reason.includes('图片质量存疑'),
  `质量存疑与不合格的 reason 措辞不同（实际「${qGate('uncertain').reason}」）`);
ok(qGate('notMet').reason === '图片质量不合格', `不合格时 reason 只写质量（实际「${qGate('notMet').reason}」）`);
// 质量项本身仍进 unmet，人工在界面上能看到是哪一项
ok(qGate('notMet').unmet.includes('cr_quality'), '质量不合格仍记入 unmet，人工能看到具体是哪项');
// 作假不受质量门槛影响：那是实质问题，该驳回就驳回
ok(qGate('met', { cr_antifake: 'notMet' }).disposition === 'reject',
  '无作假痕迹不达标 → 仍驳回（作假是实质问题，不转人工）');
// cr_quality 关掉后门槛失效（locked 项正常关不掉，这里直接验函数行为）
ok(QUALITY_GATE_ID === 'cr_quality', `质量门槛锚定 ${QUALITY_GATE_ID}`);

ok(evaluatePass(mk({ cr_u_exempt: 'met' })).disposition === 'review', '③ 卸货侧检出线下审批截图 → 同样转人工审核');
ok(evaluatePass(mk({ cr_l_exempt: 'met', cr_l_position: 'notMet' })).disposition === 'review',
  '③ 有审批截图 + 有达不到项 → 仍是转人工审核（不是驳回），由人判断是否放行');
ok(evaluatePass(mk({ cr_l_exempt: 'na', cr_u_exempt: 'na' })).disposition === 'pass',
  '没有审批截图是常态（na），不会因此驳回');
ok(evaluatePass(mk({ cr_batch: 'na' })).disposition === 'pass',
  '「本轮不适用」不进分母也不拦通过（例：系统未传批次号）');
ok(evaluatePass(mk({ cr_l_position: 'notMet' })).unmet.join(',') === 'cr_l_position', '判定过程回传未达标项，供结论文案引用');
ok(verdictToCriterion('pass') === 'met' && verdictToCriterion('fail') === 'notMet'
  && verdictToCriterion('warn') === 'uncertain' && verdictToCriterion('undetermined') === 'uncertain'
  && verdictToCriterion('skipped') === 'na', '维度五态 → 判定标准四态映射正确');
ok(JSON.stringify(syncDisabledDims()) === JSON.stringify(BASE_DISABLED_DIMS)
  && JSON.stringify(auditRuleState.disabledDims) === JSON.stringify(BASE_DISABLED_DIMS),
  '收尾：规则状态已还原（仅 video 因暂未上线保持下线）');

// 14b. 材料维度的识别项清单（底层桥接层，界面不渲染）
[['rec_l_doc', '单据照片识别', 'doc'], ['rec_u_doc', '单据照片识别', 'doc'],
  ['rec_l_weigh', '地磅照片识别', 'weighbridge'], ['rec_u_weigh', '地磅照片识别', 'weighbridge'],
  ['rec_l_video', '视频识别', 'video'], ['rec_u_video', '视频识别', 'video'],
  ['rec_l_mark', '唛头照片识别', 'mark'], ['rec_l_vehicle', '车牌号、挂车号识别', 'plateDetect']]
  .forEach(([id, label, dim]) => {
    ok(REC_MAP[id]?.label === label, `底层含「${label}」识别项（${id}）`);
    ok(REC_MAP[id]?.dim === dim, `「${label}」落到 ${dim} 维度`);
    ok(REC_MAP[id]?.desc.startsWith('识别'), `「${label}」说明以「识别」开头`);
  });
// 旧的字段维度识别项（车牌号识别 / 批次号识别 / 挂车号识别）已并入材料条目的子字段
['rec_l_plate', 'rec_u_plate', 'rec_l_batch', 'rec_u_batch', 'rec_l_trailer', 'rec_u_trailer']
  .forEach((id) => ok(!REC_MAP[id], `旧的字段维度识别项 ${id} 已删除（改为材料下的子字段）`));

// 条目清单（材料维度）
[['cr_weigh', '重量一致', 'weighbridge'],
 ['cr_pieces', '件数一致', 'pieces'],
  ['cr_l_video', '视频识别', 'video'], ['cr_u_video', '视频识别', 'video'],
  ['cr_l_doc', '单据照片识别', 'doc'], ['cr_u_doc', '单据照片识别', 'doc'],
  ['cr_l_weigh', '地磅照片识别', 'weighbridge'], ['cr_u_weigh', '地磅照片识别', 'weighbridge'],
  ['cr_l_mark', '唛头照片识别', 'mark'], ['cr_l_vehicle', '车牌号、挂车号识别', 'plateDetect'],
  ['cr_l_exempt', '聊天截图识别', 'exemption'],
  ['cr_l_position', '方位正确、必拍齐全', 'completeness']]
  .forEach(([id, label, dim]) => {
    ok(CRITERION_MAP[id]?.label === label, `第①栏含「${label}」（${id}）`);
    ok(CRITERION_MAP[id]?.dim === dim, `「${label}」落在 ${dim} 维度`);
  });
ok(CRITERION_MAP['cr_u_video']?.requires?.join(',') === 'rec_u_video'
  && CRITERION_MAP['cr_l_video']?.requires?.join(',') === 'rec_l_video',
  '两侧的「视频识别」各自只依赖本侧的视频识别项');
// 「XX已上传」这类纯有无判断已全部下线（航哥九次定：只留方位正确、必拍齐全兜住"有没有"）
ok(CRITERIA.filter((c) => c.label.includes('已上传')).length === 0,
  `「XX已上传」共 0 条（残留：${CRITERIA.filter((c) => c.label.includes('已上传')).map((c) => c.label).join('、') || '无'}）`);
ok(!CRITERIA.some((c) => c.label.includes('可读')),
  '「清晰可读」不单独成条，它体现在每条材料识别里');
ok(!CRITERIA.some((c) => c.label.endsWith('可识别')),
  `旧的「XX可识别」句式已全部改成「XX照片识别 / 视频识别」（残留：${CRITERIA.filter((c) => c.label.endsWith('可识别')).map((c) => c.label).join('、') || '无'}）`);
ok(CRITERIA.filter((c) => c.kind === 'exists').map((c) => c.label).sort().join(',') ===
  ['聊天截图识别', '聊天截图识别', '方位正确、必拍齐全', '方位正确、必拍齐全'].sort().join(','),
  `存在性判定只剩 方位 / 聊天截图识别 两类共 4 条（篷布已盖已删，实际 ${CRITERIA.filter((c) => c.kind === 'exists').length}）`);
ok(DIM_MAP['doc']?.label === '单据信息' && DIM_MAP['weighbridge']?.label === '地磅重量',
  '两个新维度已进维度库（面板与核验结果共用同一套名称）');
ok(AUDIT_TEMPLATES.every((t) => t.dims.includes('doc') && t.dims.includes('weighbridge')),
  `统一模板含单据信息与地磅重量（缺：${AUDIT_TEMPLATES.filter((t) => !t.dims.includes('doc') || !t.dims.includes('weighbridge')).map((t) => t.id).join(',') || '无'}）`);

// 15. 车辆拍照方位的九个子项 + 篷布联动说明 + 图片质量声明（航哥 2026-11-27）
// 装货侧与卸货侧各有一套九子项，互不影响
const PARENTS = ['rec_l_position', 'rec_u_position'];
ok(PARENTS.every((p) => (REC_MAP[p]?.positions ?? []).length === 9) && POSITION_ITEMS.length === 9,
  '装货、卸货两个「拍照方位」项各带 9 个可勾选子项');
const pos = REC_MAP['rec_l_position']?.positions ?? [];
const posLabels = pos.map((x) => POSITION_MAP[x]?.label ?? x);
ok(pos.length === 9, `九个子项：${posLabels.join('、')}`);
['空车', '左前', '右前', '左后', '右后'].forEach((x) => {
  ok(posLabels.includes(x), `子项含「${x}」（航哥点名的五个）`);
});
ok(pos.every((x) => !!POSITION_MAP[x]), '九个子项 id 全部能在 POSITION_MAP 里查到标签');
ok(new Set(pos).size === pos.length, '九个子项无重复');
ok(posLabels.every((x) => x.length <= 3), '子项名称都是短标签，能在一行里排开');

// 子项可勾选（航哥 2026-11-27 纠正：不是纯展示）
const LP = 'rec_l_position';
const UP = 'rec_u_position';
resetPassRule();
ok(POSITION_ITEMS.every((p) => isPositionOn(LP, p.id)), '默认装货侧九个方位子项全部勾选');
ok(togglePosition(LP, 'pos_left').ok && !isPositionOn(LP, 'pos_left'), '可以取消勾选装货侧「左侧」');
ok(isPositionOn(UP, 'pos_left'), '卸货侧「左侧」不受影响——两侧子项各自独立记录');
ok(togglePosition(LP, 'pos_left').ok && isPositionOn(LP, 'pos_left'), '再次点击可勾回');
POSITION_ITEMS.slice(1).forEach((p) => {
  const rr = togglePosition(LP, p.id);
  ok(rr.ok, `取消装货侧「${POSITION_MAP[p.id].label}」成功（${rr.reason ?? ''}）`);
});
ok(POSITION_ITEMS.filter((p) => isPositionOn(LP, p.id)).length === 1, '可以一直取消到只剩一个');
const lastPos = togglePosition(LP, POSITION_ITEMS[0].id);
ok(lastPos.ok === false && (lastPos.reason ?? '').includes('至少要保留一个'),
  `最后一个不可取消（实际「${lastPos.reason}」）`);
resetPassRule();
// 父项现在是判定标准「方位正确、必拍齐全」；关掉它 → 方位识别项下线 → 子项不可勾，但选择被记住
ok(positionRecOf('cr_l_position') === LP && positionRecOf('cr_u_position') === UP,
  `方位子项挂在「方位正确、必拍齐全」这条标准下（${positionRecOf('cr_l_position')} / ${positionRecOf('cr_u_position')}）`);
ok(toggleCriterion('cr_l_position').ok, '取消装货「方位正确、必拍齐全」');
ok(!isRecOn(LP), '装货拍照方位识别项随之自动下线');
ok(!isPositionAvailable(LP, 'pos_head') && !isPositionOn(LP, 'pos_head'), '标准关掉后子项不可用也不生效');
ok(isPositionOn(UP, 'pos_head'), '卸货侧标准还开着，其子项照常生效');
const refusedPos = togglePosition(LP, 'pos_head');
ok(refusedPos.ok === false && (refusedPos.reason ?? '').includes('方位正确、必拍齐全'),
  `标准关掉时直接点子项被拒绝，且提示指向**判定标准**而非识别项（实际「${refusedPos.reason}」）`);
resetPassRule();
ok(isPositionOn(LP, 'pos_head'), '恢复默认后子项回到全勾');
ok(toggleCriterion('cr_l_position').ok && !isRecOn(LP), '先关掉「方位正确、必拍齐全」');
ok(toggleCriterion('cr_l_position').ok && isRecOn(LP), '再勾回来');
ok(togglePosition(LP, 'pos_tail').ok && !isPositionOn(LP, 'pos_tail'),
  '父项回来后子项可正常取消（子项选择被记住，不随父项关闭而清空）');
ok(POSITION_ITEMS.filter((p) => isPositionOn(LP, p.id)).length === 8, '取消一个后剩 8 个方位子项生效');
resetPassRule();
const posNote = REC_MAP['rec_l_position']?.note ?? '';
// 旧口径是"勾了篷布就自动区分盖前盖后四角"，航哥 2026-11-28 改成每个方位一个显式开关，
// 所以方位项的 note 里不再讲自动区分，改由 TARP_SPLIT_NOTE 单独说明（见下面「区分」开关那组断言）。
ok(!posNote.includes('盖前四角') && !posNote.includes('自动区分'),
  `方位项 note 不再声称"自动区分盖前盖后"（已改为显式开关，实际「${posNote}」）`);
ok(posNote.includes('方位以车辆自身左右为准'),
  `方位命名口径已改为「车辆自身左右」（实际「${posNote.slice(0, 30)}」）`);
ok(!posNote.includes('拍摄者'), '不再提「拍摄者面对车辆」');
// 声明必须跟槽位库对得上，不能写了 8 个实际只有 6 个
const tarpBefore = SLOT_LIBRARY.filter((s) => s.id.startsWith('tarp_before_'));
const tarpAfter = SLOT_LIBRARY.filter((s) => s.id.startsWith('tarp_after_'));
ok(tarpBefore.length === 4 && tarpAfter.length === 4,
  `槽位库确有盖前四角 + 盖后四角共 8 个（实际 ${tarpBefore.length} + ${tarpAfter.length}）`);
// 槽位库的 8 个篷布槽位必须与「默认开启区分的四角 × 盖前盖后」严丝合缝对上，
// 否则面板声明的需拍张数与导入归位用的槽位数就是两套口径。
ok(tarpBefore.every((s) => s.required) && tarpAfter.every((s) => s.required),
  '8 个篷布槽位全部 required=true —— 这正是四角默认开启区分的依据');
const CORNER_SUFFIX = ['lf', 'rf', 'rl', 'rr'];
ok(CORNER_SUFFIX.every((x) => tarpBefore.some((s) => s.id.endsWith('_' + x)) && tarpAfter.some((s) => s.id.endsWith('_' + x))),
  '盖前 / 盖后各覆盖 lf rf rl rr 四个角，与 TARP_SPLIT_DEFAULT_ON 的四个方位一一对应');
ok(TARP_SPLIT_DEFAULT_ON.length * 2 === tarpBefore.length + tarpAfter.length,
  `默认区分方位数 × 2 = 篷布槽位数（${TARP_SPLIT_DEFAULT_ON.length} × 2 = ${tarpBefore.length + tarpAfter.length}）`);
ok(!(REC_MAP['rec_u_position']?.note ?? '').includes('（装货）'),
  '卸货侧方位说明不带装货字样（靠组名区分侧别）');
ok((REC_MAP['rec_l_position']?.note ?? '') === (REC_MAP['rec_u_position']?.note ?? ''),
  '两侧方位说明文案一致（都不带侧别前缀，靠组名区分）');

const qNote = CRITERION_MAP['cr_quality']?.note ?? '';
ok(qNote.includes('唯一的核验依据'), '图片质量声明点出"照片是唯一核验依据"');
ok(qNote.includes('一律判不合格'), '图片质量声明写明"影响识别与判断一律判不合格"');
['模糊', '过暗或过曝', '逆光', '遮挡', '角度倾斜', '距离过远', '关键信息出框'].forEach((x) => {
  ok(qNote.includes(x), `质量声明列举了「${x}」这种具体情形`);
});
// 航哥 2026-11-30 要求：「检出线下审批截图」的问号里要说明"这就是线下审批截图，可作豁免证据"
const NOTED = CRITERIA.filter((c) => !!c.note);
ok(NOTED.length === 5
  && NOTED.map((c) => c.id).sort().join(',') === 'cr_l_exempt,cr_l_vehicle,cr_quality,cr_u_exempt,cr_u_vehicle',
  `带补充声明的 5 条 = 图片质量 + 两侧聊天截图识别 + 两侧号牌识别（实际 ${NOTED.map((c) => c.id).join(',')}）`);
ok(['cr_l_exempt', 'cr_u_exempt'].every((id) => {
  const n = CRITERION_MAP[id].note ?? '';
  return n.includes('线下审批截图') && n.includes('豁免证据') && n.includes('人工审核');
}), '两侧「检出线下审批截图」的问号说明都讲清了：是什么 + 可作豁免证据 + 转人工审核');
// 改名要彻底：用户可见字符串里不许再出现旧叫法（注释里记录改名历史是允许的）
const VISIBLE = [
  ...CRITERIA.map((c) => [c.label, c.desc, c.note ?? '']),
  ...RECOGNITION_ITEMS.map((r) => [r.label, r.desc]),
  ...DIM_RULES.map((d) => [d.label, d.desc]),
  ...PASS_RULES.map((p) => [p.label, p.note]),
].flat();
ok(VISIBLE.every((t) => !t.includes('审批豁免证据')),
  `所有用户可见文案都不含旧叫法「审批豁免证据」（残留 ${VISIBLE.filter((t) => t.includes('审批豁免证据')).length} 处）`);

// 16. 判定依据的复用口径（航哥 2026-11-27：详情页要能看出结论是怎么算出来的）
resetPassRule();
// ⚠️ exemption 维度必须给 'skipped'：它的 pass 语义是「检出了线下审批截图」，会直接命中第③条规则转人工审核。
// 真实链路里 synthesizeAudit 在没有审批截图时给的正是 skipped，这里照抄，否则测的是一个不存在的场景。
const mkDims = (over: Record<string, string> = {}) => DIM_RULES.map((d) => ({
  dim: d.dim,
  verdict: over[d.dim] ?? (d.dim === 'exemption' ? 'skipped' : 'pass'),
}));
const DIMS_OK = mkDims();
const evOk = evaluationFromDimensions(DIMS_OK);
ok(evOk.disposition === 'pass' && evOk.unmet.length === 0 && evOk.countedCount > 0,
  `全 pass（无审批截图）→ 通过，参与判定 ${evOk.countedCount} 条 · 满足 ${evOk.metCount} 条`);
ok(evOk.countedCount === CRITERIA.filter((c) => isCriterionOn(c.id) && c.id !== 'cr_l_exempt' && c.id !== 'cr_u_exempt').length,
  `参与判定的分母剔除了两条审批豁免证据标准（实际 ${evOk.countedCount}）`);
// 反过来锁住：exemption 一旦是 pass，无论其他项多干净都转人工审核
const evEx = evaluationFromDimensions(mkDims({ exemption: 'pass' }));
ok(evEx.disposition === 'review' && evEx.hasExemption && evEx.unmet.length === 0,
  `检出审批截图 → 转人工审核且不算未达标（实际 ${evEx.disposition} / unmet ${evEx.unmet.length}）`);
// 与「导入链路」用的 evaluatePass 必须给出同一个结果，否则内置样本与导入单会出现两套判定依据
const sameResults = CRITERIA.filter((c) => isCriterionOn(c.id))
  .map((c) => ({ id: c.id, verdict: verdictToCriterion(DIMS_OK.find((d) => d.dim === c.dim)?.verdict ?? 'skipped') }));
const evDirect = evaluatePass(sameResults);
ok(JSON.stringify(evOk) === JSON.stringify(evDirect),
  'evaluationFromDimensions 与 evaluatePass 逐字段一致（内置样本与导入单同一口径）');

const DIMS_BAD = mkDims({ plate: 'fail' });
const evBad = evaluationFromDimensions(DIMS_BAD);
ok(evBad.disposition === 'reject' && evBad.unmet.length > 0, `车牌 fail → 驳回，未达标 ${evBad.unmet.length} 条`);
// plateDetect 拆出后：plate 维度只挂「车牌号一致」1 条，plateDetect 维度挂两侧「车牌号、挂车号识别」2 条
ok(evBad.unmet.length === 1,
  `plate 维度只挂「车牌号一致」1 条（号牌检出已拆到 plateDetect，实际 ${evBad.unmet.length}）`);
const ud = unmetDetails(evBad);
ok(ud.length === evBad.unmet.length, 'unmetDetails 条数与 unmet 一致');
ok(ud.every((u) => !!u.label && !!u.group), '每条未达标项都带标准名与所属类');
ok(ud.some((u) => u.group === '一致性' && u.label === '车牌号一致'),
  `未达标里能看到「一致性 · 车牌号一致」（实际 ${ud.map((u) => u.group + '·' + u.label).join(' / ')}）`);
ok(ud.every((u) => (u as { sub?: string }).sub === undefined),
  '未达标项不再带 sub（两小类已合并），只留标准名 + 所属类');
ok(Object.keys(DISPOSITION_REASON).sort().join(',') === 'pass,reject,review',
  '三种结论都有对应的规则文案');
ok(DISPOSITION_REASON.review.includes('审批截图')
  && DISPOSITION_REASON.review.includes('图片不清')
  && DISPOSITION_REASON.review.includes('识别不到'),
  'DISPOSITION_REASON.review 必须覆盖**全部三个**转人工原因（审批截图/图片质量/识别不到），' +
  '否则判定依据栏会让人以为只有截图才转人工');
ok(DISPOSITION_REASON.reject.includes('缺图片') && DISPOSITION_REASON.reject.includes('不一致'),
  'DISPOSITION_REASON.reject 要写出航哥定的两种确定错：缺图片、内容不一致');
ok(DISPOSITION_REASON.review.includes('审批截图') && DISPOSITION_REASON.reject.includes('驳回'),
  '规则文案说清了命中第③层哪条规则');

// 维度全 skipped 时不能崩，也不能算「未达标」
const evNa = evaluationFromDimensions(DIM_RULES.map((d) => ({ dim: d.dim, verdict: 'skipped' })));
ok(evNa.disposition === 'pass' && evNa.countedCount === 0 && evNa.unmet.length === 0,
  `全部不适用时 countedCount=0 且默认通过（实际 ${evNa.countedCount}/${evNa.unmet.length}）`);
resetPassRule();

// ===== 可识别字段子项的勾选行为（航哥 2026-11-27 九次定：每类材料挂自己能读出的字段）=====
resetPassRule();
// 航哥 2026-11-30 裁定：单据以识别卡骨架为准，**去掉重量挂载**（重量以地磅为准，
// 否则「单据毛重」与「地磅毛重」两个重量在界面上打架）。11-28 曾把重量加进来，别再改回去。
// 重量口径 = **毛重**（航哥 2026-11-30 深夜：「就 毛重」，只返一个值）。V1.5 曾定净重，当晚改口。
ok(CRITERIA.find((c) => c.id === 'cr_weigh')!.desc.includes('毛重'),
  'cr_weigh 说明写明比对的是**毛重**（口径反复过一次，用断言锁住别再翻）');
ok(!CRITERIA.find((c) => c.id === 'cr_weigh')!.desc.includes('净重'),
  'cr_weigh 说明里不再出现「净重」');
ok(DIM_RULES.find((d) => d.dim === 'weighbridge')!.desc.includes('毛重'),
  '地磅重量维度说明写明只取毛重一个值');
// 聊天截图字段口径（航哥 2026-11-30 口述规格：审批内容、审批意见）。
// desc 只在「?」悬浮提示里渲染，CDP 抓 innerText 验不到，所以在这里锁。
for (const cid of ['cr_l_exempt', 'cr_u_exempt']) {
  const c = CRITERIA.find((x) => x.id === cid)!;
  ok(c.desc.includes('审批内容') && c.desc.includes('审批意见'),
    `${cid} 说明含「审批内容与审批意见」（实际「${c.desc}」）`);
  ok(!c.desc.includes('审批人') && !c.desc.includes('时间'),
    `${cid} 说明不再提审批人/时间（实际「${c.desc}」）`);
  ok(!(c as { fields?: string[] }).fields || (c as { fields?: string[] }).fields!.length === 0,
    `${cid} 不挂可识别字段子项——面板里它没有「已选 N / M」，骨架 2 行只在识别卡`);
}
const exSlot = SLOT_LIBRARY.find((s) => s.id === 'doc_exempt')!;
ok(exSlot.check.includes('审批内容与审批意见'),
  `doc_exempt 槽位拍摄要求已改为「审批内容与审批意见是否清晰可读」（实际「${exSlot.check}」）`);
// 重量挂载的现行口径（航哥 2026-11-30 晚，第三次反复）：
// 单据挂 f_weight（出库单/送货单上的毛重是整车口径），唛头不挂（单件包装规格），
// 地磅照片识别暂未上线。11-30 下午曾把单据的重量摘掉，理由是"以地磅为准"，
// 该理由的前提（地磅可用）已不成立——别再照那个理由改回去。
const DOC_FIELDS = ['f_waybill', 'f_plate', 'f_trailer', 'f_batch', 'f_pieces', 'f_weight'];
ok(DOC_FIELDS.every((f) => isFieldOn('cr_l_doc', f)),
  '默认「单据照片识别」六个字段全部勾选（运单号/车牌号/挂车号/批次号/件数/重量）');
ok(activeFieldCount('cr_l_doc') === 6, `activeFieldCount 默认 6（实际 ${activeFieldCount('cr_l_doc')}）`);
ok(JSON.stringify(CRITERION_MAP['cr_l_doc'].fields) === JSON.stringify(DOC_FIELDS),
  `单据照片识别字段 == 识别卡骨架的 6 行（实际 ${CRITERION_MAP['cr_l_doc'].fields.join(',')}）`);
ok(CRITERION_MAP['cr_l_doc'].fields.includes('f_weight') && CRITERION_MAP['cr_u_doc'].fields.includes('f_weight'),
  '单据两侧都挂重量——地磅照片识别暂未上线，单据毛重是唯一的整车口径重量来源');
ok(CRITERION_MAP['cr_l_doc'].fields.slice(-2).join(',') === 'f_pieces,f_weight',
  '单据字段末两项是件数、重量（顺序与识别卡骨架逐行一致）');
ok(JSON.stringify(CRITERION_MAP['cr_u_doc'].fields) === JSON.stringify(CRITERION_MAP['cr_l_doc'].fields),
  '卸货侧单据照片识别与装货侧同构');
ok((CRITERION_MAP['cr_l_doc'].desc ?? '').includes('件数') && (CRITERION_MAP['cr_l_doc'].desc ?? '').includes('重量'),
  `desc 已写明能读出件数与重量（实际「${CRITERION_MAP['cr_l_doc'].desc}」）`);
ok(activeFieldCount('cr_l_position') === 0 && activeFieldCount('cr_l_exempt') === 0,
  '不带 fields 的条目（方位 / 豁免证据）activeFieldCount 返回 0，不报错');

// 取消一个字段：只影响本侧
ok(toggleField('cr_l_doc', 'f_waybill').ok && !isFieldOn('cr_l_doc', 'f_waybill'), '可以取消装货侧「运单号」字段');
ok(isFieldOn('cr_u_doc', 'f_waybill'), '卸货侧同名字段不受影响——两侧独立记录');
ok(activeFieldCount('cr_l_doc') === 5, `取消后计数 5（实际 ${activeFieldCount('cr_l_doc')}）`);
ok(toggleField('cr_l_doc', 'f_waybill').ok && isFieldOn('cr_l_doc', 'f_waybill'), '再点一次可勾回');

// 至少保留一个字段。
// ⚠️ 这个用例已经因为字段收窄换过三次材料：最早用 cr_l_weigh 的 f_weight（后来地磅暂未上线、
// 整个不可勾）→ 换成 cr_l_mark 的 f_pieces（后来件数也被摘掉）→ 现在唛头只剩 f_batch 一个字段，
// 它自己就是"最后一个字段"的最简用例，直接取消即应被护栏拒掉。
const lastField = toggleField('cr_l_mark', 'f_batch');
ok(lastField.ok === false, '唛头只剩批次号一个字段，取消后被拒（至少保留一个）');
ok(isFieldOn('cr_l_mark', 'f_batch'), '被拒后字段仍然勾着，状态没被破坏');

// 父条关掉 → 字段失能，但选择被记住。
// ⚠️ 唛头只剩 1 个字段、取消不掉，验不了"记住部分选择"，改用单据（6 个字段）。
resetPassRule();
toggleField('cr_l_doc', 'f_pieces');
ok(!isFieldOn('cr_l_doc', 'f_pieces'), '先取消装货单据的「件数」字段');
toggleCriterion('cr_l_doc');
ok(!isFieldAvailable('cr_l_doc', 'f_batch') && !isFieldOn('cr_l_doc', 'f_batch'),
  '父条关掉后所有字段不可用也不生效');
ok(isFieldOn('cr_u_doc', 'f_batch') && isFieldOn('cr_u_doc', 'f_pieces'),
  '卸货侧父条还开着，其字段照常生效（含装货侧已取消的「件数」）');
const refusedField = toggleField('cr_l_doc', 'f_batch');
ok(refusedField.ok === false && (refusedField.reason ?? '').includes('单据照片识别'),
  `父条关掉时点字段被拒绝并点名父条（实际「${refusedField.reason}」）`);
toggleCriterion('cr_l_doc');
ok(isFieldOn('cr_l_doc', 'f_batch') && !isFieldOn('cr_l_doc', 'f_pieces'),
  '勾回父条后字段恢复原选择：批次号在、之前取消的件数仍不在（不连带清空）');
resetPassRule();
ok(activeFieldCount('cr_l_mark') === 1, `恢复默认后唛头唯一字段（批次号）勾着（实际 ${activeFieldCount('cr_l_mark')}）`);
ok(activeFieldCount('cr_l_doc') === 6, `恢复默认后单据六个字段全勾（实际 ${activeFieldCount('cr_l_doc')}）`);
ok(CRITERIA.reduce((n, c) => n + (c.fields?.length ?? 0), 0) === 24,
  `字段子项总数 24（唛头 1×2 + 单据 6×2 + 车辆 2×2 + 地磅 1×2 + 视频 2×2，实际 ${CRITERIA.reduce((n, c) => n + (c.fields?.length ?? 0), 0)}）`);

// 越权勾选：材料识别不出的字段必须被拒
ok(toggleField('cr_l_weigh', 'f_plate').ok === false && !isFieldAvailable('cr_l_weigh', 'f_plate'),
  '「地磅照片识别」勾不了「车牌号」——它识别不出这个字段');
ok(toggleField('cr_l_exempt', 'f_plate').ok === false, '「聊天截图识别」没有子字段，勾任何字段都被拒');
// ⚠️ 这条断言原来举的例子是「单据照片识别勾不了件数」——11-28 航哥把件数加进去之后，
// 那个例子已经不成立（再留着就是一条恒假的断言）。换成地磅照片识别：它只读重量，勾不了件数。
ok(toggleField('cr_l_weigh', 'f_pieces').ok === false && !isFieldAvailable('cr_l_weigh', 'f_pieces'),
  '「地磅照片识别」勾不了「件数」（它只识别重量）');
ok(toggleField('cr_l_video', 'f_batch').ok === false && !isFieldAvailable('cr_l_video', 'f_batch'),
  '「视频识别」勾不了「批次号」（视频只读车牌号与挂车号）');
ok(toggleField('cr_l_doc', 'f_pieces').ok === true && !isFieldOn('cr_l_doc', 'f_pieces'),
  '反过来：「单据照片识别」现在**可以**取消「件数」——它已在 fields 里');
toggleField('cr_l_doc', 'f_pieces');
ok(toggleField('cr_l_doc', 'f_不存在').ok === false, '未知字段 id 被拒，不会写脏状态');
ok(toggleField('cr_不存在', 'f_plate').ok === false, '未知标准 id 被拒');
resetPassRule();
ok(passRuleState.offFields.length === 0 && passRuleState.offCriteria.length === 0,
  '全部越权尝试都没留下脏状态');

// 字段总数与面板底部汇总同源
ok(CRITERIA.reduce((n, c) => n + activeFieldCount(c.id), 0) === ONLINE_FIELDS,
  `默认全勾时字段合计 ${ONLINE_FIELDS}（视频 2×2 + 地磅 1×2 因暂未上线不计，实际 ${CRITERIA.reduce((n, c) => n + activeFieldCount(c.id), 0)}）`);


// ===== 父子嵌套：车牌号、挂车号识别置顶，「方位正确、必拍齐全」挂在其下（航哥 2026-11-28 十三次定）=====
resetPassRule();
ok(criteriaOf('装货')[0].id === 'cr_l_vehicle', `装货组第一条是「车牌号、挂车号识别」（实际 ${criteriaOf('装货')[0].id}）`);
ok(criteriaOf('卸货')[0].id === 'cr_u_vehicle', `卸货组第一条是「车牌号、挂车号识别」（实际 ${criteriaOf('卸货')[0].id}）`);
ok(criteriaOf('装货')[1].id === 'cr_l_position', '「方位正确、必拍齐全」紧随其后，便于任何按序渲染的地方保持相邻');
ok(CRITERION_MAP['cr_l_position'].parent === 'cr_l_vehicle'
  && CRITERION_MAP['cr_u_position'].parent === 'cr_u_vehicle',
  `两侧方位条都通过 parent 挂到车牌号、挂车号识别下（${CRITERION_MAP['cr_l_position'].parent} / ${CRITERION_MAP['cr_u_position'].parent}）`);
ok(CRITERIA.filter((c) => !!c.parent).length === 2, `全库只有 2 条子标准（实际 ${CRITERIA.filter((c) => !!c.parent).length}）`);
ok(CRITERIA.filter((c) => !c.parent).length === 19, '其余 19 条都是顶层');
ok(JSON.stringify(childrenOf('cr_l_vehicle').map((c) => c.id)) === '["cr_l_position"]',
  `childrenOf('cr_l_vehicle') 返回方位条（实际 ${JSON.stringify(childrenOf('cr_l_vehicle').map((c) => c.id))}）`);
ok(childrenOf('cr_l_position').length === 0, '子标准自己没有子标准（只有一层嵌套）');
ok(childrenOf('cr_l_video').length === 0 && childrenOf('不存在的id').length === 0,
  '没有子标准的条目 / 未知 id 都返回空数组，不报错');
// 顶层渲染集合：整行父块只有车牌号、挂车号识别，两列格是其余 6 条
ok(criteriaOf('装货').filter((c) => !c.parent && childrenOf(c.id).length > 0).map((c) => c.id).join(',') === 'cr_l_vehicle',
  '装货组整行父块只有「车牌号、挂车号识别」');
ok(criteriaOf('装货').filter((c) => !c.parent && childrenOf(c.id).length === 0).length === 5,
  `装货组两列格 5 条（视频/唛头/单据/地磅/豁免，篷布已删，实际 ${criteriaOf('装货').filter((c) => !c.parent && childrenOf(c.id).length === 0).length}）`);

// 默认：父条开着，子条可用且生效
ok(isCriterionAvailable('cr_l_position') && isCriterionOn('cr_l_position'), '默认子条可用且生效');
ok(isCriterionAvailable('cr_l_vehicle'), '没有 parent 的条目恒可用');
ok(isPositionAvailable(LP, 'pos_lf') && isTarpSplitAvailable(LP, 'pos_lf'),
  '默认方位子项与「区分盖前后」都可用');
ok(activeCriterionCount.value === ONLINE_N, `默认已勾 ${ONLINE_N} 条（实际 ${activeCriterionCount.value}）`);

// 关掉父条 → 子条一并失效（不是各管各的）
ok(toggleCriterion('cr_l_vehicle').ok, '可以关掉装货「车牌号、挂车号识别」');
ok(!isCriterionOn('cr_l_vehicle'), '父条已关');
ok(!isCriterionOn('cr_l_position'), '⚠️ 子条「方位正确、必拍齐全」随父条一并失效');
ok(!isCriterionAvailable('cr_l_position'), '子条同时变为不可用（界面要置灰）');
ok(!isPositionAvailable(LP, 'pos_lf'), '方位子项失能');
ok(!isTarpSplitAvailable(LP, 'pos_lf'), '「区分盖前后」开关失能');
ok(activeCriterionCount.value === ONLINE_N - 2, `已勾数一次掉 2 条（父 + 子），${ONLINE_N} → ${activeCriterionCount.value}`);
const refusedChild = toggleCriterion('cr_l_position');
ok(refusedChild.ok === false && (refusedChild.reason ?? '').includes('车牌号、挂车号识别'),
  `父条关着时不许单独勾子条，且理由点名父条（实际「${refusedChild.reason}」）`);
ok(toggleField('cr_l_vehicle', 'f_plate').ok === false, '父条关着时它自己的字段也勾不了');
// 卸货侧不受影响
ok(isCriterionOn('cr_u_vehicle') && isCriterionOn('cr_u_position'), '卸货侧父子都还开着——两侧独立');

// 维度派生：装货侧 completeness 下线要看卸货侧还有没有
const dimsAfterOff = syncDisabledDims();
ok(!dimsAfterOff.includes('completeness'),
  '卸货侧方位条还开着，completeness 维度仍生效（不能因为装货侧关了就整体下线）');
toggleCriterion('cr_u_vehicle');
const dimsBothOff = syncDisabledDims();
ok(dimsBothOff.includes('completeness'),
  '两侧父子都关掉后，completeness 维度才下线');
ok(dimsBothOff.includes('plate') === (CRITERIA.filter((c) => c.dim === 'plate' && isCriterionOn(c.id)).length === 0),
  'plate 维度的启停与实际生效标准一致（一致性组的「车牌号一致」还开着时不该下线）');
toggleCriterion('cr_u_vehicle');

// ⚠️ 上面这段曾把时序写反：在父条**已关闭**时调 togglePosition，它会被正确拒绝，
// 「空车」根本没被记进 offPositions；而 !isPositionOn(...) 又因为"父条关着时一律返回 false"
// 而通过——那是一句**因错误原因通过的假断言**。正确顺序是：父条开着时改子项 → 关父条 → 再开。

// 关父条期间，方位子项必须拒绝改动（否则会出现"父条没开但子项状态在漂"的悬空写入）
const refusedPosNested = togglePosition(LP, 'pos_empty');
ok(refusedPosNested.ok === false && (refusedPosNested.reason ?? '').includes('方位正确、必拍齐全'),
  `父条关着时改方位被拒，理由点名子标准（实际「${refusedPosNested.reason}」）`);
ok(passRuleState.offPositions.length === 0, '被拒后没有写脏 offPositions');
const refusedSplitNested = toggleTarpSplit(LP, 'pos_left');
ok(refusedSplitNested.ok === false, '父条关着时改「区分盖前后」同样被拒');
ok(passRuleState.tarpSplitPositions.length === TARP_SPLIT_DEFAULT_ON.length * 2,
  `两侧四角默认区分未被破坏（实际 ${passRuleState.tarpSplitPositions.length}）`);

// 勾回父条 → 子条恢复生效，子项回到父条关闭前的状态
toggleCriterion('cr_l_vehicle');
ok(isCriterionOn('cr_l_vehicle') && isCriterionOn('cr_l_position'), '勾回父条后子条恢复生效');
ok(isCriterionAvailable('cr_l_position') && isPositionAvailable(LP, 'pos_empty'),
  '子条与方位子项一并恢复可用');
ok(activePositionCount(LP) === 9, `9 个方位全开（实际 ${activePositionCount(LP)}）`);
ok(requiredPhotoCount(LP) === 13, `需拍张数回到默认 13（实际 ${requiredPhotoCount(LP)}）`);

// 现在父条开着，才谈得上"取消子项 → 关父条 → 开父条后子项选择被记住"
ok(togglePosition(LP, 'pos_empty').ok && !isPositionOn(LP, 'pos_empty'), '父条开着时取消「空车」方位');
ok(activePositionCount(LP) === 8 && requiredPhotoCount(LP) === 12,
  `取消后 8 个方位 / 需拍 12 张（实际 ${activePositionCount(LP)} / ${requiredPhotoCount(LP)}）`);
toggleCriterion('cr_l_vehicle');
ok(!isPositionOn(LP, 'pos_empty') && !isPositionOn(LP, 'pos_lf'),
  '父条关闭期间所有方位都不生效（含原本开着的）');
toggleCriterion('cr_l_vehicle');
ok(!isPositionOn(LP, 'pos_empty'), '重新打开父条：之前取消的「空车」仍然是取消状态（记忆未被清空）');
ok(isPositionOn(LP, 'pos_lf') && isTarpSplitOn(LP, 'pos_lf'),
  '其余方位与四角「区分盖前后」照旧恢复');
ok(activePositionCount(LP) === 8 && requiredPhotoCount(LP) === 12,
  `恢复后仍是 8 个方位 / 需拍 12 张（实际 ${activePositionCount(LP)} / ${requiredPhotoCount(LP)}）`);
resetPassRule();
ok(activeCriterionCount.value === ONLINE_N && isPositionOn(LP, 'pos_empty') && activePositionCount(LP) === 9,
  `恢复默认后 ${ONLINE_N} 条全勾、9 方位全开、需拍 13 张`);

// evaluatePass 的分母要跟着少两项（父 + 子），否则会出现"标准没勾却仍计入分母"
const evParentOff = (() => { toggleCriterion('cr_l_vehicle'); return null; })();
const counted = CRITERIA.filter((c) => isCriterionOn(c.id)).length;
ok(counted === ONLINE_N - 2, `父条关掉后参与判定的标准数 ${ONLINE_N} → ${counted}`);
resetPassRule();
// 至少保留一条：把顶层全关光时子条也保不住，不能出现"只剩子条悬空"的状态
// ⚠️ 必须排除 notOnline：toggleCriterion 对暂未上线的条目是**空操作**（直接拒），
// 不排除的话这个"关掉到只剩一条"的护栏测试根本到不了边界，等于没测。
const tops = CRITERIA.filter((c) => !c.parent && !c.locked && !c.notOnline).map((c) => c.id);
tops.slice(0, tops.length - 2).forEach((id) => toggleCriterion(id));
const lastTop = tops[tops.length - 1];
const secondLast = tops[tops.length - 2];
toggleCriterion(secondLast);
const refuseLast = toggleCriterion(lastTop);
ok(CRITERIA.filter((c) => isCriterionOn(c.id)).length >= 1, '无论如何都至少留一条生效标准');
resetPassRule();
ok(activeCriterionCount.value === ONLINE_N, `收尾：规则状态还原为全勾（${ONLINE_N} 条可选全部生效）`);

// ===== 方位的「区分盖篷布前 / 后」开关（航哥 2026-11-28）=====
resetPassRule();
const LP2 = 'rec_l_position';
const UP2 = 'rec_u_position';
// 只有四角与左右侧可区分：空车、车头、车尾与篷布状态无关
ok(JSON.stringify(TARP_SPLITTABLE) === '["pos_lf","pos_rf","pos_lb","pos_rb","pos_left","pos_right"]',
  `可区分盖前盖后的方位是 左前/右前/左后/右后/左侧/右侧 六个（实际 ${TARP_SPLITTABLE.join(',')}）`);
ok(!TARP_SPLITTABLE.includes('pos_empty') && !TARP_SPLITTABLE.includes('pos_head') && !TARP_SPLITTABLE.includes('pos_tail'),
  '空车 / 车头 / 车尾 不给区分开关');
ok(JSON.stringify(TARP_SPLIT_DEFAULT_ON) === '["pos_lf","pos_rf","pos_lb","pos_rb"]',
  `默认四角开启区分（与槽位库 8 个 required 篷布槽位一致，实际 ${TARP_SPLIT_DEFAULT_ON.join(',')}）`);
// 默认状态
ok(TARP_SPLIT_DEFAULT_ON.every((p) => isTarpSplitOn(LP2, p)), '默认装货侧四角都开着区分');
ok(!isTarpSplitOn(LP2, 'pos_left') && !isTarpSplitOn(LP2, 'pos_right'), '默认左侧 / 右侧不开区分');
ok(tarpSplitCount(LP2) === 4, `默认开着区分的方位 4 个（实际 ${tarpSplitCount(LP2)}）`);
// 需拍张数 = 生效方位数 + 开了区分的方位数
ok(requiredPhotoCount(LP2) === 13,
  `默认需拍 13 张 = 9 个方位 + 4 个区分方位各多一张（实际 ${requiredPhotoCount(LP2)}）`);
ok(TARP_SPLIT_NOTE.includes('若区分，则是两张') && TARP_SPLIT_NOTE.includes('盖篷布前一张')
  && TARP_SPLIT_NOTE.includes('盖篷布后一张') && TARP_SPLIT_NOTE.includes('识别是否盖篷布'),
  `备注按航哥口述落地（实际「${TARP_SPLIT_NOTE}」）`);

// 打开左侧的区分 → 张数 +1
ok(toggleTarpSplit(LP2, 'pos_left').ok && isTarpSplitOn(LP2, 'pos_left'), '可以打开装货侧「左侧」的区分');
ok(requiredPhotoCount(LP2) === 14 && tarpSplitCount(LP2) === 5,
  `打开后需拍 14 张、5 个方位区分（实际 ${requiredPhotoCount(LP2)} / ${tarpSplitCount(LP2)}）`);
ok(!isTarpSplitOn(UP2, 'pos_left') && requiredPhotoCount(UP2) === 13,
  '卸货侧不受影响——两侧区分开关各自独立记录');
// 关掉一个四角的区分 → 张数 -1
ok(toggleTarpSplit(LP2, 'pos_lf').ok && !isTarpSplitOn(LP2, 'pos_lf'), '可以关掉「左前」的区分');
ok(requiredPhotoCount(LP2) === 13 && tarpSplitCount(LP2) === 4,
  `关掉后回到 13 张、4 个方位区分（实际 ${requiredPhotoCount(LP2)} / ${tarpSplitCount(LP2)}）`);
// 再点一次可开回来
ok(toggleTarpSplit(LP2, 'pos_lf').ok && isTarpSplitOn(LP2, 'pos_lf'), '再次点击可开回');
resetPassRule();

// 越权：不可区分的方位直接拒绝并说明原因
const refusedSplit = toggleTarpSplit(LP2, 'pos_head');
ok(refusedSplit.ok === false && (refusedSplit.reason ?? '').includes('与篷布状态无关'),
  `「车头」不给区分开关，拒绝并说明原因（实际「${refusedSplit.reason}」）`);
ok(!isTarpSplitAvailable(LP2, 'pos_head'), '「车头」的区分开关显示为不可用');
ok(refusedSplit.ok === false && tarpSplitCount(LP2) === 4, '被拒后状态没被写脏');

// 方位本身关掉 → 区分开关失能，且不再计入需拍张数
togglePosition(LP2, 'pos_lf');
ok(!isPositionOn(LP2, 'pos_lf'), '先关掉「左前」方位');
ok(!isTarpSplitAvailable(LP2, 'pos_lf') && !isTarpSplitOn(LP2, 'pos_lf'),
  '方位关掉后其区分开关失能、也不再生效');
ok(requiredPhotoCount(LP2) === 11 && tarpSplitCount(LP2) === 3,
  `需拍张数降到 11（8 个方位 + 3 个区分），区分计数降到 3（实际 ${requiredPhotoCount(LP2)} / ${tarpSplitCount(LP2)}）`);
const refusedOff = toggleTarpSplit(LP2, 'pos_lf');
ok(refusedOff.ok === false && (refusedOff.reason ?? '').includes('需先勾选'),
  `方位没勾时点区分被拒并提示先勾方位（实际「${refusedOff.reason}」）`);
togglePosition(LP2, 'pos_lf');
ok(isTarpSplitOn(LP2, 'pos_lf') && requiredPhotoCount(LP2) === 13,
  '勾回方位后区分开关恢复原选择（不连带清空），张数回到 13');
resetPassRule();

// 父条（方位正确、必拍齐全）关掉 → 方位与区分一并失能
toggleCriterion('cr_l_position');
ok(!isPositionOn(LP2, 'pos_head') && !isTarpSplitOn(LP2, 'pos_lf'),
  '父条关掉后方位子项与区分开关一律视为未生效');
ok(requiredPhotoCount(LP2) === 0, `父条关掉时需拍 0 张（实际 ${requiredPhotoCount(LP2)}）`);
ok(isTarpSplitOn(UP2, 'pos_lf') && requiredPhotoCount(UP2) === 13, '卸货侧父条还开着，不受影响');
toggleCriterion('cr_l_position');
ok(isTarpSplitOn(LP2, 'pos_lf') && requiredPhotoCount(LP2) === 13,
  '勾回父条后区分开关恢复原选择（白名单未被清空）');

// 恢复默认 = 回到"四角开、左右侧关"，不是全关也不是全开
toggleTarpSplit(LP2, 'pos_right');
toggleTarpSplit(LP2, 'pos_lf');
ok(tarpSplitCount(LP2) === 4, `改动后仍是 4 个（右+1、左前-1，实际 ${tarpSplitCount(LP2)}）`);
resetPassRule();
ok(TARP_SPLIT_DEFAULT_ON.every((p) => isTarpSplitOn(LP2, p)) && !isTarpSplitOn(LP2, 'pos_right'),
  '恢复默认后回到「四角开、左右侧关」，不是清空');
ok(requiredPhotoCount(LP2) === 13 && requiredPhotoCount(UP2) === 13, '两侧需拍张数都回到 13');

// 断言总数下限：文件若中途抛异常，后面的断言根本不会执行，
// 而"跑了的那部分全过"看起来就是绿的（本轮真发生过：CRIT_SUBS 未定义，只跑了 79 条却报 2 失败）。
// 数量掉到下限以下就说明结果不可信，必须查退出码与 stderr。
const TOTAL_FLOOR = 300;
if (total < TOTAL_FLOOR) {
  console.log(`❌ 断言总数 ${total} < 下限 ${TOTAL_FLOOR}：文件可能中途崩溃，本次结果不可信`);
  fail += 1;
}

// ===== 暂未上线：视频识别 / 地磅照片识别（航哥 2026-11-30）=====
resetPassRule();
const NO_ONLINE = CRITERIA.filter((c) => c.notOnline);
ok(NO_ONLINE.length === 4 && NO_ONLINE.map((c) => c.id).sort().join(',') === NOT_ONLINE_IDS.slice().sort().join(','),
  `恰好 4 条标记为暂未上线（实际 ${NO_ONLINE.map((c) => c.id).join(',')}）`);
ok(NO_ONLINE.every((c) => ['视频识别', '地磅照片识别'].includes(c.label)),
  `暂未上线的就是「视频识别」与「地磅照片识别」（实际 ${[...new Set(NO_ONLINE.map((c) => c.label))].join('、')}）`);
ok(NO_ONLINE.every((c) => !c.locked), '没有条目同时是 locked 与 notOnline（两个标记语义相反：锁死开启 vs 锁死关闭）');
ok(NOT_ONLINE_TEXT === '暂未上线', `角标文案 =「${NOT_ONLINE_TEXT}」`);
// 恒不可勾
ok(NO_ONLINE.every((c) => !isCriterionOn(c.id)), '暂未上线的条目 isCriterionOn 恒为 false');
ok(NO_ONLINE.every((c) => !isCriterionAvailable(c.id)), '暂未上线的条目 isCriterionAvailable 恒为 false');
NO_ONLINE.forEach((c) => {
  const r = toggleCriterion(c.id);
  ok(r.ok === false && (r.reason ?? '').includes(NOT_ONLINE_TEXT),
    `勾「${c.label}（${c.group}）」被拒且原因含「${NOT_ONLINE_TEXT}」（实际 ${r.reason}）`);
});
ok(activeCriterionCount.value === ONLINE_N, '拒绝后生效条数没变');
// 字段 chip 一并失能（isFieldAvailable 走 isCriterionOn，自动跟随）
NO_ONLINE.filter((c) => c.fields?.length).forEach((c) => {
  ok(activeFieldCount(c.id) === 0 && c.fields!.every((f) => !isFieldAvailable(c.id, f) && !isFieldOn(c.id, f)),
    `「${c.label}」的 ${c.fields!.length} 个字段 chip 全部失能、计数为 0`);
});
// 识别项派生：视频识别两侧下线；地磅识别项因「重量一致」的 requiresAny 仍被点亮
ok(!isRecOn('rec_l_video') && !isRecOn('rec_u_video'), 'rec_l_video / rec_u_video 未启用（视频识别下线）');
ok(isRecOn('rec_l_weigh') && isRecOn('rec_u_weigh'),
  'rec_l_weigh / rec_u_weigh 仍算启用——「重量一致」的 requiresAny 指向它们（见 3.2 待裁定）');
// 维度联动
ok(syncDisabledDims().includes('video'), 'video 维度下线（无任何生效标准覆盖）');
ok(!syncDisabledDims().includes('weighbridge'), 'weighbridge 维度未下线（「重量一致」仍覆盖它）');
// locked 的两条不受影响
ok(isCriterionOn('cr_quality') && isCriterionOn('cr_antifake'), '通用两条 locked 项照常生效');
resetPassRule();

// ===== 交叉校验补一条：暂未上线的条目不纳入"规则挂载 ⊇ 识别卡骨架"的分母 =====
// （它们的字段 chip 已失能，若仍要求卡上有对应行，等于要求一个没上线的功能先备好展示位）


// ===== 改名一致性守卫：旧名不许爬回用户可见文案 =====
// 「车辆照片识别」于 2026-11-30 改名为「车牌号、挂车号识别」（航哥：这条回答的是
// "能不能识别到号牌、几张图识别到"，不是泛泛的"车辆照片"）。当时只改了 CRITERIA/RECOGNITION_ITEMS
// 的 label（审核规则面板已于 2026-12-02 下线，此断言改为直接锁 auditRules.ts 的导出口径）。
// 这条断言直接扫源码：除注释里的改名留痕外，任何地方都不许再出现旧名。
{
  const OLD = '车辆照片识别';
  const files = [
    'src/views/AgentWork/views/knowledgeBase/WaybillAuditBoard.vue',
    'src/views/AgentWork/views/knowledgeBase/auditRules.ts',
    'src/views/AgentWork/views/knowledgeBase/auditStore.ts',
    'src/views/AgentWork/views/knowledgeBase/photoInsights.ts',
  ];
  const hits: string[] = [];
  files.forEach((f) => {
    let src = '';
    try { src = readFileSync(f, 'utf-8'); } catch { return; }
    src.split('\n').forEach((line, i) => {
      if (!line.includes(OLD)) return;
      const t = line.trim();
      // 允许：注释里明确写"改名为/当时叫"的留痕行
      const isTrace = (/^\s*(\*|\/\/|<!--)/.test(line) || t.startsWith('*')) && /改名|当时叫|原名/.test(line);
      if (!isTrace) hits.push(`${f.split('/').pop()}:${i + 1} ${t.slice(0, 78)}`);
    });
  });
  ok(hits.length === 0,
    `全项目不得残留旧名「${OLD}」（改名留痕注释除外）`, hits.join(' | '));
  // 新名必须在条目与识别项上都在用
  ok(CRITERIA.filter((c) => c.label === '车牌号、挂车号识别').length === 2,
    '装货、卸货两侧各一条「车牌号、挂车号识别」');
  ok(RECOGNITION_ITEMS.filter((r) => r.label === '车牌号、挂车号识别').length === 2,
    '识别项两侧同步改名（条目与识别项不许一个叫旧名一个叫新名）');
}

console.log(fail === 0 ? `\n🎉 规则层全部通过（共 ${total} 条断言）` : `\n⚠️ ${fail} 条失败（共 ${total} 条断言）`);
process.exit(fail ? 1 : 0);
