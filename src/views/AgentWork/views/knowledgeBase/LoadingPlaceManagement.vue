<script setup lang="ts">
import { computed, ref } from 'vue';
import { ElButton, ElDialog, ElMessage } from 'element-plus';
import { Icon } from '@packages/icon';
import { strokeIconPaths } from '@/views/AgentWork/strokeIconPaths';
import LoadingPlaceEditDialog from './LoadingPlaceEditDialog.vue';
import {
  placeIdentity, usePoiDemo,
  type ManagedPlace, type PlaceFields,
} from '@/views/Dispatch/poiDemo';
import { downloadPlaceTemplate, loadingPlaceStats, readPlaceFile, type PlaceImportResult } from './loadingPlaceData';

const props = defineProps<{ kind: PlaceFields['type'] }>();
const poi = usePoiDemo();
const placesOfType = computed(() => poi.records.filter(point => point.type === props.kind));
const query = ref('');
const selected = ref<string[]>([]);
const counts = computed(() => loadingPlaceStats(poi));
const filtered = computed(() => {
  const term = query.value.trim().toLowerCase();
  return placesOfType.value.filter(record =>
    !term || [record.name, record.address, ...record.aliases].some(value => value.toLowerCase().includes(term)));
});
const groups = computed(() => [
  {
    label: '待确认',
    records: filtered.value.filter(record => record.status === '待确认')
      .sort((a, b) => Number(b.risk === '高风险') - Number(a.risk === '高风险')),
  },
  { label: '已确认', records: filtered.value.filter(record => record.status === '已确认') },
].filter(group => group.records.length));
const selectedPlaces = computed(() => poi.records.filter(record => selected.value.includes(record.id)));
const canMerge = computed(() => selectedPlaces.value.length > 1
  && selectedPlaces.value.every(record => record.type === selectedPlaces.value[0]?.type));
const allSelected = computed(() => filtered.value.length > 0 && filtered.value.every(record => selected.value.includes(record.id)));

function toggleVisible(checked: boolean) {
  const visible = filtered.value.map(record => record.id);
  selected.value = checked ? [...new Set([...selected.value, ...visible])] : selected.value.filter(id => !visible.includes(id));
}

type Dialog = 'merge' | 'delete' | 'import';
const editor = ref<{ record?: ManagedPlace }>();
const dialog = ref<Dialog>();
const recordId = ref('');
const busy = ref(false);
const error = ref('');
const targetId = ref('');
const file = ref<File>();
const parsed = ref<PlaceImportResult>();
const editingRecord = computed(() => poi.records.find(record => record.id === recordId.value));
const linked = computed(() => recordId.value ? poi.linkedKeys(recordId.value).length > 0 : false);
const duplicateCount = computed(() => {
  const known = new Set(poi.records.map(placeIdentity));
  let count = 0;
  for (const row of parsed.value?.rows ?? []) {
    const id = placeIdentity(row);
    if (known.has(id)) count++;
    known.add(id);
  }
  return count;
});
const importCount = computed(() => (parsed.value?.rows.length ?? 0) - duplicateCount.value);
const title = computed(() => ({
  merge: '合并地点', delete: '删除地点', import: '导入地点',
})[dialog.value ?? 'merge']);

function openEdit(record?: ManagedPlace) { editor.value = { record }; }

function closeDialog() {
  dialog.value = undefined;
  busy.value = false;
  error.value = '';
}

function openMerge() {
  if (!canMerge.value) return;
  targetId.value = selectedPlaces.value.find(record => record.status === '已确认')?.id ?? selectedPlaces.value[0]!.id;
  dialog.value = 'merge';
}

function merge() {
  if (!poi.mergePlaces(selected.value, targetId.value)) { error.value = '请选择至少两个同类型地点'; return; }
  selected.value = [];
  closeDialog();
  ElMessage.success('地点已合并，关联运单已归入保留地点');
}

function openDelete(record: ManagedPlace) {
  recordId.value = record.id;
  dialog.value = 'delete';
}

