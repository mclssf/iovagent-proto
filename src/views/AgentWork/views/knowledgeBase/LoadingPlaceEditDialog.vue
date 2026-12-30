<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import { ElButton, ElDialog, ElMessage } from 'element-plus';
import { Icon } from '@packages/icon';
import { agentWorkData } from '@/pinia/agentWork';
import { usePhase1 } from '@/pinia/phase1';
import { strokeIconPaths } from '@/views/AgentWork/strokeIconPaths';
import ReviewMarker from '@/views/PrototypeReview/ReviewMarker.vue';
import { locatePoi, reverseLocatePoi } from '@/views/Dispatch/poiGeocoding';
import type { Coordinate } from '@/views/Dispatch/dispatchDemo';
import LoadingPlaceMap from './LoadingPlaceMap.vue';
import { fenceModes, placeIdentity, placeTypes, poiDistance, uniqueAliases, usePoiDemo, validateFencePath, validatePlace,
  type ManagedPlace, type PlaceFields } from '@/views/Dispatch/poiDemo';

const props = defineProps<{
  kind: PlaceFields['type'];
  record?: ManagedPlace;
  context?: string;
  fromDocument?: boolean;
  projectId?: string;
}>();
const emit = defineEmits<{ close: []; saved: [confirmed: boolean] }>();
const poi = usePoiDemo();
const work = agentWorkData();
const phase = usePhase1();
const recordId = computed(() => props.record?.id ?? '');
const editingRecord = computed(() => poi.records.find(record => record.id === recordId.value));
const title = computed(() => {
  if (props.fromDocument || props.record?.status === '待确认') return '确认或调整地点';
  return props.record ? '编辑地点' : '新增地点';
});
const error = ref('');
const initial = props.record ?? emptyPlace();
const draft = ref<PlaceFields>({ ...initial });
const aliases = ref<string[]>([...initial.aliases]);
const resolving = ref<'address' | 'coordinate'>();
const confirming = ref(false);
const selectedCandidate = ref('');
let locationRequest = 0;
const longitude = ref(initial.coordinate ? String(initial.coordinate[0]) : '');
const latitude = ref(initial.coordinate ? String(initial.coordinate[1]) : '');
const drawing = ref(false);
const focus = ref(0);
const coordinate = computed<Coordinate | undefined>(() => {
  if (!longitude.value.trim() || !latitude.value.trim()) return undefined;
  const lng = Number(longitude.value);
  const lat = Number(latitude.value);
  return Number.isFinite(lng) && Number.isFinite(lat) && Math.abs(lng) <= 180 && Math.abs(lat) <= 90
    ? [lng, lat] : undefined;
});
const candidates = computed(() => {
  const origin = editingRecord.value;
  const names = [draft.value.name, ...aliases.value].map(value => value.trim()).filter(Boolean);
  const address = draft.value.address.trim();
  return poi.records
    .filter(point => point.id !== recordId.value && point.type === draft.value.type
      && point.status === '已确认' && !point.risk && point.coordinate && point.address)
    .map(point => {
      const distance = origin?.coordinate && Boolean(origin.mapCoordinate) === Boolean(point.mapCoordinate)
        ? poiDistance(origin.coordinate, point.coordinate!) : Infinity;
      const labelMatch = [point.name, ...point.aliases].some(label =>
        names.some(name => name === label || (name.length >= 3 && (label.includes(name) || name.includes(label)))));
      const addressMatch = address.length >= 4 && point.address.includes(address);
      return { point, distance, match: labelMatch || addressMatch };
    })
    .filter(item => item.match || item.distance <= 1000)
    .sort((a, b) => Number(b.match) - Number(a.match) || a.distance - b.distance)
    .slice(0, 4)
    .map(item => item.point);
});
const linked = computed(() => Boolean(props.fromDocument || (recordId.value && poi.linkedKeys(recordId.value).length)));
function emptyPlace(): PlaceFields {
  return { name: '', aliases: [], address: '', type: props.kind, status: '待确认', risk: '低风险', fence: '圆形', source: '录入' };
}

function invalidateResolution() {
  locationRequest++;
  resolving.value = undefined;
  error.value = '';
}

function setLocation(point: Coordinate, mapCoordinate: boolean) {
  longitude.value = String(point[0]);
  latitude.value = String(point[1]);
  draft.value.coordinate = point;
  draft.value.mapCoordinate = mapCoordinate;
}

function pickPoint(point: Coordinate) {
  invalidateResolution();
  selectedCandidate.value = '';
  setLocation(point, true);
}

function selectCandidate(point: ManagedPlace) {
  if (!point.coordinate || drawing.value) return;
  invalidateResolution();
  selectedCandidate.value = point.id;
  draft.value.address = point.address;
  setLocation(point.coordinate, Boolean(point.mapCoordinate));
  focus.value++;
}

function editAddress() {
  invalidateResolution();
  selectedCandidate.value = '';
  draft.value.coordinate = undefined;
  draft.value.mapCoordinate = undefined;
  longitude.value = '';
  latitude.value = '';
}

