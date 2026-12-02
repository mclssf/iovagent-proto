// auditStore 交互逻辑断言：筛选 / 选中 / 上下单 / 提交审批 / KPI 联动 / 自动前进 / 撤销
import {
  auditState, auditKpi, auditQueue, selectedWaybill, auditFilterCounts,
  setAuditFilter, selectAuditWaybill, auditFilterCounts, AUDIT_FILTERS, stepAuditWaybill, gotoNextPending,
  submitAuditDecision, resetAuditDecision, abnormalDimCount,
  REASON_MAX, checkGroups, checkLabelOf, conclusionText, displayChecks,
  addImportedWaybillsPending, verdictBasisOf, recogLabel, recogProgress,
  recogStage, RECOG_STAGES, auditState as st2,
} from '../src/views/AgentWork/views/knowledgeBase/auditStore';
import {
  CRITERIA, CRITERION_MAP, DIM_LABEL, DIM_RULES, activeCriterionIds, auditRuleState, isCriterionOn, isDimEnabled,
  resetPassRule, syncDisabledDims, toggleCriterion,
} from '../src/views/AgentWork/views/knowledgeBase/auditRules';
import { DISPOSITION_LABEL } from '../src/views/AgentWork/views/knowledgeBase/auditMockData';

let fail = 0;
const ok = (c, m) => { console.log(`${c ? '✅' : '❌'} ${m}`); if (!c) fail += 1; };

// 1. 初始状态
ok(auditState.waybills.length === 48, `样本池 48 单（${auditState.waybills.length}）`);
// ⚠️ 不要再把这个数写死。它会随 auditMockData 里"图片质量存疑"的注入阈值变动：
// 航哥 2026-11-30 加了质量门槛（质量不全部合格 → 转人工）后，被注入质量存疑的 pass 单
// 会升级为 review 且 human 回到 pending，阈值 0.6→0.85 时这个数从 11 变成 17。
// 改成与原始数据同源校验：既验 KPI 聚合正确，又不会因为造数微调而假失败。
const EXPECT_PENDING = auditState.waybills.filter((w) => w.status === 'audited' && w.human === 'pending').length;
ok(auditKpi.value.pending === EXPECT_PENDING,
  `待人工确认 ${EXPECT_PENDING} 单（KPI 与原始数据同源；实际 ${auditKpi.value.pending}）`);
ok(EXPECT_PENDING > 0 && EXPECT_PENDING < 46, `待确认数在合理区间（${EXPECT_PENDING}，既不是 0 也不是全部）`);

// ✅ 原来这里钉的是"已知不一致"：3 单因批次号/挂车号/方位**存疑**转人工，
// 但面板只列了两个触发条件，按当时口径"存疑 = 未达标"它们本该驳回。
// 航哥 2026-11-30 深夜已裁定：**存疑 / 识别不到 / 无法比对一律转人工**，
// 驳回只留给"缺图片、内容不对/不一致"。口径一改，这 3 单从"矛盾"变成"合规"。
// 断言随之反转：现在要求**每一单 review 都能被三个触发原因之一解释**，一单都不能例外。
const reviews = auditState.waybills.filter((w) => w.status === 'audited' && w.disposition === 'review');
const BADV = ['fail', 'warn', 'undetermined'];
const unexplained = reviews.filter((w) => {
  const ex = w.dimensions.some((d) => d.dim === 'exemption' && d.verdict === 'pass');       // ① 线下审批截图
  const q = w.dimensions.find((d) => d.dim === 'quality');
  const qBad = !!q && BADV.includes(q.verdict);                                            // ② 图片质量
  const hasUncertain = w.dimensions.some((d) => d.verdict === 'warn' || d.verdict === 'undetermined'); // ③ 存疑/无法比对
  return !ex && !qBad && !hasUncertain;
});
ok(reviews.length > 0, `人工审核队列非空（${reviews.length} 单），下面的检查才有意义`);
ok(unexplained.length === 0,
  `每一单转人工都能被三个触发原因之一解释（无法解释的：${unexplained.map((w) => w.id).join(',') || '无'}）`);
// 反向：明确不合格（缺图/不一致/作假）且没有上述三种情况的，必须是驳回，不能溜进人工
const shouldReject = auditState.waybills.filter((w) => {
  if (w.status !== 'audited') return false;
  const ex = w.dimensions.some((d) => d.dim === 'exemption' && d.verdict === 'pass');
  const q = w.dimensions.find((d) => d.dim === 'quality');
  const uncertain = w.dimensions.some((d) => d.verdict === 'warn' || d.verdict === 'undetermined');
  const hardFail = w.dimensions.some((d) => d.verdict === 'fail');
  return !ex && (!q || !BADV.includes(q.verdict)) && !uncertain && hardFail;
});
ok(shouldReject.every((w) => w.disposition === 'reject'),
  `确定的错（缺图/不一致/作假）全部判驳回，不误送人工（${shouldReject.length} 单，异常 ${shouldReject.filter((w) => w.disposition !== 'reject').map((w) => `${w.id}=${w.disposition}`).join(',') || '无'}）`);
// 默认视图 = 全部（航哥 2026-11-27 七次定：筛选只留 全部/AI审核通过/AI审核驳回/需人工审核/待识别 五档）
ok(auditState.filter === 'all', `默认筛选 = 全部（实际 ${auditState.filter}）`);
ok(auditQueue.value.length === 48, `默认队列 48 单 = 样本池全量（${auditQueue.value.length}）`);
ok(auditQueue.value.some((w) => w.status !== 'audited'), '默认队列包含待识别单（不再只列待人工确认）');
// 筛选计数自洽：五档相加不重不漏 = 全部
const C0 = auditFilterCounts.value;
ok(C0.all === 48 && C0.pass + C0.reject + C0.review + C0.queued === C0.all,
  `筛选计数自洽 全部${C0.all} = 通过${C0.pass} + 驳回${C0.reject} + 需人工${C0.review} + 待识别${C0.queued}`);
// 与 KPI 卡同源：三个 AI 结论档的数字必须等于 KPI 里的 passCount / rejectCount / reviewCount
ok(C0.pass === auditKpi.value.passCount && C0.reject === auditKpi.value.rejectCount
  && C0.review === auditKpi.value.reviewCount,
  `筛选计数与 KPI 卡同源（筛选 ${C0.pass}/${C0.reject}/${C0.review} vs KPI ${auditKpi.value.passCount}/${auditKpi.value.rejectCount}/${auditKpi.value.reviewCount}）`);
