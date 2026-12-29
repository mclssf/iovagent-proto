<script setup lang="ts">
import { RouterView, useRoute } from 'vue-router'
import { sessionVersion } from './boss/session'
import { useFleetDrawer } from './useFleetDrawer'

const route = useRoute()

// hash 切换不会重新加载 iframe，在应用层保持与父页面的侧栏通信。
useFleetDrawer(() => route.name === 'home' || route.name === 'board')
</script>

<template>
  <RouterView v-slot="{ Component }">
    <KeepAlive :key="sessionVersion" include="Home">
      <component :is="Component" :key="route.name === 'daka-chat' ? (route.query.mode === 'general' ? 'daka-general' : 'daka-project') : undefined" />
    </KeepAlive>
  </RouterView>
</template>
