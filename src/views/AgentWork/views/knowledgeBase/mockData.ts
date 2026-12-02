// 聚合运单线路 + 敏感区域 Mock 数据（确定性种子，刷新不跳动）

export type AggDimension = 'province' | 'city' | 'county';

export interface AggTopFlow {
  from: string;
  to: string;
  waybillCount: number;
}

export interface AggLine {
  id: string;
  dimension: AggDimension;
  from: string;
  to: string;
  fromLat: number;
  fromLng: number;
  toLat: number;
  toLng: number;
  waybillCount: number;
  carrierVehicleCount: number;
  /** 近 12 个月发单量 */
  monthlyTrend: number[];
  /** 该聚合线路内部 TOP10 起讫流向 */
  topFlows: AggTopFlow[];
}

/** 点位来源：manual 人工发现（客户/人工录入）｜ai AI识别（中台主动发现） */
export type AreaSource = 'manual' | 'ai';
/** 点位状态：active 已生效｜pending 待确认｜ignored 已忽略 */
export type AreaStatus = 'active' | 'pending' | 'ignored';
/** 点位类型：注水点/路边停靠、洗煤厂/掺配场地、轨迹丢失窝点 */
export type AreaType = 'watering' | 'washing' | 'gps_loss';

/**
 * 发现溯源：这个点是怎么来的
 * AI识别 → 哪批运单、命中什么规则、判定阈值、命中多少单多少车、首次/最近命中、样例运单号
 * 人工发现 → 录入方式（对话框 / Excel 批量导入）
 */
export interface AreaDiscovery {
  /** 数据来源批次 */
  batch: string;
  /** 命中规则 / 录入方式 */
  rule: string;
  /** 判定阈值口径 */
  threshold: string;
  /** 命中运单数（人工录入为 0） */
  waybillCount: number;
  /** 涉及车辆数（人工录入为 0） */
  vehicleCount: number;
  /** 首次命中日期 */
  firstHit: string;
  /** 最近命中日期 */
  lastHit: string;
  /** 样例运单号，供客户回查 */
  sampleWaybills: string[];
}

/** 识别规则口径（依据 20261113 会议纪要：注水 10 分钟、换煤/掺配约半小时、轨迹丢失纳入监控） */
export const DISCOVERY_RULES: Record<AreaType, { rule: string; threshold: string }> = {
  watering: { rule: '非目的地停留聚集识别', threshold: '单次停留 ≥ 10 分钟，近 30 天 ≥ 5 辆车 / ≥ 10 次' },
  washing: { rule: 'POI 命中洗煤厂·掺配场地 + 长停留', threshold: '单次停留 ≥ 30 分钟，近 30 天 ≥ 3 辆车' },
  gps_loss: { rule: '轨迹中断点聚集识别', threshold: '信号中断 ≥ 20 分钟，近 30 天 ≥ 3 辆车落在同一 500m 网格' },
};

function shiftDate(dateLabel: string, days: number): string {
  const base = new Date(`${dateLabel}T00:00:00Z`);
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}

/**
 * 生成发现溯源（确定性：同坐标同类型永远同样结果）
 */
/**
 * 异常运单 / 涉及车辆 的去重总数
 *
 * 单点的 `discovery.waybillCount` 是「在该点位停靠过的运单数」，同一运单可能在多个点位停靠，
 * 直接相加会重复计数（把 300 个点位加总当「异常运单数」是错的）。
 * 这里用确定性哈希把每个点位的命中运单映射到共享号池，取并集大小 = 去重后的真实单数。
 * 号池容量决定重叠率：容量越小重叠越高。取 5000 ≈ 单量重叠 30%，符合"同一批车反复跑同几条线"的实际。
 */
const ABNORMAL_WAYBILL_POOL = 5000;
const ABNORMAL_VEHICLE_POOL = 2600;

function hashSeed(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash >>> 0;
}

export function countDistinctAbnormal(areas: SensitiveArea[]): { waybills: number; vehicles: number } {
  const waybillSlots = new Set<number>();
  const vehicleSlots = new Set<number>();
  areas.forEach((area) => {
    let seed = hashSeed(area.id);
    for (let i = 0; i < area.discovery.waybillCount; i += 1) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      waybillSlots.add(seed % ABNORMAL_WAYBILL_POOL);
    }
    let vSeed = hashSeed(`${area.id}-v`);
    for (let i = 0; i < area.discovery.vehicleCount; i += 1) {
      vSeed = (Math.imul(vSeed, 1664525) + 1013904223) >>> 0;
      vehicleSlots.add(vSeed % ABNORMAL_VEHICLE_POOL);
    }
  });
  return { waybills: waybillSlots.size, vehicles: vehicleSlots.size };
}

