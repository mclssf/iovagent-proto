<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRoute } from 'vue-router';
import { useMyHumans } from './access';
import { readWorkspace, workspaceUser } from '../AgentWork/projectWorkspace';
import Experience from './Experience.vue';

const route=useRoute();
const { store, customer } = useMyHumans();
const selected = ref(String(route.query.board || ''));
const item = computed(() => {
  const owner = workspaceUser();
  const projects = readWorkspace(owner)?.projects;
  return store.list.find(r => r.id === route.params.id && r.cid === customer.value.cid && r.owner === owner &&
    projects?.some(p => p.id === r.draft.projectId));
});
const design=computed(()=>{
  const record=item.value;
  if(!record)return;
  if(record.stage==='待审核')return record.candidate?.design;
  if(record.stage==='已发布')return record.published?.design;
  if(record.stage!=='草稿')return;
  return record.draft;
});
</script>
<template>
  <main class="dh-page standalone-board">
    <Experience v-if="design" v-model:selected-board="selected" :design="design"
      :notice="item?.stage==='待审核'?'应用审核中，仅供预览':undefined"/>
    <p v-else class="dh-empty">当前页面不可预览，请返回编排页重新打开。</p>
  </main>
</template>
<style scoped>
.standalone-board{height:100dvh;width:100%}
:global(html:has(.standalone-board)),:global(body:has(.standalone-board)){min-width:0}
</style>
