import type { AreaType } from './views/knowledgeBase/mockData';

/** 对话内待确认的敏感区域点位（由用户输入的经纬度 + 范围解析而来） */
export interface SensitiveAreaDraft {
  id: string;
  name: string;
  lat: number;
  lng: number;
  /** 敏感半径（米） */
  radiusM: number;
  areaType: AreaType;
  stayThresholdMin: number;
  region: string;
  address: string;
  remark: string;
  /** pending 待用户确认｜confirmed 已入库｜cancelled 已取消 */
  resolveState: 'pending' | 'confirmed' | 'cancelled';
  /** 原始输入，便于追溯 */
  rawInput: string;
  /** 来源：text 对话文本｜file Excel/CSV 附件 */
  origin: 'text' | 'file';
  /** Excel 行号（origin=file 时有值），便于对账 */
  sourceRow?: number;
  /** 与批次内哪一条坐标重复（1 起，0 表示不重复） */
  duplicateOf?: number;
  /** 解析失败原因（有值时该条不参与入库，仅在卡片里列出供人工核对） */
  parseError?: string;
}

export interface Project {
  id: string;
  name: string;
  status: string;
  sync: string;
  total: number;
  risk: number;
  tmsUrl: string;
  tmsUser: string;
  keyword: string;
  statusFilter: string;
  skillIds?: string[];
  mailbox?: ProjectMailbox;
}

export interface ProjectMailbox {
  address: string;
  status: 'bound';
  boundAt: number;
}

export interface AgentConversation {
  id: string;
  projectId: string;
  messages: ChatMessage[];
  title: string;
  updatedAt: string;
}

export type AgentWorkspaceMode = 'conversation' | 'project';

export type TmsSyncCustomerStatus = '已处理' | '未处理';

export interface TmsSyncCustomer {
  account: string;
  enterpriseCid: string;
  id: string;
  password: string;
  processedAt?: string;
  processedBy?: string;
  status: TmsSyncCustomerStatus;
  submittedAt: string;
  systemUrl: string;
  userPhone: string;
}

export type PageId =
  | 'agent'
  | 'skills'
  | 'digitalEmployees'
  | 'humans'
  | 'analytics'
  | 'cargoSources'
  | 'cargoQuotes'
  | 'privateCapacity'
  | 'dailyTasks'
  | 'dispatches'
  | 'detail'
  | 'downloads'
  | 'knowledgeBase'
  | 'knowledgeBaseEmpty'
  | 'longTasks'
  | 'events'
  | 'orders'
  | 'projectCreate'
  | 'projects'
  | 'risk';
export type Tone = 'blue' | 'gray' | 'green' | 'orange' | 'purple' | 'red';

export type CargoSourceType = '客户系统' | 'Excel导入';
export type CargoStatus = '待完善' | '待发布' | '发布中' | '同步异常' | '已下架' | '已派车';
export type CargoPublishPlatform = '大卡' | '满帮';
export type CargoPublishStatus = '未发布' | '发布中' | '已下架' | '发布失败';

export interface CargoAddress {
  city: string;
  detail: string;
  district: string;
  latitude: number;
  longitude: number;
  province: string;
  regionCode: string;
}

export interface CargoPrice {
  chargeUnit: '趟' | '吨' | '方';
  depositFen: number;
  depositRefundable: boolean;
  findMode: '电议' | '一口价' | '指定司机';
  freightFen: number;
  paymentType: '到付' | '回单付' | '现付';
  showPrice: boolean;
}

export interface CargoPublication {
  accountName?: string;
  externalCargoId?: string;
  lastError?: string;
  platform: CargoPublishPlatform;
  publishedAt?: string;
  status: CargoPublishStatus;
  updatedAt: string;
}

