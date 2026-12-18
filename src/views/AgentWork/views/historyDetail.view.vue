<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElPagination, ElConfigProvider } from 'element-plus';
import zhCn from 'element-plus/es/locale/lang/zh-cn';
import logoUrl from '@/assets/imgs/sinoiov-logo.png';
import { Icon } from '@packages/icon';
import { strokeIconPaths } from '../strokeIconPaths';
import { useHistoryQuality } from '@/pinia/historyQuality';
import { agentWorkData } from '@/pinia/agentWork';
import { loadAMap, convertGpsCoordinates, amapErrorMessage } from '@/utils/amap';
import type { HistoryVehicle, HistoryPoint } from '../historyTypes';
const props=defineProps<{queryVehicle?:HistoryVehicle;embedded?:boolean}>();
const route=useRoute(),router=useRouter(),history=useHistoryQuality(),work=agentWorkData();
const vehicle=computed(()=>props.queryVehicle || history.vehicles.find(v=>v.id===route.query.id&&v.projectId===route.query.projectId));
const mapElement=ref<HTMLDivElement>(),mapError=ref(''),mapReady=ref(false),watermark=ref(true),tab=ref('positions'),page=ref(1),cursor=ref(0),playing=ref(false),speed=ref(1);
let map:AMap.Map|undefined,marker:AMap.Marker|undefined;let generation=0;let converted:[number,number][]=[];const abort=new AbortController();
let convertedKey='';
let resizeObserver:ResizeObserver|undefined;
const points=computed(()=>vehicle.value?.points??[]),stops=computed(()=>points.value.filter(p=>p.stop));
const pageSize=ref(15),expanded=ref(true);
const duration=(minutes:number)=>minutes>=60?`${Math.floor(minutes/60)}小时${minutes%60?minutes%60+'分钟':''}`:`${minutes}分钟`;
const data=computed(()=>tab.value==='stops'?stops.value:points.value),shown=computed(()=>data.value.slice((page.value-1)*pageSize.value,page.value*pageSize.value));
watch([tab,pageSize],()=>page.value=1);
async function init(){const token=++generation;resizeObserver?.disconnect();map?.destroy();map=undefined;mapReady.value=false;mapError.value='';cursor.value=0;playing.value=false;page.value=1;const p=history.projects.find(p=>p.id===vehicle.value?.projectId);if(!props.embedded && p && (work.currentProjectId !== p.id || work.workspaceMode !== 'project'))work.switchProject(p);await nextTick();if(!vehicle.value||!points.value.length||!mapElement.value)return;
  try {const amap=await Promise.race([loadAMap(),new Promise<never>((_,reject)=>setTimeout(()=>reject(new Error('地图连接超时')),30000))]);if(token!==generation)return;
    const coordinates=points.value.map(p=>[p.lng,p.lat] as [number,number]);
    const key=JSON.stringify(coordinates);
    if(key!==convertedKey){const result=await convertGpsCoordinates(amap,coordinates);if(token!==generation)return;converted=result;convertedKey=key;}
    const mapOptions={zoom:10,center:converted[0],resizeEnable:true,mapStyle:'amap://styles/macaron',WebGLParams:{preserveDrawingBuffer:true}};
    map=new amap.Map(mapElement.value,mapOptions);
    const ready=new Promise<void>((resolve,reject)=>{
      const timer=setTimeout(()=>reject(new Error('地图底图加载超时')),30000);
      map!.on('complete',()=>{clearTimeout(timer);resolve();});
    });
    map.add(new amap.Polyline({path:converted,strokeColor:'#1677ff',strokeOpacity:1,strokeWeight:5}));
    marker=new amap.Marker({position:converted[0],title:vehicle.value.plate});map.add(marker);
    points.value.forEach((point,i)=>{if(!point.stop)return;const badge=document.createElement('div');badge.textContent='停 · '+duration(point.stop);badge.style.cssText='border:2px solid white;border-radius:18px;padding:3px 8px;background:#ff9800;color:white;font-size:12px;font-weight:600;box-shadow:0 1px 5px #0005;white-space:nowrap;';const stopMarker=new amap.Marker({position:converted[i],content:badge,title:'停车 '+duration(point.stop)});stopMarker.on('click',()=>focus(point));map!.add(stopMarker);});
    map.setFitView(undefined,true);
    resizeObserver=new ResizeObserver(()=>{if(token===generation)(map as (AMap.Map & {resize?:()=>void})|undefined)?.resize?.();});resizeObserver.observe(mapElement.value);
    await ready;
    if(token===generation)mapReady.value=true;
  }catch(error){if(token===generation)mapError.value=amapErrorMessage(error);}
}
watch(()=>[route.query.id,route.query.projectId,props.queryVehicle?.id],init,{immediate:true});
watch(cursor,i=>{if(converted[i])marker?.setPosition(converted[i]);});
const timer=setInterval(()=>{if(!playing.value)return;if(cursor.value>=points.value.length-1){playing.value=false;return;}cursor.value=Math.min(points.value.length-1,cursor.value+Number(speed.value));},600);
function focus(point:HistoryPoint){const i=points.value.indexOf(point);cursor.value=i;if(converted[i])map?.setCenter(converted[i]);}
onBeforeUnmount(()=>{generation++;abort.abort();clearInterval(timer);resizeObserver?.disconnect();map?.destroy();});
</script>
<template>
  <section v-if="vehicle" class="history-detail" aria-label="车辆轨迹详情">
    <div class="detail-map-stage history-map-stage">
      <div ref="mapElement" class="detail-map-canvas" :data-map-ready="mapReady"></div>
      <div v-if="watermark" class="map-identity"><img :src="logoUrl" alt="兴路车联" /><div class="map-caption"><strong>{{vehicle.plate}}</strong><span>{{vehicle.start}} — {{vehicle.end}}</span></div></div>
      <div class="map-actions"><slot name="actions" /><button v-if="!props.embedded" class="history-button" @click="router.push({name:'agent-work-history-vehicles',query:{projectId:vehicle.projectId}})">返回列表</button></div>
      <div class="map-legend"><span><i class="route-dot"></i>行驶轨迹</span><span><i class="stop-dot"></i>停车点</span></div>
      <div v-if="mapError||!mapReady" class="detail-map-status" :role="mapError?'alert':'status'">{{!points.length?(vehicle.error||'未返回有效轨迹点'):mapError||'正在加载地图与车辆轨迹…'}}<button v-if="mapError" class="history-retry" @click="init">重试</button></div>
    </div>
    <div class="history-playbar"><button @click="cursor=0;playing=false"><Icon :svg="strokeIconPaths.chevron" :size="13" class="back-icon" />回到起点</button><button class="play-button"  :disabled="!points.length" @click="playing=!playing"><Icon :svg="playing?strokeIconPaths.pause:strokeIconPaths.play" :size="14" />{{playing?'暂停':'播放'}}</button><span>{{points[cursor]?.at}}</span><input v-model.number="cursor" type="range" min="0" :max="Math.max(0,points.length-1)" aria-label="轨迹回放进度" /><span>{{points[points.length-1]?.at}}</span><select v-model="speed" aria-label="回放速度"><option v-for="value in [1,5,10,20,50]" :key="value" :value="value">{{value}}x</option></select></div>
    <div class="history-track-tabs" role="tablist" aria-label="轨迹明细"><button role="tab" :aria-selected="tab==='positions'" :class="{active:tab==='positions'}" @click="tab='positions';expanded=true">位置明细</button><button role="tab" :aria-selected="tab==='stops'" :class="{active:tab==='stops'}" @click="tab='stops';expanded=true">停车明细（{{stops.length}}次）</button><button type="button" class="collapse-button" :aria-label="expanded?'收起明细':'展开明细'" :aria-expanded="expanded" @click="expanded=!expanded"><Icon :svg="strokeIconPaths.chevron" :size="14" :class="expanded?'rotate-down':'rotate-up'" /></button></div>
    <div v-show="expanded" class="history-track-table"><table v-if="tab==='positions'"><colgroup><col style="width:64px" /><col style="width:186px" /><col style="width:130px" /><col /><col style="width:140px" /></colgroup><thead><tr><th>序号</th><th>上报时间</th><th>GPS里程(km)</th><th>位置描述</th><th>停车时长</th></tr></thead><tbody><tr v-for="(point,i) in shown" :key="point.at+'-'+i" :class="{selected:points[cursor]===point}" @click="focus(point)"><td>{{(page-1)*pageSize+i+1}}</td><td>{{point.at}}</td><td>{{point.km??'—'}}</td><td class="location-cell" :title="point.location">{{point.location||'地址未返回'}}</td><td :class="{'stop-duration':point.stop}">{{point.stop?duration(point.stop):'—'}}</td></tr><tr v-if="!shown.length"><td colspan="5" class="empty-row">暂无位置明细</td></tr></tbody></table>
    <table v-else><colgroup><col style="width:64px" /><col /><col style="width:186px" /><col style="width:186px" /><col style="width:140px" /></colgroup><thead><tr><th>序号</th><th>停车位置描述</th><th>停车开始时间</th><th>停车结束时间</th><th>停车时长</th></tr></thead><tbody><tr v-for="(point,i) in shown" :key="point.at+'-'+i" :class="{selected:points[cursor]===point}" @click="focus(point)"><td>{{(page-1)*pageSize+i+1}}</td><td class="location-cell" :title="point.location">{{point.location||'地址未返回'}}</td><td>{{point.stopStartTime||point.at}}</td><td>{{point.stopEndTime||'—'}}</td><td class="stop-duration">{{duration(point.stop)}}</td></tr><tr v-if="!shown.length"><td colspan="5" class="empty-row">暂无停车明细</td></tr></tbody></table></div>
    <footer v-show="expanded" class="history-track-pagination"><span>共 {{data.length}} 条</span><ElConfigProvider :locale="zhCn"><ElPagination v-model:current-page="page" v-model:page-size="pageSize" :total="data.length" :page-sizes="[15,30,50,100]" :pager-count="5" background layout="sizes, prev, pager, next, jumper" /></ElConfigProvider></footer>
  </section><section v-else class="history-empty">未找到车辆记录</section>
