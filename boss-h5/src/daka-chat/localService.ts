import { chooseProject, localDateTime, maxTrackDuration, readPlate, readTrackRange } from './conversation';
import { localWaybillAnswer } from './localWaybills';
import type { Answer, ChatService, Conversation, Project, Turn, VehicleLookup, VehicleQuery } from './types';

const projects: Project[] = [
  { id: 'east', name: '华东运输项目', createdAt: 3 },
  { id: 'southwest', name: '西南干线项目', createdAt: 2 },
  { id: 'north', name: '华北配送项目', createdAt: 1 },
];
const locationTime = Date.parse('2026-12-28T09:41:00+08:00');
const segment = {
  start: Date.parse('2026-12-27T23:40:00+08:00'), end: Date.parse('2026-12-28T00:37:00+08:00'),
  distance: '43.6 km', stop: '徐庄桥服务区，停靠 12 分钟',
};
const body = (title: string, description: string): Answer => ({ title, body: description });

function resolveQuestion(text: string, conversation: Conversation): Answer | VehicleQuery {
  if (/生成(?:表格|报表)|导出|Excel|创建任务|执行任务|做任务/i.test(text)) {
    return body('此对话不支持该操作', '您可以查询车辆位置、历史轨迹' + (conversation.projectId ? '或当前项目的运单。' : '。'));
  }
  const waybill = localWaybillAnswer(text, conversation);
  if (waybill) return waybill;

  const track = /轨迹|停靠|里程|路线/.test(text);
  const location = /位置|定位|航向|速度|在哪|到哪/.test(text);
  const explicitPlate = readPlate(text);
  const lastPlate = conversation.turns.slice().reverse().map(turn => readPlate(turn.question)).find(Boolean);
  if (!track && !location && !explicitPlate) {
    return body('您想查询什么？', '请告诉我需要查询的车牌号和内容' + (conversation.projectId ? '，也可以提供当前项目的运单号。' : '。'));
  }
  // 不把历史对象替代用户本轮明确输入的其他编号或无效车牌。
  const followUp = /它|这辆车|刚才那辆|那辆车|^轨迹[呢？?。 ]*$/.test(text);
  const plate = explicitPlate ?? (followUp ? lastPlate : undefined);
  if (!plate) return body('需要车牌号', '请提供要查询的完整车牌号。');
  if (track) {
    const range = readTrackRange(text);
    if (!range) return body(`${plate} · 需要查询时段`, '请提供有效的起止时间，例如 2026年12月2日10点到20点。跨天请写明两天的日期。');
    if (range.start >= range.end) return body(`${plate} · 时间范围有误`, '结束时间应晚于开始时间，请调整后重试。');
    if (range.end - range.start > maxTrackDuration) return body(plate + ' · 查询时段过长', '一次最多查询 72 小时，请缩短查询时段。');
    const color = text.match(/黄绿色|蓝色|黄色/)?.[0];
    return { kind: 'track', plate, ...range, color: color === '黄绿色' || color === '蓝色' ? color : '黄色' };
  }
  return { kind: 'location', plate };
}

function fixtureAnswer(query: VehicleQuery): Answer {
  const { plate } = query;
  if (query.kind === 'track') {
    if (plate.toUpperCase() !== '京A12345' || query.start > segment.start || query.end < segment.end) {
      return body(`${plate} · 未查到完整轨迹`, '该时段没有可展示的完整轨迹，请核对车牌号和查询时间。');
    }
    return { title: `${plate} · 历史轨迹`, body: '北京市通州区 → 天津市武清区。', facts: [
      { label: '轨迹时间', value: `${localDateTime.format(segment.start)} 至 ${localDateTime.format(segment.end)}` },
      { label: '行驶里程', value: segment.distance }, { label: '停靠点', value: segment.stop },
    ] };
  }
  if (plate.toUpperCase() !== '京A12345') return body(`${plate} · 未查到定位`, '没有可展示的定位记录，请核对车牌号。');
  return { title: `${plate} · 最近定位`, body: '北京市通州区，张家湾镇附近。以下为最近一次上报，不代表车辆现在的位置。', facts: [
    { label: '定位时间', value: localDateTime.format(locationTime) }, { label: '航向', value: '东南' },
    { label: '速度', value: '62 km/h' }, { label: '上报状态', value: '行驶中' },
    { label: '坐标', value: '39.8558°N，116.7334°E' },
  ] };
}

export function localAnswer(text: string, conversation: Conversation): Answer {
  const request = resolveQuestion(text, conversation);
  return 'kind' in request ? fixtureAnswer(request) : request;
}

interface LocalState {
  lastProject?: string;
  history: Record<string, Turn[]>;
  logins: number;
  sent: number;
}

function load(storage: Pick<Storage, 'getItem' | 'setItem'>, key: string): LocalState {
  try {
    const raw = JSON.parse(storage.getItem(key) || 'null');
    if (raw && raw.history && typeof raw.history === 'object' && Number.isInteger(raw.logins) && Number.isInteger(raw.sent)) return raw;
  } catch { /* 存储不可用时在本页继续。 */ }
  return { history: {}, logins: 0, sent: 0 };
}

export function createLocalService(
  mode: 'general' | 'project', storage: Pick<Storage, 'getItem' | 'setItem'>, lookup?: VehicleLookup, sampleDelay = 440,
): ChatService {
  const key = `daka:chewang:v281:${mode}${lookup ? ':live' : ''}`;
  const state = load(storage, key);
  const available = mode === 'general' ? [] : projects;
  const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
  let opened = false;
  const inFlight = new Map<string, Promise<Turn>>();
  function save() {
    try { storage.setItem(key, JSON.stringify(state)); } catch { /* 存储不可用时在本页继续。 */ }
  }
  function conversation(projectId: string | null): Conversation {
    const id = projectId ? `cw/project/${projectId}` : 'cw/general';
    return { id, projectId, turns: state.history[id] ?? [] };
  }
  return {
    async open() {
      const selected = chooseProject(available, state.lastProject);
      if (!opened) { opened = true; state.logins++; }
      if (selected) state.lastProject = selected.id;
      save();
      return { projects: available, current: conversation(selected?.id ?? null) };
    },
    async select(projectId) {
      if (!available.some(project => project.id === projectId)) throw new Error('project unavailable');
      await delay(160);
      state.lastProject = projectId;
      save();
      return conversation(projectId);
    },
    async ask(scope, id, text) {
      if (scope.projectId ? !available.some(project => project.id === scope.projectId) : available.length) throw new Error('scope unavailable');
      const current = conversation(scope.projectId);
      const existing = current.turns.find(turn => turn.id === id);
      if (existing) return existing;
      const key = JSON.stringify([current.id, id]);
      const active = inFlight.get(key);
      if (active) return active;
      const at = Date.now();
      const work = (async () => {
        const request = resolveQuestion(text, current);
        let answer: Answer;
        if ('kind' in request && lookup) {
          try { answer = await lookup(request); }
          catch { answer = body(request.plate + ' · 查询失败', '车辆服务暂不可用，未自动重试。'); }
        } else {
          await delay(sampleDelay);
          answer = 'kind' in request ? fixtureAnswer(request) : request;
        }
        const turn = { id, question: text, at, answer };
        state.history[current.id] = [...conversation(scope.projectId).turns, turn].slice(-150);
        state.sent++;
        save();
        return turn;
      })();
      inFlight.set(key, work);
      try { return await work; }
      finally { inFlight.delete(key); }
    },
  };
}