export interface StandardCargo {
  cargoName: string;
  contactCount: number;
  createdAt: string;
  dispatcherName: string;
  dispatcherPhone: string;
  externalCargoNo: string;
  goodsType: string;
  id: string;
  loadAddresses: CargoAddress[];
  loadTimeEnd: string;
  loadTimeStart: string;
  maxVolume?: number;
  maxWeight?: number;
  minVolume?: number;
  minWeight?: number;
  packageType: string;
  platformPublications: CargoPublication[];
  price: CargoPrice;
  projectId: string;
  quoteCount: number;
  remark: string;
  sourceSystem: string;
  sourceType: CargoSourceType;
  sourceUpdatedAt: string;
  status: CargoStatus;
  syncMessage: string;
  syncStatus: '正常' | '待确认' | '异常';
  tags: string[];
  truckLengths: string[];
  truckNumber: number;
  truckTypes: string[];
  unloadAddresses: CargoAddress[];
  unloadTime?: string;
  updatedAt: string;
}

export interface CargoQuote {
  amountFen?: number;
  cargoId: string;
  comments: string[];
  createdAt: string;
  distanceKm: number;
  driverId: string;
  driverName: string;
  driverPhone: string;
  id: string;
  location: string;
  rating?: number;
  recentOrderCount30: number;
  sourcePlatform: CargoPublishPlatform;
  status: '待处理' | '已联系' | '已合作' | '已忽略';
  truckLength: string;
  truckNo: string;
  truckType: string;
  type: '抢单' | '报价' | '电话联系';
}

export interface PrivateCapacity {
  baseCity: string;
  carrierName: string;
  currentLocation: string;
  destinationProbability?: number;
  driverName: string;
  driverPhone: string;
  id: string;
  loadState: '空载' | '满载' | '即将空载' | '即将满载' | '未知';
  loadStateUpdatedAt: string;
  positionTime: string;
  predictedArrivalTime?: string;
  predictedDestination?: string;
  routes: string[];
  source: 'Excel导入';
  truckLength: string;
  truckNo: string;
  truckType: string;
  updatedAt: string;
}

export interface Order {
  id: string;
  unregisteredPlates?: string[];
  plate: string;
  driver: string;
  carrier: string;
  route: string;
  factory: string;
  status: string;
  risk: string;
  issue: string;
  source: string;
  startTime: string;
  updated: string;
  eta: string;
}

export interface TimelineEvent {
  id: number;
  type: 'normal' | 'risk' | 'stop';
  title: string;
  time: string;
  place: string;
  desc: string;
  rule?: string;
  agent?: string;
  stopPlace?: string;
  agentVerdict?: string;
  agentTone?: Tone;
}

export type TransportStageId = 'created' | 'loading' | 'inTransit' | 'arrived' | 'completed';

export interface TransportMilestoneUpdate {
  time: string;
  method: '手动更新';
}

export interface TransportMilestoneChange extends TransportMilestoneUpdate {
  stage: Exclude<TransportStageId, 'created'>;
  previousTime: string;
  updatedAt: string;
}

export interface TransportDetailEvent {
  id: string;
  orderId: string;
  stage: TransportStageId;
  at: string;
  label: string;
  risk: '高风险' | '低风险';
  parameters?: string;
  basis?: string;
  abnormal: boolean;
}

export interface ChatMessage {
  role: 'agent' | 'user';
  text: string;
  title?: string;
  status?: string;
  result?: string;
  activeStepIndex?: number;
  file?: AgentResultFile;
  link?: AgentResultLink;
  progressMode?: boolean;
  dailyTaskId?: string;
  pendingAsyncPrompt?: string;
  pendingCompliancePrompt?: string;
  pendingExperienceRoutePrompt?: string;
  sources?: { name: string; summary: string; format?: string }[];
  steps?: {
    title: string;
    text: string;
    skill?: string;
  }[];
}

export interface AgentResultLink {
  description?: string;
  kind?: 'analysisReport' | 'externalH5';
  label: string;
  prompt?: string;
  title: string;
  topic?: string;
  url: string;
}

export interface AgentResultFile {
  description?: string;
  name: string;
  url: string;
}

export interface DownloadTask {
  scope: string;
  status: string;
  progress: number;
}
export type EmailOrderScenario = 'both' | 'arrival' | 'loading' | 'flexible' | 'duration';