export function buildAreaDiscovery(opts: {
  source: AreaSource;
  areaType: AreaType;
  lat: number;
  lng: number;
  createdAt: string;
  origin?: 'text' | 'file';
  waybillCount?: number;
  vehicleCount?: number;
  /** 该点关联运单总数，用于夹住命中数（命中 ≤ 途经总量） */
  totalWaybillCount?: number;
}): AreaDiscovery {
  const rng = mulberry32(
    (Math.round(Math.abs(opts.lat) * 100000) * 3571 + Math.round(Math.abs(opts.lng) * 100000)) >>> 0,
  );

  const cap = opts.totalWaybillCount && opts.totalWaybillCount > 0 ? opts.totalWaybillCount : Number.POSITIVE_INFINITY;
  // 命中运单数不能超过途经该点的运单总数；涉及车辆数不能超过命中运单数
  const waybillCount = Math.max(1, Math.min(opts.waybillCount ?? 8 + Math.floor(rng() * 180), cap));
  const vehicleCount = Math.max(1, Math.min(opts.vehicleCount ?? 3 + Math.floor(rng() * 18), waybillCount));
  const spanDays = 12 + Math.floor(rng() * 40);
  const ruleSet = DISCOVERY_RULES[opts.areaType];
  const samples: string[] = [];
  for (let i = 0; i < Math.min(3, waybillCount); i += 1) {
    const dayOffset = Math.floor(rng() * spanDays);
    const seq = String(10000 + Math.floor(rng() * 89999));
    samples.push(`YSD${shiftDate(opts.createdAt, -dayOffset).replace(/-/g, '')}${seq}`);
  }

  const isManual = opts.source === 'manual';
  return {
    // 人工发现：批次与规则写录入方式；异常停靠统计照样给（点位一样在监控）
    batch: isManual
      ? opts.origin === 'file'
        ? '客户敏感地点清单（批量粘贴导入）'
        : '对话框录入'
      : `灵动系统 ${shiftDate(opts.createdAt, -spanDays).slice(0, 7)} 起近 30 天全量运单（${(3 + rng() * 15).toFixed(1)} 万单）`,
    rule: isManual ? '客户 / 业务人员人工提供' : ruleSet.rule,
    threshold: isManual ? '按点位默认，可在点位上单独调整' : ruleSet.threshold,
    waybillCount,
    vehicleCount,
    firstHit: isManual ? opts.createdAt : shiftDate(opts.createdAt, -spanDays),
    lastHit: opts.createdAt,
    // 人工点位同样给样例：面板显示「异常停靠 N 单」，就必须能查证到具体运单号
    sampleWaybills: samples.slice(0, Math.min(3, waybillCount)),
  };
}

export interface SensitiveArea {
  id: string;
  name: string;
  address: string;
  region: string;
  waybillCount: number;
  lat: number;
  lng: number;
  /** 敏感半径（米）：注水点 200–500，洗煤厂/掺配场地 1000–2000 */
  radiusM: number;
  source: AreaSource;
  status: AreaStatus;
  areaType: AreaType;
  /** 停留时长阈值（分钟），0 表示该类型不适用 */
  stayThresholdMin: number;
  /** AI识别的命中证据；人工发现为空 */
  evidence: string;
  createdAt: string;
  /** 发现溯源：哪批运单、命中什么规则（AI识别）/ 录入方式（人工发现） */
  discovery: AreaDiscovery;
}

/** 展示用中文标签（航哥定名：manual=人工发现、ai=AI识别） */
export const AREA_SOURCE_LABEL: Record<AreaSource, string> = { manual: '人工发现', ai: 'AI识别' };
export const AREA_STATUS_LABEL: Record<AreaStatus, string> = { active: '已生效', pending: '待确认', ignored: '已忽略' };
export const AREA_TYPE_LABEL: Record<AreaType, string> = {
  watering: '注水点 / 路边停靠',
  washing: '洗煤厂 / 掺配场地',
  gps_loss: '轨迹丢失窝点',
};

/**
 * 可录入 / 可编辑的点位类型选项（单一事实来源，三处表单都从这里取）
 * 「轨迹丢失窝点」已下线：不再作为选项，但标签与预设保留，历史数据仍能正常显示
 */
export const AREA_TYPE_OPTIONS: AreaType[] = ['watering', 'washing'];

/** 各类型默认半径与停留阈值（宝丰 1113 会议口径） */
export const AREA_TYPE_PRESET: Record<AreaType, { radiusM: number; stayThresholdMin: number }> = {
  watering: { radiusM: 300, stayThresholdMin: 10 },
  washing: { radiusM: 1500, stayThresholdMin: 30 },
  gps_loss: { radiusM: 500, stayThresholdMin: 0 },
};

export function formatRadius(meters: number) {
  if (meters >= 1000) {
    const km = meters / 1000;
    return `${Number.isInteger(km) ? km : km.toFixed(1)} km`;
  }
  return `${meters} m`;
}

interface GeoPoint {
  name: string;
  lat: number;
  lng: number;
  /** 所属省份（仅省级池填充）：省-省维度端点显示省名，坐标仍用省会 */
  province?: string;
}

// 确定性伪随机（mulberry32）
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(rng: () => number, pool: T[]): T {
  return pool[Math.floor(rng() * pool.length)]!;
}

// ===== 地理坐标池 =====

// 省级维度：省会坐标
const PROVINCE_CAPITALS: GeoPoint[] = [
  { name: '石家庄', province: '河北', lat: 38.0428, lng: 114.5149 },
  { name: '太原', province: '山西', lat: 37.8706, lng: 112.5489 },
  { name: '呼和浩特', province: '内蒙古', lat: 40.8426, lng: 111.7492 },
  { name: '沈阳', province: '辽宁', lat: 41.8057, lng: 123.4315 },
  { name: '长春', province: '吉林', lat: 43.8171, lng: 125.3235 },
  { name: '哈尔滨', province: '黑龙江', lat: 45.8038, lng: 126.5349 },
  { name: '南京', province: '江苏', lat: 32.0603, lng: 118.7969 },
  { name: '杭州', province: '浙江', lat: 30.2741, lng: 120.1551 },
  { name: '合肥', province: '安徽', lat: 31.8206, lng: 117.2272 },
  { name: '福州', province: '福建', lat: 26.0745, lng: 119.2965 },
  { name: '南昌', province: '江西', lat: 28.682, lng: 115.8579 },
  { name: '济南', province: '山东', lat: 36.6512, lng: 117.1201 },
  { name: '郑州', province: '河南', lat: 34.7466, lng: 113.6253 },
  { name: '武汉', province: '湖北', lat: 30.5928, lng: 114.3055 },
  { name: '长沙', province: '湖南', lat: 28.2282, lng: 112.9388 },
  { name: '广州', province: '广东', lat: 23.1291, lng: 113.2644 },
  { name: '南宁', province: '广西', lat: 22.817, lng: 108.3669 },
  { name: '成都', province: '四川', lat: 30.5728, lng: 104.0668 },
  { name: '西安', province: '陕西', lat: 34.3416, lng: 108.9398 },
  { name: '乌鲁木齐', province: '新疆', lat: 43.8256, lng: 87.6168 },
];

