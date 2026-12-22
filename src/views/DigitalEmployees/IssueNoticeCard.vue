<script setup lang="ts">
import { computed } from 'vue';
import { Icon } from '@packages/icon';
import { strokeIconPaths } from '@/views/AgentWork/strokeIconPaths';
import LocationSnapshotCard from './LocationSnapshotCard.vue';
import { issueActionLabel, type IssueNoticeCardData } from './types';

const props = defineProps<{ card: IssueNoticeCardData; actionable: boolean }>();
const emit = defineEmits<{ action: [issueId: string] }>();
const actionLabel = computed(() => issueActionLabel(props.card.category));
const variant = computed(() => props.card.category === '地址解析高风险' ? 'location' : actionLabel.value === '添加敏感点' ? 'parking' : 'transport');
const variantIcon = computed(() => variant.value === 'location' ? strokeIconPaths.locate
  : variant.value === 'parking' ? strokeIconPaths.truck : strokeIconPaths.alert);
const guidance = computed(() => variant.value === 'location' ? '核对候选点和详细地址，确认后更新装卸货地。'
  : variant.value === 'parking' ? '核实停靠地点。若该处需要持续关注，可加入知识库的敏感区域。'
  : '向司机核实车辆位置和异常原因，可编辑短信跟进。');
</script>

<template>
  <section class="risk-notice" :data-variant="variant" :aria-label="`${card.riskType}：${card.place}`">
    <div class="risk-body">
      <header class="risk-heading">
        <span class="risk-symbol" aria-hidden="true"><Icon :svg="variantIcon" :size="19" /></span>
        <div class="risk-identity">
          <span class="risk-type">{{ card.riskType }}</span>
          <h3>{{ card.place }}</h3>
        </div>
        <span class="risk-level" :class="{ high: card.high }">{{ card.high ? '高风险' : '待核查' }}</span>
      </header>
      <p class="evidence">{{ card.description }}</p>
      <LocationSnapshotCard v-if="card.location" :location="card.location" compact />
      <details v-if="card.orderIds.length" class="risk-orders">
        <summary>关联 {{ card.orderIds.length }} 单</summary>
        <div class="risk-order-links"><slot name="orders" /></div>
      </details>
    </div>
    <footer class="risk-footer">
      <p>{{ actionable ? guidance : '该异常已不在当前待处理清单中。' }}</p>
      <button v-if="actionable" type="button" :aria-label="`${actionLabel}：${card.place}`" @click="emit('action', card.id)">
        {{ actionLabel }}<Icon :svg="strokeIconPaths.chevron" :size="15" />
      </button>
    </footer>
  </section>
</template>

<style scoped>
.risk-notice { --tone: #315b7d; --wash: #eaf2fb; border: 1px solid #dce6eb; border-radius: 8px; background: #fff; overflow: hidden; min-width: 0; }
.risk-notice[data-variant="parking"] { --tone: #81511c; --wash: #f8eddf; }
.risk-notice[data-variant="transport"] { --tone: #535482; --wash: #efedf8; }
.risk-body { padding: 10px 12px 9px; display: grid; gap: 8px; min-width: 0; }
.risk-heading { display: flex; align-items: center; gap: 8px; min-width: 0; }
.risk-symbol { display: grid; width: 34px; aspect-ratio: 1; place-items: center; flex: none; border-radius: 6px; color: var(--tone); background: var(--wash); }
.risk-identity { flex: 1; min-width: 0; }
.risk-type { font-size: 11px; color: var(--tone); font-weight: 660; display: block; line-height: 1.35; }
.risk-heading h3 { font-size: 14px; font-weight: 680; line-height: 1.35; overflow-wrap: anywhere; margin-top: 2px; }
.risk-level { flex: none; font-size: 10px; padding: 2px 5px; border-radius: 4px; color: #465e6f; background: #edf3f6; }
.risk-level.high { color: #992f2d; background: #fbeceb; }
.evidence { color: #4c6472; font-size: 12px; line-height: 1.55; white-space: normal; }
.risk-orders summary { color: #365c74; font-size: 11px; cursor: pointer; }
.risk-order-links { display: flex; flex-wrap: wrap; gap: 5px; max-height: 120px; overflow-y: auto; padding-top: 5px; }
.risk-order-links :deep(a), .risk-order-links :deep(span) { background: #edf4f6; padding: 1px 5px; border-radius: 4px; color: #2f596f; font-size: 11px; }
.risk-footer { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 8px 12px; border-top: 1px solid #e4ecef; background: #f8fafb; }
.risk-footer p { flex: 1 1 170px; color: #526976; font-size: 11px; line-height: 1.5; }
.risk-footer button { margin-left: auto; display: inline-flex; align-items: center; gap: 3px; white-space: nowrap; min-height: 30px; padding: 4px 7px; border-radius: 5px; background: var(--wash); color: var(--tone); font-weight: 680; font-size: 12px; }
.risk-footer button:hover { box-shadow: inset 0 0 0 1px currentColor; }
</style>
