<script setup lang="ts">
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import { useMyHumans } from './access';
import Experience from './Experience.vue';
import WorkspaceHeadingIcon from '../AgentWork/component/workspaceHeadingIcon.vue';
import { strokeIconPaths as icons } from '../AgentWork/strokeIconPaths';
import './studio.css';
const route=useRoute(),{installed,installedEdition}=useMyHumans();
const item=computed(()=>installed.value.find(r=>r.id===route.params.id));
const version=computed(()=>item.value && installedEdition(item.value));
</script>
<template><div class="dh-page">
  <header class="dh-header"><WorkspaceHeadingIcon :svg="icons.bot"/><h1>{{version?.design.name || '数字人'}}</h1></header>
  <Experience v-if="version" :key="item!.id+':'+version.at" :design="version.design" :notice="version!==item?.published?'页面尚未发布，当前为预览体验。':undefined"/>
  <p v-else class="dh-empty">当前项目未装配此数字人</p>
</div></template>
