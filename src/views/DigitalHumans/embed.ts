import type { Router } from 'vue-router';
import { chatResource, type EmbedSystem } from '@/pinia/embedSystems';

export function pageUrl(router: Router, cid:string, projectId:string, resource: string) {
  const route = resource === chatResource
    ? { name: 'project-chat-embed', params: { cid, id: projectId } }
    : { name: 'digital-human-embed', params: { id: resource } };
  return new URL(router.resolve(route).href, location.origin).href;
}
const attr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
export function embedSnippet(router: Router, s: EmbedSystem, resource: string, projectId: string, mode:'iframe'|'js'='iframe') {
  const chat = resource === chatResource;
  const src=pageUrl(router,s.cid,projectId,resource),sdk=new URL(import.meta.env.BASE_URL+'daka-embed.js',location.origin).href;
  const target=JSON.stringify(chat?{pageId:resource,projectId}:{pageId:resource}).replace(/</g,'\\u003c');
  const getTicket='async () => {\n    const response = await fetch("/api/digital-human/embed-session", { method: "POST", headers: {"Content-Type":"application/json"}, body: JSON.stringify('+target+') });\n    if (!response.ok) throw Object.assign(Error("页面访问失败"), {status: response.status});\n    return (await response.json()).ticket;\n  }';
  const loader='<script src="'+attr(sdk)+'"></script>';
  if(mode==='js') return '<div id="daka-page"></div>\n'+loader+'\n<script>\nconst page = DakaEmbed.mount(document.querySelector("#daka-page"), {\n  url: '+JSON.stringify(src)+', appId: '+JSON.stringify(s.id)+', height: 600,\n  getTicket: '+getTicket+',\n  onStatus: (status) => console.info(status)\n});\n</script>';
  const frame='<iframe id="daka-page" '+(chat?'data-iov-human ':'')+'title="'+(chat?'项目聊天':'数字人功能')+'" width="100%" height="600" style="border:0"></iframe>';
  return frame+'\n'+loader+'\n<script>\nDakaEmbed.connect(document.querySelector("#daka-page"), {\n  url: '+JSON.stringify(src)+', appId: '+JSON.stringify(s.id)+',\n  getTicket: '+getTicket+'\n});\n</script>';
}
