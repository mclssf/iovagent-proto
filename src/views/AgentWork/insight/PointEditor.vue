<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import { ElButton, ElCheckbox } from 'element-plus';
import AppDialog from '@/components/AppDialog.vue';
import { loadAMap } from '@/utils/amap';
import PointMap from './PointMap.vue';
import type { Point, PlaceDraft } from './model';
import { validPosition } from './pointDialogue';

const props = defineProps<{ draft:PlaceDraft; center?:Point; edit?:boolean; candidate?:boolean }>();
const emit = defineEmits<{ save:[data:PlaceDraft & {position:Point}, confirm:boolean]; close:[] }>();
const confirm = ref(false);
const name = ref(props.draft.name);
const note = ref(props.draft.note);
const radius = ref(props.draft.radius);
const lon = ref(props.draft.position?.[0].toString() || '');
const lat = ref(props.draft.position?.[1].toString() || '');
const position = computed(() => {
  const p:Point = [+lon.value, +lat.value];
  return lon.value && lat.value && validPosition(p) ? p : undefined;
});
const validRadius = computed(() => Number.isInteger(radius.value) && radius.value >= 10 && radius.value <= 5000);
const searching = ref(false);
const error = ref('');
let generation = 0;
let timer: ReturnType<typeof setTimeout>;
function cancelSearch() {
  generation++;
  clearTimeout(timer);
  searching.value = false;
  error.value = '';
}
onBeforeUnmount(cancelSearch);
function pick(p:Point) {
  cancelSearch();
  lon.value = p[0].toFixed(6);
  lat.value = p[1].toFixed(6);
}
type Geocoder = {
  getLocation(address:string, cb:(status:string, result:{ geocodes?: {location:AMap.LngLat}[] })=>void):void;
};
async function search() {
  cancelSearch();
  const token = generation;
  const fail = () => {
    if (token !== generation) return;
    cancelSearch();
    error.value = '未找到唯一位置，请补充详细地址或在地图上选点。';
  };
  searching.value = true;
  timer = setTimeout(fail, 8000);
  try {
    const api = await loadAMap(['AMap.Geocoder']) as typeof AMap & { Geocoder:new(opts:{city:string})=>Geocoder };
    if (token !== generation) return;
    new api.Geocoder({city:'全国'}).getLocation(name.value.trim(), (status, data) => {
      if (token !== generation) return;
      if (status !== 'complete' || data.geocodes?.length !== 1) return fail();
      pick(data.geocodes[0].location.toArray());
    });
  } catch { fail(); }
}
function save() {
  if (!position.value || !name.value.trim() || !validRadius.value || searching.value) return;
  emit('save',{ route:props.draft.route, name:name.value.trim(), note:note.value, radius:radius.value, position:position.value },confirm.value);
}
</script>

<template>
  <AppDialog :model-value="true" :title="edit ? '编辑风险点' : '确认风险点'" width="min(640px, 94vw)" @closed="emit('close')">
    <div class="rp-fields ri">
      <div class="ri-muted">{{ draft.route }}</div>
      <label>地点名称
        <span class="rp-search">
          <input v-model="name" maxlength="80" autofocus placeholder="输入地名或详细地址" @input="cancelSearch" />
          <ElButton :disabled="!name.trim()" :loading="searching" @click="search">查找位置</ElButton>
        </span>
      </label>
      <PointMap editable :center="center" :position="position" :radius="validRadius ? radius : 100" @pick="pick" />
      <div class="rp-coords">
        <label>经度<input v-model="lon" type="number" step="any" aria-label="经度" @input="cancelSearch" /></label>
        <label>纬度<input v-model="lat" type="number" step="any" aria-label="纬度" @input="cancelSearch" /></label>
        <label>半径（米）<input v-model.number="radius" type="number" min="10" max="5000" /></label>
      </div>
      <span v-if="error || !validRadius || !position" class="ri-note" role="status">{{ error || (!validRadius ? '半径应为 10 至 5000 米的整数。' : '请点击地图选点，或填写有效的高德经纬度。') }}</span>
      <label>风险说明<textarea v-model="note" rows="2" maxlength="240" placeholder="例如：旧料场入口，夜间有重车停靠" /></label>
      <ElCheckbox v-if="candidate" v-model="confirm">确认为企业风险点，纳入后续线路核查</ElCheckbox>
    </div>
    <template #footer>
      <ElButton @click="emit('close')">取消</ElButton>
      <ElButton type="primary" :disabled="!name.trim() || !position || !validRadius || searching" @click="save">{{ edit ? '保存修改' : '确认入库' }}</ElButton>
    </template>
  </AppDialog>
</template>

<style scoped>
.rp-fields { display:grid; gap:12px; }
.rp-fields label:not(.el-checkbox) { min-width:0; display:grid; gap:4px; }
.rp-fields input { width:100%; }
.rp-search { display:flex; align-items:center; gap:8px; }
.rp-coords { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:8px; }
.rp-fields .ri-note { margin:0; }
</style>
