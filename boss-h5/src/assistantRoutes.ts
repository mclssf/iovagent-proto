import type { LocationQuery, RouteLocationRaw } from 'vue-router';

export const defaultAssistant = 'daka';
export const assistants = [
  { value: 'fleet', label: '车队管家', route: 'home' },
  { value: defaultAssistant, label: '大卡数字人', route: 'daka-chat' },
] as const;
export type Assistant = typeof assistants[number]['value'];

export function assistantRoute(value: string, from: LocationQuery): RouteLocationRaw | undefined {
  const target = assistants.find(item => item.value === value);
  if (!target) return;
  // 助手往返保留显式选择的对话范围；不携带登录参数或其他任意查询参数。
  const query: Record<string, string> = {};
  if (from.mode === 'general') query.mode = 'general';
  if (from.data === 'sample') query.data = 'sample';
  return { name: target.route, query };
}

export function isStandaloneAssistant() {
  return window.parent === window && !window.daka
    && ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
}
