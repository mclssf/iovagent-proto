<script lang="ts" setup>
import type { DispatchStop } from './dispatchDemo';
import PoiRoute from './PoiRoute.vue';
import VehicleDriverList from './VehicleDriverList.vue';

defineProps<{
  route: string;
  documentId?: string;
  stops?: DispatchStop[];
  waybillId: string;
  tags: string[];
  plates: string;
  drivers: string;
  carrier: string;
  unregisteredPlates?: string[];
}>();

</script>

<template>
  <section class="waybill-summary" aria-label="运单详情信息">
    <div class="waybill-summary-route"><span>线路</span><strong><PoiRoute review waybill-detail v-if="documentId && stops?.length" :document-id="documentId" :stops="stops" /><template v-else>{{ route || '—' }}</template></strong></div>
    <dl class="waybill-summary-fields">
      <div><dt>运单号</dt><dd>{{ waybillId || '—' }}</dd></div>
      <div><dt>标签</dt><dd class="waybill-summary-tags"><span v-for="tag in tags.filter(Boolean)" :key="tag" class="waybill-summary-tag">{{ tag }}</span><span v-if="!tags.some(Boolean)">—</span></dd></div>
      <div class="waybill-summary-wide"><dt>车牌号 / 司机</dt><dd><VehicleDriverList :plates="plates" :drivers="drivers" :unregistered-plates="unregisteredPlates" /></dd></div>
      <div class="waybill-summary-wide"><dt>承运商</dt><dd>{{ carrier || '—' }}</dd></div>
    </dl>
  </section>
</template>

<style scoped>
.waybill-summary{padding:14px 16px;color:#172b4d}.waybill-summary-route{display:flex;flex-direction:column;gap:3px;overflow-wrap:anywhere}.waybill-summary-route span{color:#64748b;font-size:11px}.waybill-summary-route strong{font-size:14px;font-weight:600;line-height:20px}.waybill-summary-fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:11px 16px;margin:12px 0 0}.waybill-summary-fields>div{min-width:0}.waybill-summary-fields dt{margin-bottom:3px;color:#64748b;font-size:11px}.waybill-summary-fields dd{margin:0;font-size:13px;font-weight:500;line-height:19px;overflow-wrap:anywhere}.waybill-summary-wide{grid-column:1/-1}.waybill-summary-tags{display:flex;flex-wrap:wrap;gap:6px 10px;align-items:center}.waybill-summary-tag{display:inline-block;padding:2px 6px;border-radius:4px;background:#eef4fb;color:#315d85;font-size:11px}@media(max-width:420px){.waybill-summary-fields{grid-template-columns:1fr}.waybill-summary-wide{grid-column:auto}}
</style>