export interface EmailOrderResult {
  scenario: EmailOrderScenario;
  subject: string;
  sender: string;
  senderName: string;
  mailbox: string;
  receivedAt: number;
  originalBody: string;
  order: {
    number?: string;
    origin: string;
    destination: string;
    cargo: { name: string; quantity: number; unit: string; weight: number; volume: number }[];
    handling: string;
    loadingTime?: string;
    arrivalRequirement?: string;
  };
  dispatch: {
    vehicle: string;
    count: number;
    totalWeight: number;
    totalVolume: number;
    allocation: string;
    reason: string;
  };
  market: {
    availableCount: number;
    radius: number;
    supply: string;
    difficulty: string;
    supplyReason: string;
    price: string;
    priceReason: string;
  };
  timing: {
    loadingStart: number;
    loadingEnd: number;
    arrivalStart: number;
    arrivalEnd: number;
    latestLoadingAt?: number;
    loadingSource: '客户要求' | '预计安排';
    arrivalSource: '客户要求' | '预计安排';
    basis: string;
  };
  reply: { subject: string; body: string; sentAt?: number };
}

export type TransportScenario = '一装一卸' | '一装多卸' | '多装一卸' | '多装多卸' | '必经点' | '倒短' | '换车中转' | '循环单' | '后补单';
export interface TransportNode {
  id: string;
  name: string;
  role: '装货' | '卸货' | '必经' | '建议' | '限制';
  lat: number;
  lon: number;
  planned: string;
  arrived?: string;
  started?: string;
  finished?: string;
  departed?: string;
  status: '待执行' | '执行中' | '已完成';
}
export interface TransportFact {
 historical?:boolean;
 poiEvidence?:P1PoiEvidence;poiAssessment?:P1Event['assessment'];retired?:boolean;
  monitorType?:'late_departure'|'late_arrival'|'missing_origin'|'missing_destination'|'weather'|'stage_timeout'|'node_timeout';sourceMessageId?:string;weatherType?:string;reminderCount?:number;nextReminderAt?:number;corrected?:boolean;correctionReason?:string;statusChangedTo?:P1State;
  id: string;
  kind: string;
  place: string;
  time: string;
  duration: number;
  verdict: '待研判' | '合理' | '异常' | '待复核' | '预警';
  evidence: string;
  reason: string;
  disposition: '待处理' | '处理中' | '已结案';
  revision: number;
  history?: { revision: number; verdict: string; reason: string; policyVersion: number }[];
  nodeId?: string;
  assessment?: EventAssessment;
  category?: ListenerCategory;
  movement?: '进入' | '离开';
  deviationMeters?: number;
  systemAction?: '发车' | '到达' | '信息调整';
  lat?: number;
  lon?: number;
  taskNames?: string[];
  taskSnapshots?: { id: string; name: string; prompt: string; result: string }[];
  listenerVersion?: number;
}
export interface TransportWaybill {
 preparation?:import('@/views/TransportV2/preparation').PreparationRun;
 preparationHistory?:import('@/views/TransportV2/preparation').PreparationRun[];
 monitoringSession?:{createdAt:number;expiresAt:number;weatherRequestedAt?:number;weatherEffectiveAt?:number;stoppedAt?:number;endReason?:string;listeners?:import('@/views/TransportV2/preparation').PreparationRun['listeners'];configVersion?:number};
  id: string;
  projectId: string;
  scenario: TransportScenario;
  plate: string;
  source: string;
  recordedAt: string;
  actualStart: string;
  phase: '未开始' | '执行中' | '已结束' | '待核验';
  initialized: boolean;
  history: string;
  monitor: '运行中' | '已暂停' | '已结束' | '失败';
  coverage: string;
  nodes: TransportNode[];
  facts: TransportFact[];
  legs: { id: string; name: string; plate: string; status: string }[];
  parentId?: string;
  cycleIndex?: number;
  cycleLimit?: number;
  cycleEnd?: string;
  nextOrderId?: string;
  stageStates?: TransportStage[];
  proposals: { id: string; title: string; original: string; inferred: string; evidence: string; accepted: boolean }[];
}
export interface TransportPolicy {
 monitoring?:P1Config;
  version: number;
  parkingMinutes: number;
  gapMinutes: number;
  intervalMinutes: number;
  historyHours: number;
  maxListenHours: number;
  unloadNodeTimeoutEnabled: boolean;
  unloadNodeTimeoutMinutes: number;
  loadNodeTimeoutEnabled: boolean;
  loadNodeTimeoutMinutes: number;
  loadStageTimeoutEnabled: boolean;
  loadStageTimeoutMinutes: number;
  unloadStageTimeoutEnabled: boolean;
  unloadStageTimeoutMinutes: number;
  transportStageTimeoutEnabled: boolean;
  transportStageTimeoutMinutes: number;
  routePreference: '距离优先' | '时间优先' | '更多人选择';
  strictOrder: boolean;
  orderedLoading: boolean;
  orderedUnloading: boolean;
  confirmNotification: boolean;
  loadingMode: '一装一卸' | '一装多卸' | '多装一卸' | '多装多卸';
  requiredVia: boolean;
  parkingExcludeWhitelist: boolean;
  parkingSuggestNotify: boolean;
  parkingRangeMeters: number;
  offlineExcludePoi: boolean;
  offlineExcludeKeywords: string;
  offlineRangeMeters: number;
  shunting: boolean;
  cycle: boolean;
  operationMinutes: number;
  notificationRecipient: string;
  departureMinutes: number;
  transportMinutes: number;
  arrivalMinutes: number;
  listeners?: EventListeners;
}

