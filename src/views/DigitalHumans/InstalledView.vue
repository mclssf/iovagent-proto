<script setup lang="ts">
import { workspaceUser } from '../AgentWork/projectWorkspace';
import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { useMyHumans } from './access';
import Experience from './Experience.vue';
import WorkspaceHeadingIcon from '../AgentWork/component/workspaceHeadingIcon.vue';
import { strokeIconPaths as icons } from '../AgentWork/strokeIconPaths';
import './studio.css';
const route=useRoute(),{installed,installedEdition}=useMyHumans();
const item=computed(()=>installed.value.find(r=>r.id===route.params.id));
const testing=ref(false);
const candidate=computed(()=>item.value?.owner===workspaceUser()&&item.value.stage==='待审核'&&item.value.published&&!item.value.offlineAt?item.value.candidate:undefined);
watch(candidate,()=>testing.value=false);
const version=computed(()=>testing.value&&candidate.value?candidate.value:item.value && installedEdition(item.value));
</script>
<template><div class="dh-page">
  <header class="dh-header"><WorkspaceHeadingIcon :svg="icons.bot"/><h1>{{version?.design.name || '数字人'}}</h1><button v-if="candidate" class="dh-btn" @click="testing=!testing">{{testing?'返回正式版':'验收新版'}}</button></header>
  <Experience v-if="version" :key="item!.id+':'+version.at" :design="version.design" :notice="version!==item?.published?'应用审核中，仅供预览':undefined"/>
  <p v-else class="dh-empty">当前项目未装配此数字人</p>
</div></template>