ok(C0.queued === auditKpi.value.queued, `待识别档 = KPI 的 queued（${C0.queued}）`);
ok(
  selectedWaybill.value?.id === auditQueue.value[0]?.id,
  `未选中时落到默认队列首单（${selectedWaybill.value?.id}）`,
);

// 2. 切「全部」验证跨状态排序：待确认+异常优先，单号倒序
setAuditFilter('all');
ok(auditQueue.value.length === 48, `全部筛选 48 单（${auditQueue.value.length}）`);
const first = auditQueue.value[0];
// 不钉具体运单号：生成样本的 ID 依赖随机流，钉 ID 会让「加一个核验维度」这种无关改动误报失败。
// 钉的是性质——首单必须是待确认的异常单，且同档内按单号倒序。
ok(first.status === 'audited' && first.human === 'pending' && first.disposition !== 'pass',
  `队列首单是「已识别 + 待确认 + 非通过」的异常单（实际 ${first.id} / ${first.status} / ${first.disposition}）`);
ok(selectedWaybill.value?.id === first.id, `未选中时落到队列首单（${selectedWaybill.value?.id}）`);
const rank0 = auditQueue.value.filter((w) => w.status === 'audited' && w.human === 'pending' && w.disposition !== 'pass');
ok(rank0.length > 0 && rank0.every((w, i) => i === 0 || rank0[i - 1].id >= w.id),
  '同为「待确认异常」档内按运单号倒序');
ok(auditQueue.value.some((w) => w.id === 'WB20261116012'),
  '影像样本 WB20261116012 在「全部」队列中（硬编码 ID，不随随机流漂移）');
// 回归锁：样本池 ID 必须稳定。新增核验维度时若又把 rng 消耗量改了，这里会立刻报警。
import { getAuditWaybills } from '../src/views/AgentWork/views/knowledgeBase/auditMockData';
const POOL_IDS = getAuditWaybills().map((w) => w.id);
ok(POOL_IDS.length === 48, `样本池 48 单（实际 ${POOL_IDS.length}）`);
ok(POOL_IDS[0] === 'WB20261114007' && POOL_IDS[1] === 'WB20261116012', '前两单是硬编码影像样本');
const GEN_IDS = POOL_IDS.slice(2);
ok(new Set(GEN_IDS).size === GEN_IDS.length, '生成样本运单号无重复');
ok(GEN_IDS.every((x) => /^WB202611\d{5}$/.test(x)),
  `生成样本运单号格式统一 WB202611+日(2)+序号(3)（异常 ${GEN_IDS.filter((x) => !/^WB202611\d{5}$/.test(x)).slice(0, 4).join(',') || '无'}）`);
console.log('  · 样本池 ID 基线（前 6 单）:', POOL_IDS.slice(0, 6).join(', '));
const ranks = auditQueue.value.map((w) => (w.status === 'queued' ? 3 : w.human === 'pending' && w.disposition !== 'pass' ? 0 : w.human === 'pending' ? 1 : 2));
ok(ranks.every((r, i) => i === 0 || ranks[i - 1] <= r), '队列按「待确认异常 → 待确认 → 已处理 → 排队中」排序');

// 3. 筛选：五档，除「全部」「待识别」外都按 AI 审核结论分
const CNT = auditFilterCounts.value;
ok(JSON.stringify(AUDIT_FILTERS.map((f) => f.id)) === '["all","pass","reject","review","queued"]',
  `筛选档位与顺序正确（实际 ${AUDIT_FILTERS.map((f) => f.id).join(',')}）`);
ok(JSON.stringify(AUDIT_FILTERS.map((f) => f.label)) ===
  '["全部","AI审核通过","AI审核驳回","需人工审核","待识别"]',
  `筛选名称按航哥口径（实际 ${AUDIT_FILTERS.map((f) => f.label).join(' / ')}）`);
ok(CNT.all === 48, `全部 48 单（${CNT.all}）`);
ok(CNT.pass + CNT.reject + CNT.review + CNT.queued === CNT.all,
  `四档相加 = 全部（${CNT.pass}+${CNT.reject}+${CNT.review}+${CNT.queued}=${CNT.all}），不漏不重`);
setAuditFilter('pass');
ok(auditQueue.value.length === CNT.pass
  && auditQueue.value.every((w) => w.status === 'audited' && w.disposition === 'pass'),
  `AI审核通过筛选 ${auditQueue.value.length} 单，全部是 pass`);
setAuditFilter('reject');
ok(auditQueue.value.length === CNT.reject
  && auditQueue.value.every((w) => w.status === 'audited' && w.disposition === 'reject'),
  `AI审核驳回筛选 ${auditQueue.value.length} 单，全部是 reject`);
setAuditFilter('review');
ok(auditQueue.value.length === CNT.review
  && auditQueue.value.every((w) => w.status === 'audited' && w.disposition === 'review'),
  `需人工审核筛选 ${auditQueue.value.length} 单，全部是 review`);
setAuditFilter('queued');
ok(auditQueue.value.length === CNT.queued && auditQueue.value.every((w) => w.status !== 'audited'),
  `待识别筛选 ${auditQueue.value.length} 单，全部还没出结论`);
setAuditFilter('all');
ok(auditQueue.value.length === 48, `切回全部 = 48 单（${auditQueue.value.length}）`);

// 4. 上一单 / 下一单（循环）
selectAuditWaybill(auditQueue.value[0].id);
const id0 = auditState.selectedId;
stepAuditWaybill(1);
const id1 = auditState.selectedId;
ok(id1 !== id0 && id1 === auditQueue.value[1].id, `下一单 → ${id1}`);
stepAuditWaybill(-1);
ok(auditState.selectedId === id0, '上一单回到原单');
selectAuditWaybill(auditQueue.value[auditQueue.value.length - 1].id);
stepAuditWaybill(1);
ok(auditState.selectedId === auditQueue.value[0].id, '末单下一单 → 循环回首单');

