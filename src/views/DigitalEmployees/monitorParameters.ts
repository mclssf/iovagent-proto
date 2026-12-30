import type { P1SkillId } from '@/views/AgentWork/interface';
import { phaseSkills } from '@/views/Phase1/catalog';
import { stageLabels } from '@/views/Phase1/ruleLanguage';
import { validateSetup, type MonitorSetupDraft } from './monitorSetup';

type ParameterTask = P1SkillId | 'merge';
type Unit = '分钟' | '米';

interface NumberParameter {
  label: string;
  aliases: string;
  unit: Unit;
  task: ParameterTask;
  set: (draft: MonitorSetupDraft, value: number) => void;
}

const numericParameters: NumberParameter[] = [
  ...(['parking', 'offline'] as const).flatMap((key): NumberParameter[] => {
    const activity = key === 'parking' ? '停车' : '离线';
    const name = key === 'parking' ? '(?:超时)?停车' : '(?:在途)?离线';
    const task = `p1-${key}` as const;
    return [
      { label: `${activity}时长`, aliases: `${name}(?:监听|监控)?(?:超时)?(?:时长|时间|阈值)?`, unit: '分钟', task,
        set: (draft, value) => { draft.config[key].thresholdMinutes = value; } },
      { label: `${activity}重复提醒间隔`, aliases: `${name}(?:监听|监控)?(?:重复)?提醒间隔`, unit: '分钟', task,
        set: (draft, value) => { draft.config[key].repeatMinutes = value; } },
      { label: `${activity} POI 查询范围`, aliases: `${activity}\\s*(?:POI\\s*)?(?:研判)?(?:查询范围|查询半径)`, unit: '米', task,
        set: (draft, value) => { draft.config.assessments[key].radiusMeters = value; } },
    ];
  }),
  { label: '线路偏离半径', aliases: '(?:(?:线路)?偏离|偏航|偏移)(?:监听)?(?:半径|距离|阈值)?', unit: '米', task: 'p1-deviation',
    set: (draft, value) => { draft.config.deviation.radiusMeters = value; } },
  { label: '线路偏离持续时长', aliases: '(?:线路)?偏离(?:持续)?(?:时长|时间)', unit: '分钟', task: 'p1-deviation',
    set: (draft, value) => { draft.config.deviation.minimumMinutes = value; } },
  { label: '线路偏离重复提醒间隔', aliases: '(?:线路)?偏离(?:监听)?(?:重复)?提醒间隔', unit: '分钟', task: 'p1-deviation',
    set: (draft, value) => { draft.config.deviation.repeatMinutes = value; } },
  { label: '换车判断距离', aliases: '换车(?:识别|判断)?(?:的)?(?:相对)?距离', unit: '米', task: 'p1-transfer',
    set: (draft, value) => { if (draft.config.parking.transferDetection) draft.config.parking.transferDetection.distanceMeters = value; } },
  { label: '换车停车重合时长', aliases: '(?:换车(?:识别|判断)?(?:的)?|两车)?(?:停车)?重合(?:时长|时间)', unit: '分钟', task: 'p1-transfer',
    set: (draft, value) => { if (draft.config.parking.transferDetection) draft.config.parking.transferDetection.overlapMinutes = value; } },
  { label: 'POI 合并距离', aliases: '(?:POI\\s*)?(?:自动)?合并(?:距离|半径|范围)', unit: '米', task: 'merge',
    set: (draft, value) => { draft.poi.radius = value; } },
  ...(['origin', 'destination'] as const).map((key): NumberParameter => ({
    label: key === 'origin' ? '起始地围栏半径' : '目的地围栏半径',
    aliases: key === 'origin' ? '(?:起始地|装货地)围栏(?:半径|范围)' : '(?:目的地|卸货地)围栏(?:半径|范围)',
    unit: '米', task: 'p1-status',
    set: (draft, value) => { if (draft.config.fenceRadii) draft.config.fenceRadii[key] = value; },
  })),
  ...(['lateDeparture', 'lateArrival'] as const).map((key): NumberParameter => ({
    label: key === 'lateDeparture' ? '晚发宽限' : '晚到宽限',
    aliases: key === 'lateDeparture' ? '晚发(?:宽限(?:时长|时间)?)?' : '晚到(?:宽限(?:时长|时间)?)?',
    unit: '分钟', task: 'p1-late',
    set: (draft, value) => { draft.config[key].graceMinutes = value; },
  })),
  ...stageLabels.map(([key, label]): NumberParameter => ({
    label,
    aliases: { loadNode: '装货节点超时', unloadNode: '卸货节点超时',
      loadStage: '装货(?:阶段|地|点)?(?:超时)?(?:时长|时间|阈值)?', unloadStage: '卸货(?:阶段|地|点)?(?:超时)?(?:时长|时间|阈值)?',
      transportStage: '(?:运输|在途)阶段超时' }[key],
    unit: '分钟', task: 'p1-late',
    set: (draft, value) => { if (draft.config.stageRules) draft.config.stageRules[key] = { enabled: true, minutes: value }; },
  })),
];

