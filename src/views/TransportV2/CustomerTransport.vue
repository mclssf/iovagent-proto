<script lang="ts" setup>
import { ref, watch } from 'vue';
import { useTransportV2 } from '@/pinia/transportV2';
import { useAgentOpsStore } from '@/pinia/agentOps';
import PolicyEditor from './PolicyEditor.vue';
const props=defineProps<{customerId?:string;initialSection?:string;hideNavigation?:boolean}>();
const store=useTransportV2();const ops=useAgentOpsStore();const section=ref(props.initialSection||'业务默认');
watch(()=>[props.customerId,props.initialSection],()=>{if(props.customerId)store.selectCustomer(props.customerId,ops.customers.find(c=>c.id===props.customerId)?.name||'当前客户');section.value=props.initialSection||'业务默认';},{immediate:true});
</script>
<template><section class="v2-page" style="height:auto"><nav v-if="!hideNavigation"><button @click="section='业务默认'">业务默认</button><button @click="section='通知策略'">通知配置</button></nav><PolicyEditor v-if="section==='业务默认'" :key="store.customer.id"/><section v-if="section==='通知策略'"><h2>通知配置</h2><p>通知触发与事件事实分开，确认异常才生成异常通知草稿。</p><label><input v-model="store.customer.policy.confirmNotification" type="checkbox"/>发送前确认</label><p>当前版本仅模拟草稿与回执，未接入真实渠道。</p></section></section></template>
<style src="./transport.css"></style>
