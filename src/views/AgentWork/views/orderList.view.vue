<script lang="ts" setup>
import { ElButton, ElDialog } from 'element-plus';
import { Icon } from '@packages/icon';
import { storeToRefs } from 'pinia';
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';

import { agentWorkData } from '@/pinia/agentWork';
import { pendingDispatch, type DispatchScenario } from '@/views/Dispatch/dispatchScenarios';
import { stopForWaybill } from '@/views/Dispatch/dispatchScenarios';
import { useMonitoringDemo } from '@/views/Dispatch/monitoringDemo';
import PoiIntakeDemo from '@/views/Dispatch/PoiIntakeDemo.vue';
import PoiRoute from '@/views/Dispatch/PoiRoute.vue';
import { poiLabel, usePoiDemo } from '@/views/Dispatch/poiDemo';
import VehicleDriverList from '@/views/Dispatch/VehicleDriverList.vue';
import { formatWaybillExtensionValue, getWaybillExtensionValues, waybillExtensionFields, waybillExtensionIds, type WaybillExtensionId, type WaybillExtensionValues } from '@/views/Dispatch/waybillExtensions';
import ReviewMarker from '@/views/PrototypeReview/ReviewMarker.vue';

import { strokeIconPaths } from '../strokeIconPaths';
import { useAgentWorkNav } from '../useAgentWorkNav';
import { tableRiskPillClass, tableStatusPillClass } from '../utils';

const props = defineProps<{
  listMode: 'orders' | 'risk';
}>();

const store = agentWorkData();
const demo = useMonitoringDemo();
const poi = usePoiDemo();
const router = useRouter();
const poiDemoOpen = ref(false);
const {
  ordersRiskFilter,
  ordersStatusFilter,
  ordersKeyword,
  ordersStartDate,
  ordersEndDate,
  riskOrdersRisk,
  riskOrdersSource,
  riskOrdersKeyword,
} = storeToRefs(store);
const { goPage, openOrderDetail, createDownload } = useAgentWorkNav();

const isOrders = () => props.listMode === 'orders';
const requiredColumns = ['运单', '线路', '状态', '风险', '异常说明', '开始时间'] as const;
type ExtensionColumn = { id: WaybillExtensionId; visible: boolean };
const libraryPreview = import.meta.env.VITE_APP_NAMESPACE === 'prototype-library-v32';
const columnStorageKey = libraryPreview ? 'v32-waybill-extension-columns' : 'v31-waybill-extension-columns';
const defaultVisibleFields = new Set<WaybillExtensionId>(['deliveryNetKg', 'estimatedArrival']);
function defaultColumns(): ExtensionColumn[] {
  return waybillExtensionIds.map(id => ({ id, visible: defaultVisibleFields.has(id) }));
}
function readColumns(): ExtensionColumn[] {
  const defaults = defaultColumns();
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(columnStorageKey) ?? 'null');
    if (!Array.isArray(stored)) return defaults;
    const remaining = new Map<string, ExtensionColumn>(defaults.map(column => [column.id, column]));
    const restored: ExtensionColumn[] = [];
    for (const item of stored as unknown[]) {
      if (!item || typeof item !== 'object' || !('id' in item) || typeof item.id !== 'string' || !('visible' in item) || typeof item.visible !== 'boolean') continue;
      const column = remaining.get(item.id);
      if (!column) continue;
      restored.push({ id: column.id, visible: item.visible });
      remaining.delete(column.id);
    }
    return [...restored, ...remaining.values()];
  } catch {
    return defaults;
  }
}
const columns = ref(readColumns());
const visibleExtensionColumns = computed(() => columns.value.filter(column => column.visible));
const columnDialogOpen = ref(false);
const draftColumns = ref<ExtensionColumn[]>([]);
function openColumnDialog() {
  draftColumns.value = columns.value.map(column => ({ ...column }));
  columnDialogOpen.value = true;
}
function moveDraftColumn(index: number, direction: -1 | 1) {
  const target = index + direction;
  if (target < 0 || target >= draftColumns.value.length) return;
  const [column] = draftColumns.value.splice(index, 1);
  if (column) draftColumns.value.splice(target, 0, column);
}
function saveColumns() {
  columns.value = draftColumns.value;
  try {
    localStorage.setItem(columnStorageKey, JSON.stringify(columns.value));
  } catch {
    // Keep the selection for this visit if browser storage is unavailable.
  }
  columnDialogOpen.value = false;
}

