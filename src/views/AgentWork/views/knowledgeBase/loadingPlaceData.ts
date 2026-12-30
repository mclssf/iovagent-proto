import { allDispatches } from '@/views/Dispatch/dispatchScenarios';
import {
  fenceModes, placeRisks, placeSources, placeStatuses, placeTypes, uniqueAliases, validateFencePath, validatePlace,
  type PlaceFields, type usePoiDemo,
} from '@/views/Dispatch/poiDemo';

import type { Coordinate } from '@/views/Dispatch/dispatchDemo';

type PoiStore = ReturnType<typeof usePoiDemo>;

export function loadingPlaceStats(poi: PoiStore) {
  const stats = new Map<string, { waybills: Set<string>; departed: Set<string>; missed: Set<string> }>();
  for (const dispatch of [...allDispatches, ...poi.sampleDispatches]) {
    const stops = new Map(dispatch.stops.map(stop => [stop.id, stop]));
    const departures = new Set([...dispatch.events, ...poi.effectivePoiEvents(dispatch)].filter(event => event.kind === 'fence'
      && event.title === '装货点驶离围栏').map(event => event.place));
    for (const waybill of dispatch.waybills) {
      const pickup = stops.get(waybill.pickupId);
      for (const id of [waybill.pickupId, waybill.deliveryId]) {
        const stop = stops.get(id);
        const placeId = poi.placeId(`${dispatch.id}:${id}`);
        if (!stop || !placeId) continue;
        const counts = stats.get(placeId) ?? { waybills: new Set(), departed: new Set(), missed: new Set() };
        counts.waybills.add(waybill.id);
        if (pickup && departures.has(pickup.name)) counts.departed.add(waybill.id);
        if (poi.resolve(dispatch.id, stop).missedAt) counts.missed.add(waybill.id);
        stats.set(placeId, counts);
      }
    }
  }
  return stats;
}

const coordinateColumn = '经纬度（经度，纬度）';
const verticesColumn = '多边形围栏形状点';
const columns = ['名称', '别名', '详细地址', '类型', '状态', '风险等级', '围栏模式', '来源', coordinateColumn, verticesColumn] as const;

export async function downloadPlaceTemplate() {
  const { utils, writeFile } = await import('xlsx');
  const workbook = utils.book_new();
  const sheet = utils.aoa_to_sheet([
    [...columns],
    ['示例装货仓（请替换）', '旧仓库名；园区北门', '山东省青岛市平度市示例路1号', '装货地',
      '待确认', '低风险', '圆形', '录入', '120.131809,36.533777', ''],
    ['示例卸货仓（请替换）', '', '内蒙古自治区赤峰市红山区示例路2号', '卸货地',
      '待确认', '低风险', '多边形', '录入', '119.013800,42.351500',
      '42.350900,119.013000;42.350900,119.014600;42.352100,119.014600;42.352100,119.013000'],
  ]);
  sheet['!cols'] = columns.map(column => ({ wch: column === verticesColumn ? 64 : column === '详细地址' ? 36 : 24 }));
  utils.book_append_sheet(workbook, sheet, '装卸货地');
  const guide = utils.aoa_to_sheet([
    ['字段', '填法'],
    [coordinateColumn, '填写高德坐标，顺序为经度,纬度，例如 120.131809,36.533777。'],
    [verticesColumn, '围栏模式为多边形时必填。每个顶点按纬度,经度填写，顶点之间用分号分隔。'],
    ['顶点顺序', '沿边界顺时针或逆时针填写 3–100 个顶点，末尾无需重复首点。'],
    ['围栏范围', '普通围栏的外接矩形面积须小于 100 平方公里。'],
    ['示例行', '导入前请替换或删除示例行。'],
  ]);
  guide['!cols'] = [{ wch: 28 }, { wch: 90 }];
  utils.book_append_sheet(workbook, guide, '填写说明');
  writeFile(workbook, '装卸货地导入模板.xlsx');
}

export interface PlaceImportResult {
  rows: PlaceFields[];
  errors: string[];
}

