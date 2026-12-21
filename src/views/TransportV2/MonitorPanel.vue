<script lang="ts" setup>
import { computed } from 'vue';
import { useRouter } from 'vue-router';
import { useTransportV2 } from '@/pinia/transportV2';
import { agentWorkData } from '@/pinia/agentWork';
const store = useTransportV2(); const work = agentWorkData(); const router = useRouter();
const orders = computed(() => store.orders.filter(o => o.projectId === work.currentProjectId));
function retry(id: string) { const o=store.orders.find(o=>o.id===id); if(o&&!o.monitoringSession?.stoppedAt) { o.monitor='运行中'; store.logs.unshift(`${id} 重试成功，演示数据覆盖未伪造更新`); } }
</script>
<template><section class="v2-page" style="height:auto"><header><h2>系统监听 · 本地演示</h2><span>与业务任务分开；不代表车机在线</span></header><div class="v2-table"><table><thead><tr><th>运单</th><th>状态</th><th>数据覆盖截至</th><th>历史</th><th>操作</th></tr></thead><tbody><tr v-for="o in orders" :key="o.id"><td><button @click="router.push({path:'/index/transport/detail',query:{orderId:o.id}})">{{ o.id }}</button><small>{{ o.scenario }}</small></td><td>{{ o.monitor }}</td><td>{{ o.coverage }}</td><td>{{ o.history }}</td><td><button :disabled="o.phase==='已结束'||!!o.monitoringSession?.stoppedAt" @click="o.monitor=o.monitor==='运行中'?'已暂停':'运行中'">{{ o.monitor==='运行中'?'暂停':'恢复' }}</button><button :disabled="o.phase==='已结束'||!!o.monitoringSession?.stoppedAt" @click="o.monitor='失败'">模拟取数失败</button><button v-if="o.monitor==='失败'" @click="retry(o.id)">重试</button></td></tr></tbody></table></div></section></template>
<style src="./transport.css"></style>
