import type { StopForecast, TimingStage } from './etaWarnings';
import type { P1PoiEvidence } from '@/views/AgentWork/interface';
import type { Coordinate } from '@/views/Dispatch/dispatchDemo';
import type { ScenarioStatus } from '@/views/Dispatch/dispatchScenarios';

export const categories = ['地址解析高风险', '敏感点异常', '异常停车', '超时停车风险', '装货地超时', '卸货地超时', '其他在途异常'] as const;
export type Category = typeof categories[number];
export const priorityTypes = ['敏感点异常', '晚发晚到', '未经过起终点', '恶劣天气', '在途离线', '超时停车', '线路偏离'] as const;
export type PriorityType = typeof priorityTypes[number];

export interface IssueEvidence {
  at?: string;
  eta?: string;
  minutes?: number;
  distanceMeters?: number;
  nearby?: P1PoiEvidence['pois'];
  passedPoints?: Coordinate[];
  late?: {
    kind: 'lateDeparture' | 'lateArrival';
    plannedAt: number;
    enteredAt?: number;
    thresholdAt: number;
    thresholdPoint?: Coordinate;
  };
}

export type IssueAction = 'confirm' | 'confirm-position' | 'rules' | 'sensitive' | 'delete-sensitive' | 'ignore' | 'correct' | 'fence' | 'duration' | 'filter';

export type Resolution = '已处理' | '已忽略';

export interface MonitorRules {
  scope: 'all' | 'open';
  loadMinutes: number;
  unloadMinutes: number;
  parkingMinutes: number;
}

export const defaults: MonitorRules = { scope: 'all', loadMinutes: 60, unloadMinutes: 40, parkingMinutes: 30 };

export interface MonitoredOrder {
  id: string;
  route: string;
  plate: string;
  status: ScenarioStatus;
  dispatchId?: string;
  forecasts?: Partial<Record<TimingStage, StopForecast>>;
  driver?: string;
  carrier?: string;
}

export interface IssueLocation {
  address?: string;
  coordinate?: Coordinate;
  mapCoordinate?: boolean;
  candidate?: boolean;
}

export interface IssueLocationCard extends IssueLocation {
  id: string;
  name: string;
  category: Category;
  count: number;
}

export interface MonitorIssue {
  id: string;
  orderId: string;
  category: Category;
  place: string;
  description: string;
  high: boolean;
  poiId?: string;
  coordinate?: Coordinate;
  location?: IssueLocation;
  driverPlate?: string;
  typeLabel?: string;
  priority?: PriorityType;
  evidence?: IssueEvidence;
}

export interface IssueGroup {
  id: string;
  category: Category;
  place: string;
  issues: MonitorIssue[];
  orderIds: string[];
  description: string;
  high: boolean;
}

export interface IssueNoticeCardData {
  id: string;
  category: Category;
  riskType: string;
  priority?: PriorityType;
  detail?: string;
  etaByOrder?: Record<string, string>;
  place: string;
  high: boolean;
  description: string;
  orderIds: string[];
  location?: IssueLocationCard;
}

export interface Intent {
  kind: 'configure' | 'panel' | 'batch' | 'inspect' | 'summary' | 'help';
  rules?: Partial<MonitorRules>;
  category?: Category;
  place?: string;
  action?: Resolution;
}

export const ruleLabel = (rules: MonitorRules) => `${rules.scope === 'all' ? '全部运单' : '未完成运单'} · 装货 ${rules.loadMinutes} 分钟 · 卸货 ${rules.unloadMinutes} 分钟 · 停车 ${rules.parkingMinutes} 分钟`;

export function validPatch(value?: Partial<MonitorRules>): Partial<MonitorRules> {
  const result: Partial<MonitorRules> = {};
  if (value?.scope === 'all' || value?.scope === 'open') result.scope = value.scope;
  for (const key of ['loadMinutes', 'unloadMinutes', 'parkingMinutes'] as const) {
    const minutes = value?.[key];
    if (Number.isInteger(minutes) && minutes >= 1 && minutes <= (key === 'parkingMinutes' ? 4320 : 1440)) result[key] = minutes;
  }
  return result;
}
