<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { Icon } from '@packages/icon';
import { strokeIconPaths as icons } from '../strokeIconPaths';
import { anchor, clock, duration } from './assessment';
import { priorities, type Finding, type Point } from './model';
import type { Insight } from './useInsight';
import Satellite from './Satellite.vue';

const { map, insight: ai } = defineProps<{ map: AMap.Map; insight: Insight }>();
const emit = defineEmits<{ fit: [] }>();
interface Pin { x: number; y: number; list: Finding[]; end: boolean }
const pins = ref<Pin[]>([]);
const cluster = ref('');
const preview = ref(false);
const root = ref<HTMLElement>();
let drawings: (AMap.Polygon | AMap.Polyline | AMap.Circle)[] = [];
let frame = 0;
let observer: ResizeObserver;
function screen(point: Point) {
  const pixel = map.lngLatToContainer(point);
  return { x: pixel.getX(), y: pixel.getY() };
}
function project() {
  const groups: Pin[] = [];
  for (const f of ai.rows) {
    const point = anchor(f.event);
    if (!point) continue;
    const { x, y } = screen(point);
    const overlap = groups.find(g => !g.end && Math.hypot(g.x-x,g.y-y) < (map.getZoom() < 12 ? 68 : 34));
    if (overlap) overlap.list.push(f);
    else groups.push({ x, y, list:[f], end:false });
    if (f.event.kind === '缺口' && f.event.path[1]) {
      const end = screen(f.event.path[1]);
      if (Math.hypot(end.x-x,end.y-y) > 75) groups.push({ ...end, list:[f], end:true });
    }
  }
  pins.value = groups;
}
function move() {
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(project);
}
function zoom() {
  if (map.getZoom() < 12) preview.value = false;
  cluster.value = '';
  move();
}
function cleanup() {
  if (drawings.length) map.remove(drawings);
  drawings = [];
}
function draw() {
  cleanup();
  const seen = new Set<string>();
  const chosen = ai.picked;
  for (const f of ai.rows) {
    if (f.area && !seen.has(f.area.id)) {
      seen.add(f.area.id);
      const selected = f.area.id === chosen?.area?.id;
      const polygon = new AMap.Polygon();
      polygon.setOptions({ path:f.area.polygon, strokeColor:'#245dba', strokeWeight:selected ? 2 : 1,
        fillColor:'#3478eb', fillOpacity:selected ? .19 : .08, zIndex:42 });
      drawings.push(polygon);
    }
  }
  if (chosen) {
    const e = chosen.event;
    if (e.path.length > 1 && e.kind !== '缺口') drawings.push(new AMap.Polyline({ path:e.path, strokeWeight:7, strokeColor:'#245dba', zIndex:74 }));
    for (const p of e.kind === '缺口' ? e.path : [anchor(e)]) {
      if (p) drawings.push(new AMap.Circle({ center:p, radius:Math.max(15, e.precision), strokeColor:'#245dba', fillColor:'#245dba', fillOpacity:.18, zIndex:80 }));
    }
    if (chosen.nearest && chosen.meters != null && chosen.meters <= 1000) {
      drawings.push(new AMap.Polyline({ path:[anchor(e)!, chosen.nearest], strokeColor:'#172b4d', strokeWeight:3, strokeStyle:'dashed', zIndex:76 }));
    }
  }
  if (drawings.length) map.add(drawings);
  project();
}
function center() {
  cluster.value = '';
  const item = ai.picked;
  const point = item && anchor(item.event);
  if (!point || !root.value) { preview.value = false; return; }
  const { clientWidth:w, clientHeight:h } = root.value;
  const { x, y } = screen(point);
  if (map.getZoom() < 12 || pins.value.some(p => p.list.length > 1 && p.list.some(f => item.id === f.id))) {
    map.setZoomAndCenter(Math.max(13, map.getZoom()), point, true);
  }
  else if (x < 135 || x > w-135 || y < 232 || y > h-60) map.setCenter(point, true);
  const pos = screen(point);
  if (pos.y < 225) map.panBy(0, 225-pos.y, 0);
  preview.value = true;
  project();
}
function choose(pin: Pin) {
  if (pin.list.length === 1) { ai.select(pin.list[0]); return; }
  if (map.getZoom() < 16) {
    map.setZoomAndCenter(Math.min(map.getZoom() + 3,16), anchor(pin.list[0].event)!, true);
    project();
  }
  cluster.value = cluster.value === pin.list[0].id ? '' : pin.list[0].id;
}
function full() {
  preview.value = false;
  cluster.value = '';
  emit('fit');
}
watch(() => [ai.run?.analysisId, ai.rows, ai.picked], draw);
watch(() => ai.view.focus, center);
onMounted(() => {
  map.on('mapmove',move);
  map.on('zoomchange',zoom);
  observer = new ResizeObserver(move);
  observer.observe(root.value!);
  draw();
  center();
});
onBeforeUnmount(() => {
  observer.disconnect();
  map.off('mapmove',move);
  map.off('zoomchange',zoom);
  cancelAnimationFrame(frame);
  cleanup();
});
</script>

