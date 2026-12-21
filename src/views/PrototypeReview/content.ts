import type { RouteLocationRaw } from 'vue-router';

interface ReviewChange {
  kind: '新增' | '修改';
  title: string;
  summary: string;
  rules: string[];
}

const dispatchList = { name: 'agent-work-dispatches' };
const dispatchExample = { name: 'agent-work-dispatch-detail', params: { dispatchId: 'D26102907103' } };
const monitoringTasks = { name: 'agent-work-daily-tasks', query: { projectId: 'P-HX', monitor: '1' } };

export const reviewVersion = 'V3.0';
export const versionScope = '在途补完计划聚焦动态监控、调度单与关联运单、换车识别。项目可按需开启上下高速监控。';
export const demoBoundary = '页面以样例演示监控窗口、状态、事件与换车结果。客户系统接口、真实车辆监听和在线地图可用性需另行核验。';

export const requirementSummary = [
  { title: '动态监控', summary: '按运输时长和计划时间计算窗口。窗口开始前预约，窗口内回溯并接续监听，超时保留结束原因。' },
  { title: '调度单与关联运单', summary: '整车运单独立监控。零担配载确认后由调度单统一监控，并把相关事件关联到受影响的运单。' },
  { title: '换车、分段轨迹与高速事件', summary: '用两车停车重合证据识别换车，或回退到接口时间，按实际承运车辆分段。上下高速可按项目开启。' },
];

export const changes = {
  window: {
    kind: '修改', title: '动态监控窗口', summary: '按单据查看监控开始、结束时间和对应状态。',
    rules: ['窗口开始前的样例不可打开详情；窗口内仍待开始的样例可查看基础信息。', '超时样例显示「已完成」和「超时结束」，详情可核对对应事件。'],
  },
  dispatch: {
    kind: '新增', title: '调度单与关联运单', summary: '调度单集中展示计划、车辆、状态和风险。',
    rules: ['可按调度单号、运单号、城市或车牌查找。', '在调度单详情的「关联运单」中，可查找并打开对应运单。'],
  },
  highway: {
    kind: '新增', title: '上下高速监控', summary: '在项目的在途监听中启动或暂停上下高速识别。',
    rules: ['显示车辆驶入或驶出高速的运输事件。两类事件属于基础事件。', '关闭监听后停止识别新事件，历史记录可继续查看。'],
  },
  transfer: {
    kind: '新增', title: '换车识别与分段轨迹', summary: '按前后车辆及换车时间查找共同停车证据。',
    rules: ['原型默认距离 500 米、停车重合 30 分钟。无匹配时可按接口时间确定换车。', '样例可查看识别来源和停车证据；轨迹按实际换车时间和车辆分段。'],
  },
} satisfies Record<string, ReviewChange>;

export type ChangeId = keyof typeof changes;

export const changeDestinations: Record<ChangeId, RouteLocationRaw> = {
  window: dispatchList,
  dispatch: dispatchList,
  highway: monitoringTasks,
  transfer: monitoringTasks,
};

interface ReviewPage {
  routes: Record<string, string>;
  summary: string;
  changes?: ChangeId[];
  example?: { label: string; to: RouteLocationRaw };
}

export const pages: ReviewPage[] = [
  {
    routes: { 'agent-work-dispatches': '调度单列表' },
    summary: '查找调度单，查看计划时间、监控窗口、车辆和风险。',
    changes: ['dispatch', 'window'],
    example: { label: '打开调度单列表', to: dispatchList },
  },
  {
    routes: { 'agent-work-dispatch-detail': '调度单详情' },
    changes: ['dispatch'],
    summary: '核对地图与运输事件；调度单另可查看关联运单。',
    example: { label: '打开调度单样例 D26102907103', to: dispatchExample },
  },
  {
    routes: { 'agent-work-dispatch-waybill-detail': '运单详情' },
    summary: '查看当前运单的装卸点及关联事件。',
  },
  {
    routes: { 'agent-work-daily-tasks': '做任务 · 在途监听' },
    summary: '进入项目的在途监听，查看高速和换车任务。',
    changes: ['highway', 'transfer'],
    example: { label: '打开在途监听', to: monitoringTasks },
  },
];
