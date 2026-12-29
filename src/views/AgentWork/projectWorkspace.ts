import type { AgentConversation, ChatMessage, Project } from './interface';

export interface ProjectWorkspace {
  wasteSeeded?: boolean;
  defaultId: string;
  selected: string;
  lastChat: Record<string,string>;
  blankDrafts: Record<string,string>;
  conversations: AgentConversation[];
  projects: Omit<Project,'tmsUrl'|'tmsUser'>[];
}

export function workspaceUser() {
  try { return localStorage.getItem('iovagent_login_user') || 'local'; } catch { return 'local'; }
}
const key=(user:string)=>'iovagent:project-workspace:v1:'+encodeURIComponent(user);
export function readWorkspace(user:string):ProjectWorkspace|undefined {
  try {
    const data=JSON.parse(localStorage.getItem(key(user)) || 'null');
    if(data?.defaultId && Array.isArray(data.projects) && Array.isArray(data.conversations))return data;
  } catch { /* Storage is optional. */ }
}
export function saveWorkspace(user:string,data:ProjectWorkspace){
  try { localStorage.setItem(key(user),JSON.stringify(data,(k,v)=>k==='file' && v?.url?.startsWith('blob:')?undefined:v)); }
  catch { /* Current in-memory sessions remain usable. */ }
}
export function snapshotMessages(messages: ChatMessage[]):ChatMessage[] {
  return JSON.parse(JSON.stringify(messages.map(m=>m.streaming || m.status==='处理中' ?
    {...m,streaming:false,status:'已中断',text:m.text || '上次输出已中断，请重新提问。'}:m)));
}
export function claimLegacyChats(user: string) {
  try {
    const key = 'iovagent:project-workspace:legacy-owner';
    const owner = localStorage.getItem(key);
    if (owner && owner !== user) return false;
    localStorage.setItem(key, user);
    return true;
  } catch { return false; }
}
export function workspaceId() {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}
export function defaultWorkspaceProject(skillIds:string[],id='PDEFAULT-'+workspaceId()):Project{
  return {id,name:'默认项目',status:'待连接',sync:'尚未同步',total:0,risk:0,
    keyword:'',statusFilter:'全部',tmsUrl:'项目技能',tmsUser:'',skillIds,authorizedDataSkillIds:[]};
}
