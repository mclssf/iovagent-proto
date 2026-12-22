import { phaseSkills } from '@/views/Phase1/catalog';
import { strokeIconPaths } from '@/views/AgentWork/strokeIconPaths';
import { defaultSkills } from '@/views/AgentWork/projectSkillCatalog';

export type EmployeeRole = 'tracking' | 'entry' | 'review';

interface Role {
  id: EmployeeRole;
  name: string;
  icon: string;
  description: string;
  tags: string[];
  capabilities: string[];
  skills: string[];
}

const skillsNamed = (...ids: string[]) => defaultSkills.filter(skill => ids.includes(skill.id)).map(skill => skill.name);

export const roles: Role[] = [
  {
    id: 'tracking', name: '跟单员', icon: strokeIconPaths.truck,
    description: '从发车前跟到卸货完成。汇总项目监控进度，按地点归并异常，优先提示需要介入的运单。',
    tags: ['在途监控', '时效预警', '批量处置'],
    capabilities: ['跟踪运单与多装多卸调度，识别装卸、围栏、上下高速和换车事件', '监控装卸时效、停车、离线、偏航和恶劣天气，按地点归并运输异常', '查看车辆位置、轨迹和预计到达，对话调整规则并批量处理异常'],
    skills: [...phaseSkills.map(skill => skill.name), ...defaultSkills.filter(skill => skill.type === 'logistics'
      && !phaseSkills.some(phase => phase.id === skill.id) && !['运单补充', '运单纠错'].includes(skill.name))
      .map(skill => skill.name), '物流天气'],
  },
  {
    id: 'entry', name: '录单员', icon: strokeIconPaths.fileSpreadsheet,
    description: '整理群消息、邮件、表格或已连接 TMS 中的运输信息，形成可核对的运单资料。',
    tags: ['运单录入', '多源采集', '字段校验'],
    capabilities: ['从群消息、邮件、表格或已连接 TMS 获取运单资料', '提取车牌、装卸货地和计划时间，标记缺失字段', '整理待补全记录，确认后交给跟单员跟踪'],
    skills: ['群消息录单员', '邮箱连接', ...skillsNamed('spreadsheet-waybill', 'tms-sync-employee'), '运单补充'],
  },
  {
    id: 'review', name: '审核员', icon: strokeIconPaths.shield,
    description: '核对运单、轨迹及履约证据，把差异和原因集中列给你复核。',
    tags: ['运单核验', '轨迹审核', '履约复核'],
    capabilities: ['核验运单字段和装卸货地，整理补充与纠错建议', '比对实际轨迹、围栏事件和关键时间，标记证据缺失', '归纳时效和异常研判依据，提供逐单复核清单'],
    skills: ['运单补充', '运单纠错', '轨迹真实性专家', '到货时效专家', ...skillsNamed('loading-event-expert', 'unloading-event-expert')],
  },
];

export const rolePrompts: Record<EmployeeRole, string> = {
  tracking: '我是跟单员，负责从发车前到卸货完成的运输跟踪。主要监控运单进度、装卸超时、地址解析、异常停车、离线和偏航。我会按地点归并异常，列出涉及的运单和判断依据。批量处置先给出范围，等你确认后执行。',
  entry: '我是录单员，负责整理群消息、邮件、表格或已连接 TMS 中的运单资料。我会提取车牌、装卸货地和计划时间，标出需要补齐的字段。',
  review: '我是审核员，负责核对运单、轨迹及履约证据。我会列出装卸地点、关键时间、运输轨迹和运单字段中需要复核的差异。',
};

export const employeeChannels = ['邮件', '短信', '微信', '钉钉'] as const;
export type EmployeeChannel = typeof employeeChannels[number];

export interface EmployeeConfig {
  prompt: string;
  skillIds: string[];
  channels: EmployeeChannel[];
}
