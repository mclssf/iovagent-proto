import { allDispatches } from '@/views/Dispatch/dispatchScenarios';
import type { Board, Design } from './model';

const fields = {
  waybillNo: { label: '运单号', category: '必要字段', type: '文本', example: 'DEMO-WB-001', aliases: ['运单编号', '托运单号', 'transportNo'] },
  carrier: { label: '承运商', category: '预设基础字段', type: '文本', example: '示例承运商', aliases: ['承运商名称', '物流公司'] },
  route: { label: '线路', category: '预设基础字段', type: '文本', example: '青岛 → 赤峰', aliases: ['运输线路', '线路名称', '路线'] },
  departedAt: { label: '实际发车时间', category: '预设基础字段', type: '日期时间', example: '2026-10-27 08:30:00', aliases: ['实际发运时间', '实际出发时间', '实际发货时间'] },
  plannedArrivalAt: { label: '计划到达时间', category: '预设基础字段', type: '日期时间', example: '2026-10-28 16:00:00', aliases: ['计划到货时间', '承诺到达时间'] },
  arrivedAt: { label: '实际到达时间', category: '预设基础字段', type: '日期时间', example: '2026-10-28 15:40:00', aliases: ['实际到货时间', '实到时间'] },
} as const;

export type ReportField = keyof typeof fields;
export interface WaybillReviewSample {
  name: string;
  rowCount: number;
  // Retain field coverage for each row shape, without retaining customer cell values.
  coverage: ReportField[][];
  mapped?: ReportField[];
  invalidDates?: ReportField[];
}
export interface ReportMaterials {
  version: number;
  fields: ReportField[];
  metrics: string[];
}
export interface DataReview {
  dueAt?: number;
  simulateUnsupported?: boolean;
  result?: 'unsupported' | 'missing' | 'passed';
  details?: string;
}
const fieldNames = Object.keys(fields) as ReportField[];

export const reviewDemoProjectId = 'P-HX';
export const reviewDemoScenarios = [
  { name: '发货统计演示', status: '校验通过', description: '已有运单字段满足需求，送审后进入待审核。', prompt: '按承运商展示近 7 天发货统计' },
  { name: '到货准点率演示', status: '数据缺失', description: '需要实际到达时间，可用演示样表补齐。', prompt: '按承运商展示近 7 天到货准点率' },
  { name: '轨迹完整率演示', status: '暂不支持', description: '运单无法提供 GPS 轨迹，校验后回到会话编辑。', prompt: '按线路展示近 7 天轨迹完整率' },
] as const;
export const reviewDemoSamples = [
  { id: 'complete', label: '字段齐全', description: '提供合法表头和样例值，重新送审后可通过。' },
  { id: 'missing', label: '缺少字段', description: '少一列报表所需字段，重新送审后仍需补充。' },
  { id: 'invalid', label: '字段内容有误', description: '保留表头，填写无法用于校验的样例值。' },
] as const;
export type ReviewDemoSampleId = typeof reviewDemoSamples[number]['id'];

function projectWaybillFields(projectId: string): ReportField[] {
  // The Haixin fixtures provide dispatch date and route information. They don't provide a
  // complete per-waybill actual arrival field for delivery performance reporting.
  if (projectId !== reviewDemoProjectId) return [];
  const dispatches = allDispatches.filter(dispatch => dispatch.waybills.length);
  const available: ReportField[] = ['waybillNo'];
  if (dispatches.every(dispatch => dispatch.carrier)) available.push('carrier');
  if (dispatches.every(dispatch => dispatch.stops.length > 1)) available.push('route');
  if (dispatches.some(dispatch => dispatch.departedAt)) available.push('departedAt');
  if (dispatches.every(dispatch => dispatch.plannedEnd)) available.push('plannedArrivalAt');
  return available;
}

const arrivalFields: ReportField[] = ['plannedArrivalAt', 'arrivedAt'];
const deliveryReports = /准时|准点|晚到|到货|时效|履约/;
const shipmentReports = /发货|发运|出货|运单(?:量|数|统计)|运输量/;
const traceEvidence = {
  reason: '需要车辆轨迹或监控事件明细，仅凭运单字段无法还原。',
  alternative: '可调整为按线路或承运商统计发运量。',
};
const unsupportedTopics = [
  { match: /轨迹|GPS|定位可信|离线时长|停车时长|偏航/i, ...traceEvidence },
  { match: /偷货|串货|窜货|跨区|风险/, reason: '需要实际车辆轨迹及渠道授权区域，运单上的计划起讫地无法核实跨区流向。', alternative: '可调整为线路或承运商发运统计。' },
  { match: /成本|运费|利润|结算|碳排|油耗|预测/, reason: '当前报表预设缺少该指标及计算口径，需先定义所需数据和指标规则。', alternative: '可先选择发货统计或到货准时率。' },
];

