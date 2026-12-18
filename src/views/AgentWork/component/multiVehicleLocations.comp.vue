<script setup lang="ts">
import {computed,nextTick,onBeforeUnmount,ref,watch} from 'vue';
import {loadAMap,convertGpsCoordinates,amapErrorMessage} from '@/utils/amap';
import type {HistoryVehicle} from '../historyTypes';
import logoUrl from '@/assets/imgs/sinoiov-logo.png';

const props=defineProps<{vehicles:HistoryVehicle[];selected:string}>();
const emit=defineEmits<{select:[id:string]}>();
const canvas=ref<HTMLDivElement>(),ready=ref(false),error=ref('');
const watermark=ref(true);
const speedText=(value:number|null|undefined)=>typeof value==='number'&&Number.isFinite(value)?value.toFixed(1)+' km/h':'速度未返回';
const located=computed(()=>props.vehicles.filter(v=>v.points.length));
let infoWindow:AMap.InfoWindow|undefined;
let map:AMap.Map|undefined,observer:ResizeObserver|undefined,generation=0;
const markers=new Map<string,AMap.Marker>();
function focus(id:string){
  const vehicle=props.vehicles.find(v=>v.id===id),point=vehicle?.points.at(-1),marker=markers.get(id);
  if(!vehicle||!point||!marker||!map||!infoWindow)return;
  emit('select',id);
  const content=document.createElement('section');content.className='vehicle-location-popup';content.setAttribute('role','dialog');content.setAttribute('aria-label','车辆定位详情');
  const title=document.createElement('h3');title.textContent=vehicle.plate;content.append(title);
  const details=document.createElement('dl');
  for(const [label,value] of [['时间：',point.at||'未返回'],['位置：',point.location||'具体地址未返回']]){
    const term=document.createElement('dt'),description=document.createElement('dd');term.textContent=label;description.textContent=value;details.append(term,description);
  }
  const position = marker.getPosition();
  content.append(details);
  infoWindow.setContent(content);
  infoWindow.open(map, [position.getLng(), position.getLat()]);
}
async function init(){
  const token=++generation;observer?.disconnect();infoWindow?.close();infoWindow=undefined;map?.destroy();map=undefined;markers.clear();ready.value=false;error.value='';
  await nextTick();if(!canvas.value||!located.value.length)return;
  try{
    const amap=await loadAMap();if(token!==generation)return;
    const vehicles=[...located.value];
    const coordinates=await convertGpsCoordinates(amap,vehicles.map(v=>{const p=v.points[v.points.length-1];return [p.lng,p.lat];}));
    if(token!==generation)return;
    const mapOptions={center:coordinates[0],zoom:10,resizeEnable:true,mapStyle:'amap://styles/macaron'};
    map=new amap.Map(canvas.value,mapOptions);
    infoWindow=new amap.InfoWindow({offset:new amap.Pixel(0,-30),autoMove:true,closeWhenClickMap:true});
    map.on('complete',()=>{if(token===generation)ready.value=true;});
    vehicles.forEach((v,i)=>{
      const p=v.points[v.points.length-1];
      const content=document.createElement('div');content.style.cssText='position:relative;width:58px;height:58px;display:grid;place-items:center;border:1px solid #16b88c77;border-radius:50%;background:#10b98133;';
      const label=document.createElement('div');label.style.cssText='position:absolute;bottom:62px;left:50%;transform:translateX(-50%);padding:6px 10px;border-radius:5px;background:#08ae4b;color:white;text-align:center;font-size:12px;font-weight:600;line-height:18px;box-shadow:0 1px 5px #0003;white-space:nowrap;';
      const plate=document.createElement('div');plate.textContent=v.plate;const speed=document.createElement('div');speed.textContent=speedText(p.speed);label.append(plate,speed);
      const circle=document.createElement('div');circle.style.cssText='width:38px;height:38px;border-radius:50%;border:2px solid #0cb88e;background:white;display:grid;place-items:center;box-shadow:0 1px 5px #0003;';
      const arrow=document.createElement('div');
      if(typeof p.direction==='number'&&Number.isFinite(p.direction)){arrow.style.cssText='width:0;height:0;border-left:10px solid transparent;border-right:10px solid transparent;border-bottom:22px solid #0cb88e;transform:rotate('+p.direction+'deg);';}
      else arrow.style.cssText='width:14px;height:14px;border-radius:50%;background:#0cb88e;';
      circle.append(arrow);content.append(label,circle);
      const marker=new amap.Marker({position:coordinates[i],title:v.plate,content,offset:new amap.Pixel(-29,-29)});
      marker.on('click',()=>focus(v.id));map!.add(marker);markers.set(v.id,marker);
    });
    map.setFitView([...markers.values()],true,[130,110,80,80]);
    observer=new ResizeObserver(()=>{(map as (AMap.Map & {resize?:()=>void})|undefined)?.resize?.();map?.setFitView([...markers.values()],true,[130,110,80,80]);});observer.observe(canvas.value);
  }catch(e){if(token===generation)error.value=amapErrorMessage(e);}
}
watch(()=>props.vehicles.map(v=>v.id+JSON.stringify(v.points)).join('|'),init,{immediate:true});
watch(()=>props.selected,(id,previous)=>{if(!previous)return;const marker=markers.get(id);if(marker)map?.setCenter(marker.getPosition());});
onBeforeUnmount(()=>{generation++;observer?.disconnect();infoWindow?.close();map?.destroy();});
</script>
<template>
  <section class="multi-locations" aria-label="多车定位结果">
    <div class="location-summary"><slot name="actions" /></div>
    <div class="location-map"><img v-if="watermark" class="location-brand" :src="logoUrl" alt="兴路车联" />
      <div ref="canvas" class="location-canvas" :data-map-ready="ready"></div>
      <div v-if="error||!located.length||!ready" class="location-status" role="status">{{error||(!located.length?'未获取有效车辆定位':'正在加载全部车辆位置…')}}<button v-if="error" class="history-button" @click="init">重试</button></div>
    </div>
  </section>
