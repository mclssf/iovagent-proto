<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { ElMessage, ElOption, ElSelect } from 'element-plus';
import { Icon } from '@packages/icon';
import { strokeIconPaths as icons } from '../AgentWork/strokeIconPaths';
import PromptGallery from './PromptGallery.vue';
import { promptGroups } from './metricReview';

import bot from '@/assets/imgs/daka-chat-80-transparent@2x.png';
const props=defineProps<{projects:{id:string;name:string}[];current:string;pending:boolean}>();
const emit=defineEmits<{generate:[project:string,name:string,request:string,group:number,template:string]}>();
const field = ref<HTMLTextAreaElement>();
const project=ref(props.current),name=ref('');
const groupIndex = ref(0);
const cards = computed(() => promptGroups[groupIndex.value].cards);
const request = ref('');
const templateText=ref('');
const projectName = computed(() => props.projects.find(p => p.id === project.value)?.name);
watch(() => props.current, id => { project.value = id; });
async function fillPrompt(text: string, title: string) {
  name.value = title.slice(0,30);

  templateText.value=text;
  request.value = text;
  await nextTick();
  field.value?.focus({ preventScroll:true });
  field.value?.scrollIntoView({ block:'nearest' });
}
const nameField = ref<HTMLInputElement>();
const canGenerate = computed(() => !props.pending && !!project.value);
function submit(){
  if (!canGenerate.value) return;
  if (!name.value.trim()) {
    nameField.value?.focus();
    ElMessage.warning({ message:'请输入应用名称', grouping:true });
    return;
  }
  emit('generate',project.value,name.value.trim(),request.value.trim(),groupIndex.value,templateText.value);
}
</script>
<template>
  <section class="dh-create-work">
    <div class="dh-create-inner">
      <img class="dh-create-avatar" :src="bot" alt=""/>
      <h2>你想创建什么数字人功能？</h2>
      <p v-if="projectName" class="dh-current-project" aria-live="polite" :title="projectName">{{ projectName }}</p>
      <form class="dh-create-form" novalidate :aria-busy="pending" @submit.prevent="submit">
        <textarea ref="field" v-model="request" aria-label="页面需求" :placeholder="cards[0].text" rows="4" maxlength="800" :readonly="pending"/>
        <div class="dh-create-tools">
          <ElSelect v-model="project" class="dh-project-picker" :disabled="pending" aria-label="项目数据上下文"
            filterable placeholder="选择项目" no-match-text="未找到匹配的项目" no-data-text="暂无项目"
            popper-class="project-switcher-popper" placement="bottom-start">
            <ElOption v-for="p in projects" :key="p.id" :value="p.id" :label="p.name">
              <div class="dh-project-option">
                <Icon :svg="icons.folder" :size="14"/>
                <span :title="p.name">{{ p.name }}</span>
                <Icon v-if="p.id === project" :svg="icons.check" :size="14" class="dh-project-check"/>
              </div>
            </ElOption>
          </ElSelect>
          <label class="dh-create-name">
            <Icon :svg="icons.filePen" :size="15"/>
            <input ref="nameField" v-model="name" aria-label="应用名称" :readonly="pending" maxlength="30" required placeholder="应用名称（必填）"/>
            <small aria-hidden="true">{{ name.length }}/30</small>
          </label>
          <button class="dh-btn primary" type="submit" :disabled="!canGenerate"><Icon :svg="icons.arrowUp" :size="14"/>{{pending?'生成中…':'开始生成'}}</button>
        </div>
      </form>
      <div class="dh-starters" role="group" aria-label="推荐提示词">
        <h3>试试这样问 AI</h3>
        <div class="dh-prompt-group" role="group" aria-label="推荐场景">
          <button v-for="(group,index) in promptGroups" :key="group.title" type="button"
            :aria-pressed="groupIndex === index" @click="groupIndex = index">
            <Icon :svg="index === 0 ? icons.panels : icons.list" :size="16"/>
            {{ group.title }}
          </button>
        </div>
        <PromptGallery :cards="cards" :project="project" :project-name="projectName" @use="fillPrompt"/>
      </div>
    </div>
  </section>
</template>

<style scoped>
.dh-create-form textarea::placeholder{color:#a7afbc;opacity:1}.dh-create-form textarea:focus::placeholder{color:transparent}.dh-create-inner img.dh-create-avatar{width:104px;height:104px;object-fit:contain;margin-bottom:12px}
</style>

<style scoped>
</style>