function analyzeBoard(board: Board) {
  const request = [board.name, board.requirement].filter(Boolean).join(' ');
  const recognized = unsupportedTopics.find(topic => topic.match.test(request)) ?? (board.kind === 'risk' ? unsupportedTopics[1] : undefined);
  if (recognized) return { issue: `「${board.name}」${recognized.reason}${recognized.alternative}` };
  if (!deliveryReports.test(request) && !shipmentReports.test(request)) {
    return { issue: `「${board.name}」缺少可核对的自定义指标口径。请明确要统计的数值、计算规则和数据来源，或改用发货统计、到货准时率。` };
  }
  const metrics = board.kind === 'arrival' ? ['到货准时率', '已到货单量', '延迟到货单量'] : ['发货量'];
  const base: ReportField[] = ['waybillNo', ...(board.kind === 'arrival' ? arrivalFields : ['departedAt'] as const)];
  if (board.group === '承运商') base.push('carrier');
  if (board.group === '线路') base.push('route');
  return { metrics, fields: base };
}

export function assessReportData(design: Design, sample: WaybillReviewSample | undefined, version: number, simulateUnsupported = false) {
  const requested = design.boards.map(analyzeBoard);
  const unsupported = simulateUnsupported
    ? [`本次演示模拟「仅用运单统计轨迹完整率」。${traceEvidence.reason}${traceEvidence.alternative}`,
      '本次演示仅影响本次送审结果。可在会话中调整需求，或直接按当前需求重新提交审核。']
    : requested.flatMap(board => board.issue ?? []);
  if (unsupported.length) {
    const heading = simulateUnsupported ? '数据校验失败 · 运单业务暂不支持（演示）' : '数据校验失败，请修改需求。';
    return { result: 'unsupported' as const, details: `${heading}\n${unsupported.join('\n')}\n修改需求时，在会话中发送「将需求改为……」，保存后重新提交审核。` };
  }
  const required = [...new Set(requested.flatMap(board => board.fields ?? []))];
  const metrics = [...new Set(requested.flatMap(board => board.metrics ?? []))];
  const project = projectWaybillFields(design.projectId);
  const candidateFields = (sample?.coverage ?? [])
    .filter(row => row.includes('waybillNo'))
    .map(row => new Set([...project, ...row]));
  const available = [new Set(project), ...candidateFields]
    .sort((a, b) => required.filter(key => b.has(key)).length - required.filter(key => a.has(key)).length)[0]!;
  const missing = required.filter(key => !available.has(key));
  if (missing.length) {
    const list = missing.map(key => {
      const reason = sample?.invalidDates?.includes(key) ? '样表时间格式有误'
        : sample?.mapped?.includes(key) ? '样表缺少可用值'
        : sample?.mapped ? '样表缺少此列' : '';
      return `• ${fields[key].label}（${[reason, fields[key].category, fields[key].type, `示例 ${fields[key].example}`].filter(Boolean).join('，')}）`;
    });
    return { result: 'missing' as const, details: [
      '需要补全运单数据。', `预设指标：${metrics.join('、')}。`,
      ...list,
      ...(sample ? [`已检查「${sample.name}」的 ${sample.rowCount} 行样例。请核对列名、空值、时间格式，确保补充字段与运单号位于同一行。`] : []),
      '请上传包含「运单号」及以上字段的 Excel 或 CSV 运单样表，或在对话中调整报表需求。',
    ].join('\n') };
  }
  const materials: ReportMaterials = { version, fields: required, metrics };
  return { result: 'passed' as const, details: `数据校验通过，已进入待审核。\n预设指标：${metrics.join('、')}。\n已按同一份字段映射生成接口文档和运单导入模板，可在「我的数字人」下载。材料供接入参考，上线前可能更新。`, materials };
}

export function makeReviewDemoSample(design: Design, sampleId: ReviewDemoSampleId) {
  const required = [...new Set(design.boards.flatMap(board => analyzeBoard(board).fields ?? []))];
  const existing = projectWaybillFields(design.projectId);
  const missing = required.filter(key => !existing.includes(key));
  const field = missing.find(key => fields[key].type === '日期时间') ?? missing.find(key => key !== 'waybillNo');
  const columns = required.filter(key => sampleId !== 'missing' || key !== field);
  const invalidValue = field && fields[field].type === '日期时间' ? '无效日期' : '';
  const headline = columns.map(key => fields[key].label);
  const values = columns.map(key => sampleId === 'invalid' && key === (field ?? 'waybillNo') ? invalidValue : fields[key].example);
  const quote = (value: string) => `"${value.replaceAll('"', '""')}"`;
  const csv = [headline, values].map(row => row.map(quote).join(',')).join('\n');
  const label = reviewDemoSamples.find(sample => sample.id === sampleId)!.label;
  return new File([csv], `演示样表－${label}.csv`, { type: 'text/csv' });
}

const cleanHeading = (label: unknown) => String(label ?? '').replace(/[\s\uFEFF]/g, '').toLowerCase();

function validDate(value: unknown) {
  if (value instanceof Date) return Number.isFinite(value.valueOf());
  const text = String(value ?? '').trim().replaceAll('/', '-');
  if (!/^\d{4}-\d{1,2}-\d{1,2}(?:[ T]\d{1,2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:\d{2})?)?$/.test(text)) return false;
  const match = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/)!;
  const [, year, month, day] = match;
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  return date.getUTCMonth() + 1 === Number(month) && date.getUTCDate() === Number(day) && Number.isFinite(Date.parse(text));
}

