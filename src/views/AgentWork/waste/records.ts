import type { P1Event } from '../interface';

export const plantId = 'POWER-EAST-01';
export const minute = 60000;
export const day = 1440 * minute;
export const chinaTime = (ms: number) => new Date(ms + 480 * minute).toISOString().slice(0, 16).replace('T', ' ');
export const dateOf = (ms: number) => chinaTime(ms).slice(0, 10);
export const midnight = (ms: number) => Date.parse(dateOf(ms) + 'T00:00:00+08:00');
export const materials = ['粉煤灰', '炉渣', '脱硫石膏'];
export const origin = { name: '华东一厂', lon: 118.782, lat: 32.181 };
const receivers = [
  { name: '东港建材一厂', lon: 118.956, lat: 31.944 },
  { name: '滨江水泥二厂', lon: 119.071, lat: 32.137 },
  { name: '江北新材厂', lon: 118.596, lat: 32.055 },
];
const carriers = ['远桥运输', '江东物流', '皖运专线'];
export type Trip = {
  id: string; plate: string; driver: string; carrier: string; material: string;
  receiver: typeof origin; depart: number; acceptance: '已签收' | '拒收退运' | '待核' | '在途';
  weight: number; received?: number; conflict: boolean; tolerance: number;
  stop?: P1Event; offline?: boolean; deviation?: number; ongoing?: boolean;
};
export type Receipt = {
  id: string; order: string; platform: string; item: string; due: number; owner: string;
  attempts: { at: number; status: '成功' | '失败' | '待回执'; reason: string }[];
};
export function periods(now: number) {
  const today = midnight(now);
  const monday = today - ((new Date(today + 480 * minute).getUTCDay() + 6) % 7) * day;
  return { today, yesterday: today - day, monday, lastWeek: monday - 7 * day };
}

export function balance(t: Trip) {
  const gap = t.conflict || t.received == null || t.weight <= 0 ? null : +(t.weight - t.received).toFixed(2);
  const percent = gap == null ? null : gap * 100 / t.weight;
  const over = gap != null && Math.round(Math.abs(gap) * 100) * 100 > Math.round(t.weight * 100) * t.tolerance;
  const label = t.acceptance !== '已签收' ? '—' : t.conflict ? '多磅待确认' : gap == null ? '缺收方磅单'
    : gap === 0 ? '一致' : (gap > 0 ? '短收' : '多收') + Math.abs(gap).toFixed(2) + ' 吨' + (over ? ' · 超差' : '');
  return { gap, percent, over, label };
}

export function receiptStatus(row: Receipt) {
  return row.attempts[row.attempts.length-1]?.status ?? '未传';
}

export function countReceipts(rows: Receipt[]) {
  const totals = { 成功: 0, 失败: 0, 未传: 0, 待回执: 0 };
  rows.forEach(r => totals[receiptStatus(r)]++);
  return { ...totals, rate: rows.length ? (totals.成功 * 100 / rows.length).toFixed(2) + '%' : '无应传项' };
}

function trip(dayStart: number, i: number, id: string, material: number, weight: number): Trip {
  return {
    id, material: materials[material], weight, tolerance: 1, conflict: false,
    driver: ['周师傅', '陈师傅', '郭师傅', '李师傅'][i % 4],
    plate: '苏A' + (61500 + i), receiver: receivers[i % 3], carrier: carriers[(i + 1) % 3],
    depart: dayStart + (330 + i * 5) * minute, acceptance: '已签收', received: +(weight - i % 4 * .03).toFixed(2),
  };
}

// Sunday's 32 trips are also yesterday's reconciliation set when the workspace opens on Monday.
function dispatchDay(date: number, yesterday: boolean) {
  return Array.from({ length: 32 }, (_, i) => {
    const id = yesterday ? 'GF-' + String(i < 16 ? i + 1 : i + 25).padStart(3, '0') : 'GF-S' + (100 + i);
    const t = trip(date, i, id, i < 20 ? 0 : i < 26 ? 1 : 2, i === 15 ? 32 : i === 14 ? 27 : i < 20 ? 29.5 : i < 26 ? 31 : 30);
    if (i === 15) t.received = 30.72;
    if (i === 23) t.received = 31.62;
    if (i === 29) t.conflict = true;
    if (i >= 28) t.received = undefined;
    if (i >= 30) t.acceptance = i === 30 ? '拒收退运' : '待核';
    return t;
  });
}

