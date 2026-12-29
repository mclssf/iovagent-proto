import { computed } from 'vue';
import { useAgentOpsStore } from '@/pinia/agentOps';
import type { WechatEmployeeSource } from '@/pinia/dataEmployeeSkills';
import { mailboxSkill } from '@/pinia/projectMailboxes';
import { strokeIconPaths } from './strokeIconPaths';
import { vehiclePredictionSkill } from './vehiclePredictionSkill';
import { phaseSkills } from '@/views/Phase1/catalog';
import { monitorDefinitions } from './dailyTasks';
import { wasteSkills } from './waste/workflows';

type SkillType = 'analysis' | 'capacity' | 'data' | 'logistics' | 'operations';
export type SkillTab = 'all' | SkillType;
type SkillUsage = '付费' | '免费' | '短信费' | '需登录' | '需连接';

export interface ProjectSkill {
  description: string;
  icon: string;
  id: string;
  name: string;
  type: SkillType;
  usage: SkillUsage;
  wechatSource?: WechatEmployeeSource;
}

export const tabs: { id: SkillTab; label: string }[] = [
  { id: 'all', label: '全部' },
  { id: 'data', label: '数据员工' },
  { id: 'logistics', label: '在途专家' },
  { id: 'analysis', label: '经营分析参谋' },
  { id: 'operations', label: '运营助手' },
  { id: 'capacity', label: '运力与货源' },
];

export const skillTypeLabels: Record<SkillType, string> = {
  analysis: '经营分析参谋',
  capacity: '运力与货源',
  data: '数据员工',
  logistics: '在途专家',
  operations: '运营助手',
};