// 5. 提交审批：AI 建议驳回 + 判得对 ⇒ 人工驳回，KPI 与红点同步 -1
selectAuditWaybill('WB20261116012');
const before = { ...auditKpi.value };
const w036 = selectedWaybill.value!;
ok(w036.disposition === 'reject' && w036.human === 'pending', '29036 初始：AI 建议驳回 / 待人工确认');
submitAuditDecision('WB20261116012', { decision: 'offline', feedback: 'offline', comment: '业务员已与司机协商一致，缺项按线下流程放行。', auditor: '演示用户' });
const w036b = auditState.waybills.find((w) => w.id === 'WB20261116012')!;
ok(w036b.human === 'offline' && w036b.feedback === 'offline', '29036 提交后 = 线下已协商 + offline 反馈');
ok(!!w036b.auditor && !!w036b.auditedAt, `审批人与时间已落库（${w036b.auditor} / ${w036b.auditedAt}）`);
ok(auditKpi.value.pending === before.pending - 1, `待确认 ${before.pending} → ${auditKpi.value.pending}`);
ok(auditKpi.value.processed === before.processed + 1, `已处理 ${before.processed} → ${auditKpi.value.processed}`);
ok(auditKpi.value.offlineCount === before.offlineCount + 1, `线下已协商计数 +1（${auditKpi.value.offlineCount}）`);
ok(auditKpi.value.total === 48 && auditKpi.value.audited === 46, '总数与已审数不受审批动作影响');
ok(auditKpi.value.abnormal === before.abnormal, '异常单数不因人工放行而改变（AI 结论口径）');

// 6. 自动前进到下一条待确认
selectAuditWaybill('WB20261116012');
const moved = gotoNextPending();
ok(moved && auditState.selectedId !== 'WB20261116012', `提交后自动跳到 ${auditState.selectedId}`);
ok(auditState.waybills.find((w) => w.id === auditState.selectedId)!.human === 'pending', '跳转目标是待确认单');

// 7. 撤销重审 → 回到待确认，KPI 复原
resetAuditDecision('WB20261116012');
const w036c = auditState.waybills.find((w) => w.id === 'WB20261116012')!;
ok(w036c.human === 'pending' && w036c.feedback === '' && !w036c.auditor, '撤销后回到待确认、清空反馈与审批人');
ok(auditKpi.value.pending === before.pending && auditKpi.value.processed === before.processed, 'KPI 复原到审批前');

// 8. 驳回单：判得对 ⇒ 人工驳回
const rej = auditState.waybills.find((w) => w.id === 'WB20261114007')!;
ok(rej.disposition === 'reject' && rej.hasImages && rej.videos.length === 1, '209 = 驳回 + 影像样本 + 1 段卸货视频');
submitAuditDecision('WB20261114007', { decision: 'rejected', feedback: 'correct', comment: '缺盖后·后右照片，通知司机补传。', auditor: '演示用户' });
ok(rej.human === 'rejected' && rej.feedback === 'correct', '209 提交后 = 人工已驳回 + AI 判得对');
resetAuditDecision('WB20261114007');

// 9. 排队中单不可审批
const queued = auditState.waybills.find((w) => w.status === 'queued')!;
ok(queued.dimensions.length === 0, `排队单无维度结果（${queued.dimensions.length}）`);
ok(submitAuditDecision(queued.id, { decision: 'approved', feedback: 'correct', comment: '', auditor: 'x' }) === null, '排队单提交被拒绝（返回 null）');

// 10. 异常维度统计
// 注：这里曾断言「异常维度按 fail → warn → skipped 排序」，该口径已被航哥 2026-11-27 否决
// （「核验结果下面的项的排序要固定，不用不合格的排在上面」），对应的 issueDimensions /
//  sortedDimensions 已从 store 删除。展示顺序一律见下面第 12 节的固定排序断言。
// ⚠️ 口径已从"维度级"改成"条目级"（航哥 2026-11-30：AI识别结果与审核规则逐条镜像）。
// 209 这单的异常在**维度**上是 3 个（completeness fail、batch warn、trailer warn），
// 但 completeness 同时被「装货·方位正确、必拍齐全」和「卸货·方位正确、必拍齐全」两条覆盖，
// 所以**条目**上是 4 项。队列卡的「异常 N 项」数的是下面列出的卡片数，必须等于 4，
// 否则会出现"卡片写异常 3 项、详情列 4 张红卡"的自相矛盾。
ok(abnormalDimCount(rej) === 4,
  `209 异常条目 4 项（装货方位 fail + 卸货方位 fail + 批次 warn + 挂车 warn，实际 ${abnormalDimCount(rej)}）`);
ok(abnormalDimCount(rej) === displayChecks(rej).filter((c) => ['fail', 'warn', 'undetermined'].includes(c.verdict)).length,
  '队列卡异常数 == 详情里异常卡片数（两处同口径，不会互相打脸）');

// 11. 切筛选后选中单不在队列 ⇒ 落回首单
selectAuditWaybill(auditState.waybills.find((w) => w.status === 'audited' && w.disposition !== 'review')!.id);
const beforeSwitch = auditState.selectedId;
setAuditFilter('review');
ok(beforeSwitch !== auditState.selectedId || auditQueue.value.length === 0,
  `原选中单（${beforeSwitch}）不是 review，切到「需人工审核」后被换掉（现 ${auditState.selectedId}）`);
ok(auditQueue.value.some((w) => w.id === auditState.selectedId), '换掉后的选中单确实在当前队列内');
setAuditFilter('all');

// 规则作用范围：调整只对之后进入的运单生效，不回溯已出结论的单（航哥 2026-11-27）
const withMark = auditState.waybills.find((w) => w.dimensions.some((d) => d.dim === 'mark'));
ok(!!withMark, '样本池中存在含「唛头」维度的运单，可用于回溯测试');
const beforeCount = withMark ? withMark.dimensions.length : 0;
// effectiveDimensions 已删（它只是 w.dimensions 的一层包装）；定稿事实直接读 w.dimensions。
const beforeIds = displayChecks(withMark!).map((c) => c.id).join(',');
auditRuleState.disabledDims = ['mark'];
ok(withMark!.dimensions.some((d) => d.dim === 'mark'),
  '取消勾选「唛头」后，已出结论的单仍保留该项——规则不回溯');
ok(withMark!.dimensions.length === beforeCount,
  `该单定稿维度数不变（${beforeCount} 项），不随面板勾选变化`);
ok(displayChecks(withMark!).map((c) => c.id).join(',') === beforeIds,
  '展示条目也不变（航哥 2026-11-30：展示同样不跟随）');
