import type { P1Config } from '@/views/AgentWork/interface';
import { effectiveFilter } from '@/views/Phase1/eventAssessment';
import type { IssueAction, IssueGroup } from './types';

type Activity = 'parking' | 'offline';
export type ProjectChange =
  | { kind: 'threshold'; key: Activity; minutes: number }
  | { kind: 'filter'; key: Activity; previous: string; options: string[] };

export type Followup = { groupId: string; issueId?: string; title: string; basis: string } & (
  | { kind: 'resolve'; skip: boolean }
  | { kind: 'delete-sensitive'; areaId: string }
  | { kind: 'radius'; recordId: string; radiusMeters: number | string }
  | { kind: 'rules'; taskId: 'p1-late' | 'p1-deviation' | 'p1-parking' | 'p1-offline'; config: P1Config; activityField?: 'filter' | 'duration' }
  | { kind: 'project'; change: ProjectChange }
);

export function filterDescription(previous: string, key: Activity, category: string) {
  if (!category) return '';
  const requirement = key === 'parking' ? '有正常停靠证据，且停车时长与用途相符'
    : '有信号遮挡证据，且离线时长与通行相符、恢复后轨迹能衔接';
  const addition = `「${category}」也纳入研判。只有证据表明车辆确实进入该场所且${requirement}时，才过滤本类事件。仅附近存在该类型 POI 时保留提醒。`;
  return previous.includes(addition) ? previous : previous + '\n' + addition;
}

export function planRule(group: IssueGroup, action: IssueAction, config: P1Config): Followup | string {
  const issue = group.issues[0];
  const evidence = issue.evidence;
  const base = { groupId: group.id };
  if (issue.priority !== '超时停车' && issue.priority !== '在途离线') return '缺少可核验的计划时间和围栏事件，暂无法试算。';
  const key: Activity = issue.priority === '超时停车' ? 'parking' : 'offline';
  const name = key === 'parking' ? '停车' : '离线';
  if (action === 'filter') {
    const setting = config.assessments[key];
    const places = group.issues.flatMap(item => item.evidence?.nearby ?? []).filter(point => point.distanceMeters <= setting.radiusMeters);
    const options = [...new Set(places.map(point => point.category))];
    if (!options.length) return `现有位置记录在 ${setting.radiusMeters} 米内无可核对的 POI 类型，暂无法生成过滤规则。`;
    return { ...base, kind: 'project', title: `调整${name}过滤规则`,
      change: { kind: 'filter', key, previous: effectiveFilter(setting, key), options },
      basis: `从异常位置周边 ${setting.radiusMeters} 米的 POI 类型中选择一项，预览要保存的规则。` };
  }
  const minutes = evidence?.minutes;
  if (!minutes) return `当前缺少可核对的${name}时长，暂无法生成建议值。`;
  return { ...base, kind: 'project', change: { kind: 'threshold', key, minutes }, title: `调整${name}时长`,
    basis: `本次${name}持续 ${minutes} 分钟。建议将当前项目的${name}时长从 ${config[key].thresholdMinutes} 改为 ${minutes} 分钟。` };
}

export function applyProjectChange(config: P1Config, change: ProjectChange, category: string) {
  if (change.kind === 'filter') {
    config.assessments[change.key].enabled = true;
    config.assessments[change.key].filterRule = filterDescription(effectiveFilter(config.assessments[change.key], change.key), change.key, category);
  } else config[change.key].thresholdMinutes = change.minutes;
}
