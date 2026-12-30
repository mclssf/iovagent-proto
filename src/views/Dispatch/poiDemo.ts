import { defineStore } from 'pinia';
import { stops, type Coordinate, type DispatchEvent, type DispatchStop } from './dispatchDemo';
import { allDispatches, pendingDispatch, type DispatchScenario } from './dispatchScenarios';
import { demoPoiTrack, asMapCoordinates, replayPoiFence, type PoiTrackPoint } from './poiFenceReplay';
import { poiSampleDispatch, poiSampleNow, poiSampleProject, poiWaybillSamples, sampleInput, type PoiWaybillSample } from './poiWaybillSamples';

export interface PoiInput {
  name?: string;
  address?: string;
  coordinate?: Coordinate;
}
export interface PoiLocation {
  name: string;
  address: string;
  coordinate: Coordinate;
  mapCoordinate?: boolean;
}
export interface PoiStop extends PoiLocation {
  key: string;
  role: DispatchStop['role'];
  risk?: '低风险' | '高风险';
  missedAt?: string;
  confirmed?: boolean;
  linked?: boolean;
}
const catalog = [
  { name: '赤峰全达家电仓', address: '内蒙古自治区赤峰市红山区物流园东门', coordinate: [119.01380, 42.35150] },
  { name: '赤峰全达家电收货区', address: '内蒙古自治区赤峰市红山区物流园东门收货区', coordinate: [119.01520, 42.35220] },
  { name: '赤峰海达电器配送仓', address: '内蒙古自治区赤峰市松山区物流园南门', coordinate: [118.95060, 42.31465] },
  { name: '平度基地宜美仓', address: '山东省青岛市平度市海信产业园北门', coordinate: [120.10590, 36.57840] },
] satisfies PoiLocation[];

const samples: Record<string, { input: PoiInput; index: number; score: number; hasPrefecture: boolean; missedAt?: string }> = {
  'D26103007107:P1': { input: { name: '平度冰箱 CDC 发运区', address: '青岛市平度市海信冰箱产业园发运区' }, index: 4, score: 89, hasPrefecture: true },
  'D26103007107:U1': { input: { name: '全达家电东门收货点', address: '物流园东门收货口' }, index: 0, score: 81, hasPrefecture: false },
  'D26102707106:U1': { input: { name: '赤峰全达家电', address: '物流园东门' }, index: 0, score: 72, hasPrefecture: false, missedAt: '2026-10-28 08:00' },
  'D26102707106:P2': { input: { address: '山东省青岛市平度市海信产业园北门' }, index: 3, score: 83, hasPrefecture: true, missedAt: '2026-10-28 08:00' },
  'D26102807104:U2': { input: { address: '内蒙古自治区赤峰市松山区物流园南门' }, index: 2, score: 83, hasPrefecture: true },
};

export function validatePoiInput(input: PoiInput) {
  if (input.coordinate && (input.coordinate.length !== 2 || !input.coordinate.every(Number.isFinite)
    || Math.abs(input.coordinate[0]) > 180 || Math.abs(input.coordinate[1]) > 90)) return '请输入有效的经纬度';
  return input.address?.trim() || input.coordinate ? '' : '详细地址和坐标至少填写一项';
}
export function addressRisk(score: number, hasPrefecture: boolean): '高风险' | '低风险' {
  return score >= 90 || hasPrefecture ? '低风险' : '高风险';
}

export const poiLabel = (point: Pick<PoiLocation, 'name' | 'address'>) => point.name.trim() || point.address.trim() || '待补充地点';
export function demoPoiForAddress(address: string) {
  const exact = catalog.find(point => point.address === address.trim());
  if (exact) return exact;
  const sample = Object.values(samples).find(item => item.input.address === address.trim());
  return sample ? catalog[sample.index] : undefined;
}
export function poiDistance(a: Coordinate, b: Coordinate) {
  const rad = Math.PI / 180;
  const h = Math.sin((a[1] - b[1]) * rad / 2) ** 2
    + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin((a[0] - b[0]) * rad / 2) ** 2;
  return Math.round(12742000 * Math.asin(Math.sqrt(Math.min(1, h))));
}
export const placeTypes = ['装货地', '卸货地'] as const;
export const placeStatuses = ['待确认', '已确认'] as const;
export const placeRisks = ['高风险', '低风险'] as const;
export const fenceModes = ['圆形', '多边形'] as const;
export const placeSources = ['运单信息', '录入', '接口'] as const;

