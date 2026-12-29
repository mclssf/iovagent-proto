<script setup lang="ts">
import type { Dashboard } from '../boss/types'
import { questions } from '../home/reports'
import { numberText } from './periods'

defineProps<{ summary?: Dashboard['summary']; loading: boolean; error: string }>()

defineEmits<{ reset: []; board: []; ask: [question: string]; retry: [] }>()
const icons = ['💰', '↗️', '🚚']
</script>

<template>
  <div>
    <div class="pv-pill">
      <span class="p-on"><span class="live" />车队管家{{ summary ? ' · 已开启' : '' }}</span>
      <button class="p-reset" @click="$emit('reset')">重来</button>
    </div>
    <div class="bot-block">
      <slot name="avatar" />
      <h1 class="assistant-greeting"><span class="assistant-greeting-hi">Hi</span>，您好</h1>
      <div class="bot-welcome" aria-live="polite">
        <template v-if="summary">
          <span>昨日经营数据已为你整理好</span><br />
          <span>运单 {{ numberText(summary.waybillCount) }} 单</span>
          <span>净重 {{ numberText(summary.netTons) }} 吨</span>
        </template>
        <span v-else-if="loading">正在获取经营数据…</span>
        <template v-else-if="error">
          {{ error }} <button class="more" @click="$emit('retry')">重试</button><br />
        </template>
        <button class="more" @click="$emit('board')">查看更多&gt;&gt;</button>
      </div>
    </div>
    <section class="question-list" aria-label="快捷问题">
      <button
        v-for="(question, i) in questions"
        :key="question"
        class="question-card"
        @click="$emit('ask', question)"
      >
        <span class="q-icon" aria-hidden="true">{{ icons[i] }}</span>{{ question }}
      </button>
    </section>
  </div>
</template>

<style scoped>
.pv-pill {
  display: flex;
  align-items: center;
  justify-content: center;
  margin: 2px 0 14px;
}
.pv-pill .p-on {
  display: inline-flex;
  align-items: center;
  background: rgba(255, 255, 255, 0.85);
  border: 1px solid #fff;
  border-radius: 14px;
  padding: 5px 11px;
  font-size: 11.5px;
  font-weight: 700;
  color: #0b6fe0;
  box-shadow: 0 2px 8px rgba(30, 90, 160, 0.07);
}
.pv-pill .p-on .live {
  margin-right: 5px;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #1aa860;
  box-shadow: 0 0 0 3px rgba(26, 168, 96, 0.18);
}
.pv-pill .p-reset {
  position: relative;
  margin-left: 8px;
  border: 0;
  background: none;
  color: #8798ab;
  font-size: 11.5px;
  cursor: pointer;
}
.p-reset::after {
  content: '';
  position: absolute;
  top: -10px;
  bottom: -10px;
  left: -6px;
  right: -10px;
}
.bot-block {
  margin: 6px 0 22px;
  text-align: center;
}
.bot-welcome {
  font-size: 13.5px;
  color: #6b7280;
  line-height: 1.8;
  margin-top: 8px;
  padding: 0 6px;
}
.bot-welcome .more {
  color: var(--brand, #2b7ff9);
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
}

.bot-welcome span {
  margin-right: 6px;
  white-space: nowrap;
}
.question-list {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  margin-bottom: 24px;
}
.question-card + .question-card {
  margin-top: 11px;
}
.question-card {
  display: flex;
  align-items: center;
  background: #fff;
  border-radius: 18px;
  padding: 13px 15px;
  font-size: 14px;
  font-weight: 600;
  color: #333;
  cursor: pointer;
  box-shadow: var(--assistant-card-shadow);
  position: relative;
  margin-right: 12px;
  width: fit-content;
  max-width: 100%;
  transition:
    transform 0.15s,
    box-shadow 0.15s;
}
.question-card:active {
  transform: scale(0.98);
}
.question-card::after {
  content: '';
  position: absolute;
  right: -6px;
  bottom: 7px;
  border-width: 7px 0 7px 9px;
  border-style: solid;
  border-color: transparent transparent transparent #fff;
}
.q-icon {
  margin-right: 10px;
  width: 30px;
  height: 30px;
  flex: 0 0 30px;
  border-radius: 50%;
  background: var(--assistant-icon-bg);
  color: var(--assistant-muted);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 15px;
}
</style>
