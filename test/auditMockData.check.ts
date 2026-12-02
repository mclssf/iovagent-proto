// auditMockData 断言：KPI 自洽 / 确定性 / 收敛规则 / 影像文件存在
import { getAuditWaybills, computeKpi, synthesizeAudit, routeText, piecesText, plateText, DIM_DEFS, SLOT_DEFS, type AuditWaybill } from '../src/views/AgentWork/views/knowledgeBase/auditMockData';
import {
  CRITERIA, CRITERION_MAP, DIM_RULES, FIELD_MAP, evaluationFromDimensions, resetPassRule, resolveRules,
  toggleCriterion,
} from '../src/views/AgentWork/views/knowledgeBase/auditRules';
import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';

const PUB = 'public/demo/audit-images';
let fail = 0;
const ok = (cond, msg) => { console.log(`${cond ? '✅' : '❌'} ${msg}`); if (!cond) fail += 1; };

const list = getAuditWaybills();
const kpi = computeKpi(list);

// 1. 规模与 KPI 自洽
ok(list.length === 48, `样本池 48 单（实际 ${list.length}）`);
ok(kpi.audited + kpi.queued === kpi.total, `已审 ${kpi.audited} + 排队 ${kpi.queued} = 总数 ${kpi.total}`);
ok(kpi.passCount + kpi.rejectCount + kpi.reviewCount === kpi.audited,
  `通过 ${kpi.passCount} + 驳回 ${kpi.rejectCount} + 复核 ${kpi.reviewCount} = 已审 ${kpi.audited}`);
ok(kpi.pending + kpi.processed === kpi.audited, `待确认 ${kpi.pending} + 已处理 ${kpi.processed} = 已审 ${kpi.audited}`);
ok(kpi.abnormal === kpi.rejectCount + kpi.reviewCount, `异常单 ${kpi.abnormal} = 驳回 ${kpi.rejectCount} + 复核 ${kpi.reviewCount}`);
console.log(`   通过率 ${(kpi.passRate * 100).toFixed(1)}% = ${kpi.passCount}/${kpi.audited}`);
ok(Math.abs(kpi.passRate - kpi.passCount / kpi.audited) < 1e-9, '通过率与分子分母一致');

// 2. 运单号唯一
const ids = new Set(list.map((w) => w.id));
ok(ids.size === list.length, `运单号唯一（${ids.size}/${list.length}）`);

// 3. 每个已审单维度数与维度库一致、枚举合法
const dimKeys = DIM_DEFS.map((d) => d.dim);
const badDims = list.filter((w) => w.status === 'audited' && w.dimensions.length !== DIM_DEFS.length);
ok(badDims.length === 0, `已审单维度数均为 ${DIM_DEFS.length}（异常 ${badDims.length}）`);
ok(list.filter((w) => w.status === 'audited').every((w) => w.dimensions.some((d) => d.dim === 'exemption')),
  '每个已审单都含「审批豁免证据」维度');
const badEnum = list.flatMap((w) => w.dimensions).filter((d) => !dimKeys.includes(d.dim));
ok(badEnum.length === 0, `维度枚举合法（非法 ${badEnum.length}）`);

// 4. 收敛规则：重要项 fail → reject；重要项 warn/undetermined 或非重要 fail → review；否则 pass
const verdictRank = { fail: 3, warn: 2, undetermined: 2, skipped: 0, pass: 0 };
const wrong = [];
for (const w of list) {
  if (w.status !== 'audited' || w.dimensions.length !== 9) continue;
  const impFail = w.dimensions.some((d) => d.important && d.verdict === 'fail');
  const anyWarn = w.dimensions.some((d) => d.important && (d.verdict === 'warn' || d.verdict === 'undetermined'));
  const softFail = w.dimensions.some((d) => !d.important && d.verdict === 'fail');
  const expect = impFail ? 'reject' : (anyWarn || softFail) ? 'review' : 'pass';
  if (expect !== w.disposition) wrong.push(`${w.id}: 实际 ${w.disposition} / 应为 ${expect}`);
}
ok(wrong.length === 0, `disposition 收敛规则自洽（不符 ${wrong.length}）${wrong.length ? '\n     ' + wrong.join('\n     ') : ''}`);

// 5. 人工反馈与处理状态一致
const badHuman = list.filter((w) => (w.human === 'pending') !== (w.feedback === '' && !w.auditor));
ok(badHuman.length === 0, `待确认单无反馈/审核人，已处理单有审核人（异常 ${badHuman.length}）`);
const offOk = list.filter((w) => w.feedback === 'offline').every((w) => w.human === 'offline');
ok(offOk, 'offline 反馈 ↔ 人工「线下已协商」一一对应');

// 6. 确定性：两次生成完全一致
ok(JSON.stringify(getAuditWaybills()) === JSON.stringify(list), '确定性：两次生成 JSON 完全相等');

// 7. 影像文件真实存在，且槽位覆盖符合 9 槽位模型
const real = list.filter((w) => w.hasImages);
ok(real.length === 2, `真实影像样本 2 单（实际 ${real.length}：${real.map((w) => w.id).join(', ')}）`);
let missingFile = [];
let totalFiles = 0;
for (const w of real) {
  for (const s of [...w.loadSlots, ...w.unloadSlots]) {
    for (const f of s.files) {
      totalFiles += 1;
      const p = join(PUB, w.id, f);
      if (!existsSync(p)) missingFile.push(p);
    }
  }
  for (const v of w.videos) {
    if (!v.file) continue;
    totalFiles += 1;
    const p = join(PUB, w.id, v.file);
    if (!existsSync(p)) missingFile.push(p);
  }
  // 9 槽位齐全性
  const slots = w.loadSlots.filter((s) => !s.kind).map((s) => s.slot);
  const unknown = slots.filter((s) => !SLOT_DEFS.includes(s));
  if (unknown.length) missingFile.push(`${w.id} 未知槽位 ${unknown}`);
}
ok(missingFile.length === 0, `引用影像 ${totalFiles} 个文件全部存在${missingFile.length ? '\n     缺: ' + missingFile.join(', ') : ''}`);

// 8. 209 缺「盖后·后右」、29036 缺盖前四面 —— 与方案走查定案一致
const w209 = list.find((w) => w.id === 'WB20261114007');
const w036 = list.find((w) => w.id === 'WB20261116012');
ok(w209.loadSlots.find((s) => s.slot === '盖后·后右')?.missing === true, '影像样本1 缺「盖后·后右」→ completeness fail → reject');
ok(w209.disposition === 'reject' && w209.human === 'pending', '209 结论 reject 且待人工确认');
const miss036 = w036.loadSlots.filter((s) => s.missing).map((s) => s.slot);
ok(miss036.length === 4 && miss036.every((s) => s.startsWith('盖前')), `29036 缺盖前四面（实际缺 ${miss036.join('/')}）`);
ok(w036.loadSlots.some((s) => s.kind === 'exempt'), '29036 含豁免证据（微信审批截图）');
ok(w036.videos.length === 0 && w036.dimensions.find((d) => d.dim === 'video')?.verdict === 'fail', '29036 无卸货视频 → video fail');

// 9. 图片体积
let bytes = 0;
for (const w of real) {
  for (const s of [...w.loadSlots, ...w.unloadSlots]) for (const f of s.files) bytes += statSync(join(PUB, w.id, f)).size;
  for (const v of w.videos) if (v.file) bytes += statSync(join(PUB, w.id, v.file)).size;
}
console.log(`   影像资产合计 ${(bytes / 1048576).toFixed(2)} MB`);
ok(bytes < 6 * 1048576, '影像资产 < 6MB（原型仓库可接受）');

// 10. 导入路径：运单号/车牌/挂车/批次全部选填（2026-11-27 航哥定），货类不给填
//     对照输入刻意让其余维度全部通过，只动车牌，隔离出车牌一项的影响
const ALL_DIMS = DIM_DEFS.map((d) => d.dim);
const IMPORTANT = DIM_DEFS.filter((d) => d.important).map((d) => d.dim);
const cleanInput = {
  cargo: '未识别', plate: '', trailerPlate: '', batchNo: '',
  dims: ALL_DIMS, importantDims: IMPORTANT,
  requiredSlots: [{ id: 'empty', label: '空车' }, { id: 'plate_front', label: '车头号牌' }, { id: 'mark', label: '唛头' }],
  coveredSlots: ['empty', 'plate_front', 'mark'],
  imageCount: 3, videoCount: 1,
};
const noPlate = synthesizeAudit(cleanInput);
const withPlate = synthesizeAudit({ ...cleanInput, plate: '冀A88888' });
const verdictOf = (r, d) => r.dimensions.find((x) => x.dim === d)?.verdict;

