<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { loadAMap } from '@/utils/amap';
import type { Point } from './model';

const props = defineProps<{ position?:Point; center?:Point; radius:number; editable?:boolean; compact?:boolean }>();
const emit = defineEmits<{ pick:[point:Point] }>();
const host = ref<HTMLDivElement>();
const status = ref('加载地图中…');
let map: AMap.Map | undefined;
let api: typeof AMap;
let timer: ReturnType<typeof setTimeout>;
let closed = false;
function place() {
  if (!map) return;
  map.clearMap();
  if (!props.position) return;
  const position = props.position;
  map.setZoomAndCenter(Math.max(9, (props.compact ? 15 : 16) - Math.ceil(Math.log2(Math.max(1,props.radius / 100)))), position, true);
  map.add(new api.Circle({
    center:position, radius:props.radius, strokeColor:'#b42318', fillColor:'#ef4444', strokeWeight:1.5, fillOpacity:.12, bubble:true,
  }));
  const node = document.createElement('span');
  node.className = 'rp-pin';
  map.add(new api.Marker({ position, anchor:'center', content:node, bubble:true }));
}
watch(() => [props.position, props.radius], place);
onMounted(async () => {
  const failed = '地图暂不可用，可手动填写经纬度';
  try {
    api = await loadAMap(['AMap.ToolBar']);
    if (closed || !host.value) return;
    map = new api.Map(host.value, { viewMode:'2D', mapStyle:'amap://styles/macaron',
      center:props.position || props.center || [105,35], zoom:props.center ? 12 : 4, animateEnable:false,
      dragEnable:!props.compact, zoomEnable:!props.compact });
    map.on('complete', () => { clearTimeout(timer); status.value = ''; });
    timer = setTimeout(() => { status.value = failed; }, 9000);
    if (!props.compact) map.addControl(new api.ToolBar({ position:'RB' }));
    if (props.editable) map.on('click', (event:{lnglat:AMap.LngLat}) => {
      emit('pick', [+event.lnglat.getLng().toFixed(6), +event.lnglat.getLat().toFixed(6)]);
    });
    place();
  } catch { status.value = failed; }
});
onBeforeUnmount(() => { closed = true; clearTimeout(timer); map?.destroy(); });
</script>

<template>
  <div class="rp-map" :class="{ compact, editable }">
    <div ref="host" class="rp-canvas" aria-label="风险点位置"></div>
    <span v-if="status" class="rp-loading">{{ status }}</span>
  </div>
</template>

<style scoped>
.rp-map { position:relative; overflow:hidden; width:100%; height:clamp(210px,33dvh,340px); background:#f4f7fa; }
.rp-map.compact { height:120px; pointer-events:none; }
.rp-canvas { width:100%; height:100%; }
.editable .rp-canvas { cursor:crosshair; }
.rp-loading { position:absolute; inset:44% 0 auto; text-align:center; font-size:12px; color:#566474; pointer-events:none; }
:deep(.rp-pin) { display:block; border:3px solid white; width:18px; height:18px; border-radius:50%; background:#b42318; box-shadow:0 1px 5px #172b4d55; }
</style>
