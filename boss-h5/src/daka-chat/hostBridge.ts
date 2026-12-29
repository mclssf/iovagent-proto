import { MAX_QUESTION_LENGTH } from './types';
import type { ChatService, Conversation, Entry, Project, Prompt, SendStatus, Turn } from './types';

const channel = 'daka-chat:v1';
const object = (data: unknown): data is Record<string, unknown> => !!data && typeof data === 'object';
const string = (data: unknown, max = 200) => typeof data === 'string' && data.length > 0 && data.length <= max;
const timestamp = (data: unknown): data is number => typeof data === 'number' && Number.isFinite(data) && Math.abs(data) <= 8.64e15;

export function isTurn(data: unknown): data is Turn {
  if (!object(data) || !string(data.id) || !string(data.question, MAX_QUESTION_LENGTH) || !timestamp(data.at)) return false;
  const a = data.answer;
  return object(a) && string(a.title, 300) && string(a.body, 12000) && (a.facts === undefined
    || (Array.isArray(a.facts) && a.facts.length <= 24 && a.facts.every(f => object(f) && string(f.label) && string(f.value, 500))));
}

export function isConversation(data: unknown): data is Conversation {
  return object(data) && string(data.id) && (data.projectId === null || string(data.projectId))
    && Array.isArray(data.turns) && data.turns.length <= 500 && data.turns.every(isTurn)
    && new Set(data.turns.map(turn => turn.id)).size === data.turns.length;
}

export function isEntry(data: unknown): data is Entry {
  if (!object(data) || !isConversation(data.current) || !Array.isArray(data.projects) || data.projects.length > 500) return false;
  const projects = data.projects;
  if (!projects.every((p): p is Project => object(p) && string(p.id) && string(p.name) && timestamp(p.createdAt))) return false;
  if (new Set(projects.map(p => p.id)).size !== projects.length) return false;
  const current = data.current.projectId;
  return projects.length ? projects.some(p => p.id === current) : current === null;
}

export class ConnectionError extends Error {
  constructor(readonly code: 'unmatched' | 'unavailable') { super(code); }
}

function configuredOrigins() {
  const configured = (import.meta.env.VITE_DAKA_CHAT_HOST_ORIGINS ?? '').split(',').map((part: string) => part.trim()).filter(Boolean);
  return new Set([location.origin, ...configured].filter(origin => {
    try { return /^https?:/.test(origin) && new URL(origin).origin === origin; } catch { return false; }
  }));
}

type Request = {
  message: Record<string, unknown>;
  resolve: (data: unknown) => void;
  reject: (reason: unknown) => void;
  timer: ReturnType<typeof setTimeout>;
};

export function createHostBridge(
  onSubmit: (text: string, conversationId: string, submissionId?: string) => void,
  onAccepted?: (conversationId: string, turnId: string) => void,
  onDelayed?: (conversationId: string, turnId: string) => void,
) {
  const allowed = configuredOrigins();
  const inflight = new Map<string, Request>();
  let origin: string | undefined;
  let nextId = 0;
  const clientId = globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36);
  const post = (target: string, message: object) => window.parent.postMessage({ channel, ...message }, target);
  const notify = (message: object) => { if (origin) post(origin, message); };

  function request(type: 'open' | 'select' | 'ask', payload: { conversationId?: string; turnId?: string; text?: string; projectId?: string } = {}) {
    const requestId = `${clientId}:${++nextId}`;
    return new Promise<unknown>((resolve, reject) => {
      const message = { type, requestId, ...payload };
      const timer = setTimeout(() => {
        // 未收到任务终态不等于执行结束，保留此请求，以免提前派发同会话的下一条。
        if (type === 'ask' && payload.conversationId && payload.turnId) {
          onDelayed?.(payload.conversationId, payload.turnId);
          return;
        }
        inflight.delete(requestId);
        reject(new ConnectionError('unavailable'));
      }, type === 'ask' ? 45000 : 10000);
      inflight.set(requestId, { message, resolve, reject, timer });
      if (origin) post(origin, message);
      else if (type === 'open') allowed.forEach(target => post(target, message));
    });
  }

  function onMessage(event: MessageEvent<unknown>) {
    if (event.source !== window.parent || !allowed.has(event.origin) || (origin && event.origin !== origin)) return;
    const data = event.data;
    if (!object(data) || data.channel !== channel) return;
    if (data.type === 'connect') {
      // 宿主若在 frame load 后才开始监听，重发尚未完成的 open 请求。
      for (const item of inflight.values()) if (item.message.type === 'open') post(event.origin, item.message);
      return;
    }
    if (origin && data.type === 'accepted' && typeof data.requestId === 'string') {
      const message = inflight.get(data.requestId)?.message;
      if (message?.type === 'ask' && typeof message.conversationId === 'string' && typeof message.turnId === 'string') {
        onAccepted?.(message.conversationId, message.turnId);
      }
      return;
    }
    if (data.type === 'result' && typeof data.requestId === 'string') {
      const item = inflight.get(data.requestId);
      if (!item) return;
      origin = event.origin;
      clearTimeout(item.timer);
      inflight.delete(data.requestId);
      if (data.ok === true) item.resolve(data.payload);
      else item.reject(new ConnectionError(item.message.type === 'open' && data.code === 'unmatched' ? 'unmatched' : 'unavailable'));
    }
    if (origin && data.type === 'submit' && typeof data.text === 'string' && typeof data.conversationId === 'string'
      && string(data.text, MAX_QUESTION_LENGTH) && string(data.conversationId)) {
      const id = data.submissionId;
      if (id === undefined || (typeof id === 'string' && string(id))) onSubmit(data.text, data.conversationId, id);
    }
  }
  window.addEventListener('message', onMessage);

  const service: ChatService = {
    async open() {
      const entry = await request('open');
      if (!isEntry(entry)) throw new ConnectionError('unavailable');
      return entry;
    },
    async select(projectId) {
      const selected = await request('select', { projectId });
      if (!isConversation(selected) || selected.projectId !== projectId) throw new ConnectionError('unavailable');
      return selected;
    },
    async ask(conversation, id, text) {
      const response = await request('ask', { conversationId: conversation.id, turnId: id, text });
      if (!object(response) || response.conversationId !== conversation.id || !isTurn(response.turn)
        || response.turn.id !== id || response.turn.question !== text) throw new ConnectionError('unavailable');
      return response.turn;
    },
  };

  return {
    service,
    fill(prompt: Prompt, conversationId: string) { notify({ type: 'fill', text: prompt.text, conversationId }); },
    context(conversationId: string) { notify({ type: 'context', conversationId }); },
    sendState(conversationId: string, status: SendStatus, submissionId?: string, queueSize?: number) {
      notify({ type: 'sendState', conversationId, status,
        ...(submissionId === undefined ? {} : { submissionId }),
        ...(queueSize === undefined ? {} : { queueSize }),
      });
    },
    dispose() {
      window.removeEventListener('message', onMessage);
      inflight.forEach(item => {
        clearTimeout(item.timer);
        item.reject(new ConnectionError('unavailable'));
      });
      inflight.clear();
    },
  };
}