// 新规格（航哥 2026-11-27）：系统没传车牌号也判「一致」，只用 notice 标出「系统未传车牌号」。
// 客户系统没推这个字段不是司机的问题，不该因此驳回；但界面必须让人看出这项没真比对过。
ok(verdictOf(noPlate, 'plate') === 'pass',
  `未填车牌 → 仍判「一致」（实际 ${verdictOf(noPlate, 'plate')}）`);
ok(noPlate.dimensions.find((d) => d.dim === 'plate')?.notice === '系统未传车牌号',
  `未填车牌 → 带「系统未传车牌号」标识（实际「${noPlate.dimensions.find((d) => d.dim === 'plate')?.notice}」）`);
ok(noPlate.disposition === 'pass',
  `未填车牌不再拦通过（实际 ${noPlate.disposition}）`);
ok(verdictOf(withPlate, 'plate') === 'pass' && withPlate.disposition === 'pass',
  `填了车牌且其余项齐全 → 通过（plate=${verdictOf(withPlate, 'plate')}, disposition=${withPlate.disposition}）`);
ok(noPlate.dimensions.find((d) => d.dim === 'plate')?.detail === '车牌号一致',
  `未填车牌的结论正文写「车牌号一致」（实际「${noPlate.dimensions.find((d) => d.dim === 'plate')?.detail}」）`);

// 挂车 / 批次同样：没传也判「一致」+ 标识，不再是「跳过」
ok(verdictOf(noPlate, 'batch') === 'pass' && verdictOf(noPlate, 'trailer') === 'pass',
  `未填批次号/挂车牌 → 两项均判「一致」（实际 ${verdictOf(noPlate, 'batch')}/${verdictOf(noPlate, 'trailer')}）`);
ok(noPlate.dimensions.find((d) => d.dim === 'batch')?.notice === '系统未传批次号'
  && noPlate.dimensions.find((d) => d.dim === 'trailer')?.notice === '系统未传挂车号',
  '两项各自带「系统未传 XX 号」标识');
ok(withPlate.dimensions.find((d) => d.dim === 'plate')?.notice === undefined,
  '填了车牌的单不带标识（标识只用于"其实没比对"的情况）');
ok(synthesizeAudit({ ...cleanInput, plate: '冀A88888', batchNo: 'PC20261127', trailerPlate: '冀A8888挂' }).disposition === 'pass',
  '四项全填 → 通过（选填字段填了只会多比对，不会更严）');
ok(synthesizeAudit({ ...cleanInput, coveredSlots: ['empty'] }).disposition === 'reject',
  '缺必拍节点 → 材料完整性不合格 → 驳回（收敛规则未被本次改动破坏）');

// 11. 显示兜底：导入单不收承运商/件数/重量/装卸货地，留空不能渲染成「 → 」
const blank = { loadPlace: '', unloadPlace: '', pieces: '', weight: '', plate: '', carrier: '' };
ok(routeText(blank) === '未提供', `线路留空显示「未提供」（实际「${routeText(blank)}」）`);
ok(piecesText(blank) === '未提供', `件重留空显示「未提供」（实际「${piecesText(blank)}」）`);
ok(plateText(blank) === '未提供', `车牌留空显示「未提供」（实际「${plateText(blank)}」`);
ok(routeText({ loadPlace: '河北唐山市', unloadPlace: '山东济南市' }) === '河北唐山市 → 山东济南市',
  '线路齐全时仍正常渲染 A → B（接口推送的单不受影响）');
ok(piecesText({ pieces: '320件', weight: '' }) === '320件 · —', '件重只填一半时不显示「未提供」');
ok(list.every((w) => routeText(w) !== '未提供'), '内置 48 单线路字段齐全，兜底文案只可能出现在导入单上');

// 12. DIM_DEFS 必须与规则层同源：标签改一处，内置 48 单的维度标题与「XX存疑 → 转人工复核」摘要一起变
ok(DIM_DEFS.length === DIM_RULES.length, `DIM_DEFS 与 DIM_RULES 同为 ${DIM_RULES.length} 项`);
const drift = DIM_DEFS.filter((d, i) =>
  d.dim !== DIM_RULES[i].dim || d.label !== DIM_RULES[i].label || d.important !== DIM_RULES[i].defaultImportant);
ok(drift.length === 0,
  `DIM_DEFS 逐项派生自 DIM_RULES（dim/label/important 全一致，漂移 ${drift.map((d) => d.dim).join(',') || '无'}）`);
ok(list.every((w) => w.dimensions.every((d) => d.label === DIM_DEFS.find((x) => x.dim === d.dim)?.label)),
  '内置 48 单每条维度的 label 都与统一口径一致（不会出现两套叫法）');

// 13. 篷布口径收窄为「只看有没有盖」后，结论文案不能再承诺露白/松脱（2026-11-27）
const tarpOver = list.flatMap((w) => w.dimensions.filter((d) => d.dim === 'tarp'));
ok(tarpOver.length > 0 && tarpOver.every((d) => !/露白|松脱/.test(d.detail)),
  `内置样本 ${tarpOver.length} 条篷布结论均不含「露白/松脱」（残留：${tarpOver.filter((d) => /露白|松脱/.test(d.detail)).map((d) => d.detail).join('；') || '无'}）`);
const tarpReject = list.filter((w) => w.dimensions.some((d) => d.dim === 'tarp' && d.verdict === 'fail'));
ok(tarpReject.every((w) => w.dimensions.some((d) => d.dim === 'tarp' && /未盖篷布/.test(d.detail))),
  `篷布不合格样本 ${tarpReject.length} 单，判因均为「未盖篷布」而非覆盖不佳`);
const vidOver = list.flatMap((w) => w.dimensions.filter((d) => d.dim === 'video' && d.verdict === 'pass'));
ok(vidOver.every((d) => /抽帧检出车牌号/.test(d.detail)),
  `卸货视频通过样本 ${vidOver.length} 条，文案统一为「抽帧检出车牌号」`);

// 14. 审批豁免证据的判定不影响收敛结论（非重要项，只作放行依据）
ok(verdictOf(withPlate, 'exemption') === 'skipped',
  `材料齐全时判「不适用」（实际 ${verdictOf(withPlate, 'exemption')}）`);
const withExempt = synthesizeAudit({ ...cleanInput, plate: '冀A88888', hasExemptDoc: true });
ok(verdictOf(withExempt, 'exemption') === 'pass' && withExempt.disposition === 'review',
  `检出审批豁免证据 → 转人工审核（实际 ${withExempt.disposition}），系统不自行放行`);
ok(withExempt.evaluation.hasExemption === true, '判定过程记录了「检出线下审批截图」');
ok(withExempt.summary.includes('转人工审核'), `结论文案写明转人工审核（实际「${withExempt.summary.slice(-24)}」）`);

// 三条通过标准的完整覆盖
const allMet = synthesizeAudit({ ...cleanInput, plate: '冀A88888', batchNo: 'PC20261127', trailerPlate: '冀A8888挂' });
ok(allMet.disposition === 'pass' && allMet.evaluation.unmet.length === 0,
  `① 勾选标准全部满足 → 通过（实际 ${allMet.disposition}，未达标 ${allMet.evaluation.unmet.length} 项）`);
const oneMissing = synthesizeAudit({ ...cleanInput, plate: '冀A88888', coveredSlots: ['empty', 'plate_front'] });
ok(oneMissing.disposition === 'reject' && oneMissing.evaluation.unmet.length > 0,
  `② 任一项达不到 → 驳回（实际 ${oneMissing.disposition}，未达标 ${oneMissing.evaluation.unmet.join('/')}）`);
const exemptWithFail = synthesizeAudit({ ...cleanInput, coveredSlots: ['empty'], hasExemptDoc: true });
ok(exemptWithFail.disposition === 'review',
  `③ 既有缺项又有审批截图 → 转人工审核而非驳回（实际 ${exemptWithFail.disposition}），由人判断是否放行`);
ok(synthesizeAudit({ ...cleanInput, plate: '冀A88888' }).evaluation.countedCount > 0
  && synthesizeAudit({ ...cleanInput, plate: '冀A88888', batchNo: '' }).dimensions.find((d) => d.dim === 'batch')?.verdict === 'pass',
  '系统未传批次号 → 该条判「一致」并带标识，不拦通过');
const missNoExempt = synthesizeAudit({ ...cleanInput, plate: '冀A88888', coveredSlots: ['empty'] });
ok(missNoExempt.dimensions.find((d) => d.dim === 'exemption')?.detail === '有缺项，无审批截图',
  `有缺项又没豁免证据时如实说明（实际「${missNoExempt.dimensions.find((d) => d.dim === 'exemption')?.detail}」）`);
ok(missNoExempt.disposition === 'reject',
  `豁免证据本身不改变驳回结论（缺必拍节点仍驳回，实际 ${missNoExempt.disposition}）`);
