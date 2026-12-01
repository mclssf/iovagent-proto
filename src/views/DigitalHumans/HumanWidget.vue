<script setup lang="ts">
import { computed, nextTick, ref } from 'vue';
import { Icon } from '@packages/icon';
import bot from '@/assets/imgs/digital-dispatcher.webp';
import { strokeIconPaths as icons } from '../AgentWork/strokeIconPaths';
import BoardPanel from './BoardPanel.vue';
import { recommendedSkillPrompt } from '../AgentWork/skillPrompts';
import { interpret, makeBoard, report, topics, type Board, type Design, type Message } from './model';
import './studio.css';
const props=defineProps<{design:Design}>();
const emit=defineEmits<{resize:[open:boolean]}>();
const open=ref(false),view=ref('chat'),showSkills=ref(false),input=ref(''),focus=ref<Board>(),history=ref<Message[]>([]);
const composer=ref<HTMLTextAreaElement>(),log=ref<HTMLElement>(),launcher=ref<HTMLButtonElement>();
const board=computed(()=>props.design.boards.find(b=>b.id===view.value));
const awaitingDetail=ref(false);
function toggle(value:boolean){
  open.value=value;emit('resize',value);nextTick(()=>value?composer.value?.focus():launcher.value?.focus());
}
function summon(skill:{name:string;id:string}) {
  input.value=recommendedSkillPrompt(skill);
  showSkills.value=false;view.value='chat';nextTick(()=>composer.value?.focus());
}
function send(){
  const text=input.value.trim();if(!text)return;
  const kind=topics(text)[0];
  const named=props.design.boards.find(b=>text.includes(b.name));
  const relevant=named || (kind && (props.design.boards.find(b=>b.kind===kind)||makeBoard(kind))) || focus.value;
  let answer='';
  if(/【[^】]+】/.test(text)){
    answer='请先补充'+[...new Set(text.match(/【[^】]+】/g))].join('、')+'，以便确认查询范围。';awaitingDetail.value=true;
  } else if(/车牌|车辆.*位置|车辆.*轨迹|具体运单|上传.*表格/.test(text)||(awaitingDetail.value&&!kind)){
    answer='当前嵌入入口提供项目汇总，不包含单票运单、车辆定位明细或文件。请在「'+props.design.projectName+'」的项目对话中使用对应技能查询。';awaitingDetail.value=false;
  } else if(!relevant && !/统计|汇总|多少|运输|项目|业务/.test(text)){
    answer='你想了解「'+props.design.projectName+'」的到货时效、风险还是发货量？可以继续指定统计周期和分组。';
  } else {
    awaitingDetail.value=false;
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
    <button v-if="!open" ref="launcher" type="button" class="dh-launcher" :aria-label="'打开'+design.name" :title="design.name" @click="toggle(true)">
      <img :src="bot" alt="" class="dh-mascot"/>
      <span class="dh-logo"><img v-if="design.logo" :src="design.logo" alt="企业标识"/><b v-else>{{design.company.slice(0,2)}}</b></span>
      <span class="dh-launch-name">{{design.name}}</span>
    </button>
    <section v-else class="dh-window" :aria-label="design.name">
      <header><img :src="bot" alt=""/><div><strong>{{design.name}}</strong><small>{{design.projectName}}</small></div><button class="dh-icon" title="收起数字人" aria-label="收起数字人" @click="toggle(false)"><Icon :svg="icons.x"/></button></header>
      <nav v-if="design.boards.length" class="dh-widget-nav" aria-label="数字人页面">
        <button :aria-current="view==='chat'" @click="view='chat'">对话</button><button v-for="b in design.boards" :key="b.id" :aria-current="view===b.id" @click="view=b.id;focus=b;showSkills=false">{{b.name}}</button>
      </nav>
      <div v-if="board" class="dh-widget-scroll"><BoardPanel :design="design" :board="board"/></div>
      <template v-else>
        <div ref="log" class="dh-widget-scroll dh-log" aria-live="polite">
          <p class="dh-bubble">我是{{design.name}}，可以帮你查看{{design.projectName}}的运输业务。</p>
          <p v-for="(m,i) in history" :key="i" class="dh-bubble" :class="{mine:m.role==='user'}">{{m.text}}</p>
        </div>
        <div class="dh-widget-compose">
          <div v-if="showSkills" class="dh-skill-list"><button v-for="s in design.skills" :key="s.id" @click="summon(s)">{{s.name}}</button><small v-if="!design.skills.length">当前项目暂无可用技能</small></div>
          <textarea ref="composer" v-model="input" aria-label="数字人消息" placeholder="输入消息…" rows="2" maxlength="1000" @keydown.enter.exact="!$event.isComposing && ($event.preventDefault(),send())"/>
          <div><button class="dh-btn" :aria-expanded="showSkills" @click="showSkills=!showSkills"><Icon :svg="icons.zap" :size="14"/>技能召唤</button><button class="dh-send" aria-label="发送消息" :disabled="!input.trim()" @click="send"><Icon :svg="icons.arrowUp"/></button></div>
        </div>
      </template>
    </section>
  </div>
</template>
