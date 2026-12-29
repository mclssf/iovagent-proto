<script setup lang="ts">
import { nextTick, ref, watch } from 'vue';

const props = defineProps<{ open: boolean; title: string; headingId: string; busy?: boolean; contained?: boolean }>();
const emit = defineEmits<{ close: [] }>();
const panel = ref<HTMLElement>();
const cancel = ref<HTMLButtonElement>();
let previous: HTMLElement | null = null;

function close() { if (!props.busy) emit('close'); }

watch(() => props.open, async open => {
  if (open) {
    previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    await nextTick();
    cancel.value?.focus();
  } else {
    await nextTick();
    if (previous?.isConnected) previous.focus();
    previous = null;
  }
}, { flush: 'sync' });

watch(() => props.busy, async busy => {
  if (!props.open) return;
  await nextTick();
  if (busy) panel.value?.focus();
  else cancel.value?.focus();
});

function keepFocus(event: KeyboardEvent) {
  if (event.key === 'Escape') { event.preventDefault(); close(); return; }
  if (event.key !== 'Tab' || props.contained) return;
  const elements = Array.from(panel.value?.querySelectorAll<HTMLElement>('button:not([disabled]), a[href]') ?? []);
  const first = elements[0];
  const last = elements[elements.length - 1];
  if (!first) { event.preventDefault(); panel.value?.focus(); return; }
  if (event.shiftKey && (document.activeElement === first || document.activeElement === panel.value)) {
    event.preventDefault(); last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault(); first.focus();
  }
}
</script>

<template>
  <div v-if="open" class="daka-sheet-overlay" :class="{ 'daka-sheet-contained': contained }" @click.self="close" @keydown="keepFocus">
    <section ref="panel" class="daka-sheet" role="dialog" :aria-modal="!contained || undefined" :aria-labelledby="headingId" tabindex="-1">
      <header><h2 :id="headingId">{{ title }}</h2><button ref="cancel" type="button" :disabled="busy" @click="close">取消</button></header>
      <slot />
    </section>
  </div>
</template>
