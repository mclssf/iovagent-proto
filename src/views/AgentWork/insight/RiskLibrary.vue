<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { Icon } from '@packages/icon';
import { agentWorkData } from '@/pinia/agentWork';
import { useRiskLibrary } from '@/pinia/riskLibrary';
import { useWaste } from '@/pinia/solidWaste';
import { usePhase1 } from '@/pinia/phase1';
import { convertGpsCoordinates, loadAMap } from '@/utils/amap';
import { evidenceEnterpriseName } from '../waybillEvidence';
import { strokeIconPaths as icons } from '../strokeIconPaths';
import { chinaTime, minute } from '../waste/records';
import { useAgentWorkNav } from '../useAgentWorkNav';
import { ruleText } from './conversation';
import { timeRule } from './assessment';
import { plantStops, stopsAt, type Stop } from './parking';
import type { Point, PlaceDraft, RiskPlace } from './model';
import PointMap from './PointMap.vue';
import PointEditor from './PointEditor.vue';
import './insight.scss';

const work = agentWorkData();
const waste = useWaste();
const monitoring = usePhase1();
const library = useRiskLibrary();
const { goPage } = useAgentWorkNav();
const { query } = useRoute();
const project = { tenant:evidenceEnterpriseName(), project:work.currentProjectId };
const book = library.open(project);
const isPlant = !!work.currentProject.solidWaste && project.project === waste.project;
const recent = ref(query.period !== 'history');
const selectedRoute = ref(String(query.route || ''));
const selectedId = ref(String(query.point || ''));
const editing = ref(false);
const rail = ref<HTMLElement>();
onMounted(() => {
  rail.value?.querySelector('[aria-pressed="true"]')?.scrollIntoView({block:'nearest',inline:'nearest'});
});
const orders = computed(() => new Map(work.currentProjectOrders.map(o => [o.id, o])));
const now = computed(() => isPlant ? waste.now : monitoring.now);
const projected = ref<Record<string,Point>>({});
const gpsStatus = ref('');
const gps = computed(() => monitoring.events.filter(e => e.projectId === project.project &&
  e.type === 'parking' && e.phase === 'started' && e.position &&
  monitoring.orders.some(o => o.projectId === project.project && o.id === e.orderId && o.origin.coordinateSystem !== 'gcj02')));
watch(gps, async (events, _, clean) => {
  if (!events.length) { gpsStatus.value = ''; return; }
  let stale = false;
  clean(() => { stale = true; });
  gpsStatus.value = '正在核对历史停车位置…';
  try {
    const api = await loadAMap();
    if (stale) return;
    const positions = await convertGpsCoordinates(api, events.map(e=>[e.position!.lon,e.position!.lat]));
    if (stale) return;
    projected.value = Object.fromEntries(events.map((e,i)=>[e.id,positions[i]]));
    gpsStatus.value = '';
  } catch {
    if (!stale) gpsStatus.value = '部分停车位置无法转换，未计入统计。';
  }
}, { immediate:true });
const records = computed(() => {
  const rows:Stop[] = isPlant ? plantStops(waste.trips,now.value) : [];
  for (const e of monitoring.events) {
    if (e.projectId !== project.project || e.type !== 'parking' || e.phase !== 'started' || !e.position) continue;
    const order = orders.value.get(e.orderId);
    const record = monitoring.orders.find(o=>o.projectId === e.projectId && o.id === e.orderId);
    if (!order || !record) continue;
    const position:Point = record.origin.coordinateSystem === 'gcj02' ? [e.position.lon,e.position.lat] : projected.value[e.id];
    if (!position) continue;
    const at = e.occurredAt - e.durationMinutes * minute;
    if (at < (record.departedAt || record.enteredAt || record.createdAt) || e.occurredAt > (record.completedAt ?? now.value)) continue;
    rows.push({ id:e.id, order:e.orderId, route:order.route, plate:order.plate, position, at, minutes:e.durationMinutes });
  }
  return rows;
});