export async function readPlaceFile(file: File): Promise<PlaceImportResult> {
  if (!/\.(xlsx?|csv)$/i.test(file.name)) throw new Error('请选择 Excel 或 CSV 文件');
  const { read, utils } = await import('xlsx');
  const workbook = /\.csv$/i.test(file.name)
    ? read(await file.text(), { type: 'string', raw: true })
    : read(await file.arrayBuffer(), { type: 'array' });
  const sheet = workbook.Sheets['装卸货地'] ?? workbook.Sheets[workbook.SheetNames[0] ?? ''];
  if (!sheet) throw new Error('文件中没有工作表');
  const cells = utils.sheet_to_json<string[]>(sheet, { header: 1, defval: '', raw: false, blankrows: true });
  const header = (cells.shift() ?? []).map(cell => String(cell).trim().replace(/^\uFEFF/, ''));
  if (!['名称', '类型'].every(column => header.includes(column))) throw new Error('缺少「名称」或「类型」表头，请使用导入模板');

  const rows: PlaceFields[] = [];
  const errors: string[] = [];
  cells.forEach((row, index) => {
    if (!row.some(cell => String(cell).trim())) return;
    const get = (column: string) => String(row[header.indexOf(column)] ?? '').trim();
    const type = get('类型');
    const status = get('状态') || '待确认';
    const risk = get('风险等级') || '低风险';
    const fence = get('围栏模式') || '圆形';
    const source = get('来源') || '录入';
    const combined = get(coordinateColumn) || get('经纬度(经度,纬度)') || get('经纬度');
    const lng = get('经度');
    const lat = get('纬度');
    const vertices = get(verticesColumn) || get('vertexes');
    const name = get('名称');
    const error = (message: string) => errors.push(`第 ${index + 2} 行：${message}`);
    if (!isOption(placeTypes, type)) return error('类型须为装货地或卸货地');
    if (!isOption(placeStatuses, status)) return error('状态须为待确认或已确认');
    if (!isOption(placeRisks, risk)) return error('风险等级须为高风险或低风险');
    if (!isOption(fenceModes, fence)) return error('围栏模式须为圆形或多边形');
    if (!isOption(placeSources, source)) return error('来源须为运单信息、录入或接口');
    const legacy = Boolean(lng || lat);
    const coordinate = combined ? parseCoordinatePair(combined) : legacy ? parseCoordinatePair(`${lng},${lat}`) : undefined;
    if ((combined || legacy) && !coordinate) return error('地点坐标须按「经度,纬度」填写，并在有效范围内');
    let fencePath: Coordinate[] | undefined;
    if (fence === '多边形') {
      const entries = vertices.split(/[;；]/).map(value => value.trim());
      if (entries.at(-1) === '') entries.pop();
      if (entries.length < 3 || entries.length > 100) return error('多边形围栏形状点须填写 3–100 个顶点');
      fencePath = [];
      for (const entry of entries) {
        const vertex = parseCoordinatePair(entry, true);
        if (!vertex) return error('多边形顶点须按「纬度,经度」填写，并在有效范围内');
        fencePath.push(vertex);
      }
      const message = validateFencePath(fencePath);
      if (message) return error(message);
      if (boundingAreaKm2(fencePath) >= 100) return error('普通围栏外接矩形面积须小于 100 平方公里');
    } else if (vertices) {
      return error('填写多边形围栏形状点时，围栏模式须为多边形');
    }
    const point: PlaceFields = {
      name, aliases: uniqueAliases(name, get('别名').split(/[；;、\n]/)), address: get('详细地址'),
      type, status, risk: status === '待确认' ? risk : undefined, fence, source, coordinate, mapCoordinate: Boolean(coordinate), fencePath,
    };
    const message = validatePlace(point);
    if (message) return error(message);
    rows.push(point);
  });
  return { rows, errors };
}

function isOption<T extends string>(options: readonly T[], value: string): value is T {
  return options.some(option => option === value);
}

function parseCoordinatePair(value: string, latitudeFirst = false): Coordinate | undefined {
  const fields = value.split(/[,，]/).map(part => part.trim());
  if (fields.length !== 2 || fields.some(field => !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(field))) return undefined;
  const [first, second] = fields.map(Number);
  const [lng, lat] = latitudeFirst ? [second!, first!] : [first!, second!];
  if (Math.abs(lng) > 180 || Math.abs(lat) > 90) return undefined;
  return [lng, lat];
}

function boundingAreaKm2(path: Coordinate[]) {
  const longitude = path.map(([lng]) => lng);
  const latitude = path.map(([, lat]) => lat);
  const span = Math.max(...longitude) - Math.min(...longitude);
  const radians = Math.PI / 180;
  return 6371 ** 2 * Math.min(span, 360 - span) * radians
    * (Math.sin(Math.max(...latitude) * radians) - Math.sin(Math.min(...latitude) * radians));
}
