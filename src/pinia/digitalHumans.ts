import { computed, onScopeDispose, ref } from 'vue';
import { defineStore } from 'pinia';
import { copy, menuEdition, now, uid, type Design, type DigitalHuman } from '@/views/DigitalHumans/model';

const prefix='iovagent:human-studio:v1:';
export const useDigitalHumans=defineStore('digitalHumans',()=>{
  const records=ref<Record<string,DigitalHuman>>({});
  const removed=ref<Record<string,boolean>>({});
  function read(key:string) {
    const raw=localStorage.getItem(key);
    const id=key.slice(prefix.length);
    if(!raw){delete records.value[id];delete removed.value[id];return;}
    try {
      const r=JSON.parse(raw) as DigitalHuman & {deleted?:boolean};
      if(r.id!==id)return;
      if(r.deleted){delete records.value[id];removed.value[id]=true;}
      else if(r.draft?.projectId && Array.isArray(r.draft.boards)){
        // Normalize legacy stages on read, without submitting or modifying stored editions.
        if(String(r.stage)==='草稿')r.stage='待提交';
        if(String(r.stage)==='待审核')r.stage='已提交';
        records.value[id]=r;
      }
    } catch { /* Ignore malformed or incompatible records. */ }
  }
  try {for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(k?.startsWith(prefix))read(k);}} catch { /* Storage may be unavailable in a third-party frame. */ }
  const sync=(e:StorageEvent)=>{if(e.key?.startsWith(prefix))read(e.key);else if(!e.key){records.value={};removed.value={};}};
  if(typeof window!=='undefined'){window.addEventListener('storage',sync);onScopeDispose(()=>window.removeEventListener('storage',sync));}
  const list=computed(()=>Object.values(records.value).sort((a,b)=>b.updated.localeCompare(a.updated)));
  function write(r:DigitalHuman) {
    r.updated=now();
    try {localStorage.setItem(prefix+r.id,JSON.stringify(r));} catch {throw Error('未能保存数字人，请检查浏览器存储空间。');}
    records.value[r.id]=r;return r;
  }
  function current(id:string) {
    read(prefix+id);
    const r=records.value[id];if(!r)throw Error('数字人不存在。');return copy(r);
  }
  function create(owner:string,cid:string,design:Design,messages:DigitalHuman['messages']=[]){
    if(!design.name.trim() || !design.projectId || !owner || !cid)throw Error('请先填写名称并选择项目。');
    return write({id:uid(),owner,cid,draft:copy(design),stage:'待提交',messages:copy(messages),updated:now()});
  }
  function edit(id:string,fn:(r:DigitalHuman)=>void){
    const r=current(id);if(r.stage!=='待提交')throw Error('请先进入修改状态。');
    fn(r);return write(r);
  }
  function revise(id:string){
    const r=current(id);if(r.stage==='已提交')throw Error('审核中的版本不能修改。');
    r.candidate=undefined;r.stage='待提交';return write(r);
  }
  function submit(id:string){
    const r=current(id);if(r.stage!=='待提交')throw Error('页面状态已变化，请重新查看。');
    if(!r.draft.boards.length)throw Error('请先描述需要创建的功能页面。');
    r.candidate={design:copy(r.draft),version:(r.published?.version??0)+1,at:now()};
    r.stage='已提交';r.feedback='';return write(r);
  }
  function takeOffline(id:string,owner:string,cid:string,updated:string){
    const r=current(id);
    if(r.owner!==owner||r.cid!==cid||r.updated!==updated||!menuEdition(r,owner))throw Error('数字人状态已变化，请重新查看。');
    return markOffline(r,owner);
  }
  function markOffline(r:DigitalHuman,operator:string){
    r.offlineAt=now();r.offlineBy=operator;r.stage='已下线';return write(r);
  }
  function deleteOffline(id:string,owner:string,cid:string,updated:string){
    const r=current(id);
    if(r.owner!==owner||r.cid!==cid||r.updated!==updated||r.stage!=='已下线'||!r.offlineAt)throw Error('只能删除自己已下线的数字人，请刷新状态后重试。');
    // A tombstone prevents an older embed URL from restoring its portable release locally.
    try{localStorage.setItem(prefix+id,JSON.stringify({id,deleted:true}));}catch{throw Error('未能删除，请重试。');}
    read(prefix+id);
  }
  function unpublish(id:string,cid:string,editionAt:string,updated:string,operator:string){
    const r=current(id);
    if(r.cid!==cid||r.published?.at!==editionAt||r.updated!==updated||r.offlineAt)throw Error('发布状态已变化，请重新查看。');
    return markOffline(r,operator);
  }
  function review(id:string,candidateAt:string,reviewer:string,approved:boolean,note=''){
    const r=current(id);if(r.stage!=='已提交'||r.candidate?.at!==candidateAt)throw Error('审核版本已变化，请重新查看。');
    if(!approved&&!note.trim())throw Error('请填写退回原因。');
    r.candidate.reviewedBy=reviewer;r.candidate.reviewedAt=now();
    if(approved){r.published=copy(r.candidate);delete r.offlineAt;delete r.offlineBy;}
    r.stage=approved?'已发布':'已退回';r.reviewer=reviewer;r.feedback=note.trim();return write(r);
  }
  return {records,removed,list,create,edit,revise,submit,review,takeOffline,unpublish,deleteOffline};
});
