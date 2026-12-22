<script setup lang="ts">
import { computed } from 'vue';
import { deploymentAddress, type Edition } from './model';
const props=defineProps<{edition:Edition}>();
const emit=defineEmits<{loaded:[]}>();
const src=computed(()=>deploymentAddress(props.edition.deploymentUrl||''));
</script>
<template>
  <iframe v-if="src" :key="src" :src="src" :title="edition.design.name+' · 正式页面'" class="dh-deployed-page"
    sandbox="allow-scripts allow-forms allow-downloads" referrerpolicy="no-referrer" @load="emit('loaded')"/>
  <p v-else role="alert" class="dh-empty">此版本的部署地址无效。</p>
</template>
<style scoped>
.dh-deployed-page{display:block;width:100%;height:100%;min-height:0;border:0;flex:1}
</style>
