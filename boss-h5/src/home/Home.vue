<script setup lang="ts">
import { nextTick, onActivated, onDeactivated, onUnmounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { receive, send } from '../bridge'
import { openBoard } from '../navigation'
import FleetWelcome from '../fleet/FleetWelcome.vue'
import AssistantSwitch from '../AssistantSwitch.vue'
import { isStandaloneAssistant } from '../assistantRoutes'
import AssistantAvatar from './AssistantAvatar.vue'
import { useDashboard } from '../boss/useDashboard'
import { questions, reportAnswer } from './reports'

const { dashboard, error, loading, load, user } = useDashboard()

const router = useRouter()
const standalone = import.meta.env.DEV && isStandaloneAssistant()
const parentOrigin = ref('')
const messages = ref<{ question: string; answer: string }[]>([])
const conversation = ref<HTMLElement>()

function sendShortcuts(origin: string) {
  send(origin, { type: 'shortcuts', list: [
    { icon: '🔥', title: '昨天赚了多少', tone: 'orange', text: questions[0] },
    { icon: '🔥', title: '钱花在哪', tone: 'orange', text: questions[1] },
    { icon: '🚚', title: '昨日车辆运营', tone: 'blue', text: questions[2] },
  ] })
}

function addMessage(question: string) {
  const answer = dashboard.value ? reportAnswer(question, dashboard.value)
    : error.value || '正在获取经营数据，请稍后再试。'
  messages.value.push({ question, answer })
  // 父窗口可来自任意站点，真实经营数据只在车队页面展示。
  if (parentOrigin.value) {
    send(parentOrigin.value, { type: 'reply', question, answer: '请在车队版专家中查看回复。' })
  }
  nextTick(() => conversation.value?.scrollIntoView({ block: 'end' }))
}

watch(user, value => {
  if (!value) messages.value = []
}, { flush: 'sync' })

function handleMessage(event: MessageEvent) {
  const message = receive(event)
  if (!message) return
  parentOrigin.value = event.origin
  if (message.type === 'connect') {
    send(event.origin, { type: 'ready' })
    sendShortcuts(event.origin)
  } else addMessage(message.text)
}
// 首页由 KeepAlive 缓存，切到经营看板时移除首页快捷问题。
onActivated(() => {
  window.addEventListener('message', handleMessage)
  if (window.parent === window) return
  if (parentOrigin.value) sendShortcuts(parentOrigin.value)
  else if (document.readyState === 'complete') {
    // 直接从看板进入首页时，iframe 的 load 已结束，不会再触发 connect。
    send('*', { type: 'ready' })
    sendShortcuts('*')
  }
})
onDeactivated(() => {
  window.removeEventListener('message', handleMessage)
  if (window.parent !== window) send(parentOrigin.value || '*', { type: 'shortcuts', list: [] })
})
onUnmounted(() => window.removeEventListener('message', handleMessage))

function restart() {
  messages.value = []
  window.scrollTo(0, 0)
}
</script>

<template>
  <main class="home-page" :class="{ 'home-standalone': standalone }">
    <FleetWelcome :summary="dashboard?.summary" :loading="loading" :error="error"
      @retry="load()" @reset="restart" @board="openBoard(router)" @ask="addMessage">
      <template #avatar>
        <AssistantAvatar />
      </template>
    </FleetWelcome>

    <section v-if="messages.length" ref="conversation" class="conversation" role="log" aria-label="车队助手对话">
      <div v-for="(message, index) in messages" :key="index">
        <p class="question">{{ message.question }}</p>
        <p>{{ message.answer }}</p>
      </div>
    </section>
    <footer v-if="standalone" class="fleet-switcher"><AssistantSwitch current="fleet" /></footer>
  </main>
</template>

<style scoped>
.home-standalone { display: flex; flex-direction: column; min-height: 100vh; min-height: 100dvh; padding-bottom: 0; }
.fleet-switcher { position: sticky; bottom: 0; display: flex; margin: auto -14px 0; padding: 10px 14px calc(10px + env(safe-area-inset-bottom, 0px)); background: #f5f8fbeb; }
</style>
