<script setup lang="ts">
import { nextTick, ref } from 'vue';
import { Icon } from '@packages/icon';
import { strokeIconPaths as icons } from '../AgentWork/strokeIconPaths';
import { templates } from './model';
import bot from '@/assets/imgs/digital-dispatcher.webp';
const props=defineProps<{projects:{id:string;name:string}[];current:string;pending:boolean}>();
const emit=defineEmits<{generate:[project:string,name:string,request:string]}>();
const project=ref(props.current),name=ref(''),request=ref(''),field=ref<HTMLTextAreaElement>();
function suggest(title:string){
  request.value='添加'+title+'，按线路展示近 7 天的数据。';
  nextTick(()=>field.value?.focus());
}
function submit(){
  if(!props.pending&&(name.value.trim()||request.value.trim())&&project.value)
    emit('generate',project.value,name.value.trim(),request.value.trim());
}
</script>
<template>
  <section class="dh-create-work">
    <div class="dh-create-inner">
      <img class="dh-create-avatar" :src="bot" alt=""/>
      <h2>你想创建怎样的数字人？</h2>
      <form class="dh-create-form" @submit.prevent="submit">
        <textarea ref="field" v-model="request" aria-label="数字人需求" placeholder="描述数字人的工作，例如：分析近 30 天各承运商的到货准时率" rows="3" maxlength="800"/>
        <div class="dh-create-tools">
          <label><Icon :svg="icons.folder" :size="15"/><select v-model="project" aria-label="项目数据上下文"><option v-for="p in projects" :key="p.id" :value="p.id">{{p.name}}</option></select></label>
          <input v-model="name" aria-label="数字人名称" maxlength="30" placeholder="数字人名称（选填）"/>
          <button class="dh-btn primary" type="submit" :disabled="pending||!project||(!request.trim()&&!name.trim())"><Icon :svg="icons.arrowUp" :size="14"/>开始生成</button>
        </div>
      </form>
      <div class="dh-starters" role="group" aria-label="看板模板">
        <h3>从模板开始</h3>
        <div><button v-for="t in templates" :key="t.kind" type="button" @click="suggest(t.name)">
          <Icon :svg="icons[t.icon]" :size="20" :style="{color:t.color}"/><strong>{{t.name}}</strong><span>{{t.description}}</span>
        </button></div>
      </div>
    </div>
  </section>
</template>
