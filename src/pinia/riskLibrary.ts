import { defineStore } from 'pinia';
import { reactive } from 'vue';
import { anchor, distance, hit } from '@/views/AgentWork/insight/assessment';
import type { Analysis, PlaceDraft, Point, RiskPlace, RouteBook, Rules, Scope } from '@/views/AgentWork/insight/model';
import { workspaceUser } from '@/views/AgentWork/projectWorkspace';

type Project = Pick<Scope, 'tenant' | 'project'>;
type Positioned = PlaceDraft & { position: Point };
const key = (project: Project) => 'iovagent:risk-library:1:' + JSON.stringify([workspaceUser(),project.tenant,project.project]);

export const useRiskLibrary = defineStore('route-risk-library', () => {
  const shelves = reactive<Record<string, RouteBook>>({});
  function open(project: Project): RouteBook {
    const id = key(project);
    if (!shelves[id]) {
      let saved: RouteBook | undefined;
      try { saved = JSON.parse(localStorage.getItem(id) || 'null'); } catch { /* Use a new local shelf. */ }
      shelves[id] = saved?.rules && Array.isArray(saved?.places) ? saved : { places:[], rules:{} };
    }
    return shelves[id];
  }
  function save(project: Project) {
    try { localStorage.setItem(key(project), JSON.stringify(open(project))); } catch { /* Keep in memory. */ }
  }
  function rule(project: Project, route: string, rules: Rules) {
    open(project).rules[route] = { ...rules };
    save(project);
  }
  function put(project: Project, value: Positioned, order: string, options: { edit?:string; evidence?:string; confirm?:boolean } = {}) {
    const shelf = open(project);
    const { edit, evidence } = options;
    // Event identity survives both reruns and subsequent corrections to the point location.
    if (evidence) {
      const seen = shelf.places.find(p => p.evidence.includes(evidence));
      if (seen) return seen;
    }
    const item = shelf.places.find(p => edit ? p.id === edit :
      p.route === value.route && distance(p.position, value.position) < 15);
    const { route, name, position, radius, note } = value;
    const fields = { route, name:name.trim(), position:[...position] as Point, radius, note:note.trim() };
    const point: RiskPlace = item || { ...fields, id:crypto.randomUUID(), evidence:[], reported:false, order };
    if (evidence) point.evidence.push(evidence);
    else {
      Object.assign(point, fields);
      if (!edit || options.confirm) point.reported = true;
    }
    if (!item) shelf.places.unshift(point);
    save(project);
    return point;
  }
  function collect(run: Analysis) {
    if (run.status !== '有命中') return;
    for (const f of run.findings) {
      const e = f.event;
      const position = anchor(e);
      if (!hit(f) || !position || e.kind !== '停车') continue;
      put(run.scope, { route:run.context.route, name:e.address, position, radius:100, note:f.summary },
        run.scope.order, { evidence:run.scope.order + ':' + e.id });
    }
  }
  return { open, rule, put, collect };
});
