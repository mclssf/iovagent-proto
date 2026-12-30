<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage, ElMessageBox } from 'element-plus';
import { Icon } from '@packages/icon';
import AppDialog from '@/components/AppDialog.vue';
import ReviewMarker from '@/views/PrototypeReview/ReviewMarker.vue';
import PageIdentifier from './PageIdentifier.vue';
import { chatPageId, rememberProjectChats } from '@/pinia/embedSystems';
import { workspaceUser } from '@/pinia/digitalHumans';
import { strokeIconPaths as icons } from '../AgentWork/strokeIconPaths';
import { useMyHumans } from './access';
import { canEditDraft, interpret, versionLabel, online, userStatus, hasPreview, inReview, now, templates, timeLabel, type Design, type DigitalHuman } from './model';
import { downloadReportMaterial, makeReviewDemoSample, materialNotice, readWaybillReviewSample,
  reviewDemoSamples, type ReviewDemoSampleId } from './reportReview';
import { palettes, readHostTheme } from './branding';
import Experience from './Experience.vue';
import DeployedPage from './DeployedPage.vue';
import HumanWidget from './HumanWidget.vue';
import CreateWorkspace from './CreateWorkspace.vue';
import bot from '@/assets/imgs/digital-dispatcher.webp';
import './studio.css';
const {work,store,customer,pages:library,chatProjects}=useMyHumans(),route=useRoute(),router=useRouter();
const item=computed(()=>{
  const r=library.value.find(r=>r.id===route.query.edit);
  return r?.working && canEditDraft(r.stage)?{...r,draft:r.working}:r;
});
const creating=computed(()=>route.query.create==='1'&&!route.query.edit);
const prompt=ref(''),focus=ref(''),starting=ref(false),companion=ref(true),generatingId=ref('');
const generating=computed(()=>!!item.value&&generatingId.value===item.value.id);
const chatPreview=ref(false);
watch([()=>customer.value.cid,()=>route.fullPath],()=>{chatPreview.value=false;});
watch([chatProjects,()=>customer.value.cid],([projects,cid])=>rememberProjectChats(cid,projects),{immediate:true});
let generationTimer:ReturnType<typeof setTimeout>|undefined;
function showGeneration(id:string){
  clearTimeout(generationTimer);generatingId.value=id;
  generationTimer=setTimeout(()=>{generatingId.value='';},1800);
}
onBeforeUnmount(()=>clearTimeout(generationTimer));
const promptField=ref<HTMLTextAreaElement>();
const busy=ref(false),log=ref<HTMLElement>();
const editable=computed(()=>!!item.value && canEditDraft(item.value.stage));
const draftPreview=computed(()=>editable.value && !!item.value?.draft.boards.length);
const previewEdition=computed(()=>item.value && (hasPreview(item.value)||item.value.stage==='已退回'?item.value.candidate:online(item.value)));
const submitting=ref(false),submitStamp=ref(''),summary=ref('');
const simulateUnsupported=ref(false);
const sampleInput=ref<HTMLInputElement>();
const sampling=ref(false);
const choosingSample=ref(false);
const materialId=ref('');
const materialRecord=computed(()=>library.value.find(r=>r.id===materialId.value && r.materials));
const downloading=ref(false);
const materialsUpdated=(r:DigitalHuman)=>!!r.materials && r.materials.version!==r.materialsSeenVersion;

