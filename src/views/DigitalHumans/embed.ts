import type { Router } from 'vue-router';
import type { Board, Design, DigitalHuman } from './model';
import { themeColor } from './branding';

function snapshot(id:string,d:Design,version:number) {
  // A portable display snapshot, not the creator's messages, operator data, host URL or order rows.
  const data={id,version,name:d.name,projectName:d.projectName,company:d.company,logo:d.logo,color:d.color,radius:d.radius,compact:d.compact,
    boards:d.boards,skills:[],total:d.total,risk:d.risk,asOf:d.asOf};
  const bytes=new TextEncoder().encode(JSON.stringify(data));
  return '#release='+btoa(Array.from(bytes,v=>String.fromCharCode(v)).join('')).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
}
export function embedLink(router:Router,r:DigitalHuman){
  const path=router.resolve({name:'digital-human-embed',params:{id:r.id}}).href;
  if(!r.published||r.offlineAt)return new URL(path,location.origin).href;
  return new URL(router.resolve({name:'digital-human-embed',params:{id:r.id},hash:snapshot(r.id,r.published.design,r.published.version)}).href,location.origin).href;
}
const attr=(s:string)=>s.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;');
export function embedSnippet(router:Router,r:DigitalHuman){
  return '<iframe title="'+attr(r.draft.name)+'" src="'+attr(embedLink(router,r))+'" width="100%" height="600" style="border:0" loading="lazy" referrerpolicy="strict-origin-when-cross-origin"></iframe>';
}
export const chatKey=(cid:string,id:string)=>JSON.stringify([cid,id]);
export function chatSnippet(router:Router,cid:string,d:Design){
  const src=new URL(router.resolve({name:'project-chat-embed',params:{cid,id:d.projectId},hash:snapshot(chatKey(cid,d.projectId),d,1)}).href,location.origin).href;
  const loader=new URL(import.meta.env.BASE_URL+'digital-human.js',location.origin).href;
  return '<iframe data-iov-human title="'+attr(d.name)+'" src="'+attr(src)+'" width="470" height="600" style="border:0;max-width:100%" referrerpolicy="strict-origin-when-cross-origin"></iframe>\n'
    +'<script defer src="'+attr(loader)+'"></script>';
}
export function readRelease(id:string,hash:string):Design|undefined{
  try {
    if(!hash.startsWith('#release=')||hash.length>96000)return;
    const raw=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(hash.slice(9).replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0))));
    if(raw.id!==id||!Number.isSafeInteger(raw.version)||raw.version<1||!Array.isArray(raw.boards)||raw.boards.length>12||
      !Array.isArray(raw.skills)||raw.skills.length>150||!Number.isFinite(Date.parse(raw.asOf)))return;
    const str=(s:unknown,n:number)=>typeof s==='string'?s.slice(0,n):'';
    const count=(n:unknown)=>Number.isSafeInteger(n)?Math.min(1000000,Math.max(0,Number(n))):0;
    const boards:Board[]=raw.boards.map((b:Board)=>{
      if(!b||!['arrival','risk','shipment'].includes(b.kind)||!['条形图','趋势图','表格'].includes(b.chart)||!['日期','线路','承运商'].includes(b.group)||!b.name||!b.id)throw Error();
      return {id:str(b.id,80),kind:b.kind,name:str(b.name,28),chart:b.chart,group:b.group,days:Math.max(1,Math.min(90,count(b.days))),searchable:b.searchable===true,downloadable:b.downloadable===true};
    });
    return {name:str(raw.name,30),projectId:'',projectName:str(raw.projectName,40),company:str(raw.company,50),color:themeColor(str(raw.color,10))||'#196b62',
      logo:/^data:image\/(?:png|webp|jpeg);base64,[A-Za-z0-9+/=]+$/.test(raw.logo)&&raw.logo.length<34000?raw.logo:'',
      sourceUrl:'',radius:Math.min(12,count(raw.radius??8)),compact:raw.compact===true,boards,skills:raw.skills.map((s:{id:string;name:string})=>({id:str(s.id,100),name:str(s.name,50)})),
      total:count(raw.total),risk:Math.min(count(raw.total),count(raw.risk)),asOf:raw.asOf};
  }catch{return;}
}
