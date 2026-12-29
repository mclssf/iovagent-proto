<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import { useRoute } from 'vue-router';
import AssistantSwitch from '../AssistantSwitch.vue';
import { assistantRoute, isStandaloneAssistant } from '../assistantRoutes';
import AssistantAvatar from '../home/AssistantAvatar.vue';
import ChatIcon from './ChatIcon.vue';
import ChatSheet from './ChatSheet.vue';
import { localDateTime, promptsFor, validateQuestion } from './conversation';
import { ConnectionError, createHostBridge } from './hostBridge';
import { createMessageQueue } from './messageQueue';
import { MAX_QUESTION_LENGTH } from './types';
import type { ChatService, Conversation, Project, Prompt, Submission, Turn } from './types';
import './chat.css';

const route = useRoute();
const embedded = window.parent !== window;
const local = import.meta.env.DEV && isStandaloneAssistant();
const general = route.query.mode === 'general';
const projects = shallowRef<Project[]>([]);
const current = shallowRef<Conversation>();
const queue = createMessageQueue(execute, reportFailure);
const selected = computed(() => projects.value.find(p => p.id === current.value?.projectId));
const awaiting = computed(() => current.value ? queue.active.get(current.value.id) : undefined);
const waiting = computed(() => current.value ? queue.waiting.get(current.value.id) ?? [] : []);
const turns = computed(() => current.value?.turns ?? []);
const loading = ref(true);
const unmatched = ref(false);
const entryError = ref('');
const switchError = ref('');
const sendError = ref('');
const switching = ref<string>();
const draft = ref('');
const content = ref<HTMLElement>();
const input = ref<HTMLTextAreaElement>();
const projectSheet = ref(false);
const entrySheet = ref(false);
let service: ChatService | undefined;
let bridge: ReturnType<typeof createHostBridge> | undefined;
let disposed = false;
let sequence = 0;
const completed = new Map<string, Turn[]>();
const clientId = globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36);

function goToLatest() {
  void nextTick(() => { if (content.value) content.value.scrollTop = content.value.scrollHeight; });
}

async function open() {
  if (!service) return;
  loading.value = true;
  unmatched.value = false;
  entryError.value = '';
  try {
    const entry = await service.open();
    if (disposed) return;
    projects.value = entry.projects;
    current.value = entry.current;
    bridge?.context(entry.current.id);
    goToLatest();
  } catch (e) {
    if (disposed) return;
    unmatched.value = e instanceof ConnectionError && e.code === 'unmatched';
    entryError.value = unmatched.value ? '当前手机号未匹配到大卡数字人账号。' : '暂时无法进入对话，请稍后重试。';
  } finally { if (!disposed) loading.value = false; }
}

onMounted(async () => {
  if (import.meta.env.DEV && local) {
    const [{ createLocalService }, lookup] = await Promise.all([
      import('./localService'),
      route.query.data === 'sample' ? undefined : import('./localVehicle').then(module => module.lookupCompanyVehicle),
    ]);
    if (disposed) return;
    // 禁用浏览器存储时也能在本页正常使用。
    let storage: Pick<Storage, 'getItem' | 'setItem'>;
    try { storage = window.localStorage; } catch { storage = { getItem: () => null, setItem: () => {} }; }
    const delay = Number(route.query.delay);
    const sampleDelay = route.query.data === 'sample' && Number.isFinite(delay) && delay > 0 ? Math.min(delay, 15000) : undefined;
    service = createLocalService(general ? 'general' : 'project', storage, lookup, sampleDelay);
  } else if (embedded) {
    bridge = createHostBridge(submit,
      (scope, id) => queue.update(scope, id, 'accepted'),
      (scope, id) => queue.update(scope, id, 'delayed'));
    service = bridge.service;
  } else {
    entryError.value = '请从车旺大卡 App 的智能对话打开大卡数字人。';
    loading.value = false;
  }
  await open();
});
onBeforeUnmount(() => { disposed = true; queue.dispose(); bridge?.dispose(); });

function showProjects() {
  switchError.value = '';
  projectSheet.value = true;
}

function showEntry() {
  if (switching.value) return;
  projectSheet.value = false;
  entrySheet.value = true;
}

