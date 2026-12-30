import type { RouteLocationRaw } from 'vue-router';

interface ReviewChange {
  kind: '新增' | '修改';
  title: string;
  summary: string;
  rules: string[];
}

export const changes = {
  location: {
    kind: '修改',
    title: '装卸地点与 POI 风险',
    summary: '在列表及详情中直接识别装卸地点和对应风险。',
    rules: [
      '优先显示地点名称，没有名称则显示详细地址。有名称和地址时可点击查看完整地址。',
      '运单列表只提示 POI 高风险。运单详情和知识库同时提示高风险与低风险。',
      '在运单列表打开「地点解析演示」，可体验带坐标合并、无坐标继承风险和解析后创建地点。',
      '运单只展示自身对应的装卸点及事件，调度单汇总其包含的装卸点。',
    ],
  },
  missedStop: {
    kind: '修改',
    title: '从未经过装卸地事件确认位置',
    summary: '在运输事件中直接修正异常地点。',
    rules: [
      '「未经过装货地／卸货地」事件提供「位置矫正」入口。可在调度单 D26102707106 查看样例。',
      '修改并保存后消除 POI 风险，再按项目合并配置查找候选。近 7 天内创建的关联运单重新计算围栏事件。',
      '任一进入或驶离围栏事件都可消除地点风险。装货地出现晚发或晚到时，仍有风险的装货地升级为高风险。',
    ],
  },
  confirmLocation: {
    kind: '新增',
    title: '地图定位并确认 POI',
    summary: '在同一个地点表单核对位置和围栏，确认后保存至知识库。',
    rules: [
      '点击运单详情线路里的装卸货地名称查看详细地址，再点击「位置矫正」打开地点弹窗。在地点弹窗确认地址或坐标，也可在地图上选点。确认后清除风险并回算围栏事件。多边形围栏按实际边界判断进出。',
      '项目开启自动合并时，风险消除后按配置匹配最近的无风险地点。合并后使用目标坐标，原名称存为别名。',
    ],
  },
  merge: {
    kind: '新增',
    title: 'POI自动合并',
    summary: '在「项目 → 做任务 → 在途监听」配置位置确认的合并候选范围。',
    rules: [
      '原型默认开启，距离为 500 米。可编辑距离，也可暂停或重新开启。',
      '带坐标且未命中时可直接合并。带风险的 POI 在风险消除后才参与合并。多个候选取最近的。',
    ],
  },
  sync: {
    kind: '新增',
    title: '爬取POI',
    summary: '在「在途监听」开启任务后，用客户系统样例模拟同步地点。',
    rules: [
      '导入可带名称、详细地址和经纬度。详细地址与坐标至少提供一项，坐标须经纬成对且合法。',
      '原型使用 Mock 数据演示同步和校验，客户系统同步与历史围栏回算使用演示数据。',
    ],
  },
  reportReview: {
    kind: '新增',
    title: '数字人报表送审与数据校验',
    summary: '提交审核后先核对报表字段，再依据结果进入编辑或待审核。',
    rules: [
      '点击「送审演示」，可体验校验通过、缺少运单字段和暂不支持三种结果。提交审核弹窗也可模拟运单业务不支持。',
      '校验失败或数据缺失时，从「编辑」进入会话查看原因。可调整需求，或在数据缺失时上传运单样表并重新送审。',
      '校验通过后进入待审核，接入材料有更新提示，可下载接口文档和运单导入模板。材料供接入参考，上线前可能更新。',
    ],
  },
  waybillColumns: {
    kind: '新增',
    title: '运单列表字段配置与筛选',
    summary: '按报表所需信息配置运单列表，并筛选预设基础字段。',
    rules: [
      '在「显示字段」勾选或排序扩展列。原有必要列始终展示，顺序固定，扩展列配置保存在当前浏览器。',
      '点击「预设基础字段筛选」，可组合重量区间与日期条件。预设基础字段隐藏时仍可用于筛选。',
    ],
  },
  waybillExtensions: {
    kind: '新增',
    title: '运单详情的扩展字段',
    summary: '在运单详情的「扩展字段」查看字段名称与内容。',
    rules: [
      '「扩展字段」与「运输事件」同级，按预设基础、预设计算、自定义基础和自定义计算分类。',
      '发车净重、到货时间与偏差、车次发运毛重等使用与列表一致的演示数据。查看运单 Y0152267401 可核对单车满载试算。',
    ],
  },
  generatedPageDirectory: {
    kind: '修改',
    title: '数字人生成页面的目录入口',
    summary: '「我的数字人」生成的可预览页面和已发布页面在「数字人功能」目录中打开。',
    rules: [
      '菜单展示当前项目内可访问的生成页面。点击页面后，对应菜单项会选中。',
      '「智能助理」仅可召唤跟单员，录单员和审核员展示「敬请期待」。',
    ],
  },
  trackingNotices: {
    kind: '修改',
    title: '智能助理的跟单员提醒',
    summary: '以合并后的异常组和受影响运单为单位通知用户。',
    rules: [
      '晚发晚到、未经过起终点和敏感点异常直接提醒。同一高风险 POI 涉及至少两单时提醒。',
      '异常卡展示摘要、地图和关联运单。确认位置直接清除 POI 风险，位置矫正打开 POI 编辑弹窗。未经过起终点的规则调整仅填写圆形围栏半径。',
      '高风险停车、离线和偏离默认在北京时间 08:00 至 18:00 每小时汇总全部待处理异常，可在提醒设置修改。',
      '看板按 ETA 与计划装卸时间计算时效预警。点击预警查看运单、司机与预计超时时长。',
      '「加入敏感点」只确认名称和范围。处置结果直接出现在对话中，保留当前滚动位置。',
    ],
  },
  reportFieldOps: {
    kind: '新增',
    title: '运单报表字段运营配置',
    summary: '维护通用字段的校验和计算规则，按客户配置可用字段与自定义公式。',
    rules: [
      '通用字段管理提供预设基础字段和预设计算字段，支持业务说明和 PostgreSQL 16 SQL。',
      '可请公司模型生成 SQL 草稿，采用后可编辑并保存。预览只保存规则，未接入数据库执行。',
      '客户配置支持预设字段启停、自定义字段结构和自然语言或 SQL 规则，提供接口配置 JSON。',
    ],
  },
} satisfies Record<string, ReviewChange>;

