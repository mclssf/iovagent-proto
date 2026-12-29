<script setup lang="ts">
import { useRoute, useRouter } from 'vue-router';
import { assistants, assistantRoute, defaultAssistant } from './assistantRoutes';
import type { Assistant } from './assistantRoutes';
import ChatIcon from './daka-chat/ChatIcon.vue';

const props = withDefaults(defineProps<{ current?: Assistant; disabled?: boolean }>(), { current: defaultAssistant });
const route = useRoute();
const router = useRouter();

function change(event: Event) {
  const select = event.currentTarget as HTMLSelectElement;
  const target = assistantRoute(select.value, route.query);
  if (!target || select.value === props.current) return;
  // 路由决定选中值；如果导航未完成，不留下错误选中状态。
  select.value = props.current;
  void router.push(target);
}
</script>

<template>
  <div class="assistant-switch">
    <select :value="current" :disabled="disabled" aria-label="切换助手" @change="change">
      <option v-for="item in assistants" :key="item.value" :value="item.value">{{ item.label }}</option>
    </select>
    <ChatIcon class="switch-chevron" name="chevron" />
  </div>
</template>

<style scoped>
.assistant-switch { position: relative; flex: 0 0 auto; display: inline-flex; align-self: center; }
.assistant-switch select {
  appearance: none;
  min-height: 38px;
  padding: 0 23px 0 10px;
  border: 1px solid #e2e9f2;
  border-radius: 20px;
  background: var(--assistant-icon-bg);
  color: var(--assistant-muted);
  font: 700 12px/1 sans-serif;
  cursor: pointer;
}
.assistant-switch select:focus-visible { outline: 2px solid var(--assistant-blue); outline-offset: 2px; }
.assistant-switch select:disabled { opacity: .65; cursor: default; }
.switch-chevron { position: absolute; right: 8px; top: 50%; width: 11px; height: 11px; transform: translateY(-50%); pointer-events: none; color: var(--assistant-muted); }
</style>
