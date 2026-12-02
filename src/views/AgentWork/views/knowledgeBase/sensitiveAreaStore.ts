// 敏感区域点位共享状态（响应式单例，非 pinia）
// 作用：对话框录入的点位与知识库页展示的点位共用同一份数据，录入后立即可见
import { computed, reactive } from 'vue';

import { AREA_TYPE_PRESET, DISCOVERY_RULES, buildAreaDiscovery, generateSensitiveAreas, mockReverseGeocode } from './mockData';
import type { AreaSource, AreaStatus, AreaType, SensitiveArea } from './mockData';

const SEED_COUNT = 300;

export const sensitiveAreaState = reactive({
  areas: generateSensitiveAreas(SEED_COUNT) as SensitiveArea[],
  seq: 0,
});

/** AI识别且待确认的点位（确认流的操作对象） */
export const pendingAiAreas = computed(() =>
  sensitiveAreaState.areas.filter((area) => area.source === 'ai' && area.status === 'pending'),
);

export const areaSourceCount = computed(() => ({
  manual: sensitiveAreaState.areas.filter((a) => a.source === 'manual' && a.status !== 'ignored').length,
  ai: sensitiveAreaState.areas.filter((a) => a.source === 'ai' && a.status !== 'ignored').length,
  pending: pendingAiAreas.value.length,
}));

export interface NewAreaInput {
  name: string;
  lat: number;
  lng: number;
  radiusM?: number;
  areaType?: AreaType;
  /** 停留阈值（分钟），0 = 不适用；不传则按类型默认 */
  stayThresholdMin?: number;
  /** 录入来源：text 对话框 / file Excel·CSV 附件（写入发现溯源） */
  origin?: 'text' | 'file';
  remark?: string;
  source?: AreaSource;
  status?: AreaStatus;
  waybillCount?: number;
  evidence?: string;
}