async function selectProject(projectId: string) {
  if (!current.value || !service || switching.value || !projects.value.some(p => p.id === projectId)) return;
  if (current.value.projectId === projectId) { projectSheet.value = false; return; }
  switchError.value = '';
  switching.value = projectId;
  try {
    const next = await service.select(projectId);
    if (disposed) return;
    const knownIds = new Set(next.turns.map(turn => turn.id));
    const late = (completed.get(next.id) ?? []).filter(turn => !knownIds.has(turn.id));
    if (late.length) completed.set(next.id, late);
    else completed.delete(next.id);
    current.value = { ...next, turns: [...next.turns, ...late].sort((a, b) => a.at - b.at) };
    draft.value = '';
    sendError.value = '';
    bridge?.context(next.id);
    projectSheet.value = false;
    goToLatest();
  } catch {
    if (!disposed) switchError.value = '未能切换项目，请重试。';
  } finally { if (!disposed) switching.value = undefined; }
}

function fill(prompt: Prompt) {
  if (!current.value) return;
  if (embedded) bridge?.fill(prompt, current.value.id);
  else {
    draft.value = prompt.text;
    void nextTick(() => {
      const field = input.value;
      if (!field) return;
      field.focus();
      const match = /【[^】]+】/.exec(prompt.text);
      if (match) field.setSelectionRange(match.index, match.index + match[0].length);
      field.scrollTop = 0;
    });
  }
  sendError.value = '';
}

function submit(value: string, expectedScope?: string, submissionId?: string) {
  const scope = current.value;
  if (!scope || !service || (expectedScope && expectedScope !== scope.id) || switching.value) {
    const id = expectedScope ?? scope?.id;
    if (id) bridge?.sendState(id, 'rejected', submissionId);
    return;
  }
  const question = value.trim();
  sendError.value = !question ? '请输入问题。' : question.length > MAX_QUESTION_LENGTH
    ? '问题过长，请缩短后再发送。' : validateQuestion(question);
  if (sendError.value) { bridge?.sendState(scope.id, 'rejected', submissionId); return; }
  if (local) draft.value = '';
  const count = queue.enqueue(scope, `${clientId}:${++sequence}`, question, submissionId);
  if (count) bridge?.sendState(scope.id, 'queued', submissionId, count);
  goToLatest();
}

async function execute({ scope, id, question, submissionId }: Submission) {
  if (!service || disposed) return;
  bridge?.sendState(scope.id, 'sending', submissionId);
  if (current.value?.id === scope.id) goToLatest();
  const turn = await service.ask(scope, id, question);
  if (disposed) return;
  completed.set(scope.id, [...(completed.get(scope.id) ?? []), turn].slice(-150));
  if (current.value?.id === scope.id && !current.value.turns.some(saved => saved.id === turn.id)) {
    current.value = { ...current.value, turns: [...current.value.turns, turn] };
    goToLatest();
  }
  bridge?.sendState(scope.id, 'sent', submissionId);
}

function reportFailure({ scope, submissionId }: Submission) {
  if (current.value?.id === scope.id) sendError.value = '上一条问题未能获取回答，未自动重试。';
  bridge?.sendState(scope.id, 'failed', submissionId);
}

function onInputKeydown(event: KeyboardEvent) {
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing || event.keyCode === 229) return;
  event.preventDefault();
  void submit(draft.value);
}
</script>

