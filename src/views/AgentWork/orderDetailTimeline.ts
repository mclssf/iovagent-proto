import type { Order, TransportDetailEvent, TransportMilestoneUpdate, TransportStageId } from './interface';

export const transportStages: { id: TransportStageId; label: string; fenceLabel?: string }[] = [
  { id: 'created', label: '运单创建' },
  { id: 'loading', label: '装货中', fenceLabel: '进入起始地' },
  { id: 'inTransit', label: '在途', fenceLabel: '离开起始地' },
  { id: 'arrived', label: '已到达', fenceLabel: '进入目的地' },
  { id: 'completed', label: '已完成', fenceLabel: '离开目的地' },
];

// 旧版演示运单仅有一张单的事件证据；其他运单不补造历史事件。
const firstOrderId = 'WB20260509001';
const firstOrderMilestones: Partial<Record<TransportStageId, string>> = {
  loading: '2026-05-15 08:35',
  inTransit: '2026-05-15 10:28',
};

const firstOrderFences: Partial<Record<TransportStageId, string>> = {
  loading: '2026-05-15 08:35',
  inTransit: '2026-05-15 10:28',
};

export const transportDetailEvents: TransportDetailEvent[] = [
  {
    id: 'WB20260509001-PARK-01', orderId: firstOrderId, stage: 'inTransit',
    at: '2026-05-15 13:42', label: '超时停车', risk: '低风险', abnormal: false,
    parameters: 'G60 嘉兴服务区内 · 持续 99 分钟',
    basis: '服务区内停靠，轨迹连续，符合长途运输休息场景。',
  },
  {
    id: 'WB20260509001-PARK-02', orderId: firstOrderId, stage: 'inTransit',
    at: '2026-05-15 17:06', label: '超时停车', risk: '高风险', abnormal: true,
    parameters: '萍乡物流园 · 持续 94 分钟',
    basis: '非目的地物流园停靠，缺少授权中转及货物状态证据，需人工复核。',
  },
  {
    id: 'WB20260509001-DEVIATION-01', orderId: firstOrderId, stage: 'inTransit',
    at: '2026-05-15 16:22', label: '轨迹偏移', risk: '高风险', abnormal: true,
    parameters: '沪昆高速沿线 · 最大偏离规划路线 1.2 公里 · 持续 23 分钟',
    basis: '实际轨迹与高德规划路线距离超过 500 米阈值，偏移段已在地图标红。',
  },
  {
    id: 'WB20260509001-GPS-01', orderId: firstOrderId, stage: 'inTransit',
    at: '2026-05-15 19:12', label: '轨迹异常', risk: '高风险', abnormal: true,
    parameters: '沪昆高速湖南段',
  },
];

export function milestoneTime(order: Order, stage: TransportStageId, updates: Partial<Record<TransportStageId, TransportMilestoneUpdate>>) {
  if (stage === 'created') return order.startTime;
  return updates[stage]?.time || (order.id === firstOrderId ? firstOrderMilestones[stage] : undefined) || '';
}

export function fenceTime(order: Order, stage: TransportStageId) {
  return order.id === firstOrderId ? firstOrderFences[stage] || '' : '';
}

export function currentStage(order: Order, updates: Partial<Record<TransportStageId, TransportMilestoneUpdate>>): TransportStageId {
  const latest = [...transportStages].reverse().find(({ id }) => milestoneTime(order, id, updates));
  const statusStage: TransportStageId = order.status === '已完成' ? 'completed'
    : order.status === '已到货' ? 'arrived'
      : order.status === '在途' ? 'inTransit'
        : order.status === '装货中' ? 'loading' : 'created';
  return transportStages.findIndex((item) => item.id === (latest?.id || 'created')) > transportStages.findIndex((item) => item.id === statusStage)
    ? latest!.id : statusStage;
}

export function detailEvents(orderId: string) {
  return transportDetailEvents.filter((event) => event.orderId === orderId).sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
}

export function validateMilestoneTime(
  order: Order,
  stage: Exclude<TransportStageId, 'created'>,
  time: string,
  updates: Partial<Record<TransportStageId, TransportMilestoneUpdate>>,
  now: number,
) {
  const parsed = Date.parse(`${time.replace(' ', 'T')}:00+08:00`);
  if (!time || !Number.isFinite(parsed)) return '请输入有效的北京时间。';
  const created = Date.parse(`${order.startTime.replace(' ', 'T')}:00+08:00`);
  if (parsed < created) return '节点时间不能早于运单创建时间。';
  if (parsed > now) return '节点时间不能晚于当前时间。';
  const stageIndex = transportStages.findIndex((item) => item.id === stage);
  for (const [index, item] of transportStages.entries()) {
    if (item.id === stage) continue;
    const other = milestoneTime(order, item.id, updates);
    if (!other) continue;
    const otherTime = Date.parse(`${other.replace(' ', 'T')}:00+08:00`);
    if (index < stageIndex && parsed < otherTime) return `不能早于${item.label}时间。`;
    if (index > stageIndex && parsed > otherTime) return `不能晚于${item.label}时间。`;
  }
  return '';
}
