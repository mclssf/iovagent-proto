<script setup lang="ts">
import { ref } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
const props=defineProps<{id:string;buttonOnly?:boolean}>();
const value=ref<HTMLElement>();
async function copy(){
  try{await navigator.clipboard.writeText(props.id);ElMessage.success('页面 ID 已复制');}
  catch{
    if(props.buttonOnly){
      await ElMessageBox.alert(props.id,'请手动复制页面 ID',{confirmButtonText:'关闭'}).catch(()=>{});
      return;
    }
    if(value.value){const range=document.createRange();range.selectNodeContents(value.value);const selection=window.getSelection();selection?.removeAllRanges();selection?.addRange(range);}
    ElMessage.info('请手动复制已选中的页面 ID。');
  }
}
</script>
<template>
  <button v-if="buttonOnly" type="button" class="dh-btn" :title="id" @click="copy">复制页面 ID</button>
  <span v-else class="dh-page-id"><code ref="value">{{id}}</code><button type="button" class="dh-link" aria-label="复制页面 ID" title="复制页面 ID" @click="copy">复制</button></span>
</template>
<style scoped>
.dh-page-id{display:inline-flex;align-items:center;gap:8px;max-width:100%;vertical-align:middle}
.dh-page-id code{overflow-wrap:anywhere;white-space:normal;max-width:26ch;font-size:12px;user-select:all}
.dh-page-id button{flex:none}
</style>
