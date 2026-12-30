<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import AppDialog from '@/components/AppDialog.vue';
import IssueDisposition from './IssueDisposition.vue';
import type { IssueAction, PriorityType } from './types';
import LocationSnapshotCard from './LocationSnapshotCard.vue';
import type { ReminderOrder, ReminderSummary } from './notificationRules';

const props = defineProps<{ summary: ReminderSummary; pendingIds: ReadonlySet<string> }>();
const emit = defineEmits<{
  popup: [open: boolean];
  action: [label: string, order: ReminderOrder, action: IssueAction, issueId?: string];
}>();
const priorityByLabel: Record<string, PriorityType> = { 异常停车: '超时停车', 在途离线: '在途离线', 线路偏离: '线路偏离' };
const index = ref(0);
const openedOrderId = ref<string>();
const operatedOrderId = ref<string>();
const expanded = ref(false);
const selection = ref<Record<string, string>>({});
const slides = computed(() => props.summary.orders.map(order => {
  const locations = order.locations ?? [];
  const location = locations.find(point => point.id === selection.value[order.id]) ?? locations[0];
  return { order, locations, location, pending: locations.some(point => props.pendingIds.has(point.id)) };
}));
const openedSlide = computed(() => slides.value.find(slide => slide.order.id === openedOrderId.value));
watch(() => openedOrderId.value != null, open => emit('popup', open));
watch(slides, current => {
  const id = operatedOrderId.value;
  if (!id) return;
  const handled = current.findIndex(slide => slide.order.id === id);
  if (handled < 0 || current[handled].pending) return;
  operatedOrderId.value = undefined;
  const next = current.findIndex((slide, position) => position > handled && slide.pending);
  if (next !== -1) {
    index.value = next;
    expanded.value = false;
  }
});

function closeReview() {
  openedOrderId.value = undefined;
}

function reviewAction(order: ReminderOrder, action: IssueAction, issueId: string) {
  operatedOrderId.value = order.id;
  emit('action', props.summary.label, order, action, issueId);
}

const visibleSlides = computed(() => expanded.value ? slides.value : slides.value.slice(index.value, index.value + 1));
const number = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 1 });
const duration = (minutes: number | null) => minutes == null ? '时长待核实' : number.format(minutes) + ' 分钟';
</script>

