<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage, ElMessageBox } from 'element-plus';
import { Icon } from '@packages/icon';
import AppDialog from '@/components/AppDialog.vue';
import WorkspaceHeadingIcon from '../AgentWork/component/workspaceHeadingIcon.vue';
import { strokeIconPaths as icons } from '../AgentWork/strokeIconPaths';
import { workspaceUser } from '../AgentWork/projectWorkspace';
import { useMyHumans } from './access';
import { interpret, menuEdition, now, templates, timeLabel, type Design, type DigitalHuman } from './model';
import { palettes, readHostTheme } from './branding';
import { chatSnippet, embedSnippet } from './embed';
import Experience from './Experience.vue';
import HumanWidget from './HumanWidget.vue';
import CreateWorkspace from './CreateWorkspace.vue';
import bot from '@/assets/imgs/digital-dispatcher.webp';
import './studio.css';
const {work,store,customer,mine,chat}=useMyHumans(),route=useRoute(),router=useRouter();
const item=computed(()=>mine.value.find(r=>r.id===route.query.edit));
const creating=computed(()=>route.query.create==='1'&&!route.query.edit);
const prompt=ref(''),focus=ref(''),starting=ref(false),companion=ref(true),generatingId=ref('');
const generating=computed(()=>!!item.value&&generatingId.value===item.value.id);
const chatPreview=ref(false);
watch([()=>work.currentProjectId,()=>route.fullPath],()=>{chatPreview.value=false;embedDialogId.value='';});
let generationTimer:ReturnType<typeof setTimeout>|undefined;
function showGeneration(id:string){
  clearTimeout(generationTimer);generatingId.value=id;
  generationTimer=setTimeout(()=>{generatingId.value='';},1800);
}
onBeforeUnmount(()=>clearTimeout(generationTimer));
const promptField=ref<HTMLTextAreaElement>();
const busy=ref(false),embedDialogId=ref(''),log=ref<HTMLElement>();
const copyTarget=computed(()=>mine.value.find(r=>r.id===embedDialogId.value&&r.published&&!r.offlineAt));
const copyChat=computed(()=>embedDialogId.value==='project-chat'&&chat.value);
const code=computed(()=>copyChat.value?chatSnippet(router,customer.value.cid,copyChat.value):copyTarget.value?embedSnippet(router,copyTarget.value):'');
const codeField=ref<HTMLTextAreaElement>();
const editable=computed(()=>item.value?.stage==='待提交');
const previewEdition=computed(()=>item.value?.stage==='已提交'?item.value.candidate:item.value?.stage==='已发布'?item.value.published:undefined);
function run(fn:()=>void){try{fn();}catch(e){ElMessage.error((e as Error).message);}}
function openCreate(){router.push({name:'agent-work-humans',query:{create:'1'}});}
function suggest(templateName:string){
  prompt.value='添加'+templateName+'，按线路展示近 7 天的数据。';
  nextTick(()=>promptField.value?.focus());
}
function open(id:string){router.push({name:'agent-work-humans',query:{edit:id}});}
async function create(project:string,name:string,text:string){
  if(starting.value)return;
  starting.value=true;
  try {
    const p=work.projects.find(p=>p.id===project);if(!p)throw Error('请选择可用项目。');
    const result=interpret([],text,'');
    const design:Design={name:(name||result.boards[0]?.name||p.name+'页面').slice(0,30),projectId:p.id,projectName:p.name,company:customer.value.name,logo:'',color:palettes[0]!,sourceUrl:'',
      boards:result.boards,skills:[],
      total:p.total,risk:p.risk,asOf:now()};
    const appearance=await requestedStyle(text,design);
    Object.assign(design,appearance.patch);
    if(!creating.value)return;
    const r=store.create(workspaceUser(),customer.value.cid,design,[{role:'user',text},{role:'agent',text:[result.reply,appearance.reply].filter(Boolean).join('\n')}]);
    showGeneration(r.id);
    await router.replace({name:'agent-work-humans',query:{edit:r.id}});
  }catch(e){ElMessage.error((e as Error).message);}finally{starting.value=false;}
}
watch(()=>item.value?.id,()=>{
  prompt.value='';focus.value=item.value?.draft.boards.at(-1)?.id||'';companion.value=true;
},{immediate:true});
async function requestedStyle(text:string,design:Design){
  const patch:Partial<Design>={};
  if(/主题|配色|风格|紧凑|宽松/.test(text)){
    const url=text.match(/https?:\/\/[^\s，。；]+/)?.[0];
    if(url && /复刻|适配|参照/.test(text)){
      const theme=await readHostTheme(url);
      Object.assign(patch,{color:theme.color,sourceUrl:theme.url,radius:theme.radius,compact:theme.compact});
    }else{
      const color=text.match(/#[\da-f]{6}\b/i)?.[0]||(/蓝色/.test(text)?palettes[1]:/绿色/.test(text)?palettes[0]:undefined);
      if(color)Object.assign(patch,{color,sourceUrl:''});
      if(/紧凑|宽松/.test(text))patch.compact=text.includes('紧凑');
    }
  }
  return {patch,reply:Object.keys(patch).length?'已更新「'+design.name+'」的页面样式。':''};
}
async function say(text:string){
  const r=item.value,request=text.trim();if(!r||!editable.value||!request||generating.value||busy.value)return;
  busy.value=true;
  try{
    const appearance=await requestedStyle(request,r.draft);
    if(item.value?.id!==r.id)return;
    store.edit(r.id,rec=>{
      const a=interpret(rec.draft.boards,request,focus.value);rec.draft.boards=a.boards;focus.value=a.focus;
      Object.assign(rec.draft,appearance.patch);
      rec.messages.push({role:'user',text:request},{role:'agent',text:[a.changed||!appearance.reply?a.reply:'',appearance.reply].filter(Boolean).join('\n')});
    });
    prompt.value='';showGeneration(r.id);nextTick(()=>{if(log.value)log.value.scrollTop=log.value.scrollHeight;});
  }catch(e){ElMessage.error((e as Error).message);}finally{busy.value=false;}
}
async function takeOffline(r:DigitalHuman){
  const {id,updated}=r;
  const message='下线后，「'+r.draft.name+'」将从「'+r.draft.projectName+'」的数字人功能菜单移除，配置会保留。'+(r.stage==='已提交'?'本次审核申请也会撤回。':'');
  try{await ElMessageBox.confirm(message,'下线数字人',{confirmButtonText:'确认下线',cancelButtonText:'取消',type:'warning'});}catch{return;}
  run(()=>{store.takeOffline(id,workspaceUser(),customer.value.cid,updated);ElMessage.success('数字人已下线');});
}
async function deleteOffline(r:DigitalHuman){
  const {id,updated}=r;
  try{await ElMessageBox.confirm('「'+r.draft.name+'」的页面、编排对话和版本记录将被永久删除。','删除已下线的数字人',{confirmButtonText:'确认删除',cancelButtonText:'取消',type:'warning',autofocus:false});}catch{return;}
  run(()=>{store.deleteOffline(id,workspaceUser(),customer.value.cid,updated);ElMessage.success('数字人已删除');});
}
async function copyEmbed(){
  if(!code.value)return;
  try{
    await navigator.clipboard.writeText(code.value);
    ElMessage.success('iframe 嵌入代码已复制');
  }catch{
    codeField.value?.focus();codeField.value?.select();
    ElMessage.info('浏览器未允许自动复制，请手动复制已选中的代码。');
  }
}
</script>
<template>
<div class="dh-page">
  <header class="dh-header"><WorkspaceHeadingIcon :svg="icons.bot"/><h1>我的数字人</h1>
    <template v-if="item"><span class="dh-crumb">/</span><strong class="dh-truncate">{{item.draft.name}}</strong></template>
    <template v-else-if="creating"><span class="dh-crumb">/</span><strong>创建数字人功能</strong></template>
    <div class="dh-spacer"></div>
    <button v-if="item?.stage==='已发布'" class="dh-btn primary" @click="embedDialogId=item.id"><Icon :svg="icons.fileCode" :size="15"/>复制 iframe 嵌入代码</button>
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
      <div v-if="mine.length" class="dh-table-wrap"><table class="dh-table"><thead><tr><th>名称</th><th>系统接入</th><th>项目</th><th>状态</th><th>更新时间</th><th>操作</th></tr></thead><tbody>
        <tr v-for="r in mine" :key="r.id"><td><strong>{{r.draft.name}}</strong></td><td><button v-if="r.stage==='已发布'" class="dh-btn" @click="embedDialogId=r.id"><Icon :svg="icons.fileCode" :size="15"/>复制 iframe 嵌入代码</button><span v-else>—</span></td><td>{{r.draft.projectName}}</td><td><span class="dh-status" :data-state="r.stage">{{r.stage}}</span></td><td>{{timeLabel(r.updated)}}</td><td>
          <button class="dh-link" @click="open(r.id)">{{r.stage==='待提交'?'编辑':r.stage==='已提交'||r.stage==='已发布'?'预览':'打开'}}</button>
          <button v-if="r.stage!=='待提交'&&menuEdition(r,workspaceUser())" class="dh-link" @click="takeOffline(r)">下线</button>
          <button v-if="r.stage==='已下线'" class="dh-link dh-delete" @click="deleteOffline(r)"><Icon :svg="icons.trash" :size="13"/>删除</button>
        </td></tr>
      </tbody></table></div>
      <section v-else class="dh-first" aria-labelledby="dh-first-title">
        <Icon :svg="icons.panels" :size="28"/>
        <h3 id="dh-first-title">创建项目的第一个数字人功能</h3>
        <p>用自己的话描述想看的内容，例如“按承运商统计本月到货准时率”。提交后即可在项目中预览，发布后可嵌入企业系统。</p>
        <button class="dh-btn primary" @click="openCreate()">创建第一个数字人功能</button>
      </section>
    </section>
    <HumanWidget v-if="chatPreview && chat" :key="chat.projectId" :design="chat"/>
  </div>
  <template v-else>
    <div class="dh-work-tools">
      <button class="dh-btn" aria-controls="dh-design-pane" :aria-expanded="companion" :title="companion?'收起编排栏':'展开编排栏'" @click="companion=!companion"><Icon :svg="icons.messages" :size="15"/>{{companion?'收起编排栏':'展开编排栏'}}</button>
      <div class="dh-spacer"></div>
      <span class="dh-muted">{{editable?'编排方案':previewEdition?'页面预览':'版本信息'}}</span>
    </div>
    <div class="dh-editor" :class="{'dh-expanded':!companion}">
      <div v-show="companion" id="dh-design-pane" class="dh-design">
        <div class="dh-section-head"><div><h2>页面编排</h2><small>{{item.draft.projectName}} · {{item.draft.company}}</small></div><span class="dh-status" :data-state="item.stage">{{item.stage}}</span></div>
        <p v-if="item.feedback" class="dh-notice">审核意见：{{item.feedback}}</p>
        <div ref="log" class="dh-design-log">
          <div v-if="!item.messages.length" class="dh-start"><Icon :svg="icons.panels" :size="26"/><h3>{{item.draft.boards.length?'还想怎样调整页面？':'想让数字人展示什么？'}}</h3>
          </div>
          <p v-for="(m,i) in item.messages" :key="i" class="dh-bubble" :class="{mine:m.role==='user'}">{{m.text}}</p>
        </div>
        <div v-if="editable && !prompt.trim()" class="dh-chips" role="group" aria-label="看板模板">
          <button v-for="t in templates" :key="t.kind" type="button" :title="t.description" @click="suggest(t.name)"><Icon :svg="icons[t.icon]" :size="14" :style="{color:t.color}"/>{{t.name}}</button>
        </div>
        <div v-if="editable" class="dh-design-compose">
          <textarea ref="promptField" v-model="prompt" rows="2" maxlength="800" aria-label="页面调整要求" placeholder="例如：添加到货准时看板，按承运商展示近 30 天的数据" @keydown.enter.exact="!$event.isComposing && ($event.preventDefault(),say(prompt))"/>
          <div><span>{{item.draft.boards.find(b=>b.id===focus)?.name||'页面编排'}}</span><button class="dh-send" :disabled="!prompt.trim()||generating||busy" aria-label="发送调整要求" @click="say(prompt)"><Icon :svg="icons.arrowUp"/></button></div>
        </div>
        <footer class="dh-editor-foot">
          <button v-if="editable" class="dh-btn primary" :disabled="busy||generating||!item.draft.boards.length" @click="run(()=>store.submit(item!.id))"><Icon :svg="icons.check" :size="14"/>提交审核</button>
          <button v-if="!editable && item.stage!=='已提交'" class="dh-btn" @click="run(()=>store.revise(item!.id))">继续修改</button>
          <button v-if="!editable&&menuEdition(item,workspaceUser())" class="dh-btn" @click="takeOffline(item)">下线</button>
        </footer>
      </div>
      <section class="dh-canvas" :aria-label="previewEdition?'页面预览':'页面方案'">
        <Experience v-if="previewEdition" :key="previewEdition.at" :design="previewEdition.design" :notice="item.stage==='已提交'?'页面尚未发布，当前为预览体验。':undefined"/>
        <div v-else class="dh-plan">
          <h2>{{item.draft.name}}</h2>
          <p class="dh-muted">{{item.draft.projectName}} · {{item.draft.boards.length}} 个页面</p>
          <p v-if="generating" class="dh-render-status" role="status"><Icon :svg="icons.refresh" :size="14"/>正在整理页面方案…</p>
          <p v-if="!item.draft.boards.length" class="dh-empty">尚未配置页面，请在编排对话中描述需求。</p>
          <dl v-else><template v-for="b in item.draft.boards" :key="b.id"><dt>{{b.name}}</dt><dd>近 {{b.days}} 天 · 按{{b.group}}分组 · {{b.chart}}{{b.searchable?' · 可搜索':''}}{{b.downloadable?' · 可导出':''}}</dd></template></dl>
        </div>
      </section>
    </div>
  </template>
  <AppDialog :model-value="!!code" title="iframe 嵌入代码" width="640px" @update:model-value="embedDialogId=''">
    <p class="dh-muted">{{copyChat?copyChat.name:copyTarget?.draft.name}} · {{copyChat?copyChat.projectName:copyTarget?.draft.projectName}}</p>
    <textarea ref="codeField" class="dh-code" readonly spellcheck="false" :value="code" aria-label="iframe 嵌入代码"/>
    <template #footer><div class="dh-dialog-actions"><button class="dh-btn" @click="embedDialogId=''">关闭</button><button class="dh-btn primary" @click="copyEmbed">复制</button></div></template>
  </AppDialog>
</div>
</template>
