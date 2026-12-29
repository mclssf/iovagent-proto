<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'
import { useRouter } from 'vue-router'
import { closeBoard } from '../navigation'
import './board-layout.css'
import './board.css'
import Dashboard from './Dashboard.vue'
import Activation from './Activation.vue'

const tabs = { board: '经营看板', activate: '免费开通' }
type Tab = keyof typeof tabs
const active = ref<Tab>('board')
const content = ref<HTMLElement>()

const router = useRouter()

// WebView 弹出软键盘时，只调整看板的可视高度。
const viewport = window.visualViewport
const height = ref<string>()
function syncHeight() {
  if (viewport && viewport.scale === 1) height.value = viewport.height + 'px'
}
syncHeight()
viewport?.addEventListener('resize', syncHeight)
onBeforeUnmount(() => {
  viewport?.removeEventListener('resize', syncHeight)
})

function select(tab: Tab) {
  active.value = tab
  if (content.value) content.value.scrollTop = 0
}
</script>

<template>
  <main class="board-page" :style="{ height }">
    <nav aria-label="看板切换">
      <div class="seg">
        <button v-for="(label, tab) in tabs" :key="tab" :aria-pressed="active === tab" @click="select(tab)">
          {{ label }}
        </button>
      </div>
    </nav>
    <header class="board-top">
      <button class="bt-back" aria-label="返回" @click="closeBoard(router)">‹</button>
      <h1>车队经营看板</h1>
    </header>
    <div ref="content" class="board-body">
      <KeepAlive>
        <component :is="active === 'board' ? Dashboard : Activation" />
      </KeepAlive>
    </div>
  </main>
</template>
