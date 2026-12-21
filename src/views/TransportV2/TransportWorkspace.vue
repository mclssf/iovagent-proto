<script lang="ts" setup>
import PreparationPanel from '@/views/TransportV2/PreparationPanel.vue';
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { convertGpsCoordinates, loadAMap, searchDrivingRoute, type AMapCoordinate } from '@/utils/amap';
import { transportStages } from './stages';
import { orderViolation } from './eventEngine';
import NodePlanEditor from './NodePlanEditor.vue';

import { scenarios, useTransportV2 } from '@/pinia/transportV2';
import { agentWorkData } from '@/pinia/agentWork';
import type { TransportFact, TransportNode, TransportWaybill } from '@/views/AgentWork/interface';
const route = useRoute(); const router = useRouter(); const store = useTransportV2(); const work = agentWorkData();
const search = ref(''); const scenarioFilter = ref(''); const tab = ref('运输事件'); const eventView = ref<'agent' | 'rule'>('agent'); const onlyAbnormal = ref(false); const importOpen = ref(false); const raw = ref('新单001,沪A12345,多装多卸'); const importResults = ref<string[]>([]); const selectedNode = ref('');
const mode = computed(() => route.path.endsWith('/detail') ? 'detail' : 'orders');
const orders = computed(() => store.orders.filter((o) => o.projectId === work.currentProjectId && (!search.value || `${o.id} ${o.plate} ${o.scenario}`.includes(search.value)) && (!scenarioFilter.value || o.scenario === scenarioFilter.value) && (!phaseFilter.value||o.phase===phaseFilter.value) && (!riskFilter.value||o.facts.some(f=>!f.retired&&riskLabel(f)===riskFilter.value)) && (!pendingOnly.value||o.facts.some(f=>!f.retired&&riskLabel(f)==='高风险'))));
const phaseFilter=ref('');
const pendingOnly=ref(false);const riskFilter=ref(['异常','待复核','预警'].includes(String(route.query.risk||''))?'高风险':String(route.query.risk||''));
function riskCount(value:string){return baseOrders.value.filter(o=>o.facts.some(f=>!f.retired&&riskLabel(f)===value)).length;}
const baseOrders=computed(()=>store.orders.filter(o=>o.projectId===work.currentProjectId));
const selected = computed(() => store.orders.find((o) => o.id === route.query.orderId && o.projectId === work.currentProjectId) ?? (route.query.orderId ? undefined : orders.value[0]));
type EventStage = 'created' | 'loading' | 'in_transit' | 'arrived' | 'completed';
const eventStages: { id: EventStage; label: string }[] = [
  { id: 'created', label: '运单创建' }, { id: 'loading', label: '装货中' },
  { id: 'in_transit', label: '在途' }, { id: 'arrived', label: '已到达' },
  { id: 'completed', label: '已完成' },
];
function firstTime(values: (string | undefined)[]) { return values.filter((value): value is string => Boolean(value)).sort()[0] || ''; }
function lastTime(values: (string | undefined)[]) { return values.filter((value): value is string => Boolean(value)).sort().at(-1) || ''; }
const eventTimes = computed(() => {
  const order = selected.value;
  if (!order) return { created: '', loading: '', in_transit: '', arrived: '', completed: '' };
  const loads = order.nodes.filter(node => node.role === '装货');
  const unloads = order.nodes.filter(node => node.role === '卸货');
  return {
    created: order.recordedAt,
    loading: firstTime(loads.map(node => node.arrived || node.started)),
    in_transit: loads.length && loads.every(node => node.departed) ? lastTime(loads.map(node => node.departed)) : '',
    arrived: firstTime(unloads.map(node => node.arrived || node.started)),
    completed: unloads.length && unloads.every(node => node.departed || node.finished) ? lastTime(unloads.map(node => node.departed || node.finished)) : '',
  };
});
const currentEventStage = computed<EventStage>(() => {
  const times = eventTimes.value;
  return [...eventStages].reverse().find(stage => times[stage.id])?.id || 'created';
});
function eventStageForFact(fact: TransportFact): EventStage {
  if (/未抵达起点|未经过起始地/.test(fact.kind)) return 'created';
  if (/晚发/.test(fact.kind)) return 'loading';
  if (/晚到|未抵达终点|未经过目的地/.test(fact.kind)) return 'arrived';
  const time = Date.parse(fact.time.replace(' ', 'T') + '+08:00');
  for (const stage of [...eventStages].reverse()) {
    const stageTime = eventTimes.value[stage.id];
    if (stageTime && time >= Date.parse(stageTime.replace(' ', 'T') + '+08:00')) return stage.id;
  }
  return 'created';
}
const visibleFacts = computed(() => selected.value?.facts.filter(fact => !onlyAbnormal.value || (!fact.retired && riskLabel(fact) === '高风险')).sort((a, b) => a.time.localeCompare(b.time)) ?? []);
function stageFacts(stage: EventStage) { return visibleFacts.value.filter(fact => eventStageForFact(fact) === stage); }
function stageNodesForEvent(stage: EventStage) {
  if (stage === 'loading' || stage === 'in_transit') return selected.value?.nodes.filter(node => node.role === '装货') ?? [];
  if (stage === 'arrived' || stage === 'completed') return selected.value?.nodes.filter(node => node.role === '卸货') ?? [];
  return [];
}
function eventParameters(fact: TransportFact) {
  if (/停车|离线|定位更新中断/.test(fact.kind)) return `${fact.place} · 持续${fact.duration}分钟`;
  if (/偏离/.test(fact.kind)) return fact.place;
  if (/天气/.test(fact.kind)) return fact.weatherType || fact.evidence;
  return '';
}
function riskLabel(fact: TransportFact) { return fact.verdict === '合理' ? '低风险' : '高风险'; }
function judgmentBasis(fact: TransportFact) {
  if (fact.verdict === '合理') return fact.reason || fact.evidence;
  const evidence = fact.evidence.replace(/[。；\s]+$/u, '');
  if (/停车/.test(fact.kind)) return `${evidence}；缺少设施内位置、停靠用途或时长合理性的完整证据，按高风险记录。`;
  if (/离线|定位更新中断/.test(fact.kind)) return `${evidence}；缺少独立心跳及恢复轨迹证据，按高风险记录。`;
  return fact.reason || fact.evidence;
}
const stages=computed(()=>selected.value?transportStages(selected.value,store.effective(selected.value.projectId)):[]);
const mapEl = ref<HTMLDivElement>(); let map: AMap.Map | undefined; let mapInfo: AMap.InfoWindow | undefined;
const mapFailure = ref(false); const routeFallback = ref(false); const routeError = ref(''); const routeDistance = ref(''); const routeDuration = ref(''); const selectedFact = ref(''); let mapRevision=0;
const mapTargets = new Map<string, { position: AMapCoordinate; content: HTMLElement }>();
const demoFactLocations: Record<string, AMapCoordinate> = {
  苏州高速服务区: [120.47, 31.52], 常州高速路段: [119.96, 31.78], 非合同物流园: [119.62, 31.82],
};
function factLocation(fact: TransportFact, order: TransportWaybill): AMapCoordinate | undefined {
  if(Number.isFinite(fact.lon)&&Number.isFinite(fact.lat))return [fact.lon!,fact.lat!];
  const node=order.nodes.find(n=>n.id===fact.nodeId||n.name===fact.place);
  if(node)return [node.lon,node.lat];
  return order.id.startsWith('V2-WB') ? demoFactLocations[fact.place] : undefined;
}
function locatedFacts(order: TransportWaybill) { return order.facts.filter(f=>factLocation(f,order)); }
function routeEndpoints(nodes: TransportNode[]) {
  const startIndex=nodes.findIndex(node=>node.role==='装货');
  const endOffset=[...nodes].reverse().findIndex(node=>node.role==='卸货');
  const endIndex=endOffset<0 ? -1 : nodes.length-1-endOffset;
  return startIndex>=0&&endIndex>=0&&startIndex!==endIndex ? [startIndex,endIndex] as const : undefined;
}
function formatRouteDuration(seconds: number) {
  const hours=Math.floor(seconds/3600); const minutes=Math.round((seconds%3600)/60);
  return `${hours}h ${minutes}m`;
}
function routeErrorMessage(error: unknown) {
  const code=error instanceof Error ? error.message.toUpperCase() : '';
  if(code.includes('INVALID_USER_SCODE'))return '高德安全密钥校验失败';
  if(code.includes('INVALID_USER_DOMAIN'))return `${window.location.hostname} 未加入高德 Key 的域名白名单`;
  if(code.includes('USERKEY_PLAT_NOMATCH'))return '高德 Key 的平台类型不匹配';
  if(code.includes('INSUFFICIENT_PRIVILEGES')||code.includes('SERVICE_NOT_AVAILABLE'))return '高德 Key 未开通路线规划服务';
  if(code.includes('NO_ROADS_NEARBY'))return '起点或终点附近未找到道路';
  return '请检查高德路线规划请求';
}