</template>
<style scoped>
.history-detail{display:flex;flex-direction:column;height:100%;min-height:0;min-width:0;overflow:hidden;background:white}.history-map-stage{flex:1;min-height:210px;position:relative;background:#eef3f6}.detail-map-canvas{position:absolute;inset:0;width:100%;height:100%}.map-identity{position:absolute;top:16px;left:20px;z-index:10;pointer-events:none}.map-identity img{width:154px;max-width:40vw;height:auto}.map-caption{display:flex;flex-direction:column;gap:3px;margin-top:8px;font-size:12px;text-shadow:0 1px 3px white;color:#334155}.map-actions{position:absolute;top:12px;right:12px;z-index:11;display:flex;gap:8px;align-items:center}.map-actions label{display:flex;align-items:center;gap:8px;background:#fff;padding:7px 10px;border:1px solid #e2e2dc;border-radius:6px;font-size:12px}.map-actions .history-button{font-size:12px;padding:6px 10px}.map-legend{position:absolute;bottom:14px;left:16px;z-index:10;display:flex;gap:16px;padding:10px 12px;background:#fff;border:1px solid #deded9;border-radius:6px;font-size:12px;color:#475569}.map-legend span{display:flex;align-items:center;gap:6px}.map-legend i{width:12px;height:12px;border-radius:3px}.route-dot{background:#2563eb}.stop-dot{background:#ff9800}.detail-map-status{position:absolute;z-index:12;bottom:65px;left:16px;right:16px;width:fit-content;max-width:calc(100% - 32px);padding:10px;background:#fff;border:1px solid #deded9;border-radius:6px;font-size:12px;color:#64748b}.history-retry{margin-left:12px;color:#2563eb}.history-playbar{display:flex;align-items:center;gap:12px;min-height:50px;flex-shrink:0;padding:8px 16px;background:#364b55;color:#9bd9ff;white-space:nowrap;font-size:12px;overflow-x:auto}.history-playbar button{display:flex;align-items:center;gap:5px;flex-shrink:0}.play-button{background:#315e76;color:white;border-radius:6px;padding:8px 12px}.back-icon{transform:rotate(180deg)}.history-playbar input{flex:1;min-width:100px;accent-color:#1677ff}.history-playbar select{background:#4c626d;color:white;border-radius:4px;padding:5px}.history-track-tabs{display:flex;align-items:stretch;gap:20px;min-height:44px;flex-shrink:0;padding:0 16px;border-bottom:1px solid #deded9;background:#f7f7f5}.history-track-tabs>button{font-size:13px;color:#475569;border-bottom:2px solid transparent}.history-track-tabs>button.active{border-color:#1677ff;color:#0f172a;font-weight:600}.history-track-tabs .collapse-button{margin-left:auto;align-self:center;border:1px solid #deded9;border-radius:5px;padding:6px;background:white}.rotate-down{transform:rotate(90deg)}.rotate-up{transform:rotate(-90deg)}.history-track-table{flex:0 0 190px;min-height:0;overflow:auto}.history-track-table table{width:100%;min-width:820px;table-layout:fixed;border-collapse:collapse;font-variant-numeric:tabular-nums}.history-track-table th,.history-track-table td{padding:9px 14px;border-bottom:1px solid #e5e7eb;font-size:12px;text-align:left;white-space:nowrap;color:#334155;height:38px}.history-track-table th{position:sticky;top:0;background:#f7f7f5;color:#64748b;font-weight:600}.history-track-table tr{cursor:pointer}.history-track-table tbody tr:hover{background:#f7f9fc}.history-track-table tr.selected{background:#edf4ff;box-shadow:inset 3px 0 #245dba}.location-cell{overflow:hidden;text-overflow:ellipsis}.history-track-table .stop-duration{color:#92400e;font-weight:600}.history-track-table .empty-row{text-align:center;color:#94a3b8}.history-track-pagination{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:10px 14px;min-height:52px;flex-shrink:0;overflow-x:auto;white-space:nowrap;font-size:12px;color:#64748b}.history-track-pagination :deep(.el-pagination){--el-color-primary:#0f172a}.history-track-pagination :deep(.el-pager li),.history-track-pagination :deep(.btn-prev),.history-track-pagination :deep(.btn-next){border-radius:6px}.history-track-pagination :deep(.el-select){width:105px}@media(max-width:700px){.history-track-table{flex-basis:155px}.map-identity{left:12px;top:12px}.map-identity img{width:120px}.map-caption{max-width:170px}.map-caption span{display:none}.map-actions .export-button{display:none}.history-playbar{gap:8px}.history-playbar>span:last-of-type{display:none}.history-track-pagination{justify-content:flex-start}}
 .history-playbar button:disabled{opacity:.45;cursor:not-allowed}.history-track-tabs{gap:0;padding:0 12px}.history-track-tabs>button:not(.collapse-button){padding:0 14px}.history-track-tabs>button.active{color:#0f172a;background:white}.history-track-table{margin:8px 12px 0;border:1px solid #deded9;border-radius:8px;flex-basis:182px}.history-track-pagination{min-height:56px}.history-track-table td{height:42px}.history-playbar{min-height:60px}.map-actions{flex-wrap:wrap;max-width:calc(100% - 24px)}@media(max-width:700px){.history-track-table{flex-basis:170px}.history-track-pagination{justify-content:flex-start}.history-map-stage{min-height:240px}.map-actions{top:62px}.map-identity img{width:120px}}
@media (max-width: 700px) {
  .history-playbar {
    display: grid;
    grid-template-columns: auto auto minmax(0, 1fr) auto;
    gap: 4px 8px;
    padding: 6px 12px;
  }
  .history-playbar input { grid-row: 2; grid-column: 1 / -1; min-width: 0; width: 100%; }
  .history-playbar span:first-of-type { white-space: normal; line-height: 16px; }
  .history-playbar select { width: 68px; }
  .history-track-tabs > button:not(.collapse-button) { padding: 0 8px; }
}
</style>
