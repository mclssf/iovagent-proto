import { onScopeDispose, ref } from 'vue';
import { defineStore } from 'pinia';
import { useDigitalHumans } from './digitalHumans';
import { workspaceUser } from '@/views/AgentWork/projectWorkspace';
import type { Design } from '@/views/DigitalHumans/model';

export const chatResource = 'project-chat';
export const chatPageId=(cid:string)=>chatResource+':'+encodeURIComponent(cid);
const systemPrefix = 'iovagent:embed-system:v1:';
const ticketPrefix = 'iovagent:embed-ticket:v1:';
export interface EmbedSystem {
  id: string; name: string; cid: string; owner: string;
  enabled: boolean; revision: number; digest: string;
  // Read only for previously issued chat integrations that omitted the project ID.
  chat?: Design;
  environment?:'生产'|'测试';
}
interface CustomerSession { employeeId: string; mayAccessPage: boolean; projectIds?:string[] }
interface Ticket { app: string; resource: string; revision: number; expires: number; employee:string; cid:string; project?:string; projectIds?:string[] }
const chatKey = (cid: string, project: string) => 'iovagent:embed-chat:v1:'+JSON.stringify([cid,project]);
const catalogKey = (cid:string) => 'iovagent:chat-projects:v1:'+cid;
export function rememberProjectChats(cid:string, projects:Design[]) {
  try { localStorage.setItem(catalogKey(cid),JSON.stringify(projects)); }
  catch { /* A failed snapshot must not block in-app preview. */ }
}
function catalog(cid:string):Design[]|undefined {
  try {
    const value=JSON.parse(localStorage.getItem(catalogKey(cid)) || 'null');
    return Array.isArray(value) ? value : undefined;
  } catch { return []; }
}
function chatDesign(s:EmbedSystem,chat:Design) {
  return s.environment==='测试' ? {...chat,total:0,risk:0} : chat;
}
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
      const s = JSON.parse(localStorage.getItem(systemPrefix + id) || 'null') as EmbedSystem & { projects?:string[]; projectId?:string; grants?: string[]; grantRevisions?: Record<string, number> };
      if (s?.id === id && s.cid && s.digest && typeof s.enabled === 'boolean') {
        // Keep old credentials and their original chat fallback, not the old project allowlist.
        delete s.projects; delete s.projectId;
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
  function owned(id: string, cid: string) {
    const s = read(id);
    if (!s || s.cid !== cid) throw Error('无权管理该接入系统。');
    return s;
  }
  function design(s: EmbedSystem, resource: string, project = s.chat?.projectId) {
    if (resource === chatResource) {
      if (!project) return;
      const projects=catalog(s.cid);
      let chat = projects ? projects.find(p=>p.projectId===project) : s.chat;
      if (!projects) {
        try { chat = JSON.parse(localStorage.getItem(chatKey(s.cid,project)) || 'null') ?? chat; } catch { /* Legacy snapshot may still be available. */ }
      }
      if (chat?.projectId !== project) return;
      return chatDesign(s,chat);
    }
    const r = humans.records[resource];
    if (s.environment!=='测试' && r && r.cid === s.cid && !r.offlineAt && r.published) return r.published.design;
  }
  function checkForm(s: EmbedSystem) {
    s.name = s.name.trim();
    if (!s.name || s.name.length > 50) throw Error('请填写 1 至 50 字的系统名称。');
    if (Object.values(systems.value).some(a => a.id !== s.id && a.cid === s.cid && a.name === s.name)) throw Error('该企业已有同名系统，请复用已有 App ID。');
  }
  function create(cid: string, name: string, credential: Pick<EmbedSystem, 'id' | 'digest'>) {
    const s: EmbedSystem = { id: credential.id, cid, owner: workspaceUser(), name, enabled: true, revision: 1, digest: credential.digest };
    if (read(s.id)) throw Error('该接入凭证已存在，请重新打开创建窗口。');
    checkForm(s); save(s);
  }
  function configure(id: string, cid: string, name: string) {
    const s = owned(id, cid);
    const next = { ...s, name };
    checkForm(next); save(next);
  }
  async function rotate(id: string, cid: string) {
    const secret = 'sk_' + random(), hash = await digest(secret);
    const s = owned(id, cid);
    save({ ...s, digest: hash, revision: s.revision + 1 }); return secret;
  }
  function setEnabled(id: string, cid: string, enabled: boolean) {
    const s = owned(id, cid);
    save({ ...s, enabled, revision: s.revision + 1 });
  }
  function deleteDisabled(id: string, cid: string) {
    const s = owned(id, cid);
    if (s.enabled) throw Error('请先停用接入系统，再删除。');
    localStorage.removeItem(systemPrefix + id);
    delete systems.value[id];
  }
  function allow(s: EmbedSystem | undefined, resource: string, project?:string, projectIds?:string[]) {
    if (!s?.enabled) throw Error('接入系统不可用或已停用。');
    if(resource===chatPageId(s.cid)){
      const chats=(catalog(s.cid) || []).filter(p=>Array.isArray(projectIds)&&projectIds.includes(p.projectId));
      if(!chats.length)throw Error('当前员工没有可访问的项目。');
      return {system:s,chats:chats.map(p=>chatDesign(s,p)),project:undefined};
    }
    if(resource!==chatResource && humans.records[resource]?.offlineAt)throw Error('功能已下线。');
    const page=design(s,resource,project);
    if (!page) throw Error('该系统无法访问此页面。');
    return {system:s,chats:resource===chatResource?[page]:[],project:page.projectId};
  }
  async function issue(id: string, secret: string, resource: string, session: CustomerSession, project?:string) {
    const hash = await digest(secret);
    const current = read(id);
    if (!current || hash !== current.digest) throw Error('App Secret 不正确或已更换。');
    if (!session?.employeeId || session.mayAccessPage !== true) throw Error('当前员工没有页面访问权限。');
    // Existing project-specific integrations remain restricted to their original project.
    if(resource.startsWith(chatResource+':') && resource!==chatPageId(current.cid)){
      const parts=resource.split(':');
      if(parts.length!==3||parts[1]!==encodeURIComponent(current.cid)||!parts[2])throw Error('无权访问此项目聊天。');
      const chatProject=decodeURIComponent(parts[2]);
      if(project && project!==chatProject)throw Error('项目不匹配。');
      project=chatProject;resource=chatResource;
    }
    const {system:s,chats,project:target}=allow(current,resource,project,session.projectIds);
    if(target && session.projectIds && !session.projectIds.includes(target))throw Error('当前员工没有项目访问权限。');
    const raw = random();
    const ticket: Ticket = { app: id, resource, employee:session.employeeId, cid:s.cid,project:target,
      projectIds:target?undefined:chats.map(p=>p.projectId),revision: s.revision, expires: Date.now() + 60_000 };
    for (const k of Object.keys(localStorage).filter(k => k.startsWith(ticketPrefix))) {
      try { if (JSON.parse(localStorage.getItem(k) || 'null')?.expires > Date.now()) continue; } catch { /* Cleanup. */ }
      localStorage.removeItem(k);
    }
    localStorage.setItem(ticketPrefix + await digest(raw), JSON.stringify(ticket));
    return raw;
  }
  async function redeem(id: string, resource: string, raw: string, project?:string) {
    if (!/^[a-f0-9]{48}$/.test(raw) || !navigator.locks) {
      throw Error('无法验证访问票据。');
    }
    const key = ticketPrefix + await digest(raw);
    return navigator.locks.request(key, () => {
      const t: Ticket | null = JSON.parse(localStorage.getItem(key) || 'null');
      if (!t || t.expires <= Date.now() || t.app !== id || t.resource !== resource || !t.employee) throw Error('访问票据无效或已过期。');
      const {system:s,chats,project:target}=allow(read(id),resource,project,t.projectIds);
      if(t.revision!==s.revision||t.cid!==s.cid||t.project!==target)throw Error('访问票据无效或已过期。');
      localStorage.removeItem(key);
      return {revision:t.revision,chats};
    });
  }
  return { systems, create, configure, rotate, setEnabled, deleteDisabled, issue, redeem, design };
});