export type ChangeId = keyof typeof changes;

const sampleDispatch = { name: 'agent-work-dispatch-detail', params: { dispatchId: 'D26102707106' } };
const sampleExtensionWaybill = { name: 'agent-work-dispatch-waybill-detail', params: { dispatchId: 'D26102807104', waybillId: 'Y0152267401' } };
const monitorTasks = { name: 'agent-work-daily-tasks', query: { projectId: 'P-HX', monitor: '1' } };

export const changeDestinations: Record<ChangeId, RouteLocationRaw> = {
  location: { name: 'agent-work-orders' },
  missedStop: sampleDispatch,
  confirmLocation: sampleDispatch,
  merge: monitorTasks,
  sync: monitorTasks,
  reportReview: { name: 'agent-work-humans' },
  waybillColumns: { name: 'agent-work-orders' },
  waybillExtensions: sampleExtensionWaybill,
  generatedPageDirectory: { name: 'agent-work-humans' },
  trackingNotices: { name: 'agent-work-digital-employees', query: { role: 'tracking' } },
  reportFieldOps: { name: 'agent-ops', query: { fields: 'common' } },
};

export interface ReviewPage {
  routes: Record<string, string>;
  summary: string;
  changes?: ChangeId[];
  example?: { label: string; to: RouteLocationRaw };
}

