<script lang="ts" setup>
import {computed,watch} from 'vue';
const props=defineProps<{start:string;end:string;min?:string;max?:string}>();
const emit=defineEmits<{'update:start':[value:string];'update:end':[value:string]}>();
const startMax=computed(()=>[props.end,props.max].filter(Boolean).sort()[0]);
const endMin=computed(()=>[props.start,props.min].filter(Boolean).sort().at(-1));
function update(field:'start'|'end',value:string){
  if(value){
    const lower=field==='end'?endMin.value:props.min;
    const upper=field==='start'?startMax.value:props.max;
    if(lower&&value<lower)value=lower;
    if(upper&&value>upper)value=upper;
  }
  if (field === 'start') emit('update:start', value);
  else emit('update:end', value);
  return value;
}
function onInput(field:'start'|'end',event:Event){const input=event.target as HTMLInputElement;input.value=update(field,input.value);}
watch(()=>[props.min,props.max],()=>{update('start',props.start);update('end',props.end);});
</script>
<template><div class="flex min-h-[40px] items-center gap-2 rounded-md border border-[#b9c2cd] bg-[#fbfbfa] px-3"><input :value="start" type="date" :min="min" :max="startMax" class="w-[132px] bg-transparent py-2 text-sm text-slate-700 outline-none" aria-label="开始时间筛选" @input="onInput('start',$event)" /><span class="text-slate-300">至</span><input :value="end" type="date" :min="endMin" :max="max" class="w-[132px] bg-transparent py-2 text-sm text-slate-700 outline-none" aria-label="结束时间筛选" @input="onInput('end',$event)" /></div></template>
<style scoped>input[type='date']{min-width:0}</style>