<template>
  <main class="daka-page" :class="{ 'daka-embedded': embedded }" aria-label="大卡数字人对话">
    <div class="daka-layout" :inert="entrySheet">
      <header v-if="!embedded" class="daka-topbar">
        <RouterLink class="daka-icon-button" :to="assistantRoute('fleet', route.query) ?? '/fleet'" aria-label="返回车队管家" title="返回车队管家"><ChatIcon name="back" /></RouterLink>
        <strong>AI助手</strong>
        <button v-if="local" class="daka-icon-button" type="button" aria-label="对话入口" title="对话入口" :disabled="!!switching" @click="showEntry"><ChatIcon name="menu" /></button>
        <span v-else class="daka-icon-button" />
      </header>

      <div class="daka-content-area">
        <div class="daka-layout" :inert="projectSheet">
          <div v-if="selected" class="daka-context">
            <button class="daka-project" type="button" aria-haspopup="dialog" @click="showProjects">
              <strong>{{ selected.name }}</strong><span>切换 <ChatIcon name="chevron" /></span>
            </button>
          </div>

          <div ref="content" class="daka-scroll">
            <div v-if="loading || entryError" class="daka-status" role="status">
              <p>{{ loading ? '正在连接大卡数字人…' : entryError }}</p>
              <button v-if="entryError && !unmatched && service" type="button" @click="open">重试</button>
            </div>
            <template v-else-if="current">
              <section v-if="!turns.length && !awaiting" class="daka-welcome" aria-labelledby="daka-greeting">
                <AssistantAvatar />
                <h1 id="daka-greeting" class="assistant-greeting"><span class="assistant-greeting-hi">Hi</span>，今天有什么工作需要处理？</h1>
                <div class="daka-cards" aria-label="推荐提示词">
                  <button v-for="prompt in promptsFor(current.projectId)" :key="prompt.kind" class="daka-prompt" type="button"
                    :aria-label="prompt.label" @click="fill(prompt)">
                    <span class="daka-prompt-icon"><ChatIcon :name="prompt.kind" /></span>
                    <span><strong>{{ prompt.title }}</strong><small>{{ prompt.subtitle }}</small></span>
                  </button>
                </div>
              </section>

              <section v-else class="daka-messages" role="log" aria-label="当前会话">
                <article v-for="turn in turns" :key="turn.id" class="daka-turn">
                  <time :datetime="new Date(turn.at).toISOString()">{{ localDateTime.format(turn.at) }}</time>
                  <p class="daka-question">{{ turn.question }}</p>
                  <div class="daka-answer">
                    <strong>{{ turn.answer.title }}</strong>
                    <p>{{ turn.answer.body }}</p>
                    <dl v-if="turn.answer.facts?.length">
                      <div v-for="(fact, index) in turn.answer.facts" :key="index"><dt>{{ fact.label }}</dt><dd>{{ fact.value }}</dd></div>
                    </dl>
                  </div>
                </article>
                <article v-if="awaiting" class="daka-turn">
                  <p class="daka-question">{{ awaiting.question }}</p>
                  <p class="daka-answer daka-waiting" role="status">{{ awaiting.delayed
                    ? '任务仍在处理中，确认结束后继续发送…' : '正在处理您的问题…' }}</p>
                </article>
              </section>
            </template>
          </div>

          <div v-if="current && (turns.length || awaiting?.accepted)" class="daka-followups" aria-label="推荐指令">
            <strong>推荐指令</strong>
            <div><button v-for="prompt in promptsFor(current.projectId, true)" :key="prompt.kind" type="button" @click="fill(prompt)">{{ prompt.label }}</button></div>
          </div>
          <p v-if="sendError" class="daka-send-error" role="alert">{{ sendError }}</p>

          <section v-if="waiting.length" class="daka-queue" aria-label="消息排队">
            <p class="daka-queue-heading" role="status">
              <ChatIcon name="clock" /> <strong>排队中 {{ waiting.length }}</strong><span aria-hidden="true">·</span>任务结束后依次发送
            </p>
            <ol role="list" aria-label="待发送消息">
              <li v-for="(message, index) in waiting" :key="message.id">
                <span aria-hidden="true">{{ index + 1 }}</span><p>{{ message.question }}</p>
              </li>
            </ol>
          </section>
        </div>

        <ChatSheet :open="projectSheet" contained :busy="!!switching" heading-id="daka-project-heading" title="切换项目" @close="projectSheet = false">
          <p v-if="switchError" class="daka-switch-error" role="alert">{{ switchError }}</p>
          <div class="daka-project-list" :aria-busy="!!switching">
            <button v-for="p in projects" :key="p.id" type="button" :aria-current="p.id === selected?.id || undefined"
              :disabled="!!switching" @click="selectProject(p.id)">
              <span>{{ p.name }}</span><small v-if="switching === p.id">切换中…</small><small v-else-if="p.id === selected?.id">当前项目</small>
            </button>
          </div>
        </ChatSheet>
      </div>

      <footer v-if="local" class="daka-bottom">
        <form class="daka-composer" @submit.prevent="submit(draft)">
          <AssistantSwitch :disabled="queue.active.size > 0" />
          <textarea ref="input" v-model="draft" rows="1" :maxlength="MAX_QUESTION_LENGTH" aria-label="输入问题"
            :disabled="!current" :placeholder="awaiting ? '发送后将加入排队…' : '输入您想查询的问题'" @keydown="onInputKeydown" />
          <button type="submit" :disabled="!draft.trim() || !current || !!switching" aria-label="发送" title="发送">
            <ChatIcon name="send" />
          </button>
        </form>
        <small>内容由AI模型生成，请仔细甄别</small>
      </footer>
    </div>

    <ChatSheet v-if="local" :open="entrySheet" heading-id="daka-entry-heading" title="对话入口" @close="entrySheet = false">
      <div class="daka-project-list">
        <RouterLink :to="{ name: 'daka-chat', query: {} }" :aria-current="!general || undefined" @click="entrySheet = false">项目对话</RouterLink>
        <RouterLink :to="{ name: 'daka-chat', query: { mode: 'general' } }" :aria-current="general || undefined" @click="entrySheet = false">通用对话</RouterLink>
      </div>
    </ChatSheet>
  </main>
</template>