function editCoordinates() {
  invalidateResolution();
  selectedCandidate.value = '';
}

async function resolveLocation(mode: 'address' | 'coordinate') {
  if (drawing.value) return;
  invalidateResolution();
  const request = locationRequest;
  const address = draft.value.address.trim();
  const point = coordinate.value;
  if (mode === 'address' && !address) { error.value = '请先填写详细地址'; return; }
  if (mode === 'coordinate' && !point) { error.value = '请填写有效的经度和纬度'; return; }

  resolving.value = mode;
  selectedCandidate.value = '';
  try {
    if (mode === 'address') {
      const result = await locatePoi(address);
      if (request !== locationRequest) return;
      draft.value.address = result.address;
      setLocation(result.coordinate, result.mapCoordinate);
      focus.value++;
    } else if (point) {
      const existing = draft.value.coordinate;
      const samePoint = existing?.[0] === point[0] && existing[1] === point[1];
      const inMapCoordinates = samePoint ? Boolean(draft.value.mapCoordinate) : true;
      setLocation(point, inMapCoordinates);
      focus.value++;
      const match = await reverseLocatePoi(point, inMapCoordinates);
      if (request === locationRequest) draft.value.address = match;
    }
  } catch (failure) {
    if (request === locationRequest) error.value = (failure as Error).message;
  } finally {
    if (request === locationRequest) resolving.value = undefined;
  }
}

async function savePlace(confirm = false) {
  if (drawing.value || resolving.value || confirming.value) return;
  confirm ||= Boolean(props.fromDocument || recordId.value);
  const name = draft.value.name.trim();
  const lng = longitude.value.trim();
  const lat = latitude.value.trim();
  if (Boolean(lng) !== Boolean(lat)) { error.value = '请同时填写经度和纬度'; return; }
  if (lng && (Number(lng) !== draft.value.coordinate?.[0] || Number(lat) !== draft.value.coordinate?.[1])) {
    error.value = '请先确认坐标，或直接在地图上选择位置';
    return;
  }
  const point: PlaceFields = {
    name, address: draft.value.address.trim(), aliases: uniqueAliases(name, aliases.value.flatMap(value => value.split(/[；;、\n]/))),
    type: draft.value.type, status: confirm ? '已确认' : draft.value.status, risk: draft.value.risk,
    fence: draft.value.fence, source: draft.value.source, coordinate: lng ? [Number(lng), Number(lat)] : undefined,
    mapCoordinate: lng ? Boolean(draft.value.mapCoordinate) : undefined,
    fencePath: draft.value.fence === '多边形' ? draft.value.fencePath : undefined,
    radiusMeters: draft.value.fence === '圆形' ? draft.value.radiusMeters || undefined : undefined,
  };
  if (editingRecord.value && editingRecord.value.name !== name) {
    point.aliases = uniqueAliases(name, [...point.aliases, editingRecord.value.name]);
  }
  error.value = validatePlace(point) || (point.fence === '多边形' ? validateFencePath(point.fencePath ?? []) : '');
  if (error.value) return;
  if (!recordId.value && poi.records.some(record => placeIdentity(record) === placeIdentity(point))) {
    error.value = '已有同类型、同名称和地址的地点，请在列表中核对。';
    return;
  }
  if (recordId.value) {
    const projectId = props.projectId ?? editingRecord.value?.projectId ?? work.currentProjectId;
    confirming.value = true;
    try {
      const result = await poi.adjustPlace(recordId.value, point, projectId, phase.config(projectId).fenceRadii);
      if (!result) { error.value = '保存失败，请检查地点和关联运单。'; return; }
      const replay = result.waybills
        ? `近 7 天回算 ${result.waybills} 单，生成 ${result.events} 条围栏事件。`
        : '近 7 天没有需要回算的关联运单。';
      ElMessage.success(`${result.merged ? '已合并至' : '已保存'}「${result.name}」。${replay}`);
    } catch (failure) {
      error.value = (failure as Error).message;
      return;
    } finally {
      confirming.value = false;
    }
  } else {
    poi.createPlace(point);
    poi.persist();
    ElMessage.success('地点已保存');
  }
  emit('saved', confirm || point.status === '已确认');
  emit('close');
}


onBeforeUnmount(invalidateResolution);
</script>

