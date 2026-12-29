<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { Icon } from '@packages/icon';
import { agentWorkData } from '@/pinia/agentWork';
import { useWaste } from '@/pinia/solidWaste';
import { useAgentWorkNav } from '../useAgentWorkNav';
import { strokeIconPaths } from '../strokeIconPaths';
import { chinaTime, day, dateOf, materials, origin } from './records';
import { duration, phase } from './risk';
import SiteMap from './SiteMap.vue';
import Review from './Review.vue';

const store = agentWorkData();
const waste = useWaste();
const { goPage } = useAgentWorkNav();
const v = waste.view;
const rail = ref<HTMLElement>();
const panel = ref<HTMLElement>();
const count = (values: string[]) => new Set(values).size;
const filters = computed(() => [
  { field: 'material', label: '物料', options: materials },
  { field: 'carrier', label: '承运商', options: [...new Set(waste.trips.map(t => t.carrier))] },
  { field: 'route', label: '线路', options: [...new Set(waste.trips.map(t => t.receiver.name))] },
  { field: 'state', label: '状态', options: ['待核查','重点关注','观察中','正常停靠'] },
] as const);
const sites = computed(() => waste.places.map(place => {
  const hits = [...waste.findings.values()].filter(({ site, trip: t }) => {
    const at = t.stop!.occurredAt;
    return site === place.name && (!v.material || t.material === v.material) && (!v.carrier || t.carrier === v.carrier)
      && (!v.route || t.receiver.name === v.route) && (v.from ? dateOf(at) >= v.from : at >= waste.now - waste.rules.days * day)
      && (!v.to || dateOf(at) <= v.to);
  }).reverse();
  const cases = hits.map(h => waste.reviews[h.trip.id]).filter(Boolean);
  const pending = cases.filter(r => !r.closed);
  const valid = hits.filter(f => !['资料待核','合理停靠'].includes(f.status));
  const state = place.focus ? '重点关注' : place.permit && place.permit.until >= dateOf(waste.now) ? '正常停靠'
    : pending.length || valid.some(f => ['优先核查','待核查'].includes(f.status)) ? '待核查' : '观察中';
  return { place, hits, cases, pending, state, cars: count(valid.map(h=>h.trip.plate)), trips: valid.length };
}).filter(s => s.hits.length && (!v.state || s.state === v.state)));
const active = computed(() => sites.value.find(s => s.place.name === v.site) || sites.value[0]);
const current = computed(() => active.value?.cases.find(r => r.order === v.order) || active.value?.pending[0] || active.value?.cases[0]);
const stats = computed(() => [
  ['待核查点位', sites.value.filter(s => s.state === '待核查').length],
  ['重点关注点位', sites.value.filter(s => s.state === '重点关注').length],
  ['未办结预警', sites.value.reduce((n,s) => n+s.pending.length,0)],
  ['涉及车辆', count(sites.value.flatMap(s => s.hits.filter(f=>f.status !== '合理停靠').map(h=>h.trip.plate)))],
]);
function select(name: string) {
  v.site = name;
  v.order = '';
  if (rail.value) rail.value.scrollTop = 0;
}
function detail(orderId: string) {
  store.setSelectedOrder(waste.orders.find(o => o.id === orderId)!);
  goPage('detail', { orderId, projectId: store.currentProjectId, from: 'waste' });
}
function ask() {
  store.startNewConversation('对比' + active.value!.place.name + '近 ' + waste.rules.days + ' 天各承运商停靠情况，列出尚未核实的运单。');
  goPage('agent');
}
onMounted(() => {
  if (rail.value) rail.value.scrollTop = v.scroll;
  if (panel.value) panel.value.scrollTop = v.listScroll;
});
onBeforeUnmount(() => { v.scroll = rail.value?.scrollTop || 0; v.listScroll = panel.value?.scrollTop || 0; });
</script>