type PlaceType = typeof placeTypes[number];
export interface PlaceFields {
  name: string;
  aliases: string[];
  address: string;
  type: PlaceType;
  status: typeof placeStatuses[number];
  risk?: typeof placeRisks[number];
  fence: typeof fenceModes[number];
  fencePath?: Coordinate[];
  radiusMeters?: number;
  source: typeof placeSources[number];
  coordinate?: Coordinate;
  mapCoordinate?: boolean;
}

export interface ManagedPlace extends PlaceFields {
  id: string;
  projectId?: string;
  revised?: boolean;
}

export function placeType(role: DispatchStop['role']): PlaceType {
  return role === '提货' ? '装货地' : '卸货地';
}

export function uniqueAliases(name: string, values: string[]) {
  return [...new Set(values.map(value => value.trim()).filter(value => value && value !== name))];
}

export function validatePlace(place: PlaceFields) {
  if (place.radiusMeters != null && (!Number.isInteger(place.radiusMeters) || place.radiusMeters < 1 || place.radiusMeters > 50000)) return '围栏半径须为 1–50000 米的整数';
  if (!place.name.trim()) return '请填写名称';
  const locationError = validatePoiInput(place);
  if (locationError) return locationError;
  if (place.status === '已确认' && !place.coordinate) return '请补充有效坐标或先定位，再确认地点';
  return '';
}

