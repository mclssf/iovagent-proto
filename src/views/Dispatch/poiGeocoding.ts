import { convertGpsCoordinates, loadAMap } from '@/utils/amap';
import type { Coordinate } from './dispatchDemo';
import { demoPoiForAddress } from './poiDemo';

export async function withPoiTimeout<T>(value: Promise<T>, message: string, timeoutMs = 6500): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([value, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(message)), timeoutMs);
    })]);
  } finally {
    clearTimeout(timer);
  }
}

type Geocoder = new () => {
  getLocation(address: string, done: (status: string, result: { geocodes?: { location: AMap.LngLat; formattedAddress?: string }[] }) => void): void;
  getAddress(position: Coordinate, done: (status: string, result: { regeocode?: { formattedAddress?: string } }) => void): void;
};

export async function locatePoi(address: string) {
  const sample = demoPoiForAddress(address);
  if (sample) return { coordinate: sample.coordinate, address: sample.address, mapCoordinate: false };
  return withPoiTimeout((async () => {
    const amap = await loadAMap(['AMap.Geocoder']) as typeof AMap & { Geocoder: Geocoder };
    return new Promise<{ coordinate: Coordinate; address: string; mapCoordinate: boolean }>((resolve, reject) => {
      new amap.Geocoder().getLocation(address, (status, result) => {
        const match = result?.geocodes?.[0];
        if (status === 'complete' && match?.location) {
          resolve({ coordinate: [match.location.getLng(), match.location.getLat()],
            address: match.formattedAddress || address, mapCoordinate: true });
        } else {
          reject(new Error('未找到位置，请补充省市区、道路和门牌号后重试'));
        }
      });
    });
  })(), '地址定位超时，请重试');
}

export async function reverseLocatePoi(coordinate: Coordinate, mapCoordinate: boolean) {
  return withPoiTimeout((async () => {
    const amap = await loadAMap(['AMap.Geocoder']) as typeof AMap & { Geocoder: Geocoder };
    const position = mapCoordinate ? coordinate : (await convertGpsCoordinates(amap, [coordinate]))[0]!;
    return new Promise<string>((resolve, reject) => {
      new amap.Geocoder().getAddress(position, (status, result) => {
        const address = result?.regeocode?.formattedAddress;
        if (status === 'complete' && address) resolve(address);
        else reject(new Error('该坐标未解析到地址，请核对坐标或手动填写地址'));
      });
    });
  })(), '坐标解析超时，请重试');
}
