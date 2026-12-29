<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { loadAMap } from '@/utils/amap';
import { service } from './service';
import { anchor } from './assessment';
import type { Analysis, Finding, ImageInfo } from './model';

const props = defineProps<{ run: Analysis; finding: Finding; small?: boolean }>();
const host = ref<HTMLDivElement>();
const description = ref<ImageInfo>();
const failure = ref('');
const loading = ref(true);
let map: AMap.Map | undefined;
let timeout: ReturnType<typeof setTimeout>;
let generation = 0;
function reset() {
  generation++;
  clearTimeout(timeout);
  map?.destroy();
  map = undefined;
}
function fail(reason: string) {
  reset();
  failure.value = reason;
  loading.value = false;
}
async function load() {
  reset();
  const token = generation;
  failure.value = '';
  loading.value = true;
  timeout = setTimeout(() => fail('卫星图加载超时'), 11000);
  try {
    const f = props.finding;
    const info = await service.image(props.run, f);
    if (generation !== token) return;
    description.value = info;
    if (!info.center || info.unavailable) return fail(info.unavailable || '缺少影像位置');
    const api = await loadAMap(['AMap.Scale']);
    if (generation !== token || !host.value) return;
    const satellite = new api.TileLayer.Satellite();
    map = new api.Map(host.value, { center: info.center, zoom: props.small ? 15 : 17,
      viewMode: '2D', layers: [satellite, new api.TileLayer.RoadNet()], animateEnable: false,
      dragEnable: !props.small, zoomEnable: !props.small, keyboardEnable: false });
    const ready = () => {
      if (generation !== token) return;
      clearTimeout(timeout);
      loading.value = false;
    };
    map.on('complete', ready);
    if (!props.small) map.addControl(new api.Scale({ position: 'LB' }));
    if (f.area) {
      const polygon = new api.Polygon();
      polygon.setOptions({ path:f.area.polygon, strokeColor:'#89e2ff', strokeWeight:2,
        fillColor:'#30bafa', fillOpacity:.13, zIndex:40 });
      map.add(polygon);
    }
    const point = anchor(f.event)!;
    const gap = f.event.kind === '缺口';
    const path = f.event.path;
    const marks = (gap ? path : [point]).map((p,i) => {
      const content = document.createElement('span');
      content.className = 'ri-sat-marker';
      content.textContent = gap ? (i ? '恢复' : '中断') : String(f.event.number);
      return new api.Marker({ content, position:p, anchor:'center' });
    });
    map.add(marks);
    if (gap && marks.length > 1) map.setFitView(marks, true, props.small ? [30,25,26,25] : [80,70,80,70], 15);
    if (!gap && path.length > 1) {
      const track = new api.Polyline({ path, strokeColor:'#50f7ab', strokeWeight:5 });
      map.add(track);
      if (!props.small) map.setFitView([track],true,[100,60,100,60],16);
    }
    if (f.nearest && f.meters != null && f.meters < 3000) {
      const edge = new api.Polyline({ path:[point, f.nearest], strokeColor:'#ffdc71', strokeWeight:3,
        strokeStyle:'dashed', zIndex:90 });
      map.add(edge);
      if (!props.small) {
        const label = document.createElement('span');
        label.className = 'ri-sat-distance';
        label.textContent = '边界 · 约 ' + f.meters + ' 米';
        map.add(new api.Marker({ position:f.nearest, content:label, anchor:'bottom-center', offset:new api.Pixel(0,-6) }));
        if (f.meters > 150) map.setFitView([edge],true,[90,70,90,70],17);
      }
    }
  } catch { if (token === generation) fail('卫星图暂不可用'); }
}
onMounted(load);
onBeforeUnmount(reset);
defineExpose({ load });
</script>

<template>
  <div class="ri-satellite" :class="{ small }">
    <div ref="host" class="ri-sat-canvas"></div>
    <div v-if="loading || failure" class="ri-sat-status">
      {{ failure || '正在加载卫星图…' }}
      <button v-if="failure && !small" class="ri-link" @click="load">重试</button>
    </div>
    <span v-if="!small" class="ri-source">{{ description?.source || '高德卫星图' }} · {{ description?.capturedAt || '采集时间未知' }}</span>
  </div>
</template>

<style scoped>
.ri-satellite { position:relative; height:100%; width:100%; background:#f1f5f9; overflow:hidden; }
.ri-sat-canvas,.ri-sat-status { position:absolute; inset:0; }
.ri-sat-status { background:#f1f5f9; color:#475569; display:flex; align-items:center; justify-content:center; gap:10px; font-size:12px; z-index:2; }
.ri-source { position:absolute; top:12px; left:12px; background:#132539e6; color:#fff; padding:4px 9px; font-size:12px; line-height:18px; border-radius:4px; z-index:3; }
:deep(.ri-sat-marker),:deep(.ri-sat-distance) { display:block; width:max-content; white-space:nowrap; color:#fff; font-size:12px; font-weight:600; padding:2px 7px; border-radius:4px; background:#172b4d; }
:deep(.ri-sat-marker) { text-align:center; min-width:26px; line-height:20px; border-radius:14px; border:2px solid white; background:var(--tone,#245dba); }
.small :deep(.ri-sat-marker) { min-width:18px; line-height:14px; padding:1px 4px; }
</style>