auditRuleState.disabledDims = [];
ok(withMark!.dimensions.length === beforeCount, '该单定稿维度数不受面板勾选影响');
auditRuleState.disabledDims = [];
syncDisabledDims();

// KPI 副标口径：待识别 / 已识别（航哥 2026-11-27 改，不再写「近 7 日推送 · 排队识别」）
ok(auditKpi.value.queued + auditKpi.value.audited === auditKpi.value.total,
  `待识别 ${auditKpi.value.queued} + 已识别 ${auditKpi.value.audited} = 总数 ${auditKpi.value.total}`);
ok(auditKpi.value.processed === auditKpi.value.audited - auditKpi.value.pending,
  `人工已处理 ${auditKpi.value.processed} = 已识别 ${auditKpi.value.audited} - 待人工确认 ${auditKpi.value.pending}`);

// 12. AI识别结果固定排序（航哥 2026-11-27：不用把不合格的排在上面）
// 2026-11-30 起排序基准从「维度库顺序」升级为「审核规则 CRITERIA 顺序」——两者都必须与严重度无关。
const ORDER = CRITERIA.map((c) => c.id);
const wbIssues = auditState.waybills.find((w) => w.id === 'WB20261116012');
if (wbIssues) {
  const disp = displayChecks(wbIssues).map((c) => c.id);
  // 对照组在测试里自算：store 里已经没有「按严重度排序」的函数了（那个口径被否决后连函数一起删掉，
  // 免得后人误接回界面）。这里只作为反证——固定顺序必须与严重度排序不同。
  const SEV: Record<string, number> = { fail: 0, warn: 1, undetermined: 2, skipped: 3, pass: 4 };
  const bySeverity = [...wbIssues.dimensions]
    .sort((a, b) => (SEV[a.verdict] ?? 9) - (SEV[b.verdict] ?? 9))
    .map((d) => d.dim);
  ok(JSON.stringify(disp) === JSON.stringify(ORDER.filter((d) => disp.includes(d))),
    `核验结果严格按维度库顺序排列（实际 ${disp.join(' → ')}）`);
  ok(JSON.stringify(disp) !== JSON.stringify(bySeverity),
    '固定顺序确实不同于「按严重度排序」——不合格项不再被顶到最前');
  const sameLen = displayChecks(wbIssues).length === CRITERIA.filter((c) => isCriterionOn(c.id)).length;
  ok(sameLen, '固定排序不丢项、不增项（== 当前生效条目数）');
  ok(disp.indexOf('cr_l_mark') > disp.indexOf('cr_l_position'),
    `不合格项留在原位而不是排到最前（方位=${disp.indexOf('cr_l_position')}, 唛头=${disp.indexOf('cr_l_mark')}）`);
}
// 每一单都按同一顺序展示，客户对着看不用每次重新找
ok(auditState.waybills.filter((w) => w.status === 'audited').every((w) => {
  const d = displayChecks(w).map((x) => x.id);
  return d.every((id, i) => i === 0 || ORDER.indexOf(d[i - 1]) < ORDER.indexOf(id));
}), '全部已审单的 AI识别结果都是 CRITERIA 升序');

// 13. 识别中动态流程（航哥 2026-11-27：导入后不会立刻出结论）
ok(RECOG_STAGES.length === 5, `识别分 ${RECOG_STAGES.length} 个阶段（实际 ${RECOG_STAGES.length}）`);
ok(recogLabel({ status: 'queued' } as never) === '待识别'
  && recogLabel({ status: 'recognizing' } as never) === '识别中'
  && recogLabel({ status: 'audited' } as never) === '已识别', '三种状态的文案分别是 待识别 / 识别中 / 已识别');

const base = st2.waybills[0];
const fake = { ...base, id: 'WB20269999901', status: 'queued' as const, dimensions: [], disposition: 'pass' as const, summary: '', human: 'pending' as const };
const RESULT = {
  dimensions: [{ dim: 'plate', label: '车牌号', important: true, verdict: 'pass' as const, detail: '车牌号一致', confidence: 96 }],
  disposition: 'review' as const,
  summary: '检出线下审批截图。建议转人工审核。',
};
addImportedWaybillsPending([fake], { [fake.id]: RESULT }, 4);
ok(st2.filter === 'queued', `导入后自动切到「待识别」筛选（实际 ${st2.filter}）`);
ok(st2.selectedId === fake.id, '导入后自动选中这一单，进度立刻可见');
ok(fake.status === 'queued' && fake.dimensions.length === 0, '入队瞬间是「待识别」且还没有结论');
ok(recogProgress(fake.id) === 0, '进度从 0 开始');

await new Promise((r) => setTimeout(r, 12));
ok(fake.status === 'recognizing', `第一拍后进入「识别中」（实际 ${fake.status}）`);
ok(recogProgress(fake.id) > 0 && recogProgress(fake.id) < 100, `进度在跑（${recogProgress(fake.id)}%）`);
ok(RECOG_STAGES.includes(recogStage(fake.id)), `当前阶段文案合法（${recogStage(fake.id)}）`);

await new Promise((r) => setTimeout(r, 80));
ok(fake.status === 'audited', `跑完变「已识别」（实际 ${fake.status}）`);
ok(fake.disposition === 'review' && fake.summary === RESULT.summary, '结论在识别跑完那一刻才落进来');
ok(fake.dimensions.length === 1 && fake.dimensions[0].dim === 'plate', '核验项一并落库');
ok(recogProgress(fake.id) === 0 && recogStage(fake.id) === RECOG_STAGES[0],
  '出结论后进度状态被清掉，不留垃圾');
ok(st2.waybills.filter((w) => w.id === fake.id).length === 1, '识别流程不会把同一单入队两次');
// 收尾：把测试单移出样本池，避免污染后面的断言
st2.waybills = st2.waybills.filter((w) => w.id !== fake.id);
setAuditFilter('all');

// 14. 判定依据：两种来源两种口径（航哥 2026-11-27：详情与审批要能看出结论怎么来的）
const anyW = st2.waybills.find((w) => w.status === 'audited');
ok(!!anyW, '样本池里有已出结论的单');

// (a) 内置样本：没有 evaluation，结论按当时规则定稿，**不回溯重算**
const b1 = verdictBasisOf(anyW);
ok(b1.evaluated === false, '内置样本标记为「非引擎评估」，不伪造第③层计算过程');
ok(b1.disposition === anyW.disposition,
  `内置样本的结论就等于单据存量 disposition（${b1.disposition}），不会与横幅打架`);
