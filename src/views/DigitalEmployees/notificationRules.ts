import { groupIssues } from './dashboard';
import type { IssueGroup, IssueLocationCard, MonitorIssue } from './types';

export interface ReminderSchedule {
  start: string;
  end: string;
  intervalMinutes: number;
}

export const defaultReminderSchedule: ReminderSchedule = { start: '08:00', end: '18:00', intervalMinutes: 60 };

function minuteOfDay(time: string) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return NaN;
  const [hour, minute] = time.split(':').map(Number);
  return hour * 60 + minute;
}

export function validReminderSchedule(schedule: ReminderSchedule) {
  return minuteOfDay(schedule.start) <= minuteOfDay(schedule.end)
    && Number.isInteger(schedule.intervalMinutes) && schedule.intervalMinutes >= 1 && schedule.intervalMinutes <= 1440;
}

export function reminderSlot(now: number, schedule: ReminderSchedule) {
  if (!validReminderSchedule(schedule)) return undefined;
  const local = new Date(now + 8 * 60 * 60 * 1000).toISOString();
  const minute = minuteOfDay(local.slice(11, 16));
  const offset = minute - minuteOfDay(schedule.start);
  if (offset < 0 || minute > minuteOfDay(schedule.end) || offset % schedule.intervalMinutes !== 0) return undefined;
  return local.slice(0, 16);
}

export function eligibleAddressGroup(group: IssueGroup) {
  return group.category === '地址解析高风险' && group.high && group.orderIds.length >= 2
    && group.issues.some(issue => issue.poiId);
}

export function immediateGroups(issues: MonitorIssue[], pending: MonitorIssue[]) {
  const openIds = new Set(pending.map(issue => issue.id));
  return groupIssues(issues.filter(issue => issue.category === '地址解析高风险'
    || openIds.has(issue.id) && (issue.priority === '未经过起终点' || issue.priority === '晚发晚到' || issue.priority === '敏感点异常')))
    .filter(group => group.category !== '地址解析高风险'
      || eligibleAddressGroup(group) && group.issues.some(issue => openIds.has(issue.id)));
}

const scheduledTypes = ['超时停车', '在途离线', '线路偏离'] as const;
const scheduledLabels = { 超时停车: '异常停车', 在途离线: '在途离线', 线路偏离: '线路偏离' } as const;

export interface ReminderLocation extends IssueLocationCard {
  description?: string;
  at?: string;
  minutes?: number;
}

export interface ReminderOrder {
  id: string;
  count: number;
  minutes: number;
  measuredCount?: number;
  locations?: ReminderLocation[];
}

export interface ReminderSummary {
  label: string;
  orders: ReminderOrder[];
  averageCount: number;
  averageMinutes: number | null;
}

export function scheduledSummaries(issues: MonitorIssue[]): ReminderSummary[] {
  return scheduledTypes.flatMap(type => {
    const byOrder = new Map<string, ReminderOrder & { measuredCount: number; locations: ReminderLocation[] }>();
    for (const issue of issues) {
      if (!issue.high || issue.priority !== type) continue;
      const row = byOrder.get(issue.orderId) ?? { id: issue.orderId, count: 0, minutes: 0, measuredCount: 0, locations: [] };
      const duration = issue.evidence?.minutes;
      row.count++;
      if (duration != null && Number.isFinite(duration) && duration >= 0) {
        row.minutes += duration;
        row.measuredCount++;
      }
      row.locations.push({
        ...issue.location, coordinate: issue.location?.coordinate ?? issue.coordinate, id: issue.id,
        name: issue.place, category: issue.category, count: 1, description: issue.description, at: issue.evidence?.at, minutes: duration,
      });
      byOrder.set(row.id, row);
    }
    if (!byOrder.size) return [];
    const orders = [...byOrder.values()].sort((a, b) => b.minutes - a.minutes || a.id.localeCompare(b.id));
    for (const row of orders) {
      row.locations.sort((a, b) => Number(Boolean(b.coordinate)) - Number(Boolean(a.coordinate))
        || (b.minutes ?? -1) - (a.minutes ?? -1));
    }
    const count = orders.reduce((total, row) => total + row.count, 0);
    const minutes = orders.reduce((total, row) => total + row.minutes, 0);
    return [{ label: scheduledLabels[type], orders, averageCount: count / orders.length,
      averageMinutes: orders.every(row => row.measuredCount === row.count) ? minutes / count : null }];
  });
}
