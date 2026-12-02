<script lang="ts" setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';

import { AREA_SOURCE_LABEL, formatRadius } from './mockData';
import { searchAreas, searchLines, searchPlaces } from './mapSearch';
import type { SearchHit } from './mapSearch';
import { assetMapState, requestMapFlyTo, setRouteMode, setSection } from './assetMapStore';
import { sensitiveAreaState } from './sensitiveAreaStore';

/**
 * 地图检索框：路线页只检索线路，POI 页只检索点位与地点（范围随分区收窄）
 * 检索逻辑在 mapSearch.ts（纯函数、可断言）；本组件只负责渲染与交互，
 * 选中结果直接写 assetMapState，地图与右栏列表自动联动。
 */

const query = ref('');
const open = ref(false);
const activeIndex = ref(-1);
const rootRef = ref<HTMLDivElement | null>(null);
const inputRef = ref<HTMLInputElement | null>(null);

/**
 * 检索范围随分区收窄（航哥要求两者分开）：
 * 路线页只出线路，不出地点/点位；POI 页只出点位与地点定位，不出线路
 */
const isPoiScope = computed(() => assetMapState.section === 'poi');

const lineResult = computed(() => (isPoiScope.value ? { hits: [], total: 0 } : searchLines(query.value)));
const lineHits = computed(() => lineResult.value.hits);
const lineTotal = computed(() => lineResult.value.total);
const areaHits = computed(() => (isPoiScope.value ? searchAreas(query.value, sensitiveAreaState.areas) : []));
const placeHits = computed(() => (isPoiScope.value ? searchPlaces(query.value) : []));

const hasResults = computed(() => lineHits.value.length + areaHits.value.length + placeHits.value.length > 0);

/** 键盘导航用的扁平结果集 */
const flatHits = computed<SearchHit[]>(() => [...lineHits.value, ...areaHits.value, ...placeHits.value]);

function onInput() {
  open.value = true;
  activeIndex.value = -1;
}

function clearQuery() {
  query.value = '';
  open.value = false;
  activeIndex.value = -1;
  inputRef.value?.focus();
}

function closePanel() {
  open.value = false;
  activeIndex.value = -1;
}

function hitIndex(hit: SearchHit) {
  return flatHits.value.indexOf(hit);
}

function pickHit(hit: SearchHit) {
  if (hit.kind === 'line') {
    // 先切二级分区（会清选中态），再落到维度与线路；抽屉由 selectedLineId 的 watch 自动打开
    setSection(hit.mode === 'top20' ? 'overview' : 'route');
    if (hit.mode === 'province' || hit.mode === 'city' || hit.mode === 'county') setRouteMode(hit.mode);
    else assetMapState.mode = hit.mode;
    assetMapState.selectedLineId = hit.line.id;
  } else if (hit.kind === 'area') {
    setSection('poi');
    assetMapState.selectedAreaId = hit.area.id;
    requestMapFlyTo(hit.area.lat, hit.area.lng, 12);
  } else {
    requestMapFlyTo(hit.lat, hit.lng, 10);
  }
  closePanel();
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    if (query.value) clearQuery();
    else closePanel();
    return;
  }
  if (!open.value) return;
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    const total = flatHits.value.length;
    if (total === 0) return;
    const delta = event.key === 'ArrowDown' ? 1 : -1;
    activeIndex.value = (activeIndex.value + delta + total) % total;
    return;
  }
  if (event.key === 'Enter') {
    event.preventDefault();
    const target = activeIndex.value >= 0 ? flatHits.value[activeIndex.value] : flatHits.value[0];
    if (target) pickHit(target);
  }
}

function onDocumentMousedown(event: MouseEvent) {
  if (!rootRef.value?.contains(event.target as Node)) closePanel();
}

onMounted(() => {
  document.addEventListener('mousedown', onDocumentMousedown);
});

onBeforeUnmount(() => {
  document.removeEventListener('mousedown', onDocumentMousedown);
});

function formatCount(num: number) {
  return num >= 10000 ? `${(num / 10000).toFixed(1)}万` : num.toLocaleString();
}
</script>

