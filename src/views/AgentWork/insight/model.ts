import type { AMapCoordinate as Point } from '@/utils/amap';
export type { Point };
export type Scope = { tenant: string; project: string; order: string };
export const scopeKey = (scope: Scope) => JSON.stringify([scope.tenant, scope.project, scope.order]);
export type Scene = '通用运输' | '固废运输';
export type Rules = {
  scene: Scene; area: '水岸及客户区域' | '仅水岸' | '仅客户区域' | '仅风险点';
  meters: number; minutes: number; strict?: boolean; action?: string; manual?: string;
};
export type PlaceDraft = {
  route: string; name: string; position?: Point; radius: number; note: string;
};
export type RiskPlace = PlaceDraft & {
  id: string; position: Point; reported: boolean; evidence: string[]; order: string;
};
export type RouteBook = { places: RiskPlace[]; rules: Record<string, Rules> };
export type Boundary = {
  id: string; name: string; type: '水岸' | '客户区域'; source: string;
  polygon: Point[]; precision: number; privatePoint?: boolean;
};
export type Leg = { id: string; order: string; plate: string; from: number; to: number };
export type StopProof = {
  order: string; from: number; to: number; center: Point; radius: number; text: string;
};
export type Observation = {
  id: string; number: number; leg: string; plate: string; kind: '停车' | '经过' | '缺口' | '偏离';
  from: number; to: number; address: string; path: Point[]; precision: number;
  source: string; proof?: StopProof; eventId?: number; alert?: string;
};
export type OrderContext = {
  scope: Scope; plate: string; route: string; cargo: string; start: number; cutoff: number;
  legs: Leg[]; observations: Observation[]; boundaries: Boundary[]; plans: string[];
  trackSource: '定位记录' | '途经路线' | '无轨迹';
  missing: string[]; rules: Rules; rulesVersion: string; revision: string;
};
export type Priority = '优先核查' | '需关注' | '关注区域' | '数据不足' | '已有解释';
export type Finding = {
  id: string; event: Observation; area?: Boundary; nearest?: Point; meters?: number; error?: number;
  priority: Priority; summary: string; environment: string; business: string; rule: string;
  limits: string; advice: string; change?: string;
};
export type ImageInfo = {
  source: string; capturedAt?: string; center?: Point; extent: Point[]; unavailable?: string;
};
export const reviewStates = ['待核查', '已有正常解释', '需进一步核查'] as const;
export type Review = { findingId: string; state: typeof reviewStates[number]; note: string; at: number };
export type Exchange = { question: string; reply: string; findingId?: string };
export type Turn = { role: 'user' | 'agent'; text: string };
export type Plan = { base: number; rules: Rules; turns: Turn[]; saveRule?: boolean };
export type RunIdentity = { scope: Scope; analysisId: string; version: number };
export type Analysis = RunIdentity & {
  dialogue?: Turn[];
  savedRule?: boolean;
  context: OrderContext; rules: Rules; ruleVersion: string; started: number; stage: number;
  status: '分析中' | '部分结果' | '有命中' | '无命中' | '数据不足' | '失败' | '已取消';
  findings: Finding[]; exchanges: Exchange[]; reviews: Review[]; error?: string; request?: string;
};
export type Session = { scope: Scope; runs: Analysis[]; plan?: Plan; intro?: Turn[]; point?: PlaceDraft; awaitingRule?: boolean };
export type Filter = '全部' | '长时间停车' | Priority;
export type InsightView = {
  open: boolean; version?: number; selected: string; reference: string; verify: string;
  filter: Filter; focus: number; draft: string;
};
export const active = (run?: Analysis) => run?.status === '分析中' || run?.status === '部分结果';
export const completed = (run: Analysis) => ['有命中', '无命中', '数据不足'].includes(run.status);
export const stages = [
  '读取本单及轨迹，检查承运范围', '沿线匹配水岸和客户敏感区域', '核对停车、偏离和定位缺口',
  '比对轨迹与敏感区域边界', '核对装卸、计划停靠及业务凭证', '关联影像来源与环境依据', '汇总线索、证据缺口及建议',
];
export const priorities: Record<Priority, { tone: string; icon: 'alert' | 'check' | 'info' | 'locate' }> = {
  优先核查: { tone: 'red', icon: 'alert' }, 需关注: { tone: 'amber', icon: 'alert' },
  数据不足: { tone: 'slate', icon: 'info' }, 关注区域: { tone: 'blue', icon: 'locate' },
  已有解释: { tone: 'green', icon: 'check' },
};