ok(list.every((w) => w.dimensions.filter((d) => d.dim === 'exemption').every((d) => d.verdict !== 'fail')),
  '内置 48 单的豁免证据项均不为 fail（不会因为"没交审批截图"而扣分）');

// 「与运单一致」缺比对基准时自动废弃（航哥 2026-11-27：导入没录入信息就自动废弃）
const DOC_SLOTS = [...cleanInput.coveredSlots, 'doc_common', 'doc_weight'];
const docNoRef = synthesizeAudit({ ...cleanInput, coveredSlots: DOC_SLOTS });
const docWithRef = synthesizeAudit({ ...cleanInput, plate: '冀A88888', coveredSlots: DOC_SLOTS });
const wbWithRef = synthesizeAudit({ ...cleanInput, plate: '冀A88888', registeredWeight: '38.60 吨', coveredSlots: DOC_SLOTS });
const dimOf = (r, d) => r.dimensions.find((x) => x.dim === d);

ok(verdictOf(docNoRef, 'doc') === 'skipped',
  `检出单据但没录入运单信息 → 单据信息判「不适用」（实际 ${verdictOf(docNoRef, 'doc')}）`);
ok(dimOf(docNoRef, 'doc')?.notice === '导入未录入运单信息',
  `并挂标识说明为什么废弃（实际「${dimOf(docNoRef, 'doc')?.notice}」）`);
// 文案已压到 15 字内：原来写「…无基准可比，本项自动废弃」共 31 字，现在只说「无从比对」，
// 完整原因由 notice 标识承担（「导入未录入运单信息」），两者分工不重复。
ok((dimOf(docNoRef, 'doc')?.detail ?? '').includes('无从比对'),
  `正文明说无从比对（实际「${dimOf(docNoRef, 'doc')?.detail}」）`);
ok(!(dimOf(docNoRef, 'doc')?.detail ?? '').includes('与运单一致'),
  '缺基准时绝不再声称「与运单一致」——那是没有依据的断言');
ok(verdictOf(docWithRef, 'doc') === 'pass' && (dimOf(docWithRef, 'doc')?.detail ?? '').includes('各项一致'),
  `录入了车牌（有基准）→ 正常判定为一致（实际 ${verdictOf(docWithRef, 'doc')} /「${dimOf(docWithRef, 'doc')?.detail}」）`);
ok(!dimOf(docWithRef, 'doc')?.notice, '有基准时不挂废弃标识');

// 地磅同理：导入链路不收登记重量，没基准就废弃
ok(verdictOf(docNoRef, 'weighbridge') === 'skipped'
  && dimOf(docNoRef, 'weighbridge')?.notice === '导入未录入登记重量',
  `检出地磅单但没有登记重量 → 判不适用 + 标识（实际 ${verdictOf(docNoRef, 'weighbridge')} /「${dimOf(docNoRef, 'weighbridge')?.notice}」）`);
ok(verdictOf(wbWithRef, 'weighbridge') === 'pass',
  `带上 registeredWeight（推送单场景）→ 正常判定为一致（实际 ${verdictOf(wbWithRef, 'weighbridge')}）`);

// 废弃 ≠ 不达标：不进分母、不拦通过
ok(!docNoRef.evaluation.unmet.includes('cr_doc') && !docNoRef.evaluation.unmet.includes('cr_weigh'),
  `废弃的两条不计入未达标（实际未达标 ${docNoRef.evaluation.unmet.length} 条：${docNoRef.evaluation.unmet.join(',')}）`);
const countedNoRef = docNoRef.evaluation.countedCount;
const countedWithRef = docWithRef.evaluation.countedCount;
// ⚠️ 一个维度可能挂着多条判定标准（装货「可识别」/ 卸货「可识别」/ 通用「一致」…），
// 所以维度从 skipped 转 pass 时，分母一次增加的是「该维度挂的标准数」而不是 1。
// 写死数字已经在结构变更时错过两次（先按 +1、后按 +3），这里改成从 CRITERIA 现算。
// ⚠️ 只数**当前能开着**的标准：视频识别 / 地磅照片识别暂未上线（notOnline），
// 它们不参与 evaluatePass 的分母。按全量数会算出 weighbridge 挂 3 条、实际只进 1 条。
const critOnDim = (dim: string) => CRITERIA.filter((c) => c.dim === dim && !c.notOnline).length;
ok(countedWithRef - countedNoRef === critOnDim('doc'),
  `有基准时分母 +${critOnDim('doc')}（doc 维度挂 ${critOnDim('doc')} 条标准；${countedNoRef} → ${countedWithRef}），证明 skipped 确实被排除在分母外`);
const wbNoRef = docWithRef.evaluation.countedCount;
ok(wbWithRef.evaluation.countedCount - wbNoRef === critOnDim('weighbridge'),
  `补上登记重量后地磅挂的 ${critOnDim('weighbridge')} 条标准一并进入分母（${wbNoRef} → ${wbWithRef.evaluation.countedCount}）`);
ok(critOnDim('doc') >= 2 && critOnDim('weighbridge') >= 1,
  `doc 挂 ${critOnDim('doc')} 条、weighbridge 挂 ${critOnDim('weighbridge')} 条（地磅识别两侧暂未上线，只剩「重量一致」计入）`);
ok(docNoRef.disposition === 'pass',
  `缺基准不会把整单驳回（实际 ${docNoRef.disposition}）`);

// ============ 照片 AI 识别卡（航哥 2026-11-28：有无/清晰/内容三层 + verify/noNeed/unclassified 三态） ============
import { SAMPLE_INSIGHTS, insightOf, buildImportInsight, INSIGHT_CLS_LABEL, cardRows, cardOcr, CARD_FIELDS, CARD_OCR_REQUIRED, CARD_DESC_MAX, MARK_SUBTYPES, MARK_OUT_OF_SCOPE, INSIGHT_KINDS, INSIGHT_QUALITY, MISS_TEXT, fileVerdictOf, type PhotoInsight } from '../src/views/AgentWork/views/knowledgeBase/photoInsights';
import { passRuleState } from '../src/views/AgentWork/views/knowledgeBase/auditRules';

// 内置两张真实影像单的每个文件都必须有手写识别卡，且表里不许有孤儿条目
const realFiles: string[] = [];
for (const w of list.filter((x) => x.hasImages)) {
  for (const s of [...w.loadSlots, ...w.unloadSlots]) for (const f of s.files) realFiles.push(`${w.id}/${f}`);
  for (const v of w.videos) realFiles.push(`${w.id}/${v.file}`);
}
const missingIns = realFiles.filter((k) => !SAMPLE_INSIGHTS[k]);
ok(missingIns.length === 0, `真实影像 ${realFiles.length} 个文件全部有识别卡（缺 ${missingIns.length}${missingIns.length ? '：' + missingIns.join(',') : ''}）`);
const extraIns = Object.keys(SAMPLE_INSIGHTS).filter((k) => !realFiles.includes(k));
ok(extraIns.length === 0, `识别卡表无孤儿条目（多 ${extraIns.length}${extraIns.length ? '：' + extraIns.join(',') : ''}）`);
// ⚠️ 口径反转（航哥 2026-12-01，v2.5 §07 成因③）：原断言"样本全部参与核验"把一个矛盾锁成了规格——
// 磅单的类型是「地磅照片」，而地磅照片识别**暂未上线**，它不该作为有效证据参与判定。
// 现改为：暂未上线的类型必须判「无需识别 + 非有效材料」，其余仍全部参与核验。
const NOT_ONLINE_KINDS = ['地磅照片', '装卸货视频'];
ok(Object.values(SAMPLE_INSIGHTS).every((i) => (NOT_ONLINE_KINDS.includes(i.kind)
      ? (i.cls !== 'verify' && i.valid === false)
      : i.cls === 'verify')),
  '内置样本：暂未上线的类型（地磅照片 / 视频）判无需识别且 valid=false，其余全部参与核验');
ok(Object.values(SAMPLE_INSIGHTS).every((i) => !!i.kind && !!i.quality && !!i.desc),
  '识别卡三要素（照片类型/清晰度/描述）齐全');
ok(Object.values(SAMPLE_INSIGHTS).every((i) => i.kind.length <= 5),
  '类型定性一律 ≤5 个字（航哥 2026-11-28）');
ok(Object.values(SAMPLE_INSIGHTS).every((i) => i.desc.length <= 20),
  '一句话描述一律 ≤20 个字（航哥 2026-11-28）');