export const defaultSkills: ProjectSkill[] = [
  {id:'history-business-quality',name:'历史业务质量分析专家',type:'analysis',description:'按车辆列表及查询时间分析历史业务质量，在线查看车辆轨迹。',usage:'免费',icon:strokeIconPaths.route},
  ...phaseSkills.map(skill => ({ id: skill.id, name: skill.name, type: 'logistics' as const, description: skill.description, usage: '免费' as const, icon: strokeIconPaths[skill.icon] })),
  { id: vehiclePredictionSkill.id, name: vehiclePredictionSkill.name, type: 'logistics', description: vehiclePredictionSkill.description, usage: '付费', icon: strokeIconPaths.locate },
  ...monitorDefinitions.filter((monitor) => monitor.id !== 'parking').map((monitor): ProjectSkill => ({
    id: monitor.skillId,
    name: monitor.name,
    type: 'logistics',
    description: monitor.description,
    usage: monitor.required ? '免费' : '付费',
    icon: strokeIconPaths[monitor.icon],
  })),
  {
    id: 'jinyu-cement-tms',
    name: '金隅水泥TMS',
    type: 'data',
    description: '连接金隅水泥TMS，读取发运、车辆、承运商与在途状态数据。',
    usage: '需登录',
    icon: strokeIconPaths.zap,
  },
  {
    id: 'zhilian-shunda-tms',
    name: '智链顺达TMS',
    type: 'data',
    description: '连接智链顺达TMS，自动同步运输任务、轨迹状态和异常事件。',
    usage: '需登录',
    icon: strokeIconPaths.zap,
  },
  {
    id: 'jinmailang-logistics',
    name: '今麦郎物流管理',
    type: 'data',
    description: '接入今麦郎物流管理系统，汇总运单、线路和履约过程数据。',
    usage: '需登录',
    icon: strokeIconPaths.file,
  },
  {
    id: 'spreadsheet-waybill',
    name: '表格运单',
    type: 'data',
    description: '通过表格导入运单数据，适合离线对账和批量补录场景。',
    usage: '免费',
    icon: strokeIconPaths.list,
  },
  {
    id: 'tms-sync-employee',
    name: 'TMS同步员工',
    type: 'data',
    description: '连接业务系统，自动同步运单、车辆、司机与在途状态。',
    usage: '需登录',
    icon: strokeIconPaths.zap,
  },
  {
    id: 'huadong-cargo-connector',
    name: '华东货源对接员工',
    type: 'data',
    description: '抓取客户系统待外调货源并映射标准字段，持续监听修改、取消和派车状态。',
    usage: '需登录',
    icon: strokeIconPaths.packageSearch,
  },
  {
    id: 'huadong-dispatch-writeback',
    name: '华东派车回写员工',
    type: 'data',
    description: '将确认合作的司机、车辆和成交信息回写客户系统，完成指派并触发平台下架。',
    usage: '需登录',
    icon: strokeIconPaths.truck,
  },
  {
    id: 'route-risk-expert',
    name: '在途风险专家',
    type: 'logistics',
    description: '结合线路、时效和历史履约表现，识别高优先级在途风险。',
    usage: '付费',
    icon: strokeIconPaths.shield,
  },
  {
    id: 'gps-trace-expert',
    name: '轨迹真实性专家',
    type: 'logistics',
    description: '分析轨迹断点、速度跳变和定位漂移，辅助判断GPS造假风险。',
    usage: '付费',
    icon: strokeIconPaths.map,
  },
  {
    id: 'parking-event-expert',
    name: '异常停车专家',
    type: 'logistics',
    description: '识别服务区、物流园、中转仓等停靠点，区分合理休息和高风险长停。',
    usage: '付费',
    icon: strokeIconPaths.truck,
  },
  {
    id: 'delivery-sla-expert',
    name: '到货时效专家',
    type: 'logistics',
    description: '评估预计到达时间、晚点风险和卸货超时，输出时效处置建议。',
    usage: '付费',
    icon: strokeIconPaths.gauge,
  },
  {
    id: 'logistics-route-planning',
    name: '物流路线规划',
    type: 'logistics',
    description: '结合起讫地、车型、限行和实时路况规划运输路线，输出里程、时效与备选方案。',
    usage: '付费',
    icon: strokeIconPaths.route,
  },
  {
    id: 'vehicle-location-query',
    name: '车辆定位查询',
    type: 'logistics',
    description: '查询车辆最新位置、定位时间、速度和方向，为运单补充实时车辆位置信息。',
    usage: '付费',
    icon: strokeIconPaths.locate,
  },
  {
    id: 'vehicle-trace-query',
    name: '轨迹查询',
    type: 'logistics',
    description: '查询车辆历史行驶轨迹、停靠点和里程，辅助核验线路、在途状态与异常事件。',
    usage: '付费',
    icon: strokeIconPaths.waypoints,
  },
  {
    id: 'waybill-data-completion',
    name: '运单补充',
    type: 'logistics',
    description: '识别运单缺失字段，补充车辆、司机、线路和运输节点等信息，提升运单数据完整性。',
    usage: '付费',
    icon: strokeIconPaths.filePlus,
  },
  {
    id: 'waybill-data-correction',
    name: '运单纠错',
    type: 'logistics',
    description: '校验运单字段与业务规则，发现并修正地址、时间、车辆和状态等异常数据。',
    usage: '付费',
    icon: strokeIconPaths.filePen,
  },
  {
    ...mailboxSkill,
    type: 'operations',
    usage: '需连接',
    icon: strokeIconPaths.messageText,
  },
  {
    id: 'operations-logistics-sheet',
    name: '物流表格',
    type: 'operations',
    description: '自动生成和维护运输台账、异常清单与对账表，支持运营助手处理和结果沉淀。',
    usage: '免费',
    icon: strokeIconPaths.fileSpreadsheet,
  },
  {
    id: 'operations-sms-notification',
    name: '短信通知',
    type: 'operations',
    description: '遇到在途异常可以短信通知货主、司机、物流负责人等。',
    usage: '短信费',
    icon: strokeIconPaths.messageText,
  },
  {
    id: 'operations-logistics-weather',
    name: '物流天气',
    type: 'operations',
    description: '结合线路和车辆实时位置获取沿途天气预警，辅助提前安排绕行、时效与安全处置。',
    usage: '付费',
    icon: strokeIconPaths.cloudSun,
  },
  {
    id: 'operations-license-recognition',
    name: '证照识别',
    type: 'operations',
    description: '识别驾驶证、行驶证、运输证及回单等资料，自动提取字段并校验证照有效性。',
    usage: '付费',
    icon: strokeIconPaths.scanText,
  },
  {
    id: 'operations-wecom-suite',
    name: '企业微信套件',
    type: 'operations',
    description: '连接企业微信，将在途风险、协同待办和处置结果同步到群聊、消息与工作台。',
    usage: '需连接',
    icon: strokeIconPaths.messages,
  },
  {
    id: 'operations-feishu-suite',
    name: '飞书套件',
    type: 'operations',
    description: '连接飞书，将运单异常、协同任务和处置进展同步到消息、群组与多维表格。',
    usage: '需连接',
    icon: strokeIconPaths.panels,
  },
  {
    id: 'operations-dingtalk-suite',
    name: '钉钉套件',
    type: 'operations',
    description: '连接钉钉，将在途预警、审批待办和运营结果推送到群聊与工作通知。',
    usage: '需连接',
    icon: strokeIconPaths.bellRing,
  },
  {
    id: 'capacity-cargo-normalization',
    name: '货源解析',
    type: 'capacity',
    description: '解析 Excel 或连接器采集的货源并映射标准字段，缺失必填项时通过多轮对话补齐。',
    usage: '免费',
    icon: strokeIconPaths.fileSpreadsheet,
  },
  {
    id: 'capacity-cargo-publish',
    name: '货源发布',
    type: 'capacity',
    description: '将标准货源发布到大卡和已配置的满帮账号，并统一处理跨平台修改与下架。',
    usage: '免费',
    icon: strokeIconPaths.speaker,
  },
  {
    id: 'capacity-quote-collection',
    name: '报价抢单',
    type: 'capacity',
    description: '采集大卡与满帮的司机抢单、报价和电话联系反馈，形成统一候选运力列表。',
    usage: '免费',
    icon: strokeIconPaths.receipt,
  },
  {
    id: 'capacity-private-fleet',
    name: '私有运力池',
    type: 'capacity',
    description: '通过 Excel 维护企业熟车，叠加车辆位置、目的地预测和当前装卸状态，支持筛选与定向询价。',
    usage: '付费',
    icon: strokeIconPaths.usersRound,
  },
];

