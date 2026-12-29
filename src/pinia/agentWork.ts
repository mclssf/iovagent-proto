import {queryCompanyVehicle} from '@/api/companyVehicle';
import {parseVehicleQueryTimes} from '@/views/AgentWork/vehicleQueryTime';
import { historySkillId } from '@/views/AgentWork/historyTypes';
import {useVehicleQueryArchive} from './vehicleQueryArchive';
import { projectOrderConversation } from '@/views/Phase1/orderConversation';
import { useLingdongSync } from './lingdongSync';
import { migrateCapacitySkillIds } from './capacitySkills';
import { usePhase1 } from './phase1';
import { monitoringProject, monitoringOrder } from '@/views/Phase1/presentation';
import { dateText, sessionNames, stateNames, eventNames } from '@/views/Phase1/catalog';
import { restoreMonitoringProjects } from '@/views/Phase1/persistence';
import type {
  AgentConversation,
  AgentResultFile,
  AgentWorkspaceMode,
  CargoQuote,
  ChatMessage,
  DownloadTask,
  Order,
  PageId,
  PrivateCapacity,
  Project,
  ProjectMailbox,
  StandardCargo,
  TimelineEvent,
  TmsSyncCustomer,
} from '@/views/AgentWork/interface';

import { ElMessage } from 'element-plus';
import { defineStore } from 'pinia';

import { cargoQuoteSeedData, cargoSeedData, privateCapacitySeedData } from '@/views/AgentWork/capacityData';
import { extractMcpPrompt, runMcpPrompt } from '@/views/AgentWork/mcpClient';
import { getRiskOrders, summarizeOrders } from '@/views/AgentWork/utils';
import { ensureRequiredMonitorSkills } from '@/views/AgentWork/dailyTasks';
import type { TaskAttachment } from '@/views/AgentWork/dailyTasks';
import { resolveAsyncTool, extractTaskPlates, planWorkbenchExcelTask } from '@/views/AgentWork/ordinaryTasks';
import { excelParsingSkill } from '@/views/AgentWork/ordinaryTaskSkills';
import { useAgentDailyTasks } from './agentDailyTasks';
import { createProjectMailbox, mailboxSkill, persistMailboxProjects, restoreMailboxProjects } from './projectMailboxes';
import { restoreOrdinaryTaskProjects } from './ordinaryTaskPersistence';
import { hasVehiclePredictionIntent, vehiclePredictionSkill } from '@/views/AgentWork/vehiclePredictionSkill';
import { runPredictionDemo, runWaybillAuthenticityDemo, runWaybillTraceVerifierDemo, runStopRiskAnalysisDemo } from '@/views/AgentWork/vehiclePredictionDemo';
import { cleanOutputValue } from '@/views/AgentWork/outputWording';
import { activeConversationContext, conversationBusy, restoreProjectChats } from '@/views/AgentWork/conversationSegments';
import { claimLegacyChats, defaultWorkspaceProject, readWorkspace, saveWorkspace, snapshotMessages, workspaceId, workspaceUser } from '@/views/AgentWork/projectWorkspace';
import shipperMonitorSource from '@/views/AgentWork/shipperMonitorOrders.json';
import { useWaste } from './solidWaste';
import { caseId, sampleTimeline } from '@/views/AgentWork/insight/sample';
import { plantId, periods, dateOf } from '@/views/AgentWork/waste/records';
import { timeline } from '@/views/AgentWork/waste/risk';
import { wasteSkills } from '@/views/AgentWork/waste/workflows';
import { wasteAnswer } from '@/views/AgentWork/waste/answers';
import { useAgentOpsStore } from './agentOps';

const predictionProjectId = 'PSC-PREDICTION';
const shipperScenarioProjects: Project[] = [
  { id: predictionProjectId, name: '真实性装卸货地预测', quickPrompts: ['预测真实装货地和卸货地', '根据客户标签预测装卸货地点', '核对上传运单的装卸货地点'] },
  { id: 'PSC1', name: '运单真实性甄别', quickPrompts: ['核验上传历史运单的运单真实性，检查出厂与完成时车辆是否在对应地点', '根据上传订单明细核验运单真实性，汇总区域事件和位置证据并导出 Excel'] },
  { id: 'PSC2', name: '货主运单监控（司机付费）', quickPrompts: ['监控司机进场与离场时间', '核验车辆是否进入货主场站', '汇总司机进场监控结果'] },
  { id: 'PSC3', name: '异常停靠点风险分析', quickPrompts: ['分析车辆异常停靠风险', '分析公共停车区与生产制造类地点的停靠风险', '汇总异常停靠点风险分析并导出报告'] },
  { id: 'PSC4', name: '货物在途追踪与填报', quickPrompts: ['根据上传表格补充在途运单', '查询运单状态并填写客服表格', '补充车辆位置与预计到达时间'] },
  { id: 'PSC5', name: '经验路线规划与偏航预警', quickPrompts: ['按历史经验规划运输路线', '检查车辆是否偏离计划路线', '分析偏航原因并提出处理建议'] },
  { id: 'PSC6', name: '多源订单归集与录入', quickPrompts: ['汇总多源运单并检查重复记录', '将上传订单整理为标准运单', '校验录单字段与缺失信息'] },
  { id: 'PSC7', name: '回单自动关联审核', quickPrompts: ['将上传回单关联到对应运单', '审核回单完整性与签收信息', '汇总待审核及无法关联的回单'] },
].map(project => ({ status: '已连接', sync: project.id === 'PSC2' ? '附件已导入' : '暂无数据', total: project.id === 'PSC2' ? shipperMonitorSource.length : 0, risk: project.id === 'PSC2' ? Math.max(0, shipperMonitorSource.length - 1) : 0, tmsUrl: '', tmsUser: '', keyword: project.name, statusFilter: '全部', skillIds: ensureRequiredMonitorSkills([vehiclePredictionSkill.id, 'route-risk-expert', 'parking-event-expert']), ...project }));

const shipperMonitorOrders: Order[] = shipperMonitorSource.map((row, index) => ({
  id: row['订单号'], plate: row['车牌号'], driver: '未提供', carrier: row['承运商'] || '未提供',
  factory: row['发货工厂'], route: `${row['发货工厂']} → ${row['收货地址']}`,
  status: index === 0 ? '已完成' : '待复核', risk: index === 0 ? '无风险' : '高风险',
  issue: index === 0 ? '运输节点正常，已完成交付' : '非计划停靠：驶离规定线路后停车45分钟，建议复核',
  source: '附件导入', startTime: row['出厂时间'], updated: row['订单结束时间'],
  eta: index === 0 ? row['订单结束时间'] : '待异常复核',
  sourceFields: Object.entries(row).map(([label, value]) => ({ label, value: value == null ? '未提供' : String(value) })),
}));

const defaultOrdersDateRange = {
  start: '2026-05-09',
  end: '2026-05-16',
};