// ⚠️ 口径修正（航哥 2026-12-01）：原来把「地磅照片」也算进必带 OCR 的一类，与 V1.7「地磅不能算 OCR」
// 直接矛盾——等于把 bug 当规格锁住了。改为直接读契约集合 CARD_OCR_REQUIRED（唛头/单据/聊天截图三类），
// 地磅照片的「必须没有 OCR」由下面契约合规组单独断言。
const docKeys = Object.keys(SAMPLE_INSIGHTS).filter((k) => CARD_OCR_REQUIRED.has(SAMPLE_INSIGHTS[k].kind));
ok(docKeys.length >= 5 && docKeys.every((k) => cardRows(SAMPLE_INSIGHTS[k]).some((r) => !r.miss) && (SAMPLE_INSIGHTS[k].ocr?.length ?? 0) >= 2),
  `OCR 必有三类（单据/唛头/聊天截图）识别卡 ${docKeys.length} 张全部带 ≥1 条有值的骨架字段 + OCR 全文（≥2 行）`);
ok(Object.values(SAMPLE_INSIGHTS).filter((i) => i.kind === '车辆照片').every((i) => (i.dims ?? []).some((f) => f.label === '方位')),
  '车牌号、挂车号识别维度全部含「方位」（识别维度对应审核规则识别项）');
ok(Object.values(SAMPLE_INSIGHTS).filter((i) => i.kind === '地磅照片').length >= 1,
  '地磅照片是独立类型，不并进单据（航哥 2026-11-28）');

// 核心字段值来源规则（航哥 2026-11-28）：录入值直接展示；AI 值一致才挂+打 AI 标；AI 值不一致不显示
ok(!Object.values(SAMPLE_INSIGHTS).some((i) => (i.fields ?? []).some((f) => f.src === 'ai' && (f.hit === 'warn' || f.hit === 'bad'))),
  '样本识别卡不存在「AI 补挂且比对不一致 / 存疑」的核心字段值（不一致不显示）');
const w007d = list.find((w) => w.id === 'WB20261114007')!;
// ⚠️ 口径反转（航哥 2026-12-01）：原先把 trailerPlate 置空是为了演示"AI 值不一致就不挂值"，
// 但同一个字段兼作「后台登记值」与「界面展示值」两种语义，导致**登记为空却判"与系统不符"**的自相矛盾
// （本单 summary 一直写着"车尾挂车牌与系统记录不一致"）。v2.5 把两者拆开：
// trailerPlate = 后台登记基准（磅单票面印的 冀A2051挂），AI 识别值放识别卡字段行并带值状态。
ok(w007d.trailerPlate === '冀A2051挂' && w007d.fieldSources?.trailerPlate === undefined,
  `007 登记挂车号 = 冀A2051挂（后台基准；非 AI 补挂故不打标，实际 ${w007d.trailerPlate}）`);
const l04 = insightOf(w007d, 'L04.jpg')!;
const l04Trailer = (l04.fields ?? []).find((f) => f.label === '挂车号');
ok(!!l04Trailer && l04Trailer.hit === 'bad' && !l04Trailer.src,
  `L04 识别卡：挂车号进骨架行并判「不一致」（值 ${l04Trailer?.value} / hit=${l04Trailer?.hit}）；登记值已录入 → 展示比对结果且不打 AI 标`);
ok(w007d.dimensions.find((d) => d.dim === 'trailer')?.verdict === 'fail',
  '007 挂车号一致 = **不合格**（识别值与登记明确不符 → R2 驳回，不是存疑；存疑只留给形近掉位）');
ok(w007d.dimensions.find((d) => d.dim === 'weighbridge')?.detail.includes('单据'),
  '007 重量一致的来源改为**单据毛重**（磅单已判无需识别，不能再当证据）');
const w012d = list.find((w) => w.id === 'WB20261116012')!;
ok(w012d.plate === '苏K92T51' && w012d.fieldSources?.plate === 'ai',
  '012 车牌 AI 识别互比一致 → 挂值 + 打 AI 标');
ok(insightOf(w012d, 'L03.jpg')?.fields?.[0]?.src === 'ai',
  '012 L03 识别卡车牌号带 AI 来源标');
// insightOf 出口兜底：即使数据里混进 ai+warn 行也会被过滤
const fakeW = { ...w007d, id: 'FAKE', insights: { 'x.jpg': { kind: '单据照片', cls: 'verify', quality: 'q', desc: 'd', fields: [{ label: '车牌号', value: '冀A00000', src: 'ai', hit: 'warn' }] } } } as unknown as AuditWaybill;
ok((insightOf(fakeW, 'x.jpg')?.fields ?? []).length === 0, 'insightOf 出口兜底过滤 ai+warn 字段行');

// insightOf 取数优先级：单据自带 → 内置样本表 → 空安全
const w007 = list.find((w) => w.id === 'WB20261114007')!;
ok(insightOf(w007, 'L11.jpg')?.kind === '地磅照片' && insightOf(w007, 'L11.jpg')?.sub === '磅单', 'insightOf 命中内置样本表（地磅照片·磅单）');
ok(insightOf(null, 'x') === null, 'insightOf 空单返回 null 不抛错');

// ============ 识别卡固定字段骨架（航哥 2026-11-28 第五轮：悬停信息统一，行不缺失） ============
const sampleIns = Object.values(SAMPLE_INSIGHTS);
// 「无归类」按 v2.3 §03 **无字段要求**（内容类型走 sub、内容描述走 desc），所以骨架为空是契约要求，不是漏配
ok(sampleIns.filter((i) => i.kind !== '无归类').every((i) => (CARD_FIELDS[i.kind] ?? []).length > 0),
  '样本识别卡除「无归类」外所有类型都有固定字段骨架');
ok(sampleIns.filter((i) => i.kind === '唛头照片').every((i) => (MARK_SUBTYPES as readonly string[]).includes(i.sub ?? '')),
  '唛头子类型全部命中预定义枚举（封闭集合）');
const labels = (rows: { label: string }[], n: number) => rows.slice(0, n).map((r) => r.label).join();
const vehRows = cardRows(SAMPLE_INSIGHTS['WB20261114007/L01.jpg']);
ok(labels(vehRows, 4) === '车牌号,挂车号,方位,是否盖篷布',
  '车牌号、挂车号识别卡前 4 行 = 固定骨架（车牌号/挂车号/方位/是否盖篷布）');
ok(vehRows.some((r) => r.miss && r.value === MISS_TEXT),
  '识别不出的骨架字段保留行并显示「未识别出」');
// 重量从唛头挪到单据（航哥 2026-11-30 晚）：单据骨架 6 行含重量，唛头骨架 2 行不含
const docRows = cardRows(SAMPLE_INSIGHTS['WB20261114007/L12.jpg']);
ok(labels(docRows, 6) === '运单号,车牌号,挂车号,批次号,件数,重量',
  `单据识别卡前 6 行 = 固定骨架（实际 ${labels(docRows, 6)}）`);
ok(docRows.some((r) => r.label === '运单号' && r.miss),
  '单据缺值行显示「未识别出」不消失（运单号样本里没有）');
ok(docRows.some((r) => r.label === '重量' && !r.miss && /38\.60/.test(r.value)),
  `出库单 OCR 里印着毛重 → 重量行有值（实际「${docRows.find((r) => r.label === '重量')?.value}」）`);
// 送货单 OCR 里没有毛重 → 重量行如实显示「未识别出」，不硬编假数据
const sndRows = cardRows(SAMPLE_INSIGHTS['WB20261114007/U01.jpg']);
ok(sndRows.some((r) => r.label === '重量' && r.miss && r.value === MISS_TEXT),
  `送货单没印毛重 → 重量行显示「${sndRows.find((r) => r.label === '重量')?.value}」（演示 miss 态，不造假）`);
const markRows = cardRows(SAMPLE_INSIGHTS['WB20261114007/L10.jpg']);
ok(labels(markRows, 1) === '批次号',
  `唛头识别卡固定骨架只剩批次号一行（实际 ${labels(markRows, 3)}）`);
ok(!markRows.some((r) => r.label === '重量'),
  '唛头卡**不再有**重量行（连兜底行都没有——骨架里已摘除）');
ok((cardOcr(SAMPLE_INSIGHTS['WB20261114007/L10.jpg']) ?? []).some((t) => /净重 250kg/.test(t)),
  '但唛头 OCR 全文里仍保留「净重 250kg/包」——契约就是"唛头上的其余文字不单列字段、全部走 OCR"');
ok(labels(cardRows(SAMPLE_INSIGHTS['WB20261114007/L11.jpg']), 1) === '重量',
  '地磅照片识别卡固定骨架 = 仅重量');
// ⚠️ 消息里原写「其余信息在 OCR 全文里」——V1.7 已把地磅移出 OCR 必有类，样本的 OCR 段也已删除
ok(cardOcr(SAMPLE_INSIGHTS['WB20261114007/L11.jpg']) === null,
  '地磅照片**不返 OCR**（v2.3 §02：仅唛头/单据/聊天截图三类必有），票面毛重只作结构化「重量」字段');
