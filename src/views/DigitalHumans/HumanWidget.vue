<script setup lang="ts">
import { computed, nextTick, reactive, ref, watch } from 'vue';
import { Icon } from '@packages/icon';
import bot from '@/assets/imgs/digital-dispatcher.webp';
import { strokeIconPaths as icons } from '../AgentWork/strokeIconPaths';
import { interpret, makeBoard, report, topics, type Board, type Design, type Message } from './model';
import './studio.css';
const props=defineProps<{projects:Design[]}>();
const emit=defineEmits<{resize:[open:boolean]}>();
const open=ref(false),selected=ref('');
const sessions=reactive(new Map<string,{input:string;focus?:Board;history:Message[]}>());
watch(()=>props.projects.map(p=>p.projectId),ids=>{
  for(const id of sessions.keys())if(!ids.includes(id))sessions.delete(id);
  for(const id of ids)if(!sessions.has(id))sessions.set(id,{input:'',history:[]});
  if(!ids.includes(selected.value))selected.value=ids[0] || '';
},{immediate:true});
const design=computed(()=>props.projects.find(p=>p.projectId===selected.value));
const session=computed(()=>sessions.get(selected.value));
const composer=ref<HTMLTextAreaElement>(),log=ref<HTMLElement>(),launcher=ref<HTMLButtonElement>();
function scrollToLatest(){if(log.value)log.value.scrollTop=log.value.scrollHeight;}
watch(selected,scrollToLatest,{flush:'post'});
function toggle(value:boolean){
  open.value=value;emit('resize',value);nextTick(()=>{scrollToLatest();if(value)composer.value?.focus();else launcher.value?.focus();});
}
function send(){
  const current=session.value,project=design.value;
  if(!current||!project)return;
  const text=current.input.trim();if(!text)return;
  const kind=topics(text)[0];
  const relevant=kind && kind!==current.focus?.kind ? makeBoard(kind) : current.focus;
  let answer='';
  if(/任务|定时|监听|导入|上传|录单|召唤|调用.*技能|执行.*技能|技能.*执行|填表|下载|导出|发送.*(?:邮件|短信)/.test(text)){
    answer='这里只回答项目业务问题，不执行任务、导入运单或调用技能。需要办理业务时，请前往项目工作台。';
  } else if(/车牌|车辆.*位置|车辆.*轨迹|具体运单/.test(text)){
    answer='这里提供项目汇总，不包含单票运单或车辆定位明细。请在「'+project.projectName+'」的项目工作台查询。';
  } else if(!relevant && !/统计|汇总|多少|运输|项目|业务/.test(text)){
    answer='你想了解「'+project.projectName+'」的到货时效、风险还是发货量？可以继续指定统计周期和分组。';
  } else {
    const initial=relevant || makeBoard('shipment');
    const updated=interpret([initial],text,initial.id).boards.find(b=>b.id===initial.id) || initial;
    current.focus={...updated};
    const data=report(project,updated);
    answer='「'+project.projectName+'」近 '+updated.days+' 天：'+data.metrics.map(([k,v])=>k+' '+v).join('，')+'。';
    if(project.total)answer+='\n按'+updated.group+'统计，'+data.rows.map(r=>r.name+' '+r.value+' 单').join('、')+'。';
    else answer+='\n当前项目尚无运单，未计入其他项目的数据。';
    if(updated.kind==='risk' && project.risk)answer+='\n建议先核对异常流向的签收记录，风险线索不等于已确认串货。';
  }
  current.history.push({role:'user',text},{role:'agent',text:answer});current.input='';
  nextTick(()=>{scrollToLatest();composer.value?.focus();});
}
</script>
<template>
  <div v-if="design && session" class="dh-widget" :class="{'dh-compact':design.compact}" :style="{'--dh-accent':design.color,'--dh-radius':(design.radius??8)+'px'}" @keydown.esc="toggle(false)">
    <button v-if="!open" ref="launcher" type="button" class="dh-launcher" :aria-label="'打开'+design.name" :title="design.name" @click="toggle(true)">
      <img :src="bot" alt="" class="dh-mascot"/>
      <span class="dh-logo"><img v-if="design.logo" :src="design.logo" alt="企业标识"/><b v-else>{{design.company.slice(0,2)}}</b></span>
      <span class="dh-launch-name">{{design.name}}</span>
    </button>
    <section v-else class="dh-window" :aria-label="design.name">
      <header>
        <img :src="bot" alt=""/><strong>{{design.name}}</strong>
        <select v-model="selected" aria-label="切换聊天项目" :title="design.projectName">
          <option v-for="p in projects" :key="p.projectId" :value="p.projectId">{{p.projectName}}</option>
        </select>
        <button class="dh-icon" title="收起数字人" aria-label="收起数字人" @click="toggle(false)"><Icon :svg="icons.x"/></button>
      </header>
        <div ref="log" class="dh-widget-scroll dh-log" aria-live="polite">
          <p class="dh-bubble">我是{{design.name}}，可以帮你查看{{design.projectName}}的运输业务。</p>
          <p v-for="(m,i) in session.history" :key="i" class="dh-bubble" :class="{mine:m.role==='user'}">{{m.text}}</p>
        </div>
        <div class="dh-widget-compose">
          <textarea ref="composer" v-model="session.input" aria-label="数字人消息" placeholder="输入消息…" rows="2" maxlength="1000" @keydown.enter.exact="!$event.isComposing && ($event.preventDefault(),send())"/>
          <div><button class="dh-send" aria-label="发送消息" :disabled="!session.input.trim()" @click="send"><Icon :svg="icons.arrowUp"/></button></div>
        </div>
    </section>
  </div>
</template>
<style scoped>
.dh-window header strong,.dh-window header button {flex:none}
.dh-window select {margin-left:auto;min-width:0;max-width:196px;height:32px;border:1px solid #b9c2cd;border-radius:6px;padding-left:8px;padding-right:32px;white-space:nowrap;text-overflow:ellipsis;font-size:13px}
</style>