function formatLocalDate(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function createDefaultRecentWeekDateRange() {
  const endDate = new Date();
  const startDate = new Date(endDate);
  startDate.setDate(endDate.getDate() - 6);
  return { start: formatLocalDate(startDate), end: formatLocalDate(endDate) };
}

function getOrderStartDate(order: Order) {
  return order.startTime.slice(0, 10);
}

const projectsSeed: Project[] = [
  {
    id: 'P001',
    mailbox: createProjectMailbox(),
    name: '华东干线在途监控',
    status: '已连接',
    sync: '2分钟前',
    total: 128,
    risk: 17,
    tmsUrl: 'https://tms.huadong.example.com',
    tmsUser: 'alfred',
    keyword: '华东干线',
    statusFilter: '在途',
    skillIds: [
      'jinyu-cement-tms',
      'huadong-cargo-connector',
      'huadong-dispatch-writeback',
      'route-risk-expert',
      'gps-trace-expert',
      'parking-event-expert',
      'capacity-cargo-normalization',
      'capacity-cargo-publish',
      'capacity-quote-collection',
      'capacity-private-fleet',
      mailboxSkill.id,
    ],
  },
  {
    id: 'P002',
    name: '冷链城配项目',
    status: '授权失效',
    sync: '昨天 23:10',
    total: 64,
    risk: 9,
    tmsUrl: 'https://tms.coldchain.example.com',
    tmsUser: 'cold_ops',
    keyword: '冷链',
    statusFilter: '全部',
    skillIds: ['spreadsheet-waybill', 'route-risk-expert', 'parking-event-expert', 'delivery-sla-expert'],
  },
  {
    id: 'P003',
    name: '西南工厂发运项目',
    status: '已连接',
    sync: '同步中',
    total: 83,
    risk: 6,
    tmsUrl: 'https://tms.southwest.example.com',
    tmsUser: 'sw_factory',
    keyword: '西南工厂',
    statusFilter: '装货中',
    skillIds: ['zhilian-shunda-tms', 'route-risk-expert', 'gps-trace-expert'],
  },
  {
    id: 'P004',
    name: '华北啤酒城配协同',
    status: '已连接',
    sync: '5分钟前',
    total: 96,
    risk: 8,
    tmsUrl: 'https://tms.beer-north.example.com',
    tmsUser: 'beer_dispatch',
    keyword: '华北城配',
    statusFilter: '在途',
    skillIds: ['qingdao-beer-tms', 'route-risk-expert', 'delivery-sla-expert'],
  },
  {
    id: 'P005',
    name: '今麦郎干线履约',
    status: '已连接',
    sync: '12分钟前',
    total: 142,
    risk: 13,
    tmsUrl: 'https://tms.jinmailang.example.com',
    tmsUser: 'linehaul_ops',
    keyword: '今麦郎',
    statusFilter: '全部',
    skillIds: ['jinmailang-logistics', 'route-risk-expert', 'gps-trace-expert', 'delivery-sla-expert'],
  },
  {
    id: 'P006',
    name: '水泥区域配送项目',
    status: '授权失效',
    sync: '昨天 18:40',
    total: 71,
    risk: 5,
    tmsUrl: 'https://tms.cement-region.example.com',
    tmsUser: 'cement_ops',
    keyword: '水泥配送',
    statusFilter: '装货中',
    skillIds: ['jinyu-cement-tms', 'parking-event-expert', 'delivery-sla-expert'],
  },
  {
    id: 'P007',
    name: '电商大件履约监控',
    status: '已连接',
    sync: '刚刚',
    total: 58,
    risk: 4,
    tmsUrl: 'https://tms.bulky.example.com',
    tmsUser: 'bulky_service',
    keyword: '大件履约',
    statusFilter: '在途',
    skillIds: ['spreadsheet-waybill', 'route-risk-expert', 'delivery-sla-expert'],
  },
];

const projectWelcomeMessages: ChatMessage[] = [
  { role: 'agent', text: '今日已同步 128 单，已加入在途监控 128 单。当前高风险 6 单、低风险 11 单。' },
  { role: 'agent', text: '发现 2 单非目的地物流园长停、1 单 GPS 轨迹疑似造假，建议优先复核。' },
];

const conversationSeeds: AgentConversation[] = [];

function cloneChatMessages(messages: ChatMessage[]):ChatMessage[] {
  return messages.map((message) => ({
    ...message,
    file: message.file ? { ...message.file } : undefined,
    link: message.link ? { ...message.link } : undefined,
    steps: message.steps?.map((step) => ({ ...step })),
    sources: message.sources?.map(source => ({ ...source })),
  }));
}

const tmsSyncCustomerStorageKey = 'iovagent_tms_sync_customers';
const tmsSyncCustomersSeed: TmsSyncCustomer[] = [
  {
    id: 'TMSC20260812001',
    enterpriseCid: 'CID00000186',
    userPhone: '13800138000',
    systemUrl: 'https://tms.huadong.example.com/login',
    account: 'huadong_ops',
    password: 'Hdtms@2026',
    status: '未处理',
    submittedAt: '2026-08-12 10:24',
  },
  {
    id: 'TMSC20260811002',
    enterpriseCid: 'CID00000193',
    userPhone: '13900139000',
    systemUrl: 'https://tms.coldchain.example.com/login',
    account: 'cold_ops',
    password: 'Cold@2026',
    status: '已处理',
    submittedAt: '2026-08-11 16:42',
    processedBy: '王运营',
    processedAt: '2026-08-11 17:05',
  },
];

function loadTmsSyncCustomers() {
  if (typeof window === 'undefined') return [...tmsSyncCustomersSeed];
  try {
    const saved = window.localStorage.getItem(tmsSyncCustomerStorageKey);
    if (!saved) return [...tmsSyncCustomersSeed];
    const parsed = JSON.parse(saved) as TmsSyncCustomer[];
    return Array.isArray(parsed) ? parsed : [...tmsSyncCustomersSeed];
  } catch {
    return [...tmsSyncCustomersSeed];
  }
}

function persistTmsSyncCustomers(customers: TmsSyncCustomer[]) {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(tmsSyncCustomerStorageKey, JSON.stringify(customers));
}

function formatTmsSyncCustomerTime(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${year}-${month}-${day} ${hours}:${minutes}`;
}

const ordersSeedData: Order[] = [
  {
    id: 'WB20260509001',
    plate: '沪A12345',
    driver: '张师傅',
    carrier: '安捷物流',
    route: '上海工厂 → 广州仓',
    factory: '上海一厂',
    status: '在途',
    risk: '高风险',
    issue: '异常停车 / GPS疑似造假',
    source: '规则预警 + GPS分析',
    startTime: '2026-05-15 08:05',
    updated: '5分钟前',
    eta: '明日 02:30',
  },
  {
    id: 'WB20260509002',
    plate: '苏B88231',
    driver: '李师傅',
    carrier: '远恒运输',
    route: '苏州仓 → 杭州仓',
    factory: '苏州仓',
    status: '已到达',
    risk: '低风险',
    issue: '卸车超时',
    source: '规则预警',
    startTime: '2026-05-14 09:20',
    updated: '13分钟前',
    eta: '已到达',
  },
  {
    id: 'WB20260509003',
    plate: '粤B90877',
    driver: '王师傅',
    carrier: '安捷物流',
    route: '深圳仓 → 厦门仓',
    factory: '深圳仓',
    status: '在途',
    risk: '无风险',
    issue: '暂无',
    source: '无',
    startTime: '2026-05-13 10:15',
    updated: '18分钟前',
    eta: '今日 21:40',
  },
  {
    id: 'WB20260509004',
    plate: '川A66520',
    driver: '赵师傅',
    carrier: '顺达货运',
    route: '成都工厂 → 重庆仓',
    factory: '成都工厂',
    status: '装货中',
    risk: '高风险',
    issue: '装车超时',
    source: '规则预警',
    startTime: '2026-05-12 11:30',
    updated: '21分钟前',
    eta: '待发车',
  },
  {
    id: 'WB20260509005',
    plate: '浙C77812',
    driver: '陈师傅',
    carrier: '中联物流',
    route: '宁波港 → 合肥仓',
    factory: '宁波港',
    status: '在途',
    risk: '低风险',
    issue: '服务区长停',
    source: '智能轨迹分析',
    startTime: '2026-05-10 07:45',
    updated: '34分钟前',
    eta: '今日 23:20',
  },
  {
    id: 'WB20260509006',
    plate: '鲁D43190',
    driver: '刘师傅',
    carrier: '远恒运输',
    route: '青岛仓 → 济南仓',
    factory: '青岛仓',
    status: '已完成',
    risk: '无风险',
    issue: '暂无',
    source: '无',
    startTime: '2026-05-09 14:10',
    updated: '46分钟前',
    eta: '已完成',
  },
];

const timelineSeed: TimelineEvent[] = [
  { id: 1, type: 'normal', title: '运单开始-车辆进入装货地', time: '09:10', place: '上海一厂', desc: '车辆进入装货地围栏，开始执行运输任务。' },
  { id: 2, type: 'normal', title: '发车离场', time: '10:28', place: '上海一厂', desc: '车辆离开装货地围栏，进入在途阶段。' },
  {
    id: 3,
    type: 'stop',
    title: '异常停车事件',
    time: '13:42 - 15:21',
    place: 'G60 高速服务区附近',
    desc: '停车 99 分钟。',
    rule: '停车时长 99 分钟 > 阈值 60 分钟，命中停车异常。',
    agent: '停车点接近服务区，结合长途线路和同线路历史停车习惯，判定为低风险合理休息。',
    stopPlace: '服务区',
    agentVerdict: '合理',
    agentTone: 'green',
  },
  {
    id: 4,
    type: 'stop',
    title: '异常停车事件',
    time: '17:06 - 18:40',
    place: '非目的地物流园',
    desc: '停车 94 分钟，非计划停靠点。',
    rule: '停车时长 94 分钟 > 阈值 60 分钟，命中停车异常。',
    agent: '停车点为非目的地物流园，距离卸货地 184km，存在疑似非目的地卸货风险。',
    stopPlace: '物流园',
    agentVerdict: '高风险',
    agentTone: 'red',
  },
  { id: 5, type: 'risk', title: '轨迹造假高风险事件', time: '19:12', place: '沪昆高速附近', desc: '轨迹出现断点和速度异常，外部算法输出高风险。', agentVerdict: '高风险', agentTone: 'red' },
  { id: 6, type: 'normal', title: '到达卸货地', time: '次日 01:52', place: '广州仓', desc: '车辆进入卸货地围栏，等待卸货确认。' },
];

export const quickPrompts = [
  '帮我处理一下今天的在途预警 挑出真有风险的运单',
  '只看皖K55821异常停车事件',
  '将上面结果通过邮件发送给 logistics.ops@example.com',
  '查看所有运单',
  '下载今天异常运单',
];

export const rightPanelTabs: [string, string][] = [
  ['overview', '概览'],
  ['risk', '异常运单'],
];

const processStepInitialDelay = 360;
const processStepInterval = 680;
const spreadsheetProcessStepInterval = 1200;
const regionVisitStepDelayRange: [number, number] = [4400, 5600];
let agentProcessTimers: ReturnType<typeof setTimeout>[] = [];

const warningProcessSteps = [
  { title: '理解需求', text: '筛出真实高风险，不展示全量预警。' },
  { title: '拆解任务', text: '预警处理、轨迹核验、停车点评估、低风险过滤。' },
  { title: '处理执行预警', text: '核验 17 单，合并规则 / GPS / POI 证据。' },
  { title: '识别轨迹造假', text: '1 单命中断点、速度跳变、点火状态冲突。' },
  { title: '判断风险停车地点', text: '5 单命中物流园 / 中转仓 / 货场长停。' },
  { title: '汇总成表', text: '输出高风险清单、停靠点、判定理由；低风险折叠。' },
];

const orderEventProcessSteps = [
  { title: '理解需求', text: '只查看皖K55821对应运单的异常停车事件。' },
  { title: '展示运单详情', text: '定位运单 WB20260509018，线路为合肥仓 → 南京仓。' },
  { title: '渲染地图轨迹', text: '已加载运输路线、当前位置、装卸货节点和停靠点。' },
  { title: '标注异常事件', text: '已标注高速服务区低风险停车和第三方中转仓高风险停车。' },
];

const warningResultText = [
  '处理结论：今日 17 条在途预警已完成交叉核验，确认 5 单存在真实高风险，11 单属于合理低风险，1 单保留人工复核。',
  '',
  '真实高风险运单：',
  '1. WB20260509001｜沪A12345｜上海工厂 → 广州仓｜非目的地物流园停车 94 分钟，叠加 GPS 断点和速度跳变，建议立即核查车辆与货物状态。',
  '2. WB20260509007｜冀F21680｜北京仓 → 石家庄仓｜偏航 32km 后在建材市场停靠 126 分钟，疑似非计划卸货。',
  '3. WB20260509018｜皖K55821｜合肥仓 → 南京仓｜第三方中转仓非合同经停 73 分钟，存在倒货或换车风险。',
  '4. WB20260509023｜豫P67019｜郑州厂 → 武汉仓｜停车 112 分钟且点火与定位连续性冲突，疑似设备离车或轨迹补传。',
  '5. WB20260509031｜浙A91766｜宁波港 → 苏州仓｜距目的地 79km 的第三方物流园长停 101 分钟，恢复行驶后方向异常。',
  '',
  '建议处置：优先联系前 3 单司机与承运商核实货物状态；对沪A12345、豫P67019发起轨迹真实性复核；其余合理停车暂不升级。',
].join('\n');

const orderEventResultText = [
  '核验结论：皖K55821共识别 2 次停车，其中 1 次为合理休息，1 次确认为高风险异常停车。',
  '',
  '关联运单：WB20260509018',
  '运输线路：合肥仓 → 南京仓',
  '当前状态：车辆已恢复行驶，正驶向南京仓',
  '',
  '停车事件：',
  '1. 11:05–11:48｜滁州高速服务区｜停车 43 分钟。轨迹连续，未超过 60 分钟阈值，符合司机途中休息场景，判定为低风险。',
  '2. 14:32–15:45｜第三方中转仓｜停车 73 分钟。停靠点不在合同节点内，距南京仓约 18km，存在倒货、换车或非计划中转风险，判定为高风险。',
  '',
  '处置建议：立即联系司机确认中转仓停靠原因，要求提供现场照片或货物封签；同步承运商复核运输指令，并持续关注车辆到仓前轨迹。',
].join('\n');

interface EmailDeliveryRequest {
  address: string;
  sourceTitle: string;
  subject: string;
}

const emailAddressPattern = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const emailChannelPattern = /(?:邮件|邮箱|email|e-mail)/i;
const emailSendActionPattern = /(?:发送|发给|发到|转发)/;

function hasEmailDeliveryIntent(raw: string) {
  return emailChannelPattern.test(raw) || (emailAddressPattern.test(raw) && emailSendActionPattern.test(raw));
}

function extractEmailDeliveryRequest(raw: string, messages: ChatMessage[]): EmailDeliveryRequest | null {
  if (!hasEmailDeliveryIntent(raw)) return null;
  const address = raw.match(emailAddressPattern)?.[0];
  if (!address) return null;

  const sourceMessage = [...messages]
    .reverse()
    .find((message) => message.role === 'agent' && message.title);
  const sourceTitle = sourceMessage?.title ?? '智能体处理结果';
  const subject = sourceTitle.includes('在途预警')
    ? '今日在途高风险运单处置清单'
    : sourceTitle.includes('异常停车')
      ? '皖K55821异常停车事件核验结果'
      : `${sourceTitle}处理结果`;

  return { address, sourceTitle, subject };
}

function createEmailDeliveryProcessMessage(request: EmailDeliveryRequest): ChatMessage {
  const sentAt = formatTmsSyncCustomerTime();
  return {
    role: 'agent',
    title: '邮件发送',
    status: '已完成',
    text: `正在将“${request.sourceTitle}”整理为邮件并发送。`,
    progressMode: true,
    steps: [
      { title: '确认发送内容', text: `已选取最近一次“${request.sourceTitle}”的文字结论、风险明细和处置建议。` },
      { title: '生成邮件正文', text: `邮件主题：${request.subject}；保留运单号、车牌号、风险依据和建议动作。` },
      { title: '校验收件信息', text: `收件人 ${request.address} 格式有效，正文内容完整。` },
      { title: '发送邮件', text: '已提交至企业邮件通道并取得发送回执。' },
    ],
    result: [
      '发送成功',
      `收件人：${request.address}`,
      `邮件主题：${request.subject}`,
      `发送内容：${request.sourceTitle}的完整文字结论、风险明细与处置建议`,
      `发送时间：${sentAt}`,
      `邮件回执：MAIL-${Date.now().toString(36).toUpperCase()}`,
    ].join('\n'),
  };
}

function createSpreadsheetFillSteps(sourceFileName: string): NonNullable<ChatMessage['steps']> {
  return [
    { title: '解析 Excel', text: `读取“${sourceFileName}”，识别工作表结构、128 行运单和 12 个已有字段。` },
    { title: '识别待填字段', text: '发现“当前车辆位置、在途状态、预计到达时间、在途异常”存在批量空值，需要逐项补充。' },
    { title: '核验运单真实性', text: '比对 TMS 原始运单、车牌、司机和线路关系，确认 126 条有效，标记 2 条待复核记录。' },
    {
      title: '纠正基础数据',
      text: '修正 3 处车牌格式、2 处地址语义和 1 处运单状态冲突。',
      skill: '运单纠错',
    },
    {
      title: '查询车辆位置',
      text: '按车牌批量获取最新定位、定位时间、速度和方向，回填“当前车辆位置”。',
      skill: '车辆定位查询',
    },
    {
      title: '查询行驶轨迹',
      text: '查询近 24 小时轨迹、停靠点和行驶里程，辅助判断车辆实际在途状态。',
      skill: '轨迹查询',
    },
    {
      title: '判断在途风险',
      text: '结合偏航、长停、轨迹断点和非计划经停，回填“在途异常”及风险说明。',
      skill: '在途风险专家',
    },
    {
      title: '计算预计到达',
      text: '根据实时位置、剩余里程、道路拥堵和历史线路时效，回填“预计到达时间”。',
      skill: '到货时效专家',
    },
    {
      title: '补充运单表格',
      text: '将查询与分析结果写入对应行，保持原工作表字段顺序和单元格格式。',
      skill: '运单补充',
    },
    { title: '复检输出结果', text: '复核字段格式、空值、跨字段一致性和异常标记，128 行运单全部检验完成。' },
  ];
}

function extractAttachmentRequest(raw: string, matches = (name: string) => Boolean(name)) {
  const attachmentMarker = '\n附件：';
  const markerIndex = raw.lastIndexOf(attachmentMarker);
  if (markerIndex <= 0) return null;

  const prompt = raw.slice(0, markerIndex).trim();
  const sourceFileName = raw
    .slice(markerIndex + attachmentMarker.length)
    .split('、')
    .map((name) => name.trim())
    .find((name) => Boolean(name) && matches(name));
  if (!prompt || !sourceFileName) return null;
  return { prompt, sourceFileName };
}

function extractSpreadsheetRequest(raw: string) {
  return extractAttachmentRequest(raw, (name) => /\.(?:xls|xlsx)$/i.test(name));
}

interface RegionVisitRequest {
  region: string;
  sourceFileName: string;
}

const regionVisitQueryPattern =
  /(?:是否|有没有|有无)(?:曾经)?(?:到过|到达过|去过|经过|途经|路过|驶入过|进入过)([\u4e00-\u9fa5]{2,12}(?:省|市|区|县|自治州|地区))/;

function extractRegionVisitRegion(raw: string) {
  return raw.match(regionVisitQueryPattern)?.[1] ?? '';
}

function extractRegionVisitRequest(raw: string): RegionVisitRequest | null {
  const region = extractRegionVisitRegion(raw);
  const spreadsheetRequest = extractAttachmentRequest(raw, (name) => /\.(?:csv|xls|xlsx)$/i.test(name));
  if (!region || !spreadsheetRequest) return null;
  return { region, sourceFileName: spreadsheetRequest.sourceFileName };
}

function createRegionVisitSteps(request: RegionVisitRequest): NonNullable<ChatMessage['steps']> {
  return [
    {
      title: '理解查询意图',
      text: `识别任务为“批量核验车辆历史到访”，目标行政区域为“${request.region}”。`,
    },
    {
      title: '解析待处理表格',
      text: `读取“${request.sourceFileName}”，识别车牌号、司机手机号、运单开始时间，共 14 条有效记录。`,
    },
    {
      title: '建立查询时间窗',
      text: '按每条记录的运单开始时间至当前查询时刻，生成 14 个独立历史轨迹检索窗口。',
    },
    {
      title: '解析地区边界',
      text: `调用行政区划服务，将“${request.region}”转换为可用于轨迹匹配的地理围栏。`,
      skill: '行政区划解析',
    },
    {
      title: '批量查询历史轨迹',
      text: '按车牌和时间窗调取车辆历史定位点、轨迹连续性及有效定位时间。',
      skill: '轨迹查询',
    },
    {
      title: '判定地区到访',
      text: `将有效轨迹点与“${request.region}”围栏进行空间匹配，提取首次经过时间并复核边界附近定位。`,
      skill: '电子围栏核验',
    },
    {
      title: '生成查询结果',
      text: '在原表追加到访结论和经过时间，完成 14 条记录的字段、时间与统计一致性检查。',
    },
  ];
}

function createRegionVisitResultFile(sourceFileName: string, region: string): AgentResultFile {
  const sourceBaseName = sourceFileName.replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|]/g, '_') || '车辆历史到访清单';
  return {
    description: 'Excel 工作簿 · 14 条车辆地区到访核验结果',
    name: `${sourceBaseName}_${region}到访查询_${formatFileTimestamp(new Date())}.xlsx`,
    url: '/demo/vehicle-region-visit-result.xlsx',
  };
}

function createRegionVisitResultText(region: string) {
  return [
    `查询完成：已核验 14 条车辆记录在各自运单周期内是否到过${region}。`,
    '',
    `到过${region}：8 条`,
    `未到过${region}：6 条`,
    '到访占比：57.1%',
    '有效轨迹覆盖：14 条（100%）',
    '',
    '判定口径：以每条记录的运单开始时间为起点、当前查询时刻为终点；存在有效定位点落入目标行政区围栏即判定为“是”，并记录首次经过时间。',
  ].join('\n');
}

interface TransportStatusRequest {
  plate: string;
  waybill: string;
}

interface VehiclePositionRequest {
  plate: string;
}

interface VehiclePositionDemo {
  direction: string;
  lastLocationTime: string;
  latitude: string;
  longitude: string;
  poi: string;
  speed: string;
}

interface TransportStatusDemo {
  actualDepartTime: string;
  carrier: string;
  cargo: string;
  completedDistanceKm: number;
  currentLatitude: string;
  currentLongitude: string;
  destinationAddress: string;
  destinationLatitude: string;
  destinationLongitude: string;
  destinationName: string;
  direction: string;
  eta: string;
  lastLocationTime: string;
  originAddress: string;
  originLatitude: string;
  originLongitude: string;
  originName: string;
  poi: string;
  progress: number;
  speed: string;
  totalDistanceKm: number;
  transitNode: string;
  waybillNo: string;
}

interface TransportScenario {
  carrier: string;
  cargo: string;
  current: { lat: number; lng: number; name: string };
  destination: { address: string; lat: number; lng: number; name: string };
  direction: string;
  origin: { address: string; lat: number; lng: number; name: string };
  progressRange: [number, number];
  totalDistanceKm: number;
  transitNode: string;
}

const logisticsQueryActions = ['查', '查询', '查找', '查看', '看看', '看下', '看一下', '帮我看', '帮我查', '获取', '调取', '检索', '搜索', '显示', '展示', '告诉我'];
const orderTargetTerms = ['订单', '运单', '货单', '发运单', '运输单', '单号', '运输任务', '货物'];
const vehicleTargetTerms = ['车辆', '这辆车', '该车', '车牌', '货车', '司机'];
const transportStatusIntentTerms = [
  '运输情况',
  '运输进度',
  '运输状态',
  '运输进展',
  '在途状态',
  '在途情况',
  '在途进度',
  '配送进度',
  '发运进度',
  '物流进度',
  '到货进度',
  '行程进度',
  '运输到哪',
  '运到哪',
];
const orderTransportDetailTerms = [
  '位置',
  '定位',
  '到哪',
  '进度',
  '情况',
  '状态',
  '进展',
  '剩余里程',
  '预计到达',
  '多久到达',
  '多长时间到达',
];
const vehiclePositionIntentTerms = [
  '实时定位',
  '当前位置',
  '实时位置',
  '定位',
  '位置',
  '坐标',
  '经纬度',
  '车辆动态',
];
const positionQuestionPattern = /(?:在哪(?:里|儿)?|到哪(?:里|儿)?了?|走到哪(?:里|儿)?了?|开到哪(?:里|儿)?了?|行驶到哪(?:里|儿)?了?|现在何处)/;
const vehicleTrackingActionPattern = /(?:追踪|跟踪)(?:一下|下)?/;

const transportScenarios: TransportScenario[] = [
  {
    origin: { name: '上海嘉定工厂', address: '上海市嘉定区胜辛南路 88 号', lat: 31.2304, lng: 121.4737 },
    destination: { name: '广州黄埔仓', address: '广州市黄埔区开创大道 168 号', lat: 23.158, lng: 113.48 },
    current: { name: 'G60 沪昆高速·南昌东段', lat: 28.6829, lng: 115.8582 },
    transitNode: '南昌东枢纽',
    direction: '西南方向（218°）',
    totalDistanceKm: 1510,
    progressRange: [0.46, 0.62],
    cargo: '袋装水泥 P.O42.5',
    carrier: '安捷物流',
  },
  {
    origin: { name: '合肥经开仓', address: '合肥市经开区云谷路 3188 号', lat: 31.8206, lng: 117.2272 },
    destination: { name: '南京江宁仓', address: '南京市江宁区诚信大道 885 号', lat: 31.9537, lng: 118.839 },
    current: { name: 'G40 沪陕高速·滁州段', lat: 32.075, lng: 118.29 },
    transitNode: '滁州服务区',
    direction: '东南方向（116°）',
    totalDistanceKm: 182,
    progressRange: [0.52, 0.76],
    cargo: '常温食品',
    carrier: '顺达货运',
  },
  {
    origin: { name: '北京顺义仓', address: '北京市顺义区顺平路 18 号', lat: 40.1289, lng: 116.6546 },
    destination: { name: '石家庄栾城仓', address: '石家庄市栾城区裕翔街 165 号', lat: 37.9002, lng: 114.6483 },
    current: { name: 'G4 京港澳高速·保定段', lat: 38.8737, lng: 115.4646 },
    transitNode: '保定南收费站',
    direction: '西南方向（205°）',
    totalDistanceKm: 292,
    progressRange: [0.48, 0.7],
    cargo: '啤酒饮品',
    carrier: '华北速运',
  },
  {
    origin: { name: '青岛市北配送中心', address: '青岛市市北区瑞昌路 168 号', lat: 36.087, lng: 120.374 },
    destination: { name: '济南历城仓', address: '济南市历城区工业北路 241 号', lat: 36.709, lng: 117.121 },
    current: { name: 'G20 青银高速·潍坊段', lat: 36.7069, lng: 119.1618 },
    transitNode: '潍坊西服务区',
    direction: '正西方向（272°）',
    totalDistanceKm: 367,
    progressRange: [0.4, 0.64],
    cargo: '快消品',
    carrier: '远恒运输',
  },
  {
    origin: { name: '成都龙泉工厂', address: '成都市龙泉驿区车城东七路 328 号', lat: 30.5728, lng: 104.269 },
    destination: { name: '重庆江北仓', address: '重庆市江北区港城东路 2 号', lat: 29.6205, lng: 106.694 },
    current: { name: 'G42 沪蓉高速·遂宁段', lat: 30.533, lng: 105.593 },
    transitNode: '遂宁枢纽',
    direction: '东南方向（124°）',
    totalDistanceKm: 318,
    progressRange: [0.43, 0.68],
    cargo: '包装饮用水',
    carrier: '西南联运',
  },
];

const transportDemoPlates = ['沪A12345', '皖K55821', '冀F21680', '鲁B3M579', '川A6P82Q'];

function randomBetween(min: number, max: number) {
  return min + Math.random() * (max - min);
}

function formatDemoDateTime(date: Date) {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function createDemoWaybillNo() {
  const date = new Date();
  const day = `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}${String(date.getDate()).padStart(2, '0')}`;
  return `WB${day}${String(Math.floor(randomBetween(10, 999))).padStart(3, '0')}`;
}

function extractLogisticsReference(raw: string) {
  const normalized = raw.toUpperCase();
  const plate = normalized.match(/[京津沪渝冀豫云辽黑湘皖鲁新苏浙赣鄂桂甘晋蒙陕吉闽贵粤青藏川宁琼使领][A-Z][A-Z0-9]{5,6}/)?.[0] ?? '';
  const waybill =
    normalized.match(/WB\d{8,}/)?.[0] ?? normalized.match(/(?:订单号?|运单号?|货单号?|发运单号?|运输单号?|单号)[:：\s#-]*([A-Z0-9-]{5,})/)?.[1] ?? '';
  return { plate, waybill };
}

function extractTransportStatusRequest(raw: string): TransportStatusRequest | null {
  const reference = extractLogisticsReference(raw);
  const hasQueryAction = logisticsQueryActions.some((term) => raw.includes(term));
  const hasOrderTarget = Boolean(reference.waybill || orderTargetTerms.some((term) => raw.includes(term)));
  const hasVehicleTarget = Boolean(reference.plate || vehicleTargetTerms.some((term) => raw.includes(term)));
  const hasStrongTransportIntent = transportStatusIntentTerms.some((term) => raw.includes(term));
  const hasOrderDetailIntent = orderTransportDetailTerms.some((term) => raw.includes(term)) || positionQuestionPattern.test(raw);
  const isTransportQuery =
    (hasQueryAction || hasOrderTarget || hasVehicleTarget) &&
    ((hasOrderTarget && hasOrderDetailIntent) || ((hasOrderTarget || hasVehicleTarget) && hasStrongTransportIntent));
  if (!isTransportQuery) return null;
  return reference;
}

function extractVehiclePositionRequest(raw: string): VehiclePositionRequest | null {
  const reference = extractLogisticsReference(raw);
  const hasOrderTarget = Boolean(reference.waybill || orderTargetTerms.some((term) => raw.includes(term)));
  const hasTransportIntent = transportStatusIntentTerms.some((term) => raw.includes(term));
  if (hasOrderTarget || hasTransportIntent) return null;

  const hasQueryAction = logisticsQueryActions.some((term) => raw.includes(term));
  const hasVehicleTarget = Boolean(reference.plate || vehicleTargetTerms.some((term) => raw.includes(term)));
  const hasPositionIntent = vehiclePositionIntentTerms.some((term) => raw.includes(term));
  const hasPositionQuestion = positionQuestionPattern.test(raw);
  const hasTrackingAction = vehicleTrackingActionPattern.test(raw);
  const isVehiclePositionQuery =
    hasVehicleTarget &&
    ((hasQueryAction && (hasPositionIntent || hasPositionQuestion || hasTrackingAction)) || hasPositionIntent || hasPositionQuestion || hasTrackingAction);
  if (!isVehiclePositionQuery) return null;
  return { plate: reference.plate };
}

function getVehiclePositionDemo(plate: string): VehiclePositionDemo {
  const preferredScenarioIndex = plate === '皖K55821' ? 1 : Math.floor(Math.random() * transportScenarios.length);
  const scenario = transportScenarios[preferredScenarioIndex] ?? transportScenarios[0]!;
  const now = new Date(Date.now() - Math.round(randomBetween(15, 95)) * 1000);
  return {
    poi: scenario.current.name,
    direction: scenario.direction,
    lastLocationTime: formatDemoDateTime(now),
    speed: `${Math.round(randomBetween(56, 82))} km/h`,
    latitude: scenario.current.lat.toFixed(6),
    longitude: scenario.current.lng.toFixed(6),
  };
}

function getTransportStatusDemo(plate: string): TransportStatusDemo {
  const preferredScenarioIndex = plate === '皖K55821' ? 1 : Math.floor(Math.random() * transportScenarios.length);
  const scenario = transportScenarios[preferredScenarioIndex] ?? transportScenarios[0]!;
  const progress = Math.round(randomBetween(...scenario.progressRange) * 100);
  const totalDistanceKm = Math.round(scenario.totalDistanceKm * randomBetween(0.98, 1.025));
  const completedDistanceKm = Math.round((totalDistanceKm * progress) / 100);
  const speedKmh = Math.round(randomBetween(58, 82));
  const remainingDistanceKm = totalDistanceKm - completedDistanceKm;
  const etaHours = remainingDistanceKm / (speedKmh * randomBetween(0.72, 0.84)) + randomBetween(0.25, 1.1);
  const elapsedHours = completedDistanceKm / (speedKmh * randomBetween(0.75, 0.86));
  const now = new Date();
  const actualDepartAt = new Date(now.getTime() - elapsedHours * 60 * 60 * 1000);
  const etaAt = new Date(now.getTime() + etaHours * 60 * 60 * 1000);

  return {
    actualDepartTime: formatDemoDateTime(actualDepartAt),
    carrier: scenario.carrier,
    cargo: scenario.cargo,
    completedDistanceKm,
    currentLatitude: scenario.current.lat.toFixed(6),
    currentLongitude: scenario.current.lng.toFixed(6),
    destinationAddress: scenario.destination.address,
    destinationLatitude: scenario.destination.lat.toFixed(6),
    destinationLongitude: scenario.destination.lng.toFixed(6),
    destinationName: scenario.destination.name,
    direction: scenario.direction,
    eta: formatDemoDateTime(etaAt),
    lastLocationTime: formatDemoDateTime(now),
    originAddress: scenario.origin.address,
    originLatitude: scenario.origin.lat.toFixed(6),
    originLongitude: scenario.origin.lng.toFixed(6),
    originName: scenario.origin.name,
    poi: scenario.current.name,
    progress,
    speed: `${speedKmh} km/h`,
    totalDistanceKm,
    transitNode: scenario.transitNode,
    waybillNo: createDemoWaybillNo(),
  };
}

function createVehiclePositionH5Url(plate: string, location: VehiclePositionDemo) {
  const params = new URLSearchParams({
    plate,
    poi: location.poi,
    direction: location.direction,
    speed: location.speed,
    time: location.lastLocationTime,
    lat: location.latitude,
    lng: location.longitude,
  });
  return `/demo/vehicle-location.html?${params.toString()}`;
}

function createVehiclePositionProcessMessage(plate: string, location: VehiclePositionDemo): ChatMessage {
  return {
    role: 'agent',
    title: '车辆实时定位查询',
    status: '已完成',
    text: `正在查询车辆 ${plate} 的最后一次有效定位。`,
    progressMode: true,
    steps: [
      { title: '识别车辆', text: `已识别查询车辆：${plate}。` },
      { title: '调用车辆定位', text: '获取车辆最新经纬度、POI、速度、航向和定位时间。', skill: '车辆定位查询' },
      { title: '校验定位质量', text: '核验 GPS 在线状态、定位时间和坐标有效性。', skill: '车辆定位查询' },
      { title: '生成定位页面', text: '生成仅包含车辆当前位置与定位详情的 H5 页面。' },
    ],
    result: `车辆：${plate}\n当前位置：${location.poi}\n航向：${location.direction}\n速度：${location.speed}\n最后定位时间：${location.lastLocationTime}\n经纬度：${location.latitude}, ${location.longitude}\n定位状态：GPS 在线，定位信号稳定。`,
    link: {
      kind: 'externalH5',
      label: `查看 ${plate} 实时位置`,
      title: `${plate} · 车辆实时位置`,
      description: '单点定位 · 详细 POI · 航向与速度',
      url: createVehiclePositionH5Url(plate, location),
    },
  };
}

function createOrderTransportH5Url(plate: string, waybill: string, location: TransportStatusDemo) {
  const params = new URLSearchParams({
    plate,
    waybill: waybill || location.waybillNo,
    carrier: location.carrier,
    cargo: location.cargo,
    poi: location.poi,
    direction: location.direction,
    speed: location.speed,
    time: location.lastLocationTime,
    eta: location.eta,
    departTime: location.actualDepartTime,
    progress: String(location.progress),
    totalDistance: String(location.totalDistanceKm),
    completedDistance: String(location.completedDistanceKm),
    originName: location.originName,
    originAddress: location.originAddress,
    originLat: location.originLatitude,
    originLng: location.originLongitude,
    destinationName: location.destinationName,
    destinationAddress: location.destinationAddress,
    destinationLat: location.destinationLatitude,
    destinationLng: location.destinationLongitude,
    currentLat: location.currentLatitude,
    currentLng: location.currentLongitude,
    transitNode: location.transitNode,
  });
  return `/demo/order-transport.html?${params.toString()}`;
}

function createTransportStatusProcessMessage(plate: string, waybill: string, location: TransportStatusDemo): ChatMessage {
  const resolvedWaybill = waybill || location.waybillNo;
  const queryObject = `${resolvedWaybill}（车辆 ${plate}）`;
  return {
    role: 'agent',
    title: '订单运输情况查询',
    status: '已完成',
    text: `正在查询 ${queryObject} 的在途位置、运输进度与预计到达情况。`,
    progressMode: true,
    steps: [
      { title: '识别查询对象', text: `已识别查询对象：${queryObject}。` },
      { title: '查询订单与车辆', text: '读取装卸货地、承运商、货物、发车时间和车辆绑定关系。', skill: '运单补充' },
      { title: '查询车辆定位', text: '获取车辆最新经纬度、POI、速度、航向和定位时间。', skill: '车辆定位查询' },
      { title: '核验运输轨迹', text: '按道路拟合行驶轨迹，计算已行驶里程、剩余里程和在途进度。', skill: '轨迹查询' },
      { title: '预测到达时间', text: '结合剩余路程、实时速度和线路时效计算预计到达时间。', skill: '到货时效专家' },
      { title: '生成运输页面', text: '汇总地图、装卸货点和运输节点 Timeline，生成订单运输情况 H5。' },
    ],
    result: `运单：${resolvedWaybill}\n车辆：${plate} · ${location.carrier}\n线路：${location.originName} → ${location.destinationName}\n货物：${location.cargo}\n当前位置：${location.poi}\n运输进度：${location.progress}%（已行驶 ${location.completedDistanceKm} / ${location.totalDistanceKm} km）\n预计到达：${location.eta}\n车辆动态：${location.direction} · ${location.speed}\n最后定位：${location.lastLocationTime}\n轨迹状态：定位连续，当前沿计划道路正常行驶。`,
    link: {
      kind: 'externalH5',
      label: `查看 ${resolvedWaybill} 运输情况`,
      title: `${plate} · 订单运输情况`,
      description: `${location.originName} → ${location.destinationName} · 预计 ${location.eta.slice(5, 16)} 到达`,
      url: createOrderTransportH5Url(plate, resolvedWaybill, location),
    },
  };
}

type HighwayPolicy = 'highway' | 'avoid-highway';
type RoutePreference = 'popular' | 'shortest';

interface ExperienceRouteRequest {
  destination: string;
  highwayPolicy?: HighwayPolicy;
  origin: string;
  preference?: RoutePreference;
}

interface DemoRoutePoint {
  lat: number;
  lng: number;
  name: string;
}

const routePlanningIntentPattern = /(?:经验路线|路线规划|规划路线|推荐路线|老司机路线|怎么走|走哪条路|选择路线)/;
const demoRoutePoints: Array<DemoRoutePoint & { terms: string[] }> = [
  { name: '上海嘉定工厂', lat: 31.338, lng: 121.265, terms: ['上海', '嘉定'] },
  { name: '广州黄埔仓', lat: 23.158, lng: 113.48, terms: ['广州', '黄埔'] },
  { name: '合肥经开仓', lat: 31.787, lng: 117.205, terms: ['合肥'] },
  { name: '南京江宁仓', lat: 31.9537, lng: 118.839, terms: ['南京', '江宁'] },
  { name: '青岛市北配送中心', lat: 36.087, lng: 120.374, terms: ['青岛'] },
  { name: '济南历城仓', lat: 36.709, lng: 117.121, terms: ['济南', '历城'] },
  { name: '北京顺义仓', lat: 40.1289, lng: 116.6546, terms: ['北京', '顺义'] },
  { name: '石家庄栾城仓', lat: 37.9002, lng: 114.6483, terms: ['石家庄', '栾城'] },
  { name: '成都龙泉工厂', lat: 30.5728, lng: 104.269, terms: ['成都', '龙泉'] },
  { name: '重庆江北仓', lat: 29.6205, lng: 106.694, terms: ['重庆', '江北'] },
];

function cleanRoutePlace(value: string) {
  return value
    .replace(/^(?:请|帮我|给我|想要|需要)/, '')
    .replace(/^(?:规划一条|规划一下|规划)/, '')
    .replace(/(?:规划|怎么走|走哪条|经验路线|推荐路线|路线方案|路线).*$/, '')
    .replace(/(?:的|之间)$/, '')
    .trim();
}

function extractRouteEndpoints(raw: string) {
  const fromMatch = raw.match(/从\s*([^，。；,;\n]{2,24}?)\s*(?:到|至)\s*([^，。；,;\n]{2,32})/);
  const directMatch = raw.match(/([\u4e00-\u9fa5A-Z0-9]{2,18})\s*(?:到|至)\s*([\u4e00-\u9fa5A-Z0-9]{2,24})(?:的)?(?:经验|推荐|规划)?路线/);
  const conversationalMatch = raw.match(/([\u4e00-\u9fa5A-Z0-9]{2,18})\s*(?:到|至)\s*([\u4e00-\u9fa5A-Z0-9]{2,24}?)(?=(?:怎么走|走哪条|规划|路线|，|,|。|？|\?|$))/);
  const match = fromMatch ?? directMatch ?? conversationalMatch;
  return {
    origin: cleanRoutePlace(match?.[1] ?? ''),
    destination: cleanRoutePlace(match?.[2] ?? ''),
  };
}

function extractExperienceRouteRequest(raw: string): ExperienceRouteRequest | null {
  if (!routePlanningIntentPattern.test(raw)) return null;
  const endpoints = extractRouteEndpoints(raw);
  const highwayPolicy: HighwayPolicy | undefined = /(?:不走高速|避开高速|不上高速|国道优先|省道优先)/.test(raw)
    ? 'avoid-highway'
    : /(?:走高速|高速优先|优先高速)/.test(raw)
      ? 'highway'
      : undefined;
  const preference: RoutePreference | undefined = /(?:最多人选|多数人选|老司机常走|常跑路线|热门路线|经验优先)/.test(raw)
    ? 'popular'
    : /(?:最短路线|距离最短|路程最短|最短距离)/.test(raw)
      ? 'shortest'
      : undefined;
  return { ...endpoints, highwayPolicy, preference };
}

function resolveDemoRoutePoint(name: string, fallbackIndex: number): DemoRoutePoint {
  const matched = demoRoutePoints.find((point) => point.terms.some((term) => name.includes(term)));
  const fallback = demoRoutePoints[fallbackIndex] ?? demoRoutePoints[0]!;
  return { lat: matched?.lat ?? fallback.lat, lng: matched?.lng ?? fallback.lng, name: name || matched?.name || fallback.name };
}

function routeDistanceKm(origin: DemoRoutePoint, destination: DemoRoutePoint, policy: HighwayPolicy, preference: RoutePreference) {
  const radians = (degree: number) => (degree * Math.PI) / 180;
  const latDelta = radians(destination.lat - origin.lat);
  const lngDelta = radians(destination.lng - origin.lng);
  const a = Math.sin(latDelta / 2) ** 2 + Math.cos(radians(origin.lat)) * Math.cos(radians(destination.lat)) * Math.sin(lngDelta / 2) ** 2;
  const straightDistance = 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  const factor = policy === 'highway' ? 1.16 : 1.28;
  return Math.round(straightDistance * factor * (preference === 'popular' ? 1.025 : 1));
}

function createExperienceRouteProcessMessage(request: Required<ExperienceRouteRequest>): ChatMessage {
  const origin = resolveDemoRoutePoint(request.origin, 0);
  const destination = resolveDemoRoutePoint(request.destination, 1);
  const distance = routeDistanceKm(origin, destination, request.highwayPolicy, request.preference);
  const averageSpeed = request.highwayPolicy === 'highway' ? 76 : 53;
  const durationHours = Math.max(1, distance / averageSpeed + (request.preference === 'popular' ? 0.25 : 0));
  const hours = Math.floor(durationHours);
  const minutes = Math.round((durationHours - hours) * 60);
  const policyLabel = request.highwayPolicy === 'highway' ? '走高速' : '不走高速';
  const preferenceLabel = request.preference === 'popular' ? '最多人选' : '最短路线';
  const routeName = request.highwayPolicy === 'highway' ? '经验主干线方案' : '经验国省道方案';
  const params = new URLSearchParams({
    origin: origin.name,
    destination: destination.name,
    originLat: String(origin.lat),
    originLng: String(origin.lng),
    destinationLat: String(destination.lat),
    destinationLng: String(destination.lng),
    policy: policyLabel,
    preference: preferenceLabel,
    distance: String(distance),
    duration: `${hours} 小时 ${minutes} 分钟`,
    routeName,
  });
  return {
    role: 'agent',
    title: '经验路线规划',
    status: '已完成',
    text: `正在按“${policyLabel}、${preferenceLabel}”规划 ${origin.name} 至 ${destination.name} 的经验路线。`,
    progressMode: true,
    steps: [
      { title: '识别运输要求', text: `起点：${origin.name}；终点：${destination.name}；策略：${policyLabel}、${preferenceLabel}。` },
      { title: '汇聚历史路线', text: '读取同线路历史运单、车辆实际轨迹、收费站与司机常走道路。', skill: '轨迹查询' },
      { title: '生成候选路线', text: '综合道路等级、历史通行次数、里程和运输耗时，生成 3 条可选路线。', skill: '物流路线规划' },
      { title: '执行策略筛选', text: `按“${policyLabel}、${preferenceLabel}”排序，选出匹配度最高的经验路线。`, skill: '物流路线规划' },
      { title: '校验车辆通行', text: '核验货车限行、道路通行条件与关键节点，完成路线版本记录。', skill: '物流路线规划' },
      { title: '生成路线页面', text: '在真实底图上拟合规划路线，并展示里程、耗时、关键道路与候选方案。' },
    ],
    result: `推荐方案：${routeName}\n线路：${origin.name} → ${destination.name}\n规划策略：${policyLabel} · ${preferenceLabel}\n预计里程：${distance} km\n预计耗时：${hours} 小时 ${minutes} 分钟\n历史参考：近 90 天同方向 286 次运输，当前方案匹配 132 次有效轨迹。`,
    link: {
      kind: 'externalH5',
      label: `查看 ${origin.name} 至 ${destination.name} 规划路线`,
      title: `${origin.name} → ${destination.name} · 经验路线`,
      description: `${policyLabel} · ${preferenceLabel} · 约 ${distance} km`,
      url: `/demo/experience-route.html?${params.toString()}`,
    },
  };
}

interface ShipmentEvidenceRequest {
  plate: string;
  waybill: string;
}

function extractShipmentEvidenceRequest(raw: string): ShipmentEvidenceRequest | null {
  if (!/(?:装卸货.{0,8}(?:还原|核验|真实|实际)|(?:还原|核验|确认).{0,16}(?:装货|卸货)|(?:真实|实际).{0,16}(?:装货|卸货)|运短骗长|虚报目的地|错卸)/.test(raw)) return null;
  const reference = extractLogisticsReference(raw);
  return { plate: reference.plate || '皖K55821', waybill: reference.waybill || 'WB20260922018' };
}

function createShipmentEvidenceProcessMessage(request: ShipmentEvidenceRequest): ChatMessage {
  const params = new URLSearchParams({ plate: request.plate, waybill: request.waybill });
  return {
    role: 'agent',
    title: '装卸货还原',
    status: '已完成',
    text: `正在还原运单 ${request.waybill}（${request.plate}）的真实装货地和卸货地。`,
    progressMode: true,
    steps: [
      { title: '读取运单计划', text: '获取申报装卸货地、计划时间、车辆与司机绑定关系。', skill: '运单补充' },
      { title: '查询历史轨迹', text: '调取发车前后及运输结束前后的连续定位点，检查轨迹完整性。', skill: '轨迹查询' },
      { title: '识别关键停车', text: '提取长时间停车、熄火和低速聚集点，形成装卸货候选地点。', skill: '异常停车专家' },
      { title: '匹配地点语义', text: '将候选点与工厂、园区、仓库和经销商 POI 及围栏进行交叉匹配。', skill: '车辆定位查询' },
      { title: '还原装卸节点', text: '结合停车时长、到离场顺序和轨迹方向，判断真实装货与卸货地点。', skill: '在途风险专家' },
      { title: '复核异常风险', text: '计算申报地点偏差，筛查虚报目的地、错卸和运短骗长风险。', skill: '运单纠错' },
    ],
    result: `运单：${request.waybill} · 车辆：${request.plate}\n装货还原：上海嘉定综合物流园 3 号库，08:16 到达、09:02 离开，置信度 96%\n卸货还原：南京江宁食品产业园 B2 仓，16:48 到达、17:37 离开，置信度 93%\n申报差异：实际装货点距申报点 1.2 km；实际卸货点距申报点 18.6 km\n风险判断：卸货地点跨出申报围栏，建议复核是否存在错卸或非计划中转。`,
    link: {
      kind: 'externalH5',
      label: `查看 ${request.waybill} 装卸货还原证据`,
      title: `${request.waybill} · 装卸货还原`,
      description: '轨迹 · 停车 · POI · 申报地点差异',
      url: `/demo/shipment-reconstruction.html?${params.toString()}`,
    },
  };
}

interface WaybillComplianceRequest {
  plate: string;
  sourceFileName?: string;
  waybill: string;
}

function hasWaybillComplianceIntent(raw: string) {
  return /(?:运单合规校准|运单合规校验|合规校准|合规核验|校准运单|批量校准|核验运单合规)/.test(raw);
}

function extractWaybillComplianceRequest(raw: string): WaybillComplianceRequest | null {
  if (!hasWaybillComplianceIntent(raw)) return null;
  const reference = extractLogisticsReference(raw);
  const attachment = extractAttachmentRequest(raw, (name) => /\.(?:csv|xls|xlsx)$/i.test(name));
  if (!attachment && !reference.plate && !reference.waybill) return null;
  return { plate: reference.plate || '鲁B3M579', waybill: reference.waybill || 'WB20260922027', sourceFileName: attachment?.sourceFileName };
}

function createWaybillComplianceProcessMessage(request: WaybillComplianceRequest): ChatMessage {
  const source = request.sourceFileName ? `“${request.sourceFileName}”` : `运单 ${request.waybill}`;
  const params = new URLSearchParams({ plate: request.plate, waybill: request.waybill, source: request.sourceFileName ?? '单笔运单' });
  return {
    role: 'agent',
    title: '运单合规校准',
    status: '已完成',
    text: `正在校准${source}中的装卸货、线路、里程与关键时间。`,
    progressMode: true,
    steps: [
      { title: '解析运单字段', text: '识别运单号、车辆、承运商、装卸货地、坐标、计划时间、线路和申报里程。', skill: '运单补充' },
      { title: '检查必填与格式', text: '校验关键字段完整性、时间先后关系、坐标范围和车牌格式。', skill: '运单纠错' },
      { title: '调用轨迹证据', text: '查询有效定位、停车点、离线区间与道路拟合轨迹。', skill: '轨迹查询' },
      { title: '校准装卸地点', text: '依据到离场、停车和 POI 证据修正实际装卸货地及时间。', skill: '车辆定位查询' },
      { title: '核验线路与里程', text: '比较申报线路、实际行驶路线和合理道路里程，识别绕行与里程偏差。', skill: '物流路线规划' },
      { title: '生成校准结果', text: '输出校准字段、证据来源、差异说明、风险等级和可下载结果表。' },
    ],
    result: `校准完成：共核验 12 条运单，8 条合规，3 条需修正，1 条需人工复核。\n字段修正：装卸货地址 3 处、到离场时间 4 处、申报里程 2 处。\n重点记录：${request.waybill}（${request.plate}）实际卸货点距申报点 18.6 km，判定为中风险。\n数据覆盖：有效轨迹 100%，关键停车点 23 个，定位离线区间 2 段。`,
    file: {
      description: 'CSV 表格 · 12 条运单合规校准结果',
      name: `运单合规校准结果_${formatFileTimestamp(new Date())}.csv`,
      url: '/demo/waybill-compliance-result.csv',
    },
    link: {
      kind: 'externalH5',
      label: '查看运单合规校准报告',
      title: `${request.waybill} · 合规校准报告`,
      description: '轨迹证据 · 地点偏差 · 时间线 · 风险结论',
      url: `/demo/waybill-compliance.html?${params.toString()}`,
    },
  };
}

interface AnalysisReportRequest {
  prompt: string;
  title: string;
  topic: string;
}

const analysisReportGenerationTerms = ['生成', '输出', '制作', '创建', '形成', '整理', '产出', '做一份', '做一个', '做个', '出一份', '出一个', '出个', '给我一份'];
const analysisReportIntentTerms = ['分析报告', '经营报告', '运营报告', '统计报告', '数据报告', '专题报告'];
const analysisReportDomainTerms = ['分析', '统计', '经营', '运营', '异常', '风险', '预警', '运单', '物流', '承运商', '时效', '轨迹', '停车', '复盘', '洞察'];

function resolveAnalysisReportTopic(prompt: string) {
  if (/(GPS|轨迹|定位真实性|造假)/i.test(prompt)) return '车辆轨迹真实性';
  if (/(停车|停留|长停)/.test(prompt)) return '异常停车风险';
  if (/(承运商|承运单位|物流商)/.test(prompt)) return '承运商履约';
  if (/(时效|到货|晚到|预计到达|ETA)/i.test(prompt)) return '在途运输时效';
  if (/(异常|风险|预警)/.test(prompt)) return '今日在途异常风险';
  if (/(运单|在途|运输)/.test(prompt)) return '在途运单运营';
  return '物流经营综合';
}

function extractAnalysisReportRequest(raw: string): AnalysisReportRequest | null {
  const prompt = raw.trim();
  const compactPrompt = prompt.replace(/\s+/g, '');
  const hasGenerationAction = analysisReportGenerationTerms.some((term) => compactPrompt.includes(term));
  const hasNamedReportIntent = analysisReportIntentTerms.some((term) => compactPrompt.includes(term));
  const hasReportWithDomain = compactPrompt.includes('报告') && analysisReportDomainTerms.some((term) => compactPrompt.includes(term));
  const hasImpliedReport = analysisReportDomainTerms.some((term) => compactPrompt.includes(term)) && /(?:给我一份|做一份|做一个|做个|出一份|出一个|出个)/.test(compactPrompt);
  if (!hasGenerationAction || (!hasNamedReportIntent && !hasReportWithDomain && !hasImpliedReport)) return null;

  const topic = resolveAnalysisReportTopic(compactPrompt);
  return {
    prompt,
    topic,
    title: `${topic}分析报告`,
  };
}

function createAnalysisReportProcessMessage(request: AnalysisReportRequest): ChatMessage {
  return {
    role: 'agent',
    title: '经营分析报告生成',
    status: '已完成',
    text: `正在围绕“${request.topic}”构建经营分析报告。`,
    progressMode: true,
    steps: [
      { title: '识别分析问题', text: `识别分析主题、统计周期和核心指标：${request.topic}。` },
      { title: '汇聚经营数据', text: '读取在途运单、车辆定位、轨迹、承运商及风险事件数据。', skill: '大卡鹰眼' },
      { title: '执行经营分析', text: '统一指标口径，分析趋势、风险构成、线路与承运商表现。', skill: '经营分析参谋' },
      { title: '生成可视化报告', text: '生成指标卡、趋势图、风险分布、排名明细和经营建议。', skill: '经营分析参谋' },
    ],
    result: `已完成《${request.title}》。大卡鹰眼汇聚 128 单在途运单及相关轨迹、风险事件，经营分析参谋识别出 17 单异常和 6 单高风险运单。`,
    link: {
      kind: 'analysisReport',
      label: `查看《${request.title}》`,
      prompt: request.prompt,
      title: request.title,
      topic: request.topic,
      description: '经营分析参谋 · 大卡鹰眼生成',
      url: '#analysis-report',
    },
  };
}

const knowledgeBaseIntentTerms = ['知识库', '制度', 'sop', '规范', '办法', '赔付', '理赔', '考核', '合同', '案例'];
const knowledgeBaseScopeTerms: Record<string, string> = {
  案例库: '案例库',
  案例: '案例库',
  合同与赔付标准: '合同与赔付标准',
  赔付: '合同与赔付标准',
  理赔: '合同与赔付标准',
  合同: '合同与赔付标准',
  '运营制度/SOP': '运营制度/SOP',
  运营制度: '运营制度/SOP',
  SOP: '运营制度/SOP',
  制度: '运营制度/SOP',
  规范: '运营制度/SOP',
  办法: '运营制度/SOP',
  考核: '运营制度/SOP',
};

interface KnowledgeBaseAnswer {
  question: string;
  answer: string;
  sources: { name: string; summary: string }[];
}

const knowledgeBaseAnswers: KnowledgeBaseAnswer[] = [
  {
    question: '赔付',
    answer:
      '根据《货损货差赔付标准》第 3.2 条，当运输过程中发生货物损坏、短缺或延误时，承运方需启动赔付流程。赔付申请材料主要包括四部分：一是原始运单及签收凭证，用于证明运输合同关系和货物交付状态；二是货物异常现场照片，需清晰展示受损部位、包装状态及车牌信息；三是货值证明，如发票、采购合同或报价单，用于核定实际损失金额；四是第三方检验报告，当货值较高或责任存在争议时，需由具备资质的检验机构出具。[1] 赔付比例方面，标准规定在承运方全责情况下，可赔付实际损失的 80%–95%，具体比例根据货物类别、保价金额及合同条款综合确定。若托运方已购买足额保价运输，则按保价金额与实际损失较低者赔付；未保价货物通常按运费 3–7 倍或约定限额赔付，但最高不超过实际损失。[2]',
    sources: [
      { name: '货损货差赔付标准.pdf', summary: '货物损坏、短缺、延误的赔付比例、举证要求和审批流程。' },
      { name: '运输合同模板_通用版.docx', summary: '标准运输合同条款，包含责任边界、异常责任和结算规则。' },
      { name: '承运商服务等级协议SLA.pdf', summary: '不同等级承运商的服务承诺、违约责任和赔付上限。' },
      { name: '在途异常处理SOP_V3.2.pdf', summary: '定义异常停车、轨迹造假、非计划经停等场景的处理流程、责任人和升级规则。' },
      { name: '华东干线在途监控日报模板.xlsx', summary: '日报字段、统计口径及异常运单汇总模板。' },
      { name: '冷链到货时效管理规范.docx', summary: '冷链城配线路的时效要求、温控异常处理及到货确认标准。' },
      { name: '车辆GPS轨迹真实性校验规范.pdf', summary: 'GPS断点、速度跳变、点火状态不一致等异常识别方法。' },
    ],
  },
  {
    question: '非目的地物流园长停 异常停车',
    answer:
      '参考《在途异常处理SOP》第 5 条，当系统识别到车辆在非目的地物流园或货场长时间停靠，且停靠时长超过阈值（默认 60 分钟）时，会自动标记为高风险异常停车。运营人员需在 30 分钟内联系司机核实原因，要求司机提供现场照片、货物封签状态及停靠点 POI 信息，并同步承运商调度进行复核。[1] 处置动作分为三步：第一步，通过智能体或 TMS 确认该停靠点是否为客户授权的中转仓、临时卸货点或维修点；第二步，若未经授权，要求司机说明原因并保留通话录音、微信记录等证据；第三步，根据风险等级决定是否升级至安全部门或客户侧进行人工介入。[2] 典型案例方面，《皖K55821第三方中转仓经停案例》详细复盘了合肥仓→南京仓线路中，车辆在第三方中转仓非合同经停 73 分钟的处置过程。[3]',
    sources: [
      { name: '在途异常处理SOP_V3.2.pdf', summary: '定义异常停车、轨迹造假、非计划经停等场景的处理流程、责任人和升级规则。' },
      { name: '皖K55821第三方中转仓经停案例.pdf', summary: '合肥仓→南京仓线路中，车辆在第三方中转仓非合同经停的处置与复盘。' },
      { name: '非目的地物流园长停处置细则.pdf', summary: '非计划停靠点的识别规则、处置动作和升级流程。' },
      { name: '车辆GPS轨迹真实性校验规范.pdf', summary: 'GPS断点、速度跳变、点火状态不一致等异常识别方法。' },
      { name: '承运商履约考核办法_2026Q3.docx', summary: '承运商KPI指标、评分规则、奖惩标准及月度考核输出模板。' },
      { name: '冷链到货时效管理规范.docx', summary: '冷链城配线路的时效要求、温控异常处理及到货确认标准。' },
      { name: '华东干线在途监控日报模板.xlsx', summary: '日报字段、统计口径及异常运单汇总模板。' },
    ],
  },
  {
    question: '承运商考核 月度考核',
    answer:
      '依据《承运商履约考核办法》第 2 章，承运商月度考核采用百分制，核心指标包括五大类：一是到货准时率，权重 30%；二是异常率，权重 25%；三是轨迹完整率，权重 20%；四是客户投诉率，权重 15%；五是回单及时率，权重 10%。[1] 评分规则上，每个指标设置目标值、警戒值和红线值。达到目标值得满分，介于警戒值与目标值之间按比例扣分，低于警戒值不得分，触及红线值则当月考核直接降级。[2] 考核结果与奖惩直接挂钩：月度评分 90 分以上为 A 级，可获得优先派单权和奖励系数；80–89 分为 B 级，正常结算；70–79 分为 C 级，触发整改通知并限制新线路分配；70 分以下为 D 级，暂停合作并启动清退评估。[3]',
    sources: [
      { name: '承运商履约考核办法_2026Q3.docx', summary: '承运商KPI指标、评分规则、奖惩标准及月度考核输出模板。' },
      { name: '承运商服务等级协议SLA.pdf', summary: '不同等级承运商的服务承诺、违约责任和赔付上限。' },
      { name: '在途异常事件分类与编码.xlsx', summary: '异常事件分类、编码规则及关联责任方定义。' },
      { name: '华东干线在途监控日报模板.xlsx', summary: '日报字段、统计口径及异常运单汇总模板。' },
      { name: '在途异常处理SOP_V3.2.pdf', summary: '定义异常停车、轨迹造假、非计划经停等场景的处理流程、责任人和升级规则。' },
      { name: '车辆GPS轨迹真实性校验规范.pdf', summary: 'GPS断点、速度跳变、点火状态不一致等异常识别方法。' },
      { name: '货损货差赔付标准.pdf', summary: '货物损坏、短缺、延误的赔付比例、举证要求和审批流程。' },
    ],
  },
  {
    question: '轨迹造假',
    answer:
      '根据《沪A12345轨迹造假复核案例》和《在途异常处理SOP》：GPS 出现断点、速度跳变且点火状态与定位连续性不一致时，判定为轨迹可信度异常，需启动轨迹真实性复核并保留证据。[1][2] 处罚结果方面，承运商被认定为严重违约，当月考核直接评为 D 级，暂停新线路分配 3 个月；涉事车辆列入黑名单，6 个月内不得承接高价值货物运输；同时依据《承运商服务等级协议SLA》，对本次异常处以违约金并要求提交书面整改报告。[3]',
    sources: [
      { name: '沪A12345轨迹造假复核案例.pdf', summary: 'GPS断点、速度跳变与点火状态冲突的轨迹造假识别和取证过程。' },
      { name: '在途异常处理SOP_V3.2.pdf', summary: '定义异常停车、轨迹造假、非计划经停等场景的处理流程、责任人和升级规则。' },
      { name: '车辆GPS轨迹真实性校验规范.pdf', summary: 'GPS断点、速度跳变、点火状态不一致等异常识别方法。' },
      { name: '承运商服务等级协议SLA.pdf', summary: '不同等级承运商的服务承诺、违约责任和赔付上限。' },
      { name: '承运商履约考核办法_2026Q3.docx', summary: '承运商KPI指标、评分规则、奖惩标准及月度考核输出模板。' },
      { name: '皖K55821第三方中转仓经停案例.pdf', summary: '合肥仓→南京仓线路中，车辆在第三方中转仓非合同经停的处置与复盘。' },
      { name: '华东干线在途监控日报模板.xlsx', summary: '日报字段、统计口径及异常运单汇总模板。' },
    ],
  },
];

export function hasKnowledgeBaseIntent(raw: string) {
  return knowledgeBaseIntentTerms.some((term) => raw.toLowerCase().includes(term));
}

function resolveKnowledgeBaseScope(raw: string) {
  for (const [term, scope] of Object.entries(knowledgeBaseScopeTerms)) {
    if (raw.includes(term)) return scope;
  }
  return '全部知识库';
}

function matchKnowledgeBaseAnswer(raw: string): KnowledgeBaseAnswer {
  const lowerRaw = raw.toLowerCase();
  const directMatch = knowledgeBaseAnswers.find((item) => item.question.split(' ').some((term) => lowerRaw.includes(term.toLowerCase())));
  if (directMatch) return directMatch;
  return {
    question: raw,
    answer:
      '已从知识库中检索到相关制度与案例。由于问题较宽泛，建议你补充具体场景（如车型、线路、异常类型），或直接使用 @文件夹名 限定检索范围。',
    sources: [
      { name: '在途异常处理SOP_V3.2.pdf', summary: '定义异常停车、轨迹造假、非计划经停等场景的处理流程、责任人和升级规则。' },
      { name: '货损货差赔付标准.pdf', summary: '货物损坏、短缺、延误的赔付比例、举证要求和审批流程。' },
    ],
  };
}

function createKnowledgeBaseProcessMessage(raw: string): ChatMessage {
  const scope = resolveKnowledgeBaseScope(raw);
  const matched = matchKnowledgeBaseAnswer(raw);
  return {
    role: 'agent',
    title: '知识库检索',
    status: '已完成',
    text: `演示知识库示例：正在${scope === '全部知识库' ? '检索全部知识库' : `检索“${scope}”`}，并基于检索结果生成引用回答。`,
    progressMode: true,
    steps: [
      { title: '解析检索范围', text: scope === '全部知识库' ? '未限定文件夹，默认检索全部知识库。' : `识别到限定范围：${scope}。` },
      { title: '查找相关内容', text: '查找与当前问题相关的制度和案例，筛选可引用的内容。', skill: '知识库检索' },
      { title: '生成引用回答', text: '结合召回片段生成回答，并标注来源文件名与 80 字摘要。' },
    ],
    result: `以下为演示知识库内容。\n\n${matched.answer}`,
    sources: matched.sources,
  };
}

function formatFileTimestamp(date: Date) {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}_${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

function createSpreadsheetResultFile(sourceFileName: string): AgentResultFile {
  const sourceBaseName = sourceFileName.replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|]/g, '_') || '运单表';
  return {
    name: `${sourceBaseName}_智能补全_${formatFileTimestamp(new Date())}.xlsx`,
    url: '/demo/waybill-fill-result.xlsx',
  };
}

function clearAgentProcessTimers() {
  agentProcessTimers.forEach((timer) => clearTimeout(timer));
  agentProcessTimers = [];
}

function createWarningProcessMessage(result: string, status = '已完成', steps = warningProcessSteps): ChatMessage {
  return {
    role: 'agent',
    title: '在途预警深度处理',
    status,
    text: '',
    steps,
    result,
  };
}

function createOrderEventProcessMessage(result: string, status = '已完成', steps = orderEventProcessSteps): ChatMessage {
  return {
    role: 'agent',
    title: '单票异常停车分析',
    status,
    text: '',
    steps,
    result,
  };
}

/** 与 `linglongData` 一致：选项式 state / getters / actions */
export const agentWorkData = defineStore('agentWork', {
  state: () => {
    const defaultCargoDateRange = createDefaultRecentWeekDateRange();
    const projectChats = restoreProjectChats();
    return {
      ordersStartDate: defaultOrdersDateRange.start,
      ordersEndDate: defaultOrdersDateRange.end,
      projects: restoreMonitoringProjects(restoreOrdinaryTaskProjects(restoreMailboxProjects([...projectsSeed, ...shipperScenarioProjects, monitoringProject]))).map((project) => ({ ...project, skillIds: ensureRequiredMonitorSkills(migrateCapacitySkillIds(project.skillIds ?? [])) })) as Project[],
      projectChats,
      workspaceOwner: '', defaultProjectId: '', composerSession: 0, lastChat: {} as Record<string,string>, blankDrafts: {} as Record<string,string>,
      scenarioOrders: { PSC2: shipperMonitorOrders } as Record<string, Order[]>,
      ordersDateRangeBeforeScenario: null as { start: string; end: string } | null,
      recentConversations: conversationSeeds.map((conversation) => ({
        ...conversation,
        messages: conversation.messages.map((message) => ({ ...message })),
      })) as AgentConversation[],
      tmsSyncCustomers: loadTmsSyncCustomers(),
      currentProjectId: projectsSeed[0]!.id,
      currentConversationId: '',
      activeVehicleQueryId: '',
      workspaceMode: 'project' as AgentWorkspaceMode,
      showProjectModal: false,
      downloadTask: null as DownloadTask | null,
      selectedOrder: { ...ordersSeedData[0]! } as Order,
      agentInput: '',
      agentMessages: cloneChatMessages(projectChats[projectsSeed[0]!.id] ?? projectWelcomeMessages),
      rightPanel: 'overview',
      externalH5Title: '',
      externalH5Url: '',
      analysisReportPrompt: '',
      analysisReportTitle: '',
      analysisReportTopic: '',
      ordersRiskFilter: '全部',
      ordersStatusFilter: '全部',
      ordersKeyword: '',
      riskOrdersRisk: '全部异常',
      riskOrdersSource: '全部来源',
      riskOrdersKeyword: '',
      detailView: 'agent' as 'agent' | 'rule',
      detailOnlyAbnormal: false,
      cargoSources: cargoSeedData.map((cargo) => ({
        ...cargo,
        loadAddresses: cargo.loadAddresses.map((address) => ({ ...address })),
        unloadAddresses: cargo.unloadAddresses.map((address) => ({ ...address })),
        platformPublications: cargo.platformPublications.map((publication) => ({ ...publication })),
        price: { ...cargo.price },
        tags: [...cargo.tags],
        truckLengths: [...cargo.truckLengths],
        truckTypes: [...cargo.truckTypes],
      })) as StandardCargo[],
      cargoQuotes: cargoQuoteSeedData.map((quote) => ({
        ...quote,
        comments: [...quote.comments],
      })) as CargoQuote[],
      privateCapacity: privateCapacitySeedData.map((capacity) => ({
        ...capacity,
        routes: [...capacity.routes],
      })) as PrivateCapacity[],
      cargoKeyword: '',
      cargoStatusFilter: '全部',
      cargoSourceFilter: '全部',
      cargoStartDate: defaultCargoDateRange.start,
      cargoEndDate: defaultCargoDateRange.end,
      cargoPage: 1,
      cargoPageSize: 20,
      quoteKeyword: '',
      quoteTypeFilter: '全部',
      quotePlatformFilter: '全部',
      quoteStatusFilter: '全部',
      quoteStartDate: defaultCargoDateRange.start,
      quoteEndDate: defaultCargoDateRange.end,
      quotePage: 1,
      quotePageSize: 20,
      privateCapacityKeyword: '',
      privateCapacityLoadStateFilter: '全部',
      /** 演示数据，只读引用 */
      ordersSeed: ordersSeedData,
    };
  },
  getters: {
    activeChatContext(state): ChatMessage[] {
      return state.workspaceMode === 'project' ? activeConversationContext(state.agentMessages) : state.agentMessages;
    },
    isChatOutputBusy(state): boolean {
      return conversationBusy(state.agentMessages);
    },
    currentProjectOrders(state): Order[] {
      const monitoring = usePhase1();
      const tracked = monitoring.orders.filter(order => order.projectId === state.currentProjectId);
      const records = tracked.map(order => monitoringOrder(order, monitoring.anomalies.filter(item => item.orderId === order.id && item.status === 'active').map(item => item.kind), monitoring.events.some(event => event.orderId === order.id && event.assessment?.verdict === 'reasonable')));
      if (this.currentProject.solidWaste) return [...useWaste().orders, ...records];
      if (state.currentProjectId === monitoringProject.id || state.currentProjectId === state.defaultProjectId) return records;
      return shipperScenarioProjects.some(project => project.id === state.currentProjectId)
        ? [...(state.scenarioOrders[state.currentProjectId] ?? []), ...records]
        : [...state.ordersSeed, ...records];
    },
    unprocessedTmsSyncCustomerCount(state): number {
      return state.tmsSyncCustomers.filter((customer) => customer.status === '未处理').length;
    },
    currentProject(state): Project {
      return state.projects.find((p) => p.id === state.currentProjectId) ?? state.projects[0]!;
    },
    currentConversation(state): AgentConversation | null {
      return state.recentConversations.find(c => c.id === state.currentConversationId && c.projectId === state.currentProjectId) ?? null;
    },
    ordersFiltered(state): Order[] {
      return this.currentProjectOrders.filter(
        (o) =>
          (state.ordersRiskFilter === '全部' || (o.risk === state.ordersRiskFilter && !(state.ordersRiskFilter==='无风险'&&o.riskTags?.length)) || o.riskTags?.includes(state.ordersRiskFilter)) &&
          (state.ordersStatusFilter === '全部' || o.status === state.ordersStatusFilter) &&
          (!state.ordersStartDate || getOrderStartDate(o) >= state.ordersStartDate) &&
          (!state.ordersEndDate || getOrderStartDate(o) <= state.ordersEndDate) &&
          (state.ordersKeyword === '' || `${o.id}${o.plate}${o.carrier}${o.route}`.includes(state.ordersKeyword)),
      );
    },
    riskOrdersFiltered(state): Order[] {
      const keyword = state.riskOrdersKeyword.trim().toLowerCase();
      return getRiskOrders(this.currentProjectOrders)
        .filter((o) => state.riskOrdersRisk === '全部异常' || o.risk === state.riskOrdersRisk || o.riskTags?.includes(state.riskOrdersRisk))
        .filter((o) => state.riskOrdersSource === '全部来源' || o.source.includes(state.riskOrdersSource))
        .filter((o) => !state.ordersStartDate || getOrderStartDate(o) >= state.ordersStartDate)
        .filter((o) => !state.ordersEndDate || getOrderStartDate(o) <= state.ordersEndDate)
        .filter(
          (o) =>
            keyword === '' ||
            `${o.id}${o.plate}${o.driver}${o.carrier}${o.route}${o.factory}${o.issue}${o.source}${o.risk}${o.status}`.toLowerCase().includes(keyword),
        );
    },
    riskOrdersSummary(): string {
      return summarizeOrders(this.riskOrdersFiltered);
    },
    visibleRightPanel(state): string {
      return ['overview', 'risk', 'orderEvent', 'externalH5', 'analysisReport'].includes(state.rightPanel) ? state.rightPanel : 'overview';
    },
    timelineEvents(state): TimelineEvent[] {
      if (this.currentProject.solidWaste && state.selectedOrder.id === caseId) {
        return sampleTimeline(state.selectedOrder.startTime).filter(e => !state.detailOnlyAbnormal || e.type !== 'normal');
      }
      if (this.currentProject.solidWaste) {
        const waste = useWaste();
        const trip = waste.byId.get(state.selectedOrder.id);
        if (trip) {
          const list = timeline(trip, waste.now, waste.findings.get(trip.id), waste.reviews[trip.id]);
          return state.detailOnlyAbnormal ? list.filter(e => e.type !== 'normal') : list;
        }
      }
      const monitoring = usePhase1();
      if (monitoring.orders.some(order => order.id === state.selectedOrder.id)) {
        const events: TimelineEvent[] = monitoring.events.filter(event => event.orderId === state.selectedOrder.id).flatMap((event, index): TimelineEvent[] => {
          if (event.type === 'fence') return [];
          const alert = monitoring.anomalies.find(item => item.eventId === event.id);
          return [{ id: index + 1, type: alert ? 'stop' : 'normal', title: eventNames[event.type], time: dateText(event.occurredAt), place: event.address, desc: event.result, agent: event.assessment?.reason, agentVerdict: alert ? '高风险' : event.phase === 'recovered' ? '已恢复' : event.assessment?.verdict === 'reasonable' ? '低风险' : undefined, agentTone: alert ? 'red' : 'green' }];
        });
        return state.detailOnlyAbnormal ? events.filter(event => event.type !== 'normal') : events;
      }
      if (state.detailOnlyAbnormal) return timelineSeed.filter((e) => e.type !== 'normal');
      return timelineSeed;
    },
    currentDetailOrder(state): Order {
      if (this.currentProject.solidWaste) return this.currentProjectOrders.find(o => o.id === state.selectedOrder.id) ?? state.selectedOrder;
      const monitoring = usePhase1();
      const order = monitoring.orders.find(item => item.id === state.selectedOrder.id);
      if (order) return monitoringOrder(order, monitoring.anomalies.filter(item => item.orderId === order.id && item.status === 'active').map(item => item.kind), monitoring.events.some(event => event.orderId === order.id && event.assessment?.verdict === 'reasonable'));
      return state.selectedOrder ?? state.ordersSeed[0]!;
    },
    cargoSourcesFiltered(state): StandardCargo[] {
      const keyword = state.cargoKeyword.trim().toLowerCase();
      return state.cargoSources
        .filter(
          (cargo) =>
            cargo.projectId === state.currentProjectId &&
            (state.cargoStatusFilter === '全部' || cargo.status === state.cargoStatusFilter) &&
            (state.cargoSourceFilter === '全部' || cargo.sourceType === state.cargoSourceFilter) &&
            (!state.cargoStartDate || cargo.createdAt.slice(0, 10) >= state.cargoStartDate) &&
            (!state.cargoEndDate || cargo.createdAt.slice(0, 10) <= state.cargoEndDate) &&
            (!keyword ||
              `${cargo.id}${cargo.externalCargoNo}${cargo.cargoName}${cargo.sourceSystem}${cargo.loadAddresses.map((item) => item.detail).join('')}${cargo.unloadAddresses
                .map((item) => item.detail)
                .join('')}`
                .toLowerCase()
                .includes(keyword)),
        )
        .sort((left, right) => right.createdAt.localeCompare(left.createdAt) || right.id.localeCompare(left.id));
    },
    cargoSourcesPaginated(): StandardCargo[] {
      const startIndex = (this.cargoPage - 1) * this.cargoPageSize;
      return this.cargoSourcesFiltered.slice(startIndex, startIndex + this.cargoPageSize);
    },
    cargoTotalPages(): number {
      return Math.max(1, Math.ceil(this.cargoSourcesFiltered.length / this.cargoPageSize));
    },
    cargoQuotesFiltered(state): CargoQuote[] {
      const keyword = state.quoteKeyword.trim().toLowerCase();
      return state.cargoQuotes
        .filter((quote) => {
          const cargo = state.cargoSources.find((item) => item.id === quote.cargoId);
          return (
            cargo?.projectId === state.currentProjectId &&
            (state.quoteTypeFilter === '全部' || quote.type === state.quoteTypeFilter) &&
            (state.quotePlatformFilter === '全部' || quote.sourcePlatform === state.quotePlatformFilter) &&
            (state.quoteStatusFilter === '全部' || quote.status === state.quoteStatusFilter) &&
            (!state.quoteStartDate || quote.createdAt.slice(0, 10) >= state.quoteStartDate) &&
            (!state.quoteEndDate || quote.createdAt.slice(0, 10) <= state.quoteEndDate) &&
            (!keyword ||
              `${quote.id}${quote.cargoId}${quote.driverName}${quote.truckNo}${quote.location}${quote.sourcePlatform}${cargo?.cargoName ?? ''}${cargo?.externalCargoNo ?? ''}`
                .toLowerCase()
                .includes(keyword))
          );
        })
        .sort((left, right) => right.createdAt.localeCompare(left.createdAt) || right.id.localeCompare(left.id));
    },
    cargoQuotesPaginated(): CargoQuote[] {
      const startIndex = (this.quotePage - 1) * this.quotePageSize;
      return this.cargoQuotesFiltered.slice(startIndex, startIndex + this.quotePageSize);
    },
    quoteTotalPages(): number {
      return Math.max(1, Math.ceil(this.cargoQuotesFiltered.length / this.quotePageSize));
    },
    privateCapacityFiltered(state): PrivateCapacity[] {
      const keyword = state.privateCapacityKeyword.trim().toLowerCase();
      return state.privateCapacity.filter(
        (capacity) =>
          (state.privateCapacityLoadStateFilter === '全部' || capacity.loadState === state.privateCapacityLoadStateFilter) &&
          (!keyword ||
            `${capacity.driverName}${capacity.truckNo}${capacity.carrierName}${capacity.baseCity}${capacity.currentLocation}${capacity.predictedDestination ?? ''}${capacity.routes.join('')}`
              .toLowerCase()
              .includes(keyword)),
      );
    },
    detailInfoRows(): { danger: boolean; label: string; value: string }[] {
      const o = this.currentDetailOrder;
      return [
        { label: '运单', value: o.id, danger: false },
        { label: '车牌', value: o.plate, danger: false },
        { label: '司机', value: o.driver, danger: false },
        { label: '承运商', value: o.carrier, danger: false },
        { label: '状态', value: o.status, danger: false },
        { label: '风险', value: o.risk, danger: o.risk === '高风险' },
      ];
    },
  },
  actions: {
    focusCargoQuotes(cargoId: string) {
      this.quoteKeyword = cargoId;
      this.quoteTypeFilter = '全部';
      this.quotePlatformFilter = '全部';
      this.quoteStatusFilter = '全部';
      this.quoteStartDate = '';
      this.quoteEndDate = '';
      this.quotePage = 1;
    },
    resetQuoteFilters() {
      const defaultQuoteDateRange = createDefaultRecentWeekDateRange();
      this.quoteKeyword = '';
      this.quoteTypeFilter = '全部';
      this.quotePlatformFilter = '全部';
      this.quoteStatusFilter = '全部';
      this.quoteStartDate = defaultQuoteDateRange.start;
      this.quoteEndDate = defaultQuoteDateRange.end;
      this.quotePage = 1;
    },
    ensureCargoDateRange() {
      const defaultCargoDateRange = createDefaultRecentWeekDateRange();
      if (!this.cargoStartDate) this.cargoStartDate = defaultCargoDateRange.start;
      if (!this.cargoEndDate) this.cargoEndDate = defaultCargoDateRange.end;
    },
    publishCargo(cargoId: string) {
      const cargo = this.cargoSources.find((item) => item.id === cargoId && item.projectId === this.currentProjectId);
      if (!cargo) return;
      if (cargo.status === '已派车') return;
      if (cargo.status === '待完善') {
        ElMessage.warning('货源必填字段尚未完善，请先通过对话确认缺失信息');
        return;
      }
      const updatedAt = new Date().toLocaleString('sv-SE').slice(0, 16);
      cargo.status = '发布中';
      cargo.updatedAt = updatedAt;
      cargo.platformPublications = cargo.platformPublications.map((publication) => ({
        ...publication,
        externalCargoId: publication.externalCargoId || `${publication.platform === '大卡' ? 'DK' : 'MB'}${Date.now()}`,
        publishedAt: publication.publishedAt || updatedAt,
        status: '发布中',
        updatedAt,
      }));
      ElMessage.success('演示：已发布到大卡，并同步到已配置的满帮运掌柜账号');
    },
    offlineCargo(cargoId: string) {
      const cargo = this.cargoSources.find((item) => item.id === cargoId && item.projectId === this.currentProjectId);
      if (!cargo) return;
      if (cargo.status === '已派车') return;
      cargo.status = '已下架';
      cargo.updatedAt = new Date().toLocaleString('sv-SE').slice(0, 16);
      cargo.platformPublications = cargo.platformPublications.map((publication) => ({
        ...publication,
        status: publication.status === '未发布' ? publication.status : '已下架',
        updatedAt: new Date().toLocaleString('sv-SE').slice(0, 16),
      }));
      ElMessage.success('演示：大卡与满帮货源已同步下架');
    },
    refreshCargoSources() {
      this.cargoSources = this.cargoSources.map((cargo) =>
        cargo.projectId === this.currentProjectId && cargo.sourceType === '客户系统'
          ? {
              ...cargo,
              sourceUpdatedAt: new Date().toLocaleString('sv-SE').slice(0, 16),
              syncMessage: cargo.status === '已派车' ? '源系统已派车，平台货源保持下架' : '已监听源系统，未发现待同步变更',
            }
          : cargo,
      );
      ElMessage.success('演示：客户系统货源状态同步完成');
    },
    importCargoFile(fileName: string) {
      const template = cargoSeedData[2]!;
      const id = `CG${Date.now()}`;
      this.cargoSources = [
        {
          ...template,
          id,
          projectId: this.currentProjectId,
          externalCargoNo: `IMPORT-${Date.now()}`,
          sourceSystem: fileName,
          sourceUpdatedAt: new Date().toLocaleString('sv-SE').slice(0, 16),
          createdAt: new Date().toLocaleString('sv-SE').slice(0, 16),
          updatedAt: new Date().toLocaleString('sv-SE').slice(0, 16),
          loadAddresses: template.loadAddresses.map((address) => ({ ...address })),
          unloadAddresses: template.unloadAddresses.map((address) => ({ ...address })),
          platformPublications: template.platformPublications.map((publication) => ({ ...publication, updatedAt: new Date().toLocaleString('sv-SE').slice(0, 16) })),
          price: { ...template.price },
          tags: [...template.tags],
          truckLengths: [...template.truckLengths],
          truckTypes: [...template.truckTypes],
        },
        ...this.cargoSources,
      ];
      ElMessage.success(`演示：已解析 ${fileName}，1 条货源需要补充卸货时间`);
    },
    updateImportedCargo(
      cargoId: string,
      updates: {
        cargoName: string;
        chargeUnit: StandardCargo['price']['chargeUnit'];
        findMode: StandardCargo['price']['findMode'];
        freightFen: number;
        loadAddress: string;
        loadTimeEnd: string;
        loadTimeStart: string;
        maxWeight?: number;
        minWeight?: number;
        packageType: string;
        remark: string;
        truckLength: string;
        truckNumber: number;
        truckType: string;
        unloadAddress: string;
        unloadTime: string;
      },
    ) {
      const cargo = this.cargoSources.find((item) => item.id === cargoId && item.projectId === this.currentProjectId && item.sourceType === 'Excel导入');
      if (!cargo || cargo.status === '已派车') {
        ElMessage.warning('仅支持编辑未派车的 Excel 导入货源');
        return;
      }
      const updatedAt = new Date().toLocaleString('sv-SE').slice(0, 16);
      cargo.cargoName = updates.cargoName;
      cargo.packageType = updates.packageType;
      cargo.loadAddresses = cargo.loadAddresses.map((address, index) => (index === 0 ? { ...address, detail: updates.loadAddress } : address));
      cargo.unloadAddresses = cargo.unloadAddresses.map((address, index) => (index === 0 ? { ...address, detail: updates.unloadAddress } : address));
      cargo.loadTimeStart = updates.loadTimeStart;
      cargo.loadTimeEnd = updates.loadTimeEnd;
      cargo.unloadTime = updates.unloadTime;
      cargo.minWeight = updates.minWeight;
      cargo.maxWeight = updates.maxWeight;
      cargo.truckTypes = [updates.truckType];
      cargo.truckLengths = [updates.truckLength];
      cargo.truckNumber = updates.truckNumber;
      cargo.price = {
        ...cargo.price,
        findMode: updates.findMode,
        chargeUnit: updates.chargeUnit,
        freightFen: updates.freightFen,
        showPrice: updates.freightFen > 0,
      };
      cargo.remark = updates.remark;
      cargo.status = '发布中';
      cargo.syncStatus = '正常';
      cargo.syncMessage = 'Excel 货源已编辑，最新版本已重新发布';
      cargo.tags = cargo.tags.filter((tag) => !tag.startsWith('待补充'));
      cargo.updatedAt = updatedAt;
      cargo.sourceUpdatedAt = updatedAt;
      cargo.platformPublications = cargo.platformPublications.map((publication) => ({
        ...publication,
        externalCargoId: publication.externalCargoId || `${publication.platform === '大卡' ? 'DK' : 'MB'}${Date.now()}`,
        publishedAt: publication.publishedAt || updatedAt,
        status: '发布中',
        updatedAt,
      }));
      ElMessage.success('演示：Excel 货源已保存，并重新发布到大卡及已配置的满帮账号');
    },
    updateQuoteStatus(quoteId: string, status: CargoQuote['status']) {
      const quote = this.cargoQuotes.find((item) => item.id === quoteId);
      if (!quote || quote.status === '已合作') return;
      const cargo = this.cargoSources.find(item => item.id === quote.cargoId && item.projectId === this.currentProjectId);
      if (!cargo || cargo.status === '已派车') return;
      quote.status = status;
      ElMessage.success(status === '已联系' ? '已记录联系状态' : '报价状态已更新');
    },
    dispatchQuote(quoteId: string) {
      const quote = this.cargoQuotes.find((item) => item.id === quoteId);
      if (!quote) return;
      const cargo = this.cargoSources.find((item) => item.id === quote.cargoId && item.projectId === this.currentProjectId);
      if (!cargo || cargo.status !== '发布中') return;
      quote.status = '已合作';
      if (cargo) {
        cargo.status = '已派车';
        cargo.updatedAt = new Date().toLocaleString('sv-SE').slice(0, 16);
        cargo.platformPublications = cargo.platformPublications.map((publication) => ({
          ...publication,
          status: publication.status === '未发布' ? publication.status : '已下架',
          updatedAt: new Date().toLocaleString('sv-SE').slice(0, 16),
        }));
      }
      ElMessage.success(`演示：已确认 ${quote.driverName}，派车信息已回写客户业务系统并同步下架货源`);
    },
    importPrivateCapacityFile(fileName: string) {
      const id = `PC202608${String(this.privateCapacity.length + 1).padStart(3, '0')}`;
      this.privateCapacity = [
        {
          id,
          driverName: '周明',
          driverPhone: '150****6371',
          truckNo: '豫Q5***7',
          truckType: '高栏',
          truckLength: '13米',
          carrierName: '驻马店鸿运物流',
          baseCity: '河南·驻马店',
          routes: ['驻马店—北京', '驻马店—西安'],
          currentLocation: '驻马店市驿城区中原大道附近',
          positionTime: new Date().toLocaleString('sv-SE').slice(0, 16),
          predictedDestination: '河南省驻马店市遂平县',
          destinationProbability: 58,
          predictedArrivalTime: new Date().toLocaleString('sv-SE').slice(0, 16),
          loadState: '空载',
          loadStateUpdatedAt: new Date().toLocaleString('sv-SE').slice(0, 16),
          source: 'Excel导入',
          updatedAt: new Date().toLocaleString('sv-SE').slice(0, 16),
        },
        ...this.privateCapacity,
      ];
      ElMessage.success(`演示：已从 ${fileName} 导入 1 条熟车运力`);
    },
    initializeWorkspace(skillIds:string[], examples:Omit<AgentConversation,'projectId'>[]) {
      const user=workspaceUser();
      if(this.workspaceOwner===user)return;
      if(this.workspaceOwner){clearAgentProcessTimers();this.$reset();}
      this.workspaceOwner=user;
      const saved=readWorkspace(user);
      const initial=defaultWorkspaceProject(skillIds,saved?.defaultId);
      this.defaultProjectId=initial.id;
      const projects=this.projects.filter(p=>!p.id.startsWith('PDEFAULT-') && (!saved || saved.projects.some(item=>item.id===p.id)));
      for(const item of saved?.projects || []){
        const index=projects.findIndex(p=>p.id===item.id);
        if(index>=0)projects[index]={...projects[index]!,...item};
        else projects.push({...item,tmsUrl:'项目技能',tmsUser:''});
      }
      const home={...initial,...projects.find(p=>p.id===this.defaultProjectId)};
      this.projects=[home,...projects.filter(p=>p.id!==home.id)];
      if (!saved?.wasteSeeded) {
        this.projects = this.projects.filter(p => p.id !== plantId);
        this.projects.splice(1, 0, {
          ...defaultWorkspaceProject([...skillIds, ...wasteSkills.map(s => s.id)], plantId),
          solidWaste: true, name: '华东一厂 · 固废外运', status: '已连接', sync: '已同步', keyword: '电厂固废',
          quickPrompts: ['最近哪儿老有灰罐车停', '昨天短收了多少', '环保平台还有哪些没传上去'],
        });
      }
      // Older workspaces saved a snapshot of the full skill catalog. Do not
      // expand projects whose owners selected only a subset.
      if (skillIds.includes(historySkillId)) {
        for (const project of this.projects) {
          const enabled = new Set(project.skillIds);
          if (enabled.has(historySkillId)) continue;
          if (project.id === home.id || skillIds.every(id => id === historySkillId || enabled.has(id))) {
            project.skillIds = [...enabled, historySkillId];
          }
        }
      }
      this.lastChat=saved?.lastChat || {};
      this.blankDrafts=saved?.blankDrafts || {};
      const legacy: Record<string, ChatMessage[]> = this.projectChats;
      const imported = !saved && Object.keys(legacy).length && claimLegacyChats(user)
        ? Object.entries(legacy).flatMap(([projectId, messages]) => {
          const first = messages.find(m => m.role === 'user');
          return first && projects.some(p => p.id === projectId)
            ? [{id:'legacy:'+projectId, projectId, title:first.text.slice(0,40), updatedAt:'', messages}] : [];
        }) : [];
      for (const c of imported) this.lastChat[c.projectId]=c.id;
      this.recentConversations=saved?.conversations ?? [
        ...imported,
        ...examples.map(c=>({...c,projectId:home.id,messages:cloneChatMessages(c.messages)})),
      ];
      this.currentProjectId=this.projects.find(p=>p.id===saved?.selected)?.id || home.id;
      if (this.currentProject.solidWaste) {
        this.ordersDateRangeBeforeScenario = { ...defaultOrdersDateRange };
        this.enterWasteProject();
      }
      this.restoreProjectSession();
      this.persistWorkspace();
    },
    persistWorkspace() {
      if(!this.workspaceOwner)return;
      saveWorkspace(this.workspaceOwner,{wasteSeeded:true,defaultId:this.defaultProjectId,selected:this.currentProjectId,lastChat:this.lastChat,
        blankDrafts:this.blankDrafts,conversations:this.recentConversations,projects:this.projects.map(({tmsUrl,tmsUser,...p})=>p)});
    },
    persistActiveConversationMessages() {
      const c=this.currentConversation;
      if(c && c.projectId===this.currentProjectId){c.messages=snapshotMessages(this.agentMessages); c.draft=this.agentInput;}
      else if(!this.currentConversationId)this.blankDrafts[this.currentProjectId]=this.agentInput;
      this.persistWorkspace();
    },
    restoreProjectSession() {
      this.composerSession++;
      this.workspaceMode='project';
      const c=this.recentConversations.find(c=>c.id===this.lastChat[this.currentProjectId] && c.projectId===this.currentProjectId);
      this.currentConversationId=c?.id || '';
      this.agentMessages=c?cloneChatMessages(c.messages):[];
      this.agentInput=c ? c.draft || '' : this.blankDrafts[this.currentProjectId] || '';
      this.rightPanel='overview';
    },
    startNewConversation(prompt='') {
      this.persistActiveConversationMessages();
      this.composerSession++;
      clearAgentProcessTimers();
      this.workspaceMode='project';
      this.currentConversationId='';
      this.lastChat[this.currentProjectId]='';
      this.agentMessages=[];
      this.blankDrafts[this.currentProjectId]=this.agentInput=prompt;
      this.rightPanel='overview';
      this.persistWorkspace();
    },
    openConversation(id:string) {
      const c=this.recentConversations.find(c=>c.id===id && c.projectId===this.currentProjectId);
      if(!c || this.currentConversationId===id)return;
      this.persistActiveConversationMessages();
      clearAgentProcessTimers();
      this.lastChat[this.currentProjectId]=id;
      this.restoreProjectSession();
      this.persistWorkspace();
    },
    renameConversation(id:string,title:string) {
      const c=this.recentConversations.find(c=>c.id===id && c.projectId===this.currentProjectId);
      if(c && title.trim()){c.title=title.trim();this.persistWorkspace();}
    },
    deleteConversation(id:string) {
      if(!this.recentConversations.some(c=>c.id===id && c.projectId===this.currentProjectId))return false;
      this.recentConversations=this.recentConversations.filter(c=>c.id!==id);
      if(this.currentConversationId===id)this.startNewConversation();
      else this.persistWorkspace();
      return true;
    },
    ensureExampleConversation(id:string,title:string,messages:ChatMessage[]) {
      if(!this.recentConversations.some(c=>c.id===id))this.recentConversations.unshift({id,title,projectId:this.currentProjectId,messages:cloneChatMessages(messages),updatedAt:'刚刚'});
    },
    startExampleConversation(title:string,messages:ChatMessage[]) {
      const id=workspaceId();
      this.ensureExampleConversation(id,title,messages);this.openConversation(id);
    },
    ensureConversationStarted(text=this.agentInput) {
      const c=this.currentConversation;
      if(c && c.projectId===this.currentProjectId){
        this.recentConversations=[c,...this.recentConversations.filter(item=>item.id!==c.id)];c.updatedAt='刚刚';return;
      }
      const id=workspaceId();
      this.recentConversations.unshift({id,projectId:this.currentProjectId,title:text.trim().split('\n')[0]?.slice(0,40) || '新对话',updatedAt:'刚刚',messages:[]});
      this.lastChat[this.currentProjectId]=this.currentConversationId=id;
      this.blankDrafts[this.currentProjectId]='';
    },
    submitTmsSyncCustomer(payload: Pick<TmsSyncCustomer, 'account' | 'enterpriseCid' | 'password' | 'systemUrl' | 'userPhone'>) {
      const now = new Date();
      this.tmsSyncCustomers = [
        {
          ...payload,
          id: `TMSC${now.getTime()}`,
          status: '未处理',
          submittedAt: formatTmsSyncCustomerTime(now),
        },
        ...this.tmsSyncCustomers,
      ];
      persistTmsSyncCustomers(this.tmsSyncCustomers);
    },
    markTmsSyncCustomerProcessed(customerId: string, processedBy: string) {
      const processedAt = formatTmsSyncCustomerTime();
      this.tmsSyncCustomers = this.tmsSyncCustomers.map((customer) =>
        customer.id === customerId
          ? {
              ...customer,
              status: '已处理',
              processedAt,
              processedBy,
            }
          : customer,
      );
      persistTmsSyncCustomers(this.tmsSyncCustomers);
      ElMessage.success('已标记为已处理');
    },
    openExternalH5(url: string, title: string) {
      this.externalH5Url = url;
      this.externalH5Title = title;
      this.rightPanel = 'externalH5';
    },
    openAnalysisReport(title: string, topic: string, prompt: string) {
      this.analysisReportTitle = title;
      this.analysisReportTopic = topic;
      this.analysisReportPrompt = prompt;
      this.rightPanel = 'analysisReport';
    },
    showDefaultRightPanel() {
      this.rightPanel = 'overview';
    },
    setSelectedOrder(order: Order) {
      this.selectedOrder = order;
    },
    startDownloadTask(scope: string) {
      this.downloadTask = { scope, status: '生成中', progress: 35 };
      setTimeout(() => {
        this.downloadTask = { scope, status: '已完成', progress: 100 };
      }, 1200);
    },
    enterWasteProject() {
      const waste = useWaste();
      waste.open(this.currentProjectId);
      this.ordersStartDate = dateOf(periods(waste.now).lastWeek);
      this.ordersEndDate = dateOf(waste.now);
    },
    switchProject(p: Project) {
      clearAgentProcessTimers();
      this.persistActiveConversationMessages();
      const wasScenario = this.currentProject.solidWaste || [...shipperScenarioProjects, monitoringProject].some(project => project.id === this.currentProjectId);
      const isScenario = p.solidWaste || [...shipperScenarioProjects, monitoringProject].some(project => project.id === p.id);
      if (isScenario && !wasScenario) this.ordersDateRangeBeforeScenario = { start: this.ordersStartDate, end: this.ordersEndDate };
      if (!isScenario && wasScenario && this.ordersDateRangeBeforeScenario) {
        this.ordersStartDate = this.ordersDateRangeBeforeScenario.start;
        this.ordersEndDate = this.ordersDateRangeBeforeScenario.end;
        this.ordersDateRangeBeforeScenario = null;
      }
      this.workspaceMode = 'project';
      this.currentConversationId = '';
      this.currentProjectId = p.id;
      if (p.solidWaste) this.enterWasteProject();
      if (p.id === monitoringProject.id) {
        const dates = usePhase1().orders.filter(order => order.projectId === p.id).map(order => dateText(order.createdAt).slice(0, 10)).sort();
        if (dates.length) { this.ordersStartDate = dates[0]!; this.ordersEndDate = dates.at(-1)!; }
      }
      this.restoreProjectSession();
      if (p.id === 'PSC2') {
        this.ordersStartDate = '2026-08-01';
        this.ordersEndDate = '2026-08-01';
      }
      this.persistWorkspace();
      ElMessage.success(`已切换到：${p.name}`);
    },
    openAddProjectModal() {
      this.showProjectModal = true;
    },
    closeAddProjectModal() {
      this.showProjectModal = false;
    },
    addDemoProject(address = '金隅水泥') {
      this.workspaceMode = 'project';
      this.currentConversationId = '';
      this.projects = [
        {
          id: `P00${this.projects.length + 1}`,
          name: '新建演示项目',
          status: '已连接',
          sync: '刚刚',
          total: 0,
          risk: 0,
          tmsUrl: address,
          tmsUser: 'demo_user',
          keyword: '演示',
          statusFilter: '在途',
          skillIds: ensureRequiredMonitorSkills(['spreadsheet-waybill', 'route-risk-expert', 'gps-trace-expert', 'parking-event-expert']),
        },
        ...this.projects,
      ];
      this.closeAddProjectModal();
      ElMessage.success('项目创建成功');
    },
    createImportedWaybillProject(name: string, importedCount: number, sourceFileNames: string[]) {
      const importedRiskCount = Math.max(1, Math.round(importedCount * 0.08));
      const sourceSummary = sourceFileNames.length > 1 ? `表格运单（${sourceFileNames.length} 个文件）` : `表格运单：${sourceFileNames[0] ?? '已导入文件'}`;
      this.projects = [
        {
          id: `PIMP${Date.now()}`,
          name,
          status: '已连接',
          sync: '刚刚',
          total: importedCount,
          risk: importedRiskCount,
          tmsUrl: sourceSummary,
          tmsUser: '文件导入',
          keyword: '导入运单',
          statusFilter: '在途',
          skillIds: ensureRequiredMonitorSkills(['spreadsheet-waybill', 'route-risk-expert', 'gps-trace-expert', 'parking-event-expert']),
        },
        ...this.projects,
      ];
      ElMessage.success(`已创建“${name}”并导入 ${importedCount} 条运单`);
    },
    mergeImportedWaybills(projectId: string, importedCount: number) {
      const targetProject = this.projects.find((project) => project.id === projectId);
      if (!targetProject) {
        ElMessage.warning('目标项目不存在，请重新选择');
        return;
      }
      const importedRiskCount = Math.max(1, Math.round(importedCount * 0.08));
      this.projects = this.projects.map((project) => {
        if (project.id !== projectId) return project;
        return {
          ...project,
          sync: '刚刚',
          total: project.total + importedCount,
          risk: project.risk + importedRiskCount,
          tmsUrl: project.tmsUrl.includes('表格运单') ? project.tmsUrl : `${project.tmsUrl} / 表格运单`,
          skillIds: Array.from(new Set([...(project.skillIds ?? []), 'spreadsheet-waybill'])),
        };
      });
      ElMessage.success(`已将 ${importedCount} 条运单合并到“${targetProject.name}”`);
    },
    addSkillProject(name: string, skillNames: string[], skillIds: string[], mailbox?: ProjectMailbox, authorizedDataSkillIds?: string[]) {
      const projectId = `P${crypto.randomUUID()}`;
      const skillSummary = skillNames.length > 0 ? skillNames.join(' / ') : '内置技能';
      this.persistActiveConversationMessages();
      clearAgentProcessTimers();
      this.projects = [
        {
          id: projectId,
          mailbox: mailbox ? { ...mailbox } : undefined,
          authorizedDataSkillIds: authorizedDataSkillIds ? [...authorizedDataSkillIds] : undefined,
          name,
          status: '已连接',
          sync: '刚刚',
          total: 0,
          risk: 0,
          tmsUrl: skillSummary,
          tmsUser: 'skill_agent',
          keyword: skillNames.slice(0, 2).join('、') || name,
          statusFilter: '在途',
          skillIds: ensureRequiredMonitorSkills(migrateCapacitySkillIds(mailbox ? [...skillIds, mailboxSkill.id] : skillIds)),
        },
        ...this.projects,
      ];
      this.currentProjectId = projectId;
      this.restoreProjectSession();
      this.persistWorkspace();
      persistMailboxProjects(this.projects);
      useAgentDailyTasks().syncProjects(this.projects, this.ordersSeed);
      ElMessage.success('项目创建成功');
      return projectId;
    },
    updateSkillProject(projectId: string, name: string, skillNames: string[], skillIds: string[], mailbox?: ProjectMailbox, authorizedDataSkillIds?: string[]) {
      const skillSummary = skillNames.length > 0 ? skillNames.join(' / ') : '内置技能';
      this.persistActiveConversationMessages();
      clearAgentProcessTimers();
      this.projects = this.projects.map((project) =>
        project.id === projectId
          ? {
              ...project,
              authorizedDataSkillIds: authorizedDataSkillIds ? [...authorizedDataSkillIds] : project.authorizedDataSkillIds,
              mailbox: mailbox ? { ...mailbox } : project.mailbox,
              name,
              tmsUrl: skillSummary,
              tmsUser: project.tmsUser || 'skill_agent',
              keyword: skillNames.slice(0, 2).join('、') || name,
              skillIds: ensureRequiredMonitorSkills(migrateCapacitySkillIds(mailbox || project.mailbox ? [...skillIds, mailboxSkill.id] : skillIds)),
            }
          : project,
      );
      this.currentProjectId = projectId;
      this.restoreProjectSession();
      this.persistWorkspace();
      persistMailboxProjects(this.projects);
      useAgentDailyTasks().syncProjects(this.projects, this.ordersSeed);
      ElMessage.success('项目已更新');
    },
    removeProjectAt(index: number) {
      if(this.projects[index]?.id===this.defaultProjectId){ElMessage.warning('默认项目不能删除');return;}
      if(this.projects[index]?.id===useLingdongSync().defaultProjectId){ElMessage.warning('请先将其他项目设为默认项目，再删除此项目');return;}

      this.projects = this.projects.filter((_, idx) => idx !== index);
      persistMailboxProjects(this.projects);
      useAgentDailyTasks().syncProjects(this.projects, this.ordersSeed);
      if (!this.projects.find((p) => p.id === this.currentProjectId)) {
        if(this.projects[0])this.switchProject(this.projects[0]);
      }
      ElMessage.success('项目已删除');
    },
    refreshProject(project: Project) {
      this.projects = this.projects.map((item) => (item.id === project.id ? { ...item, sync: '刚刚', status: '已连接' } : item));
      ElMessage.success('连接状态已刷新');
    },
    editProject(project: Project) {
      ElMessage.info(`编辑项目：${project.name}`);
    },
    ensureOrdersDateRange() {
      if (this.ordersStartDate && this.ordersEndDate) return;
      this.ordersStartDate = defaultOrdersDateRange.start;
      this.ordersEndDate = defaultOrdersDateRange.end;
    },
    /** 智能体对话：由调用方传入 `navigate`，避免 store 依赖 router */
    async appendAgentExchange(text: string | undefined, navigate: (page: PageId) => void, attachments: TaskAttachment[] = [], sourceFiles: File[] = []) {
      this.activeVehicleQueryId='';
      if (this.agentMessages.at(-1)?.streaming) return;
      clearAgentProcessTimers();
      const raw = text ?? this.agentInput;
      if (!raw.trim()) return;
      this.ensureConversationStarted(raw);
      const shownInput=/^(?:确认更新|取消更新) UPDATE-/.test(raw)?(raw.startsWith('确认')?'确认更新运单状态':'取消本次状态更新'):raw;
      const next: ChatMessage[] = [...this.agentMessages, { role: 'user', text: shownInput }];
      if (this.currentProject.solidWaste && !attachments.length) {
        const context = this.activeChatContext;
        const answer = wasteAnswer(raw, useWaste(), context[context.length-1]?.wasteQuery);
        if (answer) {
          const { message, report } = answer;
          const id = 'waste-' + message.wasteQuery!.kind;
          this.agentInput = '';
          if (!this.currentProject.skillIds?.includes(id) || !useAgentOpsStore().skills.some(s => s.id === id && s.enabled)) {
            this.agentMessages = [...next, { role: 'agent', text: message.title + '当前不可用，请联系运营确认技能配置。' }];
            return;
          }
          this.startDelayedAgentProcess(next, message, () => {
            if (!report) return;
            const tasks = useAgentDailyTasks();
            const result = this.agentMessages[next.length]!;
            const existing = tasks.tasks.find(t => t.projectId === this.currentProjectId && t.wasteReport &&
              !['failed','stopped','stopping'].includes(t.runs[0]?.status) && JSON.stringify(t.wasteReport) === JSON.stringify(report));
            try {
              result.dailyTaskId = existing?.id || tasks.saveTask(this.currentProjectId, {
                trigger: 'once', name: report.name, prompt: raw.trim(), wasteReport: report,
              }, undefined, { origin:'workbench', conversationId: this.currentConversationId });
            } catch (error) { result.result += '\n未生成报表：' + (error as Error).message; }
          });
          return;
        }
      }
      const queryPlates:string[]=[...new Set<string>(String(raw).toUpperCase().match(/[京津沪渝冀豫云辽黑湘皖鲁新苏浙赣鄂桂甘晋蒙陕吉闽贵粤青藏川宁琼][A-Z][A-Z0-9]{5,6}/g)||[])];
      if(!attachments.length && queryPlates.length && /轨迹|定位|位置|在哪/.test(raw) && !/分析.*风险|监听|真实性|规划/.test(raw)) {
        const tracking=/轨迹/.test(raw);
        const dates=parseVehicleQueryTimes(raw);
        if(!tracking&&dates.length){this.agentMessages=[...next,{role:'agent',text:'最新定位接口不支持指定历史时刻，请查询最新位置，或提供开始、结束时间查询车辆轨迹。'}];return;}
        const now=formatDemoDateTime(new Date());
        if(tracking && dates.length<2){this.agentMessages=[...next,{role:'agent',text:'请补充轨迹查询的开始时间和结束时间。'}];return;}
        const start=dates[0]?.replace(/\//g,'-')||now,end=tracking?dates[1]!.replace(/\//g,'-'):start;
        if(!Number.isFinite(Date.parse(start))||!Number.isFinite(Date.parse(end))||tracking&&Date.parse(end)<=Date.parse(start)){this.agentMessages=[...next,{role:'agent',text:'请检查查询时间，结束时间须晚于开始时间。'}];return;}
        const archive=useVehicleQueryArchive();
        const queryRecords=archive.addBatch({status:'running',type:tracking?'车辆轨迹查询':'车辆定位查询',source:this.workspaceMode==='project'?this.currentProject.name:'通用会话',projectId:this.workspaceMode==='project'?this.currentProjectId:'',targets:queryPlates.map(plate=>({vehicle:{id:crypto.randomUUID(),projectId:'',taskId:'',plate,start,end,source:'公司OpenAPI',row:0,points:[],error:''}}))});
        const record=queryRecords[0]!;
        const allTargets=queryRecords.flatMap(r=>r.targets);
        queryRecords.forEach(r=>r.targets.forEach(t=>{t.vehicle.projectId=r.projectId;t.vehicle.taskId=r.id;}));
        const color=raw.includes('黄绿色')?'黄绿色':raw.includes('蓝色')?'蓝色':'黄色';
        this.agentMessages=[...next,{role:'agent',status:'处理中',text:'正在查询 '+queryPlates.join('、')+'，'+start+(tracking?' 至 '+end+'，车牌颜色：'+color:'')+'。'}];
        const queryContext=this.currentProjectId+':'+this.currentConversationId;this.activeVehicleQueryId=record.id;
        const outcomes=await Promise.allSettled(allTargets.map(async target=>{
          const result=await queryCompanyVehicle({plate:target.vehicle.plate,kind:tracking?'track':'location',color,start,end});
          target.vehicle.points=result.points;target.vehicle.error=result.error;target.vehicle.queriedAt=result.queriedAt;target.vehicle.mileage=result.mileage;
          if(!tracking&&result.points.length){target.vehicle.start=result.points[0].at;target.vehicle.end=result.points[0].at;}
        }));
        outcomes.forEach((result,i)=>{if(result.status==='rejected')allTargets[i].vehicle.error=result.reason instanceof Error?result.reason.message:'车辆查询失败';});
        queryRecords.forEach(r=>{r.status=r.targets.some(t=>t.vehicle.points.length)?'completed':'failed';r.completedAt=Date.now();});
        const url='/vehicle-query?taskId='+record.id;
        const taskNumbers=queryRecords.map(r=>archive.numberFor(r.id,r.projectId)).join('、');
        const message:ChatMessage={role:'agent',title:record.type,status:record.status==='failed'?'查询失败':'已完成',text:'已查询 '+queryPlates.join('、')+'。',progressMode:true,steps:[{title:'识别车辆及时间',text:queryPlates.join('、')+'；'+start+(tracking?' 至 '+end:'')},{title:record.type,text:'整理车辆查询结果并保存任务记录。'},{title:'更新查询任务列表',text:'任务编号：'+taskNumbers}],result:'任务编号：'+taskNumbers+'\n车辆：'+queryPlates.join('、')+'\n查询时间：'+start+(tracking?' 至 '+end:'')+'\n'+(tracking?'车牌颜色：'+color+'\n':'')+allTargets.map(t=>t.vehicle.plate+'：'+(t.vehicle.error||'查询成功')+(t.vehicle.queriedAt?'；查询于 '+t.vehicle.queriedAt:'')+(t.vehicle.points.length?'；定位上报时间 '+t.vehicle.points[t.vehicle.points.length-1].at:'')).join('\n')+'\n已保存至历史车辆位置轨迹。',link:{kind:'externalH5',label:tracking?'查看车辆轨迹':'查看车辆位置',title:record.type,url}};
        if(queryContext!==this.currentProjectId+':'+this.currentConversationId||this.activeVehicleQueryId!==record.id)return;
        this.startDelayedAgentProcess(next,message,()=>{this.openExternalH5(url,record.type);if(queryRecords.length>1){this.agentMessages=[...this.agentMessages,...queryRecords.slice(1).map(r=>({role:'agent' as const,text:'任务编号：'+archive.numberFor(r.id,r.projectId)+'；车辆：'+r.targets[0].vehicle.plate,link:{kind:'externalH5' as const,label:'查看车辆轨迹',title:r.type,url:'/vehicle-query?taskId='+r.id}}))];this.persistActiveConversationMessages();}});this.agentInput='';return;
      }

      if(!attachments.length){
        const response=projectOrderConversation(raw,this.workspaceMode==='project'?this.currentProjectId:'',this.workspaceMode==='project'?this.currentProjectOrders:[],this.activeChatContext);
        if(response){this.agentMessages=[...next,response];this.agentInput='';this.persistActiveConversationMessages();return;}
      }
      if (/监听|运输节点|未恢复异常|监控状态/.test(raw)) {
        const monitoring = usePhase1();
        const order = monitoring.orders.find(item => raw.toUpperCase().includes(item.id.toUpperCase()));
        if (order) {
          if (this.workspaceMode !== 'project' || order.projectId !== this.currentProjectId) {
            this.agentMessages = [...next, { role: 'agent', text: '请先选择该运单所属项目，再查询监听结果。' }];
          } else {
            const alerts = monitoring.anomalies.filter(item => item.orderId === order.id && item.status === 'active');
            this.startDelayedAgentProcess(next, { role: 'agent', title: '运单监听结果', text: '', steps: [{ title: '读取项目运单', text: `核对 ${order.id} 与 ${order.plate} 的监听状态。` }, { title: '汇总运输事实', text: '汇总围栏节点、异常和人工纠正记录。' }], result: `${order.id} · ${order.plate}\n${order.origin.name} → ${order.destination.name}\n运输状态：${stateNames[order.state]}；监听：${sessionNames[order.session]}。\n监听截止：${dateText(order.expiresAt)}。\n未恢复异常 ${alerts.length} 项：${alerts.map(item => item.kind).join('、') || '无'}。\n${alerts.length ? '建议核对相关运输事实，必要时进行人工复核。' : '当前未发现需要处理的异常。'}` }, () => {});
          }
          this.agentInput = '';
          return;
        }
      }
      const previousPrediction = this.activeChatContext.at(-1)?.pendingPredictionPrompt;
      const projectId = this.workspaceMode === 'project' ? this.currentProjectId : '';
      const stopRisk = (projectId === 'PSC3' && /停靠|停车|风险|附件：/.test(raw)) || (sourceFiles.length > 0 && /异常停靠.*(?:风险|分析)|停靠点风险/.test(raw));
      const authenticity = /核验出厂.*完成.*车辆.*对应地点/.test(raw) || projectId === 'PSC1' && /运单真实性|核验|甄别|附件：/.test(raw);
      const prediction = hasVehiclePredictionIntent(raw) || Boolean(previousPrediction && /[:：=]|附件：/.test(raw)) || projectId === predictionProjectId && sourceFiles.length > 0;
      if (stopRisk || authenticity || prediction) {
        const placeholder: ChatMessage = { role: 'agent', text: stopRisk ? '正在读取运单、整理停靠记录并分析地点风险…' : authenticity ? '正在读取源运单并匹配出厂与完成地点…' : '正在解析输入与装卸货地点预测条件…', status: '处理中' };
        this.agentMessages = [...next, placeholder];
        const currentPlaceholder = this.agentMessages.at(-1);
        this.agentInput = '';
        try {
          if (attachments.length !== sourceFiles.length) throw new Error('附件内容不可用，请重新上传 Excel 文件');
          if ((stopRisk || authenticity) && sourceFiles.length !== 1) throw new Error('请上传一个 Excel 运单文件');
          const prompt = previousPrediction && !hasVehiclePredictionIntent(raw) ? `${previousPrediction}\n${raw}` : raw;
          const response = stopRisk ? await runStopRiskAnalysisDemo(sourceFiles[0]!)
            : authenticity ? await (projectId === 'PSC1' ? runWaybillTraceVerifierDemo(sourceFiles[0]!) : runWaybillAuthenticityDemo(sourceFiles[0]!))
              : await runPredictionDemo(prompt, sourceFiles);
          if (this.agentMessages.at(-1) !== currentPlaceholder) return;
          if (prediction) {
            if (sourceFiles.length) this.syncPredictionOrders(response);
            response.pendingPredictionPrompt = !sourceFiles.length && response.predictionRows?.some(row => ['待补充', '参数错误', '地点歧义'].includes(row.status)) ? prompt : undefined;
          }
          this.startPredictionStream(next, response);
        } catch (error) {
          if (this.agentMessages.at(-1) !== currentPlaceholder) return;
          this.agentMessages = [...next, { role: 'agent', text: `处理未完成：${(error as Error).message}。请检查输入后重试。` }];
          this.persistActiveConversationMessages();
        }
        return;
      }
      const pendingMessage = this.activeChatContext.at(-1);
      const pendingPrompt = pendingMessage?.pendingAsyncPrompt;
      const pendingRoutePrompt = pendingMessage?.pendingExperienceRoutePrompt;
      const pendingCompliancePrompt = pendingMessage?.pendingCompliancePrompt;
      const inputPrompt = raw.split('\n附件：')[0]!.trim();
      const isPlateAnswer = /^(?:车牌(?:号)?[是为：:\s]*)?[京津沪渝冀豫云辽黑湘皖鲁新苏浙赣鄂桂甘晋蒙陕吉闽贵粤青藏川宁琼][A-Z][A-Z0-9]{5,6}$/i.test(inputPrompt);
      const asyncPrompt = pendingPrompt && (isPlateAnswer || (attachments.length && /^附件：/.test(inputPrompt))) ? `${pendingPrompt}\n${isPlateAnswer ? inputPrompt : ''}` : inputPrompt;
      const asyncTool = resolveAsyncTool(asyncPrompt);
      const invalidExcel = attachments.find(file => file.parseError);
      if (invalidExcel) {
        this.agentMessages = [...next, { role: 'agent', text: `“${invalidExcel.name}”无法处理：${invalidExcel.parseError}。请检查文件后重新上传。` }];
        this.agentInput = '';
        return;
      }
      const agentDecision = planWorkbenchExcelTask(attachments);
      if (agentDecision) {
        const prompt = asyncPrompt.startsWith('附件：') ? '分析上传的运单表格，生成处理结果及执行报告。' : asyncPrompt;
        const historicalCount = agentDecision.historicalIndexes.length;
        const count = agentDecision.waybillRows;
        const projectId = this.workspaceMode === 'project' ? this.currentProjectId : '';
        const conversationId = this.currentConversationId || undefined;
        this.startDelayedAgentProcess(next, {
          role: 'agent', title: historicalCount ? '识别历史运单处理任务' : '识别批量运单处理任务', progressMode: true, text: '正在调用 Excel 解析 Skill，检查运单时间与处理数量。',
          steps: [
            { title: '调用 Excel 解析 Skill', text: `加载 ${excelParsingSkill.name} v${excelParsingSkill.version}，解析 ${attachments.length} 个 Excel 文件的字段与实际数据行，识别运单号、车牌号及运单开始时间。处理要求：${prompt}`, skill: excelParsingSkill.name },
            { title: historicalCount ? '识别历史运单' : '识别运单处理规模', text: `剔除表头与空白行后共 ${agentDecision.totalRows} 条数据，识别 ${count} 条运单；${historicalCount ? `其中 ${historicalCount} 条运单时间超过 180 天。` : `未发现超过 180 天的有效运单时间；${count} > ${agentDecision.thresholdRows}，超过批量阈值。`}${agentDecision.invalidTimeRows ? `${agentDecision.invalidTimeRows} 条运单时间缺失或无效，不将其判为历史运单。` : ''}` },
            ...(historicalCount ? [{ title: 'Agent 判断处理接口', text: `为 ${historicalCount} 条超过 180 天的运单选择历史业务质量分析接口，其他运单使用常规处理能力。${count > agentDecision.thresholdRows ? `同时 ${count} > ${agentDecision.thresholdRows}，满足批量任务条件。` : '即使未超过 100 条，也需建立普通任务等待异步结果。'}此判断已在工作台完成，任务中沿用该方案。`, skill: '历史业务质量分析接口' }] : []),
            { title: '创建普通任务', text: '保留原始提示词、输入记录和会话来源，创建一次性执行任务。' },
          ], result: historicalCount ? `发现 ${historicalCount} 条超过 180 天的运单，已确定使用历史业务质量分析接口并创建普通任务。` : `解析到 ${count} 条运单，超过 ${agentDecision.thresholdRows} 条，已创建普通任务。`,
        }, () => {
          try {
            const id = useAgentDailyTasks().saveTask(projectId, { name: '', trigger: 'once', prompt, attachments }, undefined, { origin: 'workbench', conversationId, agentDecision });
            this.agentMessages = [...this.agentMessages, { role: 'agent', text: '已自动创建普通任务，开始批量处理。任务结果与文件包会保存在“做任务”和“下载”，你可以继续当前对话。', dailyTaskId: id }];
          } catch (error) { this.agentMessages = [...this.agentMessages, { role: 'agent', text: `普通任务未创建：${(error as Error).message}` }]; }
        });
        this.agentInput = '';
        return;
      }
      if (asyncTool) {
        if (!extractTaskPlates(asyncPrompt).length && !attachments.length) {
          this.agentMessages = [...next, { role: 'agent', text: `查询 ${asyncTool.date} 的历史轨迹需要调用异步归档工具。请补充车牌号，或上传包含车牌号的文件，我会创建普通任务执行一次。`, pendingAsyncPrompt: asyncPrompt }];
        } else {
          try {
            const taskId = useAgentDailyTasks().saveTask(this.workspaceMode === 'project' ? this.currentProjectId : '', {
              name: '', trigger: 'once', prompt: asyncPrompt, attachments,
            }, undefined, { origin: 'workbench', conversationId: this.currentConversationId || undefined });
            this.agentMessages = [...next, { role: 'agent', text: `已识别需要调用“${asyncTool.name}”异步工具，已创建普通任务。\n文字结果和文件包将保存在“做任务”与“下载”，你可以继续当前对话。`, dailyTaskId: taskId }];
          } catch (error) {
            this.agentMessages = [...next, { role: 'agent', text: `普通任务未创建：${(error as Error).message}。` }];
          }
        }
        this.agentInput = '';
        return;
      }
      const routePrompt = pendingRoutePrompt ? `${pendingRoutePrompt}\n${inputPrompt}` : inputPrompt;
      const experienceRouteRequest = extractExperienceRouteRequest(routePrompt);
      const compliancePrompt = pendingCompliancePrompt ? `${pendingCompliancePrompt}\n${raw}` : raw;
      const waybillComplianceRequest = extractWaybillComplianceRequest(compliancePrompt);
      const shipmentEvidenceRequest = extractShipmentEvidenceRequest(raw);
      const regionVisitRegion = extractRegionVisitRegion(raw);
      const regionVisitRequest = extractRegionVisitRequest(raw);
      const spreadsheetRequest = regionVisitRequest || hasWaybillComplianceIntent(compliancePrompt) ? null : extractSpreadsheetRequest(raw);
      const mcpPrompt = extractMcpPrompt(raw);
      const emailDeliveryRequest = extractEmailDeliveryRequest(raw, this.activeChatContext);
      const analysisReportRequest = extractAnalysisReportRequest(raw);
      const transportStatusRequest = extractTransportStatusRequest(raw);
      const vehiclePositionRequest = transportStatusRequest ? null : extractVehiclePositionRequest(raw);
      let replyMessage: ChatMessage = { role: 'agent', text: '已处理你的请求。你可以继续补充需要关注的范围。' };
      if (experienceRouteRequest) {
        const missing: string[] = [];
        if (!experienceRouteRequest.origin || !experienceRouteRequest.destination) missing.push('起点和终点');
        if (!experienceRouteRequest.highwayPolicy) missing.push('走高速或不走高速');
        if (!experienceRouteRequest.preference) missing.push('最多人选或最短路线');
        if (missing.length) {
          this.agentMessages = [
            ...next,
            {
              role: 'agent',
              text: `我会基于历史真实行驶经验规划路线。还需要你选择：${missing.join('、')}。\n可以直接回复，例如“从上海嘉定工厂到广州黄埔仓，走高速，最多人选”或“不走高速，最短路线”。`,
              pendingExperienceRoutePrompt: routePrompt,
            },
          ];
          this.agentInput = '';
          return;
        }
        const processMessage = createExperienceRouteProcessMessage(experienceRouteRequest as Required<ExperienceRouteRequest>);
        this.startDelayedAgentProcess(next, processMessage, () => this.openExternalH5(processMessage.link!.url, processMessage.link!.title));
        this.agentInput = '';
        return;
      }
      if (hasWaybillComplianceIntent(compliancePrompt) && !waybillComplianceRequest) {
        this.agentMessages = [
          ...next,
          {
            role: 'agent',
            text: '请上传需要校准的 Excel / CSV 运单表，或补充运单号、车牌号。我会校验装卸货地、时间、线路和申报里程，并返回校准结果与证据报告。',
            pendingCompliancePrompt: compliancePrompt,
          },
        ];
        this.agentInput = '';
        return;
      }
      if (waybillComplianceRequest) {
        const processMessage = createWaybillComplianceProcessMessage(waybillComplianceRequest);
        this.startDelayedAgentProcess(next, processMessage, () => this.openExternalH5(processMessage.link!.url, processMessage.link!.title));
        this.agentInput = '';
        return;
      }
      if (shipmentEvidenceRequest) {
        const processMessage = createShipmentEvidenceProcessMessage(shipmentEvidenceRequest);
        this.startDelayedAgentProcess(next, processMessage, () => this.openExternalH5(processMessage.link!.url, processMessage.link!.title));
        this.agentInput = '';
        return;
      }
      if (regionVisitRequest) {
        this.startRegionVisitProcess(next, regionVisitRequest);
        this.agentInput = '';
        return;
      }
      if (regionVisitRegion) {
        this.agentMessages = [
          ...next,
          {
            role: 'agent',
            text: `已识别查询地区“${regionVisitRegion}”。请上传包含车牌号、司机手机号、运单开始时间的 Excel 或 CSV 表格，我会按每条运单的时间范围批量核验车辆是否到过该地区。`,
          },
        ];
        this.agentInput = '';
        return;
      }
      if (spreadsheetRequest) {
        this.startSpreadsheetFillProcess(next, spreadsheetRequest.sourceFileName);
        this.agentInput = '';
        return;
      }
      if (mcpPrompt) {
        await this.startMcpPromptTest(next, mcpPrompt);
        this.agentInput = '';
        return;
      }
      if (hasEmailDeliveryIntent(raw)) {
        if (!emailDeliveryRequest) {
          this.agentMessages = [
            ...next,
            { role: 'agent', text: '请补充有效的收件邮箱地址，例如 logistics.ops@example.com，我会将上一次处理结果整理后发送。' },
          ];
          this.agentInput = '';
          return;
        }
        this.startDelayedAgentProcess(next, createEmailDeliveryProcessMessage(emailDeliveryRequest), () => {
          ElMessage.success('邮件发送成功');
        });
        this.agentInput = '';
        return;
      }
      if (analysisReportRequest) {
        const processMessage = createAnalysisReportProcessMessage(analysisReportRequest);
        this.startDelayedAgentProcess(next, processMessage, () => {
          this.openAnalysisReport(analysisReportRequest.title, analysisReportRequest.topic, analysisReportRequest.prompt);
        });
        this.agentInput = '';
        return;
      }
      if (transportStatusRequest) {
        const matchedOrder = transportStatusRequest.waybill
          ? this.ordersSeed.find((order) => order.id.toUpperCase() === transportStatusRequest.waybill)
          : undefined;
        const plate =
          transportStatusRequest.plate ||
          matchedOrder?.plate ||
          transportDemoPlates[Math.floor(Math.random() * transportDemoPlates.length)] ||
          '沪A12345';
        const location = getTransportStatusDemo(plate);
        const processMessage = createTransportStatusProcessMessage(plate, transportStatusRequest.waybill, location);
        this.startDelayedAgentProcess(next, processMessage, () => {
          this.openExternalH5(processMessage.link!.url, processMessage.link!.title);
        });
        this.agentInput = '';
        return;
      }
      if (vehiclePositionRequest) {
        if(!vehiclePositionRequest.plate){this.agentMessages=[...next,{role:'agent',text:'请提供需要查询的完整车牌号。'}];return;}
        const plate=vehiclePositionRequest.plate;
        const location = getVehiclePositionDemo(plate);
        const processMessage = createVehiclePositionProcessMessage(plate, location);
        this.startDelayedAgentProcess(next, processMessage, () => {
          this.openExternalH5(processMessage.link!.url, processMessage.link!.title);
        });
        this.agentInput = '';
        return;
      }
      if (hasKnowledgeBaseIntent(raw)) {
        const processMessage = createKnowledgeBaseProcessMessage(raw);
        this.startDelayedAgentProcess(next, processMessage, () => {
          this.rightPanel = 'overview';
        });
        this.agentInput = '';
        return;
      }
      if (raw.includes('在途预警') || raw.includes('真有风险')) {
        this.startDelayedAgentProcess(next, createWarningProcessMessage(warningResultText), () => {
          this.rightPanel = 'risk';
        });
        this.agentInput = '';
        return;
      }
      if (raw.includes('皖K55821')) {
        this.startDelayedAgentProcess(next, createOrderEventProcessMessage(orderEventResultText), () => {
          this.rightPanel = 'orderEvent';
          this.detailView = 'agent';
          this.detailOnlyAbnormal = false;
        });
        this.agentInput = '';
        return;
      }
      if (raw.includes('所有运单')) {
        replyMessage = { role: 'agent', text: '已查询当前项目全部运单。' };
        this.rightPanel = 'orders';
        navigate('orders');
      }
      if ((raw.includes('异常') || raw.includes('高风险')) && !raw.includes('在途预警') && !raw.includes('真有风险') && !raw.includes('皖K55821')) {
        replyMessage = { role: 'agent', text: '已筛选今日真实高风险运单，低风险合理停车已在右侧简略说明。' };
        this.rightPanel = 'risk';
      }
      if ((raw.includes('停车') || raw.includes('沪A12345')) && !raw.includes('皖K55821')) {
        replyMessage = { role: 'agent', text: '已定位到沪A12345的异常停车事件。' };
        this.rightPanel = 'detail';
        this.setSelectedOrder(this.ordersSeed[0]!);
        navigate('detail');
      }
      if (raw.includes('下载')) {
        replyMessage = { role: 'agent', text: '已按“今日异常运单”创建 Excel 下载任务。' };
        this.rightPanel = 'download';
        this.startDownloadTask('今日异常运单');
        navigate('downloads');
        ElMessage.success('已创建下载任务');
      }
      this.agentMessages = [...next, replyMessage];
      this.agentInput = '';
    },
    startRegionVisitProcess(next: ChatMessage[], request: RegionVisitRequest) {
      const steps = createRegionVisitSteps(request);
      const resultFile = createRegionVisitResultFile(request.sourceFileName, request.region);
      const messageIndex = next.length;
      let cumulativeDelay = 0;

      this.agentMessages = [
        ...next,
        {
          role: 'agent',
          title: '车辆历史到访核验',
          status: '处理中',
          text: `已接收“${request.sourceFileName}”，正在核验表内车辆是否到过${request.region}。`,
          steps,
          result: '',
          progressMode: true,
          activeStepIndex: 0,
        },
      ];

      steps.forEach((_, stepIndex) => {
        cumulativeDelay += Math.round(randomBetween(...regionVisitStepDelayRange));
        const timer = setTimeout(() => {
          const completedStepCount = stepIndex + 1;
          const isComplete = completedStepCount === steps.length;
          this.agentMessages = this.agentMessages.map((message, index) => {
            if (index !== messageIndex) return message;
            return {
              ...message,
              activeStepIndex: completedStepCount,
              status: isComplete ? '已完成' : '处理中',
              result: isComplete ? createRegionVisitResultText(request.region) : '',
              file: isComplete ? resultFile : undefined,
            };
          });

          if (isComplete) {
            ElMessage.success('车辆历史到访核验完成');
            clearAgentProcessTimers();
          }
        }, cumulativeDelay);
        agentProcessTimers.push(timer);
      });
    },
    startSpreadsheetFillProcess(next: ChatMessage[], sourceFileName: string) {
      const steps = createSpreadsheetFillSteps(sourceFileName);
      const resultFile = createSpreadsheetResultFile(sourceFileName);
      const messageIndex = next.length;
      this.agentMessages = [
        ...next,
        {
          role: 'agent',
          title: '智能填表任务',
          status: '处理中',
          text: `已接收“${sourceFileName}”，正在依据空缺字段编排在途专家技能。`,
          steps,
          result: '',
          progressMode: true,
          activeStepIndex: 0,
        },
      ];

      steps.forEach((_, stepIndex) => {
        const timer = setTimeout(() => {
          const completedStepCount = stepIndex + 1;
          const isComplete = completedStepCount === steps.length;
          this.agentMessages = this.agentMessages.map((message, index) => {
            if (index !== messageIndex) return message;
            return {
              ...message,
              activeStepIndex: completedStepCount,
              status: isComplete ? '已完成' : '处理中',
              result: isComplete ? '任务执行完成，已补全 128 行运单并通过最终检验。' : '',
              file: isComplete ? resultFile : undefined,
            };
          });

          if (isComplete) clearAgentProcessTimers();
        }, (stepIndex + 1) * spreadsheetProcessStepInterval);
        agentProcessTimers.push(timer);
      });
    },
    splitProjectConversation() {
      if (this.workspaceMode !== 'project' || this.isChatOutputBusy || !this.activeChatContext.length) return false;
      this.startNewConversation();
      return true;
    },
    syncPredictionOrders(message: ChatMessage) {
      if (this.workspaceMode !== 'project' || this.currentProjectId !== predictionProjectId || !message.predictionRows?.length) return;
      const orders: Order[] = message.predictionRows.map(row => ({
        id: row.order || `UPLOAD-${row.row}`, plate: row.plate, driver: '未提供', carrier: '未提供',
        route: `${row.startLocation || '待补充装货地'} → ${row.endLocation || '待补充卸货地'}`, factory: row.startLocation || '待补充装货地',
        status: '待核验', risk: '无风险', issue: '装卸货地点预测结果待业务核验', source: 'Excel上传',
        startTime: row.sourceStartTime || '', updated: '刚刚', eta: '未提供',
      }));
      const byId = new Map((this.scenarioOrders[predictionProjectId] ?? []).map(order => [order.id, order]));
      orders.forEach(order => byId.set(order.id, order));
      this.scenarioOrders[predictionProjectId] = [...byId.values()];
      const project = this.projects.find(item => item.id === predictionProjectId);
      if (project) { project.total = byId.size; project.sync = '刚刚'; }
      const dates = orders.map(order => order.startTime.slice(0, 10)).filter(Boolean).sort();
      if (dates.length) { this.ordersStartDate = dates[0]!; this.ordersEndDate = dates.at(-1)!; }
    },
    startPredictionStream(next: ChatMessage[], finalMessage: ChatMessage) {
      finalMessage = cleanOutputValue(finalMessage);
      const report = finalMessage.predictionReport;
      if (!report) {
        if (finalMessage.steps?.length) this.startDelayedAgentProcess(next, finalMessage, () => {});
        else { this.agentMessages = [...next, finalMessage]; this.persistActiveConversationMessages(); }
        return;
      }
      clearAgentProcessTimers();
      this.agentMessages = [...next, { ...finalMessage, status: '处理中', streaming: true, steps: [], result: '', file: undefined, predictionRows: [], verificationRows: [], predictionReport: { kind: report.kind, taskProgress: [], introduction: '', overview: [], riskDistribution: [], summary: [], fields: [], judgments: [], statistics: [], analyses: [], boundaries: [], exportSummary: '' } }];
      const current = this.agentMessages.at(-1)!;
      const live = current.predictionReport!;
      const chunks: (() => void)[] = [];
      report.taskProgress?.forEach((item) => chunks.push(() => live.taskProgress!.push(item)));
      if (report.introduction) chunks.push(() => { live.introduction = report.introduction; });
      report.overview?.forEach((item) => chunks.push(() => live.overview!.push(item)));
      report.riskDistribution?.forEach((item) => chunks.push(() => live.riskDistribution!.push(item)));
      // Table rows arrive together; narrative text is emitted in short chunks.
      report.summary.forEach((item) => chunks.push(() => live.summary.push(item)));
      report.fields.forEach((item) => chunks.push(() => live.fields.push(item)));
      report.judgments.forEach((item) => chunks.push(() => live.judgments.push(item)));
      report.statistics.forEach((item) => chunks.push(() => live.statistics.push(item)));
      finalMessage.predictionRows?.forEach((row) => chunks.push(() => current.predictionRows!.push(row)));
      finalMessage.verificationRows?.forEach((row) => chunks.push(() => current.verificationRows!.push(row)));
      report.analyses.forEach((item, index) => {
        chunks.push(() => live.analyses.push({ title: item.title, points: [], groups: item.groups }));
        item.points.forEach((point, pointIndex) => {
          for (let length = 0; length < point.length; length += 16) {
            const end = Math.min(length + 16, point.length);
            chunks.push(() => { live.analyses[index]!.points[pointIndex] = point.slice(0, end); });
          }
        });
      });
      chunks.push(() => { live.exportSummary = report.exportSummary; });
      report.boundaries.forEach((item, index) => {
        chunks.push(() => live.boundaries.push({ label: item.label, text: '' }));
        for (let length = 0; length < item.text.length; length += 16) {
          const end = Math.min(length + 16, item.text.length);
          chunks.push(() => { live.boundaries[index]!.text = item.text.slice(0, end); });
        }
      });
      let index = 0;
      const emitNext = () => {
        if (this.agentMessages.at(-1) !== current) return;
        chunks[index++]?.();
        if (index < chunks.length) {
          agentProcessTimers = [setTimeout(emitNext, 55)];
        } else {
          current.streaming = false;
          current.status = '已完成';
          current.completedAt = Date.now();
          current.file = finalMessage.file;
          current.result = finalMessage.result;
          this.persistActiveConversationMessages();
          clearAgentProcessTimers();
        }
      };
      emitNext();
    },
    startDelayedAgentProcess(next: ChatMessage[], finalMessage: ChatMessage, onComplete: () => void) {
      const steps = finalMessage.steps ?? [];
      const messageIndex = next.length;

      this.agentMessages = [
        ...next,
        {
          ...finalMessage,
          status: '处理中',
          steps: finalMessage.progressMode ? steps : [],
          activeStepIndex: 0,
          result: '',
          link: undefined,
          file: undefined,
        },
      ];

      steps.forEach((_, stepIndex) => {
        const timer = setTimeout(() => {
          const isComplete = stepIndex === steps.length - 1;
          this.agentMessages = this.agentMessages.map((message, index) => {
            if (index !== messageIndex) return message;
            return {
              ...message,
              status: isComplete ? '已完成' : '处理中',
              steps: finalMessage.progressMode ? steps : steps.slice(0, stepIndex + 1),
              activeStepIndex: isComplete ? steps.length : stepIndex,
              result: isComplete ? finalMessage.result : '',
              link: isComplete ? finalMessage.link : undefined,
              file: isComplete ? finalMessage.file : undefined,
            };
          });

          if (isComplete) {
            onComplete();
            this.persistActiveConversationMessages();
            clearAgentProcessTimers();
          }
        }, processStepInitialDelay + stepIndex * processStepInterval);
        agentProcessTimers.push(timer);
      });
    },
    async startMcpPromptTest(next: ChatMessage[], prompt: string) {
      const messageIndex = next.length;
      this.agentMessages = [
        ...next,
        {
          role: 'agent',
          title: '外部 MCP prompt 测试',
          status: '调用中',
          text: '',
          steps: [
            { title: '连接服务', text: '通过本地 Vite 代理连接 shuziren-mcp-server。' },
            { title: '发送 Prompt', text: prompt },
          ],
          result: '',
        },
      ];
      const processMessage = this.agentMessages[messageIndex];

      try {
        const result = await runMcpPrompt(prompt);
        if (this.agentMessages[messageIndex] !== processMessage) return;
        this.agentMessages = this.agentMessages.map((message, index) => {
          if (index !== messageIndex) return message;
          return {
            ...message,
            result: result.detail.slice(0, 3000),
            status: '已完成',
            title: result.title,
          };
        });
      } catch (error) {
        if (this.agentMessages[messageIndex] !== processMessage) return;
        this.agentMessages = this.agentMessages.map((message, index) => {
          if (index !== messageIndex) return message;
          return {
            ...message,
            result: error instanceof Error ? error.message : 'MCP 调用失败，请检查本地代理配置和服务状态。',
            status: '失败',
          };
        });
      }
    },
  },
});
