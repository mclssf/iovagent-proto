<script lang="ts" setup>
import { computed, ref, watch } from 'vue';
import { agentWorkData } from '@/pinia/agentWork';
import { useTransportV2 } from '@/pinia/transportV2';
import { useAgentOpsStore } from '@/pinia/agentOps';
import PolicyEditor from './PolicyEditor.vue';
import ConfigConversation from './ConfigConversation.vue';
const work=agentWorkData();const store=useTransportV2();const ops=useAgentOpsStore();const tab=ref('项目实际配置');const editorEpoch=ref(0);
const owner=computed(()=>store.projectCustomers[work.currentProjectId]||'ent-demo');
watch(owner,()=>{store.selectCustomer(owner.value,ops.customers.find(c=>c.id===owner.value)?.name||'当前客户');},{immediate:true});
</script>
<template><div class="v2-page"><header><h1>客户与项目配置</h1><span class="muted">本地演示 · 客户侧</span></header><p>客户：{{store.customer.name}} · 当前项目：{{work.currentProject.name}}</p><nav><button v-for="t in ['项目实际配置','客户默认模板','自然语言调整']" :key="t" :class="{active:tab===t}" @click="tab=t">{{t}}</button></nav><PolicyEditor v-if="tab==='项目实际配置'" :key="`${work.currentProjectId}-${editorEpoch}`" :project-id="work.currentProjectId" customer-side/><PolicyEditor v-if="tab==='客户默认模板'" :key="`${owner}-${editorEpoch}`"/><ConfigConversation v-if="tab==='自然语言调整'" :project-id="work.currentProjectId"/><button @click="editorEpoch++">刷新已保存配置</button><p class="muted">现有项目保留独立配置；新建项目复制客户默认模板。自然语言调整也可从项目工作台发起。</p></div></template>
<style src="./transport.css"></style>