ok(labels(cardRows(SAMPLE_INSIGHTS['WB20261116012/L08.png']), 2) === '审批内容,审批意见',
  // ⚠️ 消息里的行数必须与条件的 slice 数一致——上一轮把条件从 3 改成 2 却漏改消息，
  // 结果断言红了也看不出到底在验几行。
  '聊天截图识别卡前 2 行 = 固定骨架（审批内容 + 审批意见；审批人与时间已按航哥口述规格移除）');
ok(labels(cardRows(SAMPLE_INSIGHTS['WB20261114007/U.mp4']), 3) === '时长,车牌号,挂车号',
  '视频识别卡前 3 行 = 固定骨架（时长/车牌号/挂车号，无连续性，不识别方位/篷布）');
ok(cardOcr({ kind: '单据照片', cls: 'verify', quality: 'q', desc: 'd' } as PhotoInsight)?.[0] === '未识别出可读文字',
  'OCR 必有类型识别不出文字时保留段落显示占位');
ok(sampleIns.filter((i) => CARD_OCR_REQUIRED.has(i.kind)).every((i) => (cardOcr(i) ?? []).length > 0),
  'OCR 必有类型的样本全部带 OCR 段');
// 航哥 2026-11-30 深夜：「地磅不能算 OCR 吧？」→ 地磅照片移出 OCR 必有类，只剩三类。
ok([...CARD_OCR_REQUIRED].sort().join(',') === ['单据照片', '唛头照片', '聊天截图'].sort().join(','),
  `OCR 必有类型 = 唛头 / 单据 / 聊天截图 三类，**不含地磅照片**（实际 ${[...CARD_OCR_REQUIRED].join('、')}）`);
ok(!CARD_OCR_REQUIRED.has('地磅照片'), '地磅照片已移出 OCR 必有类');

// ===== 图级结论 + 重复废弃（v2.5，航哥 2026-12-01：「有没有说某一张图片到底是合格还是不合格」）=====
const l11ins = insightOf(w007d, 'L11.jpg')!;
ok(l11ins.cls === 'noNeed' && l11ins.valid === false && (l11ins.usedBy ?? '').includes('暂未上线'),
  '磅单（地磅照片识别暂未上线）→ 无需识别 + 非有效材料，usedBy 写明具体成因');
ok(fileVerdictOf(l11ins).verdict === '不适用',
  '非有效材料的图级结论 = 不适用（不给它编一个合格/不合格）');
const vL04 = fileVerdictOf(insightOf(w007d, 'L04.jpg'));
ok(vL04.verdict === '不合格' && vL04.issues.some((x) => x.code === 'R2'),
  `L04（挂车号与登记不符）图级结论 = 不合格 + R2（实际 ${vL04.verdict} / ${vL04.issues.map((x) => x.code).join(',')}）`);
const vL10 = fileVerdictOf(insightOf(w007d, 'L10.jpg'));
ok(vL10.verdict === '存疑' && vL10.issues.some((x) => x.code === 'R5'),
  `L10（唛头批号末位形近）图级结论 = 存疑 + R5（实际 ${vL10.verdict}）——形近掉位交人判，不驳回司机`);
const vL02 = fileVerdictOf(insightOf(w007d, 'L02.jpg'));
ok(vL02.verdict === '合格' && vL02.issues.length === 0, 'L02（清晰、车牌一致）图级结论 = 合格且无问题项');
ok(fileVerdictOf(null).verdict === '不适用', '没有返参的文件 → 图级结论「不适用」，不伪造');
// 重复废弃：图级结论直接判不合格 + R3，且文案区分同组/跨组
const dupBase = buildImportInsight({ fileName: '出库单.jpg', slotId: 'doc_common', matched: true, cat: 'load', isVideo: false, plate: '', batchNo: '' });
const vSame = fileVerdictOf({ ...dupBase, dup: 'sameGroup', valid: false });
ok(vSame.verdict === '不合格' && vSame.issues[0].code === 'R3' && vSame.issues[0].text.includes('同组'),
  `同组重复 → 图级不合格 + R3（实际 ${vSame.issues[0].text}）`);
const vCross = fileVerdictOf({ ...dupBase, dup: 'crossGroup', valid: false });
ok(vCross.verdict === '不合格' && vCross.issues[0].text.includes('跨组'),
  `跨组重复 → 文案写明「跨组」（实际 ${vCross.issues[0].text}）`);
// 未检出归因：**没有 attr 就不猜**（演示数据大多没标，正式返参必填）
ok(fileVerdictOf({ kind: '车辆照片', cls: 'verify', quality: '清晰', desc: 'd',
      fields: [{ label: '车牌号', value: MISS_TEXT, hit: 'none', miss: true }] }).verdict === '合格',
  '骨架行未识别出但**未标归因**时不判存疑——没有归因就不猜，避免把每张图都判成异常');
ok(fileVerdictOf({ kind: '车辆照片', cls: 'verify', quality: '清晰', desc: 'd',
      fields: [{ label: '车牌号', value: MISS_TEXT, hit: 'none', miss: true, attr: 'A4' }] }).verdict === '存疑',
  '标了 A4（识别失败）→ 图级存疑 + R5');
ok(fileVerdictOf({ kind: '车辆照片', cls: 'verify', quality: '清晰', desc: 'd',
      fields: [{ label: '车牌号', value: MISS_TEXT, hit: 'none', miss: true, attr: 'A1' }] }).verdict === '合格',
  '标了 A1（画面确无此项）→ 正常，不判异常');
ok(fileVerdictOf({ kind: '车辆照片', cls: 'verify', quality: '模糊', desc: 'd', fields: [] }).verdict === '不合格',
  '清晰度模糊 → 图级不合格 + R4（成像不达标，该图上所有判断都不可信）');
ok(fileVerdictOf({ kind: '车辆照片', cls: 'verify', quality: '远景', desc: 'd', fields: [] }).verdict === '合格',
  '远景属构图受限，**不触发**图级不合格（只影响该图字段的可检出性）');

// ===== 接口返参契约合规（航哥 2026-12-01：「返参里没返的信息都要去掉」）=====
// v2.3 §02 图片级字段只有：id / type / kind / phase / sub / cls / desc / quality / fields / ocr / usedBy
// —— **没有 reason、没有 dims**；quality 是五值封闭枚举；OCR 仅唛头/单据/聊天截图三类必有。
ok(sampleIns.every((i) => (INSIGHT_QUALITY as readonly string[]).includes(i.quality)),
  `全部样本清晰度 ∈ 五值封闭枚举（实际取值 ${[...new Set(sampleIns.map((i) => i.quality))].join(' / ')}）`);
ok(sampleIns.every((i) => !('reason' in i)),
  '样本识别卡不带 reason 字段（v2.3 无此字段，不参与核验的成因写在 usedBy）');
ok(sampleIns.every((i) => ((i.ocr?.length ?? 0) > 0) === CARD_OCR_REQUIRED.has(i.kind)),
  'OCR 段的有无与「三类必有」严格一致（不多不少）');
// cardRows 只出契约骨架行：骨架外的 车斗状态/装载状态/挂车号核验/节点覆盖/场景/系统记录/
// 单据信息/垛位号/签收/合计核对/货物状态/现场/抽帧/截图类型/申请事由/地磅称重 一律不上卡
const extraRows = sampleIns
  .map((i) => ({ kind: i.kind, extra: cardRows(i).map((r) => r.label).filter((l) => !(CARD_FIELDS[i.kind] ?? []).includes(l)) }))
  .filter((x) => x.extra.length > 0);
ok(extraRows.length === 0,
  `识别卡只渲染契约骨架行，无骨架外追加（违规 ${extraRows.length} 类：${extraRows.map((x) => `${x.kind}:${x.extra.join('/')}`).join(' ')}）`);
ok(cardRows({ kind: '无归类', cls: 'unclassified', quality: '清晰', desc: '未检出业务照片类型' } as PhotoInsight).length === 0,
  '无归类识别卡无字段行（骨架为空数组，不是漏配）');
// 没有返参就不许伪造识别卡（原来会造一张 kind:'照片' / quality:'—' / desc=槽位备注 的假卡）
ok(insightOf(w007, 'NOT_EXIST.jpg', { slot: '车头' } as Parameters<typeof insightOf>[2]) === null,
  '文件没有识别返参时 insightOf 返回 null → 卡片走空态「识别明细未随单推送」，不拿槽位备注伪造');

