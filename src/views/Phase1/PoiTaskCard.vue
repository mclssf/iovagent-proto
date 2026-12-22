<script setup lang="ts">
import ReviewMarker from '@/views/PrototypeReview/ReviewMarker.vue';
import { computed, ref } from 'vue';
import { ElButton, ElDialog, ElInputNumber, ElMessage } from 'element-plus';
import { Icon } from '@packages/icon';
import { strokeIconPaths } from '@/views/AgentWork/strokeIconPaths';
import { poiMonitorTasks } from './catalog';
import { usePoiDemo } from '@/views/Dispatch/poiDemo';

const props = defineProps<{ projectId: string; type: 'merge' | 'sync' }>();
const poi = usePoiDemo();
const config = computed(() => poi.settingsFor(props.projectId));
const title = computed(() => poiMonitorTasks.find(task => task.id === props.type)?.name);
const enabled = computed(() => config.value[props.type]);
const editing = ref(false);
const radius = ref<number>();
function toggle() { poi.updateSettings(props.projectId, { [props.type]: !enabled.value }); }
function save() {
  if (!radius.value || !Number.isInteger(radius.value) || radius.value > 10000) return;
  poi.updateSettings(props.projectId, { radius: radius.value });
  editing.value = false;
}
function sync() {
  const count = poi.syncSample(props.projectId);
  ElMessage.success(count ? `演示同步完成，新增 ${count} 个 POI` : '演示同步完成，没有新增 POI');
}
</script>

<template>
  <article class="dt-task-card review-target review-target-task">
    <div class="dt-task-main">
      <div class="dt-task-heading">
        <span class="dt-task-symbol"><Icon :svg="strokeIconPaths.locate" :size="17" /></span>
        <h2>{{ title }}</h2>
        <span class="dt-badge" :class="{ blue: enabled }">{{ enabled ? '已开启' : '已停止' }}</span>
      </div>
      <p class="dt-trigger">系统任务 · {{ type === 'merge' ? '位置确认时触发' : '客户系统同步' }}</p>
      <p class="dt-task-description">{{ type === 'merge' ? `查找 ${config.radius} 米内的 POI，确认时选择合并或新增位置。` : '从客户系统同步装卸货地点与坐标。' }}</p>
      <p v-if="type === 'sync' && config.lastSync" class="dt-trigger">最近演示同步：{{ config.lastSync }}</p>
    </div>
    <footer class="dt-task-footer">
      <span class="dt-task-meta">{{ type === 'merge' ? `合并距离：${config.radius} 米` : '客户系统演示数据' }}</span>
      <div class="dt-task-actions">
        <button v-if="type === 'merge'" class="dt-icon" type="button" aria-label="编辑 POI自动合并" @click="radius = config.radius; editing = true"><Icon :svg="strokeIconPaths.edit" :size="15" /></button>
        <button v-else-if="enabled" class="dt-button" type="button" @click="sync">模拟同步</button>
        <button class="dt-icon" type="button" :aria-label="`${enabled ? '暂停' : '开始'} ${title}`" @click="toggle"><Icon :svg="enabled ? strokeIconPaths.pause : strokeIconPaths.play" :size="15" /></button>
      </div>
    </footer>
    <ReviewMarker :change="type === 'merge' ? 'merge' : 'sync'" />
    <ElDialog v-if="type === 'merge'" v-model="editing" title="编辑 POI自动合并" width="min(420px, 94vw)" append-to-body>
      <label>合并距离 <ElInputNumber v-model="radius" aria-label="合并距离" :min="1" :max="10000" :precision="0" /> 米</label>
      <template #footer><ElButton @click="editing = false">取消</ElButton><ElButton type="primary" :disabled="!radius" @click="save">保存</ElButton></template>
    </ElDialog>
  </article>
</template>