function deletePlace() {
  poi.deletePlace(recordId.value);
  selected.value = selected.value.filter(id => id !== recordId.value);
  closeDialog();
  ElMessage.success('地点已删除');
}

function openImport() {
  file.value = undefined;
  parsed.value = undefined;
  dialog.value = 'import';
}

async function selectFile(event: Event) {
  const input = event.target as HTMLInputElement;
  const current = input.files?.[0];
  input.value = '';
  if (!current) return;
  file.value = current;
  parsed.value = undefined;
  error.value = '';
  busy.value = true;
  try {
    const result = await readPlaceFile(current);
    if (dialog.value === 'import' && file.value === current) parsed.value = result;
  } catch (failure) {
    if (dialog.value === 'import' && file.value === current) error.value = (failure as Error).message;
  } finally {
    if (dialog.value === 'import' && file.value === current) busy.value = false;
  }
}

function importPlaces() {
  if (!parsed.value || !importCount.value) return;
  const added = poi.importPlaces(parsed.value.rows);
  closeDialog();
  ElMessage.success(`已导入 ${added} 个地点`);
}
</script>

<template>
  <section class="place-management" :aria-label="`${kind}列表`">
    <div class="place-list">
      <div class="list-tools">
        <label class="search-group">
          <Icon v-if="strokeIconPaths.search" :svg="strokeIconPaths.search" :size="15" aria-hidden="true" />
          <input v-model="query" type="search" aria-label="搜索地点" placeholder="搜索名称、别名或地址" />
        </label>
        <div class="actions">
          <ElButton @click="openImport">导入地点</ElButton>
          <ElButton type="primary" @click="openEdit()">新增地点</ElButton>
        </div>
      </div>

      <div v-if="selectedPlaces.length" class="selection-bar">
        <span>已选 {{ selectedPlaces.length }} 个地点</span>
        <ElButton size="small" :disabled="!canMerge" @click="openMerge">合并地点</ElButton>
        <button type="button" class="text-action" @click="selected = []">清空选择</button>
        <span v-if="selectedPlaces.length > 1 && !canMerge" class="muted">请选择同类型地点</span>
      </div>

      <div v-if="filtered.length" class="table-scroll" tabindex="0" aria-label="地点列表，可横向滚动">
        <table>
          <thead>
            <tr>
              <th scope="col"><input type="checkbox" :checked="allSelected" aria-label="选择当前列表全部地点"
                @change="toggleVisible(($event.target as HTMLInputElement).checked)" /></th>
              <th scope="col">地点名称 / 别名</th>
              <th scope="col">详细地址</th>
              <th scope="col">类型</th>
              <th scope="col">状态</th>
              <th scope="col">围栏模式</th>
              <th scope="col">来源</th>
              <th scope="col" class="numeric">运单数</th>
              <th scope="col" class="numeric" title="有装货点驶离围栏记录的关联运单数">出发运单数</th>
              <th scope="col" class="numeric" title="该地点有未经过装货地或卸货地异常记录的运单数">未触发运单数</th>
              <th scope="col">操作</th>
            </tr>
          </thead>
          <tbody v-for="group in groups" :key="group.label" :aria-label="group.label">
            <tr class="place-group" :class="{ 'place-group-pending': group.label === '待确认' }">
              <th colspan="11" scope="rowgroup">{{ group.label }} <span>{{ group.records.length }} 个地点</span></th>
            </tr>
            <tr v-for="record in group.records" :key="record.id" :class="{ 'pending-row': record.status === '待确认' }">
              <td><input v-model="selected" type="checkbox" :value="record.id" :aria-label="`选择${record.name}`" /></td>
              <th scope="row">
                <strong>{{ record.name }}</strong>
                <small v-if="record.aliases.length" :title="record.aliases.join('、')">{{ record.aliases.join('、') }}</small>
              </th>
              <td class="address-cell">{{ record.address || '—' }}</td>
              <td>{{ record.type }}</td>
              <td>
                <span v-if="record.status === '待确认'" class="tag" :class="record.risk === '高风险' ? 'high' : 'low'">{{ record.risk }}</span>
                <span v-else class="tag confirmed">已确认</span>
              </td>
              <td>{{ record.fence }}</td>
              <td>{{ record.source }}</td>
              <td class="numeric">{{ counts.get(record.id)?.waybills.size ?? 0 }}</td>
              <td class="numeric">{{ counts.get(record.id)?.departed.size ?? 0 }}</td>
              <td class="numeric" :class="{ 'missed': counts.get(record.id)?.missed.size }">{{ counts.get(record.id)?.missed.size ?? 0 }}</td>
              <td>
                <div class="row-actions">
                  <button type="button" class="text-action" :aria-label="`${record.status === '待确认' ? '确认或调整' : '编辑'}${record.name}`"
                    @click="openEdit(record)">{{ record.status === '待确认' ? '确认或调整' : '编辑' }}</button>
                  <button type="button" class="text-action danger" :aria-label="`删除${record.name}`" @click="openDelete(record)">删除</button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-else class="empty">{{ placesOfType.length ? '没有符合当前条件的地点' : `暂无${kind}，可新增或导入地点` }}</p>
    </div>

    <LoadingPlaceEditDialog v-if="editor" :kind="kind" :record="editor.record" @close="editor = undefined" />
    <ElDialog v-if="dialog" :model-value="true" :title="title" width="min(640px, calc(100% - 28px))"
      top="12vh" append-to-body destroy-on-close @close="closeDialog">
      <fieldset v-if="dialog === 'merge'" class="dialog-stack">
        <legend>选择保留地点</legend>
        <p class="muted">保留所选地点的地址、状态、围栏和来源。其他名称并入别名，关联运单去重。任一地点为高风险时，保留高风险标记。</p>
        <label v-for="record in selectedPlaces" :key="record.id" class="merge-option">
          <input v-model="targetId" type="radio" name="merge-target" :value="record.id" />
          <span><strong>{{ record.name }}</strong><small>{{ record.status }} · {{ record.address || '未填写详细地址' }}</small></span>
        </label>
      </fieldset>

      <div v-else-if="dialog === 'delete'" class="dialog-stack">
        <p>删除「{{ editingRecord?.name }}」后，该地点将从知识库和可合并地点中移除。</p>
        <p v-if="linked" class="muted">已关联的运单与历史监控事件会保留。</p>
      </div>

      <div v-else class="dialog-stack">
        <p class="muted">支持 Excel 和 UTF-8 CSV。名称和类型必填，详细地址或坐标至少填写一项。多个别名用分号分隔。</p>
        <p class="muted">地点坐标填「经度,纬度」。多边形围栏形状点填「纬度,经度;纬度,经度;…」，按边界顺序填写 3–100 个顶点。</p>
        <div class="actions">
          <label class="file-picker">选择文件<input type="file" accept=".xlsx,.xls,.csv" aria-label="选择导入文件" @change="selectFile" /></label>
          <ElButton @click="downloadPlaceTemplate">下载模板</ElButton>
        </div>
        <p v-if="file">{{ file.name }} <span v-if="busy">· 正在读取</span></p>
        <div v-if="parsed" class="import-summary">
          <strong>可导入 {{ importCount }} 条</strong> · 重复 {{ duplicateCount }} 条 · 有误 {{ parsed.errors.length }} 条
          <p v-if="!parsed.rows.length && !parsed.errors.length" class="muted">表格中没有地点数据。</p>
          <ul v-if="parsed.errors.length" class="import-errors">
            <li v-for="message in parsed.errors" :key="message">{{ message }}</li>
          </ul>
        </div>
      </div>

      <p v-if="error" class="form-error" role="alert">{{ error }}</p>
      <template #footer>
        <ElButton @click="closeDialog">取消</ElButton>
        <ElButton v-if="dialog === 'merge'" type="primary" :disabled="!targetId" @click="merge">确认合并</ElButton>
        <ElButton v-else-if="dialog === 'delete'" type="danger" @click="deletePlace">删除地点</ElButton>
        <ElButton v-else-if="dialog === 'import'" type="primary" :disabled="busy || !importCount" @click="importPlaces">导入 {{ importCount }} 条</ElButton>
      </template>
    </ElDialog>
  </section>