ok(b1.countedCount === 0 && b1.metCount === 0, '内置样本不给「参与判定 N 条 / 满足 M 条」这种编造数字');
const badDims = anyW.dimensions.filter((d) => d.verdict === 'fail' || d.verdict === 'warn' || d.verdict === 'undetermined');
ok(b1.items.length === badDims.length,
  `异常项条数与维度里不合格的数量一致（${b1.items.length} vs ${badDims.length}）`);
ok(b1.items.every((x) => !!x.label && !!x.detail && !x.group),
  '内置样本的异常项带维度名与事实文案，不带「装货/一致性」类别标签（那是引擎口径才有的）');
ok(b1.reason.includes(String(badDims.length)) || badDims.length === 0,
  `事实依据里写清异常项数（${b1.reason.slice(0, 40)}）`);

// (b) 导入单：有 evaluation，完整给出第③层过程
const fakeEv = { disposition: 'review' as const, unmet: ['cr_plate'], uncertain: [] as string[], hasExemption: true, hasQualityIssue: false, metCount: 3, countedCount: 4, reason: '检出线下审批截图' };
const withEv = { ...anyW, id: 'WB20269999902', evaluation: fakeEv };
const b2 = verdictBasisOf(withEv);
ok(b2.evaluated === true, '导入单标记为「引擎评估」');
ok(b2.countedCount === 4 && b2.metCount === 3 && b2.items.length === 1,
  `参与判定/满足/未达标直接取自 evaluation（${b2.countedCount}/${b2.metCount}/${b2.items.length}）`);
ok(b2.metCount + b2.items.length === b2.countedCount, '满足数 + 未达标数 = 参与判定数');
ok(b2.hasExemption === true && b2.disposition === 'review', '审批截图与转人工结论一并带出');
ok(b2.items[0].label === '车牌号一致' && b2.items[0].group === '一致性',
  `未达标项解析出标准名与所属类（${b2.items[0].group} · ${b2.items[0].label}）`);

// (c) 全样本扫描：判定依据的结论永远不等于会和横幅矛盾
const contradictions = st2.waybills
  .filter((w) => w.status === 'audited')
  .filter((w) => verdictBasisOf(w).disposition !== w.disposition);
ok(contradictions.length === 0,
  `全部已出结论单的判定依据与存量结论一致（矛盾 ${contradictions.length} 单：${contradictions.map((w) => w.id).join(',') || '无'}）`);

// ===== 结论不回溯 + **展示也不跟随**（航哥 2026-11-30 改口径）=====
// 旧口径（11-28）：结论不回溯，但展示跟随当前勾选——取消一条，已驳回单当场少一张卡。
// 新口径（11-30）：航哥原话「不变，并且展示也不应该跟随」。已出结论的单按**出结论时的快照**展示，
// 规则后来怎么改都不动它。否则同一单今天 21 项、明天 19 项，结论里的编号也会和卡片对不上。
resetPassRule();
const wSnap = st2.waybills.find((w) => w.status === 'audited' && w.dimensions.some((d) => d.dim === 'tarp'));
ok(!!wSnap, `样本池里有含 tarp 维度的已审单（${wSnap?.id}），可用于快照测试`);
// 暂未上线（航哥 2026-11-30）：视频识别、地磅照片识别 装卸货各一条不可选 → 可选 17 条
const NOT_ONLINE_IDS = ['cr_l_video', 'cr_u_video', 'cr_l_weigh', 'cr_u_weigh'];
const ONLINE_IDS = CRITERIA.filter((c) => !c.notOnline).map((c) => c.id);
const ONLINE_N = ONLINE_IDS.length;
const BASE_DISABLED_DIMS = ['video'];
ok(NOT_ONLINE_IDS.every((id) => !ONLINE_IDS.includes(id)) && ONLINE_N === CRITERIA.length - 4,
  `可选条目 ${ONLINE_N} 条（总 ${CRITERIA.length} - 暂未上线 4）`);
ok(Array.isArray(wSnap!.ruleSnapshot) && wSnap!.ruleSnapshot!.length === ONLINE_N,
  `已出结论的内置样本带全量快照（${wSnap?.ruleSnapshot?.length} 条，不含暂未上线项）`);
ok(wSnap!.ruleSnapshot!.join(',') === ONLINE_IDS.join(','),
  '快照内容与顺序 == 默认可选条目的 CRITERIA 顺序');

const snapIds = displayChecks(wSnap!).map((c) => c.id).join(',');
const snapAbn = abnormalDimCount(wSnap!);
const snapConc = conclusionText(wSnap!);
const snapGroups = checkGroups(wSnap!).map((g) => `${g.group}:${g.items.length}`).join(',');

// 一次性关掉 4 条（含会带走 completeness + tarp 的两侧方位条）
toggleCriterion('cr_l_position'); toggleCriterion('cr_u_position');
toggleCriterion('cr_weigh'); toggleCriterion('cr_trailer');
ok(activeCriterionIds().length === ONLINE_N - 4,
  `规则确实少了 4 条（${ONLINE_N} → ${activeCriterionIds().length}），下面的"不变"才有意义`);
ok(displayChecks(wSnap!).map((c) => c.id).join(',') === snapIds,
  '已出结论单的展示条目**一项不变**（不跟随取消勾选）');
ok(abnormalDimCount(wSnap!) === snapAbn, `队列卡「异常 N 项」也不变（仍 ${snapAbn} 项）`);
ok(conclusionText(wSnap!) === snapConc, `结论一字不变：「${snapConc.slice(0, 40)}…」`);
ok(checkGroups(wSnap!).map((g) => `${g.group}:${g.items.length}`).join(',') === snapGroups,
  `四组条数仍是 ${snapGroups}，没有因取消勾选而缩水`);
ok(displayChecks(wSnap!).some((c) => c.id === 'cr_weigh') && displayChecks(wSnap!).some((c) => c.id === 'cr_trailer'),
  '被取消的「重量一致」「挂车号一致」在老单里照样显示');

// 未出结论的单没有快照 → 跟随当前规则（那时展示的是"将会查哪些项"）
const wQueued = st2.waybills.find((w) => w.status !== 'audited');
ok(!!wQueued, `样本池里有待识别单（${wQueued?.id}）`);
ok(!wQueued!.ruleSnapshot, '待识别单没有快照——还没出结论，没什么可定稿的');
const qChecks = displayChecks(wQueued!);
ok(qChecks.length === ONLINE_N - 4,
  `待识别单跟随当前规则：关掉 4 条后剩 ${qChecks.length} 条（已审单仍 ${displayChecks(wSnap!).length} 条）`);
