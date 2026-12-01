<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage, ElMessageBox } from 'element-plus';
import { Icon } from '@packages/icon';
import AppDialog from '@/components/AppDialog.vue';
import WorkspaceHeadingIcon from '../AgentWork/component/workspaceHeadingIcon.vue';
import { strokeIconPaths as icons } from '../AgentWork/strokeIconPaths';
import { useProjectSkills } from '../AgentWork/projectSkillCatalog';
import { workspaceUser } from '../AgentWork/projectWorkspace';
import { useMyHumans } from './access';
import { interpret, menuEdition, now, templates, timeLabel, type Design, type DigitalHuman } from './model';
import { logoFile, palettes, readHostTheme } from './branding';
import { embedSnippet } from './embed';
import Experience from './Experience.vue';
import BoardPanel from './BoardPanel.vue';
import HumanWidget from './HumanWidget.vue';
import CreateWorkspace from './CreateWorkspace.vue';
import bot from '@/assets/imgs/digital-dispatcher.webp';
import './studio.css';
const {work,store,customer,mine}=useMyHumans(),skills=useProjectSkills(),route=useRoute(),router=useRouter();
const item=computed(()=>mine.value.find(r=>r.id===route.query.edit));
const creating=computed(()=>route.query.create==='1'&&!route.query.edit);
const prompt=ref(''),focus=ref(''),starting=ref(false),companion=ref(true),settings=ref(false),generatingId=ref('');
const generating=computed(()=>!!item.value&&generatingId.value===item.value.id);
const board=computed(()=>item.value?.draft.boards.find(b=>b.id===focus.value));
let generationTimer:ReturnType<typeof setTimeout>|undefined;
const brandPanel=ref<HTMLElement>();
const brandInteracted=ref(false);
function showGeneration(id:string){
  clearTimeout(generationTimer);generatingId.value=id;settings.value=true;brandInteracted.value=false;
  generationTimer=setTimeout(()=>{
    generatingId.value='';
    if(item.value?.id===id && item.value.draft.boards.length && !brandInteracted.value && !brandPanel.value?.contains(document.activeElement))settings.value=false;
  },2400);
}
onBeforeUnmount(()=>clearTimeout(generationTimer));
const promptField=ref<HTMLTextAreaElement>();
const styleMode=ref('palette'),url=ref(''),busy=ref(false),error=ref(''),preview=ref(false),embedDialogId=ref(''),log=ref<HTMLElement>();
const copyTarget=computed(()=>mine.value.find(r=>r.id===embedDialogId.value));
const code=computed(()=>copyTarget.value?embedSnippet(router,copyTarget.value):'');
const codeField=ref<HTMLTextAreaElement>();
const portalUrl=new URL(import.meta.env.BASE_URL+'integrations/transport-portal.html',location.origin).href;
const editable=computed(()=>item.value?.stage==='草稿');
const previewEdition=computed(()=>item.value?.candidate || item.value?.published);
const previewNotice=computed(()=>item.value?.offlineAt?'当前为管理预览，数字人尚未重新上线。':item.value?.stage==='已发布'?'':'当前为预览体验，页面尚未审核发布。');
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
    const design:Design={name:(name||result.boards[0]?.name||p.name+'助手').slice(0,30),projectId:p.id,projectName:p.name,company:customer.value.name,logo:'',color:palettes[0]!,sourceUrl:'',
      boards:result.boards,skills:skills.value.filter(s=>p.skillIds?.includes(s.id)).map(({id,name})=>({id,name})),
      total:p.total,risk:p.risk,asOf:now()};
    const r=store.create(workspaceUser(),customer.value.cid,design,text?[{role:'user',text},{role:'agent',text:result.reply}]:[]);
    showGeneration(r.id);
    await router.replace({name:'agent-work-humans',query:{edit:r.id}});
  }catch(e){ElMessage.error((e as Error).message);}finally{starting.value=false;}
}
watch(()=>item.value?.id,()=>{
  prompt.value='';focus.value=item.value?.draft.boards.at(-1)?.id||'';url.value=item.value?.draft.sourceUrl||'';
  styleMode.value=url.value?'url':'palette';error.value='';preview.value=false;companion.value=true;
  settings.value=generating.value||!!(editable.value&&!focus.value);
},{immediate:true});
function say(text:string){
  const r=item.value;if(!r||!text.trim()||generating.value)return;
  run(()=>{store.edit(r.id,rec=>{
    const a=interpret(rec.draft.boards,text.trim(),focus.value);rec.draft.boards=a.boards;focus.value=a.focus;
    rec.messages.push({role:'user',text:text.trim()},{role:'agent',text:a.reply});
  });showGeneration(r.id);prompt.value='';nextTick(()=>{if(log.value)log.value.scrollTop=log.value.scrollHeight;});});
}
function modify(fn:(d:Design)=>void){const r=item.value;if(r)run(()=>store.edit(r.id,row=>fn(row.draft)));}
async function adapt(){
  if(!item.value||busy.value)return;
  const id=item.value.id;error.value='';busy.value=true;
  try{const theme=await readHostTheme(url.value);if(item.value?.id===id){modify(d=>{d.color=theme.color;d.sourceUrl=theme.url;d.radius=theme.radius;d.compact=theme.compact;});ElMessage.success('已适配网页主题色、圆角与间距');}}
  catch(e){if(item.value?.id===id)error.value=(e as Error).message;}finally{busy.value=false;}
}
async function upload(e:Event){
  const el=e.target as HTMLInputElement,file=el.files?.[0],id=item.value?.id;el.value='';if(!file)return;
  try{const logo=await logoFile(file);if(item.value?.id===id)modify(d=>{d.logo=logo;});}catch(e){ElMessage.error((e as Error).message);}
}
function confirm(){if(item.value)run(()=>{store.confirm(item.value!.id);preview.value=true;});}
async function takeOffline(r:DigitalHuman){
  const {id,updated}=r;
  const message='下线后，「'+r.draft.name+'」将从「'+r.draft.projectName+'」的数字人功能菜单移除，配置会保留。'+(r.stage==='待审核'?'本次审核申请也会撤回。':'');
  try{await ElMessageBox.confirm(message,'下线数字人',{confirmButtonText:'确认下线',cancelButtonText:'取消',type:'warning'});}catch{return;}
  run(()=>{store.takeOffline(id,workspaceUser(),customer.value.cid,updated);ElMessage.success('数字人已下线');});
}
async function deleteOffline(r:DigitalHuman){
  const {id,updated}=r;
  try{await ElMessageBox.confirm('「'+r.draft.name+'」的页面、编排对话和版本记录将被永久删除。','删除已下线的数字人',{confirmButtonText:'确认删除',cancelButtonText:'取消',type:'warning',autofocus:false});}catch{return;}
  run(()=>{store.deleteOffline(id,workspaceUser(),customer.value.cid,updated);ElMessage.success('数字人已删除');});
}
async function copyEmbed(){
  const r=copyTarget.value;
  if(!r)return;
  try{
    await navigator.clipboard.writeText(code.value);
    ElMessage.success(r.published&&!r.offlineAt?'iframe 嵌入代码已复制':'嵌入地址已复制；发布后请复制正式版本代码。');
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
    <template v-else-if="creating"><span class="dh-crumb">/</span><strong>创建数字人</strong></template>
    <div class="dh-spacer"></div>
    <button v-if="item" class="dh-btn primary" @click="embedDialogId=item.id"><Icon :svg="icons.fileCode" :size="15"/>复制 iframe 嵌入代码</button>
    <button v-if="item||creating" class="dh-btn" @click="router.push({name:'agent-work-humans'})">返回列表</button>
    <button v-else class="dh-btn primary" @click="openCreate()"><Icon :svg="icons.plus" :size="14"/>创建数字人</button>
  </header>
  <CreateWorkspace v-if="creating" :projects="work.projects" :current="work.currentProjectId" :pending="starting" @generate="create"/>
  <div v-else-if="!item" class="dh-library">
    <h2 class="dh-subhead">已创建的数字人 <small>{{mine.length}}</small></h2>
    <div v-if="mine.length" class="dh-table-wrap"><table class="dh-table"><thead><tr><th>数字人名称</th><th>系统接入</th><th>项目</th><th>状态</th><th>更新时间</th><th>操作</th></tr></thead><tbody>
      <tr v-for="r in mine" :key="r.id"><td><strong>{{r.draft.name}}</strong></td><td><button class="dh-btn" @click="embedDialogId=r.id"><Icon :svg="icons.fileCode" :size="15"/>复制 iframe 嵌入代码</button></td><td>{{r.draft.projectName}}</td><td><span class="dh-status" :data-state="r.stage">{{r.stage}}</span></td><td>{{timeLabel(r.updated)}}</td><td>
        <button class="dh-link" @click="open(r.id)">打开</button>
        <button v-if="menuEdition(r,workspaceUser())" class="dh-link" @click="takeOffline(r)">下线</button>
        <button v-if="r.stage==='已下线'" class="dh-link dh-delete" @click="deleteOffline(r)"><Icon :svg="icons.trash" :size="13"/>删除</button>
      </td></tr>
    </tbody></table></div>
    <section v-else class="dh-first" aria-labelledby="dh-first-title">
      <img :src="bot" alt=""/>
      <h3 id="dh-first-title">给项目配一个物流助手</h3>
      <p>选一个项目，用自己的话描述需求，例如“按承运商统计本月到货准时率”。审核发布后，可将数字人嵌入企业现有系统，让同事直接提问、查看看板。</p>
      <button class="dh-btn primary" @click="openCreate()">创建第一个数字人</button>
    </section>
  </div>
  <template v-else>
    <div class="dh-work-tools">
      <button class="dh-btn" aria-controls="dh-design-pane" :aria-expanded="companion" :title="companion?'收起编排栏':'展开编排栏'" @click="companion=!companion"><Icon :svg="icons.messages" :size="15"/>{{companion?'收起编排栏':'展开编排栏'}}</button>
      <div class="dh-spacer"></div>
      <label class="dh-preview-choice"><Icon :svg="icons.eye" :size="15"/><select v-model="focus" aria-label="预览页面"><option value="">数字人对话</option><option v-for="b in item.draft.boards" :key="b.id" :value="b.id">{{b.name}}</option></select></label>
      <button class="dh-btn" :aria-expanded="settings" aria-controls="dh-branding" @click="brandInteracted=true;settings=!settings"><Icon :svg="icons.settings" :size="15"/>品牌与样式</button>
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
          <div><span>{{focus ? '当前页面：'+(board?.name||'未选择') : '基础对话入口'}}</span><button class="dh-send" :disabled="!prompt.trim()||generating" aria-label="发送调整要求" @click="say(prompt)"><Icon :svg="icons.arrowUp"/></button></div>
        </div>
        <footer class="dh-editor-foot">
          <button v-if="editable" class="dh-btn primary" :disabled="busy||generating" @click="confirm"><Icon :svg="icons.check" :size="14"/>确认方案并预览</button>
          <button v-if="!editable && item.stage!=='待审核'" class="dh-btn" @click="run(()=>store.revise(item!.id))">继续修改</button>
          <button v-if="!editable && previewEdition" class="dh-btn" @click="preview=true"><Icon :svg="icons.eye" :size="14"/>体验预览</button>
          <button v-if="item.stage==='待提交'" class="dh-btn primary" @click="run(()=>store.submit(item!.id))">提交审核</button>
          <button v-if="menuEdition(item,workspaceUser())" class="dh-btn" @click="takeOffline(item)">下线</button>
        </footer>
      </div>
      <section class="dh-canvas" aria-label="页面预览" :style="{'--dh-accent':item.draft.color}">
        <div v-if="generating" class="dh-render-status" role="status"><Icon :svg="icons.refresh" :size="14"/>正在生成页面…</div>
        <template v-else>
          <div v-if="board" class="dh-board-preview"><BoardPanel :board="board" :design="item.draft"/></div>
          <Experience v-else :design="item.draft"/>
          <HumanWidget v-if="board" :design="item.draft"/>
        </template>
        <aside v-if="settings" id="dh-branding" ref="brandPanel" class="dh-settings" aria-label="品牌与样式" @pointerdown="brandInteracted=true" @focusin="brandInteracted=true" @keydown.esc="settings=false">
        <header><h2>品牌与样式</h2><button class="dh-icon" aria-label="关闭品牌与样式" @click="settings=false"><Icon :svg="icons.x" :size="16"/></button></header>
        <fieldset :disabled="!editable||busy">
          <label>企业标识<span class="dh-logo-field"><img v-if="item.draft.logo" :src="item.draft.logo" alt="企业标识"/><b v-else>{{item.draft.company.slice(0,2)}}</b><span class="dh-btn dh-upload"><Icon :svg="icons.upload" :size="14"/>{{item.draft.logo?'更换 Logo':'上传 Logo'}}<input type="file" aria-label="上传企业标识" accept="image/png,image/jpeg,image/webp" @change="upload"/></span></span></label>
          <label>适配方式<select v-model="styleMode"><option value="palette">选择主题色</option><option value="url">复刻系统风格</option></select></label>
          <template v-if="styleMode==='url'"><label>目标系统地址<input v-model="url" type="url" placeholder="https://"/></label><div><button class="dh-btn" :disabled="busy||!url.trim()" @click="adapt">{{busy?'读取中…':'读取网页主题'}}</button><button class="dh-link" @click="url=portalUrl;adapt()">使用运输门户风格</button></div><p v-if="error" role="alert" class="dh-error">{{error}}</p></template>
          <div class="dh-swatches"><button v-for="color in palettes" :key="color" :style="{background:color}" :aria-label="'选择颜色 '+color" :aria-pressed="item.draft.color===color" @click="modify(d=>{d.color=color;d.sourceUrl='';})"><Icon v-if="item.draft.color===color" :svg="icons.check" :size="14"/></button><input type="color" aria-label="自定义主题色" :value="item.draft.color" @input="modify(d=>{d.color=($event.target as HTMLInputElement).value;d.sourceUrl='';})"/></div>
        </fieldset>
        <p class="dh-muted dh-brand-scope">{{item.draft.projectName}} · {{item.draft.skills.length}} 项可召唤技能</p>
        </aside>
      </section>
    </div>
  </template>
  <AppDialog v-if="item && previewEdition" v-model="preview" title="数字人预览" width="840px">
    <Experience :design="previewEdition.design" :notice="previewNotice"/>
    <template #footer><div class="dh-dialog-actions"><button class="dh-btn" @click="preview=false">关闭预览</button><button v-if="item.stage==='待提交'" class="dh-btn primary" @click="run(()=>{store.submit(item!.id);preview=false;})">提交审核</button></div></template>
  </AppDialog>
  <AppDialog :model-value="!!copyTarget" title="iframe 嵌入代码" width="640px" @update:model-value="embedDialogId=''">
    <p class="dh-muted">{{copyTarget?.draft.name}} · {{copyTarget?.draft.projectName}}</p>
    <textarea ref="codeField" class="dh-code" readonly spellcheck="false" :value="code" aria-label="iframe 嵌入代码"/>
    <template #footer><div class="dh-dialog-actions"><button class="dh-btn" @click="embedDialogId=''">关闭</button><button class="dh-btn primary" @click="copyEmbed">复制</button></div></template>
  </AppDialog>
</div>
</template>
