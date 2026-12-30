<script setup lang="ts">
import { nextTick, ref } from 'vue';
import { Icon } from '@packages/icon';
import { strokeIconPaths as icons } from '../AgentWork/strokeIconPaths';
import { templates } from './model';
import { reviewDemoProjectId, reviewDemoScenarios } from './reportReview';
import bot from '@/assets/imgs/digital-dispatcher.webp';
const props=defineProps<{projects:{id:string;name:string}[];current:string;pending:boolean;demo?:boolean}>();
const emit=defineEmits<{generate:[project:string,name:string,request:string]}>();
const demoProject=props.projects.find(item=>item.id===reviewDemoProjectId);
const project=ref(props.demo && demoProject ? demoProject.id : props.current),name=ref(''),request=ref(''),field=ref<HTMLTextAreaElement>();
function suggest(title:string){
  request.value='添加'+title+'，按线路展示近 7 天的数据。';
  nextTick(()=>field.value?.focus());
}
function chooseDemo(scenario:typeof reviewDemoScenarios[number]){
  if(!demoProject)return;
  project.value=demoProject.id;
  name.value=scenario.name;
  request.value=scenario.prompt;
  nextTick(()=>field.value?.focus());
}
function submit(){
  if(!props.pending&&request.value.trim()&&project.value)
    emit('generate',project.value,name.value.trim(),request.value.trim());
}
</script>
<template>
  <section class="dh-create-work">
    <div class="dh-create-inner">
      <img class="dh-create-avatar" :src="bot" alt=""/>
      <h2>你想创建什么数字人功能？</h2>
      <form class="dh-create-form" @submit.prevent="submit">
        <textarea ref="field" v-model="request" aria-label="页面需求" placeholder="描述页面内容，例如：按承运商展示近 30 天的到货准时率" rows="3" maxlength="800"/>
        <div class="dh-create-tools">
          <label><Icon :svg="icons.folder" :size="15"/><select v-model="project" aria-label="项目数据上下文" :disabled="demo && !!demoProject"><option v-for="p in projects" :key="p.id" :value="p.id">{{p.name}}</option></select></label>
          <input v-model="name" aria-label="页面名称" maxlength="30" placeholder="页面名称（选填）"/>
          <button class="dh-btn primary" type="submit" :disabled="pending||!project||!request.trim()"><Icon :svg="icons.arrowUp" :size="14"/>开始生成</button>
        </div>
      </form>
      <div v-if="demo && demoProject" class="dh-starters dh-review-demos" role="group" aria-label="送审演示场景">
        <h3>选择送审演示场景</h3>
        <p class="dh-muted">选择需求场景，再生成页面、保存并提交审核。数据校验使用青岛海信项目的演示数据。</p>
        <div><button v-for="scenario in reviewDemoScenarios" :key="scenario.name" type="button"
          :aria-pressed="request===scenario.prompt" @click="chooseDemo(scenario)">
          <strong>{{scenario.status}}</strong><span>{{scenario.description}}</span>
        </button></div>
      </div>
      <div v-else class="dh-starters" role="group" aria-label="看板模板">
        <h3>从模板开始</h3>
        <div><button v-for="t in templates" :key="t.kind" type="button" @click="suggest(t.name)">
          <Icon :svg="icons[t.icon]" :size="20" :style="{color:t.color}"/><strong>{{t.name}}</strong><span>{{t.description}}</span>
        </button></div>
      </div>
    </div>
  </section>
</template>