<template>
  <ElDialog :model-value="true" :title="title" width="min(1160px, calc(100% - 28px))" top="4vh"
    append-to-body destroy-on-close @close="emit('close')">
    <p v-if="context" class="editor-context">{{ context }}</p>
      <form id="loading-place-form" class="place-editor" :inert="confirming || undefined" @submit.prevent="savePlace()">
        <LoadingPlaceMap :coordinate="draft.coordinate" :map-coordinate="draft.mapCoordinate" :path="draft.fencePath"
          :radius="draft.radiusMeters" :polygon="draft.fence === '多边形'" :focus="focus" @pick="pickPoint"
          @update:path="draft.fencePath = $event; error = ''" @drawing="drawing = $event" />
        <div class="place-form">
          <label>名称<input v-model="draft.name" required /></label>
          <fieldset class="full-field aliases">
            <legend>别名</legend>
            <div v-for="(_, index) in aliases" :key="index" class="field-action">
              <input v-model="aliases[index]" :aria-label="`别名 ${index + 1}`" />
              <button type="button" class="text-action" :aria-label="`移除别名 ${index + 1}`" @click="aliases.splice(index, 1)">移除</button>
            </div>
            <button type="button" class="text-action" @click="aliases.push('')">＋ 添加别名</button>
          </fieldset>
          <div class="full-field resolution-field" :class="{ 'review-target review-target-confirm': fromDocument }">
            <label for="loading-place-address">详细地址</label>
            <div class="field-action">
              <input id="loading-place-address" v-model="draft.address" placeholder="省、市、区及道路门牌号" @input="editAddress" />
              <ElButton aria-label="确认地址" :data-review-location-action="fromDocument ? '' : undefined"
                :loading="resolving === 'address'" :disabled="drawing" @click="resolveLocation('address')">确认</ElButton>
            </div>
            <ReviewMarker v-if="fromDocument" change="confirmLocation" />
          </div>
          <div class="full-field resolution-field">
            <span>高德坐标</span>
            <div class="field-action coordinate-fields">
              <input v-model="longitude" aria-label="经度" placeholder="经度" inputmode="decimal" @input="editCoordinates" />
              <input v-model="latitude" aria-label="纬度" placeholder="纬度" inputmode="decimal" @input="editCoordinates" />
              <ElButton aria-label="确认坐标" :loading="resolving === 'coordinate'" :disabled="drawing" @click="resolveLocation('coordinate')">确认</ElButton>
            </div>
          </div>
          <section v-if="candidates.length" class="full-field location-candidates" aria-label="候选位置">
            <h4>候选位置</h4>
            <button v-for="point in candidates" :key="point.id" type="button"
              :aria-pressed="selectedCandidate === point.id" :disabled="drawing" @click="selectCandidate(point)">
              <Icon :svg="strokeIconPaths.locate" :size="16" />
              <span><strong>{{ point.name }}</strong><small>{{ point.address }}</small></span>
            </button>
          </section>
          <label>类型
            <select v-model="draft.type" :disabled="linked"><option v-for="item in placeTypes" :key="item">{{ item }}</option></select>
          </label>
          <label v-if="draft.fence === '圆形'">围栏半径（米）<input v-model.number="draft.radiusMeters" type="number" min="1" max="50000" placeholder="使用项目默认半径" /></label>
          <label>围栏模式<select v-model="draft.fence"><option v-for="item in fenceModes" :key="item">{{ item }}</option></select></label>
        </div>
      </form>

    <p v-if="error" class="form-error" role="alert">{{ error }}</p>
    <template #footer>
      <ElButton @click="emit('close')">取消</ElButton>
      <ElButton v-if="fromDocument || editingRecord?.status === '待确认'" type="primary" :disabled="Boolean(resolving) || drawing" :loading="confirming" @click="savePlace(true)">确认地点</ElButton>
      <ElButton v-else type="primary" native-type="submit" form="loading-place-form"
        :loading="confirming" :disabled="Boolean(resolving) || drawing">保存地点</ElButton>
    </template>
  </ElDialog>
</template>

<style scoped>
.editor-context { color: #435e71; margin-bottom: 10px; font-size: 13px; }
.place-editor { display: grid; grid-template-columns: minmax(0, 1fr) minmax(275px, 330px); gap: 16px; align-items: start; }
.place-form { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.place-form label { display: grid; gap: 4px; }
.full-field { grid-column: 1 / -1; }
@media (max-width: 700px) { .place-editor { grid-template-columns: minmax(0, 1fr); } }
.resolution-field, .aliases, .location-candidates { display: grid; min-width: 0; gap: 5px; }
.aliases legend { margin-bottom: 4px; }
.aliases > button { justify-self: start; }
.field-action { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 6px; }
.coordinate-fields { grid-template-columns: repeat(2, minmax(0, 1fr)) auto; }
.location-candidates h4 { color: #172533; font-weight: 650; }
.location-candidates button { display: flex; align-items: flex-start; gap: 8px; padding: 6px 8px; min-width: 0; text-align: left; border: 1px solid #dce4ec; border-radius: 5px; }
.location-candidates button:hover, .location-candidates button[aria-pressed=true] { border-color: #86aed4; background: #eef5fb; }
.location-candidates svg { flex: none; color: #23598b; margin-top: 2px; }
.location-candidates small { display: block; color: #546375; }

.place-form input, .place-form select { min-width: 0; height: 33px; padding: 0 8px; border: 1px solid #d7dee5; border-radius: 4px; background: #fff; color: #172533; font-size: 13px; }
.form-error { color: #a72822; margin-top: 10px; }
.text-action { color: #23598b; }
.text-action:hover { text-decoration: underline; }
</style>