export function validateFencePath(path: Coordinate[]) {
  if (new Set(path.map(point => point.join(','))).size < 3) return '请在地图上绘制至少 3 个不同的顶点';
  if (new Set(path.map(point => point.join(','))).size !== path.length) return '围栏顶点不能重复';
  const cross = (a: Coordinate, b: Coordinate, c: Coordinate) =>
    (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const area = path.reduce((sum, point, index) => sum + cross(path[0]!, point, path[(index + 1) % path.length]!), 0);
  if (Math.abs(area) < 1e-12) return '围栏需要覆盖有效区域，请调整顶点';
  for (let i = 0; i < path.length; i++) {
    const a = path[i]!;
    const b = path[(i + 1) % path.length]!;
    for (let j = i + 2; j < path.length; j++) {
      if (i === 0 && j === path.length - 1) continue;
      const c = path[j]!;
      const d = path[(j + 1) % path.length]!;
      const overlaps = [0, 1].every(axis =>
        Math.max(Math.min(a[axis]!, b[axis]!), Math.min(c[axis]!, d[axis]!))
          <= Math.min(Math.max(a[axis]!, b[axis]!), Math.max(c[axis]!, d[axis]!)));
      if (overlaps && cross(a, b, c) * cross(a, b, d) <= 0 && cross(c, d, a) * cross(c, d, b) <= 0) {
        return '围栏边界不能交叉，请调整顶点顺序';
      }
    }
  }
  return '';
}

export function placeIdentity(place: PlaceFields) {
  return JSON.stringify([place.type, place.name.trim().toLowerCase(), place.address.trim().toLowerCase(),
    place.address.trim() ? undefined : place.coordinate?.map(value => value.toFixed(6))]);
}

const baselineByStop: Record<string, number> = { P1: 4, P2: 3, U1: 0, U2: 2 };
const stopKey = (dispatch: DispatchScenario, stop: DispatchStop) => `${dispatch.id}:${stop.id}`;
const originalDispatches = [...allDispatches, pendingDispatch];
const flatStops = (dispatches: DispatchScenario[]) => dispatches.flatMap(dispatch => dispatch.stops.map(stop =>
  ({ key: stopKey(dispatch, stop), stop, dispatch })));
const documents = flatStops(originalDispatches);
const baselineIds = Object.fromEntries(documents.map(({ key, stop }) =>
  [key, samples[key] ? `pending:${key}` : `catalog:${baselineByStop[stop.id]}`]));

function createBaseline(): ManagedPlace[] {
  const sources: PoiLocation[] = [...catalog, {
    name: stops[0]!.name,
    address: '山东省青岛市平度市海信冰箱产业园',
    coordinate: stops[0]!.coordinate,
  }];
  const confirmed = sources.map((point, index): ManagedPlace => ({
    ...point,
    id: `catalog:${index}`,
    aliases: uniqueAliases(point.name, stops.filter(stop => baselineByStop[stop.id] === index).map(stop => stop.name)),
    type: index >= 3 ? '装货地' : '卸货地',
    status: '已确认',
    fence: index === 4 ? '多边形' : '圆形',
    source: index === 1 ? '录入' : '运单信息',
  }));
  const pending = Object.entries(samples).map(([key, sample]): ManagedPlace => {
    const stop = documents.find(document => document.key === key)!.stop;
    const point = sources[sample.index]!;
    return {
      id: `pending:${key}`,
      name: sample.input.name ?? stop.name,
      aliases: uniqueAliases(sample.input.name ?? stop.name, [point.name]),
      address: sample.input.address ?? '',
      coordinate: point.coordinate,
      type: placeType(stop.role),
      status: '待确认',
      risk: addressRisk(sample.score, sample.hasPrefecture),
      fence: '圆形',
      radiusMeters: 100,
      source: '运单信息',
    };
  });
  return [...confirmed, ...pending];
}

const STORAGE = 'iov-v31-poi-demo';
interface State {
  settings: Record<string, { merge: boolean; radius: number; sync: boolean; lastSync?: string }>;
  edits: Record<string, PoiLocation>;
  records: ManagedPlace[];
  links: Record<string, string | null>;
  lastPlaceNumber: number;
  sampleDispatches: DispatchScenario[];
  intake: Record<string, { hasCoordinates: boolean; result: '命中已有 POI' | '直接合并' | '新增 POI' }>;
  fenceReplay: Record<string, DispatchEvent[]>;
  observedEvents: Record<string, DispatchEvent[]>;
}

function initial(): State {
  const defaults: State = { settings: {}, edits: {}, records: createBaseline(), links: {}, lastPlaceNumber: 0,
    sampleDispatches: [], intake: {}, fenceReplay: {}, observedEvents: {} };
  try {
    const saved = localStorage.getItem(STORAGE);
    if (!saved) return defaults;
    const stored = JSON.parse(saved) as Partial<State> & { added?: Record<string, PoiLocation[]> };
    if (stored.records) {
      const records = stored.records.map(point => point.status === '已确认' ? { ...point, risk: undefined } : point);
      for (const stop of ['P1', 'U1']) {
        const key = `D26103007107:${stop}`;
        const sampleId = baselineIds[key];
        if (stored.links?.[key] === undefined && !records.some(point => point.id === sampleId)) {
          records.push(defaults.records.find(point => point.id === sampleId)!);
        }
      }
      return { ...defaults, ...stored, records };
    }
    defaults.settings = stored.settings ?? {};
    defaults.edits = stored.edits ?? {};
    for (const [projectId, places] of Object.entries(stored.added ?? {})) {
      for (const point of places) {
        const stop = documents.find(document => {
          const edit = defaults.edits[document.key];
          return edit?.name === point.name && edit.address === point.address;
        })?.stop;
        defaults.records.push({
          ...point,
          id: `place:${++defaults.lastPlaceNumber}`,
          projectId,
          aliases: [],
          type: stop ? placeType(stop.role) : '卸货地',
          status: '已确认',
          fence: '圆形',
          source: stop ? '录入' : '接口',
        });
      }
    }
    for (const { key, stop } of documents) {
      const edit = defaults.edits[key];
      if (!edit) continue;
      const pendingId = baselineIds[key];
      const original = defaults.records.find(point => point.id === pendingId);
      let target = defaults.records.find(point => point.name === edit.name && point.address === edit.address
        && point.status === '已确认' && point.type === placeType(stop.role));
      if (!target) {
        target = {
          ...edit,
          id: `place:${++defaults.lastPlaceNumber}`,
          aliases: [],
          type: placeType(stop.role),
          status: '已确认',
          fence: original?.fence ?? '圆形',
          source: original?.source ?? '录入',
        };
        defaults.records.push(target);
      }
      const label = original?.name ?? stop.name;
      target.aliases = uniqueAliases(target.name, [...target.aliases, label, ...(original?.aliases ?? [])]);
      defaults.links[key] = target.id;
      if (samples[key]) defaults.records = defaults.records.filter(point => point.id !== pendingId);
      delete defaults.edits[key];
    }
  } catch { /* Use demo defaults when storage is unavailable. */ }
  return defaults;
}

export const usePoiDemo = defineStore('v31-poi-demo', {
  state: initial,
  actions: {
    settingsFor(project: string) {
      return this.settings[project] ?? { merge: true, radius: 500, sync: false };
    },
    updateSettings(project: string, change: Partial<State['settings'][string]>) {
      this.settings[project] = { ...this.settingsFor(project), ...change };
      this.persist();
    },
    placeId(key: string) {
      return this.links[key] === undefined ? baselineIds[key] : this.links[key];
    },
    linkedKeys(id: string) {
      return [...new Set([...Object.keys(baselineIds), ...Object.keys(this.links)])].filter(key => this.placeId(key) === id);
    },
    resolve(documentId: string, stop: DispatchStop): PoiStop {
      const key = `${documentId}:${stop.id}`;
      const sample = samples[key];
      const place = this.records.find(point => point.id === this.placeId(key));
      const snapshot = this.edits[key];
      const replayed = this.fenceReplay[key];
      const actual = this.observedEvents[key];
      const missedAt = replayed?.length || actual?.length ? undefined : sample?.missedAt;
      const fallback = { name: stop.name, address: '', coordinate: stop.coordinate, key, role: stop.role, missedAt };
      if (!place) return snapshot ? { ...fallback, ...snapshot, confirmed: true } : fallback;
      const risk = this.intake[key]?.hasCoordinates ? undefined : place.risk;
      return { ...fallback, ...place, name: place.revised || this.links[key] ? place.name : sample ? sample.input.name ?? '' : stop.name,
        coordinate: place.coordinate ?? stop.coordinate, confirmed: !risk && place.status === '已确认', linked: true, risk };
    },
    async nearestPlace(project: string, point: PlaceFields, excludeId?: string) {
      const settings = this.settingsFor(project);
      if (!settings.merge || point.risk || !point.coordinate) return;
      const role = point.type === '装货地' ? '提货' : '卸货';
      const candidates = this.places(project, role).filter(item => item.id !== excludeId);
      const points = [point, ...candidates];
      const mixed = candidates.some(item => Boolean(item.mapCoordinate) !== Boolean(point.mapCoordinate));
      const raw = points.filter(item => !item.mapCoordinate).map(item => item.coordinate!);
      const converted = mixed ? (await asMapCoordinates(raw)).values() : undefined;
      const comparable = points.map(item => (converted && !item.mapCoordinate ? converted.next().value : item.coordinate)!);
      return candidates.map((candidate, index) => ({ candidate, distance: poiDistance(comparable[0]!, comparable[index + 1]!) }))
        .filter(item => item.distance <= settings.radius)
        .sort((left, right) => left.distance - right.distance)[0]?.candidate;
    },
    async createSampleWaybill(sample: PoiWaybillSample, older = false) {
      const dispatch = poiSampleDispatch(sample, older);
      if (this.sampleDispatches.some(item => item.id === dispatch.id)) return dispatch;
      const changed = dispatch.stops[sample.id === 'late-pickup' ? 0 : 1]!;
      const other = dispatch.stops.find(stop => stop !== changed)!;
      const input = sampleInput(sample);
      const match = this.matchPlace(poiSampleProject, changed.role, input);
      const samplePosition = 'parsedCoordinate' in sample ? sample.parsedCoordinate : demoPoiForAddress(sample.address)?.coordinate;
      const point: PlaceFields = { name: sample.name, address: sample.address, aliases: [], type: placeType(changed.role),
        coordinate: input.coordinate ?? samplePosition, status: '已确认', source: '运单信息', fence: '圆形', radiusMeters: 100 };
      if (!match && !input.coordinate) {
        point.risk = addressRisk('score' in sample ? sample.score : 72, 'hasPrefecture' in sample && sample.hasPrefecture);
        point.status = '待确认';
      }
      const target = match ?? (input.coordinate ? await this.nearestPlace(poiSampleProject, point) : undefined);
      if (this.sampleDispatches.some(item => item.id === dispatch.id)) return dispatch;
      const validTarget = target && this.records.find(record => record.id === target.id);
      const id = validTarget?.id ?? this.createPlace(point, poiSampleProject);
      if (validTarget && !match) this.addAliases(validTarget, point);
      const otherPlace = this.matchPlace(poiSampleProject, other.role, { name: other.name })
        ?? this.records.find(record => record.id === `catalog:${baselineByStop[other.id]}`);
      this.links[stopKey(dispatch, other)] = otherPlace?.id ?? this.createPlace({ ...other, address: '', aliases: [],
        type: placeType(other.role), status: '已确认', fence: '圆形', source: '运单信息' }, poiSampleProject);
      this.links[stopKey(dispatch, changed)] = id;
      this.intake[stopKey(dispatch, changed)] = { hasCoordinates: Boolean(input.coordinate),
        result: match ? '命中已有 POI' : validTarget ? '直接合并' : '新增 POI' };
      this.sampleDispatches.push(dispatch);
      this.persist();
      return dispatch;
    },
    matchPlace(project: string, role: DispatchStop['role'], input: PoiInput) {
      const name = input.name?.trim();
      const address = input.address?.trim();
      return this.records.find(point => point.type === placeType(role) && (!point.projectId || point.projectId === project)
        && (!address || point.address.trim() === address)
        && (!name || [point.name, ...point.aliases].some(label => label.trim() === name))
        && Boolean(name || address) && point.coordinate);
    },
    addAliases(target: ManagedPlace, source: PlaceFields) {
      target.aliases = uniqueAliases(target.name, [...target.aliases, source.name, ...source.aliases]);
    },
    async simulatePoiEvent(dispatch: DispatchScenario, type: '进入' | '驶离' | '晚发' | '晚到') {
      const loading = dispatch.id.startsWith('POI-8') || type === '晚发' || type === '晚到';
      const stop = dispatch.stops.find(item => item.role === (loading ? '提货' : '卸货'))!;
      const key = stopKey(dispatch, stop);
      const place = this.records.find(item => item.id === this.placeId(key));
      if (!place) return;
      const late = type === '晚发' || type === '晚到';
      if (late && place.risk) place.risk = '高风险';
      const at = `${dispatch.createdAt.slice(5, 10)} ${type === '进入' ? '09:20' : '10:35'}`;
      const event: DispatchEvent = { id: `poi-observed:${key}:${type}`, title: late ? `装货地${type}` : `${loading ? '装货' : '卸货'}点${type}围栏`,
        place: stop.name, at, stage: loading ? 'loading' : 'arrived', kind: late ? 'late' : type === '进入' ? 'station' : 'fence',
        coordinate: late ? undefined : stop.coordinate, risk: late ? '高风险' : undefined,
        detail: late ? `模拟装货地${type}，检查该地点的 POI 风险。` : '模拟车辆实际进出围栏。' };
      if (!late && place.risk) {
        const cleared = { ...place, status: '已确认' as const, risk: undefined };
        const target = await this.nearestPlace(poiSampleProject, cleared, place.id);
        if (this.placeId(key) !== place.id) return;
        Object.assign(place, cleared, { revised: true });
        if (target && this.records.includes(target) && !target.risk) this.combinePlaces([place], target);
      }
      this.observedEvents[key] = [...(this.observedEvents[key] ?? []).filter(item => item.id !== event.id), event];
      this.persist();
      return event;
    },
    effectivePoiEvents(dispatch: DispatchScenario) {
      return dispatch.stops.flatMap(stop => {
        const key = stopKey(dispatch, stop);
        const replayed = this.fenceReplay[key];
        const observed = this.observedEvents[key] ?? [];
        return [...(replayed ?? []), ...observed.filter(event => replayed === undefined || event.kind === 'late')];
      });
    },
    async adjustPlace(id: string, fields: PlaceFields, project: string, radii: { origin?: number; destination?: number } = {}) {
      const place = this.records.find(record => record.id === id);
      if (!place || validatePlace({ ...fields, status: '已确认' }) || (place.type !== fields.type && this.linkedKeys(id).length)) return;
      const before = JSON.stringify(place);
      const updated: ManagedPlace = { ...place, ...fields, status: '已确认', risk: undefined, revised: true };
      const target = place.risk ? await this.nearestPlace(project, updated, id) : undefined;
      const effective = target ?? updated;
      const targetBefore = target && JSON.stringify(target);
      const now = Date.parse(poiSampleNow.replace(' ', 'T') + ':00+08:00');
      const recent = flatStops([...originalDispatches, ...this.sampleDispatches]).filter(({ key, dispatch }) => {
        const created = Date.parse(dispatch.createdAt.replace(' ', 'T') + ':00+08:00');
        return this.placeId(key) === id && created >= now - 7 * 24 * 60 * 60 * 1000 && created <= now;
      });
      const replays = await Promise.all(recent.map(async ({ key, dispatch, stop }) => {
        const center = key === 'D26102707106:U1' ? [119.01514, 42.35225] as Coordinate : stop.coordinate;
        const points: PoiTrackPoint[] = demoPoiTrack(center, dispatch.createdAt.slice(0, 10));
        const radius = (stop.role === '提货' ? radii.origin : radii.destination) ?? 5000;
        const events = await replayPoiFence(key, stop, effective, points, radius, poiDistance);
        return { key, events };
      }));
      if (!this.records.includes(place) || JSON.stringify(place) !== before
        || (target && (!this.records.includes(target) || JSON.stringify(target) !== targetBefore))) throw new Error('地点已更新，请重新打开并核对。');
      Object.assign(place, updated);
      if (target) this.combinePlaces([place], target);
      for (const { key, events } of replays) {
        this.fenceReplay[key] = events;
        this.observedEvents[key] = (this.observedEvents[key] ?? []).filter(event => event.kind === 'late');
      }
      const orderIds = new Set(recent.flatMap(({ stop, dispatch }) => dispatch.waybills
        .filter(order => [order.pickupId, order.deliveryId].includes(stop.id)).map(order => order.id)));
      this.persist();
      return { name: effective.name, merged: Boolean(target), waybills: orderIds.size,
        events: replays.reduce((total, item) => total + item.events.length, 0) };
    },
    places(project: string, role: DispatchStop['role']) {
      return this.records.filter((point): point is ManagedPlace & PoiLocation => point.status === '已确认' && !point.risk
        && Boolean(point.coordinate) && point.type === placeType(role) && (!point.projectId || point.projectId === project));
    },
    syncSample(project: string) {
      const point: PlaceFields = {
        name: '赤峰全达家电客户收货点', address: '内蒙古自治区赤峰市红山区物流园东门 2 号库',
        coordinate: [119.0137, 42.3518], aliases: [], type: '卸货地', status: '已确认', fence: '圆形', source: '接口',
      };
      const exists = this.records.some(record => record.projectId === project && placeIdentity(point) === placeIdentity(record));
      if (!exists) this.createPlace(point, project);
      this.updateSettings(project, { lastSync: new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false }) });
      return exists ? 0 : 1;
    },
    createPlace(fields: PlaceFields, projectId?: string) {
      const id = `place:${++this.lastPlaceNumber}`;
      this.records.push({ ...fields, id, projectId });
      return id;
    },
    importPlaces(rows: PlaceFields[]) {
      const known = new Set(this.records.map(placeIdentity));
      let added = 0;
      for (const row of rows) {
        const identity = placeIdentity(row);
        if (known.has(identity)) continue;
        this.createPlace(row);
        known.add(identity);
        added++;
      }
      this.persist();
      return added;
    },
    mergePlaces(ids: string[], targetId: string) {
      const selected = this.records.filter(point => ids.includes(point.id));
      const target = selected.find(point => point.id === targetId);
      if (!target || selected.length < 2 || selected.length !== new Set(ids).size
        || selected.some(point => point.type !== target.type || point.risk)) return false;
      this.combinePlaces(selected.filter(point => point.id !== targetId), target);
      this.persist();
      return true;
    },
    combinePlaces(absorbed: ManagedPlace[], target: ManagedPlace) {
      for (const point of absorbed) {
        this.addAliases(target, point);
        for (const key of this.linkedKeys(point.id)) this.links[key] = target.id;
      }
      target.revised = true;
      this.records = this.records.filter(point => !absorbed.includes(point));
    },
    deletePlace(id: string) {
      if (this.linkedKeys(id).length) return false;
      this.records = this.records.filter(point => point.id !== id);
      this.persist();
      return true;
    },
    persist() {
      try { localStorage.setItem(STORAGE, JSON.stringify(this.$state)); } catch { /* Keep session state. */ }
    },
  },
});
