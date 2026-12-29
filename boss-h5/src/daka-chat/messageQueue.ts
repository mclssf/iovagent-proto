import { shallowReactive } from 'vue';
import type { Conversation, Submission } from './types';

type Active = Submission & { accepted: boolean; delayed: boolean };

export function createMessageQueue(
  execute: (message: Submission) => Promise<void>,
  onFailure: (message: Submission) => void,
) {
  const active = shallowReactive(new Map<string, Active>());
  const waiting = shallowReactive(new Map<string, readonly Submission[]>());
  let disposed = false;

  function start(message: Submission) {
    const scope = message.scope.id;
    active.set(scope, { ...message, accepted: false, delayed: false });
    void drain(message);
  }

  async function drain(message: Submission) {
    const scope = message.scope.id;
    try {
      await execute(message);
    } catch {
      if (!disposed) onFailure(message);
    } finally {
      if (!disposed) {
        const [next, ...rest] = waiting.get(scope) ?? [];
        if (rest.length) waiting.set(scope, rest);
        else waiting.delete(scope);
        if (next) start(next);
        else active.delete(scope);
      }
    }
  }

  function update(scope: string, id: string, status: 'accepted' | 'delayed') {
    const item = active.get(scope);
    if (item?.id === id) active.set(scope, { ...item, [status]: true });
  }

  return {
    active,
    waiting,
    enqueue(scope: Conversation, id: string, question: string, submissionId?: string) {
      const message = { scope, id, question, submissionId };
      if (active.has(scope.id)) {
        const queued = [...(waiting.get(scope.id) ?? []), message];
        waiting.set(scope.id, queued);
        return queued.length;
      }
      start(message);
      return 0;
    },
    update,
    dispose() {
      disposed = true;
      waiting.clear();
      active.clear();
    },
  };
}
