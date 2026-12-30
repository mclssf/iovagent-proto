<script setup lang="ts">
import { computed, ref, shallowRef, watch, onActivated, onDeactivated, onUnmounted } from 'vue';
import { initialStyle, styleVars } from './pageStyle';
import ReportCharts from './ReportCharts.vue';
import MetricGuide from './MetricGuide.vue';
import {retiredTrendCode} from './waybillMetrics';
import SampleNotice from './SampleNotice.vue';
import {available,missingFieldNotice} from './metricReview';
import type { Board } from './model';
import type { Order } from '../AgentWork/interface';
import { monitoringOrder } from '../Phase1/presentation';
import { readImportedWaybills } from '../AgentWork/projectWaybillSource';
import { workspaceUser } from '../AgentWork/projectWorkspace';
import { usePhase1 } from '@/pinia/phase1';
import type { ReportWaybill } from './waybillData';
import { tracks, formatWaybillCell, normalizedReportDate, reportDate, reportHours, waybill_query, type Scope } from './waybillData';
import { makePreviewWaybills, type ReportSurface } from './waybillPreviewData';
const props=defineProps<{board:Board;project:string;thumbnail?:boolean;draft?:boolean;surface:ReportSurface}>();
const p=ref<Scope>({});
watch([()=>props.board.scope,()=>props.project,()=>props.board.id],()=>{
  p.value={...props.board.scope,page:1,tab:0,idOnly:props.board.format==='报表及运单列表'};
},{immediate:true});
const selected=computed(()=>props.board.requirements?.filter(available));
const missing=computed(()=>!!props.board.requirements&&!selected.value?.length);
const monitor=usePhase1();
// One project snapshot per entry, shared by the charts, filters and paged data.
const source=shallowRef<ReportWaybill[]>([]);
const loading = ref(false), readError = ref(false);
let snapshotId = 0;
async function readReport() {
  const id = ++snapshotId, project = props.project, owner = workspaceUser();
  readError.value = false;
  if (props.surface === 'template') {
    loading.value = false;
    source.value = makePreviewWaybills(reportDate());
    return;
  }
  loading.value = true;
  source.value = [];
  let imported: Order[];
  try { imported = await readImportedWaybills(owner, project); }
  catch {
    if (id === snapshotId) { readError.value = true; loading.value = false; }
    return;
  }
  if (id !== snapshotId) return;
  if (owner !== workspaceUser()) {
    loading.value = false;
    readError.value = true;
    return;
  }
  const tracked = new Map(monitor.orders.filter(o => o.projectId === project && !o.sample &&
    !(o.sample === undefined && (/^(?:WB-MON-\d+|V260-(?:NET|TRACK)001)$/.test(o.id) ||
      (o.source === '灵动同步' && /^CUSTOMER-CURRENT:LD260\d+$/.test(o.sourceKey ?? ''))))).map(o => [o.id, o]));
  const eventsByOrder=new Map<string,string[]>();
  for(const event of monitor.anomalies){
    if(event.status!=='active'||!tracked.has(event.orderId))continue;
    const events=eventsByOrder.get(event.orderId)||[];
    events.push(event.kind);
    eventsByOrder.set(event.orderId,events);
  }
  const rows = new Map<string, Order>(imported.map(o => [o.id, o]));
  for (const order of tracked.values()) {
    const row = rows.get(order.id);
    if (!row) rows.set(order.id, monitoringOrder(order, eventsByOrder.get(order.id) ?? []));
  }
  loading.value = false;
  source.value = [...rows.values()].map(o=>{
    const record=tracked.get(o.id);
    const field=(label:string)=>String(o.sourceFields?.find(f=>f.label===label)?.value??'').trim()||'—';
    const [from,to]=(o.route||'').split(/\s*(?:→|->|至)\s*/);
    const origin = field('起始地企业'), destination = field('目的地企业');
    const network=record?.network?.status;
    const number = (label: string) => Number(field(label).replace(/[,，]/g, ''));
    const fromProvince=field('起始省'),toProvince=field('目的省');
    return {
      id:o.id,date: normalizedReportDate(o.startTime),plate:o.plate||'—',carrier:o.carrier||'—',status:o.status||'—',risk:o.risk||'—',
      listening:record?record.session==='active':field('监听状态')==='—'?null:field('监听状态')==='监听中',
      connected:network==='registered'?true:network==='unregistered'?false:field('是否入网')==='—'?null:field('是否入网')==='是',
      events:record?(eventsByOrder.get(o.id)||[]):o.issue?o.issue.split(/[、，,；;]/).map(s=>s.trim()).filter(Boolean):[],
      km:number('行驶里程'),hours:reportHours(field('监控时长')),home:field('车辆籍贯'),homeProvince:field('车籍省'),homeCity:field('车籍市'),
      from:origin!=='—'?origin:from||o.factory||'—',to:destination!=='—'?destination:to||'—',fromProvince,toProvince,fromCity:field('起始市'),toCity:field('目的市'),route:o.route||'—',
      provinces:[fromProvince,toProvince].includes('—')?'—':fromProvince+' → '+toProvince
    };
  }).sort((a,b)=>b.date.localeCompare(a.date));
}
watch([()=>props.project,()=>props.board.id,()=>props.surface],readReport,{immediate:true});
let inactive=false;
onDeactivated(()=>{inactive=true;snapshotId++;});
onUnmounted(()=>{snapshotId++;});
onActivated(()=>{if(inactive)readReport();inactive=false;});

