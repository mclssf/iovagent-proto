<script setup lang="ts">
import { inject, ref, watch } from 'vue';
import { ElPopover } from 'element-plus';
import { changes, type ChangeId } from './content';
import { changeVisibilityKey } from './state';

defineProps<{ change: ChangeId }>();
const showChanges = inject(changeVisibilityKey);
const open = ref(false);
if (showChanges) watch(showChanges, visible => { if (!visible) open.value = false; });
</script>

<template>
  <ElPopover
    v-if="showChanges"
    v-model:visible="open"
    trigger="click"
    :placement="change === 'confirmLocation' ? 'top-end' : 'left-start'"
    :width="340"
    :popper-class="changes[change].kind === '新增'
      ? 'prototype-change-popover prototype-change-popover-new'
      : 'prototype-change-popover'"
    :persistent="false"
    :teleported="change !== 'confirmLocation'"
  >
    <template #reference>
      <button
        type="button"
        class="review-marker"
        :data-review-change="change"
        :class="{ 'review-marker-new': changes[change].kind === '新增' }"
        :aria-label="changes[change].kind + '说明：' + changes[change].title"
        :aria-expanded="open"
        @click.stop
        @keydown.esc.stop="open = false"
      >{{ changes[change].kind }}</button>
    </template>
    <section class="review-note" :aria-label="changes[change].title">
      <strong>{{ changes[change].title }}</strong>
      <p>{{ changes[change].summary }}</p>
      <ul>
        <li v-for="rule in changes[change].rules" :key="rule">{{ rule }}</li>
      </ul>
    </section>
  </ElPopover>
</template>

<style>
.review-target:has(> .review-marker) {
  --review-accent: #4338ca;
  position: relative;
  outline: 2px solid var(--review-accent);
  outline-offset: -2px;
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--review-accent) 20%, transparent);
}
.review-target:has(> .review-marker-new) { --review-accent: #047857; }
.review-target-route:has(> .review-marker) {
  border-radius: 5px;
  outline-offset: 3px;
}
.review-target > button.review-marker {
  position: absolute;
  z-index: 3;
  inset: 5px 6px auto auto;
  padding: 2px 7px;
  border: 1px solid #fff;
  border-radius: 5px;
  background: var(--review-accent);
  color: #fff;
  box-shadow: 0 1px 4px rgb(15 23 42 / 25%);
  font: inherit;
  font-size: 12px;
  font-weight: 700;
  line-height: 1.4;
  text-align: center;
  white-space: nowrap;
  cursor: pointer;
}
.review-target-route > button.review-marker { inset: -11px 6px auto auto; }
.review-target-event > button.review-marker { inset: auto 8px 7px auto; }
.review-target-task > button.review-marker { inset: 8px 8px auto auto; }
.review-target-confirm > button.review-marker { inset: -11px 6px auto auto; }
.review-target.review-located {
  outline: 3px solid var(--review-accent, #4338ca);
  box-shadow: 0 0 0 4px color-mix(in srgb, var(--review-accent, #4338ca) 28%, transparent);
}
.review-target > button.review-marker:hover { filter: brightness(1.15); }
.review-target > button.review-marker:focus-visible { outline: 2px solid var(--review-accent); outline-offset: 2px; }
.prototype-change-popover.el-popper {
  box-sizing: border-box;
  max-width: calc(100vw - 24px);
  border-top: 3px solid #4338ca;
  box-shadow: 0 8px 24px rgb(15 23 42 / 18%);
}
.prototype-change-popover-new.el-popper { border-top-color: #047857; }
.review-note { color: #1e293b; line-height: 1.55; }
.review-note p { margin: 6px 0; }
.review-note ul { padding-inline-start: 18px; margin: 6px 0 0; list-style: disc; }
.review-note li + li { margin-top: 5px; }
</style>