const presetFieldIds = waybillExtensionIds.filter(id => waybillExtensionFields[id].category === '预设基础字段');
const presetFiltersOpen = ref(false);
const selectedPresetId = ref<WaybillExtensionId>('deliveryNetKg');
function emptyPresetFilters(): Record<string, { from: string | number; to: string | number }> {
  return Object.fromEntries(presetFieldIds.map(id => [id, { from: '', to: '' }]));
}
const presetFilters = ref(emptyPresetFilters());
const activePresetFieldIds = computed(() => presetFieldIds.filter(id => presetFilters.value[id].from !== '' || presetFilters.value[id].to !== ''));
const selectedPresetFilter = computed(() => presetFilters.value[selectedPresetId.value]);
const selectedPresetIsDate = computed(() => waybillExtensionFields[selectedPresetId.value].kind === 'date');
function matchesPresetFilters(values: WaybillExtensionValues) {
  return activePresetFieldIds.value.every(id => {
    const { from, to } = presetFilters.value[id];
    const value = values[id];
    if (typeof value === 'number') return (from === '' || value >= Number(from)) && (to === '' || value <= Number(to));
    if (!value) return false;
    const date = value.slice(0, 10);
    return (from === '' || date >= String(from)) && (to === '' || date <= String(to));
  });
}

const allDispatches = computed(() => demo.dispatches);
const mergedWaybillIds = computed(() => new Set(allDispatches.value.filter(dispatch => !dispatch.id.startsWith('POI-')).flatMap(dispatch => dispatch.waybills.map(item => item.id))));
const allOrders = computed(() => {
  const knownOrders = new Set(store.ordersSeed.map(order => order.id));
  const poiSample = allDispatches.value.find(dispatch => dispatch.id === 'D26103007107');
  const rows = [...poi.sampleDispatches, pendingDispatch, ...(poiSample ? [poiSample] : [])].flatMap(dispatch => dispatch.waybills.map(waybill => ({
    id: waybill.id, plate: dispatch.plate, driver: dispatch.driver, carrier: dispatch.carrier, unregisteredPlates: dispatch.unregisteredPlates,
    route: `${stopForWaybill(dispatch, waybill.pickupId)?.name ?? ''} → ${stopForWaybill(dispatch, waybill.deliveryId)?.name ?? ''}`,
    factory: waybill.customer, status: '待开始', risk: '无风险', issue: dispatch.issue, source: dispatch.source,
    startTime: dispatch.plannedStart, updated: dispatch.createdAt, eta: dispatch.plannedEnd,
  }))).filter(row => !knownOrders.has(row.id));
  return [...rows.filter(row => row.id.startsWith('POI-')), ...store.ordersSeed, ...rows.filter(row => !row.id.startsWith('POI-'))].map(o => {
    const dispatch = dispatchForOrder(o.id);
    const waybill = dispatch?.waybills.find(item => item.id === o.id);
    const extensionValues = isOrders() && dispatch && waybill
      ? getWaybillExtensionValues(dispatch, waybill, demo.eventsForWaybill(dispatch, waybill.pickupId, waybill.deliveryId))
      : {};
    const stops = dispatch?.stops.filter(stop => [waybill?.pickupId, waybill?.deliveryId].includes(stop.id)) ?? [];
    const poiIssue = dispatch ? stops.filter(stop => poi.resolve(dispatch.id, stop).risk === '高风险')
      .map(stop => `${stop.role === '提货' ? '装货地' : '卸货地'} POI 高风险`).join('、') : '';
    return dispatch && waybill ? { ...o,
      poiIssue,
      documentId: dispatch.id,
      extensionValues,
      stops,
      route: stops.map(stop => poiLabel(poi.resolve(dispatch.id, stop))).join(' → '),
      status: dispatch.id !== pendingDispatch.id ? demo.statusForWaybill(dispatch, waybill.pickupId, waybill.deliveryId) : '待开始',
      risk: demo.riskForWaybill(dispatch, waybill.pickupId, waybill.deliveryId),
    } : { ...o, documentId: '', stops: [], extensionValues, poiIssue: '' };
  });
});
const displayedOrders = computed(() => allOrders.value.filter(o =>
    (ordersRiskFilter.value === '全部' || o.risk === ordersRiskFilter.value)
    && (ordersStatusFilter.value === '全部' || o.status === ordersStatusFilter.value)
    && (!ordersKeyword.value || `${o.id}${o.plate}${o.carrier}${o.route}`.includes(ordersKeyword.value))
    && (!ordersStartDate.value || o.startTime.slice(0, 10) >= ordersStartDate.value)
    && (!ordersEndDate.value || o.startTime.slice(0, 10) <= ordersEndDate.value)
    && matchesPresetFilters(o.extensionValues),
));
const riskScope = ref<'waybill' | 'dispatch'>('waybill');
const riskWaybillsFiltered = computed(() => allOrders.value.filter(o => {
  const keyword = riskOrdersKeyword.value.trim().toLowerCase();
  return o.risk !== '无风险'
    && (riskOrdersRisk.value === '全部异常' || o.risk === riskOrdersRisk.value)
    && (riskOrdersSource.value === '全部来源' || o.source.includes(riskOrdersSource.value))
    && (!keyword || `${o.id}${o.plate}${o.driver}${o.carrier}${o.route}${o.issue}${o.poiIssue}`.toLowerCase().includes(keyword));
}));
const riskDispatchesFiltered = computed(() => allDispatches.value.filter(dispatch => {
  const keyword = riskOrdersKeyword.value.trim().toLowerCase();
  const searchText = `${dispatch.id}${dispatch.waybills.map(item => item.id).join('')}${dispatch.plate}${dispatch.issue}${dispatch.source}${dispatch.stops.map(stop => stop.city).join('')}`.toLowerCase();
  return demo.riskFor(dispatch) !== '无风险'
    && (riskOrdersRisk.value === '全部异常' || riskOrdersRisk.value === demo.riskFor(dispatch))
    && (riskOrdersSource.value === '全部来源' || dispatch.source.includes(riskOrdersSource.value))
    && (!ordersStartDate.value || dispatch.plannedStart.slice(0, 10) >= ordersStartDate.value)
    && (!ordersEndDate.value || dispatch.plannedStart.slice(0, 10) <= ordersEndDate.value)
    && (!keyword || searchText.includes(keyword));
}));