export type ParameterChange =
  | { kind: 'number'; label: string; value: number }
  | { kind: 'scope'; value: MonitorSetupDraft['scope'] }
  | { kind: 'filter'; target: 'parking' | 'offline'; value: string };

const prefix = '(?:(?:请|帮我|麻烦|跟单员|把|将|给我|设置|调整|修改)\\s*)*';
const assignment = '(?:\\s*(?:(?:设置|调整|修改|改|调|设|更新)(?:成|为|到|至)?|是|为|[：:=]))?\\s*';
const closing = /(?:吧|即可|谢谢)$/;
const numerics = numericParameters.map(field => ({
  ...field, pattern: new RegExp(`^${prefix}${field.aliases}${assignment}(-?\\d+(?:\\.\\d+)?)\\s*(分钟|小时|分|公里|千米|米)$`, 'i'),
}));
const scopePattern = new RegExp(`^${prefix}(?:监控范围${assignment}|(?:只|仅)?监控\\s*)(全部运单|所有运单|未完成运单|进行中运单)$`);
const filterPattern = new RegExp(`^${prefix}(停车|离线)\\s*(?:POI\\s*)?过滤规则${assignment}([「“"][\\s\\S]+[」”"]|[^，。；;]+)$`, 'i');

export function opensMonitorParameters(text: string) {
  return /^(?:(?:请|帮我|我想|麻烦|给我)\s*)*(?:打开|调出|唤起|显示|进入|展开|查看)\s*(?:(?:跟单员|项目|在途|监控|的)\s*)*(?:参数(?:配置|设置)?|配置参数|配置|设置|监控规则)(?:面板|表单|页面|弹窗)?$/
    .test(text.replace(/[。！!\s]+$/, '').replace(closing, '').trim());
}

export function parseMonitorParameters(text: string) {
  const changes: ParameterChange[] = [];
  const errors: string[] = [];
  const filter = text.trim().replace(/[。！!]+$/, '').match(filterPattern);
  if (filter) {
    return { changes: [{ kind: 'filter', target: filter[1] === '停车' ? 'parking' : 'offline',
      value: filter[2].trim().replace(/^[「“"]|[」”"]$/g, '') }] as ParameterChange[], errors };
  }
  const clauses = text.split(/[，,。；;！!\n]+|并且|并把|并将|同时|以及/).map(clause => clause.trim().replace(closing, '').trim()).filter(Boolean);
  let recognized = false;
  for (const clause of clauses) {
    const scope = clause.match(scopePattern);
    if (scope) {
      recognized = true;
      changes.push({ kind: 'scope', value: /未完成|进行中/.test(scope[1]) ? 'open' : 'all' });
      continue;
    }
    const field = numerics.find(item => item.pattern.test(clause));
    if (!field) {
      errors.push(`未识别「${clause}」中的参数。请提供参数名称、数值和单位。`);
      continue;
    }
    recognized = true;
    const [, number, unit] = clause.match(field.pattern)!;
    const isDuration = /小时|分钟|分/.test(unit);
    if (isDuration !== (field.unit === '分钟')) {
      errors.push(`${field.label}请使用${field.unit === '分钟' ? '分钟或小时' : '米或公里'}。`);
      continue;
    }
    const value = Number(number) * (unit === '小时' ? 60 : /公里|千米/.test(unit) ? 1000 : 1);
    if (!Number.isSafeInteger(value) || value < 0) {
      errors.push(`${field.label}须换算为有效的非负整数${field.unit}。`);
      continue;
    }
    changes.push({ kind: 'number', label: field.label, value });
  }
  return recognized ? { changes, errors } : undefined;
}

export function applyMonitorParameters(draft: MonitorSetupDraft, changes: ParameterChange[]) {
  const applied = new Map<string, string>();
  for (const change of changes) {
    if (change.kind === 'scope') {
      draft.scope = change.value;
      applied.set('监控范围', change.value === 'all' ? '全部运单' : '未完成运单');
      continue;
    }
    const field = change.kind === 'number' ? numericParameters.find(item => item.label === change.label) : undefined;
    const task = field?.task ?? (change.kind === 'filter' ? `p1-${change.target}` as const : undefined);
    if (!task) return { error: '该参数暂不支持通过对话调整。' };
    if (task === 'merge' ? !draft.poi.merge : !draft.config.selectedSkills.includes(task)) {
      return { error: `请先在配置面板启用「${phaseSkills.find(item => item.id === task)?.name ?? 'POI自动合并'}」。` };
    }
    if (change.kind === 'number' && field) {
      field.set(draft, change.value);
      applied.set(field.label, `${change.value} ${field.unit}`);
    } else if (change.kind === 'filter') {
      const value = /^(?:默认|默认规则|恢复默认)$/.test(change.value) ? '' : change.value;
      draft.config.assessments[change.target].filterRule = value;
      applied.set(`${change.target === 'parking' ? '停车' : '离线'}过滤规则`, value || '默认规则');
    }
  }
  return { error: validateSetup(draft), summary: [...applied].map(([label, value]) => `${label} ${value}`).join('，') };
}