function todayLabel() {
  const now = new Date();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${mm}-${dd}`;
}

function nextId() {
  sensitiveAreaState.seq += 1;
  return `SA${String(SEED_COUNT + sensitiveAreaState.seq).padStart(4, '0')}`;
}

/** 坐标近似相等（约 0.1 米级）视为同一点位 */
function isSameSpot(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  return Math.abs(a.lat - b.lat) < 1e-6 && Math.abs(a.lng - b.lng) < 1e-6;
}

export function findAreaByCoord(lat: number, lng: number) {
  return sensitiveAreaState.areas.find((area) => isSameSpot(area, { lat, lng }));
}

/** 新增或更新点位；重复坐标转更新（对齐方案第 4 节幂等口径） */
export function upsertSensitiveArea(input: NewAreaInput): { area: SensitiveArea; created: boolean } {
  const existed = findAreaByCoord(input.lat, input.lng);
  const areaType: AreaType = input.areaType ?? existed?.areaType ?? 'watering';
  const preset = AREA_TYPE_PRESET[areaType];
  const geo = mockReverseGeocode(input.lat, input.lng, input.name);

  if (existed) {
    const typeChanged = existed.areaType !== areaType;
    existed.name = input.name || existed.name;
    // 显式传半径优先；未传但类型变了，半径跟随新类型默认值（避免洗煤厂挂着 300m 半径）
    existed.radiusM = input.radiusM ?? (typeChanged ? preset.radiusM : existed.radiusM);
    existed.areaType = areaType;
    // 显式传阈值优先；未传但类型变了才跟随新类型默认（否则会冲掉用户自定义值）
    existed.stayThresholdMin = input.stayThresholdMin ?? (typeChanged ? preset.stayThresholdMin : existed.stayThresholdMin);
    // 类型变了 → 识别规则口径跟着变（AI识别点位的溯源必须与实际类型一致）
    if (typeChanged && existed.source === 'ai') {
      existed.discovery = {
        ...existed.discovery,
        rule: DISCOVERY_RULES[areaType].rule,
        threshold: DISCOVERY_RULES[areaType].threshold,
      };
    }
    existed.region = geo.region;
    existed.address = geo.address;
    if (input.remark) existed.evidence = input.remark;
    return { area: existed, created: false };
  }

  const area: SensitiveArea = {
    id: nextId(),
    name: input.name || geo.suggestName,
    address: geo.address,
    region: geo.region,
    waybillCount: input.waybillCount ?? 0,
    lat: input.lat,
    lng: input.lng,
    radiusM: input.radiusM ?? preset.radiusM,
    source: input.source ?? 'manual',
    status: input.status ?? 'active',
    areaType,
    stayThresholdMin: input.stayThresholdMin ?? preset.stayThresholdMin,
    evidence: input.evidence ?? input.remark ?? '',
    createdAt: todayLabel(),
    discovery: buildAreaDiscovery({
      source: input.source ?? 'manual',
      areaType,
      lat: input.lat,
      lng: input.lng,
      createdAt: todayLabel(),
      origin: input.origin,
    }),
  };
  // 新录入的排最前，便于演示时立刻看到
  sensitiveAreaState.areas.unshift(area);
  return { area, created: true };
}

export function setAreaStatus(id: string, status: AreaStatus) {
  const area = sensitiveAreaState.areas.find((item) => item.id === id);
  if (area) area.status = status;
}

export function batchSetAreaStatus(ids: string[], status: AreaStatus) {
  const idSet = new Set(ids);
  sensitiveAreaState.areas.forEach((area) => {
    if (idSet.has(area.id)) area.status = status;
  });
}

/** 一键确认全部 AI识别待确认点位 */
export function confirmAllPending(): number {
  const targets = pendingAiAreas.value;
  targets.forEach((area) => {
    area.status = 'active';
  });
  return targets.length;
}

/** 一键忽略全部 AI识别待确认点位 */
export function ignoreAllPending(): number {
  const targets = pendingAiAreas.value;
  targets.forEach((area) => {
    area.status = 'ignored';
  });
  return targets.length;
}

export interface BatchUpsertResult {
  created: number;
  updated: number;
  areas: SensitiveArea[];
}

/**
 * 批量入库（一次导入十来个点位）
 * upsertSensitiveArea 内部每次都会按坐标查重，所以「与库里已有重复」和「同批次内部重复」都会被归到 updated
 */
export function upsertSensitiveAreas(inputs: NewAreaInput[]): BatchUpsertResult {
  const result: BatchUpsertResult = { created: 0, updated: 0, areas: [] };
  inputs.forEach((input) => {
    const { area, created } = upsertSensitiveArea(input);
    if (created) {
      result.created += 1;
    } else {
      result.updated += 1;
    }
    result.areas.push(area);
  });
  return result;
}

/** 可编辑字段 */
export interface AreaPatch {
  name?: string;
  lat?: number;
  lng?: number;
  radiusM?: number;
  areaType?: AreaType;
  stayThresholdMin?: number;
  /** 备注（AI 点位初始填充识别依据文案） */
  evidence?: string;
  status?: AreaStatus;
}

/** 编辑点位；改坐标时同步刷新逆地理区域与地址 */
export function updateSensitiveArea(id: string, patchData: AreaPatch): SensitiveArea | null {
  const area = sensitiveAreaState.areas.find((item) => item.id === id);
  if (!area) return null;

  const coordChanged = patchData.lat !== undefined || patchData.lng !== undefined;
  Object.assign(area, patchData);

  if (patchData.areaType) {
    // 类型变了但没显式给阈值/半径时，跟随新类型默认
    if (patchData.stayThresholdMin === undefined) area.stayThresholdMin = AREA_TYPE_PRESET[patchData.areaType].stayThresholdMin;
    if (patchData.radiusM === undefined) area.radiusM = AREA_TYPE_PRESET[patchData.areaType].radiusM;
    // AI识别点位的溯源规则口径必须与实际类型一致，否则客户按图索骥对不上
    if (area.source === 'ai') {
      area.discovery = {
        ...area.discovery,
        rule: DISCOVERY_RULES[patchData.areaType].rule,
        threshold: DISCOVERY_RULES[patchData.areaType].threshold,
      };
    }
  }
  if (coordChanged) {
    const geo = mockReverseGeocode(area.lat, area.lng, area.name);
    area.region = geo.region;
    area.address = geo.address;
  }
  return area;
}

/**
 * 彻底删除点位（从库中移除，不可恢复）
 * 与「忽略」区别：忽略是 status=ignored 仍留痕，删除是整条记录消失
 */
export function deleteSensitiveArea(id: string): boolean {
  const index = sensitiveAreaState.areas.findIndex((item) => item.id === id);
  if (index < 0) return false;
  sensitiveAreaState.areas.splice(index, 1);
  return true;
}

/** 批量彻底删除，返回实际删除条数 */
export function deleteSensitiveAreas(ids: string[]): number {
  const idSet = new Set(ids);
  const before = sensitiveAreaState.areas.length;
  for (let i = sensitiveAreaState.areas.length - 1; i >= 0; i -= 1) {
    const area = sensitiveAreaState.areas[i]!;
    if (idSet.has(area.id)) sensitiveAreaState.areas.splice(i, 1);
  }
  return before - sensitiveAreaState.areas.length;
}