const reviewOrder = computed(() => {
  const orders = isOrders() ? displayedOrders.value : riskWaybillsFiltered.value;
  return orders.find(order => order.stops.some(stop => poi.resolve(order.documentId, stop).risk))
    ?? orders.find(order => order.stops.length);
});
const reviewDispatch = computed(() => riskDispatchesFiltered.value.find(dispatch => dispatch.stops.some(stop => poi.resolve(dispatch.id, stop).risk)) ?? riskDispatchesFiltered.value[0]);

function openDispatchRisk(dispatch: DispatchScenario) {
  if (demo.beforeStart(dispatch)) return;
  router.push({ name: 'agent-work-dispatch-detail', params: { dispatchId: dispatch.id }, query: { mode: 'transfer' } });
}
function dispatchForOrder(id: string) { return [...allDispatches.value, pendingDispatch].find(item => item.waybills.some(waybill => waybill.id === id)); }
function orderDetailBlocked(id: string) {
  const dispatch = dispatchForOrder(id);
  return Boolean(dispatch && (!demo.dispatches.some(item => item.id === dispatch.id) || demo.beforeStart(dispatch)));
}

onMounted(() => {
  store.ensureOrdersDateRange();
});

function showCreatedSample(id: string) {
  ordersKeyword.value = id;
  ordersRiskFilter.value = '全部';
  ordersStatusFilter.value = '全部';
  ordersStartDate.value = '';
  ordersEndDate.value = '';
  presetFilters.value = emptyPresetFilters();
}

function generateRiskBrief() {
  store.generateRiskBrief();
  goPage('agent');
}
</script>

