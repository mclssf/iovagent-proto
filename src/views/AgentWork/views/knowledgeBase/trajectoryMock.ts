import type { AggLine } from './mockData';
import geometryData from './routeGeometries.json';

/** 烘焙产物：lineId → { c: 扁平 [lng,lat,...] (GCJ-02), d: 米, t: 秒, n: 抽稀前点数 } */
const GEOM = (geometryData as { lines: Record<string, { c: number[]; d: number; t: number; n: number }> }).lines;

export interface RouteGeometry {
  /** GCJ-02 坐标串 */
  coords: Array<[number, number]>;
  /** OSRM 实际道路里程（米） */
  distanceM: number;
  /** OSRM 实际驾驶时长（秒） */
  durationS: number;
  /** 抽稀前的原始轨迹点数 */
  rawPointCount: number;
  /** 是否为兜底生成的折线（true = 该线路没取到真实路网） */
  fallback: boolean;
}

/** mulberry32：与项目其他 mock 一致的确定性伪随机 */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

const rad = (d: number) => (d * Math.PI) / 180;
function haversine(aLat: number, aLng: number, bLat: number, bLng: number) {
  const dLat = rad(bLat - aLat), dLng = rad(bLng - aLng);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(s)));
}

/** 无真实路网时的兜底：起终点间插若干途经点的折线（离线也能演示，形状不如真路网） */
function fallbackCoords(line: AggLine, rng: () => number): Array<[number, number]> {
  const n = 40;
  const out: Array<[number, number]> = [];
  const dLat = line.toLat - line.fromLat, dLng = line.toLng - line.fromLng;
  const L = Math.hypot(dLat, dLng) || 1;
  const nx = -dLng / L, ny = dLat / L;
  for (let i = 0; i < n; i++) {
    const f = i / (n - 1);
    const bend = Math.sin(Math.PI * f) * (0.06 + rng() * 0.05);
    out.push([line.fromLng + dLng * f + nx * bend, line.fromLat + dLat * f + ny * bend]);
  }
  return out;
}

const cache = new Map<string, RouteGeometry>();

/** 取某条线路的真实道路几何（懒加载 + 缓存） */
export function getRouteGeometry(line: AggLine): RouteGeometry {
  const hit = cache.get(line.id);
  if (hit) return hit;
  const baked = GEOM[line.id];
  let g: RouteGeometry;
  if (baked && baked.c.length >= 4) {
    const coords: Array<[number, number]> = [];
    for (let i = 0; i < baked.c.length; i += 2) coords.push([baked.c[i], baked.c[i + 1]]);
    g = { coords, distanceM: baked.d, durationS: baked.t, rawPointCount: baked.n, fallback: false };
  } else {
    const rng = mulberry32(hashStr(line.id));
    const coords = fallbackCoords(line, rng);
    let d = 0;
    for (let i = 1; i < coords.length; i++) d += haversine(coords[i - 1][1], coords[i - 1][0], coords[i][1], coords[i][0]);
    g = { coords, distanceM: d, durationS: (d / 1000 / 65) * 3600, rawPointCount: coords.length, fallback: true };
  }
  cache.set(line.id, g);
  return g;
}

/** 沿几何等距重采样为 n 个点（返回 [lng,lat]） */
export function resamplePath(coords: Array<[number, number]>, n: number): Array<[number, number]> {
  if (coords.length < 2) return coords.slice();
  const cum: number[] = [0];
  for (let i = 1; i < coords.length; i++) {
    cum.push(cum[i - 1] + haversine(coords[i - 1][1], coords[i - 1][0], coords[i][1], coords[i][0]));
  }
  const total = cum[cum.length - 1] || 1;
  const out: Array<[number, number]> = [];
  let seg = 1;
  for (let i = 0; i < n; i++) {
    const target = (total * i) / (n - 1);
    while (seg < cum.length - 1 && cum[seg] < target) seg++;
    const span = cum[seg] - cum[seg - 1] || 1;
    const t = Math.max(0, Math.min(1, (target - cum[seg - 1]) / span));
    const a = coords[seg - 1], b = coords[seg];
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  }
  return out;
}

