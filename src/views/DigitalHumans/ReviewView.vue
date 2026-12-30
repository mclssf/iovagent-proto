<script setup lang="ts">
import { computed, ref } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import AppDialog from '@/components/AppDialog.vue';
import { useDigitalHumans } from '@/pinia/digitalHumans';
import Experience from './Experience.vue';
import {missingFieldNotice,publishable} from './metricReview';
import { versionText, copy, timeLabel, type Edition } from './model';
import './studio.css';
const store=useDigitalHumans(),query=ref(''),stage=ref('全部'),selection=ref<{id:string;cid:string;edition:Edition;reviewable:boolean}>(),note=ref('');
const operatorName=()=>localStorage.getItem('iovagent_login_user')||'运营管理员';
interface ReviewRow { id:string;cid:string;edition:Edition;stage:string;note:string;reviewer:string;date:string }
const rows=computed(()=>{
  const all:ReviewRow[]=[];
  for(const r of store.list){
    if(r.candidate && ['待审核','已退回'].includes(r.stage))all.push({id:r.id,cid:r.cid,edition:r.candidate,stage:r.stage==='待审核'&&r.candidate.reviewedAt?'待发布':r.stage,note:r.feedback||'',reviewer:r.candidate.reviewedBy||'—',date:r.updated});
    if(r.published)all.push({id:r.id,cid:r.cid,edition:r.published,stage:r.offlineAt?'已下线':'已发布',note:r.stage==='已发布'?r.feedback||'':'',reviewer:(r.offlineAt?r.offlineBy:r.published.reviewedBy)||'—',date:r.offlineAt||r.published.reviewedAt||r.published.at});
  }
  return all.filter(r=>(stage.value==='全部'||r.stage===stage.value)&&[r.cid,r.edition.design.company,r.edition.design.projectName,r.edition.design.name].join(' ').toLowerCase().includes(query.value.trim().toLowerCase())).sort((a,b)=>b.date.localeCompare(a.date));
});
function inspect(r:ReviewRow){selection.value={id:r.id,cid:r.cid,edition:copy(r.edition),reviewable:r.stage==='待审核'};note.value=r.note;}
async function unpublish(row:ReviewRow){
  const record=store.records[row.id];if(!record)return;
  const {updated,stage:currentStage}=record;
  const message='下线「'+row.edition.design.projectName+'」中的「'+row.edition.design.name+'」后，项目菜单不再显示该入口。'+(currentStage==='待审核'?'正在审核的新版也会撤回。':'');
  try{await ElMessageBox.confirm(message,'下线数字人',{confirmButtonText:'确认下线',cancelButtonText:'取消',type:'warning'});}catch{return;}
  try{store.unpublish(row.id,row.cid,row.edition.at,updated,operatorName());ElMessage.success('数字人已下线');}catch(e){ElMessage.error((e as Error).message);}
}
function decide(approved:boolean){
  const s=selection.value;if(!s)return;
  try {store.review(s.id,s.edition.at,operatorName(),approved,note.value);
    selection.value=undefined;ElMessage.success(approved?'审核通过，待发布':'已退回修改');}
  catch(e){ElMessage.error((e as Error).message);}
}
const manageId=ref('');
const managed=computed(()=>store.records[manageId.value]);
async function deploy(row:Pick<ReviewRow,'id'|'edition'>,rollback=false){
  const updated=store.records[row.id].updated;
  const action=rollback?'回滚至':'发布';
  try{await ElMessageBox.confirm('确认'+action+'版本 '+versionText(row.edition.version)+'？项目菜单和客户入口将同步更新。','管理正式版',{confirmButtonText:'确认',cancelButtonText:'取消'});}catch{return;}
  try{
    if(rollback)store.rollback(row.id,row.edition.at,updated,operatorName());
    else store.publish(row.id,row.edition.at,operatorName());
    ElMessage.success('正式版已更新');
  }catch(e){ElMessage.error((e as Error).message);}
}
</script>
<template><section class="dh-page dh-review"><header class="dh-header"><h1>数字人发布审核</h1></header>
  <div class="dh-review-tools"><input v-model="query" type="search" aria-label="搜索审核记录" placeholder="客户 CID、企业、项目或数字人"/><select v-model="stage" aria-label="审核状态"><option v-for="s in ['待审核','待发布','已发布','已退回','已下线','全部']" :key="s">{{s}}</option></select></div>
  <div class="dh-table-wrap"><table class="dh-table"><thead><tr><th>数字人 / 客户</th><th>客户 CID</th><th>发布项目</th><th>版本</th><th>状态</th><th>处理人</th><th></th></tr></thead>
    <tbody><tr v-for="r in rows" :key="r.id+r.edition.at"><td><strong>{{r.edition.design.name}}</strong><small>{{r.edition.design.company}}</small></td><td>{{r.cid}}</td><td>{{r.edition.design.projectName}}</td><td>{{versionText(r.edition.version)}}</td><td><span class="dh-status" :data-state="r.stage">{{r.stage}}</span></td><td>{{r.reviewer}}</td><td>
      <button :class="r.stage==='待审核'?'dh-btn primary':'dh-link'" @click="inspect(r)">{{r.stage==='待审核'?'审核':'查看'}}</button>
      <button v-if="r.stage==='待发布'" class="dh-btn primary" @click="deploy(r)">发布</button>
      <button v-if="r.stage==='已发布'||r.stage==='已下线'" class="dh-link" @click="manageId=r.id">管理正式版</button>
      <button v-if="r.stage==='已发布'" class="dh-btn" @click="unpublish(r)">下线</button>
    </td></tr></tbody>
  </table><p v-if="!rows.length" class="dh-empty">没有符合条件的审核记录</p></div>
  <AppDialog :model-value="!!selection" title="发布审核" width="840px" @update:model-value="selection=undefined">
    <template v-if="selection"><p class="dh-review-scope">{{selection.edition.design.company}} · {{selection.cid}} / {{selection.edition.design.projectName}} · {{versionText(selection.edition.version)}}</p>
      <p class="dh-review-scope">版本页面：{{selection.edition.design.boards.map(b=>b.name).join('、')||'未配置功能页面'}}</p>
      <Experience :design="selection.edition.design" :notice="selection.reviewable?(publishable(selection.edition.design)?'应用审核中，仅供预览':missingFieldNotice):undefined"/>
      <label class="dh-review-note">审核意见<input v-model="note" :readonly="!selection.reviewable" maxlength="240" placeholder="退回时需填写原因"/></label>
    </template><template #footer><div class="dh-dialog-actions"><button class="dh-btn" @click="selection=undefined">关闭</button><template v-if="selection?.reviewable"><button class="dh-btn" @click="decide(false)">退回修改</button><button class="dh-btn primary" :disabled="!publishable(selection.edition.design)" @click="decide(true)">审核通过</button></template></div></template>
  </AppDialog>
  <AppDialog :model-value="!!managed" title="管理正式版" width="540px" @update:model-value="manageId=''">
    <template v-if="managed">
      <div v-for="edition in managed.releases" :key="edition.at" class="dh-review-scope">
        {{versionText(edition.version)}} · {{edition.design.name}} · {{timeLabel(edition.at)}}
        <span v-if="managed.published?.at===edition.at">{{managed.offlineAt?'已下线':'当前正式版'}}</span>
        <button v-else-if="!managed.offlineAt" class="dh-link" @click="deploy({id:manageId,edition},true)">回滚</button>
      </div>
      <h3>操作记录</h3>
      <p v-for="(a,i) in managed.actions" :key="i">{{timeLabel(a.at)}} · {{a.by}} · {{a.action}} · {{versionText(a.version)}}</p>
    </template>
  </AppDialog>
</section></template>
