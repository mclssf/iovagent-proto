<script setup lang="ts">
import ReviewMarker from '@/views/PrototypeReview/ReviewMarker.vue';
import { computed, ref } from 'vue';
import { ElPopover } from 'element-plus';
import { Icon } from '@packages/icon';
import { strokeIconPaths } from '@/views/AgentWork/strokeIconPaths';
import type { DispatchStop } from './dispatchDemo';
import PoiEditDialog from './PoiEditDialog.vue';
import { poiLabel, usePoiDemo, type PoiStop } from './poiDemo';

const props = defineProps<{ documentId: string; stops: DispatchStop[]; review?: boolean; waybillDetail?: boolean }>();
const editing = ref<PoiStop>();
const poi = usePoiDemo();
const points = computed(() => props.stops.map(stop => poi.resolve(props.documentId, stop)));
const editablePoint = computed(() => points.value.find(point => props.waybillDetail ? point.linked && point.risk : point.risk === '高风险' || point.missedAt));
function openReviewLocation() {
  editing.value = editablePoint.value;
}
</script>

<template>
  <div class="poi-route review-target review-target-route"
    :data-review-editable="review && editablePoint ? '' : undefined"
    @review-open-location="openReviewLocation"
  >
    <template v-for="(role, index) in (['提货', '卸货'] as const)" :key="role">
      <span v-if="index" class="poi-arrow" aria-hidden="true">→</span>
      <div class="poi-group">
        <template v-for="point in points.filter(item => item.role === role)" :key="point.key">
          <ElPopover v-if="(waybillDetail && point.linked) || point.risk === '高风险' || (point.name && point.address)"
            trigger="click" placement="bottom-start" :width="250">
            <template #reference>
              <button v-if="waybillDetail" type="button" class="poi-detail"
                :aria-label="`查看${point.role === '提货' ? '装货地' : '卸货地'} ${poiLabel(point)} 的详细地址${point.risk ? ' · POI' + point.risk : ''}`">
                <span class="poi-address">{{ poiLabel(point) }}</span>
                <span v-if="point.risk" class="poi-flag" :class="point.risk === '高风险' ? 'poi-high' : 'poi-low'">{{ point.risk }}</span>
              </button>
              <button v-else-if="point.risk === '高风险'" type="button" class="poi-flag poi-high"
                :aria-label="`${poiLabel(point)} · POI${point.risk}`"><Icon :svg="strokeIconPaths.alert" :size="13" />{{ poiLabel(point) }}</button>
              <button v-else type="button" class="poi-address" :aria-label="`查看${point.name}详细地址`">{{ poiLabel(point) }}</button>
            </template>
            <template #default="{ hide }">
              <p>{{ point.address || '暂无详细地址' }}</p>
              <p v-if="!waybillDetail && point.risk === '高风险'">当前位置可能存在异常，请确认或调整。</p>
              <button v-if="point.linked && (waybillDetail || point.risk === '高风险')" type="button" class="poi-link"
                @click="hide(); editing = point">位置矫正</button>
            </template>
          </ElPopover>
          <span v-else>{{ poiLabel(point) }}</span>
        </template>
      </div>
    </template>
    <ReviewMarker v-if="review && points.length" change="location" />
    <PoiEditDialog v-if="editing" :point="editing" @close="editing = undefined" />
  </div>
</template>

<style scoped>
.poi-route{display:flex;align-items:baseline;gap:7px;flex-wrap:wrap}.poi-group{display:grid;gap:3px;min-width:0}.poi-arrow{color:#64748b}.poi-route button:not(.review-marker){font:inherit;text-align:left;cursor:pointer}.poi-flag{display:inline-flex;align-items:center;gap:4px;border-radius:4px;padding:1px 4px}.poi-flag svg{flex:none}.poi-high{color:#b91c1c;background:#fef2f2}.poi-address,.poi-link{color:#245c9c;cursor:pointer}.poi-link{margin-top:6px;font-weight:600;text-align:left}
.poi-detail{display:inline-flex;align-items:center;flex-wrap:wrap;gap:5px}
.poi-detail:hover .poi-address{text-decoration:underline}
.poi-detail .poi-flag{font-size:11px}
.poi-low{color:#854d0e;background:#fef3c7}
</style>
