<script lang="ts" setup>
import PoiRoute from './PoiRoute.vue';
import type { DispatchScenario } from './dispatchScenarios';
import VehicleDriverList from './VehicleDriverList.vue';

defineProps<{ dispatch: DispatchScenario }>();
</script>

<template>
  <dl class="dispatch-detail-fields">
    <div class="dispatch-detail-field">
      <dt>线路</dt>
      <dd class="dispatch-detail-route">
        <PoiRoute review :document-id="dispatch.id" :stops="dispatch.stops" />
      </dd>
    </div>
    <div class="dispatch-detail-field"><dt>车牌号 / 司机</dt><dd><VehicleDriverList :plates="dispatch.plate" :drivers="dispatch.driver" :unregistered-plates="dispatch.unregisteredPlates" /></dd></div>
    <div class="dispatch-detail-field"><dt>承运商</dt><dd>{{ dispatch.carrier || '—' }}</dd></div>
  </dl>
</template>

<style scoped>
.dispatch-detail-fields{display:grid;gap:10px;margin:10px 0 0;padding-top:10px;border-top:1px solid #e6eae8}.dispatch-detail-field{min-width:0}.dispatch-detail-field dt{margin-bottom:3px;color:#64748b;font-size:11px}.dispatch-detail-field dd{margin:0;color:#263e50;font-size:12px;line-height:19px;overflow-wrap:anywhere}.dispatch-detail-route{display:flex;align-items:center;flex-wrap:wrap;gap:2px;font-weight:600}.dispatch-detail-route b{margin:0 6px;color:#8497a5;font-size:14px;font-weight:400}
</style>
