<script lang="ts" setup>
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { Icon } from '@packages/icon';
import { strokeIconPaths } from '@/views/AgentWork/strokeIconPaths';
import { allDispatches, stopForWaybill } from './dispatchScenarios';
import './tmsShell.css';

const route = useRoute();
const router = useRouter();
const keyword = ref('');
const statusFilter = ref('全部');
const selected = ref<string[]>([]);
const sidebarOpen = ref(false);
const frameLoading = ref(true);
const dispatchId = computed(() => String(route.params.dispatchId || ''));
const activeDispatch = computed(() => allDispatches.find(item => item.id === dispatchId.value));
const rows = computed(() => allDispatches.flatMap(dispatch => dispatch.waybills.map((waybill, index) => ({
  key: dispatch.id + ':' + waybill.id,
  dispatch,
  waybill,
  sequence: index + 1,
  pickupOrder: dispatch.stops.filter(stop => stop.role === '提货').findIndex(stop => stop.id === waybill.pickupId) + 1,
  pickup: stopForWaybill(dispatch, waybill.pickupId),
  delivery: stopForWaybill(dispatch, waybill.deliveryId),
}))));
const visibleRows = computed(() => rows.value.filter(row => {
  const query = keyword.value.trim().toLowerCase();
  return (!query || [row.dispatch.id, row.waybill.id, row.dispatch.customer, row.dispatch.plate, row.pickup?.name, row.delivery?.name].join(' ').toLowerCase().includes(query))
    && (statusFilter.value === '全部' || row.waybill.status === statusFilter.value);
}));
const selectedRow = computed(() => rows.value.find(row => row.key === selected.value[0]));
const frameSrc = computed(() => activeDispatch.value
  ? router.resolve({ name: 'agent-work-dispatch-detail', params: { dispatchId: activeDispatch.value.id }, query: { embed: '1', tms: '1' } }).href
  : '');
watch(dispatchId, () => { frameLoading.value = true; sidebarOpen.value = false; });
function openTrack(id: string) {
  sidebarOpen.value = false;
  router.push({ name: 'tms-dispatch-detail', params: { dispatchId: id } });
}
function backToList() {
  sidebarOpen.value = false;
  router.push({ name: 'tms-dispatches' });
}
</script>

