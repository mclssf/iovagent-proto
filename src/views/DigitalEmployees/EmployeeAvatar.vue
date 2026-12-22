<script setup lang="ts">
import { employeeAvatars } from './avatars';
import type { EmployeeRole } from './catalog';

defineProps<{ role: EmployeeRole }>();
</script>

<template>
  <span class="employee-avatar" :data-tone="role" aria-hidden="true">
    <img :src="employeeAvatars[role]" alt="" width="144" height="144" />
  </span>
</template>

<style scoped>
.employee-avatar { display: inline-grid; place-items: end center; overflow: hidden; flex: none; width: 38px; aspect-ratio: 1; border-radius: 50%; background: #dfece8; }
.employee-avatar[data-tone="entry"] { background: #e5eaf4; }
.employee-avatar[data-tone="review"] { background: #eee8f4; }
img { display: block; width: 100%; height: 100%; object-fit: contain; }
</style>