const data=computed(()=>waybill_query(source.value,p.value,selected.value?.map(m=>m.code)));
const appearance = computed(() => initialStyle(props.board));
const combined = computed(() => props.board.format === '报表及运单列表');
const pages=computed(()=>Math.max(1,Math.ceil(data.value.total/10)));
function reset(){p.value={idOnly:p.value.idOnly,tab:p.value.tab,page:1};}
</script>
<template>
<section class="wb" :style="styleVars(appearance)" :class="{thumbnail,screen:appearance.presentation,management:board.intent?.scene==='经营汇报',listFirst:appearance.listFirst,dark:appearance.dark,dense:appearance.dense,striped:appearance.stripes,still:!appearance.animated}">
  <header class="board-heading"><h2>{{board.name}}</h2>
    <SampleNotice v-if="surface==='template'"/>
    <MetricGuide :board="board" :codes="board.requirements?undefined:data.metrics.map(m=>m.code)"/>
  </header>
  <p v-if="loading" class="no-orders" role="status">正在读取项目运单…</p>
  <p v-else-if="readError" class="no-orders" role="status">暂时无法读取项目运单。<button type="button" @click="readReport">重试</button></p>
  <p v-else-if="!source.length" class="no-orders" role="status">当前项目暂无运单</p>
  <p v-if="missing||board.requirements?.some(m=>!retiredTrendCode(m.code)&&!available(m))">{{ missingFieldNotice }}</p>
  <template v-if="!loading&&!readError&&source.length">
  <div class="switch" v-if="!draft&&!board.requirements"><button v-for="(label,i) in tracks" :key="label" :class="{chosen:p.tab===i}" @click="p.tab=i">{{label}}</button></div>
  <ReportCharts v-if="board.requirements && !draft && data.metrics.length" :metrics="data.metrics" :appearance="appearance"/>
  <div v-else-if="data.metrics.length && !draft" class="figures">
    <div v-for="m in data.metrics" :key="m.name" :class="{wide:m.bars}">
      <small>{{m.name}}</small>
      <div v-if="m.bars" class="bars">
        <div v-for="row in m.bars" :key="row.label" class="bar"><i :style="{width:100*row.value/m.max+'%'}"/>{{row.label}}<b>{{row.value}} {{m.unit}}<template v-if="row.vehicles!=null"> · {{row.vehicles}} 辆</template></b></div>
        <span v-if="!m.bars.length">暂无数据</span>
      </div>
      <div v-else><strong :class="{danger:m.name.includes('高风险')}">{{m.value}}</strong> {{m.unit}}</div>
    </div>
  </div>
  <template v-if="!missing&&board.format!=='报表'">
  <header><h3>运单明细 · {{data.total}} 单</h3>
    <input v-model.trim="p.q" :placeholder="combined?'运单号':'单号、车牌、线路、承运商'" aria-label="查找运单" @input="p.page=1"/>
    <select v-if="!combined||board.fields.includes('运单状态')" v-model="p.status" aria-label="运单状态" @change="p.page=1"><option :value="undefined">全部状态</option><option v-for="v in data.status" :key="v">{{v}}</option></select>
    <select v-if="!combined||board.fields.includes('风险状态')" v-model="p.risk" aria-label="风险状态" @change="p.page=1"><option :value="undefined">全部风险</option><option v-for="v in data.risk" :key="v">{{v}}</option></select>
    <select v-if="!combined||board.fields.includes('异常类型')" v-model="p.event" aria-label="异常类型" @change="p.page=1"><option :value="undefined">全部类型</option><option v-for="v in data.types" :key="v">{{v}}</option></select>
    <label v-if="!combined||board.fields.includes('异常类型')"><input type="checkbox" v-model="p.abnormal" @change="p.page=1"/> 仅异常</label><button @click="reset">重置</button>
  </header>
  <div v-if="board.fields?.length" class="scroll">
    <table>
      <thead><tr><th v-for="f in board.fields" :key="f">{{f}}{{f==='运输里程'||f==='行驶里程'?'（km）':f==='运输时长'||f==='监控时长'?'（小时）':''}}</th></tr></thead>
      <tbody><tr v-for="r in data.rows" :key="r.id">
        <td v-for="f in board.fields" :key="f" :class="{danger:(f==='风险状态'||f==='风险等级')&&r.risk==='高风险'}">{{formatWaybillCell(r,f)}}</td>

      </tr></tbody>
    </table>
  </div>
  <div v-else class="scroll"><table><thead><tr><th>运单号 / 车牌</th><th>线路 / 承运商</th><th>状态</th><th>风险</th><th>异常类型</th><th>开始日期</th></tr></thead>
    <tbody><tr v-for="r in data.rows" :key="r.id"><td>{{r.id}}<small>{{r.plate}}</small></td><td>{{r.route}}<small>{{r.carrier}}</small></td><td>{{r.status}}</td><td :class="{danger:r.risk==='高风险'}">{{r.risk}}</td><td>{{r.events.join('、')||'—'}}</td><td>{{r.date}}</td></tr></tbody>
  </table></div>
  <p v-if="source.length&&!data.total">{{usingPreviewData?'暂无符合条件的运单':'当前项目暂无符合条件的运单'}}</p>
  <footer v-if="pages>1"><button :disabled="p.page===1" @click="p.page--">上一页</button>{{p.page}} / {{pages}}<button :disabled="p.page>=pages" @click="p.page++">下一页</button></footer>
  </template>
  </template>
