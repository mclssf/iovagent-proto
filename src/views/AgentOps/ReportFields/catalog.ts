import { waybillExtensionFields } from '@/views/Dispatch/waybillExtensions';

export const sections = {
  presetBase: '预设基础字段',
  presetCalc: '预设计算字段',
  customBase: '自定义基础字段',
  customCalc: '自定义计算字段',
} as const;

export type DefinitionKind = keyof typeof sections;
export type PresetKind = Extract<DefinitionKind, `preset${string}`>;
export type CustomKind = Extract<DefinitionKind, `custom${string}`>;
export const triggerLabels = { event: '条件触发', schedule: '定时触发', dynamic: '动态计算' } as const;
export type TriggerKind = keyof typeof triggerLabels;
export type RuleLanguage = '自然语言' | 'SQL';
export const presetSqlDialect = 'PostgreSQL 16';

interface NamedDefinition {
  id: string;
  name: string;
  code: string;
  description: string;
}

export interface DefinitionDetails {
  presetBase: { validation: string; ruleSql?: string };
  presetCalc: { trigger: TriggerKind; triggerDetail: string; formula: string; ruleSql?: string };
  customBase: { table: string };
  customCalc: { table: string; formula: string; language: RuleLanguage };
}

export type Definition<K extends DefinitionKind = DefinitionKind> = {
  [Kind in K]: NamedDefinition & { kind: Kind } & DefinitionDetails[Kind];
}[K];
export type PresetDefinition = Definition<PresetKind>;
export type CustomDefinition = Definition<CustomKind>;
export type DefinitionInput = {
  [Kind in DefinitionKind]: Omit<Definition<Kind>, 'id'>;
}[DefinitionKind];

export interface CustomerReportFields {
  enabledFields: string[];
  custom: CustomDefinition[];
}

export const sampleCustomer = { id: 'report-mengniu-demo', cid: 'MN-DEMO', name: '蒙牛物流（演示）' };

const weightRules = '十进制数，单位 kg，值不得小于 0。缺值时保留为空。';
const timeRules = '按 ISO 8601 传入时间与时区偏移，接入时统一时区。';
const extension = waybillExtensionFields;

const defaultPresets: PresetDefinition[] = [
  { id: 'p1', kind: 'presetBase', code: 'carrierCode', name: '承运商', description: '运单归属的承运商，可作为报表维度。', validation: '去除首尾空白，按承运商档案匹配编码。未知编码提示核对。' },
  { id: 'p2', kind: 'presetBase', code: 'shipmentNetKg', name: extension.shipmentNetKg.label, description: '发车货物的净重（不含包装）。', validation: weightRules },
  { id: 'p3', kind: 'presetBase', code: 'deliveryNetKg', name: extension.deliveryNetKg.label, description: '按交货单记录的货物净重。', validation: weightRules },
  { id: 'p4', kind: 'presetBase', code: 'shipmentGrossKg', name: extension.shipmentGrossKg.label, description: '发运货物及包装的总重量，用于累加车次发运毛重。', validation: weightRules },
  { id: 'p5', kind: 'presetBase', code: 'ratedLoadKg', name: extension.ratedLoadKg.label, description: '从车辆档案取值，按考核时点匹配对应车辆。', validation: '十进制数，单位 kg，值必须大于 0。' },
  { id: 'p6', kind: 'presetBase', code: 'estimatedArrival', name: extension.estimatedArrival.label, description: '交货单预计到货时间，用于归属统计日期和计算到货偏差。', validation: timeRules },
  { id: 'p7', kind: 'presetBase', code: 'actualArrival', name: extension.actualArrival.label, description: '实际到货事件时间，按交货单匹配。', validation: timeRules + '同时有实际发车时间时，到货不得早于发车。' },
  { id: 'p8', kind: 'presetBase', code: 'actualDeparture', name: extension.actualDeparture.label, description: '实际发车事件时间，作为发货统计的日期依据。', validation: timeRules },
  { id: 'p9', kind: 'presetBase', code: 'tripNo', name: '车次号', description: '关联同一发运车次的运单和装运单。', validation: '去除首尾空白，保留前导零，按客户来源与车次号关联。' },
  { id: 'p10', kind: 'presetCalc', code: 'arrivalDeviation', name: extension.arrivalDeviation.label, description: '交货单实际到货与预计到货的差值，正数表示晚于预计。', trigger: 'event', triggerDetail: '补录或更正预计到货、实际到货时间后重算。', formula: '（实际到货时间 − 预计到货时间）÷ 60 秒，输出分钟。任一时间缺失时为空。' },
  { id: 'p11', kind: 'presetCalc', code: 'tripGrossKg', name: extension.tripGrossKg.label, description: '按车次汇总已发运装运单的毛重。', trigger: 'schedule', triggerDetail: '演示配置：每日 02:00（Asia/Shanghai）补算前一日发生变更的车次。', formula: '按车次聚合，装运单去重后求和发运毛重。' },
  { id: 'p12', kind: 'presetCalc', code: 'loadUtilization', name: '车次重量利用率', description: '衡量单个车次的实际货量占额定载质量的比例。', trigger: 'dynamic', triggerDetail: '查询车次明细或报表时，用当前有效发运毛重和车辆档案计算。', formula: '车次发运毛重 ÷ 车辆核定载质量。缺值或载质量为零时返回空值。' },
  { id: 'p13', kind: 'presetCalc', code: 'transitMinutes', name: '实际在途时长', description: '计算单据从实际发车到实际到货的时间。', trigger: 'event', triggerDetail: '实际发车或到货事件补录、更正后重算。', formula: '实际到货时间减实际发车时间，输出分钟。未到货时返回空值。' },
];