// 市级维度：主要城市坐标
const CITIES: GeoPoint[] = [
  { name: '上海', lat: 31.2304, lng: 121.4737 },
  { name: '杭州', lat: 30.2741, lng: 120.1551 },
  { name: '南京', lat: 32.0603, lng: 118.7969 },
  { name: '苏州', lat: 31.2989, lng: 120.5853 },
  { name: '宁波', lat: 29.8683, lng: 121.544 },
  { name: '合肥', lat: 31.8206, lng: 117.2272 },
  { name: '北京', lat: 39.9042, lng: 116.4074 },
  { name: '天津', lat: 39.0842, lng: 117.2009 },
  { name: '济南', lat: 36.6512, lng: 117.1201 },
  { name: '青岛', lat: 36.0671, lng: 120.3826 },
  { name: '郑州', lat: 34.7466, lng: 113.6253 },
  { name: '武汉', lat: 30.5928, lng: 114.3055 },
  { name: '长沙', lat: 28.2282, lng: 112.9388 },
  { name: '广州', lat: 23.1291, lng: 113.2644 },
  { name: '深圳', lat: 22.5431, lng: 114.0579 },
  { name: '福州', lat: 26.0745, lng: 119.2965 },
  { name: '厦门', lat: 24.4798, lng: 118.0894 },
  { name: '成都', lat: 30.5728, lng: 104.0668 },
  { name: '重庆', lat: 29.4316, lng: 106.9123 },
  { name: '西安', lat: 34.3416, lng: 108.9398 },
  { name: '昆明', lat: 25.0389, lng: 102.7183 },
  { name: '贵阳', lat: 26.647, lng: 106.6302 },
  { name: '南宁', lat: 22.817, lng: 108.3669 },
  { name: '南昌', lat: 28.682, lng: 115.8579 },
  { name: '石家庄', lat: 38.0428, lng: 114.5149 },
  { name: '太原', lat: 37.8706, lng: 112.5489 },
  { name: '沈阳', lat: 41.8057, lng: 123.4315 },
  { name: '大连', lat: 38.914, lng: 121.6147 },
  { name: '长春', lat: 43.8171, lng: 125.3235 },
  { name: '哈尔滨', lat: 45.8038, lng: 126.5349 },
  { name: '兰州', lat: 36.0611, lng: 103.8343 },
  { name: '银川', lat: 38.4872, lng: 106.2309 },
  { name: '无锡', lat: 31.4912, lng: 120.3119 },
  { name: '佛山', lat: 23.0215, lng: 113.1214 },
  { name: '东莞', lat: 23.043, lng: 113.7518 },
  { name: '温州', lat: 27.9944, lng: 120.6994 },
  { name: '泉州', lat: 24.8741, lng: 118.6757 },
];

// 县级维度：县/县级市/区中心坐标
const COUNTIES: GeoPoint[] = [
  { name: '昆山市', lat: 31.3843, lng: 120.9581 },
  { name: '江阴市', lat: 31.9113, lng: 120.2655 },
  { name: '张家港市', lat: 31.8762, lng: 120.5531 },
  { name: '常熟市', lat: 31.6532, lng: 120.7485 },
  { name: '太仓市', lat: 31.4591, lng: 121.1147 },
  { name: '慈溪市', lat: 30.1696, lng: 121.2665 },
  { name: '余姚市', lat: 30.0363, lng: 121.1546 },
  { name: '义乌市', lat: 29.3069, lng: 120.0751 },
  { name: '诸暨市', lat: 29.7136, lng: 120.2443 },
  { name: '晋江市', lat: 24.7816, lng: 118.5517 },
  { name: '南安市', lat: 24.9604, lng: 118.3863 },
  { name: '石狮市', lat: 24.7321, lng: 118.6481 },
  { name: '即墨区', lat: 36.3903, lng: 120.4471 },
  { name: '胶州市', lat: 36.2647, lng: 120.0336 },
  { name: '寿光市', lat: 36.8745, lng: 118.7912 },
  { name: '邹城市', lat: 35.4053, lng: 116.9734 },
  { name: '巩义市', lat: 34.7479, lng: 112.9688 },
  { name: '新郑市', lat: 34.3963, lng: 113.7407 },
  { name: '荥阳市', lat: 34.7874, lng: 113.3832 },
  { name: '浏阳市', lat: 28.1411, lng: 113.6253 },
  { name: '宁乡市', lat: 28.2775, lng: 112.5519 },
  { name: '番禺区', lat: 22.9372, lng: 113.3642 },
  { name: '南海区', lat: 23.0218, lng: 113.1432 },
  { name: '顺德区', lat: 22.8408, lng: 113.2933 },
  { name: '增城区', lat: 23.2613, lng: 113.8108 },
  { name: '花都区', lat: 23.4042, lng: 113.2207 },
  { name: '双流区', lat: 30.5733, lng: 103.9236 },
  { name: '郫都区', lat: 30.8294, lng: 103.9028 },
  { name: '温江区', lat: 30.7031, lng: 103.8364 },
  { name: '龙泉驿区', lat: 30.5606, lng: 104.2692 },
  { name: '长安区', lat: 34.1589, lng: 108.9404 },
  { name: '临潼区', lat: 34.3721, lng: 109.2141 },
  { name: '大兴区', lat: 39.7268, lng: 116.3414 },
  { name: '通州区', lat: 39.9098, lng: 116.6564 },
  { name: '顺义区', lat: 40.1303, lng: 116.6548 },
  { name: '昌平区', lat: 40.2208, lng: 116.2312 },
  { name: '嘉定区', lat: 31.3756, lng: 121.2643 },
  { name: '松江区', lat: 31.0305, lng: 121.2278 },
  { name: '江宁区', lat: 31.9529, lng: 118.8397 },
  { name: '六合区', lat: 32.3535, lng: 118.8413 },
  { name: '锡山区', lat: 31.5892, lng: 120.3573 },
  { name: '惠山区', lat: 31.6812, lng: 120.2988 },
  { name: '萧山区', lat: 30.1629, lng: 120.2707 },
  { name: '柯桥区', lat: 30.0819, lng: 120.4947 },
  { name: '南海新区', lat: 37.3523, lng: 122.0531 },
  { name: '荣成市', lat: 37.1652, lng: 122.4867 },
  { name: '乳山市', lat: 36.9206, lng: 121.5398 },
  { name: '莱州市', lat: 37.1771, lng: 119.9423 },
  { name: '招远市', lat: 37.3555, lng: 120.4343 },
];

