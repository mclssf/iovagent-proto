<script setup lang="ts">
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import { useMyHumans } from './access';
import { hasPreview, online } from './model';
import { useRouter } from 'vue-router';
import Experience from './Experience.vue';
import DeployedPage from './DeployedPage.vue';
import WorkspaceHeadingIcon from '../AgentWork/component/workspaceHeadingIcon.vue';
import { strokeIconPaths as icons } from '../AgentWork/strokeIconPaths';
import './studio.css';
const route=useRoute(),{installed,installedEdition}=useMyHumans();
const item=computed(()=>installed.value.find(r=>r.id===route.params.id));
const router=useRouter();
const hasCandidate=computed(()=>item.value && hasPreview(item.value));
const version=computed(()=>item.value && (route.query.preview==='1'&&hasCandidate.value?item.value.candidate:installedEdition(item.value)));
</script>
<template><div class="dh-page">
  <header class="dh-header"><WorkspaceHeadingIcon :svg="icons.bot"/><h1>{{version?.design.name || '数字人'}}</h1><div class="dh-spacer"></div><button v-if="item&&online(item)&&hasCandidate" class="dh-btn" @click="router.replace({query:route.query.preview?{}:{preview:'1'}})">{{route.query.preview?'返回正式版':'验收新版'}}</button></header>
  <DeployedPage v-if="version?.deploymentUrl && version===item?.published" :key="version.at" :edition="version"/>
  <Experience v-else-if="version" :key="item!.id+':'+version.at" :design="version.design" :notice="version!==item?.published?'预览成功。页面尚未发布，仅供项目验收。':undefined"/>
  <p v-else class="dh-empty">当前项目未装配此数字人</p>
</div></template>