function openMaterials(r:DigitalHuman){
  const materials=r.materials;
  if(!materials)return;
  run(()=>{
    store.markMaterialsSeen(r.id,materials.version);
    materialId.value=r.id;
  });
}
async function download(kind:'api'|'template'){
  const r=materialRecord.value;
  if(!r?.materials||downloading.value)return;
  downloading.value=true;
  try{await downloadReportMaterial(r.draft.name,r.materials,kind);}
  catch(error){ElMessage.error((error as Error).message);}
  finally{downloading.value=false;}
}
async function attachSample(event:Event){
  const input=event.target as HTMLInputElement;
  const file=input.files?.[0];
  input.value='';
  if(file)await loadSample(file);
}
async function loadSample(file:File){
  const r=item.value;
  if(!r||!editable.value||sampling.value)return;
  sampling.value=true;
  try{
    const sample=await readWaybillReviewSample(file);
    if(item.value?.id!==r.id)return;
    store.saveReviewSample(r.id,r.updated,sample);
    ElMessage.success('运单样表已读取');
  }catch(error){ElMessage.error((error as Error).message);}
  finally{sampling.value=false;}
}
async function simulateSample(sampleId:ReviewDemoSampleId){
  const r=item.value;
  if(!r)return;
  choosingSample.value=false;
  await loadSample(makeReviewDemoSample(r.draft,sampleId));
}
function confirmSubmit(){
  if(!item.value)return;
  run(()=>{store.submit(item.value!.id,summary.value,submitStamp.value,simulateUnsupported.value);submitting.value=false;ElMessage.success('已提交，正在进行 AI 数据校验');});
}
function save(){
  const r=item.value;if(!r)return;
  run(()=>{store.saveDraft(r.id,r.updated);ElMessage.success('修改已保存');});
}
function beginSubmit(){
  submitStamp.value=item.value!.updated;
  summary.value=item.value!.draft.boards.map(b=>b.name).join('、');
  simulateUnsupported.value=false;
  submitting.value=true;
}
watch(()=>item.value?.id,()=>{submitting.value=false;},{immediate:true});
function run(fn:()=>void){try{fn();}catch(e){ElMessage.error((e as Error).message);}}
function openCreate(demo=false){router.push({name:'agent-work-humans',query:{create:'1',...(demo?{demo:'1'}:{})}});}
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
  prompt.value='';focus.value=item.value?.draft.boards.at(-1)?.id||'';companion.value=true;choosingSample.value=false;
},{immediate:true});
watch(()=>[item.value?.id,item.value?.messages.length,item.value?.stage],()=>{
  if(log.value)log.value.scrollTop=log.value.scrollHeight;
},{flush:'post'});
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
    store.edit(r.id,r.updated,(design,messages)=>{
      const a=interpret(design.boards,request,focus.value);design.boards=a.boards;focus.value=a.focus;
      Object.assign(design,appearance.patch);
      messages.push({role:'user',text:request},{role:'agent',text:[a.changed||!appearance.reply?a.reply:'',appearance.reply].filter(Boolean).join('\n')});
    });
    prompt.value='';showGeneration(r.id);nextTick(()=>{if(log.value)log.value.scrollTop=log.value.scrollHeight;});
  }catch(e){ElMessage.error((e as Error).message);}finally{busy.value=false;}
}
async function takeOffline(r:DigitalHuman){
  const {id,updated}=r;
  const message='下线后，「'+r.draft.name+'」将从「'+r.draft.projectName+'」的「数字人功能」目录移除，配置会保留。';
  try{await ElMessageBox.confirm(message,'下线数字人',{confirmButtonText:'确认下线',cancelButtonText:'取消',type:'warning'});}catch{return;}
  run(()=>{store.takeOffline(id,updated);ElMessage.success('数字人已下线');});
}
</script>
<template>
<div class="dh-page">
  <header class="dh-header"><Icon :svg="icons.bot"/><h1>我的数字人</h1>
    <template v-if="item"><span class="dh-crumb">/</span><strong class="dh-truncate">{{item.draft.name}}</strong></template>
    <template v-else-if="creating"><span class="dh-crumb">/</span><strong>创建数字人功能</strong></template>
    <div class="dh-spacer"></div>
    <template v-if="!item&&!creating">
      <button class="dh-btn" @click="router.push({name:'agent-work-embed-management',query:{guide:'1'}})"><Icon :svg="icons.book" :size="15"/>接入说明</button>
      <button class="dh-btn" @click="router.push({name:'agent-work-embed-management'})"><Icon :svg="icons.settings" :size="15"/>嵌入数字人</button>
    </template>
    <button v-if="item||creating" class="dh-btn" @click="router.push({name:'agent-work-humans'})">返回列表</button>
  </header>
  <CreateWorkspace v-if="creating" :projects="work.projects" :current="work.currentProjectId" :pending="starting" :demo="route.query.demo==='1'" @generate="create"/>
  <div v-else-if="!item" class="dh-library">
    <section class="dh-library-chat" aria-labelledby="dh-chat-title">
      <header class="dh-library-head"><h2 id="dh-chat-title">项目聊天</h2></header>
      <template v-if="chatProjects.length">
        <div class="dh-chat-identity"><img :src="bot" alt=""/><strong>项目对话数字人</strong></div>
        <div class="dh-chat-actions">
          <PageIdentifier :id="chatPageId(customer.cid)" button-only/>
          <button class="dh-btn" :aria-pressed="chatPreview" @click="chatPreview=!chatPreview"><Icon :svg="icons.eye" :size="14"/>{{chatPreview?'结束预览':'预览'}}</button>
        </div>
      </template>
      <p v-else class="dh-empty">当前没有可用项目</p>
    </section>
    <section class="dh-library-pages" aria-labelledby="dh-pages-title">
      <header class="dh-library-head"><h2 id="dh-pages-title">我的数字人功能 <small>{{library.length}}</small></h2>
        <div class="dh-library-actions">
          <div class="review-target dh-review-entry">
            <button class="dh-btn" data-review-location-action @click="openCreate(true)">送审演示</button>
            <ReviewMarker change="reportReview" />
          </div>
          <button class="dh-btn primary" @click="openCreate()"><Icon :svg="icons.plus" :size="14"/>创建数字人功能</button>
        </div>
      </header>
      <div v-if="library.length" class="dh-table-wrap"><table class="dh-table"><thead><tr><th>名称</th><th>页面 ID</th><th>项目</th><th>最新状态</th><th>接入材料</th><th>已发布版本</th><th>更新时间</th><th>操作</th></tr></thead><tbody>
        <tr v-for="r in library" :key="r.id"><td><strong>{{r.draft.name}}</strong></td><td><PageIdentifier :id="r.id"/></td><td>{{r.draft.projectName}}</td>
          <td><span class="dh-status" :data-state="userStatus(r)">{{userStatus(r)}}</span>
            <small v-if="r.stage==='校验失败'">{{r.dataReview?.simulateUnsupported?'运单业务暂不支持（演示）':'请修改需求'}}</small>
            <small v-if="r.stage==='数据缺失'">请补全运单数据</small></td>
          <td><button v-if="r.materials" class="dh-link" :aria-label="materialsUpdated(r)?'接入材料有更新，可下载':'下载接入材料'" @click="openMaterials(r)">
            <Icon :svg="materialsUpdated(r)?icons.refresh:icons.download" :size="14"/>{{materialsUpdated(r)?'材料已更新':'下载材料'}}
          </button><span v-else class="dh-muted">—</span></td>
          <td>{{versionLabel(r.published?.version)}}</td><td>{{timeLabel(r.updated)}}</td><td>
          <button class="dh-link" @click="open(r.id)">{{canEditDraft(r.stage)?'编辑':r.stage==='已退回'?'查看意见':r.stage==='数据校验'?'查看进度':'预览'}}</button>
          <button v-if="online(r)" class="dh-link" @click="takeOffline(r)">下线</button>
        </td></tr>
      </tbody></table></div>
      <section v-else class="dh-first" aria-labelledby="dh-first-title">
        <Icon :svg="icons.panels" :size="28"/>
        <h3 id="dh-first-title">创建项目的第一个数字人功能</h3>
        <p>例如“按承运商统计本月到货准时率”。生成后可边调整边预览，发布后可嵌入企业系统。</p>
        <button class="dh-btn primary" @click="openCreate()">创建第一个数字人功能</button>
      </section>
    </section>
    <HumanWidget v-if="chatPreview && chatProjects.length" :key="customer.cid" :projects="chatProjects"/>
  </div>
  <template v-else>
    <div class="dh-work-tools">
      <button class="dh-btn" aria-controls="dh-design-pane" :aria-expanded="companion" :title="companion?'收起编排栏':'展开编排栏'" @click="companion=!companion"><Icon :svg="icons.messages" :size="15"/>{{companion?'收起编排栏':'展开编排栏'}}</button>
      <div class="dh-spacer"></div>
      <span class="dh-muted" role="status">{{generating?'正在更新预览…':editable?(item.working?'修改待保存':'修改已保存'):previewEdition?'预览成功':'版本信息'}}</span>
    </div>
    <div class="dh-editor" :class="{'dh-expanded':!companion}">
      <div v-show="companion" id="dh-design-pane" class="dh-design">
        <div class="dh-section-head"><div><h2>页面编排</h2><small>{{item.draft.projectName}} · {{item.draft.company}}</small></div><span class="dh-status" :data-state="userStatus(item)">{{userStatus(item)}}</span></div>
        <p v-if="item.feedback" class="dh-notice">审核意见：{{item.feedback}}</p>
        <div ref="log" class="dh-design-log">
          <div v-if="!item.messages.length" class="dh-start"><Icon :svg="icons.panels" :size="26"/><h3>{{item.draft.boards.length?'还想怎样调整页面？':'想让数字人展示什么？'}}</h3>
          </div>
          <p v-for="(m,i) in item.messages" :key="i" class="dh-bubble" :class="{mine:m.role==='user'}">{{m.text}}</p>
          <p v-if="item.stage==='数据校验'" class="dh-bubble dh-data-progress" role="status">
            <Icon :svg="icons.refresh" :size="15"/>AI 正在分析报表指标，核对所需字段及可用数据…
          </p>
          <button v-if="item.materials" type="button" class="dh-btn" @click="openMaterials(item)">
            <Icon :svg="materialsUpdated(item)?icons.refresh:icons.download" :size="15"/>查看接入材料
          </button>
        </div>
        <div v-if="editable && !prompt.trim()" class="dh-chips" role="group" aria-label="看板模板">
          <button v-for="t in templates" :key="t.kind" type="button" :title="t.description" @click="suggest(t.name)"><Icon :svg="icons[t.icon]" :size="14" :style="{color:t.color}"/>{{t.name}}</button>
        </div>
        <div v-if="editable" class="dh-design-compose">
          <div v-if="item.stage==='数据缺失'||item.reviewSample" class="dh-sample-tools">
            <input ref="sampleInput" type="file" accept=".xlsx,.xls,.csv" hidden @change="attachSample"/>
            <button type="button" class="dh-btn" :disabled="sampling||busy||generating" @click="sampleInput?.click()">
              {{sampling?'正在读取样表…':item.reviewSample?'更换运单样表':'上传运单样表'}}
            </button>
            <button v-if="item.stage==='数据缺失'" type="button" class="dh-btn" :disabled="sampling||busy||generating" @click="choosingSample=true">使用演示样表</button>
            <span v-if="item.reviewSample" class="dh-truncate" :title="item.reviewSample.name">{{item.reviewSample.name}}</span>
          </div>
          <textarea ref="promptField" v-model="prompt" rows="2" maxlength="800" aria-label="页面调整要求" placeholder="例如：添加到货准时看板，按承运商展示近 30 天的数据" @keydown.enter.exact="!$event.isComposing && ($event.preventDefault(),say(prompt))"/>
          <div><span>{{item.draft.boards.find(b=>b.id===focus)?.name||'页面编排'}}</span><button class="dh-send" :disabled="!prompt.trim()||generating||busy" aria-label="发送调整要求" @click="say(prompt)"><Icon :svg="icons.arrowUp"/></button></div>
        </div>
        <footer class="dh-editor-foot">
          <button v-if="editable" class="dh-btn" :class="{primary:item.working}" :disabled="busy||generating||!item.working" @click="save">保存修改</button>
          <button v-if="editable" class="dh-btn" :class="{primary:!item.working}" :disabled="busy||generating||sampling||!!item.working||!item.draft.boards.length" @click="beginSubmit"><Icon :svg="icons.check" :size="14"/>提交审核</button>
          <button v-if="!editable && !inReview(item.stage) && item.stage!=='数据校验'" class="dh-btn" @click="run(()=>store.revise(item!.id))">继续修改</button>
          <button v-if="online(item)" class="dh-btn" @click="takeOffline(item)">下线</button>
        </footer>
      </div>
      <section class="dh-canvas" :aria-label="editable?'草稿预览':previewEdition?'页面预览':'页面方案'">
        <Experience v-if="draftPreview" :key="item.id" v-model:selected-board="focus" :design="item.draft"/>
        <DeployedPage v-else-if="previewEdition?.deploymentUrl && previewEdition===online(item)" :key="previewEdition.at" :edition="previewEdition"/>
        <Experience v-else-if="previewEdition" :key="previewEdition.at" :design="previewEdition.design" :notice="hasPreview(item)?'送审版本预览，仅供项目验收。':undefined"/>
        <div v-else class="dh-plan">
          <h2>{{item.draft.name}}</h2>
          <p class="dh-muted">{{item.draft.projectName}} · {{item.draft.boards.length}} 个页面</p>
          <p v-if="!item.draft.boards.length" class="dh-empty">尚未配置页面，请在编排对话中描述需求。</p>
          <dl v-else><template v-for="b in item.draft.boards" :key="b.id"><dt>{{b.name}}</dt><dd>近 {{b.days}} 天 · 按{{b.group}}分组 · {{b.chart}}{{b.searchable?' · 可搜索':''}}{{b.downloadable?' · 可导出':''}}</dd></template></dl>
        </div>
      </section>
    </div>
  </template>
  <AppDialog v-if="submitting && item" :model-value="true" title="提交审核" @update:model-value="submitting=false">
    <div class="dh-access-form">
      <p>{{item.draft.name}} · {{item.draft.projectName}}</p>
      <label>本次提交内容<textarea v-model.trim="summary" maxlength="240" rows="3"/></label>
      <label class="dh-submit-simulation">
        <input v-model="simulateUnsupported" type="checkbox" aria-describedby="dh-submit-simulation-hint"/>模拟运单业务不支持
      </label>
      <p id="dh-submit-simulation-hint" class="dh-muted">演示「仅凭运单无法计算轨迹完整率」的校验结果，仅对本次提交生效。</p>
      <p class="dh-muted">提交后先进行 AI 数据校验，通过后进入待审核。</p>
    </div>
    <template #footer><div class="dh-dialog-actions"><button class="dh-btn" @click="submitting=false">取消</button><button class="dh-btn primary" :disabled="!summary" @click="confirmSubmit">确认提交</button></div></template></AppDialog>
  <AppDialog v-if="materialRecord?.materials" :model-value="true" title="接入材料" @update:model-value="materialId=''">
    <div class="dh-access-form">
      <p>{{materialRecord.draft.name}} · {{versionLabel(materialRecord.materials.version)}}</p>
      <p class="dh-notice">{{materialNotice}}</p>
      <div class="dh-material-downloads">
        <button type="button" class="dh-btn" :disabled="downloading" @click="download('api')"><Icon :svg="icons.download" :size="14"/>下载接口文档</button>
        <button type="button" class="dh-btn" :disabled="downloading" @click="download('template')"><Icon :svg="icons.download" :size="14"/>下载运单导入模板</button>
      </div>
    </div>
  </AppDialog>
  <AppDialog v-if="choosingSample && item" :model-value="true" title="选择演示运单样表" @update:model-value="choosingSample=false">
    <div class="dh-access-form">
      <p class="dh-muted">选择一份内置样表进行读取，再提交审核查看对应结果。</p>
      <div class="dh-review-samples">
        <button v-for="sample in reviewDemoSamples" :key="sample.id" type="button" @click="simulateSample(sample.id)">
          <strong>{{sample.label}}</strong><span>{{sample.description}}</span>
        </button>
      </div>
    </div>
  </AppDialog>
</div>
</template>