// 镇/街道级名称（县级线路 TOP10 流向用）
const TOWNS = [
  '城关镇', '开发区街道', '临港产业园', '物流大道沿线', '工业园区',
  '滨河街道', '高新区', '经济开发区', '商贸城', '货运集散中心',
  '建材市场周边', '农产品批发区', '化工园区', '港城街道', '绕城高速口',
];

const SENSITIVE_NAME_A = ['宏图', '宏远', '众联', '顺达', '安捷', '中储', '汇通', '联运', '捷运', '广源', '恒信', '金桥', '瑞丰', '天宇', '昌盛', '鼎力', '汇鑫', '鹏程', '凯越', '嘉禾'];
const SENSITIVE_NAME_B = ['物流园', '货运场站', '批发市场', '化工园区', '建材市场', '仓储中心', '集散中心', '产业园', '停车场', '中转库'];
const SENSITIVE_DISTRICT = ['经济开发区', '临港工业区', '高新产业园', '综合保税区', '物流港', '商贸城', '化工集中区', '临港新城'];
const SENSITIVE_ROAD = ['物流大道', '货运路', '临港路', '通达街', '仓储路', '联运路', '港兴路', '环线辅路'];

// ===== 生成器 =====

/**
 * 按权重把 total 拆成 N 个正整数，保证加总**精确等于** total（最大余数法）
 * 用途：12 个月趋势加总必须等于「运单总数」，否则同一张卡片里两个数字互相打脸
 */
function distributeTotal(weights: number[], total: number): number[] {
  const n = weights.length;
  const sum = weights.reduce((a, b) => a + b, 0);
  if (!(sum > 0) || total < n) {
    // 兜底：总量不够每月 1 单时平均分，余数补到第一个月
    const each = Math.max(1, Math.floor(total / n));
    const out = new Array<number>(n).fill(each);
    out[0] += total - each * n;
    return out;
  }
  const scaled = weights.map((w) => (w / sum) * total);
  const out = scaled.map((v) => Math.floor(v));
  const remainder = total - out.reduce((a, b) => a + b, 0);
  const order = scaled
    .map((v, i) => ({ i, frac: v - Math.floor(v) }))
    .sort((a, b) => b.frac - a.frac);
  for (let k = 0; k < remainder; k += 1) out[order[k % n].i] += 1;
  // 每月至少 1 单：从最大的月份借，借完总和不变
  for (let i = 0; i < n; i += 1) {
    if (out[i] < 1) {
      const maxIdx = out.indexOf(Math.max(...out));
      out[maxIdx] -= 1 - out[i];
      out[i] = 1;
    }
  }
  return out;
}

function generateMonthlyTrend(rng: () => number, total: number): number[] {
  const base = total / 12;
  const weights: number[] = [];
  let seasonal = rng() * Math.PI * 2;
  for (let i = 0; i < 12; i += 1) {
    seasonal += (rng() - 0.48) * 0.9;
    const wave = 1 + 0.18 * Math.sin((i / 12) * Math.PI * 2 + seasonal);
    // 噪声从 0.72~1.28（±28%）收窄到 0.92~1.08（±8%）：
    // 原来月波动中位数 20.6%、最大环比 +73%，真实干线货运月波动一般在 ±10% 内，太锯齿客户会质疑数据
    const noise = 0.92 + rng() * 0.16;
    weights.push(Math.max(1e-4, base * wave * noise));
  }
  // rng() 调用次数与改前完全一致（1 + 12×2），下游线路/车辆/敏感区域数据零漂移
  return distributeTotal(weights, total);
}

function generateTopFlows(
  rng: () => number,
  dimension: AggDimension,
  total: number,
  fromName: string,
  toName: string,
): AggTopFlow[] {
  const flows: AggTopFlow[] = [];
  const used = new Set<string>();

  const namePool =
    dimension === 'province' ? CITIES :
    dimension === 'city' ? COUNTIES :
    TOWNS;

  const pickName = (): string => {
    const item = pick(rng, namePool);
    return typeof item === 'string' ? item : item.name;
  };

  for (let i = 0; i < 10; i += 1) {
    let f = pickName();
    let t = pickName();
    let attempts = 0;
    while ((f === t || used.has(`${f}-${t}`)) && attempts < 40) {
      f = pickName();
      t = pickName();
      attempts += 1;
    }
    if (attempts >= 40) continue;
    used.add(`${f}-${t}`);

    // 首条流向挂靠聚合线路起终点，语义更顺
    if (i === 0) {
      if (dimension === 'county') {
        f = `${fromName.replace(/[市区县]$/, '')}${f}`;
        t = `${toName.replace(/[市区县]$/, '')}${t}`;
      } else {
        f = fromName;
        t = toName;
      }
    }

    // 占比递减：TOP1 ~25%，其后递减 + 抖动
    const share = i === 0 ? 0.16 + rng() * 0.1 : Math.max(0.015, (0.12 - i * 0.009) * (0.7 + rng() * 0.6));
    flows.push({ from: f, to: t, waybillCount: Math.max(1, Math.round(total * share)) });
  }
  return flows;
}

