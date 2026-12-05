<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import { pageUrl } from './embed';
import { ElMessage, ElMessageBox } from 'element-plus';
import AppDialog from '@/components/AppDialog.vue';
import { useDigitalHumans } from '@/pinia/digitalHumans';
import Experience from './Experience.vue';
import { versionLabel, candidateLabel, inReview, online, timeLabel, type Edition, type DigitalHuman } from './model';
import './studio.css';
const router=useRouter(),store=useDigitalHumans(),query=ref(''),stage=ref('全部'),note=ref(''),restore=ref(0);
const selection=ref<{id:string;at:string;kind:'candidate'|'live'}>();
const actor=()=>localStorage.getItem('iovagent_login_user')||'运营后台';
interface Row { record:DigitalHuman; edition:Edition; kind:'candidate'|'live'; label:string }
const rows=computed(()=>{
  const all:Row[]=[];
  for(const r of store.list){
    if(r.candidate&&(inReview(r.stage)||r.stage==='已退回'))all.push({record:r,edition:r.candidate,kind:'candidate',label:candidateLabel(r)});
    if(r.published)all.push({record:r,edition:r.published,kind:'live',label:r.offlineAt?'已下线':'已发布'});
  }
  return all.filter(x=>(stage.value==='全部'||stage.value===x.label)&&[x.record.cid,x.record.id,x.edition.design.company,x.edition.design.projectName,x.edition.design.name].join(' ').toLowerCase().includes(query.value.trim().toLowerCase()));
});
const row=computed(()=>rows.value.find(x=>x.record.id===selection.value?.id&&x.kind===selection.value?.kind&&x.edition.at===selection.value?.at));
function inspect(r:Row){selection.value={id:r.record.id,at:r.edition.at,kind:r.kind};note.value='';restore.value=0;}
async function act(action:'pass'|'reject'|'success'|'fail'|'publish'|'offline'|'rollback'){
 const x=row.value;if(!x)return;
 const {record:r,edition:v}=x,id=r.id,at=v.at,updated=r.updated,target=restore.value,operator=actor();
 if(['publish','offline','rollback'].includes(action)){
   const label=action==='publish'?'发布':action==='offline'?'下线':'回滚';
   try{await ElMessageBox.confirm(r.cid+' / '+v.design.projectName+' / '+v.design.name+'：'+label+(action==='rollback'?'到 '+versionLabel(target):' '+versionLabel(v.version))+'。项目菜单和外部入口将同步生效。','确认'+label,{confirmButtonText:'确认'+label,cancelButtonText:'取消'});}catch{return;}
 }
 try{
   if(action==='pass'||action==='reject')store.review(id,at,operator,action==='pass',note.value);
   else if(action==='success'||action==='fail')store.deployment(id,at,operator,action==='success',note.value);
   else if(action==='publish')store.publish(id,at,operator);
   else if(action==='offline')store.unpublish(id,r.cid,at,updated,operator);
   else store.rollback(id,target,updated,operator);
   selection.value=undefined;ElMessage.success('页面发布记录已更新');
 }catch(e){ElMessage.error((e as Error).message);}
}
</script>
<template><section class="dh-page dh-review"><header class="dh-header"><h1>页面发布</h1></header>
<div class="dh-review-tools"><input v-model="query" type="search" aria-label="搜索发布记录" placeholder="企业、项目、页面名称或 ID"/><select v-model="stage" aria-label="发布状态"><option v-for="s in ['全部','待审核','待部署','部署失败','待发布','已发布','已退回','已下线']" :key="s">{{s}}</option></select></div>
<div class="dh-table-wrap"><table class="dh-table"><thead><tr><th>页面 / 企业</th><th>企业 CID</th><th>所属项目</th><th>版本</th><th>状态</th><th>更新时间</th><th>操作</th></tr></thead><tbody>
<tr v-for="x in rows" :key="x.record.id+x.kind"><td><strong>{{x.edition.design.name}}</strong><small>{{x.edition.design.company}}</small></td><td>{{x.record.cid}}</td><td>{{x.edition.design.projectName}}</td><td>{{versionLabel(x.edition.version)}}</td><td><span class="dh-status" :data-state="x.label">{{x.label}}</span></td><td>{{timeLabel(x.record.updated)}}</td><td><button class="dh-btn" @click="inspect(x)">{{x.kind==='live'?'管理正式版':'处理版本'}}</button></td></tr></tbody></table><p v-if="!rows.length" class="dh-empty">暂无符合条件的发布记录</p></div>
<AppDialog :model-value="!!row" title="页面发布管理" width="820px" @update:model-value="selection=undefined"><template v-if="row">
<p class="dh-review-scope">{{row.record.cid}} / {{row.edition.design.projectName}} / {{row.edition.design.name}} · {{versionLabel(row.edition.version)}} · {{row.label}}</p>
<p v-if="row.edition.note">提交内容：{{row.edition.note}}</p>
<p v-if="row.edition.deploymentNote">部署记录：{{row.edition.deploymentNote}}</p>
<label class="dh-review-note">页面地址<input readonly :value="pageUrl(router,row.record.cid,row.edition.design.projectId,row.record.id)" @focus="($event.target as HTMLInputElement).select()"/></label>
<Experience :design="row.edition.design" :notice="row.kind==='candidate'?'送审版本预览':undefined"/>
<label v-if="row.record.stage==='已提交' && row.kind==='candidate'" class="dh-review-note">审核意见<input v-model="note" placeholder="退回时必填" maxlength="240"/></label>
<label v-if="['待部署','部署失败'].includes(row.label)" class="dh-review-note">部署记录<input v-model="note" placeholder="填写已完成的开发、测试与部署单号，或失败原因" maxlength="240"/></label>
<label v-if="row.kind==='live'&&online(row.record)&&(row.record.releases?.length||0)>1" class="dh-review-note">恢复已发布版本<select v-model="restore"><option :value="0">选择历史版本</option><option v-for="v in row.record.releases?.filter(v=>v.version!==row!.edition.version)" :key="v.version" :value="v.version">{{versionLabel(v.version)}} · {{v.note||v.design.name}}</option></select></label>
<details v-if="row.record.events?.length" class="dh-audit"><summary>操作记录</summary><p v-for="(ev,i) in [...row.record.events].reverse()" :key="i">{{timeLabel(ev.at)}} · {{ev.actor}} · {{ev.action}} {{versionLabel(ev.version)}} {{ev.note}}</p></details></template>
<template #footer><div v-if="row" class="dh-dialog-actions"><button class="dh-btn" @click="selection=undefined">关闭</button><template v-if="row.label==='待审核'"><button class="dh-btn" @click="act('reject')">退回修改</button><button class="dh-btn primary" @click="act('pass')">审核通过</button></template><template v-if="['待部署','部署失败'].includes(row.label)"><button class="dh-btn" @click="act('fail')">记录部署失败</button><button class="dh-btn primary" @click="act('success')">确认部署成功</button></template><button v-if="row.label==='待发布'" class="dh-btn primary" @click="act('publish')">发布</button><template v-if="row.label==='已发布'"><button class="dh-btn" @click="act('offline')">下线页面</button><button v-if="restore" class="dh-btn primary" @click="act('rollback')">回滚版本</button></template></div></template></AppDialog>
</section></template>
