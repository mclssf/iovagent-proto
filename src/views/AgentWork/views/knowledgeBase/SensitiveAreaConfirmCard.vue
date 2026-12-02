<script lang="ts" setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';

import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

import { formatRadius, mockReverseGeocode } from './mockData';
import type { AreaType } from './mockData';
import { BASE_MAP_OPTIONS, applyBaseMapStyle } from './mapShared';
import type { BaseMapStyle } from './mapShared';
import type { SensitiveAreaDraft } from '../../interface';

const props = defineProps<{
  draft: SensitiveAreaDraft;
  /** 嵌入批量卡时隐藏自身头部，避免标题重复 */
  compact?: boolean;
}>();

const emit = defineEmits<{
  confirm: [
    payload: {
      name: string;
      lat: number;
      lng: number;
      radiusM: number;
      areaType: AreaType;
      stayThresholdMin: number;
      remark: string;
    },
  ];
  cancel: [];
}>();

// 类型选项统一从 mockData 取（轨迹丢失窝点已下线）
const RADIUS_PRESETS = [200, 300, 500, 1000, 1500, 2000];

const name = ref(props.draft.name);
const lat = ref(props.draft.lat);
const lng = ref(props.draft.lng);
const radiusM = ref(props.draft.radiusM);
const areaType = ref<AreaType>(props.draft.areaType);
const remark = ref(props.draft.remark);
const stayThresholdMin = ref(props.draft.stayThresholdMin);

const readOnly = computed(() => props.draft.resolveState !== 'pending');
const geo = computed(() => mockReverseGeocode(lat.value, lng.value, name.value));
const canConfirm = computed(() => !readOnly.value && !!name.value.trim());

/** 底图样式：标准图 / 卫星图（与知识库地图同一套切换逻辑） */
const baseStyle = ref<BaseMapStyle>('standard');

function switchBaseStyle(style: BaseMapStyle) {
  if (baseStyle.value === style) return;
  baseStyle.value = style;
  if (map) {
    applyBaseMapStyle(map, style);
    setTimeout(() => map?.invalidateSize(), 60);
  }
}

const mapRef = ref<HTMLDivElement | null>(null);
let map: L.Map | null = null;
let marker: L.CircleMarker | null = null;
let circle: L.Circle | null = null;

function drawMap() {
  if (!map) return;
  if (marker) map.removeLayer(marker);
  if (circle) map.removeLayer(circle);
  marker = L.circleMarker([lat.value, lng.value], {
    radius: 7,
    color: '#ffffff',
    fillColor: '#dc2626',
    fillOpacity: 1,
    weight: 2,
  }).addTo(map);
  circle = L.circle([lat.value, lng.value], {
    radius: radiusM.value,
    color: '#dc2626',
    weight: 1.5,
    dashArray: '6 5',
    fillColor: '#dc2626',
    fillOpacity: 0.08,
  }).addTo(map);
}

function fitMap() {
  if (!map) return;
  const bounds = circle?.getBounds();
  if (bounds && bounds.isValid()) {
    map.fitBounds(bounds.pad(0.35), { animate: false });
  } else {
    map.setView([lat.value, lng.value], 13, { animate: false });
  }
}

function initMap() {
  if (!mapRef.value || map) return;
  map = L.map(mapRef.value, {
    center: [lat.value, lng.value],
    zoom: 13,
    zoomControl: false,
    attributionControl: false,
    scrollWheelZoom: false,
    dragging: true,
  });
  applyBaseMapStyle(map, baseStyle.value);
  L.control.zoom({ position: 'bottomright' }).addTo(map);

  if (!readOnly.value) {
    map.on('click', (event: L.LeafletMouseEvent) => {
      lat.value = Number(event.latlng.lat.toFixed(6));
      lng.value = Number(event.latlng.lng.toFixed(6));
      drawMap();
    });
  }

  drawMap();
  fitMap();
}

function destroyMap() {
  marker = null;
  circle = null;
  map?.remove();
  map = null;
}

onMounted(() => {
  nextTick(() => {
    initMap();
    setTimeout(() => map?.invalidateSize(), 80);
  });
});

onBeforeUnmount(() => destroyMap());

watch([lat, lng], () => drawMap());
watch(radiusM, () => {
  drawMap();
  fitMap();
});