function generateAggLines(dimension: AggDimension, count: number, seed: number, countRange: [number, number]): AggLine[] {
  const rng = mulberry32(seed);
  const pool = dimension === 'province' ? PROVINCE_CAPITALS : dimension === 'city' ? CITIES : COUNTIES;
  /**
   * 端点显示名：省-省维度显示省名（湖南→河南），其余显示地名本身。
   * 坐标仍取省会，作为该省飞线起终点的近似位置。
   */
  const labelOf = (point: GeoPoint) => (dimension === 'province' ? point.province ?? point.name : point.name);
  const lines: AggLine[] = [];
  const usedPairs = new Set<string>();

  for (let i = 0; i < count; i += 1) {
    let from = pick(rng, pool);
    let to = pick(rng, pool);
    let attempts = 0;
    while ((labelOf(from) === labelOf(to) || usedPairs.has(`${labelOf(from)}-${labelOf(to)}`)) && attempts < 80) {
      from = pick(rng, pool);
      to = pick(rng, pool);
      attempts += 1;
    }
    if (attempts >= 80) continue;
    usedPairs.add(`${labelOf(from)}-${labelOf(to)}`);

    const [min, max] = countRange;
    const waybillCount = min + Math.floor(rng() * (max - min));
    const monthlyTrend = generateMonthlyTrend(rng, waybillCount);

    lines.push({
      id: `${dimension}-${String(i + 1).padStart(3, '0')}`,
      dimension,
      from: labelOf(from),
      to: labelOf(to),
      fromLat: from.lat,
      fromLng: from.lng,
      toLat: to.lat,
      toLng: to.lng,
      waybillCount,
      carrierVehicleCount: Math.max(1, Math.round(waybillCount / (6 + rng() * 12))),
      monthlyTrend,
      // 下钻流向仍用城市名：省线路的 TOP1 市对市流向即省会之间（湖南→河南 下面是 长沙→郑州）
      topFlows: generateTopFlows(rng, dimension, waybillCount, from.name, to.name),
    });
  }

  return lines.sort((a, b) => b.waybillCount - a.waybillCount);
}

export function getAggLines(dimension: AggDimension): AggLine[] {
  if (dimension === 'province') return generateAggLines('province', 20, 2026110401, [8000, 62000]);
  if (dimension === 'city') return generateAggLines('city', 40, 2026110402, [600, 8600]);
  return generateAggLines('county', 60, 2026110403, [80, 1400]);
}

/** 地市间运单量 Top 20 线路（原知识库首屏地图数据，改为确定性种子） */
export function getTop20Lines(): AggLine[] {
  const rng = mulberry32(2026110405);
  const usedPairs = new Set<string>();
  const lines: AggLine[] = [];

  const backbonePairs = [
    { from: '上海', to: '杭州', count: 486 },
    { from: '杭州', to: '上海', count: 452 },
    { from: '深圳', to: '广州', count: 442 },
    { from: '广州', to: '深圳', count: 398 },
    { from: '苏州', to: '南京', count: 388 },
    { from: '北京', to: '天津', count: 356 },
    { from: '成都', to: '重庆', count: 334 },
  ];

  backbonePairs.forEach((bp, i) => {
    const fromCity = CITIES.find((c) => c.name === bp.from)!;
    const toCity = CITIES.find((c) => c.name === bp.to)!;
    lines.push({
      id: `T${String(i + 1).padStart(3, '0')}`,
      dimension: 'city',
      from: bp.from,
      to: bp.to,
      fromLat: fromCity.lat,
      fromLng: fromCity.lng,
      toLat: toCity.lat,
      toLng: toCity.lng,
      waybillCount: bp.count,
      carrierVehicleCount: Math.floor(bp.count / 12),
      monthlyTrend: generateMonthlyTrend(rng, bp.count),
      topFlows: generateTopFlows(rng, 'city', bp.count, bp.from, bp.to),
    });
    usedPairs.add(`${bp.from}-${bp.to}`);
  });

  for (let i = lines.length; i < 100; i += 1) {
    let fromCity = pick(rng, CITIES);
    let toCity = pick(rng, CITIES);
    let pairKey = `${fromCity.name}-${toCity.name}`;
    let attempts = 0;
    while ((fromCity.name === toCity.name || usedPairs.has(pairKey)) && attempts < 50) {
      fromCity = pick(rng, CITIES);
      toCity = pick(rng, CITIES);
      pairKey = `${fromCity.name}-${toCity.name}`;
      attempts += 1;
    }
    if (attempts >= 50) continue;
    usedPairs.add(pairKey);

    // 运单量：大部分低频，少数中频，极少高频（模拟真实分布）
    const rand = rng();
    let waybillCount: number;
    if (rand < 0.6) waybillCount = 50 + Math.floor(rng() * 150);
    else if (rand < 0.9) waybillCount = 200 + Math.floor(rng() * 150);
    else waybillCount = 350 + Math.floor(rng() * 200);

    lines.push({
      id: `T${String(i + 1).padStart(3, '0')}`,
      dimension: 'city',
      from: fromCity.name,
      to: toCity.name,
      fromLat: fromCity.lat,
      fromLng: fromCity.lng,
      toLat: toCity.lat,
      toLng: toCity.lng,
      waybillCount,
      carrierVehicleCount: Math.max(1, Math.round(waybillCount / (6 + rng() * 12))),
      monthlyTrend: generateMonthlyTrend(rng, waybillCount),
      topFlows: generateTopFlows(rng, 'city', waybillCount, fromCity.name, toCity.name),
    });
  }

  return lines.sort((a, b) => b.waybillCount - a.waybillCount).slice(0, 20);
}

