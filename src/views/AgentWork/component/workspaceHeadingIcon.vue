<script setup lang="ts">
import { inject } from 'vue';
import { Icon } from '@packages/icon';
import { workspaceNavigation } from '../workspaceNavigation';
import { strokeIconPaths } from '../strokeIconPaths';

defineProps<{ svg: string; size?: number; svgClass?: string }>();
const navigation = inject(workspaceNavigation);
</script>

<template>
  <button v-if="navigation?.compact.value" type="button" class="heading-nav-button" aria-label="打开导航" title="打开导航"
    aria-controls="project-navigation" @click="navigation.open($event.currentTarget as HTMLElement)">
    <Icon :svg="strokeIconPaths.list" :size="size" />
  </button>
  <button v-else-if="navigation?.dockable.value" type="button" class="heading-nav-button"
    :aria-label="navigation.collapsed.value?'展开主导航':'收起主导航'" :title="navigation.collapsed.value?'展开主导航':'收起主导航'"
    aria-controls="project-navigation" :aria-expanded="!navigation.collapsed.value" @click="navigation.toggleDock()">
    <Icon :svg="strokeIconPaths.list" :size="size"/>
  </button>
  <Icon v-else :svg="svg" :size="size" :svg-class="svgClass" />
</template>

<style scoped>
.heading-nav-button { position: relative; display: inline-flex; flex: none; align-items: center; justify-content: center; padding: 0; color: inherit; cursor: pointer; }
.heading-nav-button::before { content: ''; position: absolute; inset: -6px; }
.heading-nav-button:focus-visible { outline: 2px solid #2563eb; outline-offset: 4px; }
</style>