// Bring in existing repeat-stop findings once per event, keeping human corrections intact.
if (isPlant) {
  for (const item of waste.findings.values()) {
    const { site, trip, status, reason } = item;
    const route = orders.value.get(trip.id)?.route;
    const place = waste.places.find(p=>p.name === site);
    if (!place || !route || !trip.stop || !['优先核查','待核查'].includes(status)) continue;
    library.put(project,{ route, name:place.name, position:[place.lon,place.lat], radius:place.radius || waste.rules.radius, note:reason },
      trip.id, { evidence:trip.id + ':' + trip.stop.id });
  }
}
const routes = computed(() => [...new Set([...book.places.map(p=>p.route), ...Object.keys(book.rules)])]);
const route = computed(() => routes.value.includes(selectedRoute.value) ? selectedRoute.value : routes.value[0]);
const rules = computed(() => book.rules[route.value]);
const sites = computed(() => book.places.filter(p=>p.route === route.value).map(place => {
  const hits = stopsAt(place,records.value,now.value,recent.value);
  return { place, hits, orders:new Set(hits.map(h=>h.order)).size };
}));
const current = computed(() => sites.value.find(s=>s.place.id === selectedId.value) || sites.value[0]);
const active = computed(() => current.value?.place);
const source = (p:RiskPlace) => p.reported ? (p.evidence.length ? '用户标注 · AI 洞察' : '用户标注') : 'AI 洞察';
watch(route, () => { selectedId.value = ''; });
function update(value:PlaceDraft & {position:Point}, confirm:boolean) {
  if (!active.value) return;
  library.put(project,value,active.value.order,{edit:active.value.id,confirm});
  editing.value = false;
}
function detail(id:string) {
  const order = orders.value.get(id);
  if (!order) return;
  work.setSelectedOrder(order);
  goPage('detail',{ from:'riskPoints', projectId:project.project, orderId:id, point:active.value.id, period:recent.value ? 'recent' : 'history' });
}
</script>

<template>
  <section v-if="routes.length" class="ri library">
    <aside ref="rail">
      <h2><Icon :svg="icons.route" :size="16" />运输线路 <small>{{ routes.length }}</small></h2>
      <button v-for="name in routes" :key="name" class="route" :aria-pressed="route===name" @click="selectedRoute=name">
        <span>{{ name }}</span>
        <small>{{ book.places.filter(p=>p.route===name).length }} 个风险点</small>
      </button>
    </aside>
    <main>
      <header class="ri-row">
        <h2>{{ route }}</h2>
        <div class="period">
          <button :aria-pressed="recent" @click="recent=true">近 30 天</button>
          <button :aria-pressed="!recent" @click="recent=false">全部历史</button>
        </div>
      </header>
      <details v-if="rules" class="policy">
        <summary>线路规则 · {{ rules.area }} · {{ rules.meters }} 米内 · 停车{{ timeRule(rules) }}</summary>
        <p>{{ ruleText(rules) }}</p>
      </details>
      <template v-if="current && active">
        <p v-if="gpsStatus" class="ri-muted" role="status">{{ gpsStatus }}</p>
        <div class="site-row columns"><span>风险点</span><span>来源</span><span>停车次数</span><span>涉及运单</span></div>
        <button v-for="s in sites" :key="s.place.id" class="site-row" :aria-pressed="s.place.id===active.id" @click="selectedId=s.place.id">
          <span>{{ s.place.name }}</span><span>{{ source(s.place) }}</span>
          <span>{{ s.hits.length }} 次</span><span>{{ s.orders }} 单</span>
        </button>
        <section class="location">
          <PointMap :key="active.id" :position="active.position" :radius="active.radius" />
          <div class="info">
            <div class="ri-row"><h2>{{ active.name }}</h2>
              <button class="ri-link" @click="editing=true"><Icon :svg="icons.edit" :size="14" />编辑</button>
            </div>
            <p>{{ active.note || '暂无风险说明' }}</p>
            <p class="ri-muted">经纬度 {{ active.position.join(', ') }} · 半径 {{ active.radius }} 米</p>
            <p v-if="!active.reported" class="ri-muted">AI 发现的停靠线索，尚未确认为高危地点。</p>
          </div>
        </section>
        <h2 class="records">停车明细 <small>{{ current.hits.length }} 次 · {{ current.orders }} 单</small></h2>
        <div v-if="current.hits.length" class="ledger">
          <table>
            <thead><tr><th>运单号</th><th>车牌号</th><th>停车开始时间</th><th>停车时长</th></tr></thead>
            <tbody>
              <tr v-for="hit in current.hits" :key="hit.id">
                <td>
                  <button v-if="!hit.archived && orders.has(hit.order)" class="ri-link" @click="detail(hit.order)">{{ hit.order }}<Icon :size="12" :svg="icons.chevron" /></button>
                  <template v-else>{{ hit.order }} <small>历史档案</small></template>
                </td>
                <td>{{ hit.plate }}</td><td>{{ chinaTime(hit.at) }}</td><td>{{ hit.minutes }} 分钟</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-else class="empty">所选时段内，未找到范围内的在途停车记录。</p>
        <PointEditor v-if="editing" :draft="active" edit :candidate="!active.reported" @close="editing=false" @save="update" />
      </template>
      <p v-else class="empty">这条线路还没有风险点。</p>
    </main>
  </section>
  <div v-else class="ri empty">当前项目暂无风险点或线路规则。</div>
