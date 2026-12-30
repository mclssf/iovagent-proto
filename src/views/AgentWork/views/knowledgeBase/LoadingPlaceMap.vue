<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { ElButton } from 'element-plus';
import { convertGpsCoordinates, loadAMap } from '@/utils/amap';
import type { Coordinate } from '@/views/Dispatch/dispatchDemo';
import { validateFencePath } from '@/views/Dispatch/poiDemo';
import { withPoiTimeout } from '@/views/Dispatch/poiGeocoding';

const props = defineProps<{
  coordinate?: Coordinate;
  mapCoordinate?: boolean;
  path?: Coordinate[];
  polygon: boolean;
  radius?: number;
  focus: number;
}>();
const emit = defineEmits<{ pick: [point: Coordinate]; 'update:path': [path: Coordinate[]]; drawing: [active: boolean] }>();
const mapEl = ref<HTMLDivElement>();
const ready = ref(false);
const failure = ref(false);
const drawing = ref(false);
const vertices = ref<Coordinate[]>([]);
const error = ref('');
let amap: typeof AMap | undefined;
let map: AMap.Map | undefined;
let marker: AMap.Marker | undefined;
let circle: AMap.Circle | undefined;
let boundary: AMap.Polygon | AMap.Polyline | undefined;
let vertexMarkers: AMap.Marker[] = [];
let revision = 0;

function paintBoundary() {
  if (!map || !amap) return;
  if (boundary) map.remove(boundary);
  if (vertexMarkers.length) map.remove(vertexMarkers);
  boundary = undefined;
  vertexMarkers = [];
  const path = props.polygon ? (drawing.value ? vertices.value : props.path ?? []) : [];
  const style = { path, strokeColor: '#215db0', strokeWeight: 3, bubble: true };
  if (path.length >= 2) {
    const Polygon = amap.Polygon as new (options: AMap.PolygonOptions) => AMap.Polygon;
    boundary = !drawing.value && path.length >= 3
      ? new Polygon({ ...style, fillColor: '#3b82f6', fillOpacity: 0.19 })
      : new amap.Polyline(style);
    map.add(boundary);
  }
  if (drawing.value) {
    const { Marker, Pixel } = amap;
    vertexMarkers = path.map((position, index) => {
      const dot = document.createElement('span');
      dot.className = 'fence-vertex';
      dot.textContent = String(index + 1);
      return new Marker({ position, content: dot, offset: new Pixel(-9, -9), bubble: true });
    });
    if (vertexMarkers.length) map.add(vertexMarkers);
  }
}

async function paintPoint(focus: boolean) {
  if (!map || !amap) return;
  const request = ++revision;
  if (marker) map.remove(marker);
  if (circle) map.remove(circle);
  circle = undefined;
  marker = undefined;
  let position = props.coordinate;
  if (position && !props.mapCoordinate) {
    try {
      [position] = await withPoiTimeout(convertGpsCoordinates(amap, [position]), '坐标转换超时');
    } catch {
      if (request === revision) error.value = '坐标暂无法转换，可在地图上重新选点。';
      return;
    }
  }
  if (!map || !amap || request !== revision) return;
  if (position) {
    marker = new amap.Marker({ position, title: '装卸货地点', bubble: true });
    map.add(marker);
    if (!props.polygon && props.radius && props.radius > 0) {
      circle = new amap.Circle({ center: position, radius: props.radius, strokeColor: '#215db0', fillColor: '#3b82f6', fillOpacity: 0.19, bubble: true });
      map.add(circle);
    }
  }
  if (!focus) return;
  if (circle) map.setFitView([circle], true, [36, 36, 36, 36], 16);
  else if (boundary) map.setFitView(marker ? [boundary, marker] : [boundary], true, [48, 54, 48, 54], 17);
  else if (position) map.setZoomAndCenter(16, position);
}

function mapClick({ lnglat }: { lnglat: AMap.LngLat }) {
  const point: Coordinate = [Number(lnglat.getLng().toFixed(6)), Number(lnglat.getLat().toFixed(6))];
  error.value = '';
  if (!drawing.value) {
    emit('pick', point);
  } else if (!vertices.value.some(vertex => vertex[0] === point[0] && vertex[1] === point[1])) {
    vertices.value = [...vertices.value, point];
  }
}

function zoom(delta: number) {
  if (map) map.setZoom(map.getZoom() + delta);
}

function endDrawing() {
  drawing.value = false;
  emit('drawing', false);
}

function startDrawing() {
  vertices.value = [];
  error.value = '';
  drawing.value = true;
  emit('drawing', true);
}