export const pages: ReviewPage[] = [
  {
    routes: { 'agent-work-orders': '运单列表' },
    summary: '查看运输状态和装卸地点，配置扩展列，按预设基础字段筛选。',
    changes: ['waybillColumns', 'location', 'confirmLocation'],
    example: { label: '打开运单列表', to: { name: 'agent-work-orders' } },
  },
  {
    routes: { 'agent-work-risk': '风险运单' },
    summary: '查看风险运单和装卸地点，从风险地点进入位置调整。',
    changes: ['location', 'confirmLocation'],
    example: { label: '打开运单列表', to: { name: 'agent-work-orders' } },
  },
  {
    routes: { 'agent-work-dispatches': '调度单列表' },
    summary: '按调度查看运输状态和装卸地点，进入调度单详情。',
    changes: ['location', 'confirmLocation'],
    example: { label: '打开调度单列表', to: { name: 'agent-work-dispatches' } },
  },
  {
    routes: { 'agent-work-dispatch-detail': '调度单详情' },
    summary: '在地图和运输事件中核对装卸位置，查看调度单下的关联运单。',
    changes: ['location', 'missedStop', 'confirmLocation'],
    example: {
      label: '打开调度单样例 D26102707106',
      to: sampleDispatch,
    },
  },
  {
    routes: { 'agent-work-dispatch-waybill-detail': '运单详情' },
    summary: '查看当前运单的运输事件和扩展字段。',
    changes: ['waybillExtensions', 'location', 'missedStop', 'confirmLocation'],
    example: { label: '打开扩展字段样例 Y0152267401', to: sampleExtensionWaybill },
  },
  {
    routes: { 'agent-work-daily-tasks': '做任务' },
    summary: '切换「任务」和「在途监听」。V3.2 的两项 POI 任务位于项目的「在途监听」。',
    changes: ['merge', 'sync'],
    example: { label: '打开在途监听', to: monitorTasks },
  },
  {
    routes: { 'agent-work-agent': '数字人工作台', 'agent-work-long-tasks': '长任务', 'agent-work-downloads': '下载中心' },
    summary: '沿用原有工作台、任务跟踪和下载流程。',
  },
  {
    routes: { 'agent-work-projects': '项目列表', 'agent-work-project-create': '新建项目', 'agent-work-project-detail': '项目详情', 'agent-work-analytics': '数据分析' },
    summary: '沿用项目管理及分析页面。从项目进入「做任务」可查看本版的在途监听配置。',
  },
  {
    routes: { 'agent-work-humans': '我的数字人' },
    summary: '创建报表功能、提交数据校验，以及补全样表或下载接入材料。可访问的生成页面在「数字人功能」目录展示。',
    changes: ['reportReview', 'generatedPageDirectory'],
    example: { label: '打开报表送审演示', to: { name: 'agent-work-humans', query: { create: '1', demo: '1' } } },
  },
  {
    routes: { 'agent-work-installed-human': '数字人功能页面' },
    summary: '通过「数字人功能」目录打开当前项目的生成页面。',
    changes: ['generatedPageDirectory'],
  },
  {
    routes: { 'tms-dispatches': '客户 TMS 调度单列表', 'tms-dispatch-detail': '客户 TMS 调度单详情' },
    summary: '沿用客户 TMS 列表及嵌入式轨迹详情。进入嵌入详情后，可在该页面查看 POI 变更。',
  },
  {
    routes: { 'agent-work-transport-orders': '运输工作台（历史入口）', 'agent-work-transport-detail': '运输详情（历史入口）', 'agent-work-transport-risk': '风险事件（历史入口）' },
    summary: '保留历史运输工作台和事件查看入口。',
  },
  {
    routes: { 'agent-work-cargo-sources': '货源', 'agent-work-cargo-quotes': '报价', 'agent-work-private-capacity': '运力池' },
    summary: '沿用货源、报价及运力页面。',
  },
  {
    routes: { 'agent-work-knowledge-base': '知识库', 'agent-work-knowledge-base-empty': '知识库空状态' },
    summary: '在装货地与卸货地页签优先查看待确认风险，支持新增、导入、合并、删除和位置矫正。',
  },
  {
    routes: { 'agent-work-digital-employees': '智能助理' },
    summary: '召唤跟单员，查看在途重点提醒并处理关联异常。',
    changes: ['trackingNotices'],
    example: { label: '打开跟单员会话', to: { name: 'agent-work-digital-employees', query: { role: 'tracking' } } },
  },
  {
    routes: { 'agent-ops': '智能体运营配置' },
    summary: '在运单报表菜单维护预设定义、客户字段及 SQL 规则。',
    changes: ['reportFieldOps'],
    example: { label: '打开通用字段管理', to: { name: 'agent-ops', query: { fields: 'common' } } },
  },
];

export const versionScope = 'V3.2 包含装卸地点风险与位置矫正、跟单员监控、动态长监控、一期运单扩展字段和客户事件同步。';
export const demoBoundary = '原型使用样例演示地点解析、围栏回算、跟单员提醒、时效预警和现有运单字段。长监控扣费、26 个扩展字段的生产赋值及客户事件实时回调按本版 PRD 联调验收。';

export const reviewVersion = 'V3.2';

export const requirementSummary = [
  { title: '装卸地点风险', summary: '运营人员在运单、调度单及运输事件中识别风险装卸点，按单据范围查看对应地点与异常。' },
  { title: '确认或调整地点', summary: '在运单、调度单中打开知识库地点表单，确认地址或坐标，或在地图上选点和绘制围栏。修改后消除风险，按项目配置决定是否合并，再回算近 7 天内创建的关联运单围栏事件。' },
  { title: '装卸货地管理', summary: '在知识库按装货地和卸货地查看记录，优先处理待确认地点。地点可录入、导入、编辑、合并和删除。' },
  { title: '跟单员监控', summary: '召唤跟单员后先选检查项，再配置监控范围和参数。看板展示 ETA 时效预警，重点异常支持卡片处置，结果直接显示在对话中。录单员、审核员与外部通道展示敬请期待。' },
  { title: '动态监控与计费', summary: '动态窗口决定最晚监控期限。每 168 小时按运单计费，回溯跨周期可一次扣多次，续扣失败后暂停监控。' },
  { title: '一期扩展字段及客户同步', summary: '新增 26 个字段，其中 11 个由客户接口或录入提供。围栏、换车、上下高速和异常使用统一回调，按类型订阅和分发。' },
  { title: '运单报表运营配置', summary: '维护通用字段和 SQL 草稿。按客户启用预设字段、维护自定义字段并下载接口配置 JSON。' },
  { title: '数字人报表送审', summary: '提交后先进行数据校验。缺字段时可补运单样表，暂不支持时可修改需求，通过后进入待审核并提供接入材料下载。' },
  { title: '运单字段配置', summary: '必要列固定展示。扩展列可显隐与排序，预设基础字段可组合筛选，详情可按类别查看扩展值。' },
  { title: '生成页面入口', summary: '「我的数字人」中可预览及已发布的页面归入当前项目的「数字人功能」目录。' },
  { title: '项目 POI 配置与演示同步', summary: '项目可配置自动合并范围，并用客户系统样例演示地点同步。' },
];
