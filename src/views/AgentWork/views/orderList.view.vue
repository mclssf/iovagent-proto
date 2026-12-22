<script lang="ts" setup>
import { Icon } from '@packages/icon';
import { storeToRefs } from 'pinia';
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';

import { agentWorkData } from '@/pinia/agentWork';
import { allDispatches as staticDispatches, pendingDispatch, type DispatchScenario } from '@/views/Dispatch/dispatchScenarios';
import { stopForWaybill } from '@/views/Dispatch/dispatchScenarios';
import { useMonitoringDemo } from '@/views/Dispatch/monitoringDemo';
import PoiRoute from '@/views/Dispatch/PoiRoute.vue';
import { poiLabel, usePoiDemo } from '@/views/Dispatch/poiDemo';
import VehicleDriverList from '@/views/Dispatch/VehicleDriverList.vue';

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
const allDispatches = computed(() => demo.dispatches);
const mergedWaybillIds = computed(() => new Set(allDispatches.value.flatMap(dispatch => dispatch.waybills.map(item => item.id))));
const allOrders = computed(() => {
  const imported = pendingDispatch;
  const rows = imported?.waybills.map(waybill => ({
    id: waybill.id, plate: imported.plate, driver: imported.driver, carrier: imported.carrier, unregisteredPlates: imported.unregisteredPlates,
    route: `${stopForWaybill(imported, waybill.pickupId)?.name ?? ''} → ${stopForWaybill(imported, waybill.deliveryId)?.name ?? ''}`,
    factory: waybill.customer, status: '待开始', risk: '无风险', issue: '配载中', source: '客户运单导入',
    startTime: imported.plannedStart, updated: imported.createdAt, eta: imported.plannedEnd,
  })) ?? [];
  return [...store.ordersSeed, ...rows].map(o => {
    const dispatch = dispatchForOrder(o.id);
    const waybill = dispatch?.waybills.find(item => item.id === o.id);
    return dispatch && waybill ? { ...o,
      documentId: dispatch.id,
      stops: dispatch.stops.filter(stop => [waybill.pickupId, waybill.deliveryId].includes(stop.id)),
      route: dispatch.stops.filter(stop => [waybill.pickupId, waybill.deliveryId].includes(stop.id)).map(stop => poiLabel(poi.resolve(dispatch.id, stop))).join(' → '),
      status: dispatch.id !== pendingDispatch.id ? demo.statusForWaybill(dispatch, waybill.pickupId, waybill.deliveryId) : '待开始',
      risk: demo.riskForWaybill(dispatch, waybill.pickupId, waybill.deliveryId),
    } : { ...o, documentId: '', stops: [] };
  });
});
const displayedOrders = computed(() => allOrders.value.filter(o =>
    (ordersRiskFilter.value === '全部' || o.risk === ordersRiskFilter.value)
    && (ordersStatusFilter.value === '全部' || o.status === ordersStatusFilter.value)
    && (!ordersKeyword.value || `${o.id}${o.plate}${o.carrier}${o.route}`.includes(ordersKeyword.value))
    && (!ordersStartDate.value || o.startTime.slice(0, 10) >= ordersStartDate.value)
    && (!ordersEndDate.value || o.startTime.slice(0, 10) <= ordersEndDate.value),
));
const riskScope = ref<'waybill' | 'dispatch'>('waybill');
const riskWaybillsFiltered = computed(() => allOrders.value.filter(o => {
  const keyword = riskOrdersKeyword.value.trim().toLowerCase();
  return o.risk !== '无风险'
    && (riskOrdersRisk.value === '全部异常' || o.risk === riskOrdersRisk.value)
    && (riskOrdersSource.value === '全部来源' || o.source.includes(riskOrdersSource.value))
    && (!keyword || `${o.id}${o.plate}${o.driver}${o.carrier}${o.route}${o.issue}`.toLowerCase().includes(keyword));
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
function dispatchForOrder(id: string) { return [...staticDispatches, pendingDispatch].find(item => item.waybills.some(waybill => waybill.id === id)); }
function orderDetailBlocked(id: string) {
  const dispatch = dispatchForOrder(id);
  return Boolean(dispatch && (!demo.dispatches.some(item => item.id === dispatch.id) || demo.beforeStart(dispatch)));
}

onMounted(() => {
  store.ensureOrdersDateRange();
});

function generateRiskBrief() {
  store.generateRiskBrief();
  goPage('agent');
}
</script>

<template>
  <div class="flex h-full flex-col space-y-3">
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
          <label class="min-w-[280px] flex-1 text-xs text-slate-500"
            ><span class="mb-1 block">关键词</span>
            <div class="flex min-h-[40px] items-center rounded-md border border-[#deded9] bg-[#fbfbfa] px-3">
              <Icon :svg="strokeIconPaths.search" :size="15" svg-class="text-slate-400" />
              <input v-model="ordersKeyword" class="w-full px-2 py-2 text-sm outline-none" placeholder="运单号 / 车牌 / 承运商 / 线路" />
            </div>
          </label>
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
      <div class="h-0 flex-1 overflow-y-auto rounded-md border border-[#deded9]">
        <table v-if="isOrders() || riskScope === 'waybill'" class="w-full min-w-[940px] border-collapse text-left text-sm">
          <thead class="bg-[#f7f7f5]">
            <tr class="text-xs font-semibold text-slate-500">
              <th class="px-4 py-3 align-middle">运单</th>
              <th class="px-4 py-3 align-middle">线路</th>
              <th class="px-4 py-3 align-middle">状态</th>
              <th class="px-4 py-3 align-middle">风险</th>
              <th class="px-4 py-3 align-middle">异常说明</th>
              <th class="px-4 py-3 align-middle">开始时间</th>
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
                <div class="text-sm text-slate-800">{{ o.issue }}</div>
                <div class="mt-0.5 text-xs leading-relaxed text-slate-400">
                  {{ o.source }}
                </div>
              </td>
              <td class="px-4 py-4 align-middle text-sm text-slate-700">
                {{ o.startTime }}
              </td>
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
              <td colspan="7" class="p-8 text-center text-slate-400">暂无符合条件的数据</td>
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
</template>

<style lang="scss" scoped></style>
