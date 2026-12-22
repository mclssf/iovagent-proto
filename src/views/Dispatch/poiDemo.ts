import { defineStore } from 'pinia';
import { stops, type Coordinate, type DispatchStop } from './dispatchDemo';
import { allDispatches } from './dispatchScenarios';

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
}
const catalog = [
  { name: '赤峰全达家电仓', address: '内蒙古自治区赤峰市红山区物流园东门', coordinate: [119.01380, 42.35150] },
  { name: '赤峰全达家电收货区', address: '内蒙古自治区赤峰市红山区物流园东门收货区', coordinate: [119.01520, 42.35220] },
  { name: '赤峰海达电器配送仓', address: '内蒙古自治区赤峰市松山区物流园南门', coordinate: [118.95060, 42.31465] },
  { name: '平度基地宜美仓', address: '山东省青岛市平度市海信产业园北门', coordinate: [120.10590, 36.57840] },
] satisfies PoiLocation[];

const samples: Record<string, { input: PoiInput; index: number; areas: boolean; missedAt?: string }> = {
  'D26102707106:U1': { input: { name: '赤峰全达家电', address: '物流园东门' }, index: 0, areas: false, missedAt: '2026-10-28 08:00' },
  'D26102707106:P2': { input: { address: '山东省青岛市平度市海信产业园北门' }, index: 3, areas: true, missedAt: '2026-10-28 08:00' },
  'D26102807104:U2': { input: { address: '内蒙古自治区赤峰市松山区物流园南门' }, index: 2, areas: true },
};

export function validatePoiInput(input: PoiInput) {
  if (input.coordinate && (input.coordinate.length !== 2 || !input.coordinate.every(Number.isFinite)
    || Math.abs(input.coordinate[0]) > 180 || Math.abs(input.coordinate[1]) > 90)) return '请输入有效的经纬度';
  return input.address?.trim() || input.coordinate ? '' : '详细地址和坐标至少填写一项';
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
  risk: typeof placeRisks[number];
  fence: typeof fenceModes[number];
  fencePath?: Coordinate[];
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
const documents = allDispatches.flatMap(dispatch => dispatch.stops.map(stop => ({
  key: `${dispatch.id}:${stop.id}`,
  stop,
})));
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
    risk: '低风险',
    fence: index === 4 ? '多边形' : '圆形',
    source: index === 1 ? '录入' : '运单信息',
  }));
  const pending = Object.entries(samples).map(([key, sample]): ManagedPlace => {
    const stop = documents.find(document => document.key === key)!.stop;
    const point = catalog[sample.index]!;
    return {
      id: `pending:${key}`,
      name: sample.input.name ?? stop.name,
      aliases: uniqueAliases(sample.input.name ?? stop.name, [point.name]),
      address: sample.input.address ?? '',
      coordinate: point.coordinate,
      type: placeType(stop.role),
      status: '待确认',
      risk: sample.areas ? '低风险' : '高风险',
      fence: '圆形',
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
}

function initial(): State {
  const defaults: State = { settings: {}, edits: {}, records: createBaseline(), links: {}, lastPlaceNumber: 0 };
  try {
    const saved = localStorage.getItem(STORAGE);
    if (!saved) return defaults;
    const stored = JSON.parse(saved) as Partial<State> & { added?: Record<string, PoiLocation[]> };
    if (stored.records) return { ...defaults, ...stored };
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
          risk: '低风险',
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
          risk: original?.risk ?? '低风险',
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
      const fallback = { name: stop.name, address: '', coordinate: stop.coordinate };
      if (!place && snapshot) return { ...snapshot, key, role: stop.role, confirmed: true, missedAt: sample?.missedAt };
      if (place && (place.revised || this.links[key])) {
        return { ...place, coordinate: place.coordinate ?? stop.coordinate, key, role: stop.role,
          confirmed: place.status === '已确认', risk: place.status === '待确认' ? place.risk : undefined, missedAt: sample?.missedAt };
      }
      if (sample && !validatePoiInput(sample.input)) {
        return { key, role: stop.role, name: sample.input.name ?? '', address: sample.input.address ?? '',
          coordinate: catalog[sample.index]!.coordinate, risk: sample.areas ? '低风险' : '高风险', missedAt: sample.missedAt };
      }
      return { ...fallback, key, role: stop.role };
    },
    places(project: string, role: DispatchStop['role']) {
      return this.records.filter((point): point is ManagedPlace & PoiLocation => point.status === '已确认'
        && Boolean(point.coordinate) && point.type === placeType(role) && (!point.projectId || point.projectId === project));
    },
    syncSample(project: string) {
      const point: PlaceFields = {
        name: '赤峰全达家电客户收货点', address: '内蒙古自治区赤峰市红山区物流园东门 2 号库',
        coordinate: [119.0137, 42.3518], aliases: [], type: '卸货地', status: '已确认', risk: '低风险', fence: '圆形', source: '接口',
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
    updatePlace(id: string, fields: PlaceFields) {
      const point = this.records.find(record => record.id === id);
      if (!point || validatePlace(fields) || (point.type !== fields.type && this.linkedKeys(id).length)) return false;
      Object.assign(point, fields, { revised: true });
      this.persist();
      return true;
    },
    mergePlaces(ids: string[], targetId: string) {
      const selected = this.records.filter(point => ids.includes(point.id));
      const target = selected.find(point => point.id === targetId);
      if (!target || selected.length < 2 || selected.length !== new Set(ids).size
        || selected.some(point => point.type !== target.type)) return false;
      const absorbed = selected.filter(point => point.id !== targetId);
      target.aliases = uniqueAliases(target.name, [...target.aliases, ...absorbed.flatMap(point => [point.name, ...point.aliases])]);
      target.risk = selected.some(point => point.risk === '高风险') ? '高风险' : '低风险';
      for (const point of absorbed) {
        for (const key of this.linkedKeys(point.id)) this.links[key] = targetId;
      }
      target.revised = true;
      this.records = this.records.filter(point => !absorbed.includes(point));
      this.persist();
      return true;
    },
    deletePlace(id: string) {
      for (const key of this.linkedKeys(id)) {
        const document = documents.find(item => item.key === key);
        if (document) {
          const { stop } = document;
          const { name, address, coordinate, mapCoordinate, confirmed } = this.resolve(key.slice(0, key.lastIndexOf(':')), stop);
          if (confirmed) this.edits[key] = { name, address, coordinate, mapCoordinate };
        }
        this.links[key] = null;
      }
      this.records = this.records.filter(point => point.id !== id);
      this.persist();
    },
    save(project: string, point: PoiStop, location: PlaceFields, target?: ManagedPlace) {
      const previous = this.records.find(record => record.id === this.placeId(point.key));
      const id = target?.id ?? this.createPlace({
        ...location, type: placeType(point.role), status: '已确认', source: '录入',
      }, project);
      const saved = this.records.find(record => record.id === id)!;
      saved.aliases = uniqueAliases(saved.name, [...saved.aliases, ...location.aliases, location.name, point.name]);
      this.links[point.key] = id;
      delete this.edits[point.key];
      if (previous?.status === '待确认' && previous.id !== id && !this.linkedKeys(previous.id).length) {
        this.records = this.records.filter(record => record.id !== previous.id);
      }
      this.persist();
    },
    persist() {
      try { localStorage.setItem(STORAGE, JSON.stringify(this.$state)); } catch { /* Keep session state. */ }
    },
  },
});