function addStop(projectId: string, t: Trip, location: number, minutes: number, offset = 0) {
  const points = [
    ['南线 03 号点', 118.874, 32.009], ['东线 02 号点', 118.986, 32.151],
    ['东港厂外候场区', 118.952, 31.948], ['定位待核', 0, 0], ['北线 08 号点', 118.701, 32.145],
  ] as const;
  const [address, lon, lat] = points[location];
  const at = t.depart + 42 * minute;
  t.stop = {
    id: 'P-' + t.id, projectId, orderId: t.id, type: 'parking', phase: 'started',
    address, position: location === 3 ? undefined : { lon: lon + offset, lat },
    durationMinutes: minutes, occurredAt: at, receivedAt: at + minutes * minute,
    distanceMeters: 0, configVersion: 1, taskIds: ['p1-parking'], result: '运输途中停车',
    poiEvidence: location === 2 ? { source: 'mock', pois: [{ name: address, category: '合法停车场', distanceMeters: 20, inside: true }], normalActivityConfirmed: true, durationMatches: true } : undefined,
  };
}

export function makeManifest(projectId: string, now: number) {
  const { today, yesterday, lastWeek, monday } = periods(now);
  const sunday = monday - day;
  const past = Array.from({ length: 88 }, (_, i) => {
    const t = trip(lastWeek + i % 6 * day, Math.floor(i / 6), 'GF-W' + (101 + i),
      i < 52 ? 0 : i < 76 ? 1 : 2, i < 52 ? 29.5 : i < 76 ? 31 : 30.5);
    if (i >= 86) { t.acceptance = i === 86 ? '拒收退运' : '待核'; t.received = undefined; }
    if (i < 6) {
      t.plate = '冀A' + (58211 + i % 3);
      t.receiver = receivers[0]; t.carrier = carriers[i % 2];
      addStop(projectId, t, 0, 33 + i, i * .0002);
    }
    return t;
  });
  const current = Array.from({ length: 32 }, (_, i) => {
    const t = trip(today, i, 'GF-' + String(i < 5 ? 17 + i : 70 + i).padStart(3, '0'), i % 3, i === 0 ? 31.2 : 29 + i % 5);
    if (i < 5 || t.depart + 150 * minute > now) {
      t.received = undefined;
      t.acceptance = '在途';
    }
    if (i < 5) {
      const minutes = [42, 36, 51, 41, 47][i];
      t.depart = now - (42 + minutes) * minute;
      t.ongoing = true;
      t.receiver = receivers[i === 2 ? 0 : i % 3];
      addStop(projectId, t, i, minutes);
      if (!i) { t.plate = '冀A58216'; t.deviation = 2.4; }
      if (i === 1) t.offline = true;
    }
    return t;
  });
  const trips = [...current, ...dispatchDay(yesterday, true), ...(sunday === yesterday ? [] : dispatchDay(sunday, false)), ...past];
  const receipts: Receipt[] = trips.flatMap((t, i) => ['出厂称重', '运输轨迹', '转移凭证'].map((item, k) => {
    const n = i * 3 + k;
    const due = t.depart + (20 + 6 * k) * minute;
    const status = n === 94 || n === 95 || n > 95 && n % 57 === 0 ? '失败' : n >= 91 && n < 94 ? '待回执' : '成功';
    return {
      id: t.id + '-' + k, order: t.id, item, due, platform: k === 1 ? '运输监管平台' : '固废管理平台',
      owner: ['陈敏', '李晨'][k % 2],
      attempts: n >= 88 && n < 91 ? [] : Array.from({ length: n === 94 ? 3 : 1 }, (_, j) => ({
        status, at: due - (8 - 3 * j) * minute,
        reason: status === '失败' ? k === 1 ? '轨迹时间段不完整' : '接收单位代码不匹配' : '',
      })),
    };
  }));
  return { trips, receipts };
}