</template>

<style scoped>
.library { display:grid; grid-template-columns:clamp(210px,21%,280px) minmax(0,1fr); flex:1; min-height:0; background:white; }
.library aside, .library main { overflow:auto; scrollbar-width:thin; min-width:0; }
.library aside { background:#fcfcfc; border-right:1px solid var(--line); padding:16px 8px; }
.library h2 { display:flex; align-items:center; gap:8px; }
.library aside h2 { padding:0 8px 12px; }
.library small { color:var(--muted); font-size:12px; font-weight:400; }
.library button:hover { background:#f4f6f8; }
.route { display:grid; width:100%; padding:10px; text-align:left; border-radius:6px; gap:4px; margin-bottom:4px; }
.library button[aria-pressed=true] { background:#edf4ff; color:#245dba; font-weight:500; }
.library main { padding:16px 24px 28px; }
.library header { margin-bottom:14px; flex-wrap:wrap; }
.library header h2 { font-size:16px; line-height:24px; }
.period { display:flex; gap:2px; padding:2px; background:#f3f4f6; border-radius:6px; }
.period button { font-size:13px; color:#566474; height:28px; padding:0 12px; border-radius:4px; }
.period button[aria-pressed=true] { background:white; color:#172b4d; }
.policy { color:#245dba; font-size:13px; margin-bottom:12px; }
.policy p { margin-top:6px; color:#273444; white-space:pre-line; }
.site-row { display:grid; grid-template-columns:minmax(0,2fr) 1.4fr 1fr 1fr; padding:10px 12px; gap:8px; border-bottom:1px solid var(--line); text-align:left; width:100%; align-items:center; }
.columns,.library th { font-size:13px; color:#566474; font-weight:500; background:#f7f8fa; }
.location { display:grid; grid-template-columns:1.1fr 1fr; align-items:center; gap:20px; margin:20px 0; }
.location .rp-map { height:218px; border-radius:6px; }
.info { display:grid; gap:8px; }
.info .ri-row { border-bottom:1px solid var(--line); padding-bottom:8px; }
.records { padding:4px 0 12px; }
.ledger { overflow:auto; }
.library table { width:100%; border-collapse:collapse; white-space:nowrap; text-align:left; }
.library td,.library th { padding:8px 12px; border-bottom:1px solid var(--line); }
.library td { height:42px; }
.empty { padding:60px 16px; text-align:center; color:#566474; }
@media(max-width:1050px) {
  .location { grid-template-columns:1fr; gap:8px; }
  .library main { padding:16px; }
}
@media(max-width:820px) {
  .library { display:flex; flex-direction:column; }
  .library aside { display:flex; gap:6px; flex:none; border-bottom:1px solid var(--line); padding:8px; }
  .library aside h2 { display:none; }
  .route { width:auto; padding:6px 10px; margin:0; white-space:nowrap; }
  .site-row { padding:8px 4px; font-size:13px; grid-template-columns:1.5fr 1.1fr 54px 54px; gap:4px; }
}
</style>