export async function readWaybillReviewSample(file: File): Promise<WaybillReviewSample> {
  if (!/\.(xlsx?|csv)$/i.test(file.name)) throw Error('请选择 Excel 或 CSV 运单表。');
  if (file.size > 5 * 1024 * 1024) throw Error('请上传 5 MB 以内的运单样表。');
  const { read, utils } = await import('xlsx');
  const workbook = /\.csv$/i.test(file.name)
    ? read(await file.text(), { type: 'string', raw: true, sheetRows: 101 })
    : read(await file.arrayBuffer(), { type: 'array', cellDates: true, sheetRows: 101 });
  const sheet = workbook.Sheets['运单导入'] ?? workbook.Sheets[workbook.SheetNames[0] ?? ''];
  if (!sheet) throw Error('文件中没有可读取的工作表。');
  const [head = [], ...rows] = utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '', blankrows: false });
  if (!rows.length) throw Error('请至少提供一条运单样例。');
  const headings = head.map(cleanHeading);
  const columns = fieldNames.flatMap(key => {
    const names = [key, fields[key].label, ...fields[key].aliases].map(cleanHeading);
    const index = headings.findIndex(label => names.includes(label));
    return index >= 0 ? [{ key, index }] : [];
  });
  if (!columns.some(column => column.key === 'waybillNo')) throw Error('未找到运单号列，请在表头提供「运单号」或「运单编号」。');
  const coverage = new Map<string, ReportField[]>();
  const invalidDates = new Set<ReportField>();
  for (const row of rows) {
    const keys = columns.filter(({ key, index }) => {
      const value = row[index];
      if (!String(value ?? '').trim()) return false;
      if (fields[key].type !== '日期时间' || validDate(value)) return true;
      invalidDates.add(key);
      return false;
    }).map(({ key }) => key);
    coverage.set(keys.join(','), keys);
  }
  return { name: file.name, rowCount: rows.length, coverage: [...coverage.values()],
    mapped: columns.map(column => column.key), invalidDates: [...invalidDates] };
}

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
export const materialNotice = '材料仅供接入参考，上线前可能更新。';

export async function downloadReportMaterial(name: string, materials: ReportMaterials, kind: 'api' | 'template') {
  const title = `${name} · V1.${materials.version - 1}`;
  const filename = `${name.replace(/[\\/:*?"<>|]/g, '_')}-V1.${materials.version - 1}`;
  const mapping = materials.fields.map(key => [key, fields[key].label, fields[key].category,
    fields[key].type, '是（当前报表口径）', fields[key].example]);
  if (kind === 'template') {
    const { utils, writeFile } = await import('xlsx');
    const workbook = utils.book_new();
    const sheet = utils.aoa_to_sheet([materials.fields.map(key => fields[key].label), materials.fields.map(key => fields[key].example)]);
    sheet['!cols'] = materials.fields.map(() => ({ wch: 26 }));
    utils.book_append_sheet(workbook, sheet, '运单导入');
    const guide = utils.aoa_to_sheet([[title], [materialNotice], ['导入前请替换或删除示例行。'],
      ['字段编码', '表头', '字段分类', '类型', '必填', '示例'], ...mapping]);
    guide['!cols'] = [35, 24, 20, 18, 26, 32].map(wch => ({ wch }));
    utils.book_append_sheet(workbook, guide, '填写说明');
    writeFile(workbook, `${filename}-运单导入模板.xlsx`);
    return;
  }
  const sample = JSON.stringify({ waybills: [Object.fromEntries(materials.fields.map(key => [key, fields[key].example]))] }, null, 2);
  const html = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>${escapeHtml(title)} 接口文档</title>
  <style>body{font:16px/1.6 system-ui;margin:36px;color:#20313a}table{border-collapse:collapse}th,td{border:1px solid #c9d5d6;padding:6px 12px;text-align:left}th,pre{background:#eef3f4}pre{padding:14px}</style>
  <h1>运单接入接口文档</h1><p>${escapeHtml(title)}</p><p>${materialNotice} 正式接口地址、鉴权及响应口径待联调确认。</p>
  <h2>关联报表指标</h2><p>${escapeHtml(materials.metrics.join('、'))}</p><h2>字段映射</h2>
  <table><thead><tr><th>编码</th><th>导入表头</th><th>字段分类</th><th>类型</th><th>必填</th><th>示例</th></tr></thead><tbody>
  ${mapping.map(row => `<tr>${row.map(value => `<td>${escapeHtml(value)}</td>`).join('')}</tr>`).join('')}</tbody></table>
  <p>时间使用带日期的项目本地时间。运单号按文本保存，同一客户与来源系统内按运单号去重。</p>
  <h2>建议请求体示例</h2><pre>${escapeHtml(sample)}</pre></html>`;
  const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${filename}-接口文档.html`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
