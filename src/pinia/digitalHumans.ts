import { computed, onScopeDispose, ref } from 'vue';
import { defineStore } from 'pinia';
import {detailField,retainLibraryFields,appendFields,missingFieldNotice,ready,publishable,standard} from '@/views/DigitalHumans/metricReview';
import { copy, type Edition, now, uid, type Design, type DigitalHuman } from '@/views/DigitalHumans/model';

const prefix='iovagent:human-studio:v1:';
// Ignore obsolete configuration on read. Keep business filters and historical messages.
function normalizeReports(r:DigitalHuman){
  if('flow' in r)delete r.flow;
  if('evaluations' in r)delete r.evaluations;
  for(const design of [r.draft,r.candidate?.design,r.published?.design,...(r.releases ?? []).map(e=>e.design)]){
    for(const board of design?.boards||[]){
      if(board.kind!=='waybill')continue;
      if('binding' in board)delete board.binding;
      delete board.days;
      if(board.intent){
        const {scene,audience,appearanceSet}=board.intent;
        board.intent={scene,audience,appearanceSet};
      }
      if(board.scope){
        const {risk,status,abnormal,event}=board.scope;
        board.scope={risk,status,abnormal,event};
      }
      if(!board.requirements)continue;
      for(const row of board.requirements){
        if(row.code===30&&row.name==='异常事件数(分类型)'&&row.rule===standard(30).rule)row.name=standard(30).name;
      }
      retainLibraryFields(board);
      if ('pendingFields' in board){
        const pending=board.pendingFields;
        delete board.pendingFields;
        if(design===r.draft&&r.stage==='草稿'&&Array.isArray(pending)){
          const failed=appendFields(board,pending);
          r.messages.push({role:'agent',text:failed?missingFieldNotice:'已更新预览。'});
        }
      }
      if(board.fields)board.fields=board.fields.filter(f=>detailField(f));
    }
  }
  r.messages=r.messages.filter(m=>m.role==='user'||!/^请确认是否添加「|^请确认新增字段/.test(m.text));
  for (const message of r.messages) {
    if (message.role !== 'agent') continue;
    if (/34\s*项运单指标|暂不支持该字段|指标库|未命中该字段/.test(message.text)) {
      message.text = missingFieldNotice;
      delete message.plan;
      continue;
    }
    if (/^(?:样式修改成功，)?已更新预览/.test(message.text) || /我建议这样设置看板/.test(message.text)) {
      message.text = message.text.startsWith('样式修改成功') ? '样式修改成功，已更新预览。'
        : message.text.startsWith('已生成') ? '已生成预览。' : '已更新预览。';
      delete message.plan;
    }
  }
}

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
        if(['待提交','已下线'].includes(String(r.stage)))r.stage='草稿';
        if(String(r.stage)==='已提交')r.stage='待审核';
        r.sequence??=Math.max(r.published?.version??0,r.candidate?.version??0);
        r.releases??=r.published?[copy(r.published)]:[];
        normalizeReports(r);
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
    return write({id:uid(),owner,cid,draft:copy(design),stage:'草稿',messages:copy(messages),updated:now()});
  }
  function edit(id:string,fn:(r:DigitalHuman)=>void){
    const r=current(id);if(r.stage!=='草稿')throw Error('请先进入修改状态。');
    fn(r);return write(r);
  }
  function revise(id:string){
    const r=current(id);if(r.stage==='待审核')throw Error('审核中的版本不能修改。');
    r.candidate=undefined;r.stage='草稿';return write(r);
  }
  function log(r:DigitalHuman,by:string,action:string,e:Edition){
    (r.actions??=[]).push({by,action,version:e.version,at:now()});
  }
  function submit(id:string){
    const r=current(id);if(r.stage!=='草稿')throw Error('页面状态已变化，请重新查看。');
    if(!r.draft.boards.length)throw Error('请先描述需要创建的功能页面。');
    if(!ready(r.draft))throw Error('请至少选择一项可用指标。');
    // Preserve the stored edition format for existing readers.
    for(const board of r.draft.boards){
      board.reviewed=true;
      board.requirements.forEach(m=>m.confirmed=true);
    }
    r.sequence=(r.sequence??0)+1;
    r.candidate={design:copy(r.draft),version:r.sequence,at:now()};
    log(r,r.owner,'提交审核',r.candidate);
    r.stage='待审核';r.feedback='';return write(r);
  }
  function takeOffline(id:string,owner:string,cid:string,updated:string){
    const r=current(id);
    if(r.owner!==owner||r.cid!==cid||r.updated!==updated||!r.published||r.offlineAt)throw Error('数字人状态已变化，请重新查看。');
    return markOffline(r,owner);
  }
  function markOffline(r:DigitalHuman,operator:string){
    r.offlineAt=now();r.offlineBy=operator;r.stage='草稿';r.candidate=undefined;log(r,operator,'下线',r.published!);return write(r);
  }
  function unpublish(id:string,cid:string,editionAt:string,updated:string,operator:string){
    const r=current(id);
    if(r.cid!==cid||r.published?.at!==editionAt||r.updated!==updated||r.offlineAt)throw Error('发布状态已变化，请重新查看。');
    return markOffline(r,operator);
  }
  function review(id:string,candidateAt:string,reviewer:string,approved:boolean,note=''){
    const r=current(id);if(r.stage!=='待审核'||r.candidate?.at!==candidateAt)throw Error('审核版本已变化，请重新查看。');
    if(r.candidate.reviewedAt)throw Error('该版本已审核。');
    if(!approved&&!note.trim())throw Error('请填写退回原因。');
    if(approved&&!publishable(r.candidate.design))throw Error('请核对报表中的指标和明细字段后再发布。');
    r.candidate.reviewedBy=reviewer;r.candidate.reviewedAt=now();
    log(r,reviewer,approved?'审核通过':'退回',r.candidate);
    r.stage=approved?'待审核':'已退回';r.reviewer=reviewer;r.feedback=note.trim();return write(r);
  }
  function publish(id:string,at:string,operator:string){
    const r=current(id),e=r.candidate;
    if(r.stage!=='待审核'||!e?.reviewedAt||e.at!==at||!publishable(e.design))throw Error('请先完成版本审核。');
    r.published=copy(e);
    (r.releases??=[]).push(copy(e));
    delete r.offlineAt;delete r.offlineBy;
    r.stage='已发布';log(r,operator,'发布',e);return write(r);
  }
  function rollback(id:string,at:string,updated:string,operator:string){
    const r=current(id),e=r.releases?.find(v=>v.at===at);
    if(!e||!r.published||r.offlineAt||r.updated!==updated||e.at===r.published.at)throw Error('正式版已变化，请刷新后重试。');
    r.published=copy(e);
    if(r.stage==='已发布')r.draft=copy(e.design);
    log(r,operator,'回滚',e);return write(r);
  }
  return {publish,rollback,records,removed,list,create,edit,revise,submit,review,takeOffline,unpublish};
});
