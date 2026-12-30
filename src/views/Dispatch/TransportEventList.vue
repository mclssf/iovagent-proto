<script lang="ts" setup>
import ReviewMarker from '@/views/PrototypeReview/ReviewMarker.vue';
import { computed, ref } from 'vue';
import { Icon } from '@packages/icon';
import type { DispatchStop } from './dispatchDemo';
import { poiLabel, usePoiDemo, type PoiStop } from './poiDemo';
import PoiEditDialog from './PoiEditDialog.vue';
import { strokeIconPaths } from '@/views/AgentWork/strokeIconPaths';
import { formatWaybillExtensionValue, waybillExtensionFields, waybillExtensionIds, type WaybillExtensionValues } from './waybillExtensions';

export interface TransportEventItem {
  id: string;
  title: string;
  time: string;
  place: string;
  vehicle?: string;
  detail?: string;
  risk?: string;
  kind?: string;
}
const props = defineProps<{ events: TransportEventItem[]; documentId?: string; stops?: DispatchStop[]; extensionValues?: WaybillExtensionValues; waybillDetail?: boolean }>();
const poi = usePoiDemo();
const editing = ref<PoiStop>();
const missed = computed(() => props.documentId ? (props.stops ?? []).map(stop => poi.resolve(props.documentId!, stop)).filter(point => point.missedAt) : []);
const emit = defineEmits<{ select: [id: string] }>();
const onlyAbnormal = ref(false);
const expanded = ref<string[]>([]);
const selected = ref('');
const activeTab = ref<'events' | 'extensions'>('events');
const extensionGroups = ['预设基础字段', '预设计算字段', '自定义基础字段', '自定义计算字段'].map(category => ({
  category,
  ids: waybillExtensionIds.filter(id => waybillExtensionFields[id].category === category),
}));
const hasExtensionValues = computed(() => Object.values(props.extensionValues ?? {}).some(value => value !== undefined && value !== ''));
const shown = computed(() => props.events.filter(event => !onlyAbnormal.value || (event.risk && event.risk !== '无风险')));
function choose(event: TransportEventItem) { selected.value = event.id; emit('select', event.id); }
function toggle(id: string) { expanded.value = expanded.value.includes(id) ? expanded.value.filter(item => item !== id) : [...expanded.value, id]; }
function tone(event: TransportEventItem) { return event.risk === '高风险' ? 'tone-danger' : event.risk === '低风险' ? 'tone-warning' : 'tone-neutral'; }
function icon(event: TransportEventItem) { return event.kind === 'transfer' ? strokeIconPaths.truck : event.kind === 'parking' ? strokeIconPaths.pause : strokeIconPaths.waypoints; }
</script>