// 导入单生成：三态都要能走到
const unmatched = buildImportInsight({ fileName: 'IMG_2049.jpg', slotId: 'unclassified', matched: false, cat: 'load', isVideo: false, plate: '', batchNo: '' });
// ⚠️ 口径变了（航哥 2026-12-01：返参没返的信息一律不显示）：原来断言「固定两行 内容类型+内容描述 + reason」，
// v2.3 §03 里无归类**无字段要求**、§02 里**没有 reason 字段**——内容类型由 sub 承载、内容描述由 desc 承载、
// 不参与成因由 usedBy 承载。断言跟着反转方向，不是删掉了事。
ok(unmatched.cls === 'unclassified' && unmatched.kind === '无归类' && unmatched.sub === '疑似自拍'
  && cardRows(unmatched).length === 0
  && !(unmatched.fields ?? []).length
  && cardOcr(unmatched) === null
  && unmatched.desc.length <= CARD_DESC_MAX
  && (unmatched.usedBy ?? '').includes('疑似自拍')
  && !('reason' in unmatched),
  `关键词不命中（如自拍）→ 无归类：**无字段行、无 OCR**，内容类型走 sub（${unmatched.sub}）、描述走 desc（≤20 字）、不参与成因走 usedBy`);
// 新规则模型（航哥九次定）：识别项由判定标准派生，关掉依赖 rec_l_doc/rec_l_weigh 的全部标准 → 识别项自动下线
const critBackup = [...passRuleState.offCriteria];
const critsRequiring = (recId: string) => CRITERIA
  .filter((c) => (c.requires ?? []).includes(recId) || (c.requiresAny ?? []).includes(recId))
  .map((c) => c.id);
const docCrits = [...new Set([...critsRequiring('rec_l_doc'), ...critsRequiring('rec_l_weigh')])];
ok(docCrits.length > 0, `单据/地磅识别项由 ${docCrits.length} 条判定标准派生（识别项跟随标准，无独立勾选）`);
docCrits.forEach((id) => { if (!passRuleState.offCriteria.includes(id)) passRuleState.offCriteria.push(id); });
const noNeed = buildImportInsight({ fileName: '磅单-01.jpg', slotId: 'doc_weight', matched: true, cat: 'load', isVideo: false, plate: '冀A88888', batchNo: '' });
// ⚠️ 口径反复过，留痕：11-30 白天航哥定「三态并两态」，规则没让识别但传了的归「无归类」；
// 11-30 深夜**改回三态**（参与核验 / 无需识别 / 无归类）。理由：两态下 noNeed 与 unclassified
// 处理动作不同却长得一样——noNeed 是**规则配置**问题（该提示运营），unclassified 是**上传内容**
// 问题（可提示司机别传无关图），合并后界面只能给一句笼统的「不参与核验」，分不清该找谁。
ok(noNeed.cls === 'noNeed' && (noNeed.usedBy ?? '').includes('未启用') && !!noNeed.kind,
  `提交单据但对应判定标准全部未勾 → **无需识别**（实际 ${noNeed.cls}），成因写在 usedBy 里、保留类型`);
passRuleState.offCriteria.splice(0, passRuleState.offCriteria.length, ...critBackup);
const verify = buildImportInsight({ fileName: '篷布照.jpg', slotId: 'tarp_after_lf', matched: true, cat: 'load', isVideo: false, plate: '', batchNo: '' });
ok(verify.cls === 'verify' && !!verify.usedBy, '命中关键词且识别项启用 → 参与核验并写明核验去向');
const aliased = buildImportInsight({ fileName: '磅单-01.jpg', slotId: 'doc_common', matched: true, semId: 'doc_weight', cat: 'load', isVideo: false, plate: '', batchNo: '' });
// ⚠️ 原来还断言「且带 OCR 全文」——那是 bug 被当成规格锁住了：isDocSlot 把 doc_weight 也算单据，
// 于是地磅照片凭空多出 OCR 段，与 V1.7「地磅不能算 OCR」矛盾。现改为断言**不带** OCR。
ok(aliased.cls === 'verify' && aliased.kind === '地磅照片' && aliased.sub === '磅单' && (aliased.ocr ?? null) === null,
  `磅单别名到随车单据槽后，类型仍报真实定性「地磅照片·磅单」（实际 ${aliased.kind}·${aliased.sub}），且**不带 OCR**（地磅不在三类必有里）`);
const knownButNoSlot = buildImportInsight({ fileName: '绑带.jpg', slotId: 'unclassified', matched: false, semId: 'strap', cat: 'load', isVideo: false, plate: '', batchNo: '' });
ok(knownButNoSlot.cls === 'noNeed' && knownButNoSlot.kind === '车辆照片' && knownButNoSlot.sub === '绑带特写',
  `类型认得出但本单节点范围没有 → **无需识别**（实际 ${knownButNoSlot.cls}），类型与子类型照样如实报出（${knownButNoSlot.kind}·${knownButNoSlot.sub}）`);
const videoIns = buildImportInsight({ fileName: '卸货.mp4', slotId: 'unload_video', matched: true, cat: 'unload', isVideo: true, plate: '', batchNo: '' });
// 视频识别暂未上线（航哥 2026-11-30）→ rec_u_video 未启用 → 导入的视频归「无需识别」。
// 属"规则没让识别但传了"，照常识别内容、不参与核验；三态恢复后不再与「无归类」混为一态。
ok(videoIns.cls === 'noNeed',
  `视频识别未上线时，导入视频归「无需识别」（实际 ${videoIns.cls}）`);
ok(!!videoIns.kind && !!(videoIns.usedBy ?? '') && !('reason' in videoIns),
  `仍如实报出类型，不参与核验的成因写在 usedBy（${videoIns.kind}；「${(videoIns.usedBy ?? '').slice(0, 30)}」）`);
ok(Object.keys(INSIGHT_CLS_LABEL).length === 3
  && JSON.stringify(Object.keys(INSIGHT_CLS_LABEL)) === '["verify","noNeed","unclassified"]',
  `审核范围**三态**：参与核验 / 无需识别 / 无归类（实际 ${JSON.stringify(INSIGHT_CLS_LABEL)}）`);
// 三态必须两两可区分：标签不重复，且 noNeed 与 unclassified 不能共用一个文案
ok(new Set(Object.values(INSIGHT_CLS_LABEL)).size === 3,
  `三态标签互不相同（实际 ${Object.values(INSIGHT_CLS_LABEL).join('/')}）`);
// 完全认不出（自拍/风景）仍归「无归类」，不许被三态恢复带偏
ok(unmatched.cls === 'unclassified',
  `压根认不出类型的（自拍）仍是「无归类」，不是「无需识别」（实际 ${unmatched.cls}）`);

// ===== 内容类型改名 + 毛重口径 守卫（航哥 2026-11-30 深夜）=====
// 改名：单据→单据照片、唛头→唛头照片、卸货视频→装卸货视频。
// ⚠️ 只改 kind 值；审核维度名（DIM_RULES 的「唛头」「单据信息」）与拍摄节点名（槽位「卸货视频」「磅单」）
// 是另外两个轴，**不该**跟着改，所以下面只扫 kind 相关的位置。
ok(INSIGHT_KINDS.length === 8, `内容类型封闭枚举 8 个值（实际 ${INSIGHT_KINDS.length}）`);
ok([...INSIGHT_KINDS].sort().join(',') ===
   ['车辆照片','卸货照片','地磅照片','单据照片','唛头照片','聊天截图','装卸货视频','无归类'].sort().join(','),
   `8 个值就是航哥口述的那 8 个（实际 ${INSIGHT_KINDS.join('、')}）`);
// 枚举与骨架表必须一一对应，否则 kind 改了 CARD_FIELDS 没改 → 识别卡空白（静默失效）
ok(Object.keys(CARD_FIELDS).sort().join(',') === [...INSIGHT_KINDS].sort().join(','),
  `CARD_FIELDS 的键 == INSIGHT_KINDS（差 ${JSON.stringify({
     只在骨架: Object.keys(CARD_FIELDS).filter((k) => !(INSIGHT_KINDS as readonly string[]).includes(k)),
     只在枚举: [...INSIGHT_KINDS].filter((k) => !(k in CARD_FIELDS)) })}）`);
// 旧名不许再作为 kind 出现
for (const [old, now] of [['单据','单据照片'], ['唛头','唛头照片'], ['卸货视频','装卸货视频']] as const) {
  ok(!sampleIns.some((i) => i.kind === old), `样本里没有旧 kind「${old}」（应为「${now}」）`);
  ok(!(old in CARD_FIELDS), `CARD_FIELDS 里没有旧键「${old}」`);
  ok(sampleIns.some((i) => i.kind === now), `样本里有新 kind「${now}」`);
}
// 视频不再有两套叫法（曾经 CARD_FIELDS 同时存在 卸货视频 与 装卸货视频 两个键）
ok(sampleIns.filter((i) => i.kind === '装卸货视频').length > 0, '视频统一叫「装卸货视频」');

