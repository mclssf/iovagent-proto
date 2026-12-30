<script setup lang="ts">
import type { PlanRow } from './model';

defineProps<{ text:string; rows:PlanRow[] }>();
</script>

<template>
  <article class="dh-bubble plan-message" aria-label="看板方案">
    <p>{{text}}</p>
    <p v-for="row in rows.filter(r=>['统计指标','明细字段'].includes(r.label))" :key="row.label">{{row.text}}</p>
  </article>
</template>

<style scoped>
.plan-message p{margin:0;line-height:1.72}
.plan-message p+p{margin-top:5px}
</style>