<template>
  <section class="scheduled-card" :aria-label="summary.label + '定时汇总'">
    <h3>{{ summary.label }}</h3>
    <dl class="metrics">
      <div><dt>涉及运单</dt><dd>{{ summary.orders.length }} 单</dd></div>
      <div><dt>平均每单</dt><dd>{{ number.format(summary.averageCount) }} 次</dd></div>
      <div><dt>平均每次</dt><dd>{{ duration(summary.averageMinutes) }}</dd></div>
    </dl>
    <ol class="slides">
      <li v-for="{ order, locations, location, pending } in visibleSlides" :key="order.id">
        <div class="slide-metrics">
          <button type="button" class="order-link" @click="openedOrderId = order.id">{{ order.id }}</button>
          <span>{{ order.count }} 次</span>
          <span>合计 {{ duration(order.measuredCount === order.count ? order.minutes : null) }}</span>
          <span>平均 {{ duration(order.measuredCount === order.count ? order.minutes / order.count : null) }}</span>
        </div>
        <label v-if="locations.length > 1" class="point-select">
          异常地点
          <select :value="location?.id" @change="selection[order.id] = ($event.target as HTMLSelectElement).value">
            <option v-for="point in locations" :key="point.id" :value="point.id">
              {{ [point.name, point.at, point.minutes == null ? '' : duration(point.minutes)].filter(Boolean).join(' · ') }}
            </option>
          </select>
        </label>
        <div v-if="location" class="slide-location">
          <p>{{ [location.name, location.at].filter(Boolean).join(' · ') }}</p>
          <LocationSnapshotCard :key="location.id" :location="location" compact />
        </div>
        <p v-else class="slide-note">当前记录缺少异常地点</p>
        <div class="slide-actions">
          <button type="button" @click="openedOrderId = order.id">查看异常</button>
          <span v-if="!pending" class="slide-note">当前无待处理异常</span>
        </div>
        <IssueDisposition v-if="location && pending" :key="location.id" single-order actionable
          :category="location.category" :priority="priorityByLabel[summary.label]"
          :selected-issue-pending="pendingIds.has(location.id)" @action="reviewAction(order, $event, location.id)" />
      </li>
    </ol>
    <div v-if="summary.orders.length > 1" class="controls">
      <template v-if="!expanded">
        <button type="button" :disabled="index === 0" @click="index--">上一单</button>
        <span role="status">{{ index + 1 }} / {{ summary.orders.length }}</span>
        <button type="button" :disabled="index === summary.orders.length - 1" @click="index++">下一单</button>
      </template>
      <button type="button" class="more" :aria-expanded="expanded" @click="expanded = !expanded">{{ expanded ? '收起' : '查看更多' }}</button>
    </div>
  </section>
  <AppDialog v-if="openedSlide" :model-value="true" :title="summary.label + ' · ' + openedSlide.order.id"
    width="min(580px, calc(100vw - 30px))" @update:model-value="closeReview">
    <div class="slide-location">
      <label v-if="openedSlide.locations.length > 1" class="point-select">
        异常地点
        <select :value="openedSlide.location?.id" @change="selection[openedSlide.order.id] = ($event.target as HTMLSelectElement).value">
          <option v-for="point in openedSlide.locations" :key="point.id" :value="point.id">
            {{ [point.name, point.at, point.minutes == null ? '' : duration(point.minutes)].filter(Boolean).join(' · ') }}
          </option>
        </select>
      </label>
      <template v-if="openedSlide.location">
        <p>{{ [openedSlide.location.name, openedSlide.location.at, openedSlide.location.description].filter(Boolean).join(' · ') }}</p>
        <LocationSnapshotCard :key="openedSlide.location.id" :location="openedSlide.location" compact />
      </template>
      <p v-else class="slide-note">当前记录缺少异常地点</p>
    </div>
  </AppDialog>
</template>

<style scoped>
.scheduled-card { display: grid; gap: 10px; padding: 13px; border: 1px solid #d7e5e8; border-radius: 9px; background: white; color: #213b4d; }
h3 { margin: 0; font-size: 14px; font-weight: 650; }
.metrics { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); margin: 0; gap: 6px; }
.metrics div { padding: 7px; background: #edf5f5; border-radius: 5px; }
dt, li span { color: #536d79; font-size: 11px; }
dd { margin: 2px 0 0; font-weight: 650; font-size: 13px; }
.slides { display: grid; gap: 5px; margin: 0; padding: 0; list-style: none; }
.slides li { display: grid; min-width: 0; gap: 8px; padding: 8px; background: #f7f9fa; border-radius: 5px; }
.slide-metrics, .slide-actions { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px 10px; }
.slide-location { display: grid; gap: 4px; }
.slide-location p, .slide-note, .point-select { margin: 0; color: #536d79; font-size: 11px; }
.point-select { display: grid; gap: 3px; }
.point-select select { min-width: 0; max-width: 100%; padding: 4px; border: 1px solid #d7e5e8; border-radius: 4px; background: white; }
.slides :deep(.risk-footer) { padding-inline: 0; }
.slide-actions button { color: #176760; font-size: 11px; font-weight: 600; padding: 4px 6px; border: 1px solid #d7e5e8; border-radius: 4px; background: white; cursor: pointer; }
.controls { display: flex; gap: 8px; align-items: center; font-size: 11px; }
.controls button, .order-link { color: #176760; cursor: pointer; font-weight: 600; }
.controls button:disabled { opacity: .45; cursor: default; }
.controls .more { margin-left: auto; }
.order-link { font-size: 12px; overflow-wrap: anywhere; }
</style>
