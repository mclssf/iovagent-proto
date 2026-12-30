import { filterOptions, normalizedReportDate } from './waybillData';
import type { ReportWaybill } from './waybillData';

const lanes = [
  { from: ['湖北省', '武汉', '楚禾食配武汉仓'], to: ['湖南省', '长沙', '星沅商贸长沙仓'], carrier: '楚川物流', prefix: '鄂A', km: 345 },
  { from: ['江苏省', '苏州', '澄屿电器苏州仓'], to: ['浙江省', '杭州', '钱岸供应链杭州仓'], carrier: '江澜运输', prefix: '苏E', km: 168 },
  { from: ['安徽省', '合肥', '皖禾物流合肥仓'], to: ['上海市', '上海', '浦桥商贸上海仓'], carrier: '江澜运输', prefix: '皖A', km: 458 },
  { from: ['河南省', '郑州', '中霖食品郑州仓'], to: ['山东省', '济南', '泉栈配送济南仓'], carrier: '豫衡货运', prefix: '豫A', km: 446 },
  { from: ['广东省', '广州', '岭帆百货广州仓'], to: ['福建省', '厦门', '鹭屿贸易厦门仓'], carrier: '岭嘉物流', prefix: '粤A', km: 652 },
  { from: ['湖北省', '武汉', '楚禾食配武汉仓'], to: ['湖北省', '宜昌', '峡湾配送宜昌仓'], carrier: '楚川物流', prefix: '鄂A', km: 322 },
];
const day = 86_400_000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

export type ReportSurface = 'template' | 'workspace' | 'embed';

// In-memory template fixtures, never written to project storage.
export function makePreviewWaybills(today: string): ReportWaybill[] {
  if (!normalizedReportDate(today) || normalizedReportDate(today) !== today) return [];
  const end = Date.parse(today);
  const rows: ReportWaybill[] = [];

  function addBatch(start: number, count: number, days: number) {
    for (let j = 0; j < count; j++) {
      const n = rows.length + 1;
      const vehicle = n % 5 === 0 ? n % 12 : (n * 43) % 181;
      const lane = lanes[vehicle % lanes.length];
      const [fromProvince, fromCity, from] = lane.from;
      const [toProvince, toCity, to] = lane.to;
      const time = start + (j % days) * day;
      const fresh = end - time <= day;
      const status = fresh ? filterOptions.status[j % filterOptions.status.length] : '已完成';
      const moving = status === '在途' || status === '已到达' || status === '已完成';
      const events = !moving ? [] : n % 13 === 0 ? ['偏航', '停车超时']
        : n % 4 === 0 ? [filterOptions.types[Math.floor(n / 4) % filterOptions.types.length]] : [];
      const km = status === '在途' ? Math.round(lane.km * (0.35 + (n % 5) / 10)) : moving ? lane.km + n % 17 : 0;
      rows.push({
        id: `WB-P${String(n).padStart(5, '0')}`,
        date: iso(time), plate: `${lane.prefix}·${String(vehicle + 1).padStart(4, '0')}`,
        carrier: lane.carrier, status, listening: status === '在途' && n % 4 !== 0,
        risk: events.length > 1 ? '高风险' : events.length ? '低风险' : '无风险',
        events, connected: vehicle % 7 !== 0, km,
        hours: km ? Math.round((km / 65 + (n % 3) * 0.4) * 10) / 10 : 0,
        home: `${fromProvince} ${fromCity}`, homeProvince: fromProvince, homeCity: fromCity,
        from, fromProvince, fromCity, to, toProvince, toCity,
        route: `${fromCity} → ${toCity}`, provinces: `${fromProvince} → ${toProvince}`,
      });
    }
  }

  addBatch(end, 45, 1);
  addBatch(end - 6 * day, 55, 6);
  return rows.sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
}