</section>
</template>
<style scoped>


.wb{padding:18px;color:#243831;font-size:12px;container-type:inline-size}
header,footer,.switch{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.board-heading h2{flex:1;min-width:0;overflow-wrap:anywhere}
@container(max-width:650px){
  .board-heading{display:grid;grid-template-columns:minmax(0,1fr) auto}
  .board-heading h2{grid-column:1}
  .board-heading :deep(.guide-trigger){grid-area:1/2;justify-self:end}
}
h2,h3{margin:0 auto 0 0;font-size:17px}h3{font-size:14px}
button,select,input:not([type=checkbox]){background:white;border:1px solid #dbe4df;border-radius:5px;padding:6px 9px;color:inherit;font-size:12px}
button:hover,.chosen{color:var(--dh-accent);background:#eaf4f0;border-color:#b9d9cd}
button:disabled{opacity:.45}.switch{margin:16px 0 10px;gap:4px}.switch button{border:0}
.figures{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:7px;margin-bottom:20px}
.figures>div{background:#f5f8f6;padding:10px;border-radius:6px}.figures strong{font-size:21px;font-weight:600}
.figures .wide{grid-column:span 2}.wide:last-child:nth-child(odd){grid-column:1/-1}
.wb:has(.scroll) .bars{max-height:146px}.bars{max-height:220px;overflow:auto}.bar{display:flex;justify-content:space-between;position:relative;isolation:isolate;padding:4px;gap:6px}.bar i{position:absolute;inset:1px auto 1px 0;background:#d0e9e0;z-index:-1;border-radius:3px}.bar b{white-space:nowrap}
.scroll{overflow:auto;margin:10px 0}table{width:100%;white-space:nowrap;text-align:left;border-collapse:collapse}td,th{padding:9px;border-bottom:1px solid #edf1ee}th{background:#f6f8f7}
small{display:block;font-size:12px;color:#647970}.danger{color:#c33b2e}footer{justify-content:end}
@container(max-width:650px){.figures{grid-template-columns:repeat(2,minmax(0,1fr))}h3{width:100%}}
.wb.dense{padding:10px}.dense td,.dense th,.dense .figures>div,.dense .bar{padding:4px 6px}.dense .figures{gap:4px;margin:8px 0}.dense .figures strong{font-size:17px}
.wb{background:var(--paper-bg);color:var(--ink);min-height:100%;padding:clamp(14px,2.2cqw,28px);font-variant-numeric:tabular-nums}
.no-orders{color:var(--secondary);padding:11px 14px;border:1px solid var(--rule);border-radius:7px;margin:0 0 14px;background:var(--tint)}
.board-heading{margin-bottom:18px;row-gap:5px;padding-bottom:14px;border-bottom:1px solid var(--rule)}
.board-heading h2{font-size:clamp(18px,2.6cqw,27px);letter-spacing:.01em}
.wb .scroll{border:1px solid var(--rule);border-radius:8px}
.wb .board-heading{position:relative;padding-inline-start:13px}
.wb .board-heading::before{content:'';position:absolute;inset:3px auto 15px 0;width:3px;border-radius:3px;background:var(--dh-accent)}
.wb.screen .board-heading::before{box-shadow:0 0 12px color-mix(in srgb,var(--dh-accent) 38%,transparent)}
.wb .no-orders button{margin-inline-start:8px}
.wb :deep(.stats>div){border-inline-start:2px solid color-mix(in srgb,var(--dh-accent) 62%,var(--rule))}
.wb :deep(.stats>div small){font-weight:550}
.wb :deep(.plots>section){box-shadow:0 2px 6px #21354b0c}
.wb .scroll th{font-weight:550;color:var(--secondary)}
.wb .scroll tr:last-child td{border-bottom:0}
.wb.screen{background:radial-gradient(ellipse at 85% 0%,color-mix(in srgb,var(--dh-accent) 12%,transparent),transparent 46%),var(--paper-bg);padding:clamp(14px,2.7cqw,34px)}
.wb.screen .board-heading{border-bottom-color:color-mix(in srgb,var(--dh-accent) 35%,var(--rule))}
.wb.screen .board-heading h2{letter-spacing:.04em;font-size:clamp(20px,3.3cqw,35px);font-weight:650}
.wb.screen :deep(.plots>section),.wb.screen :deep(.stats>div){background:linear-gradient(140deg,var(--tint),var(--paper-bg));border:1px solid var(--rule)}
.wb.screen :deep(.stats b){font-size:clamp(25px,3.8cqw,44px);letter-spacing:-.02em}
.wb.screen :deep(.stats>div){box-shadow:inset 0 2px 0 color-mix(in srgb,var(--dh-accent) 60%,transparent)}
.wb.dark :is(input,select,footer button){color:var(--ink);background:var(--paper-bg);border-color:var(--rule)}
.wb.screen :deep(.guide-trigger){color:var(--dh-accent);background:var(--tint);border-color:var(--rule)}
.wb.screen :deep(.trace){filter:drop-shadow(0 3px 5px color-mix(in srgb,var(--dh-accent) 45%,transparent))}
.wb h2,.wb h3,.wb .figures strong{color:var(--dh-accent)}
.wb:not(.thumbnail){font-size:13px;line-height:1.5}
.wb .board-heading h2{font-weight:650}
.wb h3{color:var(--ink);font-weight:600;font-size:15px}
.wb .scroll :is(td,th){padding:11px 14px}
.wb .scroll table{font-size:13px}
.wb .scroll td:first-child{font-variant-numeric:tabular-nums}
.wb .scroll td{color:var(--ink)}
.wb .scroll .danger{color:#c33b2e}
.wb header:not(.board-heading){margin-top:20px;margin-bottom:11px}
.wb header:not(.board-heading) :is(input,select,button){min-height:30px;border-radius:6px}
.wb.screen :deep(.stats>div){border-radius:6px}
.wb.screen :deep(.stats>div>div){margin-top:6px}
.wb.screen :deep(.stats>div b){font-weight:620}
.wb.screen :deep(.readout b){font-weight:620}
.wb.screen :deep(.plot .trace){stroke-width:2.2}
.wb.screen .scroll th{color:var(--dh-accent)}
.wb.screen .scroll tr:nth-child(even){background:var(--tint)}
.wb.screen .scroll td:first-child{letter-spacing:.02em}
.wb small{color:var(--secondary)}
.wb th,.wb.striped tbody tr:nth-child(even),.wb .figures>div{background:var(--tint)}
.wb td,.wb th,.wb button,.wb input:not([type=checkbox]),.wb select,.pending>div{border-color:var(--rule)}
.wb :is(header,td,footer) :is(button,input:not([type=checkbox]),select){background:var(--paper-bg);color:var(--ink)}
.wb :is(header,td,footer) button:hover,.wb tbody tr:hover{background:color-mix(in srgb,var(--dh-accent) 14%,var(--paper-bg))}
.dark{color-scheme:dark}.dark .danger{color:#ff968d}
.wb.still :deep(*),.wb.still :deep(*::before){animation:none!important;transition:none!important}
.wb.management{padding:clamp(18px,2vw,36px)}
.management .board-heading h2{font-size:clamp(20px,2.3cqw,32px);letter-spacing:.03em}
.management :deep(.stats b){font-size:clamp(28px,3.2cqw,46px);font-variant-numeric:tabular-nums}
.management :deep(.stats>div){padding:18px}
.management.dark :deep(.stats>div){box-shadow:inset 0 2px 0 var(--dh-accent);background:linear-gradient(145deg,var(--tint),var(--paper-bg))}
.wb.listFirst{display:flex;flex-direction:column}
.wb.listFirst>*{flex-shrink:0}
.wb.listFirst :deep(.charts),.wb.listFirst .figures{order:1}
@container canvas (max-width:480px){
  .wb{padding:10px}
  .wb header{gap:6px}
  .wb header input,.wb header select{max-width:100%;min-width:0}
  .wb td,.wb th{padding:6px}
}
</style>