<template>
  <section class="detail-events" :aria-label="extensionValues ? '运输事件与扩展字段' : '运输事件流'">
    <nav v-if="extensionValues" class="dispatch-event-tabs review-target" aria-label="运单详情内容">
      <button type="button" data-review-events :class="{ active: activeTab === 'events' }" :aria-pressed="activeTab === 'events'" @click="activeTab = 'events'">运输事件</button>
      <button type="button" data-review-location-action :class="{ active: activeTab === 'extensions' }" :aria-pressed="activeTab === 'extensions'" @click="activeTab = 'extensions'">扩展字段</button>
      <ReviewMarker change="waybillExtensions" />
    </nav>
    <div v-if="activeTab === 'extensions'" class="waybill-extension-list" aria-label="扩展字段">
      <template v-if="hasExtensionValues">
        <div class="waybill-extension-caption">
          <span>字段名称</span><span>内容</span>
        </div>
        <section v-for="group in extensionGroups" :key="group.category" class="waybill-extension-group">
          <h3>{{ group.category }}</h3>
          <dl>
            <div v-for="id in group.ids" :key="id" class="waybill-extension-row">
              <dt>{{ waybillExtensionFields[id].label }}</dt>
              <dd>{{ formatWaybillExtensionValue(id, extensionValues?.[id]) }}</dd>
            </div>
          </dl>
        </section>
        <p class="waybill-extension-note">指标演示数据，车次满载按 80% 核定载质量试算。</p>
      </template>
      <p v-else class="detail-events-empty">暂无扩展字段</p>
    </div>
    <template v-else>
    <header class="detail-events-header">
      <h2 v-if="extensionValues">共 {{ events.length + missed.length }} 条事件</h2>
      <h2 v-else>运输事件 <span>{{ events.length + missed.length }}</span></h2>
      <button type="button" class="detail-filter" :class="{ 'is-active': onlyAbnormal }" :aria-pressed="onlyAbnormal" @click="onlyAbnormal = !onlyAbnormal"><Icon :svg="strokeIconPaths.filter" :size="13" />只看异常</button>
    </header>
    <div class="detail-event-list">
      <article v-for="(point, index) in missed" :key="point.key" class="detail-event is-abnormal" :class="point.role === '提货' ? 'tone-warning' : 'tone-danger'">
        <div class="detail-event-track" aria-hidden="true"><span><Icon :svg="strokeIconPaths.alert" :size="13" /></span></div>
        <div class="detail-event-content review-target review-target-event">
          <div class="detail-event-select">
            <div class="detail-event-heading"><strong class="detail-event-title">未经过{{ point.role === '提货' ? '装货地' : '卸货地' }}</strong><span v-if="point.confirmed || point.risk === '高风险' || (waybillDetail && point.risk)" class="detail-badge">{{ point.confirmed ? '位置已确认' : point.risk }}</span></div>
            <div class="detail-event-timing">{{ point.missedAt }} · 演示异常</div>
            <div class="detail-event-place">{{ poiLabel(point) }}</div>
          </div>
          <button type="button" class="detail-event-expand" :data-review-open-event="index === 0 ? '' : undefined" @click="editing = point">位置矫正</button>
          <ReviewMarker v-if="index === 0" change="missedStop" />
        </div>
      </article>
      <article v-for="event in shown" :key="event.id" class="detail-event" :class="[tone(event), { 'is-abnormal': event.risk && event.risk !== '无风险', 'is-selected': selected === event.id }]">
        <div class="detail-event-track" aria-hidden="true"><span><Icon :svg="icon(event)" :size="13" /></span></div>
        <div class="detail-event-content">
          <button type="button" class="detail-event-select" :aria-pressed="selected === event.id" :aria-label="`${event.title}，${event.time}，定位地图`" @click="choose(event)">
            <span class="detail-event-heading"><span class="detail-event-title">{{ event.title }}</span><span v-if="event.risk && event.risk !== '无风险'" class="detail-badge detail-event-verdict">{{ event.risk }}</span><Icon class="detail-event-locate" :svg="strokeIconPaths.locate" :size="13" /></span>
            <span class="detail-event-timing"><time>{{ event.time || '—' }}</time><span v-if="event.vehicle">· {{ event.vehicle }}</span></span>
            <span class="detail-event-place"><Icon :svg="strokeIconPaths.locate" :size="12" /><span>{{ event.place || '—' }}</span></span>
          </button>
          <template v-if="event.detail"><button type="button" class="detail-event-expand" :aria-expanded="expanded.includes(event.id)" @click="toggle(event.id)">{{ expanded.includes(event.id) ? '收起说明' : '查看说明' }}<Icon :svg="strokeIconPaths.chevron" :size="12" /></button><p v-if="expanded.includes(event.id)" class="detail-event-supplement">{{ event.detail }}</p></template>
        </div>
      </article>
      <p v-if="!shown.length && !missed.length" class="detail-events-empty">暂无{{ onlyAbnormal ? '异常' : '' }}事件</p>
    </div>
    </template>
    <PoiEditDialog v-if="editing" :point="editing" @close="editing = undefined" />
  </section>
</template>

