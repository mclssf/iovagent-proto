<script setup lang="ts">
import { computed } from 'vue';
import { Icon } from '@packages/icon';
import { strokeIconPaths } from '@/views/AgentWork/strokeIconPaths';
import IssueDisposition from './IssueDisposition.vue';
import LocationSnapshotCard from './LocationSnapshotCard.vue';
import type { IssueAction, IssueNoticeCardData } from './types';

const props = defineProps<{ card: IssueNoticeCardData; actionable: boolean; resolution?: string }>();
const emit = defineEmits<{
  action: [issueId: string, action: IssueAction];
}>();
const icons = {
  敏感点异常: strokeIconPaths.map, 晚发晚到: strokeIconPaths.alarmClock, 未经过起终点: strokeIconPaths.locate, 恶劣天气: strokeIconPaths.cloudSun,
  在途离线: strokeIconPaths.zap, 超时停车: strokeIconPaths.truck, 线路偏离: strokeIconPaths.route,
};
const icon = computed(() => props.card.priority ? icons[props.card.priority] : strokeIconPaths.locate);
</script>

<template>
  <section class="risk-notice" :data-type="card.priority" :aria-label="`${card.riskType}：${card.place}`">
    <div class="risk-body">
      <header class="risk-heading">
        <span class="risk-symbol"><Icon :svg="icon" :size="19" aria-hidden="true" /></span>
        <h3>{{ card.riskType }}</h3>
        <span v-if="resolution || actionable" class="risk-status">{{ resolution || '待核查' }}</span>
      </header>
      <p class="risk-summary">{{ card.description }}</p>
      <p class="risk-detail" :title="card.detail || card.place">{{ card.detail || card.place }}</p>
      <LocationSnapshotCard v-if="card.location" :location="card.location" compact />
      <details v-if="card.orderIds.length" class="risk-orders" :open="card.priority === '晚发晚到' || card.category === '装货地超时' || card.category === '卸货地超时'">
        <summary>关联运单 <strong>{{ card.orderIds.length }}</strong></summary>
        <div class="risk-order-list"><slot name="orders" /></div>
      </details>
    </div>
    <IssueDisposition :category="card.category" :priority="card.priority"
      :actionable="actionable" @action="emit('action', card.id, $event)" />
  </section>
</template>

<style scoped>
.risk-notice { --tone: #335c77; --wash: #eaf2f6; border: 1px solid #d9e4e7; border-radius: 8px; background: #fff; min-width: 0; overflow: hidden; }
.risk-notice[data-type="晚发晚到"], .risk-notice[data-type="超时停车"] { --tone: #80531b; --wash: #f9efdf; }
.risk-notice[data-type="恶劣天气"] { --tone: #8b4234; --wash: #faede8; }
.risk-notice[data-type="在途离线"], .risk-notice[data-type="线路偏离"] { --tone: #4f4e7a; --wash: #eeedf7; }
.risk-body { padding: 13px 14px 8px; display: grid; gap: 7px; min-width: 0; }
.risk-heading { display: flex; align-items: center; gap: 9px; min-width: 0; }
.risk-symbol { display: grid; width: 32px; aspect-ratio: 1; place-items: center; flex: none; border-radius: 6px; color: var(--tone); background: var(--wash); }
.risk-heading h3 { flex: 1; font-size: 15px; font-weight: 680; margin: 0; }
.risk-status { flex: none; font-size: 11px; padding: 2px 6px; border-radius: 4px; color: #3e5961; background: #edf3f3; }
.risk-body .risk-summary { color: #253d44; font-size: 13px; line-height: 1.5; white-space: normal; }
.risk-body .risk-detail { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; color: #536a72; font-size: 12px; font-variant-numeric: tabular-nums; }
.risk-body :deep(.location-card) { width: 100%; }
.risk-orders { border-top: 1px solid #e6edef; padding-top: 6px; }
.risk-orders summary { color: #305c61; font-size: 12px; cursor: pointer; padding: 3px 0; }
.risk-orders strong { font-variant-numeric: tabular-nums; }
.risk-order-list { max-height: 260px; overflow-y: auto; }
</style>
