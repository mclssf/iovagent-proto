<script setup lang="ts">
import { computed, ref, useId } from 'vue';
import { Icon } from '@packages/icon';
import { strokeIconPaths } from '@/views/AgentWork/strokeIconPaths';
import type { Category, IssueAction, PriorityType } from './types';

const props = withDefaults(defineProps<{
  category?: Category;
  priority?: PriorityType;
  actionable: boolean;
  singleOrder?: boolean;
  selectedIssuePending?: boolean;
}>(), { selectedIssuePending: true });
const emit = defineEmits<{ action: [action: IssueAction] }>();
const disposition = ref<'confirm' | 'ignore'>();
const panelId = useId();
const address = computed(() => props.category === '地址解析高风险');
const parking = computed(() => props.priority === '超时停车');
const repairable = computed(() => props.priority === '未经过起终点' || props.priority === '晚发晚到'
  || parking.value || props.priority === '在途离线');

const repairActions = computed<{ action: IssueAction; label: string }[]>(() => {
  if (props.selectedIssuePending === false) return [];
  if (props.category === '敏感点异常') return [{ action: 'delete-sensitive', label: '删除敏感点' }];
  switch (props.priority) {
    case '未经过起终点': return [
      { action: 'correct', label: '位置矫正' }, { action: 'fence', label: '规则调整' },
    ];
    case '晚发晚到':
    case '线路偏离': return [{ action: 'rules', label: '调整规则' }];
    case '超时停车':
    case '在途离线': return [
      { action: 'filter', label: '调整过滤规则' }, { action: 'duration', label: '调整时长' },
    ];
    default: return [];
  }
});

function confirmIssue() {
  if (parking.value && props.selectedIssuePending !== false) {
    disposition.value = disposition.value === 'confirm' ? undefined : 'confirm';
  } else {
    emit('action', 'confirm');
  }
}
</script>

<template>
  <footer v-if="actionable" class="risk-footer" aria-label="异常处置">
    <div v-if="address" class="risk-dispositions" role="group" aria-label="地点处置">
      <button type="button" class="risk-disposition confirm" @click="emit('action', 'confirm-position')">确认位置</button>
      <button type="button" class="risk-disposition ignore" @click="emit('action', 'correct')">位置矫正</button>
    </div>
    <template v-else>
      <div class="risk-dispositions" role="group" aria-label="选择处置方式">
        <button type="button" class="risk-disposition confirm" :aria-expanded="parking ? disposition === 'confirm' : undefined"
          :aria-controls="parking ? panelId : undefined" @click="confirmIssue">
          <Icon :svg="strokeIconPaths.check" :size="15" aria-hidden="true" />确认异常
        </button>
        <button type="button" class="risk-disposition ignore" :aria-expanded="disposition === 'ignore'"
          :aria-controls="panelId" @click="disposition = disposition === 'ignore' ? undefined : 'ignore'">
          <Icon :svg="repairable ? strokeIconPaths.edit : strokeIconPaths.x" :size="15" aria-hidden="true" />
          {{ repairable ? '异常修正' : '忽略异常' }}
        </button>
      </div>
      <div :id="panelId">
        <section v-if="disposition === 'confirm'" class="risk-guidance confirm" aria-label="确认异常操作">
          <button v-if="selectedIssuePending !== false" type="button" @click="emit('action', 'sensitive')">加入敏感点</button>
          <button type="button" class="risk-secondary" @click="emit('action', 'confirm')">仅记录已确认</button>
        </section>
        <section v-else-if="disposition === 'ignore'" class="risk-guidance ignore" :aria-label="repairable ? '异常修正操作' : '忽略异常操作'">
          <button v-for="item in repairActions" :key="item.action" type="button" @click="emit('action', item.action)">{{ item.label }}</button>
          <button type="button" :class="{ 'risk-secondary': repairActions.length }"
            :aria-description="singleOrder ? '忽略本单该类型异常' : '忽略本组异常'" @click="emit('action', 'ignore')">仅忽略</button>
        </section>
      </div>
    </template>
  </footer>
</template>

<style scoped>
.risk-footer { display: grid; border-top: 1px solid #e3ebed; padding: 8px 14px; background: #f7f9fa; }
.risk-dispositions, .risk-guidance { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
.confirm { --action-ink: #a12c2c; --action-line: #e6b5b5; --action-wash: #fdf0ef; }
.ignore { --action-ink: #24664e; --action-line: #b2d3c3; --action-wash: #eaf6ef; }
.risk-footer button {
  min-height: 32px; padding: 3px 8px; border: 1px solid var(--action-line); border-radius: 5px;
  color: var(--action-ink); background: #fff; font-size: 12px;
}
.risk-footer .risk-disposition { display: inline-flex; align-items: center; gap: 5px; font-weight: 650; background: var(--action-wash); }
.risk-disposition[aria-expanded="true"] { border-color: var(--action-ink); }
.risk-guidance { margin-top: 7px; padding: 8px 9px; border-inline-start: 2px solid var(--action-line); background: var(--action-wash); }
.risk-footer .risk-secondary { border-color: transparent; background: transparent; }
.risk-footer button:hover, .risk-footer button:focus-visible { outline: 1px solid var(--action-ink); outline-offset: 1px; }
</style>