export interface ProjectOverviewVersion {
  version: number;
  description: string;
  source: '初始版本' | '自然语言确认' | '手动修改' | '历史应用';
  policy?: TransportPolicy;
  summary: string;
  savedAt: string;
}
export interface TransportConfigProposal {
  id: string;
  scope: '客户默认' | '项目';
  targetId: string;
  baseVersion: number;
  draft: TransportPolicy;
  summary: string;
  status: '待确认' | '已保存' | '已取消';
}
export interface TransportStage {
  id: 'departure' | 'transport' | 'arrival';
  name: '发车' | '运输' | '到达';
  status: '未开始' | '进行中' | '已完成' | '待核验';
  start: string;
  end: string;
  minutes: number | null;
  limit: number;
  judgment: string;
  nodeIds: string[];
}

export type PoiCategory = '装货地' | '卸货地' | '必经点' | '建议途经点' | '限制点' | '白名单';
export interface CustomerPoi {
  id: string;
  customerId: string;
  name: string;
  alias: string;
  address: string;
  lat: number;
  lon: number;
  type: string;
  radius: number;
  count: number;
  categories: PoiCategory[];
}

export interface EventAssessment {
  previousPolicyVersion?: number;
  status: '研判中' | '已完成' | '已中止';
  step: number;
  steps: string[];
  policyVersion: number;
  policy: TransportPolicy;
  error?: string;
}

export type ListenerCategory = '停车' | '围栏' | '离线' | '轨迹偏移' | '客户系统' | '天气';
export interface EventListeners {
  parking: { enabled: boolean; minutes: number; locationCheck: boolean; whitelist: boolean; rangeMeters: number };
  offline: { enabled: boolean; minutes: number; locationCheck: boolean; whitelist: boolean; rangeMeters: number };
  fence: { enabled: boolean; roles: TransportNode['role'][] };
  deviation: { enabled: boolean; meters: number };
  system: { enabled: boolean; actions: ('发车' | '到达' | '信息调整')[] };
}