function applyRadius(value: number) {
  if (readOnly.value) return;
  radiusM.value = value;
}

function handleConfirm() {
  if (!canConfirm.value) return;
  emit('confirm', {
    name: name.value.trim(),
    lat: lat.value,
    lng: lng.value,
    radiusM: radiusM.value,
    areaType: areaType.value,
    stayThresholdMin: stayThresholdMin.value,
    remark: remark.value.trim(),
  });
}
</script>

<template>
  <div class="overflow-hidden rounded-lg border border-[#deded9] bg-white">
    <!-- 卡片头 -->
    <div v-if="!compact" class="flex items-center justify-between gap-2 border-b border-[#ededea] bg-[#f7f7f5] px-3 py-2">
      <div class="flex min-w-0 items-center gap-2">
        <span class="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-red-50 text-red-600">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM12 2v2M12 20v2M2 12h2M20 12h2" />
          </svg>
        </span>
        <p class="truncate text-xs font-semibold text-slate-900">敏感区域确认</p>
      </div>
      <span
        class="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold"
        :class="
          draft.resolveState === 'confirmed'
            ? 'bg-emerald-50 text-emerald-700'
            : draft.resolveState === 'cancelled'
              ? 'bg-slate-100 text-slate-500'
              : 'bg-amber-50 text-amber-700'
        "
      >
        {{ draft.resolveState === 'confirmed' ? '已入库' : draft.resolveState === 'cancelled' ? '已取消' : '待确认' }}
      </span>
    </div>

    <!-- 地图 -->
    <div class="relative h-[200px] w-full border-b border-[#ededea] bg-[#f3f3ef]">
      <div ref="mapRef" class="absolute inset-0"></div>
      <p v-if="!readOnly" class="pointer-events-none absolute left-2 top-2 z-[500] max-w-[62%] rounded bg-white/85 px-2 py-1 text-[10px] leading-4 text-slate-600 shadow-sm backdrop-blur">
        点击地图可微调点位 · 红圈为敏感半径
      </p>
      <!-- 底图切换：标准图 / 卫星图 -->
      <div class="absolute right-2 top-2 z-[500] flex items-center gap-0.5 rounded-md border border-white/70 bg-white/90 p-0.5 shadow-sm backdrop-blur">
        <button
          v-for="option in BASE_MAP_OPTIONS"
          :key="option.id"
          type="button"
          class="rounded px-1.5 py-0.5 text-[10px] font-medium transition"
          :class="baseStyle === option.id ? 'bg-slate-900 text-white' : 'text-slate-500 hover:text-slate-800'"
          @click="switchBaseStyle(option.id)"
        >
          {{ option.label }}
        </button>
      </div>
    </div>

    <!-- 表单 -->
    <div class="space-y-2.5 px-3 py-3" :class="readOnly ? 'opacity-70' : ''">
      <div>
        <label class="mb-1 block text-[11px] font-medium text-slate-500">地点名称</label>
        <input
          v-model="name"
          type="text"
          :disabled="readOnly"
          class="h-8 w-full rounded border border-[#deded9] bg-[#fbfbfa] px-2.5 text-xs text-slate-900 outline-none placeholder:text-slate-400 focus:border-blue-400 focus:ring-2 focus:ring-blue-100 disabled:cursor-not-allowed"
          placeholder="例如：甘肃省酒泉市玉门市赤金镇"
        />
      </div>

      <div class="grid grid-cols-2 gap-2.5">
        <div>
          <label class="mb-1 block text-[11px] font-medium text-slate-500">经度</label>
          <input
            v-model.number="lng"
            type="number"
            step="0.000001"
            :disabled="readOnly"
            class="h-8 w-full rounded border border-[#deded9] bg-[#fbfbfa] px-2.5 font-mono text-xs text-slate-900 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100 disabled:cursor-not-allowed"
          />
        </div>
        <div>
          <label class="mb-1 block text-[11px] font-medium text-slate-500">纬度</label>
          <input
            v-model.number="lat"
            type="number"
            step="0.000001"
            :disabled="readOnly"
            class="h-8 w-full rounded border border-[#deded9] bg-[#fbfbfa] px-2.5 font-mono text-xs text-slate-900 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100 disabled:cursor-not-allowed"
          />
        </div>
      </div>

      <div>
        <label class="mb-1 block text-[11px] font-medium text-slate-500">
          敏感半径（米）
          <span class="ml-1 text-slate-400">当前 {{ formatRadius(radiusM) }}</span>
        </label>
        <div class="flex items-center gap-1.5">
          <input
            v-model.number="radiusM"
            type="number"
            min="50"
            max="20000"
            step="50"
            :disabled="readOnly"
            class="h-8 w-[92px] shrink-0 rounded border border-[#deded9] bg-[#fbfbfa] px-2.5 text-xs text-slate-900 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100 disabled:cursor-not-allowed"
          />
          <div class="flex flex-wrap gap-1">
            <button
              v-for="preset in RADIUS_PRESETS"
              :key="preset"
              type="button"
              :disabled="readOnly"
              class="rounded border px-1.5 py-0.5 text-[10px] transition disabled:cursor-not-allowed"
              :class="radiusM === preset ? 'border-blue-300 bg-blue-50 text-blue-700' : 'border-[#e3e3df] bg-white text-slate-500 hover:text-slate-800'"
              @click="applyRadius(preset)"
            >
              {{ formatRadius(preset) }}
            </button>
          </div>
        </div>
      </div>

      <div>
        <label class="mb-1 block text-[11px] font-medium text-slate-500">停留阈值（分钟，0 = 不适用）</label>
        <div class="flex items-center gap-2">
          <input
            v-model.number="stayThresholdMin"
            type="number"
            min="0"
            max="600"
            step="5"
            :disabled="readOnly"
            class="h-8 w-[120px] shrink-0 rounded border border-[#deded9] bg-[#fbfbfa] px-2.5 text-xs text-slate-900 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100 disabled:cursor-not-allowed"
          />
          <span class="text-[10px] leading-4 text-slate-400">
            <template v-if="stayThresholdMin">区域内停留 ≥ {{ stayThresholdMin }} 分钟触发</template>
            <template v-else>按轨迹中断判定，不设停留时长</template>
          </span>
        </div>
      </div>

      <div>
        <label class="mb-1 block text-[11px] font-medium text-slate-500">备注</label>
        <input
          v-model="remark"
          type="text"
          :disabled="readOnly"
          class="h-8 w-full rounded border border-[#deded9] bg-[#fbfbfa] px-2.5 text-xs text-slate-900 outline-none placeholder:text-slate-400 focus:border-blue-400 focus:ring-2 focus:ring-blue-100 disabled:cursor-not-allowed"
          placeholder="如：重点区域 / 30 天内 5 辆车 12 次异常停靠"
        />
      </div>

      <div class="rounded bg-[#f7f7f5] px-2.5 py-2 text-[11px] leading-5 text-slate-500">
        <div>所属区域：{{ geo.region }}</div>
        <div>逆地理地址：{{ geo.address }}</div>
      </div>
    </div>

    <!-- 操作 -->
    <div v-if="!readOnly" class="flex items-center justify-between gap-2 border-t border-[#ededea] bg-[#fbfbfa] px-3 py-2.5">
      <span class="text-[11px] text-slate-400">{{ compact ? '确认后写入知识库' : '入库后来源标记为「人工发现」' }}</span>
      <div class="flex shrink-0 items-center gap-2">
        <button
          type="button"
          class="h-8 rounded border border-[#deded9] bg-white px-3 text-xs font-medium text-slate-600 transition hover:bg-[#f0f0ed] hover:text-slate-900"
          @click="emit('cancel')"
        >
          取消
        </button>
        <button
          type="button"
          class="h-8 rounded bg-slate-900 px-3.5 text-xs font-medium text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-300"
          :disabled="!canConfirm"
          @click="handleConfirm"
        >
          确认入库
        </button>
      </div>
    </div>
    <div v-else class="border-t border-[#ededea] bg-[#fbfbfa] px-3 py-2.5">
      <p class="text-[11px]" :class="draft.resolveState === 'confirmed' ? 'text-emerald-700' : 'text-slate-400'">
        {{ draft.resolveState === 'confirmed' ? '✓ 已写入知识库敏感区域，可继续对话查询或录入下一个点位' : '已取消，未写入知识库' }}
      </p>
    </div>
  </div>
</template>
