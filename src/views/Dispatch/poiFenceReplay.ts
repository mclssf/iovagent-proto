import { loadAMap } from '@/utils/amap';
import type { Coordinate, DispatchEvent, DispatchStop } from './dispatchDemo';
import type { ManagedPlace } from './poiDemo';

export interface PoiTrackPoint {
  at: string;
  coordinate: Coordinate;
}

export function demoPoiTrack(center: Coordinate, date: string): PoiTrackPoint[] {
  return [
    { at: `${date} 09:10`, coordinate: [center[0] - 0.08, center[1]] },
    { at: `${date} 09:20`, coordinate: center },
    { at: `${date} 09:35`, coordinate: [center[0] + 0.08, center[1]] },
  ];
}

export async function asMapCoordinates(points: Coordinate[]) {
  const amap = await loadAMap();
  const batches = Array.from({ length: Math.ceil(points.length / 40) }, (_, index) => points.slice(index * 40, (index + 1) * 40));
  const converted = await Promise.all(batches.map(batch => new Promise<Coordinate[]>((resolve, reject) => {
    amap.convertFrom(batch, 'gps', (status: string, result: { locations?: AMap.LngLat[] }) => {
      if (status === 'complete' && result.locations?.length === batch.length) {
        resolve(result.locations.map(location => location.toArray()));
      } else reject(new Error('地图坐标转换暂不可用，请重试。'));
    });
  })));
  return converted.flat();
}

function inPolygon(point: Coordinate, vertices: Coordinate[]) {
  const [x, y] = point;
  let inside = false;
  for (let i = 0, j = vertices.length - 1; i < vertices.length; j = i++) {
    const [ax, ay] = vertices[j]!;
    const [bx, by] = vertices[i]!;
    const cross = (bx - ax) * (y - ay) - (by - ay) * (x - ax);
    if (Math.abs(cross) < 1e-12 && x >= Math.min(ax, bx) && x <= Math.max(ax, bx)
      && y >= Math.min(ay, by) && y <= Math.max(ay, by)) return true;
    if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

export function poiFenceContains(
  place: ManagedPlace, point: Coordinate, radius: number, distance: (a: Coordinate, b: Coordinate) => number,
) {
  if (place.fence === '多边形') {
    const vertices = place.fencePath;
    return Boolean(vertices && vertices.length >= 3 && inPolygon(point, vertices));
  }
  return Boolean(place.coordinate && distance(point, place.coordinate) <= (place.radiusMeters ?? radius));
}

export async function replayPoiFence(
  key: string, stop: DispatchStop, place: ManagedPlace, track: PoiTrackPoint[],
  radius: number, distance: (a: Coordinate, b: Coordinate) => number,
): Promise<DispatchEvent[]> {
  if (!place.coordinate || track.length < 2) return [];
  const path = place.fence === '多边形' ? place.fencePath : undefined;
  if (place.fence === '多边形' && (!path || path.length < 3)) return [];
  const raw = track.map(point => point.coordinate);
  const comparable = path || place.mapCoordinate ? await asMapCoordinates(raw) : raw;
  const inside = comparable.map(point => poiFenceContains(place, point, radius, distance));
  return track.flatMap((point, index): DispatchEvent[] => {
    if (!index || inside[index] === inside[index - 1]) return [];
    const loading = stop.role === '提货';
    const title = `${loading ? '装货' : '卸货'}点${inside[index] ? '进入' : '驶离'}围栏`;
    return [{ id: `poi-replay:${key}:${index}`, title, at: point.at.slice(5), place: stop.name,
      coordinate: point.coordinate, kind: inside[index] ? 'station' : 'fence',
      stage: loading ? 'loading' : 'arrived', detail: `按「${place.name}」保存后的围栏重新计算。` }];
  });
}
