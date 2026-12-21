<script lang="ts" setup>
import type { EventListeners } from '@/views/AgentWork/interface';
const model=defineModel<EventListeners>({required:true});
</script>
<template><section class="listener-editor"><h2>监听事件配置</h2><p class="muted">关闭后不再采集新事件；历史事件保留。位置、白名单和距离在研判配置中处理。</p>
<fieldset><legend><label><input type="checkbox" v-model="model.fence.enabled"/>围栏事件</label></legend><div class="listener-fields"><label v-for="item in [{role:'装货',name:'装货地'},{role:'卸货',name:'卸货地'},{role:'必经',name:'必经点'},{role:'建议',name:'建议途经点'},{role:'限制',name:'限制点'}]" :key="item.role"><input type="checkbox" v-model="model.fence.roles" :value="item.role" :disabled="!model.fence.enabled"/>{{item.name}}</label></div></fieldset>
<fieldset><legend><label><input type="checkbox" v-model="model.system.enabled"/>客户系统事件同步</label></legend><div class="listener-fields"><label v-for="action in (['发车','到达','信息调整'] as const)" :key="action"><input type="checkbox" v-model="model.system.actions" :value="action" :disabled="!model.system.enabled"/>{{action}}</label></div></fieldset></section></template>