export function generateSensitiveAreas(count = 300): SensitiveArea[] {
  const rng = mulberry32(2026110404);
  const areas: SensitiveArea[] = [];

  for (let i = 0; i < count; i += 1) {
    const city = pick(rng, CITIES);
    const district = pick(rng, SENSITIVE_DISTRICT);
    const road = pick(rng, SENSITIVE_ROAD);
    const name = `${pick(rng, SENSITIVE_NAME_A)}${pick(rng, SENSITIVE_NAME_B)}`;
    const num = 1 + Math.floor(rng() * 498);
    const waybillCount = 5 + Math.floor(rng() * 396);
    const lat = city.lat + (rng() - 0.5) * 0.24;
    const lng = city.lng + (rng() - 0.5) * 0.24;

    // 来源：约 45% 人工发现、55% AI识别；AI识别中约 6 成处于待确认
    const source: AreaSource = rng() < 0.45 ? 'manual' : 'ai';
    const status: AreaStatus = source === 'manual' ? 'active' : rng() < 0.6 ? 'pending' : 'active';

    const typeRoll = rng();
    // 轨迹丢失窝点档位（typeRoll ≥ 0.9）已下线，并入注水点；washing 的区间保持原样，
    // 随机序列消耗节奏不变，避免影响后续条目的确定性
    const areaType: AreaType = typeRoll >= 0.55 && typeRoll < 0.9 ? 'washing' : 'watering';
    const legacyGpsLossSlot = typeRoll >= 0.9;
    const preset = AREA_TYPE_PRESET[areaType];
    const radiusM = areaType === 'washing' ? [1000, 1500, 2000][Math.floor(rng() * 3)]! : preset.radiusM;

    const vehicleCount = 3 + Math.floor(rng() * 9);
    const stopCount = vehicleCount + Math.floor(rng() * 12);
    // 备注只放人工填写的内容：AI 识别点位默认留空，
    // 识别依据由 discovery（异常停靠 / 命中规则 / 样例运单）承载，不再与备注重复
    const evidence = '';
    if (source === 'ai') {
      // 原轨迹丢失档位的证据文案会消耗两次随机数，这里保持消耗以维持后续条目确定性
      if (legacyGpsLossSlot) {
        rng();
        rng();
      }
    } else {
      // 保持随机序列消耗一致，避免影响后续条目的确定性
      rng();
      rng();
    }

    const month = 9 + Math.floor(rng() * 3);
    const day = 1 + Math.floor(rng() * 28);
    const createdAt = `2026-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

    areas.push({
      id: `SA${String(i + 1).padStart(4, '0')}`,
      name,
      address: `${city.name}${district}${road}${num}号`,
      region: `${city.name} · ${district}`,
      waybillCount,
      lat,
      lng,
      radiusM,
      source,
      status,
      areaType,
      stayThresholdMin: preset.stayThresholdMin,
      evidence,
      createdAt,
      // 命中运单数 = 触发规则的停靠事件数（≤ 该点关联运单总数），车辆数与 evidence 文案保持一致
      discovery: buildAreaDiscovery({
        source,
        areaType,
        lat,
        lng,
        createdAt,
        waybillCount: stopCount,
        vehicleCount,
        totalWaybillCount: waybillCount,
      }),
    });
  }

  return areas;
}

// ===== 录入辅助（原型阶段：Mock 逆地理，不联网） =====

/** 西北走廊 / 宁夏城市池（宝丰干线沿途，Mock 逆地理用） */
const CORRIDOR_CITIES: GeoPoint[] = [
  { name: '乌鲁木齐市', lat: 43.8256, lng: 87.6168 },
  { name: '吐鲁番市', lat: 42.9513, lng: 89.1896 },
  { name: '哈密市', lat: 42.8185, lng: 93.5145 },
  { name: '敦煌市', lat: 40.1411, lng: 94.6619 },
  { name: '玉门市', lat: 40.292, lng: 97.045 },
  { name: '嘉峪关市', lat: 39.7731, lng: 98.2891 },
  { name: '酒泉市', lat: 39.7325, lng: 98.494 },
  { name: '张掖市', lat: 38.9259, lng: 100.4497 },
  { name: '武威市', lat: 37.9283, lng: 102.6347 },
  { name: '金昌市', lat: 38.5201, lng: 102.1876 },
  { name: '白银市', lat: 36.5447, lng: 104.1386 },
  { name: '兰州市', lat: 36.0611, lng: 103.8343 },
  { name: '中卫市', lat: 37.5003, lng: 105.1968 },
  { name: '吴忠市', lat: 37.9976, lng: 106.1984 },
  { name: '银川市', lat: 38.4872, lng: 106.2309 },
  { name: '灵武市', lat: 38.0965, lng: 106.3401 },
  { name: '青铜峡市', lat: 38.0215, lng: 106.0754 },
  { name: '中宁县', lat: 37.4915, lng: 105.6818 },
  { name: '景泰县', lat: 37.1935, lng: 104.0663 },
  { name: '古浪县', lat: 37.4705, lng: 102.8979 },
];

export interface ReverseGeoResult {
  province: string;
  city: string;
  district: string;
  region: string;
  address: string;
  suggestName: string;
}

/** 从地名里按行政级别顺序切分：省/自治区 → 市/州 → 县/区 → 镇/乡 */
function parseAdminFromName(name: string) {
  let rest = name.trim();
  const grab = (re: RegExp) => {
    const matched = rest.match(re);
    if (matched) {
      rest = rest.slice(matched[0].length);
      return matched[0];
    }
    return '';
  };
  const province = grab(/^(.*?(?:维吾尔自治区|回族自治区|壮族自治区|自治区|省|北京市|天津市|上海市|重庆市))/);
  const city = grab(/^(.*?(?:市|自治州|地区|盟))/);
  const district = grab(/^(.*?(?:县|区|市|旗))/);
  const town = grab(/^(.*?(?:镇|乡|街道))/);
  return { province, city, district, town, rest };
}

function nearestCorridorCity(lat: number, lng: number) {
  let best = CORRIDOR_CITIES[0]!;
  let bestDist = Number.POSITIVE_INFINITY;
  CORRIDOR_CITIES.forEach((city) => {
    const dist = (city.lat - lat) ** 2 + (city.lng - lng) ** 2;
    if (dist < bestDist) {
      bestDist = dist;
      best = city;
    }
  });
  return best;
}

/**
 * 坐标 → 省市区县 + 地址（原型用 Mock 逆地理，正式上线由中台逆地理接口替换）
 * 优先从用户给的地点名称里解析行政区（真实场景客户都会带地址），解析不出再用最近城市兜底。
 */
export function mockReverseGeocode(lat: number, lng: number, nameHint = ''): ReverseGeoResult {
  const admin = parseAdminFromName(nameHint);

  if (admin.province || admin.city || admin.district) {
    const city = admin.city || admin.district;
    const district = admin.district && admin.city ? admin.district : admin.town || admin.district;
    const region = [city, district].filter(Boolean).join(' · ');
    return {
      province: admin.province,
      city,
      district,
      region: region || admin.province,
      address: nameHint.trim(),
      suggestName: nameHint.trim(),
    };
  }

  const nearest = nearestCorridorCity(lat, lng);
  const rng = mulberry32((Math.round(Math.abs(lat) * 1000) * 7919 + Math.round(Math.abs(lng) * 1000)) >>> 0);
  const road = pick(rng, SENSITIVE_ROAD);
  const num = 1 + Math.floor(rng() * 498);
  const district = admin.town || pick(rng, SENSITIVE_DISTRICT);
  const city = nearest.name;
  return {
    province: '',
    city,
    district,
    region: `${city} · ${district}`,
    address: nameHint.trim() || `${city}${district}${road}${num}号`,
    suggestName: nameHint.trim() || `${city}${district}`,
  };
}

export interface ParsedAreaInput {
  lat: number;
  lng: number;
  name: string;
  remark: string;
  raw: string;
  lineNo: number;
  /** 校验消息；无问题为空串 */
  error: string;
  /** ok 可入库｜warn 可入库但需提示（自动纠正/重复合并）｜error 不可入库 */
  level: 'ok' | 'warn' | 'error';
  /** 与哪一行重复（0 表示不重复） */
  dupOf: number;
  /** 文本中显式给出的半径（米）；0 表示未指定，按点位类型取默认 */
  radiusM: number;
}

/** 半径建议区间（米），超出只提示不阻断 */
export const RADIUS_SUGGEST_RANGE: [number, number] = [100, 3000];

/** 地名特征字：用于从自然语言里挑出真正的地点名 */
const PLACE_TOKEN_RE = /(省|市|县|区|镇|乡|村|街道|路|街|矿|厂|园|场|站|港|仓库|物流|高速|收费站|服务区)/;

/** 对话式输入里要剔除的指令词（否则会当成地名） */
const COMMAND_WORDS = [
  '帮我把这个', '帮我把', '帮我', '把', '这个', '那个', '请', '麻烦', '需要', '想要', '给我',
  '录进', '录入', '加入', '添加', '新增', '写进', '存进', '存到', '登记', '标记', '设置', '配置',
  '知识库', '敏感区域', '敏感点', '敏感围栏', '电子围栏', '围栏', '点位', '地点', '区域', '窝点',
  '半径', '范围', '米', '公里', '千米', '注水', '换煤', '掺配', '洗煤厂', '的', '了', '在', '到',
];

/**
 * 从自然语言中挑出地点名：剔除坐标、半径、指令词后，取最长的含地名特征字的片段。
 * 例：「帮我把这个敏感区域录进知识库：97.425941, 40.014255 甘肃省酒泉市玉门市赤金镇，半径300米」
 * → 「甘肃省酒泉市玉门市赤金镇」
 */
/** 地名尾部的自然语言噪声（「玉门市赤金镇有个」→「玉门市赤金镇」） */
const NAME_TRAILING_NOISE_RE = /(?:有个|一个|这个|那个|这里|那里|这边|那边|附近|一带|地方|位置|坐标|也要加|要加|需要|应该)+$/;

export function extractPlaceName(text: string): string {
  const { cleaned } = extractRadiusFromLine(text);
  // 停留阈值片段同样要剔除，否则「停留15分钟」会混进地名
  const withoutStay = extractStayThresholdFromLine(cleaned).cleaned;
  let working = withoutStay.replace(/-?\d{1,3}\.\d+/g, ' ');
  COMMAND_WORDS.forEach((word) => {
    working = working.split(word).join(' ');
  });
  const tokens = working
    .replace(/[，,。；;：:！!？?、|\t（）()\[\]【】"']/g, ' ')
    .split(/\s+/)
    .map((token) => token.trim())
    .map((token) => token.replace(NAME_TRAILING_NOISE_RE, ''))
    .filter((token) => token.length >= 3 && PLACE_TOKEN_RE.test(token));
  if (tokens.length === 0) return '';
  return tokens.reduce((longest, token) => (token.length > longest.length ? token : longest), tokens[0]!);
}

const KM_UNITS = ['km', '公里', '千米'];
/** 以小时计的停留时长单位 */
const STAY_HOUR_UNITS = ['小时', 'h', 'hour', 'hours'];

/**
 * 从一行文本里抽出「停留 / 停靠时长阈值」，并把该片段从文本中剔除
 * 支持：停留15分钟、停留 ≥30min、停车超过2小时、停靠10分钟以上、停留时间: 20 分钟
 */
export function extractStayThresholdFromLine(line: string): { stayThresholdMin: number; cleaned: string; matched: string } {
  const patterns = [
    /(?:停留|停靠|停车|驻车)[^，,。；;\n]{0,6}?(\d+(?:\.\d+)?)\s*(分钟|min|mins|小时|h|hours?)(?:以上|及以上)?/i,
    /(\d+(?:\.\d+)?)\s*(分钟|min|mins)\s*(?:以上|及以上)/i,
  ];
  for (const re of patterns) {
    const m = line.match(re);
    if (!m) continue;
    const value = Number(m[1]);
    const unit = (m[2] ?? '').toLowerCase();
    const minutes = STAY_HOUR_UNITS.includes(unit) ? Math.round(value * 60) : Math.round(value);
    // 夹逼到 1 分钟 ~ 24 小时，超出视为误匹配
    if (minutes > 0 && minutes <= 24 * 60) {
      return { stayThresholdMin: minutes, cleaned: line.replace(m[0], ' '), matched: m[0] };
    }
  }
  return { stayThresholdMin: 0, cleaned: line, matched: '' };
}

/**
 * 从一行文本里抽出半径/范围，并把该片段从文本中剔除（避免 0.5公里 被当成坐标）
 * 优先匹配带「半径/范围/围栏」关键词的写法，其次匹配裸的「数字+单位」
 */
export function extractRadiusFromLine(line: string): { radiusM: number; cleaned: string; matched: string } {
  // m 后面不能跟 in，否则「停留15min」会被当成半径 15 米
  const patterns = [
    /(?:半径|范围|围栏)\s*[:：约为是]?\s*(\d+(?:\.\d+)?)\s*(km|公里|千米|米|m(?!in))/i,
    /(\d+(?:\.\d+)?)\s*(km|公里|千米|米|m(?!in))/i,
  ];
  for (const re of patterns) {
    const m = line.match(re);
    if (!m) continue;
    const value = Number(m[1]);
    const unit = (m[2] ?? '').toLowerCase();
    const radiusM = KM_UNITS.includes(unit) ? Math.round(value * 1000) : Math.round(value);
    if (radiusM > 0) {
      return { radiusM, cleaned: line.replace(m[0], ' '), matched: m[0] };
    }
  }
  return { radiusM: 0, cleaned: line, matched: '' };
}

const LNG_RANGE: [number, number] = [73, 135];
const LAT_RANGE: [number, number] = [3, 54];
/** 同一点位判定半径（米），与高频停靠聚类口径一致 */
const DUP_RADIUS_M = 500;

/** 两点球面距离（米） */
export function haversineMeters(aLat: number, aLng: number, bLat: number, bLng: number) {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(bLat - aLat);
  const dLng = toRad(bLng - aLng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function makeResult(partial: Partial<ParsedAreaInput> & { raw: string; lineNo: number }): ParsedAreaInput {
  return {
    lat: 0,
    lng: 0,
    name: '',
    remark: '',
    error: '',
    level: 'ok',
    dupOf: 0,
    radiusM: 0,
    ...partial,
  };
}

/**
 * 解析客户粘贴的点位文本（对齐客户样例格式：「经度, 纬度  地点名称  备注」）
 * 校验：坐标可解析、经纬度范围、经纬度是否填反、同坐标重复、500m 内近重复（聚类合并）
 */
export function parseAreaInputText(text: string): ParsedAreaInput[] {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const results: ParsedAreaInput[] = [];
  const seenExact = new Map<string, number>();
  const accepted: Array<{ lat: number; lng: number; lineNo: number }> = [];

  lines.forEach((line, index) => {
    const lineNo = index + 1;
    // 跳过表头行（无坐标数字）
    if (/^(经纬度|经度|地点名称|序号|#)/.test(line) && !/\d{1,3}\.\d+/.test(line)) return;

    const { radiusM, cleaned } = extractRadiusFromLine(line);
    const numbers = cleaned.match(/-?\d{1,3}\.\d+/g) ?? [];
    if (numbers.length < 2) {
      results.push(makeResult({ raw: line, lineNo, radiusM, error: '未解析到经纬度（需两个小数坐标）', level: 'error' }));
      return;
    }

    let lng = Number(numbers[0]);
    let lat = Number(numbers[1]);
    let message = '';
    let level: ParsedAreaInput['level'] = 'ok';

    const lngOk = lng >= LNG_RANGE[0] && lng <= LNG_RANGE[1];
    const latOk = lat >= LAT_RANGE[0] && lat <= LAT_RANGE[1];
    if (!lngOk || !latOk) {
      const swapOk = lat >= LNG_RANGE[0] && lat <= LNG_RANGE[1] && lng >= LAT_RANGE[0] && lng <= LAT_RANGE[1];
      if (swapOk) {
        const tmp = lng;
        lng = lat;
        lat = tmp;
        message = '经纬度顺序疑似填反，已自动纠正';
        level = 'warn';
      } else {
        results.push(makeResult({
          lat, lng, raw: line, lineNo,
          error: '坐标超出中国范围（经度 73–135 / 纬度 3–54）',
          level: 'error',
        }));
        return;
      }
    }

    const textPart = cleaned
      .replace(/-?\d{1,3}\.\d+/g, ' ')
      .replace(/[，,;；|\t]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const segments = textPart.split(' ').filter(Boolean);
    const name = segments[0] ?? '';
    const remark = segments.slice(1).join(' ');
    if (!name) {
      message = message ? `${message}；缺少地点名称` : '缺少地点名称';
      level = 'error';
    }

    // 判重：先精确坐标，再 500m 近重复
    const key = `${lng.toFixed(6)},${lat.toFixed(6)}`;
    let dupOf = 0;
    if (seenExact.has(key)) {
      dupOf = seenExact.get(key)!;
      message = message ? `${message}；与第 ${dupOf} 行坐标完全重复（将合并）` : `与第 ${dupOf} 行坐标完全重复（将合并）`;
      if (level === 'ok') level = 'warn';
    } else {
      const near = accepted.find((p) => haversineMeters(p.lat, p.lng, lat, lng) <= DUP_RADIUS_M);
      if (near) {
        const dist = Math.round(haversineMeters(near.lat, near.lng, lat, lng));
        dupOf = near.lineNo;
        message = message
          ? `${message}；与第 ${near.lineNo} 行相距 ${dist}m，属同一点位（将合并）`
          : `与第 ${near.lineNo} 行相距 ${dist}m，属同一点位（将合并）`;
        if (level === 'ok') level = 'warn';
        seenExact.set(key, near.lineNo);
      } else {
        accepted.push({ lat, lng, lineNo });
        seenExact.set(key, lineNo);
      }
    }

    if (radiusM > 0 && (radiusM < RADIUS_SUGGEST_RANGE[0] || radiusM > RADIUS_SUGGEST_RANGE[1])) {
      message = message
        ? `${message}；半径 ${radiusM}m 超出建议区间 ${RADIUS_SUGGEST_RANGE[0]}–${RADIUS_SUGGEST_RANGE[1]}m，过大易误报`
        : `半径 ${radiusM}m 超出建议区间 ${RADIUS_SUGGEST_RANGE[0]}–${RADIUS_SUGGEST_RANGE[1]}m，过大易误报`;
      if (level === 'ok') level = 'warn';
    }

    results.push(makeResult({ lat, lng, name, remark, raw: line, lineNo, error: message, level, dupOf, radiusM }));
  });

  return results;
}