<template>
  <div class="tms-shell">
    <aside id="tms-navigation" class="tms-sidebar" :class="{ 'is-open': sidebarOpen }" aria-label="客户 TMS 菜单">
      <div class="tms-sidebar-head"><span class="tms-sidebar-close" aria-hidden="true"><Icon :svg="strokeIconPaths.file" :size="19" /></span><strong>运单管理</strong><span class="tms-sidebar-search" aria-hidden="true"><Icon :svg="strokeIconPaths.search" :size="19" /></span></div>
      <nav class="tms-navigation" aria-label="运单管理">
        <div class="tms-menu-section"><span class="tms-menu-icon" aria-hidden="true"><Icon :svg="strokeIconPaths.fileText" :size="17" /></span><strong>订单中心</strong><span class="tms-menu-chevron" aria-hidden="true">⌃</span></div>
        <span class="tms-menu-item">入库方向订单</span>
        <span class="tms-menu-item">出库方向订单</span>
        <span class="tms-menu-item">出库方向订单2</span>
        <span class="tms-menu-item">出库方向订单接单中心</span>
        <button class="tms-menu-item active" type="button" aria-current="page" @click="backToList">运输订单管理</button>
        <span class="tms-menu-item">B2C订单工作台</span>
        <span class="tms-menu-item">B2B订单工作台</span>
      </nav>
    </aside>

    <div class="tms-main">
      <header class="tms-tabs">
        <button class="tms-mobile-menu" type="button" aria-controls="tms-navigation" :aria-expanded="sidebarOpen" aria-label="展开客户系统菜单" @click="sidebarOpen = !sidebarOpen"><Icon :svg="strokeIconPaths.list" :size="21" /></button>
        <button class="tms-tab" type="button" :class="{ active: !dispatchId }" @click="backToList">调度单管理</button>
        <span class="tms-tab" :class="{ active: !!dispatchId }">{{ dispatchId ? '调度单轨迹' : '运单管理' }}</span>
        <span class="tms-system-label">青岛海信 TMS</span>
        <button class="tms-return-agent" type="button" @click="router.push({ name: 'agent-work-agent' })"><Icon :svg="strokeIconPaths.bot" :size="16" />返回数字人</button>
      </header>

      <div v-if="!dispatchId" class="tms-content">
        <div class="tms-toolbar" aria-label="调度单操作">
          <button type="button" :disabled="selected.length !== 1 || !selectedRow" @click="selectedRow && openTrack(selectedRow.dispatch.id)">查看轨迹</button>
          <span>营销员与电话</span><span>明细横拆</span><span>取消拆单</span><span>分派承运商</span><span>取消分单</span>
          <span class="tms-toolbar-count">共 {{ allDispatches.length }} 个调度单，{{ rows.length }} 条运单</span>
        </div>
        <div class="tms-filterbar">
          <label>检索 <input v-model="keyword" type="search" placeholder="调度单号、运单号、车牌或地点" /></label>
          <label>状态 <select v-model="statusFilter"><option>全部</option><option>待开始</option><option>装货中</option><option>在途</option><option>已到达</option><option>已完成</option><option>已签收</option></select></label>
        </div>
        <div class="tms-table-scroll">
          <table class="tms-table">
            <thead><tr><th scope="col">选择</th><th scope="col">状态</th><th scope="col">调度单</th><th scope="col">提货顺序</th><th scope="col">序号</th><th scope="col">CIS订单类型</th><th scope="col">所属客户</th><th scope="col">运单号</th><th scope="col">上游系统单号</th><th scope="col">提货地</th><th scope="col">卸货地</th><th scope="col">操作</th></tr></thead>
            <tbody>
              <tr v-for="row in visibleRows" :key="row.key" :class="{ selected: selected.includes(row.key) }">
                <td><input v-model="selected" type="checkbox" :value="row.key" :aria-label="'选择运单 ' + row.waybill.id" /></td>
                <td>{{ row.waybill.status }}</td>
                <td><strong>{{ row.dispatch.id }}</strong></td>
                <td>{{ row.pickupOrder > 0 ? '第' + row.pickupOrder + '站' : '—' }}</td>
                <td>{{ row.sequence }}</td>
                <td>常规订单</td>
                <td>{{ row.dispatch.customer }}</td>
                <td>{{ row.waybill.id }}</td>
                <td>{{ row.waybill.upstreamOrderId }}</td>
                <td :title="row.pickup?.name">{{ row.pickup?.name || '—' }}</td>
                <td :title="row.delivery?.name">{{ row.delivery?.name || '—' }}</td>
                <td><button class="tms-track-link" type="button" :aria-label="'查看调度单 ' + row.dispatch.id + ' 的轨迹'" @click="openTrack(row.dispatch.id)">查看轨迹</button></td>
              </tr>
              <tr v-if="visibleRows.length === 0"><td colspan="12" class="tms-empty">没有符合条件的运单</td></tr>
            </tbody>
          </table>
        </div>
      </div>

      <main v-else class="tms-detail">
        <div class="tms-detail-head"><div><button class="tms-back" type="button" @click="backToList">← 返回调度单管理</button><h1>调度单轨迹 <span>{{ dispatchId }}</span></h1><p v-if="activeDispatch">{{ activeDispatch.customer }} · {{ activeDispatch.waybills.length }} 条关联运单 · {{ activeDispatch.plate }}</p></div><span v-if="activeDispatch" class="tms-detail-state">{{ activeDispatch.status }}</span></div>
        <div v-if="activeDispatch" class="tms-embed">
          <div v-if="frameLoading" class="tms-frame-loading" role="status">轨迹页面加载中…</div>
          <iframe :key="dispatchId" :src="frameSrc" :title="'调度单 ' + dispatchId + ' 的轨迹详情'" @load="frameLoading = false"></iframe>
        </div>
        <div v-else class="tms-not-found">未找到该调度单。<button type="button" @click="backToList">返回调度单管理</button></div>
      </main>
    </div>
  </div>
</template>
