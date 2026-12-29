import type { Project, Prompt } from './types';

const location: Prompt = {
  kind: 'location', title: '查询车辆位置', subtitle: '实时位置·航向·速度',
  label: '查询车辆位置', text: '查询车辆【车牌号】的实时位置和定位信息',
};
const track: Prompt = {
  kind: 'track', title: '查询车辆轨迹', subtitle: '轨迹·停靠点·里程数',
  label: '查询车辆轨迹', text: '查询车辆【车牌号】在【开始时间】到【结束时间】的车辆轨迹',
};
const waybill: Prompt = {
  kind: 'waybill', title: '查询运单', subtitle: '在途情况·运单状态',
  label: '查询运单', text: '查询运单【运单号】的在途情况',
};

export function promptsFor(projectId: string | null, followingUp = false) {
  const prompts = followingUp ? [track, location] : [location, track];
  return projectId ? [...prompts, waybill] : prompts;
}

export function chooseProject(projects: Project[], lastId?: string) {
  return projects.find(project => project.id === lastId)
    ?? projects.reduce<Project | undefined>((latest, project) =>
      !latest || project.createdAt > latest.createdAt ? project : latest, undefined);
}

const platePattern = /[京津沪渝冀豫云辽黑湘皖鲁新苏浙赣鄂桂甘晋蒙陕吉闽贵粤青藏川宁琼][A-Z][A-Z0-9]{5,6}(?![A-Z0-9])/i;
export const readPlate = (text: string) => text.match(platePattern)?.[0];

export function validateQuestion(text: string) {
  if (/【(?:车牌号|运单号|开始时间|结束时间)】/.test(text)) {
    return '请先补全模板里的车牌号、运单号或时间再发送。';
  }
  return '';
}

export const localDateTime = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

// 业务时段固定按北京时间解释，不依赖浏览器时区。
const chinaOffset = 8 * 3600000;
export const maxTrackDuration = 72 * 3600000;

export function companyDateTime(at: number) {
  return new Date(at + chinaOffset).toISOString().slice(0, 19).replace('T', ' ');
}

export function readTrackRange(text: string) {
  const clock = '(\\d{1,2})(?:[:：](\\d{2})(?:[:：](\\d{2}))?|[点时](?:(\\d{1,2})分?)?(?:(\\d{1,2})秒)?)(?![\\d:：点时分秒])';
  const date = '(\\d{4})[-/.年](\\d{1,2})[-/.月](\\d{1,2})(?:日)?[ T\\s]*';
  const full = [...text.matchAll(new RegExp(date + clock, 'g'))];
  const toTime = (day: string[], time: (string | undefined)[]) => {
    const [y, m, d] = day.map(Number);
    const [hour, minute, second, minuteZh, secondZh] = time;
    const h = Number(hour), min = Number(minute ?? minuteZh ?? 0), sec = Number(second ?? secondZh ?? 0);
    const utc = Date.UTC(y, m - 1, d, h, min, sec);
    const parsed = new Date(utc);
    if (parsed.getUTCFullYear() !== y || parsed.getUTCMonth() !== m - 1 || parsed.getUTCDate() !== d
      || parsed.getUTCHours() !== h || parsed.getUTCMinutes() !== min || parsed.getUTCSeconds() !== sec) return NaN;
    return utc - chinaOffset;
  };
  const first = full.at(0), second = full.at(1);
  if (!first || full.length > 2) return;
  const day = first.slice(1, 4);
  const start = toTime(day, first.slice(4));
  // 结束日期省略时按同一天处理；跨天须明确日期。
  const sameDay = !second && text.slice(first.index + first[0].length)
    .match(new RegExp('^\\s*(?:到|至|[-–—~～－]+)\\s*' + clock));
  const end = second ? toTime(second.slice(1, 4), second.slice(4))
    : sameDay ? toTime(day, sameDay.slice(1)) : NaN;
  if (Number.isFinite(start) && Number.isFinite(end)) return { start, end };
}
