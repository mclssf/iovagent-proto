let loaderPromise: Promise<void> | null = null;
let amapPromise: Promise<typeof AMap> | null = null;
let coordinateQueue: Promise<unknown> = Promise.resolve();

export type AMapCoordinate = [number, number];

export function amapErrorMessage(error: unknown) {
  const message = error instanceof Error ? error.message : String(error || '');
  if (/CUQPS|EXCEEDED.*LIMIT|10021/.test(message)) return '地图服务请求频率超限，请稍后重试';
  if (/INVALID_USER_KEY|USERKEY_PLAT_NOMATCH|INVALID_USER_SCODE|INVALID_USER_DOMAIN|INVALID_SECURITY_CODE/.test(message)) return '地图认证失败，请检查Key类型、安全配置及域名白名单';
  if (/webgl|context.*lost|gpu/i.test(message)) return '浏览器地图渲染失败，请重新加载页面';
  if (/^(地图坐标转换|地图连接超时|地图底图加载超时|高德地图加载器|缺少 VITE_AMAP_KEY)/.test(message)) return message;
  return '地图服务连接失败，请检查网络后重试';
}

interface DrivingResult {
  routes?: Array<{
    distance?: number;
    steps?: Array<{ path?: AMap.LngLat[] }>;
    time?: number;
  }>;
}

interface DrivingService {
  search(
    start: AMap.LngLatLike,
    end: AMap.LngLatLike,
    options: { waypoints?: AMap.LngLatLike[] },
    callback: (status: string, result: DrivingResult) => void,
  ): void;
}

type AMapWithDriving = typeof AMap & {
  Driving: new (options?: { policy?: number; showTraffic?: boolean }) => DrivingService;
};

function resolveServiceHost() {
  return new URL('/_AMapService', window.location.origin).toString();
}

function loadLoaderScript() {
  if (window.AMapLoader) return Promise.resolve();
  if (loaderPromise) return loaderPromise;

  loaderPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>('script[data-iov-amap-loader]');
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('高德地图加载器加载失败')), { once: true });
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://webapi.amap.com/loader.js';
    script.async = true;
    script.dataset.iovAmapLoader = 'true';
    script.addEventListener('load', () => resolve(), { once: true });
    script.addEventListener('error', () => reject(new Error('高德地图加载器加载失败')), { once: true });
    document.head.append(script);
  });

  return loaderPromise.catch((error: unknown) => {
    loaderPromise = null;
    document.querySelector('script[data-iov-amap-loader]')?.remove();
    throw error;
  });
}

export async function loadAMap(plugins: string[] = []) {
  const env = import.meta.env as Record<string, string | undefined>;
  const key = env.VITE_AMAP_KEY?.trim();
  if (!key) throw new Error('缺少 VITE_AMAP_KEY，无法加载高德地图');

  window._AMapSecurityConfig = { serviceHost: resolveServiceHost() };
  await loadLoaderScript();
  if (!window.AMapLoader) throw new Error('高德地图加载器未初始化');

  if (!amapPromise) {
    amapPromise = window.AMapLoader.load({ key, version: '2.0', plugins }).catch((error: unknown) => {
      amapPromise = null;
      throw error;
    });
  } else if (plugins.length > 0) {
    const amap = await amapPromise;
    await new Promise<void>((resolve) => amap.plugin(plugins, resolve));
  }

  return amapPromise;
}

export async function convertGpsCoordinates(amap: typeof AMap, coordinates: AMapCoordinate[]) {
  if (coordinates.length === 0) return [];
  const converted: AMapCoordinate[] = [];
  // AMap JS API allows at most 40 coordinate pairs per conversion.
  for (let offset = 0; offset < coordinates.length; offset += 40) {
    const batch = coordinates.slice(offset, offset + 40);
    const request = coordinateQueue.catch(() => undefined).then(async () => {
      // Keep shared Key requests below the coordinate API's QPS limit.
      await new Promise<void>(resolve => setTimeout(resolve, 1100));
      return new Promise<AMapCoordinate[]>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('地图坐标转换超时，请重试')), 15000);
      amap.convertFrom(batch, 'gps', (status: string, result: { info?: string; locations?: AMap.LngLat[] }) => {
        clearTimeout(timer);
        if (status === 'complete' && result.info === 'ok' && result.locations?.length === batch.length) {
          resolve(result.locations.map((location) => location.toArray()));
        } else reject(new Error('地图坐标转换失败，请重试' + (typeof result.info === 'string' && /^[A-Z_0-9]+$/.test(result.info) ? `（${result.info}）` : '')));
      });
      });
    });
    coordinateQueue = request;
    const values = await request;
    converted.push(...values);
  }
  return converted;
}

export async function searchDrivingRoute(
  amap: typeof AMap,
  coordinates: AMapCoordinate[],
  policy = 0,
) {
  if (coordinates.length < 2) throw new Error('驾车路线至少需要起点和终点');
  const drivingApi = amap as AMapWithDriving;
  const driving = new drivingApi.Driving({ policy, showTraffic: false });
  const [start, ...rest] = coordinates;
  const end = rest.pop()!;

  return new Promise<{ distance: number; duration: number; path: AMapCoordinate[] }>((resolve, reject) => {
    driving.search(start!, end, { waypoints: rest }, (status, result) => {
      const route = result.routes?.[0];
      const path = route?.steps?.flatMap((step) => step.path ?? []).map((point) => point.toArray()) ?? [];
      if (status !== 'complete' || path.length < 2) {
        reject(new Error('高德驾车路线规划失败'));
        return;
      }
      resolve({
        distance: route?.distance ?? 0,
        duration: route?.time ?? 0,
        path,
      });
    });
  });
}
