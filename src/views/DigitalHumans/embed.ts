import type { Router } from 'vue-router';
import { chatResource, type EmbedSystem } from '@/pinia/embedSystems';

export function embedUrl(router: Router, s: EmbedSystem, resource: string) {
  const route = resource === chatResource
    ? { name: 'project-chat-embed', params: { cid: s.cid, id: s.projectId } }
    : { name: 'digital-human-embed', params: { id: resource } };
  return new URL(router.resolve({ ...route, query: { app: s.id } }).href, location.origin).href;
}
const attr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
export function embedSnippet(router: Router, s: EmbedSystem, resource: string) {
  const chat = resource === chatResource;
  const frame = '<iframe ' + (chat ? 'data-iov-human ' : '') + 'title="' + (chat ? '项目聊天' : '数字人功能') + '" src="' + attr(embedUrl(router, s, resource)) + '" width="' + (chat ? '470' : '100%') + '" height="600" style="border:0" referrerpolicy="strict-origin-when-cross-origin"></iframe>';
  return chat ? frame + '\n<script defer src="' + attr(new URL(import.meta.env.BASE_URL + 'digital-human.js', location.origin).href) + '"></script>' : frame;
}