// 重量口径：**毛重**（航哥：「就 毛重」）。登记值与识别值必须同源，否则凭空 12% 偏差让规则全废。
const wbIns = sampleIns.find((i) => i.kind === '地磅照片');
const docW = (ins?: { fields?: { label: string; value?: string }[] }) =>
  (ins?.fields ?? []).find((f) => f.label === '重量')?.value ?? '';
ok(/38\.60/.test(String(list[0].weight)) && !/33\.80/.test(String(list[0].weight)),
  `登记重量 = 毛重 38.60 吨（实际「${list[0].weight}」）`);
ok(/毛重 38\.60/.test(docW(wbIns)) && !/净重/.test(docW(wbIns)),
  `地磅识别值 = 毛重 38.60 吨（实际「${docW(wbIns)}」）`);
ok(/毛重 38\.60/.test(docW(SAMPLE_INSIGHTS['WB20261114007/L12.jpg'])),
  `出库单识别值 = 毛重 38.60 吨（实际「${docW(SAMPLE_INSIGHTS['WB20261114007/L12.jpg'])}」）`);
ok((cardOcr(SAMPLE_INSIGHTS['WB20261114007/L12.jpg']) ?? []).some((t) => /毛重：38\.60/.test(t)),
  '出库单 OCR 票面也印毛重（与识别值同源，不打架）');
// 唛头上的「净重 250kg/包」是单件包装规格，**必须保留**，不能被毛重口径顺手改掉
ok((cardOcr(SAMPLE_INSIGHTS['WB20261114007/L10.jpg']) ?? []).some((t) => /净重 250kg/.test(t)),
  '唛头 OCR 仍保留「净重 250kg/包」（单件包装规格，与整车毛重不是一个量纲）');
// 聊天截图骨架 2 行（原审批人/审批意见/审批时间 3 行）
ok(JSON.stringify(CARD_FIELDS['聊天截图']) === '["审批内容","审批意见"]',
  `聊天截图骨架 = 审批内容 + 审批意见（实际 ${JSON.stringify(CARD_FIELDS['聊天截图'])}）`);

// ===== 唛头只看批次号唛（航哥 2026-11-30 深夜裁定 Q4）=====
// 收窄的收益：批次号变成**恒应检出、没有 A1 例外**，返回 null 只能是 A2/A3/A4（都转人工）。
// 不用再靠子类型去区分「品名唛本来没批号（正常）」和「批次号唛没读出来（模型失败）」。
ok(MARK_SUBTYPES.length === 1 && MARK_SUBTYPES[0] === '批次号唛',
  `唛头子类型收窄为单值「批次号唛」（实际 ${JSON.stringify(MARK_SUBTYPES)}）`);
ok([...MARK_OUT_OF_SCOPE].sort().join(',') === ['件重唛','品名唛','标识牌','其他唛头'].sort().join(','),
  `范围外的唛头/标识类型 4 种（实际 ${MARK_OUT_OF_SCOPE.join('、')}）`);
ok(!MARK_SUBTYPES.some((x) => (MARK_OUT_OF_SCOPE as readonly string[]).includes(x)),
  '范围内与范围外两个集合不重叠（同一个子类型不能既在又不在）');
// 唛头槽位导入默认必须是批次号唛：默认值给错会把该判 noNeed 的照片判成 verify
{
  const m = buildImportInsight({ fileName: '唛头.jpg', slotId: 'mark', matched: true, cat: 'load', isVideo: false, plate: '', batchNo: '' });
  ok(m.sub === '批次号唛' && m.cls === 'verify',
    `唛头槽位默认按批次号唛处理并参与核验（实际 sub=${m.sub} cls=${m.cls}）`);
}
// 范围外的唛头 → noNeed（无需识别），照常识别内容但不进判定分母
for (const sub of MARK_OUT_OF_SCOPE) {
  const m = buildImportInsight({ fileName: '唛头.jpg', slotId: 'mark', matched: true, cat: 'load', isVideo: false, plate: '', batchNo: '', markSubtype: sub });
  ok(m.cls === 'noNeed' && m.sub === sub && (m.usedBy ?? '').includes(sub) && !('reason' in m),
    `${sub} → 无需识别（noNeed）且 usedBy 写明子类型（实际 cls=${m.cls}）`);
  ok(!!m.kind && (m.ocr ?? []).length > 0,
    `${sub} 仍照常报类型并做 OCR（不参与核验 ≠ 不识别）`);
}
// 显式传批次号唛 → 参与核验
{
  const m = buildImportInsight({ fileName: '唛头.jpg', slotId: 'mark', matched: true, cat: 'load', isVideo: false, plate: '', batchNo: '72088140095', markSubtype: '批次号唛' });
  ok(m.cls === 'verify', `显式传「批次号唛」→ 参与核验（实际 ${m.cls}）`);
}
// 唛头骨架只有批次号一行（件数、重量都已摘掉）
ok(JSON.stringify(CARD_FIELDS['唛头照片']) === '["批次号"]',
  `唛头骨架只剩批次号一行（实际 ${JSON.stringify(CARD_FIELDS['唛头照片'])}）`);

// ===== 种类 phase：装货 / 卸货（航哥 2026-11-30 深夜新增）=====
// 装卸货对称后同一类型（车辆照片 / 单据…）两侧都会出现，光看 kind 分不清是哪一侧的，
// 必须单独给一个种类维度。内置样本按文件名前缀定（L* 装货 / U* 卸货），导入单取入参 cat。
ok(sampleIns.every((i) => i.phase === 'load' || i.phase === 'unload'),
  `${sampleIns.length} 个内置样本**全部**带 phase（装货/卸货），无遗漏`);
{
  const nLoad = sampleIns.filter((i) => i.phase === 'load').length;
  const nUnload = sampleIns.length - nLoad;
  ok(nLoad === 20 && nUnload === 6, `内置样本 phase 分布：装货 20 / 卸货 6（实际 ${nLoad} / ${nUnload}）`);
  // 卸货侧的文件名前缀必须是 U，装货侧必须是 L —— 防止 phase 与文件实际归属对不上
  const badPhase = Object.entries(SAMPLE_INSIGHTS).filter(([k, i]) => {
    const f = k.split('/')[1];
    return f.startsWith('U') ? i.phase !== 'unload' : i.phase !== 'load';
  }).map(([k]) => k);
  ok(badPhase.length === 0, '每张图的 phase 与其文件名前缀（L 装货 / U 卸货）一致', badPhase.join(','));
}
// 导入链路的 phase 必须跟随入参 cat，装货卸货都要能出
ok(buildImportInsight({ fileName: 'a.jpg', slotId: 'tarp_after_lf', matched: true, cat: 'load', isVideo: false, plate: '', batchNo: '' }).phase === 'load'
  && buildImportInsight({ fileName: 'b.jpg', slotId: 'unload_photo', matched: true, cat: 'unload', isVideo: false, plate: '', batchNo: '' }).phase === 'unload',
  '导入单 phase 跟随入参 cat（load→装货 / unload→卸货）');
// 卸货照片是**独立类型**，不并入车辆照片（航哥 2026-11-30 深夜明确）
ok(!!CARD_FIELDS['卸货照片'] && !!CARD_FIELDS['车辆照片'],
  '「卸货照片」与「车辆照片」是两个独立类型，各有自己的骨架（不合并）');

// 卸货照片骨架已删掉「卸货动作」行（航哥 2026-11-30）：取值从来没有封闭枚举，
// 实际数据是「叉车作业中/接近尾声/已完成」这类自由文本，与规格写的「卸货中/已卸完/货厢开启」两边都对不上。
ok(JSON.stringify(CARD_FIELDS['卸货照片']) === '["车牌号","方位"]',
  `卸货照片骨架 = 车牌号 + 方位（实际 ${JSON.stringify(CARD_FIELDS['卸货照片'])}）`);
ok(!Object.values(CARD_FIELDS).some((f) => (f as string[]).includes('卸货动作')),
  '任何类型的骨架里都不再有「卸货动作」');

// ===== 交叉校验：识别卡骨架必须覆盖审核规则挂载的字段（航哥 2026-11-30 单据重量漂了才发现）=====
// 两套系统分属两个文件、由不同会话维护，各自改就一定会漂。规则挂载是**下限**：
// 卡上可以多返回判定输入（方位/是否盖篷布/时长），但规则挂了哪个字段，卡就必须有那一行。
const CRIT_TO_KIND: Record<string, string[]> = {
  cr_l_vehicle: ['车辆照片'], cr_u_vehicle: ['车辆照片'],
  cr_l_video: ['装卸货视频'], cr_u_video: ['装卸货视频'],
  cr_l_mark: ['唛头照片'], cr_u_mark: ['唛头照片'],
  cr_l_doc: ['单据照片'], cr_u_doc: ['单据照片'],
  cr_l_weigh: ['地磅照片'], cr_u_weigh: ['地磅照片'],
};
const gaps: string[] = [];
for (const [cid, kinds] of Object.entries(CRIT_TO_KIND)) {
  const labels = (CRITERION_MAP[cid]?.fields ?? []).map((f) => FIELD_MAP[f]?.label).filter(Boolean) as string[];
  for (const kind of kinds) {
    const rows = CARD_FIELDS[kind] ?? [];
    labels.filter((l) => !rows.includes(l)).forEach((l) => gaps.push(`${cid}→${kind} 缺「${l}」`));
  }
}
ok(gaps.length === 0, `规则挂载的字段在识别卡骨架里都有对应行（缺口 ${gaps.length}：${gaps.join('；') || '无'}）`);
ok(Object.keys(CRIT_TO_KIND).length === CRITERIA.filter((c) => c.fields?.length).length,
  '带 fields 的判定标准全部纳入了交叉校验（没有漏映射的类型）');


