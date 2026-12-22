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
      '黄色代表低风险，红色代表高风险。点击风险地点可查看提示并进入「修改位置信息」。',
      '运单只展示自身对应的装卸点及事件，调度单汇总其包含的装卸点。',
    ],
  },
  missedStop: {
    kind: '修改',
    title: '从未经过装卸地事件确认位置',
    summary: '在运输事件中直接修正异常地点。',
    rules: [
      '「未经过装货地／卸货地」事件提供「修改位置信息」入口。可在调度单 D26102707106 查看样例。',
      '保存后，同一浏览器内的关联列表和详情使用新位置。历史异常继续保留，并标记「位置已确认」。',
    ],
  },
  confirmLocation: {
    kind: '新增',
    title: '地图定位并确认 POI',
    summary: '提供从填写地点到合并或新增位置的确认流程。',
    rules: [
      '在「确认或调整地点」中确认地址或坐标，也可在地图上选点。核对后点击「确认地点」，再选择合并或新增。',
      '开启 POI 自动合并且范围内有候选时，可以合并到已有地点或新增。关闭自动合并、或范围内无候选时，可以新增。',
    ],
  },
  merge: {
    kind: '新增',
    title: 'POI自动合并',
    summary: '在「项目 → 做任务 → 在途监听」配置位置确认的合并候选范围。',
    rules: [
      '原型默认开启，距离为 500 米。可编辑距离，也可暂停或重新开启。',
      '位置确认时，原型按配置的距离展示附近候选，由操作者选择合并或新增。',
    ],
  },
  sync: {
    kind: '新增',
    title: '爬取POI',
    summary: '在「在途监听」开启任务后，用客户系统样例模拟同步地点。',
    rules: [
      '导入可带名称、详细地址和经纬度。详细地址与坐标至少提供一项，坐标须经纬成对且合法。',
      '原型使用 Mock 数据演示同步和校验，真实客户系统同步接口及历史围栏回算待实现。',
    ],
  },
} satisfies Record<string, ReviewChange>;

export type ChangeId = keyof typeof changes;

const sampleDispatch = { name: 'agent-work-dispatch-detail', params: { dispatchId: 'D26102707106' } };
const monitorTasks = { name: 'agent-work-daily-tasks', query: { projectId: 'P-HX', monitor: '1' } };

export const changeDestinations: Record<ChangeId, RouteLocationRaw> = {
  location: { name: 'agent-work-orders' },
  missedStop: sampleDispatch,
  confirmLocation: sampleDispatch,
  merge: monitorTasks,
  sync: monitorTasks,
};

export interface ReviewPage {
  routes: Record<string, string>;
  summary: string;
  changes?: ChangeId[];
  example?: { label: string; to: RouteLocationRaw };
}

export const pages: ReviewPage[] = [
  {
    routes: { 'agent-work-orders': '运单列表', 'agent-work-risk': '风险运单' },
    summary: '查看运单、运输状态和装卸地点，从风险地点进入位置调整。',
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
    routes: { 'agent-work-dispatch-detail': '调度单详情', 'agent-work-dispatch-waybill-detail': '运单详情' },
    summary: '在地图和运输事件中核对装卸位置。调度单可查看关联运单，运单详情按当前运单展示。',
    changes: ['location', 'missedStop', 'confirmLocation'],
    example: {
      label: '打开调度单样例 D26102707106',
      to: sampleDispatch,
    },
  },
  {
    routes: { 'agent-work-daily-tasks': '做任务' },
    summary: '切换「任务」和「在途监听」。V3.1 的两项 POI 任务位于项目的「在途监听」。',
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
    routes: { 'agent-work-knowledge-base': '知识库', 'agent-work-knowledge-base-empty': '知识库空状态', 'agent-ops': '运营配置' },
    summary: '保留已有配置及页面入口。',
  },
];

export const versionScope = 'V3.1 加入装卸地点管理、运单和调度单位置确认、数字员工及跟单员监控。';
export const demoBoundary = 'POI 保存状态在当前浏览器内生效。客户 TMS 同步、历史围栏回算尚未接入。旧版演示样例 D26102306604 的 A/B 换车和轨迹指标为模拟数据，客户 Excel 仅支持核对调度单、运单和装卸点关系。';

export const reviewVersion = 'V3.1';

export const requirementSummary = [
  { title: '装卸地点风险', summary: '运营人员在运单、调度单及运输事件中识别风险装卸点，按单据范围查看对应地点与异常。' },
  { title: '确认或调整地点', summary: '在运单、调度单中打开知识库地点表单，确认地址或坐标，或在地图上选点和绘制围栏。确认后可合并到已有地点或新增，历史异常保留。' },
  { title: '装卸货地管理', summary: '在知识库按装货地和卸货地查看记录，优先处理待确认地点。地点可录入、导入、编辑、合并和删除。' },
  { title: '跟单员监控', summary: '召唤跟单员后选择在途监控检查项，再配置规则。监控看板汇总运单状态、装卸超时与重点异常，可从对话发起批量处理。' },
  { title: '项目 POI 配置与演示同步', summary: '项目可配置自动合并范围，并用客户系统样例演示地点同步。真实同步与历史围栏回算待接入。' },
];