</template>

<style scoped>
.place-management { color: #172533; min-width: 0; }
.list-tools { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px; }
.actions, .row-actions, .search-group, .selection-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.actions :deep(.el-button + .el-button) { margin-left: 0; }
.place-list { border: 1px solid #e3e6e7; border-radius: 7px; background: #fff; overflow: hidden; }
.list-tools { padding: 12px; }
.search-group { flex: 1 1 200px; max-width: 320px; min-width: 0; flex-wrap: nowrap; padding: 0 9px; min-height: 32px; border: 1px solid #d7dee5; border-radius: 5px; color: #546375; }
.search-group svg { flex: none; }
.search-group input { width: 100%; min-width: 0; outline: none; font-size: 13px; color: #172533; }
.search-group:focus-within { outline: 2px solid #3574a9; outline-offset: 1px; }
.selection-bar { padding: 8px 12px; border-top: 1px solid #dbe5ee; background: #f3f7fb; font-size: 12px; }
.table-scroll { overflow: auto; }
table { width: 100%; border-collapse: collapse; font-size: 12px; text-align: left; }
thead { background: #f4f6f7; color: #566577; }
th, td { padding: 10px 8px; border-top: 1px solid #e8ebed; white-space: nowrap; }
th { font-weight: 600; }
tbody th, .address-cell { min-width: 135px; max-width: 235px; white-space: normal; overflow-wrap: anywhere; }
tbody small, .merge-option small { display: block; color: #586a7b; font-size: 11px; margin-top: 3px; font-weight: 400; }
.place-group th { background: #f4f6f7; color: #45566a; }
.place-group-pending th { background: #fff4dd; color: #784609; }
.place-group span { margin-left: 6px; font-weight: 400; }
.pending-row { background: #fffcf6; }
.pending-row td:first-child { box-shadow: inset 2px 0 #d39a42; }
.numeric { text-align: right; font-variant-numeric: tabular-nums; }
.tag { display: inline-block; padding: 2px 6px; border-radius: 4px; }
.confirmed { color: #166346; background: #e8f5ee; }
.high { color: #a72822; background: #fcece9; }
.low { color: #4e657d; background: #edf2f6; }
.missed, .danger, .form-error { color: #a72822; }
.missed { font-weight: 700; }
.text-action { color: #23598b; }
.text-action:hover { text-decoration: underline; }
.text-action.danger { color: #a72822; }
.row-actions { flex-wrap: nowrap; }
.empty { padding: 30px 16px; text-align: center; color: #546375; font-size: 13px; }
.dialog-stack { display: grid; min-width: 0; gap: 10px; }
.dialog-stack legend { font-weight: 650; margin-bottom: 4px; }
.muted { color: #546375; font-size: 12px; }
.merge-option, .import-summary { border: 1px solid #dce4ec; border-radius: 5px; padding: 8px 10px; }
.merge-option { display: flex; align-items: baseline; gap: 9px; cursor: pointer; }
.file-picker { position: relative; display: inline-flex; align-items: center; cursor: pointer; border: 1px solid #d7dee5; border-radius: 4px; padding: 5px 12px; }
.file-picker input { position: absolute; inset: 0; width: 100%; opacity: 0; cursor: pointer; }
.file-picker:focus-within, button:focus-visible, .table-scroll:focus-visible { outline: 2px solid #3574a9; outline-offset: 2px; }
.import-errors { max-height: 150px; overflow: auto; color: #a72822; padding-top: 5px; }
.form-error { margin-top: 10px; }
</style>
