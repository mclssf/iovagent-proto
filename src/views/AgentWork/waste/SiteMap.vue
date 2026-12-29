<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { loadAMap } from '@/utils/amap';
import type { Place } from './risk';

const props = defineProps<{ points: Place[]; active: string }>();
const emit = defineEmits<{ choose: [name: string] }>();
const host = ref<HTMLDivElement>();
const status = ref('正在加载点位地图…');
let map: AMap.Map | undefined;
let api: typeof AMap;
let observer: ResizeObserver;
let disposed = false;
let timer: ReturnType<typeof setTimeout>;
function draw() {
  if (!map) return;
  map.clearMap();
  const markers = props.points.map(point => {
    const selected = point.name === props.active;
    const position: [number, number] = [point.lon, point.lat];
    const label = document.createElement('button');
    label.type = 'button';
    label.className = 'site-marker' + (selected ? ' selected' : '');
    label.textContent = point.name;
    const marker = new api.Marker({ position, anchor: 'bottom-center', content: label, zIndex: selected ? 150 : 110 });
    marker.on('click', () => emit('choose', point.name));
    map!.add(marker);
    if (selected && point.radius) map!.add(new api.Circle({ center: position, radius: point.radius, strokeColor: '#2563eb', fillColor: '#2563eb', fillOpacity: .12, strokeWeight: 1 }));
    return marker;
  });
  if (markers.length) map.setFitView(markers, true, [100,70,45,70], 13);
}
function focus() {
  draw();
  const p = props.points.find(s => s.name === props.active);
  if (map && p) map.setZoomAndCenter(14, [p.lon, p.lat], true);
}
watch(() => props.points.map(p => p.name).join('|'), draw);
watch(() => props.active, focus);
onMounted(async () => {
  try {
    api = await loadAMap(['AMap.ToolBar']);
    if (disposed || !host.value) return;
    map = new api.Map(host.value, { mapStyle: 'amap://styles/macaron', zoom: 10, center: [118.88,32.08], viewMode: '2D' });
    map.addControl(new api.ToolBar({ position: 'RB' }));
    map.on('complete', () => { status.value = ''; clearTimeout(timer); });
    timer = setTimeout(() => { status.value = '底图加载超时，可从下方清单查看点位'; }, 10000);
    draw();
    observer = new ResizeObserver(draw);
    observer.observe(host.value);
  } catch { status.value = '地图暂不可用，可从下方清单查看点位'; }
});
onBeforeUnmount(() => { disposed = true; clearTimeout(timer); observer?.disconnect(); map?.destroy(); });
</script>

<template>
  <div class="relative min-h-[208px] flex-1 bg-[#f2f5f8]">
    <div ref="host" class="h-full w-full" style="position:absolute;inset:0" aria-label="风险点位地图"></div>
    <div v-if="status" class="pointer-events-none absolute inset-x-0 top-1/2 z-[160] text-center text-xs text-slate-600">{{ status }}</div>
    <button v-else class="absolute left-3 top-3 z-[160] rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-800 shadow-sm" @click="draw">全部点位</button>
  </div>
</template>
<style scoped>
:deep(.site-marker) { position: relative; background: #fff; color: #172b4d; padding: 6px 10px; border-radius: 6px; border: 1px solid #cbd5e1; box-shadow: 0 2px 6px #16283b1c; white-space: nowrap; font-size: 12px; margin-bottom: 8px; }
:deep(.site-marker::after) { content: ''; position: absolute; left: 50%; bottom: -6px; width: 10px; height: 10px; background: inherit; border-right: inherit; border-bottom: inherit; transform: translateX(-50%) rotate(45deg); }
:deep(.site-marker.selected) { background: #2563eb; color: #fff; border-color: #2563eb; }
</style>