ok(!qChecks.some((c) => ['cr_l_position', 'cr_u_position', 'cr_weigh', 'cr_trailer'].includes(c.id)),
  '这 4 条在待识别单里不显示');
resetPassRule();
ok(displayChecks(wQueued!).length === ONLINE_N, `规则复原后待识别单跟着复原（${ONLINE_N} 条）`);
ok(displayChecks(wSnap!).map((c) => c.id).join(',') === snapIds, '已审单始终没动过');

// locked 两条永远在：取消不掉，快照里也永远有
ok(toggleCriterion('cr_quality').ok === false && toggleCriterion('cr_antifake').ok === false,
  '图片质量合格 / 无作假痕迹 取消不掉');
ok(activeCriterionIds().includes('cr_quality') && activeCriterionIds().includes('cr_antifake'),
  '任何时刻的快照都含这两条 locked 项');
// 父条关闭时子条自动视为关闭——快照不会存进"父条没开但子条在算"的悬空状态
toggleCriterion('cr_l_vehicle');
ok(!isCriterionOn('cr_l_position'), '关掉父条「车牌号、挂车号识别」后，子条「方位正确、必拍齐全」自动视为关闭');
ok(!activeCriterionIds().includes('cr_l_position'), '此时打的快照不会含悬空子条');
toggleCriterion('cr_l_vehicle');
ok(isCriterionOn('cr_l_position'), '父条勾回，子条恢复');
resetPassRule();
ok(JSON.stringify(syncDisabledDims()) === JSON.stringify(BASE_DISABLED_DIMS), '收尾：规则状态已还原（仅 video 因暂未上线保持下线）');

// ===== 「挂车牌号」→「挂车号」改名（航哥 2026-11-28）=====
ok(DIM_LABEL['trailer'] === '挂车号', `维度名改为「挂车号」（实际 ${DIM_LABEL['trailer']}）`);
ok(CRITERION_MAP['cr_trailer']?.label === '挂车号一致',
  `一致性条目改为「挂车号一致」（实际 ${CRITERION_MAP['cr_trailer']?.label}）`);
ok(st2.waybills.every((w) => w.dimensions.every((d) => d.label !== '挂车牌号')),
  '样本数据里不再有「挂车牌号」这个维度名');
const trailerDims = st2.waybills.flatMap((w) => w.dimensions).filter((d) => d.dim === 'trailer');
ok(trailerDims.length > 0 && trailerDims.every((d) => d.label === '挂车号'),
  `所有 trailer 维度的 label 都是「挂车号」（共 ${trailerDims.length} 处）`);


// ===== 父子条目在**待识别单**上的展示联动（已审单有快照，不受规则变更影响）=====
resetPassRule();
const wQ2 = st2.waybills.find((w) => w.status !== 'audited')!;
const idsQ = (w: AuditWaybill) => displayChecks(w).map((c) => c.id);
ok(idsQ(wQ2).includes('cr_l_vehicle') && idsQ(wQ2).includes('cr_l_position'), '默认父条子条都在');
toggleCriterion('cr_l_vehicle');
ok(!idsQ(wQ2).includes('cr_l_vehicle'), '关掉装货「车牌号、挂车号识别」→ 父条不显示');
ok(!idsQ(wQ2).includes('cr_l_position'), '子条「方位正确、必拍齐全」随父条一起下线（不残留悬空子条）');
ok(idsQ(wQ2).includes('cr_u_vehicle') && idsQ(wQ2).includes('cr_u_position'), '卸货侧父子不受影响（两侧独立）');
ok(!checkGroups(wQ2).some((g) => g.group === '装货' && g.items.some((c) => c.id === 'cr_l_position')),
  '分组视图里也不出现');
toggleCriterion('cr_l_vehicle');
ok(idsQ(wQ2).includes('cr_l_position'), '父条勾回后子条恢复显示');
resetPassRule();
ok(JSON.stringify(syncDisabledDims()) === JSON.stringify(BASE_DISABLED_DIMS), '收尾：disabledDims 只剩 video（暂未上线）');


// ===== AI识别结果与审核规则逐条镜像（航哥 2026-11-30 定）=====
resetPassRule();
const wMir = st2.waybills.find((w) => w.id === 'WB20261114007')!;
const checks = displayChecks(wMir);
// 1) 顺序必须与 CRITERIA 完全一致——这是"排序一致"的硬约束
ok(checks.map((c) => c.id).join(',') === ONLINE_IDS.join(','),
  'AI识别结果的条目顺序与审核规则 CRITERIA 顺序逐项一致（暂未上线的不出现）');
ok(checks.length === ONLINE_N, `默认全勾时条目数 = 可选条目数（${checks.length}）`);
ok(!checks.some((c) => NOT_ONLINE_IDS.includes(c.id)), '视频识别 / 地磅照片识别不出现在 AI识别结果里');
// 2) 名字必须与规则条目名一致，且**不加任何前缀**（航哥 2026-11-30：条目已在装货/卸货组标题下，前缀是重复信息）
ok(checks.every((c) => c.label === checkLabelOf(CRITERION_MAP[c.id])),
  '每条的名字都来自规则条目名（不是维度名）');
ok(checks.find((c) => c.id === 'cr_l_vehicle')?.label === '车牌号、挂车号识别'
  && checks.find((c) => c.id === 'cr_u_vehicle')?.label === '车牌号、挂车号识别',
  '装卸货两侧条目名完全一致，**不再带「装货·」「卸货·」前缀**（靠组标题区分）');
ok(checks.every((c) => !c.label.includes('装货·') && !c.label.includes('卸货·')),
  `任何条目名里都不再有组前缀（残留 ${checks.filter((c) => /装货·|卸货·/.test(c.label)).map((c) => c.label).join(',') || '无'}）`);
ok(checks.find((c) => c.id === 'cr_l_exempt')?.label === '聊天截图识别',
  '审批豁免条目已改名「聊天截图识别」');
