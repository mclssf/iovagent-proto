<script setup lang="ts">
import { computed, onMounted, watch } from 'vue';
import { useRoute } from 'vue-router';
import { useDigitalHumans } from '@/pinia/digitalHumans';
import { readRelease } from './embed';
import HumanWidget from './HumanWidget.vue';
const route=useRoute(),store=useDigitalHumans();
const id=computed(()=>String(route.params.id));
const design=computed(()=>{
  if(store.removed[id.value])return;
  const local=store.records[id.value];
  return local ? (local.offlineAt ? undefined : local.published?.design) : readRelease(id.value,route.hash);
});
function resize(open:boolean) {
  if(window.parent!==window)window.parent.postMessage({type:'iov-human:size',open},'*');
}
onMounted(()=>resize(false));
watch(design,value=>{if(!value)resize(false);});
</script>
<template><main class="dh-embed"><HumanWidget v-if="design" :key="id" :design="design" @resize="resize"/><p v-else class="dh-unavailable">数字人尚未发布或不可用</p></main></template>
<style>
html:has(.dh-embed),body:has(.dh-embed){min-width:0;background:transparent;overflow:hidden}
.dh-embed{position:relative;width:100%;height:100dvh;background:transparent}
.dh-unavailable{font:13px/1.5 system-ui;color:#475569;padding:8px}
</style>
