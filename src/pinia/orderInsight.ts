import { defineStore } from 'pinia';
import { useRiskLibrary } from './riskLibrary';
import { reactive } from 'vue';
import { workspaceUser } from '@/views/AgentWork/projectWorkspace';
import { active, scopeKey, type Analysis, type OrderContext, type Rules, type Scope, type Session } from '@/views/AgentWork/insight/model';
import { service, type Update } from '@/views/AgentWork/insight/service';

export function applyUpdate(run: Analysis, update: Update) {
  if (!active(run) || run.analysisId !== update.analysisId || run.version !== update.version ||
    scopeKey(run.scope) !== scopeKey(update.scope) || update.stage < run.stage) return false;
  Object.assign(run, update);
  return true;
}

export const useOrderInsight = defineStore('order-insight', () => {
  const library = useRiskLibrary();
  const sessions = reactive<Record<string, Session>>({});
  const keyFor = (scope: Scope) => 'iovagent:insight:1:' + workspaceUser() + ':' + scopeKey(scope);
  const processing = new Set<string>();
  function save(session: Session) {
    const key = keyFor(session.scope);
    try { localStorage.setItem(key, JSON.stringify(session)); } catch { /* Retain the session in memory. */ }
  }
  async function poll(session: Session, run: Analysis, fresh: boolean) {
    const id = run.analysisId;
    if (processing.has(id)) return;
    processing.add(id);
    try {
      if (fresh) await service.start(run);
      while (active(run) && session.runs[0] === run) {
        const update = await service.query(run, Date.now());
        if (session.runs[0] !== run || !applyUpdate(run, update)) break;
        if (run.status === '有命中') library.collect(run);
        save(session);
        if (active(run)) await new Promise(resolve => setTimeout(resolve, 490));
      }
    } catch {
      if (active(run) && session.runs[0] === run) {
        run.status = '失败';
        run.error = '未取得完整分析结果，请重试。';
        save(session);
      }
    } finally { processing.delete(id); }
  }
  function open(scope: Scope) {
    const key = keyFor(scope);
    if (!sessions[key]) {
      let runs: Analysis[] = [];
      let plan: Session['plan'];
      let intro: Session['intro'];
      let point: Session['point'];
      let awaitingRule = false;
      try {
        const data = JSON.parse(localStorage.getItem(key) || 'null') as Session | null;
        if (data?.runs) runs = data.runs.filter(r => scopeKey(r.scope) === scopeKey(scope));
        if (data?.plan?.turns?.length && data.plan.rules) plan = data.plan;
        if (Array.isArray(data?.intro)) intro = data.intro;
        if (data?.point?.route) point = data.point;
        awaitingRule = !!data?.awaitingRule;
      } catch { /* Ignore invalid local snapshots. */ }
      sessions[key] = { scope, runs, plan, intro, point, awaitingRule };
      runs.forEach(r => library.collect(r));
      const run = sessions[key].runs[0];
      if (active(run)) void poll(sessions[key], run, false);
    }
    return sessions[key];
  }
  function start(ctx: OrderContext, rules: Rules, request: string) {
    const session = open(ctx.scope);
    if (active(session.runs[0])) return;
    const version = (session.runs[0]?.version || 0) + 1;
    const context: OrderContext = JSON.parse(JSON.stringify(ctx));
    if (session.plan?.saveRule) library.rule(ctx.scope, ctx.route, rules);
    session.runs.unshift({
      dialogue: session.plan?.turns,
      savedRule: session.plan?.saveRule,
      scope: context.scope, analysisId: crypto.randomUUID(), version, context, rules: { ...rules },
      ruleVersion: context.rulesVersion + '.' + version, started: Date.now(), stage: 0, status: '分析中',
      findings: [], exchanges: [], reviews: [], request,
    });
    session.plan = undefined;
    save(session);
    void poll(session, session.runs[0], true);
  }
  function cancel(run: Analysis) {
    if (!active(run)) return;
    run.status = '已取消';
    save(open(run.scope));
    void service.cancel(run);
  }
  return { open, start, save, cancel };
});