<template>
  <div class="flex h-full flex-col space-y-3">
    <PoiIntakeDemo v-if="poiDemoOpen" @close="poiDemoOpen = false" @created="showCreatedSample" />
    <div class="overflow-hidden rounded-md border border-[#deded9] bg-white">
      <div class="flex h-12 items-center justify-between gap-4 border-b border-[#e2e2dc] px-4">
        <div class="flex items-center gap-2.5">
          <div class="flex h-7 w-7 items-center justify-center rounded-md bg-[#f2f2ef] text-slate-700">
            <Icon :svg="strokeIconPaths.list" :size="16" />
          </div>
          <div>
            <h1 class="text-sm font-semibold leading-5 text-slate-950">
              {{ isOrders() ? '运单列表' : '异常列表' }}
            </h1>
          </div>
          <div v-if="!isOrders()" class="ml-3 flex rounded-md bg-[#f2f2ef] p-1 text-xs" role="group" aria-label="异常列表视图"><button type="button" class="rounded px-3 py-1.5" :class="riskScope === 'waybill' ? 'bg-white font-semibold text-slate-900 shadow-sm' : 'text-slate-600'" @click="riskScope = 'waybill'">按运单</button><button type="button" class="rounded px-3 py-1.5" :class="riskScope === 'dispatch' ? 'bg-white font-semibold text-slate-900 shadow-sm' : 'text-slate-600'" @click="riskScope = 'dispatch'">按调度单</button></div>
        </div>
        <div class="flex gap-2">
          <button v-if="isOrders()" type="button" class="rounded-md border border-[#deded9] px-2.5 py-2 text-sm font-medium text-slate-700 hover:bg-[#f7f7f5]"
            @click="poiDemoOpen = true">地点解析演示</button>
          <div v-if="isOrders()" class="review-target waybill-display-review">
            <button
              type="button"
              data-review-location-action
              aria-label="编辑显示字段"
              title="编辑显示字段"
              class="flex items-center gap-1.5 rounded-md border border-[#deded9] px-2.5 py-2 text-sm font-medium text-slate-700 hover:bg-[#f7f7f5]"
              @click="openColumnDialog"
            >
              <Icon :svg="strokeIconPaths.settings" :size="16" />
              <span class="hidden sm:inline">显示字段</span>
            </button>
            <ReviewMarker change="waybillColumns" />
          </div>
          <button
            v-if="!isOrders() && riskScope === 'waybill'"
            type="button"
            class="rounded-md border border-[#deded9] bg-[#f7f7f5] px-4 py-2 text-sm font-medium text-slate-700 hover:bg-white hover:text-slate-900"
            @click="generateRiskBrief()"
          >
            生成简报
          </button>
          <button
            type="button"
            class="flex items-center rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white"
            @click="createDownload(isOrders() ? '当前运单列表筛选结果' : riskScope === 'dispatch' ? '当前异常调度单筛选结果' : '当前异常运单筛选结果')"
          >
            <Icon :svg="strokeIconPaths.download" :size="18" svg-class="mr-1 inline" /> 下载当前结果
          </button>
        </div>
      </div>
      <div v-if="isOrders()" class="grid grid-cols-2 gap-3 p-4 md:grid-cols-5">
        <div class="rounded-md bg-[#f7f7f5] p-3">
          <div class="text-xs text-slate-500">全部</div>
          <div class="mt-1 text-xl font-semibold text-slate-900">
            {{ allOrders.length }}
          </div>
        </div>
        <div class="rounded-md bg-[#f7f7f5] p-3">
          <div class="text-xs text-slate-500">高风险</div>
          <div class="mt-1 text-xl font-semibold text-red-600">
            {{ allOrders.filter((o) => o.risk === '高风险').length }}
          </div>
        </div>
        <div class="rounded-md bg-[#f7f7f5] p-3">
          <div class="text-xs text-slate-500">低风险</div>
          <div class="mt-1 text-xl font-semibold text-orange-600">
            {{ allOrders.filter((o) => o.risk === '低风险').length }}
          </div>
        </div>
        <div class="rounded-md bg-[#f7f7f5] p-3">
          <div class="text-xs text-slate-500">无风险</div>
          <div class="mt-1 text-xl font-semibold text-emerald-600">
            {{ allOrders.filter((o) => o.risk === '无风险').length }}
          </div>
        </div>
        <div class="rounded-md bg-[#f7f7f5] p-3">
          <div class="text-xs text-slate-500">未评估</div>
          <div class="mt-1 text-xl font-semibold text-slate-600">{{ allOrders.filter((o) => o.risk === '未评估').length }}</div>
        </div>
      </div>
    </div>
    <div class="flex h-0 flex-1 flex-col rounded-md border border-[#deded9] bg-white p-3">
      <div class="mb-4 flex flex-wrap items-end gap-3">
        <template v-if="isOrders()">
          <label class="text-xs text-slate-500">
            <span class="mb-1 block">时间筛选</span>
            <div class="flex min-h-[40px] items-center gap-2 rounded-md border border-[#deded9] bg-[#fbfbfa] px-3">
              <input
                v-model="ordersStartDate"
                type="date"
                :max="ordersEndDate || undefined"
                class="w-[132px] bg-transparent py-2 text-sm text-slate-700 outline-none"
              />
              <span class="text-slate-300">至</span>
              <input
                v-model="ordersEndDate"
                type="date"
                :min="ordersStartDate || undefined"
                class="w-[132px] bg-transparent py-2 text-sm text-slate-700 outline-none"
              />
            </div>
          </label>
          <label class="text-xs text-slate-500"
            ><span class="mb-1 block">风险状态</span>
            <select v-model="ordersRiskFilter" class="min-h-[40px] rounded-md border border-[#deded9] bg-[#fbfbfa] px-3 py-2 text-sm text-slate-700">
              <option>全部</option>
              <option>高风险</option>
              <option>低风险</option>
              <option>无风险</option>
              <option>未评估</option>
            </select>
          </label>
          <label class="text-xs text-slate-500"
            ><span class="mb-1 block">运单状态</span>
            <select v-model="ordersStatusFilter" class="min-h-[40px] rounded-md border border-[#deded9] bg-[#fbfbfa] px-3 py-2 text-sm text-slate-700">
              <option>全部</option>
              <option>在途</option>
              <option>装货中</option>
              <option>已到货</option>
              <option>已完成</option>
              <option>已签收</option>
            </select>
          </label>
          <label class="min-w-[200px] flex-1 text-xs text-slate-500"
            ><span class="mb-1 block">关键词</span>
            <div class="flex min-h-[40px] items-center rounded-md border border-[#deded9] bg-[#fbfbfa] px-3">
              <Icon :svg="strokeIconPaths.search" :size="15" svg-class="text-slate-400" />
              <input v-model="ordersKeyword" class="w-full px-2 py-2 text-sm outline-none" placeholder="运单号 / 车牌 / 承运商 / 线路" />
            </div>
          </label>
          <button
            type="button"
            class="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-[#deded9] px-3 text-sm text-slate-700 hover:bg-[#f7f7f5]"
            :aria-expanded="presetFiltersOpen"
            aria-controls="waybill-preset-filters"
            @click="presetFiltersOpen = !presetFiltersOpen"
          >
            <Icon :svg="strokeIconPaths.filter" :size="14" />预设基础字段筛选
            <span v-if="activePresetFieldIds.length" class="rounded bg-slate-100 px-1.5 text-xs text-slate-700">{{ activePresetFieldIds.length }}</span>
          </button>
        </template>
        <template v-else>
          <label class="text-xs text-slate-500">
            <span class="mb-1 block">开始时间</span>
            <div class="flex min-h-[40px] items-center gap-2 rounded-md border border-[#deded9] bg-[#fbfbfa] px-3">
              <input
                v-model="ordersStartDate"
                type="date"
                :max="ordersEndDate || undefined"
                class="w-[132px] bg-transparent py-2 text-sm text-slate-700 outline-none"
              />
              <span class="text-slate-300">至</span>
              <input
                v-model="ordersEndDate"
                type="date"
                :min="ordersStartDate || undefined"
                class="w-[132px] bg-transparent py-2 text-sm text-slate-700 outline-none"
              />
            </div>
          </label>
          <label class="text-xs text-slate-500"
            ><span class="mb-1 block">风险分组</span>
            <select v-model="riskOrdersRisk" class="min-h-[40px] rounded-md border border-[#deded9] bg-[#fbfbfa] px-3 py-2 text-sm text-slate-700">
              <option>全部异常</option>
              <option>高风险</option>
              <option>低风险</option>
            </select>
          </label>
          <label class="text-xs text-slate-500"
            ><span class="mb-1 block">风险来源</span>
            <select v-model="riskOrdersSource" class="min-h-[40px] rounded-md border border-[#deded9] bg-[#fbfbfa] px-3 py-2 text-sm text-slate-700">
              <option>全部来源</option>
              <option>规则预警</option>
              <option>智能轨迹分析</option>
              <option>GPS分析</option>
            </select>
          </label>
          <label class="min-w-[320px] flex-1 text-xs text-slate-500"
            ><span class="mb-1 block">关键词</span>
            <div class="flex min-h-[40px] items-center rounded-md border border-[#deded9] bg-[#fbfbfa] px-3">
              <Icon :svg="strokeIconPaths.search" :size="15" svg-class="text-slate-400" />
              <input v-model="riskOrdersKeyword" class="w-full px-2 py-2 text-sm outline-none" :placeholder="riskScope === 'dispatch' ? '调度单号 / 运单号 / 车牌 / 异常类型' : '运单号 / 车牌 / 异常类型 / 承运商'" />
            </div>
          </label>
        </template>
      </div>
      <div v-if="isOrders() && presetFiltersOpen" id="waybill-preset-filters" class="mb-3 flex flex-wrap items-end gap-3 rounded-md border border-[#e2e2dc] bg-[#fbfbfa] p-3">
        <label class="text-xs text-slate-500">
          <span class="mb-1 block">筛选字段</span>
          <select v-model="selectedPresetId" class="waybill-preset-control">
            <option v-for="id in presetFieldIds" :key="id" :value="id">{{ waybillExtensionFields[id].label }}</option>
          </select>
        </label>
        <template v-if="selectedPresetIsDate">
          <label class="text-xs text-slate-500">
            <span class="mb-1 block">起始日期</span>
            <input v-model="selectedPresetFilter.from" type="date" :max="selectedPresetFilter.to || undefined" class="waybill-preset-control" />
          </label>
          <label class="text-xs text-slate-500">
            <span class="mb-1 block">结束日期</span>
            <input v-model="selectedPresetFilter.to" type="date" :min="selectedPresetFilter.from || undefined" class="waybill-preset-control" />
          </label>
        </template>
        <template v-else>
          <label class="text-xs text-slate-500">
            <span class="mb-1 block">最小值 (kg)</span>
            <input v-model="selectedPresetFilter.from" type="number" min="0" step="any" class="waybill-preset-control w-[125px]" />
          </label>
          <label class="text-xs text-slate-500">
            <span class="mb-1 block">最大值 (kg)</span>
            <input v-model="selectedPresetFilter.to" type="number" min="0" step="any" class="waybill-preset-control w-[125px]" />
          </label>
        </template>
        <button type="button" class="self-end rounded-md px-2 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-50" :disabled="!activePresetFieldIds.length" @click="presetFilters = emptyPresetFilters()">清除筛选</button>
        <div v-if="activePresetFieldIds.length" class="flex w-full flex-wrap gap-1.5" aria-label="已选预设字段条件">
          <button v-for="id in activePresetFieldIds" :key="id" type="button" class="rounded border border-[#e0e5ea] bg-white px-2 py-1 text-xs text-slate-600 hover:text-slate-900" @click="selectedPresetId = id">
            {{ waybillExtensionFields[id].label }} {{ presetFilters[id].from === '' ? '不限' : presetFilters[id].from }} 至 {{ presetFilters[id].to === '' ? '不限' : presetFilters[id].to }}
          </button>
        </div>
      </div>
      <div class="h-0 flex-1 overflow-auto rounded-md border border-[#deded9]">
        <table v-if="isOrders() || riskScope === 'waybill'" class="w-full min-w-[940px] border-collapse text-left text-sm">
          <thead class="bg-[#f7f7f5]">
            <tr class="text-xs font-semibold text-slate-500">
              <th v-for="label in requiredColumns" :key="label" class="px-4 py-3 align-middle">{{ label }}</th>
              <template v-if="isOrders()">
                <th v-for="column in visibleExtensionColumns" :key="column.id" class="whitespace-nowrap px-4 py-3 align-middle">{{ waybillExtensionFields[column.id].label }}</th>
              </template>
              <th class="px-4 py-3 align-middle">操作</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-[#ededea] bg-white">
            <tr v-for="o in isOrders() ? displayedOrders : riskWaybillsFiltered" :key="o.id" class="hover:bg-[#f7f7f5]">
              <td class="px-4 py-4 align-middle">
                <div class="flex flex-wrap items-center gap-1.5 font-semibold text-slate-900">{{ o.id }}<span v-if="isOrders() && mergedWaybillIds.has(o.id)" class="inline-flex rounded border border-[#c9dae6] bg-[#eef6fa] px-1.5 py-0.5 text-[10px] font-medium leading-4 text-[#1765a3]">多单合并</span></div>
                <div class="mt-0.5 text-xs leading-relaxed text-slate-500"><VehicleDriverList :plates="o.plate" :drivers="o.driver" :unregistered-plates="o.unregisteredPlates" /></div>
              </td>
              <td class="px-4 py-4 align-middle">
                <div class="font-semibold text-slate-800"><PoiRoute v-if="o.documentId" :review="o === reviewOrder" :document-id="o.documentId" :stops="o.stops" /><template v-else>{{ o.route }}</template></div>
                <div class="mt-0.5 text-xs leading-relaxed text-slate-400">
                  {{ o.carrier }}
                </div>
              </td>
              <td class="px-4 py-4 align-middle">
                <span :class="tableStatusPillClass()">{{ o.status }}</span>
              </td>
              <td class="px-4 py-4 align-middle">
                <span :class="tableRiskPillClass(o.risk)">{{ o.risk }}</span>
              </td>
              <td class="px-4 py-4 align-middle">
                <div v-if="o.poiIssue" class="text-sm text-red-700">{{ o.poiIssue }}</div>
                <div class="text-sm text-slate-800">{{ o.issue }}</div>
                <div class="mt-0.5 text-xs leading-relaxed text-slate-400">
                  {{ o.source }}
                </div>
              </td>
              <td class="px-4 py-4 align-middle text-sm text-slate-700">
                {{ o.startTime }}
              </td>
              <template v-if="isOrders()">
                <td v-for="column in visibleExtensionColumns" :key="column.id" class="whitespace-nowrap px-4 py-4 align-middle text-sm tabular-nums text-slate-700">
                  {{ formatWaybillExtensionValue(column.id, o.extensionValues[column.id]) }}
                </td>
              </template>
              <td class="px-4 py-4 align-middle">
                <button
                  type="button"
                  class="rounded-md border border-[#deded9] px-3 py-1.5 text-xs hover:bg-slate-900 hover:text-white"
                  :disabled="orderDetailBlocked(o.id)"
                  :title="orderDetailBlocked(o.id) ? dispatchForOrder(o.id)?.id === 'D26103007105' ? '配载中，尚未开始监控' : '监控未开始' : ''"
                  @click="openOrderDetail(o)"
                >
                  查看详情
                </button>
              </td>
            </tr>
            <tr v-if="(isOrders() ? displayedOrders : riskWaybillsFiltered).length === 0">
              <td :colspan="requiredColumns.length + 1 + (isOrders() ? visibleExtensionColumns.length : 0)" class="p-8 text-center text-slate-400">暂无符合条件的数据</td>
            </tr>
          </tbody>
        </table>
        <table v-else class="w-full min-w-[940px] border-collapse text-left text-sm">
          <thead class="bg-[#f7f7f5]"><tr class="text-xs font-semibold text-slate-500"><th class="px-4 py-3">调度单</th><th class="px-4 py-3">线路</th><th class="px-4 py-3">风险</th><th class="px-4 py-3">异常事件</th><th class="px-4 py-3">关联运单</th><th class="px-4 py-3">计划开始</th><th class="px-4 py-3">操作</th></tr></thead>
          <tbody class="divide-y divide-[#ededea] bg-white">
            <tr v-for="dispatch in riskDispatchesFiltered" :key="dispatch.id" class="hover:bg-[#f7f7f5]">
              <td class="px-4 py-4 font-semibold text-slate-900">{{ dispatch.id }}</td>
              <td class="px-4 py-4 text-slate-800"><PoiRoute :review="dispatch === reviewDispatch" :document-id="dispatch.id" :stops="dispatch.stops" /><div class="mt-1 text-xs text-slate-500">{{ dispatch.plate }}</div></td>
              <td class="px-4 py-4"><span :class="tableRiskPillClass(demo.riskFor(dispatch))">{{ demo.riskFor(dispatch) }}</span></td>
              <td class="px-4 py-4 text-slate-800">{{ dispatch.issue }}<div class="mt-1 text-xs text-slate-500">{{ dispatch.source }}</div></td>
              <td class="px-4 py-4 text-slate-700">{{ dispatch.waybills.length }} 条</td>
              <td class="px-4 py-4 text-slate-700">{{ dispatch.plannedStart }}</td>
              <td class="px-4 py-4"><button type="button" class="rounded-md border border-[#deded9] px-3 py-1.5 text-xs hover:bg-slate-900 hover:text-white" :disabled="demo.beforeStart(dispatch)" :title="demo.beforeStart(dispatch) ? '监控未开始' : ''" @click="openDispatchRisk(dispatch)">查看详情</button></td>
            </tr>
            <tr v-if="riskDispatchesFiltered.length === 0"><td colspan="7" class="p-8 text-center text-slate-400">暂无符合条件的数据</td></tr>
          </tbody>
        </table>
      </div>
    </div>
  </div>
  <ElDialog v-model="columnDialogOpen" title="编辑显示字段" width="560px" style="max-width: calc(100vw - 24px)" :close-on-click-modal="false">
    <section aria-label="必要字段">
      <div class="mb-2 flex items-baseline gap-2">
        <h2 class="text-sm font-semibold text-slate-900">必要字段</h2>
        <span class="text-xs text-slate-500">固定展示和顺序</span>
      </div>
      <ol class="flex flex-wrap gap-1.5">
        <li v-for="label in requiredColumns" :key="label" class="rounded border border-[#e2e2dc] bg-[#f7f7f5] px-2 py-1 text-xs text-slate-600">{{ label }}</li>
      </ol>
    </section>
    <section class="mt-4" aria-label="可选字段">
      <div class="mb-2 flex items-baseline gap-2">
        <h2 class="text-sm font-semibold text-slate-900">可选字段</h2>
        <span class="text-xs text-slate-500">勾选展示，调整顺序</span>
      </div>
      <ol class="max-h-[min(355px,45dvh)] divide-y divide-[#ededea] overflow-y-auto rounded-md border border-[#deded9]">
        <li v-for="(column, index) in draftColumns" :key="column.id" class="flex min-w-0 items-center justify-between gap-2 px-2.5 py-2">
          <label class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-sm text-slate-800">
            <input v-model="column.visible" :aria-label="waybillExtensionFields[column.id].label" type="checkbox" class="accent-slate-800" />
            <span>{{ waybillExtensionFields[column.id].label }}</span>
            <span class="text-xs text-slate-500">{{ waybillExtensionFields[column.id].category }}</span>
          </label>
          <div class="flex shrink-0 gap-1">
            <button type="button" class="waybill-column-move" :disabled="index === 0" :aria-label="`上移${waybillExtensionFields[column.id].label}`" title="上移" @click="moveDraftColumn(index, -1)"><Icon :svg="strokeIconPaths.arrowUp" :size="14" /></button>
            <button type="button" class="waybill-column-move" :disabled="index === draftColumns.length - 1" :aria-label="`下移${waybillExtensionFields[column.id].label}`" title="下移" @click="moveDraftColumn(index, 1)"><Icon class="rotate-180" :svg="strokeIconPaths.arrowUp" :size="14" /></button>
          </div>
        </li>
      </ol>
    </section>
    <template #footer>
      <ElButton @click="draftColumns = defaultColumns()">恢复默认</ElButton>
      <ElButton @click="columnDialogOpen = false">取消</ElButton>
      <ElButton type="primary" @click="saveColumns">保存</ElButton>
    </template>
  </ElDialog>
</template>

<style scoped>
.waybill-display-review:has(> :deep(.review-marker)) { padding-inline-end: 43px; border-radius: 6px; }
.waybill-preset-control { display: block; min-height: 34px; border: 1px solid #deded9; border-radius: 5px; background: white; padding: 4px 8px; color: #334155; font-size: 13px; }
.waybill-column-move { display: grid; place-items: center; min-width: 28px; min-height: 28px; border: 1px solid #e2e2dc; border-radius: 4px; color: #475569; }
.waybill-column-move:not(:disabled):hover { background: #f2f2ef; }
.waybill-column-move:disabled { opacity: .35; }
</style>