function mapPopup(title: string, description: string, meta: string) {
  const root = document.createElement('div'); root.className = 'transport-map-popup';
  const heading = document.createElement('b'); heading.textContent = title;
  const body = document.createElement('p'); body.textContent = description;
  const footer = document.createElement('span'); footer.textContent = meta;
  root.append(heading, body, footer); return root;
}
function mapPin(tone: string) {
  const root = document.createElement('div'); root.className = 'transport-map-marker';
  const pin = document.createElement('div'); pin.className = `transport-map-pin transport-map-pin--${tone}`;
  root.append(pin); return root;
}
function factTone(fact: TransportFact) {
  if (/轨迹|定位|偏移/.test(fact.kind)) return 'risk';
  return fact.verdict === '合理' ? 'warn' : 'stop';
}
function openMapTarget(id: string) {
  const target = mapTargets.get(id); if (!map || !target || !mapInfo) return;
  map.setZoomAndCenter(Math.max(map.getZoom(), 11), target.position);
  mapInfo.setContent(target.content); mapInfo.open(map, target.position);
}
function selectMapNode(id: string) { selectedNode.value = selectedNode.value === id ? '' : id; selectedFact.value = ''; if (selectedNode.value) openMapTarget(`node:${id}`); else mapInfo?.close(); }
function selectMapFact(id: string) { selectedFact.value = selectedFact.value === id ? '' : id; selectedNode.value = ''; if (selectedFact.value) openMapTarget(`fact:${id}`); else mapInfo?.close(); }
async function drawMap() {
  const revision=++mapRevision;mapInfo?.close();mapInfo=undefined;map?.destroy();map=undefined;mapTargets.clear();mapFailure.value=false;routeFallback.value=false;routeError.value='';routeDistance.value='';routeDuration.value='';await nextTick();
  if(!mapEl.value||!selected.value||mode.value!=='detail')return;
  const order=selected.value;
  try {
    const amap=await loadAMap(['AMap.Driving', 'AMap.ToolBar']);
    const eventFacts=locatedFacts(order);
    const allPoints=await convertGpsCoordinates(amap,[...order.nodes.map(n=>[n.lon,n.lat] as AMapCoordinate),...eventFacts.map(f=>factLocation(f,order)!)]);
    if(revision!==mapRevision||!mapEl.value)return;
    const nodePoints=allPoints.slice(0,order.nodes.length); const factPoints=allPoints.slice(order.nodes.length);
    map=new amap.Map(mapEl.value,{zoom:7,center:nodePoints[0],mapStyle:'amap://styles/whitesmoke',viewMode:'2D'});
    map.addControl(new amap.ToolBar({position:'RB'}));
    mapInfo=new amap.InfoWindow({anchor:'bottom-center',offset:new amap.Pixel(0,-14)});

    const endpoints=routeEndpoints(order.nodes);
    if(endpoints){
      const [startIndex,endIndex]=endpoints;
      try {
        const planned=await searchDrivingRoute(amap,[nodePoints[startIndex]!,nodePoints[endIndex]!]);
        if(revision!==mapRevision)return;
        routeDistance.value=`${Math.round(planned.distance/1000).toLocaleString()} km`;
        routeDuration.value=formatRouteDuration(planned.duration);
        const routeShadow=new amap.Polyline({path:planned.path,strokeColor:'#ffffff',strokeOpacity:.9,strokeWeight:9});
        const routeLine=new amap.Polyline({path:planned.path,strokeColor:'#0f172a',strokeOpacity:.9,strokeWeight:5});
        map.add([routeShadow,routeLine]);
        map.setFitView([routeShadow],false,[45,45,45,45]);
      } catch(error) {routeFallback.value=true;routeError.value=routeErrorMessage(error);}
    }

    order.nodes.forEach((node,i)=>{
      const position=nodePoints[i]!;
      const isFirstLoad=node.role==='装货'&&!order.nodes.slice(0,i).some(n=>n.role==='装货');
      const isLastUnload=node.role==='卸货'&&!order.nodes.slice(i+1).some(n=>n.role==='卸货');
      const tone=node.role==='装货'?'start':node.role==='卸货'?'end':node.role==='限制'?'risk':node.role==='建议'?'warn':'current';
      const title=`${isFirstLoad?'起始地 · ':isLastUnload?'目的地 · ':''}${node.role} · ${node.name}`;
      const content=mapPopup(title,`${node.status} · 计划 ${node.planned||'未设置'}`,`${node.lat.toFixed(4)}, ${node.lon.toFixed(4)}`);
      const marker=new amap.Marker({position,content:mapPin(tone),anchor:'center',title,zIndex:100});
      marker.setLabel({content:title,direction:'top',offset:new amap.Pixel(0,-8)});
      marker.on('click',()=>{selectedNode.value=node.id;selectedFact.value='';openMapTarget(`node:${node.id}`);});
      mapTargets.set(`node:${node.id}`,{position,content});map!.add(marker);
    });
    eventFacts.forEach((fact,i)=>{
      const position=factPoints[i]!; const title=`${fact.kind} · ${fact.place}`;
      const hasGps=Number.isFinite(fact.lon)&&Number.isFinite(fact.lat);
      const location=factLocation(fact,order)!;
      const content=mapPopup(title,`${fact.time} · ${fact.duration} 分钟 · ${riskLabel(fact)}。${judgmentBasis(fact)}`,`${hasGps?'事件坐标':'节点或演示位置'} · ${location[1].toFixed(4)}, ${location[0].toFixed(4)}`);
      const marker=new amap.Marker({position,content:mapPin(factTone(fact)),anchor:'center',title,zIndex:120});
      marker.setLabel({content:title,direction:'top',offset:new amap.Pixel(0,-8)});
      marker.on('click',()=>{selectedFact.value=fact.id;selectedNode.value='';openMapTarget(`fact:${fact.id}`);});
      mapTargets.set(`fact:${fact.id}`,{position,content});map!.add(marker);
    });
    map.setFitView(undefined,false,[45,45,45,45]);
    if(selectedNode.value)openMapTarget(`node:${selectedNode.value}`);
    else if(selectedFact.value)openMapTarget(`fact:${selectedFact.value}`);
  }catch{if(revision===mapRevision)mapFailure.value=true;}
}
watch([selected, mode, ()=>selected.value?.nodes.map(n=>`${n.id}:${n.role}:${n.lon}:${n.lat}`).join('|')], drawMap, { immediate: true });
watch(()=>selected.value?.facts.map(f=>`${f.id}:${f.verdict}:${f.lat}:${f.lon}`).join('|'),()=>{if(mode.value==='detail')drawMap();});
onBeforeUnmount(() => {mapRevision++;mapInfo?.close();map?.destroy();mapTargets.clear();});
async function readFile(event: Event) { const file=(event.target as HTMLInputElement).files?.[0]; if(file) { raw.value=await file.text(); importResults.value=[]; } }
function loadName(order: TransportWaybill) { return order.nodes.find(node => node.role === '装货')?.name || '未填装货地'; }
function unloadName(order: TransportWaybill) { return [...order.nodes].reverse().find(node => node.role === '卸货')?.name || '未填卸货地'; }
function liveStatus(order: TransportWaybill) { return transportStages(order, store.effective(order.projectId)).find(stage => stage.status === '进行中')?.name || order.phase; }
function stageNodes(stageId: string) {
  const roles = stageId === 'departure' ? ['装货'] : stageId === 'arrival' ? ['卸货'] : ['必经', '建议', '限制'];
  return selected.value?.nodes.filter(node => (roles as TransportNode['role'][]).includes(node.role)) || [];
}
function actualTime(node: TransportNode) {
  if (node.arrived && node.departed) return `${node.arrived} 至 ${node.departed}`;
  return node.departed || node.finished || node.arrived || node.started || '未发生';
}
function nodeTimeout(node: TransportNode) {
  if (!selected.value || !['装货','卸货'].includes(node.role)) return false;
  const policy = store.effective(selected.value.projectId);
  if (!(node.role==='装货'?policy.loadNodeTimeoutEnabled:policy.unloadNodeTimeoutEnabled)) return false;
  const start = Date.parse((node.arrived || node.started || '').replace(' ', 'T') + '+08:00');
  const end = Date.parse((node.departed || node.finished || new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}).format(store.monitorNow)).replace(' ', 'T') + '+08:00');
  return Number.isFinite(start) && Number.isFinite(end) && (end - start) / 60000 > (node.role==='装货'?policy.loadNodeTimeoutMinutes:policy.unloadNodeTimeoutMinutes);
}
function nodeSequence(node: TransportNode) {
  if (!selected.value || node.status === '待执行') return '';
  return orderViolation(store.effective(selected.value.projectId), selected.value.nodes, node.id);
}
function detail(id: string) { tab.value = '运输事件'; selectedNode.value = ''; selectedFact.value = ''; router.push({ path: '/index/transport/detail', query: { orderId: id } }); }
</script>
<template>
  <div class="v2-page" :class="{'transport-detail':mode==='detail','transport-orders':mode==='orders'}">
    <header><h1>{{ mode === 'detail' ? '运单详情' : '运单列表' }}</h1><span class="muted">V2.2 · 本地演示</span><button v-if="mode === 'detail'" @click="router.push('/index/transport/orders')">返回运单列表</button><button v-else @click="importOpen = true">导入运单</button></header>
    <template v-if="mode !== 'detail'">
      <div class="execution-strip"><button @click="phaseFilter='';riskFilter='';pendingOnly=false">全部运单<strong>{{baseOrders.length}}</strong></button><button @click="phaseFilter='执行中'">执行中<strong>{{baseOrders.filter(o=>o.phase==='执行中').length}}</strong></button><button @click="pendingOnly=!pendingOnly" :class="{active:pendingOnly}">需关注<strong>{{baseOrders.filter(o=>o.facts.some(f=>!f.retired&&riskLabel(f)==='高风险')).length}}</strong></button><button v-for="risk in ['高风险','低风险']" :key="risk" :class="{active:riskFilter===risk}" @click="riskFilter=riskFilter===risk?'':risk">{{risk}}<strong>{{riskCount(risk)}}</strong></button></div>
      <div class="v2-toolbar"><input v-model="search" aria-label="搜索运单" placeholder="运单号 / 车牌 / 场景"/><select v-model="scenarioFilter" aria-label="运输场景"><option value="">全部场景</option><option v-for="s in scenarios" :key="s">{{ s }}</option></select><select v-model="phaseFilter" aria-label="执行状态"><option value="">全部执行状态</option><option>未开始</option><option>执行中</option><option>已结束</option><option>待核验</option></select><select v-model="riskFilter" aria-label="风险结论"><option value="">全部风险结论</option><option>高风险</option><option>低风险</option></select><span>{{ orders.length }} 单 · {{ orders.filter(o => !o.initialized).length }} 待初始化 · {{ orders.filter(o => o.monitor === '失败').length }} 监听失败</span></div>
      <div class="v2-table"><table v-if="mode === 'orders'"><thead><tr><th>车牌</th><th>路线</th><th>状态</th><th>风险结论</th><th></th></tr></thead><tbody><tr v-for="o in orders" :key="o.id"><td class="plate-cell"><strong>{{ o.plate }}</strong><small>{{ o.id }}</small></td><td class="route-cell">{{ loadName(o) }} → {{ unloadName(o) }}<small>{{ o.scenario }}</small></td><td class="status-cell"><strong>{{ liveStatus(o) }}</strong><small>{{ o.initialized ? o.monitor : '待初始化' }}</small></td><td><span v-for="risk in ['高风险','低风险'].filter(r=>o.facts.some(f=>!f.retired&&riskLabel(f)===r))" :key="risk" class="risk-label">{{risk}} {{o.facts.filter(f=>!f.retired&&riskLabel(f)===risk).length}} </span><small v-if="!o.facts.some(f=>!f.retired&&riskLabel(f)==='高风险')">无高风险异常</small></td><td><button @click="detail(o.id)">查看详情</button></td></tr></tbody></table>
      <p v-if="!orders.length" class="empty">暂无匹配运单，可调整筛选或先导入。</p></div>
    </template>
    <template v-else-if="selected">
      <div class="v2-summary"><strong>{{ selected.id }} · {{ selected.plate }}</strong><span>{{ selected.scenario }}</span><span>{{ selected.phase }}</span><span>监听：{{ selected.monitor }}</span><select :value="selected.id" aria-label="切换场景运单" @change="detail(($event.target as HTMLSelectElement).value)"><option v-for="o in orders" :key="o.id" :value="o.id">{{ o.id }} · {{ o.scenario }}</option></select></div>
      <div class="detail-workspace">
        <section class="detail-map-panel" aria-label="运单地图"><header class="detail-panel-header"><h2>地图轨迹</h2><span class="muted">{{selected.nodes.length}} 个节点 · {{locatedFacts(selected).length}} 个事件标注</span></header><div class="detail-map-body"><div ref="mapEl" class="v2-map"></div><div class="map-route-caption"><strong>{{loadName(selected)}} → {{unloadName(selected)}}</strong><small>{{selected.plate}} · {{selected.scenario}}</small><small v-if="routeDistance">道路规划 · {{routeDistance}} · {{routeDuration}}</small><small v-else-if="routeFallback">道路规划未返回：{{routeError}}</small></div><div v-if="mapFailure" class="map-fallback"><strong>地图暂不可用</strong><small>节点位置与运输进度仍可查看</small></div></div></section>
        <section class="detail-information-panel" aria-label="运输事件与运单详情"><header class="detail-panel-header detail-event-header"><h2>运输事件</h2><button v-if="tab==='运输事件'" class="detail-event-filter" :class="{active:onlyAbnormal}" @click="onlyAbnormal=!onlyAbnormal">{{onlyAbnormal?'查看全部':'只看异常事件'}}</button></header><nav class="detail-tabs" aria-label="运单详情标签"><button v-for="t in ['运输事件','运输执行','初始化与纠正','通知处置','原始来源']" :key="t" :class="{active:tab===t}" @click="tab=t">{{t}}</button></nav><div v-if="tab==='运输事件'" class="detail-event-view" role="group" aria-label="事件判断方式"><button :class="{active:eventView==='agent'}" @click="eventView='agent'">智能体判断</button><button :class="{active:eventView==='rule'}" @click="eventView='rule'">规则判断</button></div><div class="detail-tab-body" :class="{'detail-event-list':tab==='运输事件'}">
      <template v-if="tab==='运输事件'">
        <article v-for="stage in eventStages.filter(item => !onlyAbnormal || stageFacts(item.id).length)" :key="stage.id" class="transport-event-card" :class="{chosen:currentEventStage===stage.id}">
          <div class="transport-event-heading">
            <strong>{{stage.label}}</strong>
            <span v-if="stage.id==='created'" class="transport-stage-hint">待发车</span>
            <span v-if="currentEventStage===stage.id" class="transport-stage-hint">当前状态</span>
            <time>{{eventTimes[stage.id] || '未发生'}}</time>
          </div>
          <p>触发方式：{{stage.id==='created' ? selected.source : eventTimes[stage.id] ? '运输节点记录' : '尚未触发'}}</p>
          <p v-if="stage.id==='in_transit'||stage.id==='arrived'">计划{{stage.id==='in_transit' ? lastTime(stageNodesForEvent(stage.id).map(node => node.planned)) || '未设置' : firstTime(stageNodesForEvent(stage.id).map(node => node.planned)) || '未设置'}}</p>
          <p v-if="stage.id==='loading'||stage.id==='in_transit'||stage.id==='arrived'||stage.id==='completed'">{{stage.id==='loading'?'进入起始地':stage.id==='in_transit'?'离开起始地':stage.id==='arrived'?'进入目的地':'离开目的地'}}：未发生</p>
          <p v-if="stageNodesForEvent(stage.id).length>1" class="transport-stage-nodes">{{stageNodesForEvent(stage.id).map(node => `${node.name}（${node.status}）`).join('、')}}</p>
          <article v-for="fact in stageFacts(stage.id)" :key="fact.id" class="transport-fact-card" :class="eventView==='rule'?'risk-neutral':riskLabel(fact)==='高风险'?'risk-high':'risk-low'">
            <div class="transport-event-heading">
              <button @click="selectMapFact(fact.id)">{{fact.kind}}</button>
              <span v-if="eventView==='agent'" class="fact-verdict">{{riskLabel(fact)}}</span><span v-if="fact.retired" class="transport-stage-hint">已停用</span>
              <time>{{fact.time}}</time>
            </div>
            <p v-if="eventParameters(fact)" class="transport-fact-line" :title="eventParameters(fact)">{{eventParameters(fact)}}</p>
            <p v-if="eventView==='agent' && /停车|离线|定位更新中断/.test(fact.kind)" class="transport-fact-line" :title="judgmentBasis(fact)">研判依据：{{judgmentBasis(fact)}}</p>
          </article>
        </article>
        <p v-if="onlyAbnormal&&!visibleFacts.length" class="empty">暂无异常事件</p>
      </template>

      <p v-if="store.error" role="alert" class="error">{{ store.error }}</p>
      <template v-if="tab==='运输执行'">
        <p v-if="stages.some(stage => stage.judgment.includes('超时')) || selected.nodes.some(node => nodeTimeout(node) || nodeSequence(node))" class="error" role="status">有超时异常或顺序异常，已标在对应阶段和节点上。</p>
        <div class="execution-content">
          <section>
            <div class="section-head"><h2>运输执行</h2><NodePlanEditor :order-id="selected.id" /></div>
            <ol class="bill-steps">
              <li v-for="stage in stages" :key="stage.id" :class="{ alert: stage.judgment.includes('超时') }">
                <div class="step-head"><strong>{{ stage.name }}</strong><span>{{ stage.status }}</span><em v-if="stage.judgment.includes('超时')">超时异常</em></div>
                <p>{{ stage.judgment }}</p>
                <ol>
                  <li v-for="node in stageNodes(stage.id)" :key="node.id" :class="{ chosen: selectedNode === node.id, alert: nodeTimeout(node) || nodeSequence(node) }">
                    <button class="text-button" @click="selectedNode = selectedNode === node.id ? '' : node.id">{{ node.role }}　{{ node.name }}</button>
                    <span>{{ node.status }}</span>
                    <em v-if="nodeTimeout(node)">超时异常</em>
                    <em v-if="nodeSequence(node)">顺序异常</em>
                    <small>计划时间 {{ node.planned || '未排' }}</small>
                    <small>实际时间 {{ actualTime(node) }}</small>
                    <small v-if="nodeSequence(node)">{{ nodeSequence(node) }}</small>
                    <button v-if="node.status !== '已完成' && ['装货','卸货','必经'].includes(node.role)" @click="store.completeNode(selected.id, node.id)">确认节点完成</button>
                  </li>
                </ol>
              </li>
            </ol>
            <template v-if="selected.legs.length"><h2>分段</h2><div v-for="leg in selected.legs" :key="leg.id" class="v2-row"><strong>{{ leg.name }}</strong><span>{{ leg.status }}</span><small>{{ leg.plate }}</small><button v-if="leg.status !== '已完成'" @click="store.completeLeg(selected.id, leg.id)">确认分段完成</button></div></template>
          </section>

        </div>
      </template>

      <section v-if="(selected.scenario==='循环单'||store.effective(selected.projectId).cycle) && tab==='初始化与纠正'"><h2>循环监控边界</h2><label>当前趟次<input type="number" min="1" v-model.number="selected.cycleIndex"/></label><label>循环总次数<input type="number" min="1" v-model.number="selected.cycleLimit"/></label><label>循环结束时间<input type="datetime-local" :value="selected.cycleEnd?.replace(' ','T')" @change="selected.cycleEnd=($event.target as HTMLInputElement).value.replace('T',' ')"/></label><p>达到次数或结束时间中的任一条件即停止。未配置边界时不生成下一趟。</p><p v-if="selected.nextOrderId">下一趟：<button @click="detail(selected.nextOrderId!)">{{selected.nextOrderId}}</button></p></section>
      <template v-if="tab==='初始化与纠正'"><PreparationPanel :key="selected.id" :order-id="selected.id"/><p>初始化：{{ selected.initialized ? '已完成' : '待初始化' }} · {{ selected.history }}</p><p>录入 {{ selected.recordedAt }} / 实际发车 {{ selected.actualStart }}</p><article v-for="p in selected.proposals" :key="p.id" class="v2-row"><h2>{{ p.title }}</h2><p>原始值：{{ p.original }}</p><p>推断值：{{ p.inferred }}</p><p>依据：{{ p.evidence }}</p><button :disabled="p.accepted" @click="store.accept(selected.id,p.id)">{{ p.accepted ? '已确认，原始记录保留' : '确认提案' }}</button></article></template>
      <template v-if="tab==='通知处置'"><p>所有发送均为本地模拟，不向外部发送消息。</p><article v-for="n in store.notices.filter(n=>n.orderId===selected.id)" :key="n.id" class="v2-row"><p>{{ n.content }}</p><span>{{ n.status }}</span><button :disabled="n.status!=='待确认'" @click="n.status='模拟发送成功'">确认并模拟发送</button></article><article v-for="f in selected.facts.filter(f=>f.verdict==='异常')" :key="f.id" class="v2-row"><strong>{{ f.place }}</strong><span>{{ f.disposition }}</span><button @click="f.disposition='处理中'">开始处理</button><button @click="f.disposition='已结案'">确认结案</button></article></template>
      <template v-if="tab==='原始来源'"><p>来源：{{ selected.source }}</p><p>来源单号：{{ selected.id }} · 原始录入时间 {{ selected.recordedAt }}</p><p>演示记录；实际位置、历史轨迹和设备心跳未接入生产服务。</p></template>
        </div></section>
      </div>
    </template><p v-else class="empty">当前项目无运单，请先导入。</p>
    <div v-if="importOpen" class="v2-overlay"><section class="v2-dialog" role="dialog" aria-modal="true" aria-label="导入与校验"><h2>导入与逐行校验</h2><p>每行：运单号,车牌,场景。支持全部九种场景；提交后执行运单清洗、状态核验和监听交接。</p><label>读取CSV文件<input type="file" accept=".csv,.txt" @change="readFile"/></label><label>运单数据<textarea v-model="raw" rows="5"/></label><button @click="importResults=store.importRows(raw,work.currentProjectId)">校验并建立草稿</button><p v-for="r in importResults" :key="r">{{ r }}</p><button @click="importOpen=false; importResults=[]">关闭</button></section></div>
  </div>
