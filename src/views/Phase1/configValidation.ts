import type { P1Config } from '@/views/AgentWork/interface';
import { phaseSkills } from './catalog';

function range(value: number, min: number, max: number, step: number) {
  return Number.isInteger(value) && value >= min && value <= max && (value - min) % step === 0;
}

export function p1ConfigError(config: P1Config) {
  const transfer = config.parking.transferDetection;
  if (transfer && !range(transfer.distanceMeters, 1, 5000, 1)) return '换车判断距离须为1—5000米。';
  if (transfer && !range(transfer.overlapMinutes, 1, 1440, 1)) return '换车判断重合时长须为1—1440分钟。';
  if (!range(config.parking.thresholdMinutes, 10, 4320, 1)) return '停车时长须为10—4320分钟。';
  if (!range(config.offline.thresholdMinutes, 10, 4320, 1)) return '离线时长须为10—4320分钟。';
  if (!range(config.parking.repeatMinutes, 1, 1440, 1)) return '停车重复提醒间隔须为1—1440分钟。';
  if (!range(config.offline.repeatMinutes, 1, 1440, 1)) return '离线重复提醒间隔须为1—1440分钟。';
  if (!range(config.deviation.radiusMeters, 100, 10000, 100)) return '偏离半径须为100—10000米，按100米递增。';
  if (!range(config.deviation.minimumMinutes ?? 0, 0, 1440, 1)) return '偏离持续时长须为0—1440分钟。';
  if (!range(config.deviation.repeatMinutes, 1, 1440, 1)) return '偏离重复提醒间隔须为1—1440分钟。';
  for (const type of ['parking', 'offline'] as const) {
    if (!range(config.assessments[type].radiusMeters, 50, 5000, 50)) return `${type === 'parking' ? '停车' : '离线'}POI查询范围须为50—5000米，按50米递增。`;
    if (config.assessments[type].filterRule.length > 2000) return '过滤规则最多2000字。';
  }
  for (const type of ['origin', 'destination'] as const) {
    if (!range(config.fenceRadii?.[type] ?? 5000, 100, 50000, 100)) return `${type === 'origin' ? '起始地' : '目的地'}围栏半径须为100—50000米，按100米递增。`;
  }
  if (!range(config.lateDeparture.graceMinutes, 0, 1440, 1)) return '晚发宽限须为0—1440分钟。';
  if (!range(config.lateArrival.graceMinutes, 0, 1440, 1)) return '晚到宽限须为0—1440分钟。';
  if (config.stageRules && Object.values(config.stageRules).some((rule) => !Number.isInteger(rule.minutes) || rule.minutes <= 0)) return '节点与阶段时长须为正整数分钟。';
  if (config.selectedSkills.some((id) => !phaseSkills.some((skill) => skill.id === id))) return '存在未知技能。';
  return '';
}
