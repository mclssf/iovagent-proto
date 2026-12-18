<script setup lang="ts">
import {onMounted,onBeforeUnmount,ref} from 'vue';
import HistoryDetail from './historyDetail.view.vue';
import type {HistoryVehicle} from '../historyTypes';
const vehicle=ref<HistoryVehicle>(),error=ref('正在读取轨迹数据…');
function receive(event:MessageEvent){
  if(event.source!==window.parent||event.data?.type!=='iov-track-data')return;
  const input=event.data.vehicle;
  if(!input||typeof input.plate!=='string'||!Array.isArray(input.points)||!input.points.length||input.points.length>100000){error.value='轨迹数据无效';return;}
  if(input.points.some(p=>!p||!Number.isFinite(p.lng)||!Number.isFinite(p.lat)||Math.abs(p.lng)>180||Math.abs(p.lat)>90||typeof p.at!=='string')){error.value='轨迹坐标无效';return;}
  vehicle.value={id:'exported',taskId:'',projectId:'',plate:input.plate,start:String(input.start||''),end:String(input.end||''),source:'导出文件',row:0,error:'',points:input.points.map(p=>({at:p.at,lng:p.lng,lat:p.lat,km:Number.isFinite(p.km)?p.km:null,location:String(p.location||''),stop:Number(p.stop)||0,offline:Number(p.offline)||0}))};
  window.parent.postMessage({type:'iov-track-loaded'},event.origin==='null'?'*':event.origin);
}
onMounted(()=>{window.addEventListener('message',receive);window.parent.postMessage({type:'iov-track-ready'},'*');});
onBeforeUnmount(()=>window.removeEventListener('message',receive));
</script>
<template><HistoryDetail v-if="vehicle" :query-vehicle="vehicle" embedded /><p v-else class="p-5 text-sm text-slate-500">{{error}}</p></template>
