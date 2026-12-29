import { assess, explain, hit } from './assessment';
import { readContext, recommend, type Inputs } from './context';
import { stages, type Analysis, type Finding, type ImageInfo, type Review, type RunIdentity } from './model';

export type Update = RunIdentity & Pick<Analysis, 'status' | 'stage' | 'findings' | 'error'>;
export interface InsightService {
  read: typeof readContext;
  recommend: typeof recommend;
  start(run: Analysis): Promise<void>;
  query(run: Analysis, time: number): Promise<Update>;
  cancel(id: RunIdentity): Promise<void>;
  image(run: Analysis, finding: Finding): Promise<ImageInfo>;
  ask(run: Analysis, text: string, findingId?: string): Promise<string>;
  record(run: Analysis, review: Review): Promise<Review>;
}

// Development-only faults. The page has no controls for changing service responses.
function fixture() {
  return import.meta.env.DEV && typeof location !== 'undefined' ? new URLSearchParams(location.search).get('insightFixture') : '';
}
export function progress(run: Analysis, time: number, fail = false): Update {
  const { scope, analysisId, version, context, rules } = run;
  const stage = Math.min(stages.length, Math.floor((time - run.started) / 950));
  const events = assess(context, rules, stage >= 5);
  const complete = stage === stages.length;
  const findings = stage < 3 ? [] : stage === 3 ? events.slice(0, 1) : events;
  const status = !complete ? findings.length ? '部分结果' : '分析中'
    : findings.some(hit) ? '有命中' : findings.some(f => f.event.kind !== '缺口' && f.event.path.length) ? '无命中' : '数据不足';
  const update: Update = { scope, analysisId, version, status, findings, stage };
  if (fail && stage >= 3) return { ...update, status: '失败', error: '本次分析中断，已有记录不完整，请重试。' };
  return update;
}

export const service: InsightService = {
  read(input: Inputs) {
    const ctx = readContext(input);
    if (fixture() === 'empty') {
      ctx.observations = [];
      ctx.missing = ['未取得有效轨迹或停车事件'];
    }
    if (fixture() === 'stale') ctx.revision += Date.now();
    return ctx;
  },
  recommend,
  async start() {},
  async query(run, time) { return progress(run, time, fixture() === 'failure' && run.version === 1); },
  async cancel() {},
  async image(run, finding) {
    const extent = finding.event.path;
    const center = extent[Math.floor(extent.length / 2)];
    const unavailable = fixture() === 'no-image' ? '当前区域无可用卫星影像' : !center ? '缺少有效坐标' : undefined;
    return { center, extent, source: '高德卫星图', unavailable };
  },
  async ask(run, text, findingId) { return explain(run, text, findingId); },
  async record(run, review) { return review; },
};