<template>
  <div ref="panel" class="insights min-h-0 flex-1 bg-white text-xs text-slate-700">
    <div class="filters flex flex-wrap items-center gap-2 border-b border-[#ededea] px-4 py-3">
      <select v-for="f in filters" :key="f.field" v-model="v[f.field]" :aria-label="f.label">
        <option value="">全部{{ f.label }}</option>
        <option v-for="s in f.options" :key="s" :value="s">{{ f.field === 'route' ? origin.name + ' → ' : '' }}{{ s }}</option>
      </select>
      <div class="flex min-w-0 items-center gap-1">
        <input v-model="v.from" type="date" aria-label="开始日期" :max="v.to || dateOf(waste.now)">
        至 <input v-model="v.to" type="date" aria-label="结束日期" :min="v.from" :max="dateOf(waste.now)">
      </div>
      <button class="px-1 text-blue-700" @click="Object.assign(v,{ material:'',carrier:'',route:'',state:'',from:'',to:'' })">重置</button>
    </div>
    <dl class="grid grid-cols-2 gap-y-3 border-b border-[#e5e7eb] py-3 sm:grid-cols-4">
      <div v-for="([label,value],i) in stats" :key="label" class="border-r border-slate-100 px-5 last:border-r-0">
        <dt class="text-slate-600">{{ label }}</dt>
        <dd class="mt-1 text-xl font-semibold tabular-nums" :class="i===2 && value ? 'text-amber-700':'text-slate-900'">{{ value }}</dd>
      </div>
    </dl>
    <div class="body">
      <div class="distribution flex min-h-0 min-w-0 flex-col">
        <SiteMap v-if="active" :points="sites.map(s=>s.place)" :active="active.place.name" @choose="select" />
        <div v-else class="grid flex-1 place-items-center p-8 text-slate-500">当前条件下没有匹配的点位</div>
        <section class="site-list">
          <h2 class="flex items-center justify-between px-4 py-3 text-[13px] font-semibold text-slate-950">
            点位清单 <span class="text-xs font-normal text-slate-500">{{ v.from || v.to ? '筛选时段' : '近 ' + waste.rules.days + ' 天' }} · {{ sites.length }} 个点位</span>
          </h2>
          <button v-for="s in sites" :key="s.place.name" :aria-pressed="s === active" class="row" @click="select(s.place.name)">
            <span><b>{{ s.place.name }}</b><small>{{ s.state }} · 待办 {{ s.pending.length }}</small></span>
            <span>{{ s.cars }} 车 / {{ s.trips }} 趟<small>{{ s.cases[0]?.conclusion || s.hits[0].status }}</small></span>
            <span>{{ chinaTime(s.hits[0].trip.stop!.occurredAt).slice(5) }}<small>最近命中</small></span>
            <Icon :svg="strokeIconPaths.chevron" :size="14" />
          </button>
        </section>
      </div>
      <aside v-if="active" ref="rail" class="rail">
        <header class="flex items-center justify-between gap-2">
          <h2 class="text-sm font-semibold text-slate-950">{{ active.place.name }}</h2>
          <button class="flex items-center gap-1 text-blue-700" @click="ask"><Icon :svg="strokeIconPaths.messages" :size="14" />在对话中分析</button>
        </header>
        <p class="mt-2 text-slate-600">{{ active.state }} · {{ active.place.lon.toFixed(5) }}, {{ active.place.lat.toFixed(5) }}</p>
        <p class="mt-1">{{ active.place.radius ? '围栏 ' + active.place.radius : '归并半径 ' + waste.rules.radius }} 米 · {{ active.cars }} 辆车 · {{ active.trips }} 趟 · {{ count(active.hits.map(h=>h.trip.carrier)) }} 家承运商</p>
        <p v-if="active.place.permit" class="mt-1 text-emerald-800">{{ active.place.permit.material }} · {{ active.place.permit.purpose }} · 有效至 {{ active.place.permit.until }}</p>
        <div v-if="current" class="mt-4 border-t border-[#e5e7eb] pt-3">
          <Review :key="current.event" :record="current" />
        </div>
        <h3 class="mt-4 border-t border-[#e5e7eb] pt-3 text-[13px] font-semibold text-slate-900">关联运单 · {{ active.hits.length }}</h3>
        <div v-for="{trip:t,reason,status} in active.hits" :key="t.id" class="border-b border-slate-100 py-3 leading-5">
          <div class="flex items-center justify-between gap-2">
            <strong>{{ t.id }} · {{ t.plate }}</strong>
            <button class="text-blue-700" :aria-label="'查看停车轨迹 '+t.id" @click="detail(t.id)">查看停车轨迹</button>
          </div>
          <p>{{ t.material }} · {{ t.carrier }} · {{ t.weight.toFixed(2) }} 吨</p>
          <p class="text-slate-600">{{ chinaTime(t.stop!.occurredAt) }} · 停留 {{ duration(t,waste.now) }} 分钟</p>
          <button v-if="waste.reviews[t.id]" class="text-blue-700" @click="v.order=t.id;rail?.scrollTo(0,0)">{{ phase(waste.reviews[t.id]) }} · 查看核查记录</button>
          <span v-else>{{ status }} · {{ reason }}</span>
        </div>
      </aside>
    </div>
  </div>
</template>
<style scoped>
.insights { display: flex; flex-direction: column; overflow-y: auto; }
.filters select, .filters input { border: 1px solid #deded9; border-radius: 6px; background-color: #fbfbfa; min-width: 0; height: 32px; padding-inline: 9px; }
.filters select { padding-right: 30px; max-width: 166px; }
.body { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr) 356px; }
.rail { overflow-y: auto; padding: 16px; border-left: 1px solid #e5e7eb; line-height: 1.65; }
.site-list { max-height: 47%; overflow-y: auto; }
.row { display: grid; align-items: center; grid-template-columns: 1.2fr 1fr 1fr auto; gap: 8px; padding: 10px 16px; border-top: 1px solid #eee; width: 100%; text-align: left; }
.row small { display: block; margin-top: 4px; color: #526176; font-size: 11px; }
.row:hover { background: #f8fafc; }
.row[aria-pressed=true] { background: #eff6ff; color: #1d4ed8; box-shadow: inset 3px 0 #2563eb; }
@media(max-width:1080px), (max-height:670px) {
  .body { display: block; flex: none; }
  .rail { border-left: none; border-top: 1px solid #e5e7eb; }
  .site-list { max-height: none; }
  .distribution > :first-child { min-height: 250px; }
}
</style>