ok(checks.find((c) => c.id === 'cr_weigh')?.label === '重量一致', '一致性组条目名不变');
ok(!checks.some((c) => ['拍照方位识别', '篷布覆盖', '防作假检测', '图片质量检测', '地磅重量'].includes(c.label)),
  '旧的维度名一个都不再出现（两套叫法已统一）');
// 3) 分组
// 装货 / 卸货各少 2 条（视频识别 + 地磅照片识别暂未上线）：7 → 5
ok(JSON.stringify(checkGroups(wMir).map((g) => `${g.group}:${g.items.length}`)) ===
  '["装货:5","卸货:5","一致性:5","通用:2"]',
  `四组条数 5/5/5/2（实际 ${JSON.stringify(checkGroups(wMir).map((g) => g.group + ':' + g.items.length))}）`);
// 4) 理由 ≤15 字，且全样本全条目都要满足
const longOnes = st2.waybills.flatMap((w) => displayChecks(w)).filter((c) => [...c.reason.replace(/\s+/g, ' ').trim()].length > REASON_MAX);
ok(longOnes.length === 0,
  `全部运单全部条目的理由都 ≤${REASON_MAX} 字（超长 ${longOnes.length} 条：${[...new Set(longOnes.map((c) => c.reason))].slice(0, 3).join(' / ')}）`);
ok(checks.every((c) => c.reason.length > 0), '每条都有理由，不留空');
// 5) 未勾选就不显示——但**只对还没出结论的单生效**（航哥 2026-11-30：已出结论的展示也不跟随）
const mirIds = displayChecks(wMir).map((c) => c.id).join(',');
const wQ3 = st2.waybills.find((w) => w.status !== 'audited')!;
// ⚠️ 原来这里拿 cr_l_video / cr_u_video 验"两侧独立"，视频识别暂未上线后它们恒不显示，
// 验不出东西了。改用唛头照片识别（cr_l_mark / cr_u_mark）——同样装卸货各一条且都可选。
toggleCriterion('cr_weigh'); toggleCriterion('cr_l_mark');
const afterOffChecks = displayChecks(wQ3);
ok(afterOffChecks.length === ONLINE_N - 2, `待识别单：取消 2 条后条目数 -2（实际 ${afterOffChecks.length}）`);
ok(!afterOffChecks.some((c) => c.id === 'cr_weigh'), '「重量一致」未勾选 → 待识别单里不显示');
ok(!afterOffChecks.some((c) => c.id === 'cr_l_mark'), '装货「唛头照片识别」未勾选 → 待识别单里不显示');
ok(afterOffChecks.some((c) => c.id === 'cr_u_mark'), '卸货「唛头照片识别」仍显示（两侧独立）');
ok(!checkGroups(wQ3).some((g) => g.group === '一致性' && g.items.some((c) => c.id === 'cr_weigh')),
  '分组视图里也不出现');
ok(displayChecks(wMir).map((c) => c.id).join(',') === mirIds,
  '同一时刻，已出结论的 wMir 一条都没少（快照生效）');
resetPassRule();
ok(displayChecks(wQ3).length === ONLINE_N, `勾回后待识别单条目数复原（${ONLINE_N}）`);

// ===== 结论固定格式（航哥 2026-11-30 选：单行编号）=====
const txt = conclusionText(wMir);
ok(/^AI审核驳回：① /.test(txt), `驳回结论以「AI审核驳回：① 」开头（实际「${txt}」`);
ok(txt.includes('① 缺盖后·后右照片'), `结论一 = 缺什么照片（实际「${txt}」`);
ok((txt.match(/[①-⑳]/g) ?? []).length === 3,
  `三个真问题就三个编号，不重复（实际 ${(txt.match(/[①-⑳]/g) ?? []).length} 个：${txt}）`);
ok(!/(①[^①②③④⑤]*)\1/.test(txt), '没有相邻重复的同一段文案');
// 装货/卸货读同一维度 → 理由相同 → 结论里必须去重
const dupReasons = displayChecks(wMir)
  .filter((c) => ['fail', 'warn', 'undetermined'].includes(c.verdict)).map((c) => c.reason);
ok(dupReasons.length > new Set(dupReasons).size,
  `条目级确实存在重复理由（${dupReasons.length} 条 → ${new Set(dupReasons).size} 种），所以下面必须去重`);
ok((txt.match(/[①-⑳]/g) ?? []).length === new Set(dupReasons).size,
  '结论条数 = 去重后的异常理由数');
// ⚠️ 上面那条**不足以**证明去重生效：209 有 4 条异常、去重后 3 种，而结论最多列 3 条，
// 于是不去重时前 3 条也正好是 3 个编号，数量巧合相等（变异测试实测：去掉去重，0 条断言变红）。
// 必须直接检查"结论里没有重复条目"，而不是只数编号个数。
// 同样剥掉前缀，只留真正的编号条目
const conclusionItems = txt.split(/[①-⑳]\s*/).map((x) => x.trim()).filter(Boolean).slice(1);
ok(new Set(conclusionItems).size === conclusionItems.length,
  `结论里没有任何重复条目（实际 ${conclusionItems.length} 条 / ${new Set(conclusionItems).size} 种：${conclusionItems.join(' | ')}）`);
// 再造一个异常种类很多的单：验证「不限条数」下依然逐条去重
const manyDup = { ...wMir, dimensions: wMir.dimensions.map((d) =>
  ['completeness', 'tarp', 'batch', 'trailer', 'mark', 'doc'].includes(d.dim) ? { ...d, verdict: 'fail' } : d) };
const manyDupTxt = conclusionText(manyDup as any);
// ⚠️ split 后第 0 个元素是前缀「AI审核驳回：」，不是条目——必须剥掉，否则条数永远多 1
const manyItems = manyDupTxt.split(/[①-⑳]\s*/).map((x) => x.trim()).filter(Boolean).slice(1);
ok(new Set(manyItems).size === manyItems.length, `多异常单的结论同样无重复（${manyItems.length} 条）`);
const distinctBad = new Set(displayChecks(manyDup as any)
  .filter((c) => ['fail', 'warn', 'undetermined'].includes(c.verdict)).map((c) => c.reason)).size;
ok(manyItems.length === distinctBad,
  `不限条数后，列出的条数 == 去重后的异常种类数（列了 ${manyItems.length}，去重后 ${distinctBad}）`);
