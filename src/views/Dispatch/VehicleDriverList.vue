<script lang="ts" setup>
import { computed, ref } from 'vue';
import { Icon } from '@packages/icon';
import { strokeIconPaths } from '@/views/AgentWork/strokeIconPaths';

const props = defineProps<{ plates: string; drivers: string; unregisteredPlates?: string[] }>();
const openPlate = ref('');
const vehicles = computed(() => {
  const plates = props.plates.split(/[、,，]/).map(value => value.trim()).filter(Boolean);
  const drivers = props.drivers.split(/[、,，]/).map(value => value.trim()).filter(Boolean);
  return plates.map((plate, index) => ({ plate, driver: drivers[index] || '—', unregistered: props.unregisteredPlates?.includes(plate) ?? false }));
});
</script>

<template>
  <span class="vehicle-driver-list">
    <span v-for="vehicle in vehicles" :key="vehicle.plate" class="vehicle-driver-item">
      <button v-if="vehicle.unregistered" type="button" class="vehicle-plate-warning" :aria-expanded="openPlate === vehicle.plate" :aria-label="`${vehicle.plate}，点击查看异常提示`" @click="openPlate = openPlate === vehicle.plate ? '' : vehicle.plate" @blur="openPlate = ''">
        <Icon :svg="strokeIconPaths.alert" :size="14" /><span>{{ vehicle.plate }}</span>
        <span v-if="openPlate === vehicle.plate" class="vehicle-plate-tooltip" role="status">车辆未入网</span>
      </button>
      <span v-else>{{ vehicle.plate }}</span>
      <span class="vehicle-driver-name">{{ vehicle.driver === '—' ? '司机暂无信息' : vehicle.driver }}</span>
    </span>
    <span v-if="!vehicles.length">—</span>
  </span>
</template>

<style scoped>
.vehicle-driver-list{display:flex;flex-wrap:wrap;gap:6px 10px;align-items:center}.vehicle-driver-item{display:inline-flex;align-items:center;gap:5px;min-width:0;flex-wrap:wrap}.vehicle-driver-item+.vehicle-driver-item{padding-left:10px;border-left:1px solid #d9e0e6}.vehicle-driver-name{color:#526887}.vehicle-plate-warning{position:relative;display:inline-flex;align-items:center;gap:3px;border:0;background:transparent;padding:0;color:#c43434;font:inherit;font-weight:600;cursor:pointer}.vehicle-plate-warning:focus-visible{outline:2px solid #2563eb;outline-offset:2px}.vehicle-plate-tooltip{position:absolute;z-index:2;top:calc(100% + 5px);left:0;padding:5px 8px;border-radius:4px;background:#253044;color:#fff;font-size:11px;font-weight:400;white-space:nowrap}
</style>
