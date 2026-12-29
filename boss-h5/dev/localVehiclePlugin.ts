import type { IncomingMessage } from 'node:http';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Plugin } from 'vite';
import { companyDateTime, maxTrackDuration, readPlate } from '../src/daka-chat/conversation.ts';
import type { Answer, VehicleLookup, VehicleQuery } from '../src/daka-chat/types';

const path = '/__daka-local/vehicle-query';
const loopbackAddress = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const localHost = /^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/;
const colorCodes = { 黄色: '2', 蓝色: '1', 黄绿色: '3' };
type BusinessQuery = (api: 'routerPath' | 'vLastLocationV3', params: Record<string, string>) => Promise<unknown>;
const asRecord = (value: unknown) => value && typeof value === 'object' ? value as Record<string, unknown> : {};
const text = (value: unknown) => typeof value === 'string' && value.trim() ? value.trim().slice(0, 200) : '';
function number(value: unknown) {
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return NaN;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : NaN;
}

function coords(row: Record<string, unknown>) {
  const lng = number(row.lon) / 600000, lat = number(row.lat) / 600000;
  if (Math.abs(lng) <= 180 && Math.abs(lat) <= 90 && (lng || lat)) return { lng, lat };
}

function pointTime(value: unknown) {
  const match = text(value).match(/^(\d{4})(\d{2})(\d{2})\/(\d{2})(\d{2})(\d{2})$/);
  if (!match) return NaN;
  const [, y, m, d, h, min, sec] = match;
  return Date.parse(`${y}-${m}-${d}T${h}:${min}:${sec}+08:00`);
}

export function validateVehicleQuery(value: unknown, now = Date.now()): VehicleQuery | undefined {
  const { kind, plate, color, start, end } = asRecord(value);
  if (typeof plate !== 'string' || readPlate(plate) !== plate) return;
  if (kind === 'location') return { kind, plate };
  if (kind !== 'track' || (color !== '黄色' && color !== '蓝色' && color !== '黄绿色')
    || typeof start !== 'number' || typeof end !== 'number' || !Number.isSafeInteger(start) || !Number.isSafeInteger(end)
    || start < Date.UTC(1900, 0, 1) || start >= end || end > now || end - start > maxTrackDuration) return;
  return { kind, plate, color, start, end };
}

export async function queryVehicleAnswer(input: VehicleQuery, call: BusinessQuery): Promise<Answer> {
  const { plate } = input;
  const vclN = plate.toUpperCase();
  const track = input.kind === 'track';
  const facts: NonNullable<Answer['facts']> = track ? [
    { label: '车牌颜色', value: input.color },
    { label: '查询时段（北京时间）', value: `${companyDateTime(input.start)} 至 ${companyDateTime(input.end)}` },
  ] : [];
  const empty = () => ({ title: `${plate} · 未查到${track ? '轨迹' : '定位'}`,
    body: track ? '公司车辆服务在该时段未返回有效轨迹。' : '公司车辆服务在最近 24 小时内未返回有效定位。', facts });
  try {
    if (input.kind === 'track') {
      const raw = asRecord(await call('routerPath', { vclN, vco: colorCodes[input.color],
        qryBtm: companyDateTime(input.start), qryEtm: companyDateTime(input.end), parkMins: '10' }));
      const points = (Array.isArray(raw.trackArray) ? raw.trackArray : []).map(value => {
        const row = asRecord(value);
        return { at: pointTime(row.gtm), coords: coords(row), address: text(row.adr) };
      }).filter(point => point.coords && point.at >= input.start && point.at <= input.end).sort((a, b) => a.at - b.at);
      if (!points.length) return empty();
      const [first, last] = [points[0], points[points.length - 1]];
      const mileage = number(raw.mileage);
      facts.push({ label: '轨迹首点', value: [companyDateTime(first.at), first.address].filter(Boolean).join(' · ') });
      if (first !== last) facts.push({ label: '轨迹末点', value: [companyDateTime(last.at), last.address].filter(Boolean).join(' · ') });
      if (mileage >= 0) facts.push({ label: '行驶里程', value: `${mileage} km` });
      return { title: `${plate} · 历史轨迹`, body: first === last ? '该时段仅返回一个有效定位点，不能据此判断全程行驶状态。'
        : '以下是查询时段内车辆实际上传的轨迹记录。', facts };
    }
    const raw = asRecord(await call('vLastLocationV3', { vclN, timeNearby: '24' }));
    const at = number(raw.utc), position = coords(raw);
    if (!position || !Number.isFinite(at) || at <= 0 || at > Date.now()) return empty();
    facts.push({ label: '定位时间（北京时间）', value: companyDateTime(at) });
    const speed = number(raw.spd), heading = number(raw.drc);
    if (speed >= 0) facts.push({ label: '速度', value: `${speed} km/h` });
    if (heading >= 0 && heading <= 360) facts.push({ label: '航向', value: `${heading}°` });
    facts.push({ label: '坐标（WGS84）', value: `${position.lat.toFixed(5)}, ${position.lng.toFixed(5)}` });
    const address = text(raw.adr);
    return { title: `${plate} · 最近定位`, body: `${address ? address + '。' : ''}以下为最近一次上报，不代表车辆现在的位置。`, facts };
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (message === '查询无数据') return empty();
    const known = ['出口IP不在白名单', '接口权限不足', '凭据已失效，请更新服务端配置', '账号余额不足', '接口签名校验失败'];
    const reason = known.includes(message) ? `公司车辆服务：${message}。` : '无法获取公司车辆服务的结果。';
    return { title: `${plate} · 查询失败`, body: `${reason}未自动重试。`, facts };
  }
}

async function readBody(req: IncomingMessage) {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const part = Buffer.from(chunk);
    size += part.length;
    if (size > 2048) return;
    chunks.push(part);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
}

const companyLookup: VehicleLookup = async input => {
  // 仅在本地查询到达时加载服务端适配器；独立检出、构建和样例模式均不依赖该文件。
  const adapter = process.env.DAKA_LOCAL_COMPANY_ADAPTER?.trim()
    || resolve(process.cwd(), '..', 'v270后台管理', 'api', 'company-vehicle.mjs');
  const { callApi } = await import(/* @vite-ignore */ pathToFileURL(resolve(adapter)).href) as { callApi?: BusinessQuery };
  if (typeof callApi !== 'function') throw new Error('车辆服务适配器未配置');
  return queryVehicleAnswer(input, callApi);
};

export function localVehiclePlugin(lookup: VehicleLookup = companyLookup): Plugin {
  return { name: 'daka-local-vehicle', apply: 'serve', configureServer(server) {
    server.middlewares.use(async (req, res, next) => {
      if (req.url !== path) return next();
      const send = (status: number, payload: object) => {
        res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify(payload));
      };
      const host = req.headers.host ?? '';
      if (req.method !== 'POST' || !localHost.test(host) || !loopbackAddress.has(req.socket.remoteAddress ?? '')
        || req.headers.origin !== `http://${host}` || !/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')) {
        return send(403, {});
      }
      const input = validateVehicleQuery(await readBody(req).catch(() => undefined));
      if (!input) return send(400, {});
      try { send(200, await lookup(input)); }
      catch { send(502, {}); }
    });
  } };
}