ok(!/等 \d+ 项/.test(manyDupTxt), '不再有「等 N 项」尾巴');
// 通过 / 转人工
const wPass = st2.waybills.find((w) => w.disposition === 'pass' && w.status === 'audited')!;
ok(/^AI审核通过：\d+ 项标准全部满足$/.test(conclusionText(wPass)),
  `通过结论格式固定（实际「${conclusionText(wPass)}」）`);
ok(!conclusionText(wPass).includes('①'), '通过时不用编号');
const wRev = st2.waybills.find((w) => w.disposition === 'review' && w.status === 'audited')!;
ok(conclusionText(wRev).startsWith('需人工审核：'), `转人工结论前缀正确（实际「${conclusionText(wRev)}」）`);
// 识别中 / 待识别：还没有结论，沿用原 summary，不能套编号格式
const wQueue = st2.waybills.find((w) => w.status !== 'audited');
if (wQueue) ok(conclusionText(wQueue) === wQueue.summary, `未出结论的单沿用原文案（「${conclusionText(wQueue)}」）`);
// 航哥 2026-11-30：结论不限条数——异常有几条就列几条，不再截断成 3 条 +「等 N 项」
const manyBad = { ...wMir, dimensions: wMir.dimensions.map((d) => (['completeness', 'tarp', 'batch', 'trailer', 'mark', 'doc'].includes(d.dim) ? { ...d, verdict: 'fail' } : d)) };
const manyTxt = conclusionText(manyBad as any);
const manyDistinct = new Set(displayChecks(manyBad as any)
  .filter((c) => ['fail', 'warn', 'undetermined'].includes(c.verdict)).map((c) => c.reason)).size;
ok((manyTxt.match(/[①-⑳]/g) ?? []).length === manyDistinct,
  `异常有几条就列几条（去重后 ${manyDistinct} 条，实际列了 ${(manyTxt.match(/[①-⑳]/g) ?? []).length} 条）`);
ok(!/等 \d+ 项/.test(manyTxt), `不再出现「等 N 项」尾巴（实际「${manyTxt.slice(-30)}」）`);
ok(manyDistinct > 3, `这条断言真的有区分力：异常数 ${manyDistinct} > 3，旧的 3 条上限会截断`);
// 前缀用词必须与队列卡、KPI 一致
ok(conclusionText(wMir).startsWith(DISPOSITION_LABEL[wMir.disposition]),
  '结论前缀 == DISPOSITION_LABEL，与队列卡右上角、KPI 卡同一套词');
resetPassRule();
ok(JSON.stringify(syncDisabledDims()) === JSON.stringify(BASE_DISABLED_DIMS), '收尾：规则状态还原（仅 video 下线）');


// ===== 源码级锁：结论文案只能出自 conclusionText，不许再把 w.summary 贴回模板 =====
// w.summary 是旧的自由长句（最长 59 字，还带「建议驳回补传」这类尾巴），已被固定格式取代，
// 但字段本身保留着（未出结论的单还要用它）。字段留着就有人可能再贴回去，格式就破了。
// 所以直接在源码层面钉死：两个展示结论的模板里都不许出现 .summary。
import { readFileSync } from 'node:fs';
const VUE_DIR = 'src/views/AgentWork/views/knowledgeBase';
for (const f of ['WaybillAuditBoard.vue']) {
  const src = readFileSync(`${VUE_DIR}/${f}`, 'utf8');
  const tpl = src.slice(src.indexOf('<template>'));
  ok(!/\w+\.summary/.test(tpl), `${f} 模板不再直接渲染 .summary（结论一律走 conclusionText）`);
  ok(tpl.includes('conclusionText('), `${f} 模板用 conclusionText 渲染结论`);
  // 旧维度名/旧展示函数不许再出现在模板里（两套叫法已统一）
  const stale = ['DIM_LABEL[', 'displayDimensions', 'dimCards'].filter((k) => tpl.includes(k));
  ok(stale.length === 0, `${f} 模板已彻底脱离维度级展示（残留：${stale.join(',') || '无'}）`);
}
// 维度级三函数已删（src 里零调用点，且与快照口径分叉）。钉死不许悄悄加回来——
// 加回来就会出现"同一单，队列卡按快照数、详情按实时规则数"的两套数字。
{
  const storeSrc = readFileSync(`${VUE_DIR}/auditStore.ts`, 'utf8');
  for (const fn of ['displayDimensions', 'passDimensions', 'effectiveDimensions']) {
    ok(!new RegExp(`export function ${fn}\\b`).test(storeSrc), `auditStore 不再导出 ${fn}（维度级死代码已清）`);
  }
  ok(/export function displayChecks\b/.test(storeSrc), 'displayChecks 是唯一的展示入口');
}


// ===== 暂未上线的条目在展示层彻底不出现（航哥 2026-11-30）=====
resetPassRule();
const NO_ON = ['cr_l_video', 'cr_u_video', 'cr_l_weigh', 'cr_u_weigh'];
const anyWNotOnline = st2.waybills.find((w) => w.status === 'audited')!;
ok(displayChecks(anyWNotOnline).every((c) => !NO_ON.includes(c.id)), '已审单的 AI识别结果里没有视频识别 / 地磅照片识别');
ok(!checkGroups(anyWNotOnline).some((g) => g.items.some((c) => NO_ON.includes(c.id))), '分组视图里也没有');
ok(!conclusionText(anyWNotOnline).includes('视频') && !conclusionText(anyWNotOnline).includes('地磅'),
  `结论里不会提到未上线的项（实际「${conclusionText(anyWNotOnline).slice(0, 40)}」）`);
// 双保险：即便某个旧快照里塞了未上线条目的 id，也不许显示
const staleSnap = { ...anyWNotOnline, ruleSnapshot: [...(anyWNotOnline.ruleSnapshot ?? []), ...NO_ON] };
ok(displayChecks(staleSnap as any).every((c) => !NO_ON.includes(c.id)),
  '旧快照里混进未上线条目 id 也不显示（displayChecks 双保险生效）');
ok(displayChecks(staleSnap as any).length === displayChecks(anyWNotOnline).length, '条目数不因脏快照而变多');
// 队列卡异常数同口径
ok(abnormalDimCount(staleSnap as any) === abnormalDimCount(anyWNotOnline), '队列卡「异常 N 项」同样不受脏快照影响');
resetPassRule();

console.log(fail === 0 ? '\n🎉 store 交互逻辑全部通过' : `\n⚠️ ${fail} 条失败`);
process.exit(fail ? 1 : 0);
