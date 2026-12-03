<script lang="ts" setup>
defineProps<{start:string;end:string}>();
const emit=defineEmits<{'update:start':[value:string];'update:end':[value:string]}>();
</script>
<template><div class="flex min-h-[40px] items-center gap-2 rounded-md border border-[#deded9] bg-[#fbfbfa] px-3"><input :value="start" type="date" :max="end || undefined" class="w-[132px] bg-transparent py-2 text-sm text-slate-700 outline-none" aria-label="开始时间筛选" @input="emit('update:start',($event.target as HTMLInputElement).value)" /><span class="text-slate-300">至</span><input :value="end" type="date" :min="start || undefined" class="w-[132px] bg-transparent py-2 text-sm text-slate-700 outline-none" aria-label="结束时间筛选" @input="emit('update:end',($event.target as HTMLInputElement).value)" /></div></template>
<style scoped>input[type='date']{min-width:0}</style>