// ===== 回归：删掉「篷布已盖」后，导入单的 tarp 维度不能被误判为"未启用" =====
// ⚠️ 这个 bug 真实存在过，而且当时 651 条断言全绿：auditMockData 里的 dimHasCriterion
// 只认 c.dim，而 tarp 现在由「方位正确、必拍齐全」的 alsoDims 承载 → 导入单的篷布维度被
// 无条件打成 skipped +「未启用该判定标准」，可篷布其实正在被核验。
// 根因是"覆盖判断"在两处各写了一份、删条目时只改了一处。现已共用 dimHasActiveCriterion，
// 下面这组就是防止再次分叉的锁：**必须走 synthesizeAudit**，光测规则层测不出来。
resetPassRule();
const rr = resolveRules('棉花');
const fullInput = {
  coveredSlots: rr.slots.map((s) => s.id),
  requiredSlots: rr.slots.filter((s) => s.required),
  dims: rr.dims.map((d) => d.dim),
  importantDims: rr.dims.filter((d) => d.defaultImportant).map((d) => d.dim),
  imageCount: 12,
  videoCount: 1,
};
const fullRes = synthesizeAudit(fullInput);
const synDimOf = (r, d) => r.dimensions.find((x) => x.dim === d);
ok(!!synDimOf(fullRes, 'tarp'), '导入单包含 tarp 维度');
ok(synDimOf(fullRes, 'tarp').verdict !== 'skipped',
  `材料齐全时篷布维度不是「不适用」（实际 ${synDimOf(fullRes, 'tarp').verdict}）`);
ok(synDimOf(fullRes, 'tarp').detail !== '未启用该判定标准',
  `篷布维度不能被误标「未启用该判定标准」（实际「${synDimOf(fullRes, 'tarp').detail}」）`);
// 关掉两侧方位条后 tarp 才**应该**降为不适用——这才是那条降级逻辑的本意
toggleCriterion('cr_l_position'); toggleCriterion('cr_u_position');
const offRes = synthesizeAudit(fullInput);
ok(synDimOf(offRes, 'tarp').verdict === 'skipped' && synDimOf(offRes, 'tarp').detail === '未启用该判定标准',
  `关掉两侧方位条后 tarp 才降为不适用（alsoDims 传导正确，实际「${synDimOf(offRes, 'tarp').detail}」）`);
ok(synDimOf(offRes, 'completeness').verdict === 'skipped', 'completeness 同步降为不适用');
resetPassRule();

// ===== 「件数一致」在导入链路的表现 =====
// ⚠️ 口径已变（航哥 2026-11-30）：唛头**不再识别件数**，唯一来源是单据。
// 于是这一项从"唛头与单据组内互比（不需要基准）"变成"单据件数 vs 登记件数（**需要基准**）"，
// 处理方式与「重量一致」的 registeredWeight 完全同款：无基准 → skipped + notice，不谎称一致。
ok(!!synDimOf(fullRes, 'pieces'), '导入单包含 pieces 维度');
ok(synDimOf(fullRes, 'pieces').verdict === 'skipped'
  && synDimOf(fullRes, 'pieces').detail === '无登记件数，无从比对'
  && synDimOf(fullRes, 'pieces').notice === '导入未录入件数',
  `有单据但导入未录件数 → 不适用 + 标识（实际 ${synDimOf(fullRes, 'pieces').verdict} /「${synDimOf(fullRes, 'pieces').detail}」/「${synDimOf(fullRes, 'pieces').notice ?? ''}」）`);
// 客户系统推送单能带上登记件数 → 正常判一致
const withPieces = synthesizeAudit({ ...fullInput, pieces: '152 件' });
ok(synDimOf(withPieces, 'pieces').verdict === 'pass' && synDimOf(withPieces, 'pieces').detail === '单据件数与登记一致',
  `带上登记件数 → 判通过（实际 ${synDimOf(withPieces, 'pieces').verdict} /「${synDimOf(withPieces, 'pieces').detail}」）`);
// 没检出单据 → 件数无从比对（不是 fail，也不是假 pass）
const noDoc = synthesizeAudit({
  ...fullInput,
  coveredSlots: fullInput.coveredSlots.filter((s) => !(s.startsWith('doc_') && s !== 'doc_exempt')),
});
ok(synDimOf(noDoc, 'pieces').verdict === 'skipped' && /未检出单据/.test(synDimOf(noDoc, 'pieces').detail),
  `无单据 → 件数不适用（实际「${synDimOf(noDoc, 'pieces').detail}」）`);
// 唛头在不在都不影响件数——它已经不读件数了
const noMark = synthesizeAudit({ ...fullInput, coveredSlots: fullInput.coveredSlots.filter((s) => s !== 'mark'), pieces: '152 件' });
ok(synDimOf(noMark, 'pieces').verdict === 'pass' && synDimOf(noMark, 'pieces').detail === '单据件数与登记一致',
  '没有唛头也照样能判件数（来源只有单据）');
// 任何情况下都不许再说"唛头与单据互比"——那是假话，客户对着照片一看就穿帮
ok(!/唛头/.test([fullRes, withPieces, noDoc, noMark].map((r) => synDimOf(r, 'pieces').detail).join('|')),
  '件数理由里不再出现「唛头」字样');
const noSrc = synthesizeAudit({
  ...fullInput,
  coveredSlots: fullInput.coveredSlots.filter((s) => s !== 'mark' && !(s.startsWith('doc_') && s !== 'doc_exempt')),
});
ok(synDimOf(noSrc, 'pieces').verdict === 'skipped',
  `无唛头无单据 → 件数不适用（实际 ${synDimOf(noSrc, 'pieces').verdict}）`);

// ===== 号牌检出（plateDetect）：2026-11-30 从 plate 拆出的新维度 =====
ok(!!synDimOf(fullRes, 'plateDetect'), '导入单包含 plateDetect 维度');
ok(synDimOf(fullRes, 'plateDetect').verdict === 'pass' && /图检出车牌号/.test(synDimOf(fullRes, 'plateDetect').detail),
  `含车头/车尾照时报"几张图检出号牌"（实际「${synDimOf(fullRes, 'plateDetect').detail}」）`);
const noPlateShot = synthesizeAudit({
  ...fullInput,
  coveredSlots: fullInput.coveredSlots.filter((s) => s !== 'plate_front' && s !== 'plate_rear'),
});
ok(synDimOf(noPlateShot, 'plateDetect').verdict === 'skipped',
  `没有车头车尾照 → 号牌检出判**不适用**而不是无法判定（实际 ${synDimOf(noPlateShot, 'plateDetect').verdict}）`);
ok(synDimOf(noPlateShot, 'completeness').verdict === 'fail',
  '缺车头车尾照由 completeness 判 fail → 驳回（"缺图片"归驳回，不能因为号牌读不到就送人工）');
ok(synDimOf(fullRes, 'plateDetect').label === '号牌检出', '维度标签为「号牌检出」');
// 件数必须真进判定：pieces=fail 要能驳回，否则这一项等于白识别
const piecesEv = evaluationFromDimensions(
  DIM_RULES.map((d) => ({ dim: d.dim, verdict: d.dim === 'pieces' ? 'fail' : (d.dim === 'exemption' ? 'skipped' : 'pass') })),
);
ok(piecesEv.disposition === 'reject' && piecesEv.unmet.includes('cr_pieces'),
  `件数不一致 → 驳回，未达标项指向「件数一致」（实际 ${piecesEv.disposition} / ${piecesEv.unmet.join(',')}）`);
resetPassRule();
ok(list.every((w) => w.status !== 'audited' || w.dimensions.some((d) => d.dim === 'pieces')),
  '内置 48 单每单都有 pieces 维度（含两处硬编码样本）');

console.log(fail === 0 ? '\n🎉 mockData 全部通过' : `\n⚠️ ${fail} 条失败`);
process.exit(fail === 0 ? 0 : 1);