<template>
  <div ref="rootRef" class="relative w-full">
    <!-- 输入框 -->
    <div
      class="flex items-center gap-1.5 rounded-md border border-[#e3e3df] bg-[#fbfbfa] px-2.5 py-1.5 transition focus-within:border-blue-400 focus-within:bg-white focus-within:ring-2 focus-within:ring-blue-100"
    >
      <svg class="shrink-0 text-slate-400" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-3.5-3.5" />
      </svg>
      <input
        ref="inputRef"
        v-model="query"
        type="text"
        class="min-w-0 flex-1 bg-transparent text-[12px] text-slate-800 outline-none placeholder:text-slate-400"
        :placeholder="isPoiScope ? '检索敏感点位，如 恒信产业园 / 广州' : '检索路线，如 长沙到郑州 / 河南'"
        @input="onInput"
        @focus="open = true"
        @keydown="onKeydown"
      />
      <button
        v-if="query"
        type="button"
        class="flex h-4 w-4 shrink-0 items-center justify-center rounded text-slate-400 transition hover:bg-[#f0f0ed] hover:text-slate-700"
        aria-label="清空检索"
        @click="clearQuery"
      >
        <svg width="10" height="10" viewBox="0 0 14 14" fill="none"><path d="M1 1l12 12M13 1L1 13" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" /></svg>
      </button>
    </div>

    <!-- 结果面板 -->
    <div
      v-if="open && query.trim()"
      class="absolute left-0 right-0 top-[calc(100%+4px)] z-[540] max-h-[380px] overflow-y-auto rounded-md border border-[#e3e3df] bg-white py-1 shadow-[0_12px_32px_rgba(15,23,42,0.16)]"
    >
      <template v-if="hasResults">
        <!-- 路线 -->
        <template v-if="lineHits.length > 0">
          <p class="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            路线 · 匹配 {{ lineTotal }} 条<template v-if="lineTotal > lineHits.length">，显示前 {{ lineHits.length }}</template>
          </p>
          <button
            v-for="hit in lineHits"
            :key="`line-${hit.mode}-${hit.line.id}`"
            type="button"
            class="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left transition"
            :class="hitIndex(hit) === activeIndex ? 'bg-blue-50' : 'hover:bg-[#f7f7f5]'"
            @click="pickHit(hit)"
            @mouseenter="activeIndex = hitIndex(hit)"
          >
            <span class="min-w-0 flex-1">
              <span class="block truncate text-[12px] font-medium text-slate-800">{{ hit.line.from }} → {{ hit.line.to }}</span>
              <span class="block truncate text-[10px] text-slate-400">{{ hit.dimLabel }} · {{ formatCount(hit.line.waybillCount) }} 单 · {{ formatCount(hit.line.carrierVehicleCount) }} 辆</span>
            </span>
            <span class="shrink-0 text-[10px] text-slate-400">查看</span>
          </button>
        </template>

        <!-- 敏感区域 -->
        <template v-if="areaHits.length > 0">
          <p class="mt-1 border-t border-[#f2f2ef] px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">敏感区域点位</p>
          <button
            v-for="hit in areaHits"
            :key="`area-${hit.area.id}`"
            type="button"
            class="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left transition"
            :class="hitIndex(hit) === activeIndex ? 'bg-blue-50' : 'hover:bg-[#f7f7f5]'"
            @click="pickHit(hit)"
            @mouseenter="activeIndex = hitIndex(hit)"
          >
            <span class="min-w-0 flex-1">
              <span class="block truncate text-[12px] font-medium text-slate-800">{{ hit.area.name }}</span>
              <span class="block truncate text-[10px] text-slate-400">
                半径 {{ formatRadius(hit.area.radiusM) }} · {{ hit.area.region }}
              </span>
            </span>
            <span
              class="shrink-0 rounded px-1.5 py-0.5 text-[9px] font-semibold"
              :class="hit.area.source === 'ai' ? 'bg-violet-50 text-violet-700' : 'bg-red-50 text-red-700'"
            >{{ AREA_SOURCE_LABEL[hit.area.source] }}</span>
          </button>
        </template>

        <!-- 地点定位 -->
        <template v-if="placeHits.length > 0">
          <p class="mt-1 border-t border-[#f2f2ef] px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">地点定位</p>
          <button
            v-for="hit in placeHits"
            :key="`place-${hit.name}`"
            type="button"
            class="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left transition"
            :class="hitIndex(hit) === activeIndex ? 'bg-blue-50' : 'hover:bg-[#f7f7f5]'"
            @click="pickHit(hit)"
            @mouseenter="activeIndex = hitIndex(hit)"
          >
            <span class="min-w-0 flex-1">
              <span class="block truncate text-[12px] font-medium text-slate-800">{{ hit.name }}</span>
              <span class="block truncate text-[10px] text-slate-400">{{ hit.lng.toFixed(4) }}, {{ hit.lat.toFixed(4) }} · 出现在 {{ hit.dimLabel }}</span>
            </span>
            <span class="shrink-0 text-[10px] text-slate-400">定位</span>
          </button>
        </template>
      </template>

      <div v-else class="px-3 py-4 text-center">
        <p class="text-[11px] text-slate-500">没找到「{{ query.trim() }}」相关的{{ isPoiScope ? '点位或地点' : '路线' }}</p>
        <p class="mt-1 text-[10px] text-slate-400">
          {{ isPoiScope ? '试试点位名（恒信产业园）、区域名（广州）' : '试试起讫对（长沙到郑州）、城市名（成都）或省名（河南）' }}
        </p>
      </div>
    </div>
  </div>
</template>
