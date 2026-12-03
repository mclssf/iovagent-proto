import { onScopeDispose, ref } from 'vue';
import { defineStore } from 'pinia';
import { useDigitalHumans } from './digitalHumans';
import { workspaceUser } from '@/views/AgentWork/projectWorkspace';
import type { Design } from '@/views/DigitalHumans/model';

export const chatResource = 'project-chat';
const systemPrefix = 'iovagent:embed-system:v1:';
const ticketPrefix = 'iovagent:embed-ticket:v1:';
export interface EmbedSystem {
  id: string; name: string; cid: string; projectId: string; owner: string;
  enabled: boolean; revision: number; digest: string; lastUsed: string;
  chat: Design;
}
interface Ticket { app: string; resource: string; revision: number; expires: number }
const random = () => Array.from(crypto.getRandomValues(new Uint8Array(24)), b => b.toString(16).padStart(2, '0')).join('');
async function digest(value: string) {
  if (!crypto.subtle) throw Error('请通过 HTTPS 或本机地址管理接入凭证。');
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))), b => b.toString(16).padStart(2, '0')).join('');
}
export async function prepareEmbedCredentials() {
  const secret = 'sk_' + random();
  return { id: 'app_' + random().slice(0, 16), secret, digest: await digest(secret) };
}

// Browser-local integration fixture. Production must issue, consume and revoke on the server.
export const useEmbedSystems = defineStore('embedSystems', () => {
  const systems = ref<Record<string, EmbedSystem>>({});
  const humans = useDigitalHumans();
  function read(id: string) {
    try {
      const s = JSON.parse(localStorage.getItem(systemPrefix + id) || 'null') as EmbedSystem & { grants?: string[]; grantRevisions?: Record<string, number> };
      if (s?.id === id && s.cid && s.projectId && s.chat?.projectId === s.projectId && s.digest && typeof s.enabled === 'boolean') {
        // Legacy credentials keep their identity and status; access now follows the project.
        delete s.grants; delete s.grantRevisions;
        systems.value[id] = s; return s;
      }
    } catch { /* Unavailable storage must not grant access. */ }
    delete systems.value[id];
  }
  try { Object.keys(localStorage).filter(k => k.startsWith(systemPrefix)).forEach(k => read(k.slice(systemPrefix.length))); } catch { /* No local access. */ }
  function sync(e: StorageEvent) {
    if (!e.key) systems.value = {};
    else if (e.key.startsWith(systemPrefix)) read(e.key.slice(systemPrefix.length));
  }
  window.addEventListener('storage', sync);
  onScopeDispose(() => window.removeEventListener('storage', sync));
  function save(s: EmbedSystem) {
    localStorage.setItem(systemPrefix + s.id, JSON.stringify(s));
    systems.value[s.id] = s;
  }
  function owned(id: string, cid: string, projectId: string) {
    const s = read(id);
    if (!s || s.cid !== cid || s.projectId !== projectId || s.owner !== workspaceUser()) throw Error('无权管理该接入系统。');
    return s;
  }
  function design(s: EmbedSystem, resource: string) {
    if (resource === chatResource) return s.chat;
    const r = humans.records[resource];
    if (r && r.cid === s.cid && !r.offlineAt && r.published?.design.projectId === s.projectId) return r.published.design;
  }
  function checkForm(s: EmbedSystem) {
    s.name = s.name.trim();
    if (!s.name || s.name.length > 50) throw Error('请填写 1 至 50 字的系统名称。');
    if (Object.values(systems.value).some(a => a.id !== s.id && a.cid === s.cid && a.projectId === s.projectId && a.name === s.name)) throw Error('当前项目中已有同名系统。');
  }
  function create(cid: string, chat: Design, name: string, credential: Pick<EmbedSystem, 'id' | 'digest'>) {
    const s: EmbedSystem = { id: credential.id, cid, projectId: chat.projectId, chat, owner: workspaceUser(), name, enabled: true, revision: 1, digest: credential.digest, lastUsed: '' };
    if (read(s.id)) throw Error('该接入凭证已存在，请重新打开创建窗口。');
    checkForm(s); save(s);
  }
  function configure(id: string, cid: string, pid: string, name: string) {
    const s = owned(id, cid, pid);
    const next = { ...s, name };
    checkForm(next); save(next);
  }
  async function rotate(id: string, cid: string, pid: string) {
    const secret = 'sk_' + random(), hash = await digest(secret);
    const s = owned(id, cid, pid);
    save({ ...s, digest: hash, revision: s.revision + 1 }); return secret;
  }
  function setEnabled(id: string, cid: string, pid: string, enabled: boolean) {
    const s = owned(id, cid, pid);
    save({ ...s, enabled, revision: s.revision + 1 });
  }
  function deleteDisabled(id: string, cid: string, pid: string) {
    const s = owned(id, cid, pid);
    if (s.enabled) throw Error('请先停用接入系统，再删除。');
    localStorage.removeItem(systemPrefix + id);
    delete systems.value[id];
  }
  function allow(s: EmbedSystem | undefined, resource: string) {
    if (!s?.enabled) throw Error('接入系统不可用或已停用。');
    if (!design(s, resource)) throw Error('当前项目中没有可用的该功能。');
    return s;
  }
  async function issue(id: string, secret: string, resource: string) {
    const hash = await digest(secret);
    const current = read(id);
    if (!current || hash !== current.digest) throw Error('App Secret 不正确或已更换。');
    const s = allow(current, resource), raw = random();
    const ticket: Ticket = { app: id, resource, revision: s.revision, expires: Date.now() + 60_000 };
    for (const k of Object.keys(localStorage).filter(k => k.startsWith(ticketPrefix))) {
      try { if (JSON.parse(localStorage.getItem(k) || 'null')?.expires > Date.now()) continue; } catch { /* Cleanup. */ }
      localStorage.removeItem(k);
    }
    localStorage.setItem(ticketPrefix + await digest(raw), JSON.stringify(ticket));
    return raw;
  }
  async function redeem(id: string, resource: string, raw: string) {
    if (!/^[a-f0-9]{48}$/.test(raw) || !navigator.locks) throw Error('无法验证访问票据。');
    const key = ticketPrefix + await digest(raw);
    return navigator.locks.request(key, () => {
      const t: Ticket | null = JSON.parse(localStorage.getItem(key) || 'null');
      const s = allow(read(id), resource);
      if (!t || t.expires <= Date.now() || t.app !== id || t.resource !== resource || t.revision !== s.revision) throw Error('访问票据无效或已过期。');
      localStorage.removeItem(key);
      save({ ...s, lastUsed: new Date().toISOString() });
      return t.revision;
    });
  }
  return { systems, create, configure, rotate, setEnabled, deleteDisabled, issue, redeem, design };
});
