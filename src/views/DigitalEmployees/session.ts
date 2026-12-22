import { defineStore } from 'pinia';
import { roles, type EmployeeConfig, type EmployeeRole } from './catalog';
import type { MonitorSetupDraft } from './monitorSetup';
import type { MonitorSnapshot } from './dashboard';
import { categories, type Category, type Intent, type IssueLocationCard, type IssueNoticeCardData, type MonitorRules, type Resolution } from './types';

export interface Message {
  side: 'employee' | 'user';
  text: string;
  source?: '公司模型' | '本地解析';
  orderIds?: string[];
  issueIds?: string[];
  locations?: IssueLocationCard[];
  riskCards?: IssueNoticeCardData[];
  notice?: '监控简报' | '监控提醒' | '模拟重点异常';
}

interface Batch {
  issueIds: string[];
  action: Resolution;
  label: string;
}

export interface EmployeeSession {
  messages: Message[];
  setup?: MonitorSetupDraft;
  monitorInitialized?: boolean;
  unsummoned?: boolean;
  active?: MonitorRules;
  config?: EmployeeConfig;
  pausedAt?: number;
  pausedSnapshot?: MonitorSnapshot;
  pausedRules?: MonitorRules;
  briefDueAt?: number;
  demoAlertDueAt?: number;
  seenIssueIds?: string[];
  unread?: number;
  batch?: Batch;
  focus?: { category: Category; place?: string };
  handled: Record<string, { action: Resolution; time: number }>;
}

const key = 'iovagent-v31-digital-employee-sessions';
type Projects = Record<string, Partial<Record<EmployeeRole, EmployeeSession>> & { sidebarDemoPrepared?: boolean | 'v2' }>;

function readSessions(): Projects {
  try { return JSON.parse(localStorage.getItem(key) ?? '{}') ?? {}; }
  catch { return {}; }
}

const greeting = {
  tracking: '我是跟单员，会跟踪当前项目的运单，把装卸时效和在途风险按地点汇总。点击「演示初始化」，先选择在途检查项，再配置监控范围和对应规则。',
  entry: '我可以协助整理运单资料。你可以通过数字人技能打开表格运单、群消息录单员、邮箱连接或 TMS 同步。',
  review: '我可以协助核对运单和运输证据。你可以从数字人技能使用运单补充、运单纠错、轨迹真实性专家或到货时效专家。',
};

export const useEmployeeSessions = defineStore('digital-employee-sessions', {
  state: () => ({ projects: readSessions() }),
  actions: {
    prepareSidebarDemo(projectId: string) {
      if (projectId !== 'P-HX') return;
      const project = this.projects[projectId] ??= {};
      if (project.sidebarDemoPrepared === 'v2') return;
      project.entry ??= { messages: [{ side: 'employee', text: greeting.entry }], handled: {} };
      project.entry.unsummoned = true;
      delete project.entry.pausedAt;
      if (!project.sidebarDemoPrepared) {
        project.review ??= { messages: [{ side: 'employee', text: greeting.review }], handled: {} };
        project.review.unsummoned = true;
      }
      project.sidebarDemoPrepared = 'v2';
      this.persist();
    },
    open(projectId: string, role: EmployeeRole) {
      const project = this.projects[projectId] ??= {};
      if (!project[role]) {
        project[role] = { messages: [{ side: 'employee', text: greeting[role] }], handled: {} };
        this.persist();
      } else if (project[role]?.unsummoned) {
        project[role].unsummoned = false;
        this.persist();
      }
    },
    notify(session: EmployeeSession, text: string, notice: NonNullable<Message['notice']>, orderIds?: string[], issueIds?: string[], riskCards?: IssueNoticeCardData[]) {
      session.messages.push({ side: 'employee', text, notice, orderIds, issueIds, riskCards });
      session.unread = (session.unread || 0) + 1;
      this.persist();
    },
    read(session: EmployeeSession) {
      if (session.unread) {
        session.unread = 0;
        this.persist();
      }
    },
    persist() {
      try { localStorage.setItem(key, JSON.stringify(this.projects)); }
      catch { /* State is still available in the open page. */ }
    },
  },
});

export function employeeStatus(role: EmployeeRole, session?: EmployeeSession) {
  if (!session || session.unsummoned) return '未召唤';
  if (session.pausedAt) return '已暂停';
  if (session?.active) return '运行中';
  return role === 'tracking' ? '待初始化' : '待命';
}

export const roleFor = (value: unknown) => roles.find(role => role.id === value);

export const aliases: Record<Category, RegExp> = {
  地址解析高风险: /地址|解析|POI/i,
  异常停车: /异常停车|敏感点|敏感区域/,
  超时停车风险: /停车|停靠/,
  装货地超时: /装货(地|点|超时)/,
  卸货地超时: /卸货(地|点|超时)/,
  其他在途异常: /偏航|偏移|离线|在途异常|其他异常/,
};

export const explicitCategory = (text: string) => categories.find(value => text.includes(value));

export function localIntent(text: string): Intent {
  const action = /忽略/.test(text) ? '已忽略' : /已处理|结案|批量处理|标记处理|归档/.test(text) ? '已处理' : undefined;
  const category = explicitCategory(text) ?? categories.find(value => aliases[value].test(text));
  if (action) return { kind: 'batch', category, action };
  const rules: Partial<MonitorRules> = {};
  for (const [key, label] of [['loadMinutes', '装货'], ['unloadMinutes', '卸货'], ['parkingMinutes', '停车']] as const) {
    const match = text.match(new RegExp(label + '(?:地|点|节点)?(?:超时)?[^\\d，。；,;]{0,14}(-?\\d+(?:\\.\\d+)?)\\s*(分钟|小时|分|h)?', 'i'));
    if (match) rules[key] = Number(match[1]) * (/小时|h/i.test(match[2] ?? '') ? 60 : 1);
  }
  if (/未完成|进行中/.test(text)) rules.scope = 'open';
  else if (/全部运单|所有运单/.test(text)) rules.scope = 'all';
  if (Object.keys(rules).length || /默认规则|默认参数|初始化|设置|调整.{0,5}规则/.test(text)) return { kind: 'configure', rules };
  if (category) return { kind: 'inspect', category };
  return { kind: /概览|摘要|看板|重点异常|运单数量|需要处理/.test(text) ? 'summary' : 'help' };
}
