<script setup lang="ts">
import type { PromptKind } from './types';

defineProps<{ name: PromptKind | 'back' | 'menu' | 'chevron' | 'send' | 'clock' }>();
</script>

<template>
  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8"
    stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
    <template v-if="name === 'location'">
      <path d="M19 10c0 5-7 10-7 10s-7-5-7-10a7 7 0 1 1 14 0Z" /><circle cx="12" cy="10" r="2" />
    </template>
    <template v-else-if="name === 'track'">
      <path d="m5 18 6-12 8 8-6 5" /><circle cx="5" cy="18" r="2" fill="white" />
      <circle cx="11" cy="6" r="2" fill="white" /><circle cx="19" cy="14" r="2" fill="white" />
      <circle cx="13" cy="19" r="2" fill="white" />
    </template>
    <template v-else-if="name === 'waybill'"><rect x="5" y="3.5" width="14" height="17" rx="2" /><path d="M9 9h6m-6 4h6m-6 4h4" /></template>
    <template v-else-if="name === 'clock'"><circle cx="12" cy="12" r="8.5" /><path d="M12 7v5l3 2" /></template>
    <path v-else-if="name === 'back'" d="m14.5 6-6 6 6 6" />
    <path v-else-if="name === 'menu'" d="M4 6h16M4 12h16M4 18h16" />
    <path v-else-if="name === 'chevron'" d="m6 9 6 6 6-6" />
    <path v-else d="M12 19V5m-6 6 6-6 6 6" />
  </svg>
</template>
