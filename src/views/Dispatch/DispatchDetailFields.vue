<script lang="ts" setup>
import { computed } from 'vue';
import { ElPopover } from 'element-plus';
import type { DispatchScenario } from './dispatchScenarios';
import VehicleDriverList from './VehicleDriverList.vue';

const props = defineProps<{ dispatch: DispatchScenario }>();
const pickupStops = computed(() => props.dispatch.stops.filter(stop => stop.role === '提货'));
const deliveryStops = computed(() => props.dispatch.stops.filter(stop => stop.role === '卸货'));
const pickupCities = computed(() => [...new Set(pickupStops.value.map(stop => stop.city))].join('、'));
const deliveryCities = computed(() => [...new Set(deliveryStops.value.map(stop => stop.city))].join('、'));
</script>

<template>
  <dl class="dispatch-detail-fields">
    <div class="dispatch-detail-field">
      <dt>线路</dt>
      <dd class="dispatch-detail-route">
        <span>{{ pickupCities || '—' }}</span>
        <ElPopover trigger="click" placement="bottom-start" :width="250">
          <template #reference><button type="button" class="dispatch-stop-count" :aria-label="`查看${dispatch.id}提货地点`">（{{ pickupStops.length }} 处）</button></template>
          <div class="dispatch-stop-popover"><strong>提货地点</strong><ul><li v-for="stop in pickupStops" :key="stop.id">{{ stop.name }}</li></ul></div>
        </ElPopover>
        <b aria-hidden="true">→</b>
        <span>{{ deliveryCities || '—' }}</span>
        <ElPopover trigger="click" placement="bottom-start" :width="250">
          <template #reference><button type="button" class="dispatch-stop-count" :aria-label="`查看${dispatch.id}卸货地点`">（{{ deliveryStops.length }} 处）</button></template>
          <div class="dispatch-stop-popover"><strong>卸货地点</strong><ul><li v-for="stop in deliveryStops" :key="stop.id">{{ stop.name }}</li></ul></div>
        </ElPopover>
      </dd>
    </div>
    <div class="dispatch-detail-field"><dt>车牌号 / 司机</dt><dd><VehicleDriverList :plates="dispatch.plate" :drivers="dispatch.driver" :unregistered-plates="dispatch.unregisteredPlates" /></dd></div>
    <div class="dispatch-detail-field"><dt>承运商</dt><dd>{{ dispatch.carrier || '—' }}</dd></div>
  </dl>
</template>

<style scoped>
.dispatch-detail-fields{display:grid;gap:10px;margin:10px 0 0;padding-top:10px;border-top:1px solid #e6eae8}.dispatch-detail-field{min-width:0}.dispatch-detail-field dt{margin-bottom:3px;color:#64748b;font-size:11px}.dispatch-detail-field dd{margin:0;color:#263e50;font-size:12px;line-height:19px;overflow-wrap:anywhere}.dispatch-detail-route{display:flex;align-items:center;flex-wrap:wrap;gap:2px;font-weight:600}.dispatch-detail-route b{margin:0 6px;color:#8497a5;font-size:14px;font-weight:400}
</style>