const validNonnegativeWeight = `CASE
  WHEN "inputValue" IS NULL OR BTRIM("inputValue") = '' THEN TRUE
  WHEN pg_input_is_valid(BTRIM("inputValue"), 'numeric')
    THEN BTRIM("inputValue")::numeric >= 0 AND BTRIM("inputValue")::numeric < 'Infinity'::numeric
  ELSE FALSE
END`;
const initialRuleSql: Record<string, string> = {
  p2: validNonnegativeWeight,
  p3: validNonnegativeWeight,
  p4: validNonnegativeWeight,
  p10: 'EXTRACT(EPOCH FROM ("actualArrival" - "estimatedArrival")) / 60.0',
  p12: '"tripGrossKg"::numeric / NULLIF("ratedLoadKg", 0)',
  p13: 'EXTRACT(EPOCH FROM ("actualArrival" - "actualDeparture")) / 60.0',
};

export const initialPresets = defaultPresets.map(row => initialRuleSql[row.id] ? { ...row, ruleSql: initialRuleSql[row.id] } : row);

export function loadPresetSql(row: PresetDefinition): PresetDefinition {
  if (row.ruleSql !== undefined) return row;
  const baseline = initialPresets.find(item => item.id === row.id && item.kind === row.kind);
  if (!baseline?.ruleSql) return row;
  const rule = (definition: PresetDefinition) => definition.kind === 'presetBase' ? definition.validation : definition.formula;
  return baseline.code === row.code && rule(baseline) === rule(row) ? { ...row, ruleSql: baseline.ruleSql } : row;
}

export function initialCustomerFields(): Record<string, CustomerReportFields> {
  return {
    [sampleCustomer.id]: {
      enabledFields: ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8', 'p9', 'p10', 'p11', 'p12'],
      custom: [
        { id: 'mn1', kind: 'customBase', code: 'orderClass', name: '订单分类', table: 'order_extension', description: '蒙牛业务分组，包括按需、零单、半单、大订单。' },
        { id: 'mn2', kind: 'customBase', code: 'lateArrivalExclusion', name: '晚到剔除原因', table: 'delivery_extension', description: '交货单晚到剔除或责任修正的原因，用于人工复核。' },
        { id: 'mn3', kind: 'customCalc', code: 'fullLoad', name: extension.fullLoad.label, table: 'trip_calculated', description: '以车次为粒度，由客户确认满载阈值。', language: '自然语言', formula: '车次发运毛重 ÷ 车辆核定载质量达到配置阈值时判定满载。原型示例阈值为 80%。' },
        { id: 'mn4', kind: 'customCalc', code: 'isLateDelivery', name: '是否晚到', table: 'delivery_calculated', description: '交货单晚到标识，按蒙牛考核口径判断。', language: '自然语言', formula: '按运输方式比较预计与实际到货，结合已确认的晚到剔除或责任修正生成结果。缺少时间时记为待评价。' },
      ],
    },
    'ent-east': { enabledFields: ['p1', 'p6', 'p7', 'p10'], custom: [] },
  };
}