<template>
  <div ref="root" class="ri ri-overlay">
    <button class="ri-full" @click="full"><Icon :svg="icons.route" :size="14" />查看全程</button>
    <template v-for="p in pins" :key="p.list[0].id + p.end">
      <div class="ri-pin" :class="[priorities[p.list[0].priority].tone,{ selected:p.list.some(f => f.id === ai.view.selected) }]"
        :style="{ left:p.x+'px',top:p.y+'px' }">
        <button class="ri-marker" :title="p.list.map(f => f.event.address+' · '+f.priority).join('，')" @click="choose(p)">
          {{ p.list.length > 1 ? p.list.length + ' 处' : p.end ? '恢复' : p.list[0].event.number }}
        </button>
        <div v-if="p.list.length > 1 && cluster === p.list[0].id" class="ri-thumb">
          <button v-for="item in p.list" :key="item.id" class="ri-row" @click="ai.select(item)">#{{ item.event.number }} {{ clock(item.event) }} · {{ item.priority }}</button>
        </div>
        <button v-else-if="!p.end && preview && ai.picked && p.list.some(f=>f.id===ai.picked?.id)"
          class="ri-thumb" :class="priorities[ai.picked.priority].tone" @click="ai.view.verify=ai.picked.id">
          <span class="ri-row"><b>#{{ ai.picked.event.number }} · {{ ai.picked.priority }}</b>{{ ai.picked.event.kind }} {{ duration(ai.picked.event) }} 分钟</span>
          <span class="ri-mini">
            <Satellite v-if="!ai.view.verify" :key="ai.run.analysisId + ai.picked.id" :run="ai.run" :finding="ai.picked" small />
          </span>
          <span class="ri-row">查看影像与依据<Icon :svg="icons.chevron" :size="14" /></span>
        </button>
      </div>
    </template>
    <div v-if="ai.rows.length" class="ri-legend">
      <span v-show="ai.ctx.trackSource !== '无轨迹'"><i></i>{{ ai.ctx.trackSource }}</span><span><i></i>规划路线</span><span v-if="ai.rows.some(f=>f.area)"><i></i>敏感区域</span>
    </div>
  </div>
</template>

<style scoped>
.ri-overlay { position:absolute; inset:0; pointer-events:none; z-index:620; overflow:hidden; }
.ri-overlay button { pointer-events:auto; }
.ri-pin { position:absolute; transform:translate(-50%,-50%); z-index:1; }
.ri-pin.selected { z-index:4; }
.ri-marker { display:block; min-width:28px; height:28px; padding:0 6px; background:var(--tone); color:#fff; line-height:20px; border:2px solid white; border-radius:20px; font-size:12px; font-weight:600; white-space:nowrap; box-shadow:0 1px 4px #172b4d44; }
.selected .ri-marker { outline:2px solid #245dba; outline-offset:2px; }
.ri-thumb { position:absolute; bottom:calc(100% + 12px); left:50%; transform:translateX(-50%); display:grid; background:#fff; color:#273444; border:1px solid #d5dfe8; width:228px; border-radius:8px; box-shadow:0 4px 16px #172b4d22; font-size:12px; }
.ri-thumb::after { content:''; position:absolute; left:calc(50% - 7px); bottom:-7px; border-top:8px solid #fff; border-inline:7px solid transparent; }
.ri-thumb .ri-row { padding:5px 10px; }
.ri-thumb b { color:var(--tone); }
.ri-thumb span:last-child { color:#245dba; }
.ri-thumb:hover { border-color:#245dba; }
.ri-mini { display:block; height:116px; pointer-events:none; }
.ri-full,.ri-legend { position:absolute; left:12px; display:flex; align-items:center; gap:8px; padding:0 10px; background:#fff; border:1px solid #dfe3e6; border-radius:6px; font-size:12px; }
.ri-full { top:12px; height:36px; z-index:2; }
.ri-legend { bottom:32px; line-height:28px; }
.ri-legend i { display:inline-block; vertical-align:middle; margin-right:4px; width:14px; border-top:3px solid #059669; }
.ri-legend span:nth-child(2) i { border-top:2px dashed #2563eb; }
.ri-legend span:nth-child(3) i { height:10px; background:#d2e3ff; border:1px solid #245dba; }
@media(max-width:700px) {
  .ri-mini { height:76px; }
  .ri-thumb { width:204px; }
  .ri-legend { bottom:24px; line-height:24px; padding-inline:6px; gap:5px; }
}
</style>