export function useProjectSkills(includeWaste: () => boolean = () => false){
  const agentOpsStore=useAgentOpsStore();
  return computed<ProjectSkill[]>(() => [
  ...(includeWaste() ? wasteSkills.flatMap((s): ProjectSkill[] => {
    const record = agentOpsStore.skills.find(item => item.id === s.id && item.enabled);
    if (!record) return [];
    const type = (Object.keys(skillTypeLabels) as SkillType[]).find(k => skillTypeLabels[k] === record.category);
    return [{ id: record.id, name: record.name, description: record.description, type: type || 'operations', usage: '免费', icon: s.icon }];
  }) : []),
  ...agentOpsStore.visibleDataEmployeeSkills
    .filter((skill) => skill.sourceType === 'wechat' && skill.wechatSource)
    .map((skill): ProjectSkill => ({
      id: skill.id,
      name: skill.name,
      type: 'data',
      description: skill.description,
      usage: '免费',
      icon: strokeIconPaths.messages,
      wechatSource: skill.wechatSource,
    })),
  ...defaultSkills,
]);
}

export function skillAvatarClass(skill: ProjectSkill) {
  if (skill.type === 'data') return 'bg-[#eef6f1] text-emerald-700';
  if (skill.type === 'operations') return 'bg-[#edf6f7] text-cyan-700';
  if (skill.type === 'analysis') return 'bg-amber-50 text-amber-700';
  if (skill.type === 'capacity') return 'bg-[#eef4fb] text-blue-700';
  return 'bg-[#eef2f7] text-slate-700';
}