</template>
<style src="./transport.css"></style>
<style>
.plate-cell strong, .status-cell strong { font-size: 13px; font-weight: 600; letter-spacing: 0; }
.route-cell { font-weight: 600; }
.section-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.bill-steps, .bill-steps ol { list-style: none; margin: 0; padding: 0; }
.bill-steps { border-left: 2px solid #2e5d8c; margin-left: 8px; }
.bill-steps > li { position: relative; padding: 0 0 18px 16px; }
.bill-steps > li::before, .bill-steps ol li::before { content: ""; position: absolute; width: 8px; height: 8px; border-radius: 50%; background: #fff; border: 2px solid #2e5d8c; }
.bill-steps > li::before { left: -6px; top: 6px; }
.bill-steps ol { margin: 8px 0 0 8px; border-left: 1px solid #dce2e9; }
.bill-steps ol li { position: relative; padding: 0 0 12px 14px; }
.bill-steps ol li::before { left: -6px; top: 8px; border-color: #8aa0b5; }
.bill-steps .alert > .step-head em, .bill-steps ol li.alert em { color: #9a3412; font-style: normal; font-weight: 650; margin-left: 8px; }
.bill-steps small { display: block; color: #546176; }
.step-head { display: flex; gap: 10px; align-items: baseline; }
</style>

<style scoped>
.transport-detail{display:flex;flex-direction:column;overflow:hidden;gap:12px;background:#f7f7f5;padding:0;height:100%;min-height:0}
.transport-detail>header{margin:0;background:white;min-height:48px;padding:0 16px;flex-shrink:0;border:1px solid #deded9;border-radius:6px}
.transport-detail>.v2-summary{margin:0;padding:12px 16px;gap:8px 16px;border:1px solid #deded9;border-radius:6px;background:white;flex-shrink:0;font-size:12px}
.transport-detail>.v2-summary>strong{font-size:14px;color:#1e293b}.transport-detail>.v2-summary>select{margin-left:auto;max-width:100%}
.detail-workspace{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,.85fr);gap:16px;flex:1;min-height:0}
.detail-map-panel,.detail-information-panel{border:1px solid #deded9;border-radius:6px;background:white;min-width:0;min-height:0;overflow:hidden;display:flex;flex-direction:column}
.detail-panel-header{min-height:48px;flex-shrink:0;display:flex;align-items:center;padding:0 16px;margin:0!important;border-bottom:1px solid #e2e2dc!important}
.detail-map-body{position:relative;flex:1;min-height:220px;background:#f2f3f1;overflow:hidden}.detail-map-body>.v2-map{position:absolute;inset:0;width:100%;height:100%;border:0;border-radius:0}
.map-route-caption{position:absolute;left:12px;top:12px;right:12px;z-index:2;width:fit-content;max-width:calc(100% - 24px);padding:8px 10px;background:#fffffff0;border:1px solid #deded9;border-radius:6px;font-size:12px;pointer-events:none}.map-route-caption strong{font-weight:500;overflow-wrap:anywhere}.map-route-caption small{margin-top:2px}
.detail-map-body>.map-fallback{background:#f1f3f2;gap:4px;color:#68717d;font-size:13px}.detail-map-body>.map-fallback strong{font-weight:500}
.detail-event-header{justify-content:space-between}.detail-event-header h2{font-size:14px;font-weight:600;margin:0}.detail-event-filter{border:1px solid #deded9;border-radius:5px;background:#fff;padding:5px 9px;font-size:12px;color:#475569}.detail-event-filter.active{color:#b91c1c}
.detail-event-view{display:flex;flex-shrink:0;margin:0 12px 10px;padding:3px;border-radius:6px;background:#f2f2ef;font-size:12px}.detail-event-view button{flex:1;border:0;border-radius:4px;background:transparent;padding:7px;color:#647083}.detail-event-view button.active{background:#fff;color:#202833}
.detail-event-list{display:flex;flex-direction:column;gap:12px;padding:0 12px 12px}
.transport-event-card{border:1px solid #deded9;border-radius:6px;padding:12px;background:#fff}
.transport-event-card.chosen{border-color:#94a3b8}
.transport-event-heading{display:flex;align-items:center;gap:8px;min-width:0}
.transport-event-heading strong,.transport-event-heading button{color:#1e293b;font-size:13px;font-weight:600}
.transport-event-heading button{border:0;background:none;padding:0;margin:0;text-align:left}
.transport-event-heading button:hover{text-decoration:underline}
.transport-event-heading time{margin-left:auto;flex-shrink:0;color:#64748b;font-size:11px}
.transport-stage-hint,.fact-verdict{border-radius:4px;background:#f1f2ef;padding:1px 5px;color:#64748b;font-size:11px;white-space:nowrap}
.transport-event-card>p,.transport-fact-card>p{margin:5px 0 0;color:#64748b;font-size:12px;line-height:1.6}
.transport-stage-nodes{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.transport-fact-card{margin-top:10px;padding:10px 12px;border:1px solid #e2e2dc;border-radius:5px;background:#fff}
.transport-fact-card.risk-high{background:#fff8f7;border-color:#f0d7d2}
.transport-fact-card.risk-low{background:#f7fafc;border-color:#dce5ec}
.transport-fact-card.risk-review{background:#fffaf3;border-color:#f1dfbf}
.transport-fact-card.risk-neutral{background:#fff;border-color:#e2e2dc}
.transport-fact-card.risk-high .fact-verdict{background:#f8e4df;color:#a44230}
.transport-fact-card.risk-low .fact-verdict{background:#e6eef5;color:#43647f}
.transport-fact-line{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.detail-map-body :deep(.amap-container){background:#e2e8f0;color:#0f172a;font-family:inherit}
.detail-map-body :deep(.transport-map-marker){background:transparent;border:0}
.detail-map-body :deep(.transport-map-pin){width:22px;height:22px;border:3px solid #fff;border-radius:50%;box-shadow:0 10px 22px rgb(15 23 42 / 28%),0 0 0 4px rgb(255 255 255 / 62%)}
.detail-map-body :deep(.transport-map-pin--start){background:#0f172a}.detail-map-body :deep(.transport-map-pin--end){background:#16a34a}.detail-map-body :deep(.transport-map-pin--warn){background:#f97316}.detail-map-body :deep(.transport-map-pin--stop){background:#dc2626}.detail-map-body :deep(.transport-map-pin--risk){background:#7c3aed}.detail-map-body :deep(.transport-map-pin--current){background:#0284c7;animation:transportMapPulse 1.8s ease-out infinite}
.detail-map-body :deep(.amap-marker-label){border:1px solid #e2e8f0;border-radius:4px;box-shadow:0 10px 24px rgb(15 23 42 / 12%);color:#334155;font-size:12px;font-weight:600;padding:5px 8px;max-width:180px;white-space:normal}
.detail-map-body :deep(.transport-map-popup){min-width:190px;max-width:260px}.detail-map-body :deep(.transport-map-popup b){display:block;color:#0f172a;font-size:13px;margin-bottom:6px}.detail-map-body :deep(.transport-map-popup p){color:#475569;font-size:12px;line-height:1.55;margin:0 0 6px}.detail-map-body :deep(.transport-map-popup span){color:#64748b;font-size:11px}
@keyframes transportMapPulse{0%{box-shadow:0 10px 22px rgb(15 23 42 / 28%),0 0 0 0 rgb(2 132 199 / 42%)}100%{box-shadow:0 10px 22px rgb(15 23 42 / 28%),0 0 0 12px rgb(2 132 199 / 0%)}}
.detail-tabs{display:flex!important;flex-wrap:nowrap!important;gap:2px!important;margin:10px 12px!important;padding:3px!important;background:#f2f2ef;border:0!important;border-radius:6px;flex-shrink:0;overflow-x:auto}
.detail-tabs>button{border:0!important;background:transparent!important;border-radius:4px!important;font-size:12px!important;padding:7px 8px!important;white-space:nowrap;flex:1;color:#647083!important}.detail-tabs>button.active{background:white!important;color:#202833!important;box-shadow:0 1px 2px #0000000a}
.detail-tab-body{padding:0 16px 16px;overflow:auto;flex:1;min-height:0}.detail-tab-body h2{font-size:14px}.detail-tab-body p{font-size:12px;line-height:1.7}.detail-tab-body .v2-row{padding:12px 0}.detail-tab-body .v2-row h2{font-size:13px}.detail-tab-body button{font-size:12px;padding:5px 8px;margin:3px 4px 3px 0}.detail-tab-body .section-head{margin:4px 0 16px}.detail-tab-body .section-head h2{margin:0}.bill-steps>li{padding-bottom:20px}.bill-steps>li::before{border-color:#9aa4b2}.bill-steps{border-left-color:#e1e5e9}.bill-steps strong{font-size:13px}.bill-steps .step-head>span{font-size:11px;color:#6b7280;background:#f2f2ef;padding:1px 5px;border-radius:4px}.bill-steps small{font-size:12px;line-height:1.6}.bill-steps em{font-size:11px;font-weight:500!important}.bill-steps p{margin:5px 0 9px}.bill-steps .text-button{font-weight:500;font-size:13px}
@media(max-width:1100px){.detail-workspace{grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:12px}}
@media(max-width:900px){.transport-detail{overflow:auto}.detail-workspace{grid-template-columns:minmax(0,1fr);flex:none;min-height:0}.detail-map-panel{height:360px}.detail-information-panel{min-height:440px;max-height:650px}.detail-map-body{min-height:180px}}
</style>
