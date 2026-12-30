<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage, ElMessageBox } from 'element-plus';
import { Icon } from '@packages/icon';
import EmbedCodeDialog from './EmbedCodeDialog.vue';
import WorkspaceHeadingIcon from '../AgentWork/component/workspaceHeadingIcon.vue';
import { strokeIconPaths as icons } from '../AgentWork/strokeIconPaths';
import { workspaceUser } from '../AgentWork/projectWorkspace';
import { useMyHumans } from './access';
import { versionText, now, type Board, type Message, type Design, type DigitalHuman } from './model';
import { palettes } from './branding';
import Experience from './Experience.vue';
import HumanWidget from './HumanWidget.vue';
import CreateWorkspace from './CreateWorkspace.vue';
import bot from '@/assets/imgs/daka-chat-40@2x.png';
import previewAvatar from '@/assets/imgs/daka-chat-75@2x.png';
import './studio.css';
import MetricConfirm from './MetricConfirm.vue';
import PlanMessage from './PlanMessage.vue';
import {generateBoard,reviseBoard} from './reportGenerator';
import { initialStyle } from './pageStyle';
import {reportRequest} from './waybillSkill';
import {retiredTrendCode} from './waybillMetrics';
import {available,parseRequest,planReply,ready,related,reply} from './metricReview';
const {work,store,customer,mine,chat}=useMyHumans(),route=useRoute(),router=useRouter();
const item=computed(()=>mine.value.find(r=>r.id===route.query.edit));
const board=computed(()=>item.value?.draft.boards.find(b=>b.id===focus.value)??item.value?.draft.boards[0]);
function finishPlan(plan: Board, messages: Message[]) {
  if (!item.value || !editable.value) return;
  run(() => store.edit(item.value.id, rec => {
    const index = rec.draft.boards.findIndex(b => b.id === plan.id);
    if (index < 0) throw Error('页面已变更，请重新打开。');
    if (rec.draft.name === rec.draft.boards[index].name) rec.draft.name = plan.name;
    rec.draft.boards[index] = plan;
    rec.messages.push(...messages);
    const response:Message={role:'agent',text:'已更新预览。'};
    rec.messages.push(response);
  }));
  scrollLog();
}
const creating=computed(()=>route.query.create==='1'&&!route.query.edit);
const prompt=ref(''),focus=ref(''),starting=ref(false),companion=ref(true);
const editor=ref<HTMLElement>();
const editorWidth=ref(0);
const ratio=ref(50);
const resizing=ref(false);
const stacked=computed(()=>editorWidth.value>0&&editorWidth.value<=760);
const minRatio=computed(()=>Math.min(50,Math.ceil(34000/(editorWidth.value||760))));
const split=computed(()=>Math.max(minRatio.value,Math.min(100-minRatio.value,ratio.value)));
watch(editor,(el,_,cleanup)=>{
  if(!el)return;
  ratio.value=50;
  const observer=new ResizeObserver(([entry])=>{editorWidth.value=entry.contentRect.width;});
  observer.observe(el);
  cleanup(()=>observer.disconnect());
});
function startResize(event:PointerEvent){
  if(event.button!==0||!event.isPrimary)return;
  (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  resizing.value=true;
}
function moveDivider(event:PointerEvent){
  if(!resizing.value||!editor.value||!event.isPrimary)return;
  const rect=editor.value.getBoundingClientRect();
  ratio.value=Math.max(minRatio.value,Math.min(100-minRatio.value,(event.clientX-rect.left)*100/rect.width));
}
function scrollLog(){nextTick(()=>{if(log.value)log.value.scrollTop=log.value.scrollHeight;});}
const chatPreview=ref(false);
watch([()=>work.currentProjectId,()=>route.fullPath],()=>{chatPreview.value=false;embedDialogId.value='';});
const promptField=ref<HTMLTextAreaElement>();
const busy=ref(false),embedDialogId=ref(''),log=ref<HTMLElement>();
const copyTarget=computed(()=>mine.value.find(r=>r.id===embedDialogId.value&&r.published&&!r.offlineAt));
const editable=computed(()=>item.value?.stage==='草稿');
const messages=computed(()=>item.value?.messages.filter(m=>!/长任务|停止本次生成/.test(m.text))??[]);
const canRecommend=computed(()=>{
  const plan=board.value;
  return !!(editable.value&&plan?.requirements?.every(available)&&related(plan).length);
});
const reviewingSuggestions=ref(false);
function showSuggestions(){reviewingSuggestions.value=true;scrollLog();}
const reviewOnly=computed(()=>item.value?.stage==='待审核');
const canSubmit=computed(()=>!!item.value&&ready(item.value.draft));
const draftPreview=computed(()=>editable.value && !!item.value?.draft.boards.length);
const previewEdition=computed(()=>item.value?.stage==='待审核'?item.value.candidate:item.value?.stage==='已发布'?item.value.published:undefined);
const loading = ref('');
const preview=computed(()=>item.value!.draft);
function openPreview(){
  const record=item.value;
  if(!record||loading.value||(!draftPreview.value&&!previewEdition.value))return;
  const href=router.resolve({name:'human-board-preview',params:{id:record.id},query:{board:focus.value}}).href;
  const child=window.open('about:blank','_blank');
  if(!child)return ElMessage.warning('请允许浏览器打开新窗口后重试');
  try{
    child.opener=null;
    child.location.replace(href);
  }catch{
    child.close();
    ElMessage.error('无法打开预览，请检查浏览器设置后重试');
  }
}
watch([board, editable], ([page, canEdit], _, cleanup) => {
  reviewingSuggestions.value=false;
  loading.value = '';
  if (!page || !canEdit) return;
  if(page.reviewed||(page.intent&&(item.value?.messages.length??0)>2)){scrollLog();return;}
  loading.value = '正在分析页面要求';
  scrollLog();
  const timer = window.setTimeout(() => { loading.value = ''; scrollLog(); }, page.intent?500:1500);
  cleanup(() => window.clearTimeout(timer));
}, { immediate:true });
function run(fn:()=>void){try{fn();}catch(e){ElMessage.error((e as Error).message);}}
function openCreate(){router.push({name:'agent-work-humans',query:{create:'1'}});}
async function copyPageId(id:string){
  try{
    await navigator.clipboard.writeText(id);
    ElMessage.success('页面 ID 已复制');
  }catch{
    ElMessage.warning('复制失败，请选中页面 ID 手动复制');
  }
}
function open(id:string){router.push({name:'agent-work-humans',query:{edit:id}});}
async function create(project:string,name:string,text:string,group:number,template:string){
  if(starting.value)return;
  starting.value=true;
  try {
    const p=work.projects.find(p=>p.id===project);if(!p)throw Error('请选择可用项目。');
    if (!name.trim()) throw Error('请输入应用名称');
    const request=reportRequest(text.trim());
    const b=generateBoard(request,p.id,name,group,template);
    if(!creating.value||!starting.value||!work.projects.some(row=>row.id===p.id))return;
    b.name=name.trim().slice(0,30);
    const design:Design={name:b.name,projectId:p.id,projectName:p.name,company:customer.value.name,logo:'',color:palettes[0]!,sourceUrl:'',
      boards:[b],skills:[{id:'generate-waybill-list-app',name:'生成运单报表与列表'}],total:p.total,risk:p.risk,asOf:now()};
    const response: Message = { role: 'agent', text: reply(b) };
    const r=store.create(workspaceUser(),customer.value.cid,design,text ? [{role:'user',text},response] : [response]);
    await router.replace({name:'agent-work-humans',query:{edit:r.id}});
  }catch(e){ElMessage.error((e as Error).message);}finally{starting.value=false;}
}
watch(()=>[item.value?.id,item.value?.stage].join(':'),()=>{
  prompt.value='';focus.value=item.value?.draft.boards.slice(-1)[0]?.id||'';companion.value=true;
  const r=item.value;
  if(r?.stage==='草稿'&&r.draft.boards.some(b=>b.requirements?.some(m=>retiredTrendCode(m.code)))){
    run(()=>store.edit(r.id,rec=>{
      rec.draft.boards=rec.draft.boards.map(page=>page.requirements?.some(m=>retiredTrendCode(m.code))
        ? {...page,requirements:page.requirements.filter(m=>!retiredTrendCode(m.code))} : page);
    }));
  }
  if(r?.stage==='草稿'&&(!r.draft.boards.length||r.draft.boards.some(b=>!b.requirements || b.reviewed === undefined))){
    run(()=>store.edit(r.id,rec=>{
      const prev=rec.draft.boards[0];
      const b=parseRequest('生成运单列表',rec.draft.projectId);
      b.name=rec.draft.name;
      b.scope={...b.scope,...prev?.scope,...rec.job?.scope};
      if(!rec.draft.boards.length)rec.draft.boards=[b];
      else rec.draft.boards=rec.draft.boards.map((page,i)=>{
        if(page.requirements)return {...page, reviewed: false};
        const replacement=i===0?b:parseRequest('运单列表',rec.draft.projectId);
        if(page.kind!=='waybill'){
          replacement.format='报表';
          replacement.requirements=[];
        }
        return {...replacement,id:page.id,name:page.name};
      });
      delete rec.job;
      rec.messages.push(planReply(rec.draft.boards[0]));
    }));
  }
  scrollLog();
},{immediate:true});
function say(text:string){
  const r=item.value,request=text.trim(),current=board.value;
  const version=r?.updated;
  if(!r||!editable.value||!request||busy.value||loading.value||!current)return;
  busy.value=true;
  reviewingSuggestions.value=false;
  try{
    let next: Board | undefined;
    let response: Message;
    try{
      const change=reportRequest(request);
      const b=reviseBoard(change,r.draft.projectId,current);
      const styled = JSON.stringify(initialStyle(b)) !== JSON.stringify(initialStyle(current));
      const view = (page: Board) => JSON.stringify([
        page.name, page.format, page.scope, page.fields, page.requirements.map(m => m.code), initialStyle(page),
      ]);
      if(view(current)===view(b))throw Error('看板已是当前设置。');
      response={role:'agent',text:styled?'样式修改成功，已更新预览。':'已更新预览。'};
      next=b;
    }catch(e){
      response={role:'agent',text:(e as Error).message};
    }
    if(item.value?.id!==r.id||!editable.value)return;
    if(current.id!==board.value?.id||version!==item.value.updated)throw Error('看板已变更，请重新发送调整要求。');
    store.edit(r.id,rec=>{
      if(next){
        const index=rec.draft.boards.findIndex(b=>b.id===next.id);
        if(index<0)throw Error('页面已变更，请重新打开。');
        if(rec.draft.name===rec.draft.boards[index].name)rec.draft.name=next.name;
        rec.draft.boards[index]=next;
      }
      rec.messages.push({role:'user',text:request},response);
    });
    if(text===prompt.value)prompt.value='';
    scrollLog();
  }catch(e){ElMessage.error((e as Error).message);}finally{busy.value=false;scrollLog();}
}
async function takeOffline(r:DigitalHuman){
  const {id,updated}=r;
  const message='下线后，「'+r.draft.name+'」将从「'+r.draft.projectName+'」的数字人功能菜单移除，配置会保留。'+(r.stage==='待审核'?'本次审核申请也会撤回。':'');
  try{await ElMessageBox.confirm(message,'下线数字人',{confirmButtonText:'确认下线',cancelButtonText:'取消',type:'warning'});}catch{return;}
  run(()=>{store.takeOffline(id,workspaceUser(),customer.value.cid,updated);ElMessage.success('数字人已下线');});
}
</script>
<template>
<div class="dh-page dh-studio">
  <header class="dh-header"><WorkspaceHeadingIcon :svg="icons.bot"/><h1>我的数字人</h1>
    <template v-if="item"><span class="dh-crumb">/</span><strong class="dh-truncate">{{item.draft.name}}</strong></template>
    <template v-else-if="creating"><span class="dh-crumb">/</span><strong>创建数字人功能</strong></template>
    <div class="dh-spacer"></div>
    <template v-if="item">
      <button v-if="!reviewOnly" class="dh-icon" aria-controls="dh-design-pane" :aria-expanded="companion" :title="companion?'收起编排栏':'展开编排栏'" :aria-label="companion?'收起编排栏':'展开编排栏'" @click="companion=!companion"><Icon :svg="icons.panels" :size="16"/></button>
      <button v-if="draftPreview||previewEdition" class="dh-btn" :disabled="!!loading" @click="openPreview"><Icon :svg="icons.eye" :size="15"/>新窗口预览</button>
    </template>
    <button v-if="!item&&!creating" class="dh-btn" @click="router.push({name:'agent-work-embed-management'})"><Icon :svg="icons.settings" :size="15"/>嵌入管理</button>
    <button v-if="!reviewOnly&&item?.published&&!item.offlineAt" class="dh-btn primary" @click="embedDialogId=item.id"><Icon :svg="icons.fileCode" :size="15"/>复制 iframe 嵌入代码</button>
    <button v-if="item||creating" class="dh-btn" @click="router.push({name:'agent-work-humans'})">返回列表</button>
  </header>
  <CreateWorkspace v-if="creating" :projects="work.projects" :current="work.currentProjectId" :pending="starting" @generate="create"/>
  <div v-else-if="!item" class="dh-library">
    <section class="dh-library-chat" aria-labelledby="dh-chat-title">
      <header class="dh-library-head"><h2 id="dh-chat-title">项目聊天</h2><span v-if="chat" class="dh-status">项目内置</span></header>
      <template v-if="chat">
        <div class="dh-chat-identity"><img :src="bot" alt=""/><div><strong>{{chat.name}}</strong><p class="dh-muted">{{chat.projectName}}</p></div></div>
        <div class="dh-chat-actions">
          <button class="dh-btn" :aria-pressed="chatPreview" @click="chatPreview=!chatPreview"><Icon :svg="icons.eye" :size="14"/>{{chatPreview?'结束预览':'预览'}}</button>
          <button class="dh-btn" @click="embedDialogId='project-chat'"><Icon :svg="icons.fileCode" :size="14"/>复制 iframe 嵌入代码</button>
        </div>
      </template>
      <p v-else class="dh-empty">当前没有可用项目</p>
    </section>
    <section class="dh-library-pages" aria-labelledby="dh-pages-title">
      <header class="dh-library-head"><h2 id="dh-pages-title">我的数字人功能 <small>{{mine.length}}</small></h2>
        <button class="dh-btn primary" @click="openCreate()"><Icon :svg="icons.plus" :size="14"/>创建数字人功能</button>
      </header>
      <div v-if="mine.length" class="dh-table-wrap"><table class="dh-table"><thead><tr><th>名称</th><th>页面 ID</th><th>项目</th><th>最新状态</th><th>已发布版本</th><th>操作</th></tr></thead><tbody>
        <tr v-for="r in mine" :key="r.id"><td><strong>{{r.draft.name}}</strong><small v-if="r.stage==='草稿'&&!ready(r.draft)">待确认</small></td><td>
          <span class="select-all">{{r.id}}</span>
          <button class="dh-link" title="复制页面 ID" aria-label="复制页面 ID" @click="copyPageId(r.id)">复制</button>
        </td><td>{{r.draft.projectName}}</td><td><span class="dh-status" :data-state="r.stage">{{r.stage}}</span><small v-if="r.stage==='待审核'">{{versionText(r.candidate?.version)}}</small></td><td>{{versionText(r.published?.version)}}</td><td>
          <button class="dh-link" @click="open(r.id)">{{r.stage==='草稿'?'编辑':r.stage==='待审核'||r.stage==='已发布'?'预览':'打开'}}</button>
          <button v-if="r.published&&!r.offlineAt" class="dh-link" title="复制 iframe 嵌入代码" @click="embedDialogId=r.id">嵌入代码</button>
          <button v-if="r.published&&!r.offlineAt" class="dh-link" @click="takeOffline(r)">下线</button>
        </td></tr>
      </tbody></table></div>
      <section v-else class="dh-first" aria-labelledby="dh-first-title">
        <Icon :svg="icons.panels" :size="28"/>
        <h3 id="dh-first-title">创建项目的第一个数字人功能</h3>
        <p>例如“查看当前高风险运单数”。生成看板后可继续调整或提交审核。</p>
        <button class="dh-btn primary" @click="openCreate()">创建第一个数字人功能</button>
      </section>
    </section>
    <HumanWidget v-if="chatPreview && chat" :key="chat.projectId" :design="chat" :launcher-avatar="previewAvatar"/>
  </div>
  <section v-else-if="reviewOnly" class="dh-canvas" style="flex:1" aria-label="送审应用预览">
    <Experience v-if="item.candidate" :key="item.candidate.at" v-model:selected-board="focus"
      :design="item.candidate.design" notice="应用审核中，仅供预览"/>
    <p v-else class="dh-empty">暂时无法读取送审版本，请返回列表后重试。</p>
  </section>
  <template v-else>
    <div ref="editor" class="dh-editor" :class="{'dh-expanded':!companion,'dh-stacked':stacked,'dh-resizing':resizing}" :style="{'--split':split+'%'}">
      <div v-show="companion" id="dh-design-pane" class="dh-design">
        <div class="dh-section-head"><div><h2>页面编排</h2><small>{{item.draft.projectName}}</small></div><span class="dh-status" :data-state="item.stage">{{item.stage}}</span></div>
        <p v-if="item.feedback" class="dh-notice">审核意见：{{item.feedback}}</p>
        <div ref="log" class="dh-design-log">
          <div v-if="!item.messages.length" class="dh-start"><Icon :svg="icons.panels" :size="26"/><h3>{{item.draft.boards.length?'还想怎样调整页面？':'想让数字人展示什么？'}}</h3>
          </div>
          <template v-for="(m,i) in messages" :key="i">
            <PlanMessage v-if="m.plan" :text="m.text" :rows="m.plan.rows"/>
            <p v-else class="dh-bubble" :class="{mine:m.role==='user'}">{{m.text}}</p>
          </template>
          <button v-if="!loading && !busy && canRecommend&&!reviewingSuggestions" type="button" class="dh-related" @click="showSuggestions">查看其他推荐指标</button>
          <div v-if="loading" class="dh-progress"  role="status">{{loading}}<b/><b/><b/></div>
          <MetricConfirm v-if="board?.requirements && editable && !loading && !busy" v-model:reviewing-suggestions="reviewingSuggestions" :key="board.id" :board="board" :editable="editable" @finish="finishPlan"/>
        </div>
        <div v-if="editable" class="dh-design-compose">
          <textarea ref="promptField" v-model="prompt" rows="2" maxlength="800" aria-label="页面调整要求" :readonly="busy" placeholder="例如：增加车辆运输总时长，去掉平均每单运输时长" @keydown.enter.exact="!$event.isComposing && ($event.preventDefault(),say(prompt))"/>
          <div><span>{{item.draft.boards.find(b=>b.id===focus)?.name||'页面编排'}}</span><button class="dh-send" :disabled="!prompt.trim()||busy||!!loading" aria-label="发送调整要求" @click="say(prompt)"><Icon :svg="icons.arrowUp"/></button></div>
        </div>
        <footer class="dh-editor-foot">
          <small v-if="editable" role="status">{{!canSubmit?'请选择可用的运单指标':'可提交审核'}}</small>
          <button v-if="editable" class="dh-btn" :disabled="busy||!!loading" @click="run(()=>{store.edit(item!.id,()=>{});ElMessage.success('草稿已保存')})">保存</button>
          <button v-if="editable" class="dh-btn primary" :disabled="busy||!!loading||!canSubmit" @click="run(()=>store.submit(item!.id))"><Icon :svg="icons.check" :size="14"/>提交审核</button>
          <button v-if="!editable && item.stage!=='待审核'" class="dh-btn" @click="run(()=>store.revise(item!.id))">继续修改</button>
          <button v-if="item.published&&!item.offlineAt" class="dh-btn" @click="takeOffline(item)">下线</button>
        </footer>
      </div>
      <div v-if="companion&&!stacked" class="dh-divider" role="separator" tabindex="0" aria-orientation="vertical"
        aria-label="调整编排与预览宽度" aria-controls="dh-design-pane" title="左右拖动调整宽度，双击恢复等宽"
        :aria-valuenow="Math.round(split)" :aria-valuemin="minRatio" :aria-valuemax="100-minRatio"
        @pointerdown="startResize" @pointermove="moveDivider" @lostpointercapture="resizing=false"
        @dblclick="ratio=50" @keydown.enter.prevent="ratio=50"
        @keydown.left.prevent="ratio=Math.max(minRatio,split-5)" @keydown.right.prevent="ratio=Math.min(100-minRatio,split+5)"/>
      <section class="dh-canvas" :aria-label="editable?'草稿预览':previewEdition?'页面预览':'页面方案'">
        <div v-if="loading" class="dh-analyzing" role="status" aria-live="polite"><img :src="previewAvatar" alt=""/><div class="dh-progress">{{loading}}<b/><b/><b/></div></div>
        <Experience v-if="draftPreview" v-show="!loading" :key="item.id" v-model:selected-board="focus" :design="preview"/>
        <Experience v-else-if="previewEdition" :key="previewEdition.at" v-model:selected-board="focus" :design="previewEdition.design"/>
        <div v-else-if="!loading" class="dh-plan">
          <h2>{{item.draft.name}}</h2>
          <p class="dh-muted">{{item.draft.projectName}} · {{item.draft.boards.length}} 个页面</p>
          <p v-if="!item.draft.boards.length" class="dh-empty">尚未配置页面，请在编排对话中描述需求。</p>
          <dl v-else><template v-for="b in item.draft.boards" :key="b.id"><dt>{{b.name}}</dt><dd>当前运单 · 按{{b.group}}分组 · {{b.chart==='趋势图'?'条形图':b.chart}}{{b.searchable?' · 可搜索':''}}{{b.downloadable?' · 可导出':''}}</dd></template></dl>
        </div>
      </section>
    </div>
  </template>
  <EmbedCodeDialog v-if="embedDialogId" :resource="embedDialogId" :project-id="copyTarget?.draft.projectId||work.currentProjectId" @close="embedDialogId=''"/>
</div>
</template>
