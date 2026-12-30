import type { P1Config } from '@/views/AgentWork/interface';
import { phaseSkills, poiMonitorTasks } from '@/views/Phase1/catalog';
import { p1ConfigError } from '@/views/Phase1/configValidation';
import type { MonitorRules } from './types';
import type { ParameterChange } from './monitorParameters';

export interface MonitorSetupDraft {
  mode: 'initialize' | 'edit';
  step: 'skills' | 'parameters';
  scope: MonitorRules['scope'];
  config: P1Config;
  poi: { merge: boolean; sync: boolean; radius: number };
  proposal?: Partial<MonitorRules>;
  requestedParameters?: ParameterChange[];
}

export const monitoringTasks = [...phaseSkills, ...poiMonitorTasks];
type TaskId = typeof monitoringTasks[number]['id'];
const switchOnly = new Set<TaskId>(['p1-highway', 'p1-weather', 'sync']);

export function enabledSetupTasks(draft: MonitorSetupDraft) {
  return monitoringTasks.filter(task => task.id === 'merge' || task.id === 'sync'
    ? draft.poi[task.id] : draft.config.selectedSkills.includes(task.id));
}

export function parameterSetupTasks(draft: MonitorSetupDraft) {
  return enabledSetupTasks(draft).filter(task => !switchOnly.has(task.id));
}

export function validateSetup(draft: MonitorSetupDraft) {
  if (!enabledSetupTasks(draft).length) return '请先选择至少一项在途监控检查。';
  if (draft.poi.merge && (!Number.isInteger(draft.poi.radius) || draft.poi.radius < 1 || draft.poi.radius > 10000)) {
    return 'POI 合并距离须为 1–10000 米的整数。';
  }
  return p1ConfigError(draft.config);
}

export function applySetupProposal(draft: MonitorSetupDraft, patch: Partial<MonitorRules>) {
  if (patch.scope) draft.scope = patch.scope;
  if (patch.parkingMinutes != null && draft.config.selectedSkills.includes('p1-parking')) {
    draft.config.parking.thresholdMinutes = patch.parkingMinutes;
  }
  if (draft.config.selectedSkills.includes('p1-late') && draft.config.stageRules) {
    if (patch.loadMinutes != null) {
      draft.config.stageRules.loadStage = { enabled: true, minutes: patch.loadMinutes };
    }
    if (patch.unloadMinutes != null) {
      draft.config.stageRules.unloadStage = { enabled: true, minutes: patch.unloadMinutes };
    }
  }
}
