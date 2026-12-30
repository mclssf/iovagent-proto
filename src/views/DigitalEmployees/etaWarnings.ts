import { parseLocal } from '@/views/Phase1/catalog';
import type { MonitoredOrder } from './types';

export const timingWarningTitles = { load: '装货预警', unload: '卸货预警' } as const;
export type TimingStage = keyof typeof timingWarningTitles;

export interface StopForecast {
  place: string;
  plannedAt: string;
  eta: string;
}

export interface TimingWarning extends StopForecast {
  order: MonitoredOrder;
  overdueMinutes: number;
}

export function timingWarnings(orders: MonitoredOrder[], stage: TimingStage): TimingWarning[] {
  return orders.flatMap(order => {
    const forecast = order.status === '已完成' ? undefined : order.forecasts?.[stage];
    if (!forecast) return [];
    const overdueMinutes = (parseLocal(forecast.eta) - parseLocal(forecast.plannedAt)) / 60_000;
    return Number.isFinite(overdueMinutes) && overdueMinutes > 0 ? [{ order, ...forecast, overdueMinutes }] : [];
  }).sort((a, b) => b.overdueMinutes - a.overdueMinutes || a.order.id.localeCompare(b.order.id));
}
