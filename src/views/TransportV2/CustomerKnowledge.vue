<script lang="ts" setup>
import { computed, ref } from 'vue';
import { useAgentOpsStore } from '@/pinia/agentOps';
import PoiPanel from './PoiPanel.vue';
import CustomerTransport from './CustomerTransport.vue';
import ConfigConversation from './ConfigConversation.vue';
const props=defineProps<{customerId:string;projectId?:string;linkPoi?:boolean}>();const emit=defineEmits<{openPoi:[]}>();
const ops=useAgentOpsStore();const customer=computed(()=>ops.customers.find(c=>c.id===props.customerId));const tab=ref('客户信息');
const sections:Record<string,string>={'默认配置':'业务默认','通知配置':'通知策略'};
</script>
<template><section class="v2-page" style="height:auto"><header><h2>客户知识库 · {{customer?.name||'当前客户'}}</h2></header><nav><button v-for="t in ['客户信息','默认配置','POI','通知配置','自然语言调整']" :key="t" :class="{active:tab===t}" @click="tab=t">{{t}}</button></nav><section v-if="tab==='客户信息'"><p>客户：{{customer?.name}}</p><p>客户标识：{{customer?.cid}}</p><p>开通类型：{{customer?.activationType}}</p><p>合同：{{customer?.contractStart}} — {{customer?.contractEnd}}</p><p class="muted">演示客户资料；默认配置、地点和业务规则按客户归档，项目实际配置在项目详情维护。</p></section><template v-else-if="tab==='POI'&&linkPoi"><p>客户地点就是 POI：装货地、卸货地、必经点、建议途经点、限制点和白名单统一展示。</p><button @click="emit('openPoi')">打开 POI</button></template><PoiPanel v-else-if="tab==='POI'" :customer-id="customerId"/><ConfigConversation v-else-if="tab==='自然语言调整'" :project-id="projectId||''" :customer-id="customerId" scope="客户默认"/><CustomerTransport v-else :key="`${customerId}-${tab}`" :customer-id="customerId" :initial-section="sections[tab]||'业务默认'" hide-navigation/></section></template>
<style src="./transport.css"></style>