<style scoped>
.detail-events{display:flex;flex:1;flex-direction:column;min-height:0;min-width:0;border-top:1px solid #e5eaf2;background:#fff}
.detail-events-header{display:flex;align-items:center;justify-content:space-between;gap:6px;min-height:48px;padding:8px 16px;flex-shrink:0}
.detail-events-header h2{margin:0;color:#172b4d;font-size:13px;font-weight:600}.detail-events-header h2 span{color:#64748b;font-size:12px;font-weight:400}
.detail-filter{display:inline-flex;align-items:center;gap:5px;min-height:28px;padding:0 7px;border:1px solid #e5eaf2;border-radius:5px;color:#475569;font-size:12px;cursor:pointer}.detail-filter.is-active{color:#1d4ed8;border-color:#c3d6f5;background:#eff6ff}
.detail-event-list{flex:1;min-height:0;padding:0 16px 16px;overflow:auto;overflow-x:hidden}.detail-event{display:grid;grid-template-columns:24px minmax(0,1fr);gap:8px;padding-bottom:12px}.detail-event-track{position:relative;padding-top:9px}.detail-event-track>span{position:relative;z-index:1;display:grid;place-items:center;width:24px;height:24px;border:1px solid #e5eaf2;border-radius:50%;color:var(--event-color);background:#fff}.detail-event.is-abnormal .detail-event-track>span{border-color:var(--event-border);background:var(--event-soft)}.detail-event:not(:last-child) .detail-event-track::after{content:'';position:absolute;top:33px;bottom:-9px;left:11.5px;width:1px;background:#e5eaf2}
.detail-event-content{min-width:0;border:1px solid transparent;border-radius:8px;background:#fff}.detail-event.is-abnormal .detail-event-content{border-color:var(--event-border);background:var(--event-surface)}.detail-event.is-selected .detail-event-content{border-color:#2563eb;background:#eff6ff}.detail-event-select{display:flex;flex-direction:column;gap:5px;width:100%;padding:9px 10px;text-align:left;cursor:pointer}.detail-event-heading{display:flex;align-items:flex-start;flex-wrap:wrap;gap:4px 7px;width:100%}.detail-event-title{flex:1 1 100px;min-width:0;color:#172b4d;font-size:13px;font-weight:600;line-height:20px;overflow-wrap:anywhere}.detail-event-locate{color:#64748b}.detail-badge{padding:2px 7px;border-radius:4px;background:var(--event-soft);color:var(--event-color);font-size:12px}.detail-event-timing,.detail-event-place{display:flex;align-items:center;gap:5px;color:#64748b;font-size:12px;line-height:19px}.detail-event-expand{display:flex;align-items:center;gap:5px;margin:0 10px 9px;padding:2px 0;color:#3460a4;font-size:12px;cursor:pointer}.detail-event-supplement{margin:0 10px 10px;padding-top:8px;border-top:1px solid #e5eaf2;color:#334155;font-size:13px;line-height:20px;overflow-wrap:anywhere}.detail-events-empty{padding:24px 0;color:#64748b;font-size:13px;text-align:center}
.tone-danger{--event-color:#dc2626;--event-soft:#fef2f2;--event-border:#f4cece;--event-surface:#fffafa}.tone-warning{--event-color:#b45309;--event-soft:#fffbeb;--event-border:#f4e0b9;--event-surface:#fffdf7}.tone-neutral{--event-color:#64748b;--event-soft:#f8fafc;--event-border:#e5eaf2;--event-surface:#fff}
.detail-filter:focus-visible,.detail-event-select:focus-visible,.detail-event-expand:focus-visible{outline:2px solid #2563eb;outline-offset:2px}
.waybill-extension-list { flex: 1; min-height: 0; padding: 0 14px 14px; overflow: auto; }
.waybill-extension-caption, .waybill-extension-row { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 12px; align-items: start; }
.waybill-extension-caption { padding: 10px 4px 8px; font-size: 12px; color: #64748b; }
.waybill-extension-group h3 { margin: 0; padding: 6px 8px; border-radius: 4px; background: #f2f5f8; color: #475569; font-size: 12px; font-weight: 600; }
.waybill-extension-group dl { margin: 0 0 8px; }
.waybill-extension-row { padding: 7px 4px; font-size: 13px; line-height: 1.45; border-bottom: 1px solid #edf0f3; }
.waybill-extension-row dt { color: #475569; }
.waybill-extension-row dd { margin: 0; color: #172b4d; overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
.waybill-extension-note { margin: 8px 4px 0; color: #64748b; font-size: 12px; }
</style>