/**
 * 给路径叠加横向偏移（模拟走备选国道/省道，或同走廊内的车道级差异）。
 *
 * **随机系数必须每次调用只抽一次，不能在 map 里逐点抽**：
 * 逐点抽会让相邻点的偏移量在 0.75~1.25 倍之间乱跳，路径变成高频锯齿——
 * 偏移 38km 时实测里程从 1891km 暴涨到 19598km，备选走廊的轨迹全被异常过滤剔除，
 * 结果只剩主走廊一个分组、两两相似度恒为 1.00（分组规则形同虚设）。
 *
 * 形状用两个谐波叠加：sin(πf) 主鼓包 + sin(2πf+φ) 次级起伏，两端收敛到 0
 * （起讫是同一个工厂/场站，不可能偏移）。同走廊内的轨迹因此相似度落在 0.9+ 而非恒等 1。
 */
export function offsetPath(path: Array<[number, number]>, km: number, rng: () => number): Array<[number, number]> {
  if (km === 0 || path.length < 8) return path;
  const degPerKm = 1 / 111;
  const n = path.length;
  const a1 = km * (0.75 + rng() * 0.5);
  const a2 = km * (0.08 + rng() * 0.22);
  const phase = rng() * Math.PI * 2;

  const normals = smoothNormals(path);

  /**
   * 偏移只作用在中段 [RAMP, 1-RAMP]，两端用升余弦锥形淡入淡出。
   *
   * 必须限定区段：像「杭州→大连」这种绕渤海湾的线路本身有地理级 U 形转弯，
   * 全程垂直偏移 55km 在转弯处必然自交，实测产生 114km 的相邻跳变，
   * 整条轨迹被规则②.3 误杀，40 条线路因此塌成 1 个分组。
   * 收敛到中段 + 锥形过渡后，相邻点位移被摊平到公里级。
   */
  const RAMP = 0.18;
  const raw = path.map((p, i) => {
    const f = i / (n - 1);
    const taper = f < RAMP ? 0.5 - 0.5 * Math.cos((Math.PI * f) / RAMP)
      : f > 1 - RAMP ? 0.5 - 0.5 * Math.cos((Math.PI * (1 - f)) / RAMP)
      : 1;
    const g = (f - RAMP) / (1 - 2 * RAMP);
    const shape = taper * (Math.sin(Math.PI * Math.max(0, Math.min(1, g))) * a1
      + Math.sin(2 * Math.PI * Math.max(0, Math.min(1, g)) + phase) * a2);
    return [p[0] + normals[i][0] * shape * degPerKm, p[1] + normals[i][1] * shape * degPerKm] as [number, number];
  });

  // 结果再平滑一遍：兜住任何残留的方向突变（端点保持不动，起讫点必须精确）
  const SW = 4;
  return raw.map((p, i) => {
    if (i < SW || i >= n - SW) return p;
    let sx = 0, sy = 0, c = 0;
    for (let k = i - SW; k <= i + SW; k++) { sx += raw[k][0]; sy += raw[k][1]; c++; }
    return [sx / c, sy / c] as [number, number];
  });
}

/**
 * 平滑法向：窗口内首尾连线求切向再取法向。
 * 真实路网在路口掉头/环形交叉/轮渡段有尖点与近重复点，用相邻两点求切向时分母趋零
 * → 法向爆炸翻转 → 大偏移量下产生百公里级跳变，轨迹被规则②.3 误杀。
 * 窗口取 n/60（约 30km 路段）能压掉尖点，又不至于把弯道抹平。退化段沿用上一个法向。
 */
function smoothNormals(path: Array<[number, number]>): Array<[number, number]> {
  const n = path.length;
  const W = Math.max(3, Math.floor(n / 60));
  const out: Array<[number, number]> = [];
  let last: [number, number] = [0, 0];
  for (let i = 0; i < n; i++) {
    const lo = Math.max(0, i - W), hi = Math.min(n - 1, i + W);
    const dLng = path[hi][0] - path[lo][0], dLat = path[hi][1] - path[lo][1];
    const L = Math.hypot(dLng, dLat);
    if (L < 1e-9) { out.push(last); continue; }
    last = [-dLat / L, dLng / L];
    out.push(last);
  }
  return out;
}

/** 按约 3 公里一个点采样，最少 60 点，最多 900 点。 */
export function pointsForDistance(distanceM: number): number {
  return Math.max(60, Math.min(900, Math.round(distanceM / 3000)));
}
