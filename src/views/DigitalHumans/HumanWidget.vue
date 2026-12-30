<script setup lang="ts">
import { nextTick, ref } from 'vue';
import { Icon } from '@packages/icon';
import bot from '@/assets/imgs/daka-chat-75@2x.png';
import { strokeIconPaths as icons } from '../AgentWork/strokeIconPaths';
import { interpret, makeBoard, report, topics, type Board, type Design, type Message } from './model';
import './studio.css';
const props=defineProps<{design:Design;launcherAvatar?:string}>();
const emit=defineEmits<{resize:[open:boolean]}>();
const open=ref(false),input=ref(''),focus=ref<Board>(),history=ref<Message[]>([]);
const composer=ref<HTMLTextAreaElement>(),log=ref<HTMLElement>(),launcher=ref<HTMLButtonElement>();
function toggle(value:boolean){
  open.value=value;emit('resize',value);nextTick(()=>value?composer.value?.focus():launcher.value?.focus());
}
function send(){
  const text=input.value.trim();if(!text)return;
  const kind=topics(text)[0];
  const relevant=kind && kind!==focus.value?.kind ? makeBoard(kind) : focus.value;
  let answer='';
  if(/任务|定时|监听|导入|上传|录单|召唤|调用.*技能|执行.*技能|技能.*执行|填表|下载|导出|发送.*(?:邮件|短信)/.test(text)){
    answer='这里只回答项目业务问题，不执行任务、导入运单或调用技能。需要办理业务时，请前往项目工作台。';
  } else if(/车牌|车辆.*位置|车辆.*轨迹|具体运单/.test(text)){
    answer='这里提供项目汇总，不包含单票运单或车辆定位明细。请在「'+props.design.projectName+'」的项目工作台查询。';
  } else if(!relevant && !/统计|汇总|多少|运输|项目|业务/.test(text)){
    answer='你想了解「'+props.design.projectName+'」的到货时效、风险还是发货量？可以继续指定统计周期和分组。';
  } else {
    const initial=relevant || makeBoard('shipment');
    const updated=interpret([initial],text,initial.id).boards.find(b=>b.id===initial.id) || initial;
    focus.value={...updated};
    const data=report(props.design,updated);
    answer='「'+props.design.projectName+'」近 '+updated.days+' 天：'+data.metrics.map(([k,v])=>k+' '+v).join('，')+'。';
    if(props.design.total)answer+='\n按'+updated.group+'统计，'+data.rows.map(r=>r.name+' '+r.value+' 单').join('、')+'。';
    else answer+='\n当前项目尚无运单，未计入其他项目的数据。';
    if(updated.kind==='risk' && props.design.risk)answer+='\n建议先核对异常流向的签收记录，风险线索不等于已确认串货。';
  }
  history.value.push({role:'user',text},{role:'agent',text:answer});input.value='';
  nextTick(()=>{if(log.value)log.value.scrollTop=log.value.scrollHeight;composer.value?.focus();});
}
</script>
<template>
  <div class="dh-widget" :class="{'dh-compact':design.compact}" :style="{'--dh-accent':design.color,'--dh-radius':(design.radius??8)+'px'}" @keydown.esc="toggle(false)">
    <button v-if="!open" ref="launcher" type="button" class="dh-launcher" :aria-label="'打开'+design.name" :title="design.projectName + ' · ' + design.name" @click="toggle(true)">
      <span class="dh-robot">
        <img :src="launcherAvatar || bot" alt="" class="dh-mascot"/>
        <span class="project-tag" :title="design.projectName">{{design.projectName}}</span>
      </span>
      <span class="dh-launch-name">{{design.name}}</span>
    </button>
    <section v-else class="dh-window" :aria-label="design.name">
      <header><img :src="bot" alt=""/><div><strong>{{design.name}}</strong><small>{{design.projectName}}</small></div><button class="dh-icon" title="收起数字人" aria-label="收起数字人" @click="toggle(false)"><Icon :svg="icons.x"/></button></header>
        <div ref="log" class="dh-widget-scroll dh-log" aria-live="polite">
          <p class="dh-bubble">我是{{design.name}}，可以帮你查看{{design.projectName}}的运输业务。</p>
          <p v-for="(m,i) in history" :key="i" class="dh-bubble" :class="{mine:m.role==='user'}">{{m.text}}</p>
        </div>
        <div class="dh-widget-compose">
          <textarea ref="composer" v-model="input" aria-label="数字人消息" placeholder="输入消息…" rows="2" maxlength="1000" @keydown.enter.exact="!$event.isComposing && ($event.preventDefault(),send())"/>
          <div><button class="dh-send" aria-label="发送消息" :disabled="!input.trim()" @click="send"><Icon :svg="icons.arrowUp"/></button></div>
        </div>
    </section>
  </div>
</template>