</template>
<style scoped>
.multi-locations{position:relative;display:flex;flex:1;flex-direction:column;min-height:0;min-width:0;width:100%;overflow:hidden;background:#fff}.location-summary{position:absolute;top:12px;right:12px;z-index:10;background:#fffffff2;border:1px solid #deded9;border-radius:6px;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 16px;border-bottom:1px solid #e2e2dc;font-size:12px;color:#475569}.location-watermark{display:flex;align-items:center;gap:8px;white-space:nowrap}.location-map{position:relative;flex:1;min-height:260px}.location-canvas{position:absolute;inset:0}.location-status{position:absolute;left:12px;right:12px;bottom:12px;background:#fff;padding:10px;font-size:12px;color:#64748b}.location-brand{position:absolute;top:18px;left:20px;width:154px;z-index:9;pointer-events:none}.location-info{position:absolute;left:16px;bottom:16px;z-index:8;max-width:min(460px,calc(100% - 32px));padding:10px 14px;border:1px solid #e2e2dc;border-radius:6px;background:#fffffff0;font-size:12px;color:#475569}.location-info strong{color:#0f172a;margin-right:16px}.location-info p{margin-top:5px}.location-results{width:100%;min-width:0;max-height:40%;min-height:140px;overflow:auto;border-top:1px solid #e2e2dc}.location-results table{width:100%;min-width:640px}.location-results th,.location-results td{padding:12px;text-align:left;border-bottom:1px solid #ededea;font-size:12px}.location-results th{background:#f7f7f5;color:#64748b}.location-results tr.selected{background:#eff6ff}
@media(max-width:700px){.location-summary{top:10px;right:10px;left:150px;font-size:11px;flex-wrap:wrap;padding:6px;gap:6px}.location-brand{width:110px;left:12px;top:14px}.location-info{font-size:11px;max-width:calc(100% - 24px);left:12px;bottom:12px}}
.location-summary{border:0;background:transparent;padding:0;gap:8px;justify-content:flex-end}.location-watermark{background:white;padding:7px 10px;border:1px solid #deded9;border-radius:6px}.location-map{height:100%;min-height:0}.location-info{padding-right:32px}.location-map{flex:1}@media(max-width:700px){.location-summary{left:auto;max-width:calc(100% - 24px);top:64px;flex-wrap:wrap}.location-brand{top:14px}.location-info{bottom:32px}}
.location-canvas :deep(.vehicle-location-popup){width:300px;max-width:calc(100vw - 88px);padding:18px 20px 16px;color:#444;font-size:14px}.location-canvas :deep(.vehicle-location-popup h3){margin:0 0 12px;padding-bottom:10px;border-bottom:1px solid #eee;color:#1677ff;font-size:20px;line-height:26px;font-weight:600}.location-canvas :deep(.vehicle-location-popup dl){display:grid;grid-template-columns:48px minmax(0,1fr);gap:6px 8px;margin:0;line-height:1.8}.location-canvas :deep(.vehicle-location-popup dt){color:#999}.location-canvas :deep(.vehicle-location-popup dd){margin:0;overflow-wrap:anywhere}.location-canvas :deep(.amap-info-close){font-size:22px;color:#b9b9b9;right:8px;top:6px}
</style>
