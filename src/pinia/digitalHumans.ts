import { computed, onScopeDispose, ref, watch } from 'vue';
import { defineStore } from 'pinia';
import { canEditDraft, copy, deploymentAddress, inReview, now, uid, type Design, type DigitalHuman, type Edition } from '@/views/DigitalHumans/model';
import { assessReportData, type WaybillReviewSample } from '@/views/DigitalHumans/reportReview';
import { agentWorkData } from './agentWork';
import { useAgentOpsStore } from './agentOps';
import { currentWechatEnterpriseId } from './dataEmployeeSkills';

export function workspaceUser() {
  try { return localStorage.getItem('iovagent_login_user') || 'local'; } catch { return 'local'; }
}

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
        if(['待部署','部署失败'].includes(r.stage))r.stage='待发布';
        if(r.stage==='已下线' && r.offlineAt) {
          r.stage='待提交';r.draft=copy(r.published?.design||r.draft);r.working=copy(r.draft);
        }
        r.releases ??= r.published ? [copy(r.published)] : [];
        r.submissions ??= r.candidate ? [copy(r.candidate)] : [];
        r.lastVersion=Math.max(r.lastVersion??0,r.candidate?.version??0,r.published?.version??0);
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
  function projectRecord(id:string) {
    const r=current(id);
    const cid=useAgentOpsStore().customers.find(c=>c.id===currentWechatEnterpriseId)?.cid;
    if(r.cid!==cid||!agentWorkData().projects.some(p=>p.id===r.draft.projectId))throw Error('当前项目无法访问此页面。');
    return r;
  }
  function create(owner:string,cid:string,design:Design,messages:DigitalHuman['messages']=[]){
    if(!design.name.trim() || !design.projectId || !owner || !cid)throw Error('请先填写名称并选择项目。');
    return write({id:uid(),owner,cid,draft:copy(design),working:copy(design),stage:'待提交',messages:copy(messages),updated:now()});
  }
  function edit(id:string,expected:string,fn:(design:Design,messages:DigitalHuman['messages'])=>void){
    const r=projectRecord(id);if(!canEditDraft(r.stage))throw Error('当前不能修改此页面。');
    if(r.updated!==expected)throw Error('草稿已更新，请核对后再修改。');
    r.working??=copy(r.draft);fn(r.working,r.messages);return write(r);
  }
  function saveDraft(id:string,expected:string){
    const r=projectRecord(id);
    if(!canEditDraft(r.stage)||r.updated!==expected)throw Error('草稿已更新，请核对后再保存。');
    if(!r.working)return;
    r.draft=r.working;delete r.working;return write(r);
  }
  function revise(id:string){
    const r=projectRecord(id);if(inReview(r.stage)||r.stage==='数据校验')throw Error('当前不能修改此版本。');
    if((r.stage==='已发布'||r.stage==='已下线')&&r.published)r.draft=copy(r.published.design);
    r.working=copy(r.draft);r.candidate=undefined;r.dataReview=undefined;r.stage='待提交';return write(r);
  }
  function record(r:DigitalHuman,actor:string,action:string,version:number,note=''){
    (r.events??=[]).push({actor,action,version,note,at:now()});
  }
  function submit(id:string,note:string,expectedUpdate:string,simulateUnsupported=false){
    const r=projectRecord(id);if(!canEditDraft(r.stage))throw Error('当前版本不能提交审核。');
    if(r.updated!==expectedUpdate)throw Error('草稿已更新，请重新打开提交窗口核对。');
    if(r.working)throw Error('请先保存修改，再提交审核。');
    if(!note.trim())throw Error('请填写提交内容。');
    if(!r.draft.boards.length)throw Error('请先描述需要创建的功能页面。');
    const version=Math.max(r.lastVersion||0,r.candidate?.version||0,r.published?.version||0,...(r.releases||[]).map(e=>e.version))+1;
    r.lastVersion=version;
    r.candidate={design:copy(r.draft),version,at:now(),note:note.trim()};
    (r.submissions??=[]).push(copy(r.candidate));
    record(r,workspaceUser(),'提交审核',version,note.trim());
    r.stage='数据校验';
    r.feedback='';
    r.materials=undefined;
    r.dataReview={dueAt:Date.now()+1800,simulateUnsupported};
    return write(r);
  }
  function saveReviewSample(id:string,expected:string,sample:WaybillReviewSample){
    const r=projectRecord(id);
    if(!canEditDraft(r.stage)||r.updated!==expected)throw Error('草稿已更新，请重新上传运单样表。');
    r.reviewSample=copy(sample);
    r.messages.push({role:'agent',text:`已读取「${sample.name}」的 ${sample.rowCount} 行运单样例。请保存修改并重新提交审核，AI 将按最新需求核对数据依赖。`});
    return write(r);
  }
  function markMaterialsSeen(id:string,version:number){
    const r=projectRecord(id);
    if(r.materials?.version!==version||r.materialsSeenVersion===version)return;
    r.materialsSeenVersion=version;
    write(r);
  }
  let dataReviewTimer:ReturnType<typeof setTimeout>|undefined;
  let deferredReviewRetry=0;
  watch(list,()=>{
    clearTimeout(dataReviewTimer);
    const next=list.value.filter(r=>r.stage==='数据校验'&&r.candidate&&r.dataReview?.dueAt)
      .sort((a,b)=>a.dataReview!.dueAt!-b.dataReview!.dueAt!)[0];
    if(!next)return;
    const delay=Math.max(0,next.dataReview!.dueAt!-Date.now(),deferredReviewRetry-Date.now());
    dataReviewTimer=setTimeout(()=>{
      try{
        const r=current(next.id),edition=r.candidate;
        if(r.stage!=='数据校验'||!edition||edition.at!==next.candidate?.at)return;
        const simulateUnsupported=r.dataReview?.simulateUnsupported;
        const {result,details,materials}=assessReportData(edition.design,r.reviewSample,edition.version,simulateUnsupported);
        r.dataReview={result,details,simulateUnsupported};
        r.materials=materials;
        r.stage=result==='passed'?'已提交':result==='missing'?'数据缺失':'校验失败';
        r.messages.push({role:'agent',text:details});
        record(r,'AI 数据校验',result==='passed'?'校验通过':r.stage,edition.version);
        write(r);
        deferredReviewRetry=0;
      }catch{
        // The pending submission can be resumed after storage is available again.
        deferredReviewRetry=Date.now()+10000;
      }
    },delay);
  },{immediate:true});
  onScopeDispose(()=>clearTimeout(dataReviewTimer));
  function takeOffline(id:string,updated:string){
    const r=projectRecord(id);
    if(r.updated!==updated||!r.published||r.offlineAt)throw Error('页面状态已变化，请重新查看。');
    return markOffline(r,workspaceUser());
  }
  function markOffline(r:DigitalHuman,operator:string){
    if(r.stage==='已发布')r.draft=copy(r.published!.design);
    r.offlineAt=now();r.offlineBy=operator;r.stage='待提交';r.working??=copy(r.draft);r.candidate=undefined;r.dataReview=undefined;
    record(r,operator,'下线',r.published!.version);return write(r);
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
    r.stage=approved?'待发布':'已退回';r.reviewer=reviewer;r.feedback=note.trim();
    record(r,reviewer,approved?'审核通过':'退回修改',r.candidate.version,note.trim());return write(r);
  }
  function activate(r:DigitalHuman,e:Edition){
    r.published=copy(e);delete r.offlineAt;delete r.offlineBy;
  }
  function publish(id:string,at:string,operator:string,url:string){
    const r=current(id);if(!r.candidate||r.candidate.at!==at||r.stage!=='待发布')throw Error('请先审核通过当前版本。');
    const address=deploymentAddress(url);
    if(!address)throw Error('请输入完整的 HTTP 或 HTTPS 部署地址，不包含账号或密码。');
    r.candidate.deploymentUrl=address;
    activate(r,r.candidate);(r.releases??=[]).push(copy(r.candidate));
    r.stage='已发布';record(r,operator,'正式发布',r.candidate.version);return write(r);
  }
  function rollback(id:string,version:number,updated:string,operator:string){
    const r=current(id),target=r.releases?.find(e=>e.version===version);
    if(!target||!r.published||r.offlineAt||target.version===r.published.version||r.updated!==updated)throw Error('当前不能回滚到此版本。');
    activate(r,target);record(r,operator,'回滚',version);return write(r);
  }
  return {records,removed,list,create,edit,saveDraft,revise,submit,review,publish,rollback,takeOffline,unpublish,saveReviewSample,markMaterialsSeen};
});