export type P1SkillId = 'p1-status' | 'p1-parking' | 'p1-offline' | 'p1-deviation' | 'p1-late' | 'p1-weather' | 'p1-transfer' | 'p1-highway';
export type P1State = 'pending' | 'loading' | 'in_transit' | 'arrived' | 'completed';
export type P1EventType = 'fence' | 'parking' | 'offline' | 'deviation' | 'weather';
export interface P1AssessmentConfig {enabled:boolean;radiusMeters:number;filterRule:string}
export interface P1PoiEvidence {source:'mock';pois:{name:string;category:string;distanceMeters:number;inside:boolean}[];normalActivityConfirmed?:boolean;durationMatches?:boolean;dangerousLocation?:boolean;signalRecovered?:boolean;trackContinuous?:boolean}
export type StageRuleKey='loadNode'|'unloadNode'|'loadStage'|'unloadStage'|'transportStage';
export interface P1Config {
 fenceRadii?:{origin:number;destination:number};
 stageRules?:Record<StageRuleKey,{enabled:boolean;minutes:number}>;
 resumeStageRules?:Record<StageRuleKey,{enabled:boolean;minutes:number}>;
 assessments:{parking:P1AssessmentConfig;offline:P1AssessmentConfig};
 resumeSettings?:{statusUpdates?:Exclude<P1State,'pending'>[];lateDeparture?:boolean;lateArrival?:boolean};
 version:number; selectedSkills:P1SkillId[];weather:{enabled:boolean};
 deviation:{enabled:boolean;radiusMeters:number;repeatMinutes:number;minimumMinutes?:number};
 offline:{enabled:boolean;thresholdMinutes:number;repeatMinutes:number};
 parking:{enabled:boolean;thresholdMinutes:number;repeatMinutes:number;transferDetection?:{enabled:boolean;distanceMeters:number;overlapMinutes:number}};
 fenceTargets:('origin'|'destination')[];
 passageChecks?:{origin:boolean;destination:boolean};
 lateDeparture:{enabled:boolean;graceMinutes:number};lateArrival:{enabled:boolean;graceMinutes:number};
 statusUpdates:Exclude<P1State,'pending'>[];
}
export interface P1Place {name:string;lat:number;lon:number;radiusMeters:number;regionCode:string}
export interface P1Correction {at:number;reason:string;before:string;after:string;operator:string}
export interface P1Order {
 id:string;projectId:string;plate:string;plateColor:1|2;driver:string;source:string;
 origin:P1Place;destination:P1Place;plannedDeparture:number|null;plannedArrival:number|null;
 milestoneMethods?:Partial<Record<P1State,string>>;corrections?:P1Correction[];
 createdAt:number;state:P1State;enteredAt?:number;departedAt?:number;arrivedAt?:number;completedAt?:number;
 weatherRequestedAt?:number;weatherEffectiveAt?:number;weatherActiveLogged?:boolean;
 expiresAt:number;activateAt:number;config:P1Config;
 providerMode:'mock'|'whitepaper';
 session:'subscribing'|'active'|'paused'|'stopped'|'cleanup_pending';endReason:string;
 cleanupWillFail:boolean;cleanupAttempts:number;subscriptionRevision:number;deviationBlocked:boolean;
}
export interface P1Event {
 poiEvidence?:P1PoiEvidence;assessment?:{verdict:'reasonable'|'review';reason:string;radiusMeters:number;rule:string;pois:P1PoiEvidence['pois'];source:'mock'};
 id:string;orderId:string;projectId:string;type:P1EventType;phase:'started'|'recovered'|'enter'|'exit';
 occurredAt:number;receivedAt:number;address:string;durationMinutes:number;distanceMeters:number;
 weatherType?:string;message?:string;sourceMessageId?:string;
 originalResult?:string;corrections?:P1Correction[];target?:'origin'|'destination';result:string;taskIds:P1SkillId[];configVersion:number;
}
export interface P1Anomaly {
 id:string;orderId:string;kind:'超时停车'|'在途离线'|'线路偏离'|'晚发'|'晚到'|'恶劣天气';
 status:'active'|'recovered'|'corrected';firstAt:number;lastAt:number;nextReminderAt:number;
 originalReason?:string;corrections?:P1Correction[];repeatCount:number;reason:string;deadlineAt?:number;eventId?:string;configVersion:number;taskId:P1SkillId;
}
export interface P1Log {id:string;projectId:string;orderId:string;taskId:P1SkillId;at:number;kind:'开始'|'基础事件'|'结果'|'提醒'|'恢复'|'结束'|'配置'|'失败';text:string}