function finishDrawing() {
  error.value = validateFencePath(vertices.value);
  if (error.value) return;
  emit('update:path', vertices.value.map(([lng, lat]) => [lng, lat]));
  endDrawing();
}

watch(() => props.polygon, () => { error.value = ''; endDrawing(); });
watch([() => props.path, () => props.polygon, drawing, vertices], paintBoundary);
watch([() => props.coordinate, () => props.mapCoordinate], () => { error.value = ''; void paintPoint(false); });
watch(() => props.focus, () => { void paintPoint(true); });

onMounted(async () => {
  try {
    amap = await withPoiTimeout(loadAMap(), '高德地图加载超时', 15000);
    if (!mapEl.value) return;
    map = new amap.Map(mapEl.value, {
      center: [104.1, 34.6], zoom: 5, viewMode: '2D', doubleClickZoom: false, defaultCursor: 'crosshair',
      mapStyle: 'amap://styles/whitesmoke',
    });
    map.on('click', mapClick);
    paintBoundary();
    await paintPoint(true);
    ready.value = true;
  } catch {
    failure.value = true;
  }
});

onBeforeUnmount(() => {
  revision++;
  map?.destroy();
  map = undefined;
});
watch(() => [props.radius, props.polygon], () => { void paintPoint(true); });

</script>

<template>
  <section class="location-map" aria-label="地图选点和围栏">
    <div class="map-controls">
      <div aria-live="polite">
        <strong>{{ drawing ? '绘制多边形' : '地图选点' }}</strong>
        <p>{{ drawing ? `依次点击地图标记边界，已选 ${vertices.length} 个顶点。` : '点击地图更新地点坐标。' }}</p>
      </div>
      <div v-if="polygon && ready" class="tool-buttons">
        <template v-if="drawing">
          <ElButton size="small" :disabled="!vertices.length" @click="vertices = vertices.slice(0, -1); error = ''">撤销顶点</ElButton>
          <ElButton size="small" @click="error = ''; endDrawing()">取消绘制</ElButton>
          <ElButton size="small" type="primary" :disabled="vertices.length < 3" @click="finishDrawing">完成绘制</ElButton>
        </template>
        <ElButton v-else size="small" type="primary" plain @click="startDrawing">{{ path?.length ? '重绘多边形' : '绘制多边形' }}</ElButton>
      </div>
    </div>
    <div class="map-surface">
      <div ref="mapEl" class="map-canvas" aria-label="高德地图选点区域"></div>
      <div v-if="ready" class="map-zoom">
        <button type="button" aria-label="放大地图" @click="zoom(1)">+</button>
        <button type="button" aria-label="缩小地图" @click="zoom(-1)">−</button>
      </div>
    </div>
    <p v-if="!ready && !failure" class="map-message" role="status">正在加载高德地图…</p>
    <p v-if="failure" class="map-message" role="status">高德地图暂不可用，可在右侧填写经纬度。</p>
    <p v-if="error" class="map-message" role="alert">{{ error }}</p>
    <p v-else-if="polygon && path?.length && !drawing" class="map-message" role="status">已绘制多边形 · {{ path.length }} 个顶点</p>
  </section>
</template>

<style scoped>
.location-map { display: flex; align-self: stretch; flex-direction: column; min-width: 0; overflow: hidden; border: 1px solid #dce4eb; border-radius: 7px; background: #f5f8fa; }
.map-controls { display: flex; justify-content: space-between; flex-wrap: wrap; align-items: center; gap: 8px; padding: 10px 12px; background: #fff; }
.map-controls strong { color: #172533; font-size: 14px; }
.map-controls p, .map-message { color: #546375; font-size: 12px; }
.tool-buttons { display: flex; flex-wrap: wrap; gap: 5px; }
.tool-buttons :deep(.el-button + .el-button) { margin-left: 0; }
.map-surface { position: relative; flex: 1; display: flex; }
.map-zoom { position: absolute; bottom: 24px; right: 12px; z-index: 2; display: grid; border: 1px solid #dce4eb; border-radius: 5px; background: #fff; }
.map-zoom button { width: 30px; height: 29px; color: #172533; font-size: 18px; }
.map-zoom button + button { border-top: 1px solid #dce4eb; }
.map-canvas { flex: 1; width: 100%; min-height: 360px; background: #edf2f5; }
.map-message { padding: 6px 12px; }
.map-canvas :deep(.fence-vertex) { display: grid; place-items: center; width: 18px; height: 18px; border: 2px solid #fff; border-radius: 50%; background: #215db0; color: #fff; font-size: 10px; pointer-events: none; }
.map-message[role=alert] { color: #a72822; }
@media (max-width: 700px) { .map-canvas { min-height: 280px; } }
</style>
