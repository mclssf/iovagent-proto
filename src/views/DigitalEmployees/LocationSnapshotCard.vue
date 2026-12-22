<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { Icon } from '@packages/icon';
import { strokeIconPaths } from '@/views/AgentWork/strokeIconPaths';
import { convertGpsCoordinates, loadAMap } from '@/utils/amap';
import { withPoiTimeout } from '@/views/Dispatch/poiGeocoding';
import type { IssueLocationCard } from './types';
import { cachedLocationImage, rememberLocationImage } from './locationImageCache';

const props = defineProps<{ location: IssueLocationCard; compact?: boolean }>();
const frame = ref<HTMLElement>();
const mapElement = ref<HTMLDivElement>();
const picture = ref('');
const phase = ref<'idle' | 'loading' | 'rendered' | 'ready' | 'unavailable'>('idle');
const coordinate = computed(() => props.location.coordinate?.map(value => value.toFixed(6)).join(', '));
const key = computed(() => `${coordinate.value ?? ''}|${Boolean(props.location.mapCoordinate)}`);
let map: AMap.Map | undefined;
let controller: AbortController | undefined;
let observer: IntersectionObserver | undefined;

function destroyMap() {
  map?.destroy();
  map = undefined;
}

async function capture() {
  const point = props.location.coordinate;
  if (!point || !mapElement.value) return;
  const image = cachedLocationImage(key.value);
  if (image) {
    picture.value = image;
    phase.value = 'ready';
    return;
  }
  const current = new AbortController();
  controller?.abort();
  controller = current;
  phase.value = 'loading';
  try {
    const amap = await withPoiTimeout(loadAMap(), '底图加载超时', 12000);
    const center = props.location.mapCoordinate ? point : (await withPoiTimeout(convertGpsCoordinates(amap, [point]), '坐标转换超时'))[0];
    if (current.signal.aborted || !mapElement.value) return;
    map = new amap.Map(mapElement.value, { center, zoom: 16, viewMode: '2D', animateEnable: false,
      dragEnable: false, zoomEnable: false, doubleClickZoom: false, scrollWheel: false, keyboardEnable: false,
      layers: [new amap.TileLayer.Satellite(), new amap.TileLayer.RoadNet()],
      WebGLParams: { preserveDrawingBuffer: true } });
    await withPoiTimeout(new Promise<void>(resolve => map?.on('complete', resolve)), '底图加载超时', 12000);
    if (current.signal.aborted || !map) return;
    phase.value = 'rendered';
    const { captureTransportMap } = await import('@/views/AgentWork/transportMapWatermark');
    if (current.signal.aborted || !map) return;
    const bytes = await captureTransportMap(map, current.signal);
    if (current.signal.aborted) return;
    const jpeg = `data:image/jpeg;base64,${btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(''))}`;
    rememberLocationImage(key.value, jpeg);
    picture.value = jpeg;
    phase.value = 'ready';
    destroyMap();
  } catch {
    if (current.signal.aborted) return;
    destroyMap();
    phase.value = 'unavailable';
  }
}

onMounted(() => {
  if (!props.location.coordinate) return;
  const image = cachedLocationImage(key.value);
  if (image) {
    picture.value = image;
    phase.value = 'ready';
    return;
  }
  if (!frame.value || !('IntersectionObserver' in window)) {
    void capture();
    return;
  }
  observer = new IntersectionObserver(entries => {
    if (!entries.some(entry => entry.isIntersecting)) return;
    observer?.disconnect();
    void capture();
  }, { rootMargin: '120px' });
  observer.observe(frame.value);
});
onBeforeUnmount(() => {
  observer?.disconnect();
  controller?.abort();
  destroyMap();
});
</script>

<template>
  <figure ref="frame" class="location-card" :aria-label="`${location.name}地点截图卡片`">
    <div v-if="location.coordinate" class="snapshot-panel">
      <div v-if="!picture" ref="mapElement" class="capture-map" aria-hidden="true"></div>
      <img v-else :src="picture" :alt="`${location.name}的高德地图截图`" class="snapshot-image" />
      <span v-if="phase === 'rendered' || phase === 'ready'" class="location-pin" aria-hidden="true">
        <Icon :svg="strokeIconPaths.locate" :size="20" />
      </span>
      <span v-if="!compact || location.candidate" class="map-label">{{ location.candidate ? '解析候选位置' : location.category }}</span>
      <div v-if="phase === 'idle' || phase === 'loading' || phase === 'unavailable'" class="snapshot-status" role="status">
        <Icon :svg="strokeIconPaths.map" :size="20" />
        <span>{{ phase === 'unavailable' ? '地图暂不可用' : '正在加载地点地图' }}</span>
        <button v-if="phase === 'unavailable'" type="button" @click="capture">重试</button>
      </div>
      <span v-else class="snapshot-source">{{ phase === 'ready' ? '高德地图截图' : '高德地图预览' }}</span>
    </div>
    <figcaption>
      <div v-if="!compact" class="location-title"><strong>{{ location.name }}</strong><span>{{ location.count }} 单</span></div>
      <p v-if="location.address && location.address !== location.name">{{ location.address }}</p>
      <small v-if="coordinate">{{ coordinate }}</small>
      <small v-else>当前记录缺少定位坐标</small>
    </figcaption>
  </figure>
</template>

<style scoped>
.location-card { width: min(100%, 440px); margin: 0; overflow: hidden; border: 1px solid #dce7ec; background: #fff; border-radius: 8px; color: #294b5f; }
.snapshot-panel { position: relative; isolation: isolate; height: clamp(120px, 24cqi, 170px); background: #ecf3f4; }
.capture-map, .snapshot-image { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
.snapshot-image { object-fit: cover; }
.location-pin { pointer-events: none; position: absolute; top: 50%; left: 50%; translate: -50% -50%; z-index: 1; width: 30px; aspect-ratio: 1; display: grid; place-items: center; color: #fff; background: #af4140; border: 2px solid #fff; border-radius: 50%; box-shadow: 0 1px 4px #192f3f40; }
.map-label, .snapshot-source { position: absolute; z-index: 2; padding: 1px 5px; background: #fffffff0; color: #34566a; border-radius: 4px; font-size: 10px; font-weight: 600; }
.map-label { top: 8px; left: 8px; }
.snapshot-source { right: 6px; bottom: 5px; }
.snapshot-status { position: absolute; display: flex; align-items: center; justify-content: center; gap: 6px; inset: 0; background: #edf4f5; color: #587080; font-size: 11px; }
.snapshot-status button { color: #215f69; text-decoration: underline; }
figcaption { padding: 7px 10px; }
.location-title { display: flex; align-items: center; justify-content: space-between; gap: 6px; font-size: 12px; }
.location-title strong { overflow-wrap: anywhere; }
.location-title span { flex: none; font-size: 10px; color: #405f74; border-radius: 4px; background: #edf4f8; padding: 1px 4px; }
figcaption p, figcaption small { display: block; color: #536977; font-size: 11px; overflow-wrap: anywhere; }
figcaption small { font-variant-numeric: tabular-nums; }
</style>
