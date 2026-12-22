<script setup lang="ts">
import { computed, ref } from 'vue';
import { ElButton, ElDialog, ElMessage } from 'element-plus';
import { agentWorkData } from '@/pinia/agentWork';
import { convertGpsCoordinates, loadAMap } from '@/utils/amap';
import LoadingPlaceEditDialog from '@/views/AgentWork/views/knowledgeBase/LoadingPlaceEditDialog.vue';
import ReviewMarker from '@/views/PrototypeReview/ReviewMarker.vue';
import type { Coordinate } from './dispatchDemo';
import { placeType, poiDistance, usePoiDemo, type ManagedPlace, type PlaceFields, type PoiLocation, type PoiStop } from './poiDemo';
import { withPoiTimeout } from './poiGeocoding';

const props = defineProps<{ point: PoiStop }>();
const emit = defineEmits<{ close: [] }>();
const poi = usePoiDemo();
const projectId = agentWorkData().currentProjectId;
const kind = placeType(props.point.role);
const record = poi.records.find(place => place.id === poi.placeId(props.point.key));
const draft = ref<PlaceFields>({
  name: props.point.name || record?.name || '',
  address: props.point.address || record?.address || '',
  aliases: record?.aliases ?? [],
  type: kind,
  status: '待确认',
  risk: record?.risk ?? props.point.risk ?? '低风险',
  fence: record?.fence ?? '圆形',
  fencePath: record?.fencePath,
  source: record?.source ?? '运单信息',
  coordinate: record ? record.coordinate : props.point.coordinate,
  mapCoordinate: record ? record.mapCoordinate : props.point.mapCoordinate,
});
const choosing = ref(false);
const choice = ref<string>();
const error = ref('');
const settings = computed(() => poi.settingsFor(projectId));
const matches = ref<{ point: ManagedPlace & PoiLocation; distance: number }[]>([]);
const candidates = computed(() => settings.value.merge ? matches.value.filter(item => item.distance <= settings.value.radius) : []);

async function confirmLocation(location: PlaceFields & { coordinate: Coordinate }) {
  const places = settings.value.merge ? poi.places(projectId, props.point.role) : [];
  const raw = [location, ...places];
  const mixedCoordinates = places.some(item => Boolean(item.mapCoordinate) !== Boolean(location.mapCoordinate));
  const coordinates = mixedCoordinates ? await withPoiTimeout((async () => {
    const amap = await loadAMap();
    return Promise.all(raw.map(async item => item.mapCoordinate ? item.coordinate : (await convertGpsCoordinates(amap, [item.coordinate]))[0]!));
  })(), '附近地点查询超时，请重试') : raw.map(item => item.coordinate);
  matches.value = places.map((item, index) => ({ point: item, distance: poiDistance(coordinates[0]!, coordinates[index + 1]!) }))
    .sort((a, b) => a.distance - b.distance);
  draft.value = location;
  choice.value = candidates.value.length ? undefined : 'new';
  error.value = '';
  choosing.value = true;
}

function save() {
  if (!choice.value) return;
  const target = candidates.value.find(item => item.point.id === choice.value)?.point;
  if (choice.value !== 'new' && (!target || !poi.records.includes(target))) {
    error.value = '该地点已无法合并，请重新选择或新增位置。';
    return;
  }
  poi.save(projectId, props.point, draft.value, target);
  ElMessage.success(target ? '已合并并更新单据位置' : '已新增并更新单据位置');
  emit('close');
}
</script>

<template>
  <LoadingPlaceEditDialog v-if="!choosing" :kind="kind" :record="record"
    :document-edit="{ fields: draft, confirm: confirmLocation }" @close="emit('close')" />
  <ElDialog v-else :model-value="true" title="确认位置" width="min(600px, calc(100% - 32px))" append-to-body @close="emit('close')">
    <div class="poi-form review-target review-target-confirm">
      <ReviewMarker change="confirmLocation" />
      <p><strong>{{ draft.name }}</strong><template v-if="draft.address"> · {{ draft.address }}</template></p>
      <p class="poi-muted">{{ !settings.merge ? '项目已关闭 POI 自动合并，可直接新增位置。' : candidates.length ? `已找到 ${settings.radius} 米内的 ${candidates.length} 个 POI，请选择合并或新增。` : `${settings.radius} 米内没有可合并的 POI，可直接新增位置。` }}</p>
      <label v-for="{ point: candidate, distance } in candidates" :key="candidate.id" class="poi-choice">
        <input v-model="choice" type="radio" :value="candidate.id" /> <span><strong>合并到 {{ candidate.name }}</strong><small>{{ candidate.address }} · 相距 {{ distance }} 米</small></span>
      </label>
      <label class="poi-choice"><input v-model="choice" type="radio" value="new" /> 新增位置</label>
      <p v-if="error" class="poi-error" role="alert">{{ error }}</p>
    </div>
    <template #footer>
      <ElButton @click="choosing = false">上一步</ElButton>
      <ElButton type="primary" :disabled="!choice" @click="save">保存位置</ElButton>
    </template>
  </ElDialog>
</template>

<style scoped>
.poi-form{display:grid;gap:12px}.poi-form p{margin:0}.poi-muted{color:#64748b}.poi-error{color:#b91c1c}.poi-choice{display:flex;align-items:center;gap:9px;padding:9px 12px;border:1px solid #dbe4ee;border-radius:5px;cursor:pointer}.poi-choice small{display:block;color:#64748b}
</style>
