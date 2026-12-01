<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { Icon } from '@packages/icon';
import { strokeIconPaths as icons } from '../AgentWork/strokeIconPaths';
import { report, type Board, type Design } from './model';
const props=defineProps<{design:Design;board:Board}>();
const data=computed(()=>report(props.design,props.board));
const query=ref('');
watch(()=>props.board.id,()=>{query.value='';});
const rows=computed(()=>data.value.rows.filter(r=>!props.board.searchable||r.name.includes(query.value.trim())));
const max=computed(()=>Math.max(1,...rows.value.map(r=>r.value)));
const points=computed(()=>rows.value.map((r,i)=>[12+256*i/Math.max(1,rows.value.length-1),75-r.value/max.value*61]));
function download(){
  const csv=[props.board.group+','+data.value.label,...rows.value.map(r=>r.name+','+r.value)].join('\r\n');
  const url=URL.createObjectURL(new Blob(['\uFEFF'+csv],{type:'text/csv;charset=utf-8'}));
  const a=document.createElement('a');a.href=url;a.download=props.board.name+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
</script>
<template>
  <section class="dh-board">
    <h3>{{board.name}}</h3>
    <p class="dh-muted">{{design.projectName}} · 近 {{board.days}} 天 · {{board.group}}分组</p>
    <div class="dh-metrics"><div v-for="[label,value] in data.metrics" :key="label"><small>{{label}}</small><strong>{{value}}</strong></div></div>
    <h4>{{ data.label }}分布</h4>
    <div v-if="board.searchable||board.downloadable" class="dh-board-tools"><input v-if="board.searchable" v-model="query" type="search" :aria-label="'搜索'+board.group" :placeholder="'搜索'+board.group"/>
      <button v-if="board.downloadable" class="dh-btn" @click="download"><Icon :svg="icons.download" :size="13"/>导出</button></div>
    <p v-if="!design.total" class="dh-empty">当前项目暂无运单</p>
    <p v-else-if="!rows.length" class="dh-empty">没有匹配的分组</p>
    <table v-else-if="board.chart==='表格'" class="dh-table"><thead><tr><th>{{board.group}}</th><th>{{data.label}}</th></tr></thead><tbody><tr v-for="r in rows" :key="r.name"><td>{{r.name}}</td><td>{{r.value}} 单</td></tr></tbody></table>
    <template v-else-if="board.chart==='趋势图'">
      <svg viewBox="0 0 280 88" class="dh-line" role="img" :aria-label="rows.map(r=>r.name+' '+r.value+' 单').join('、')">
        <path d="M10 75H270 M10 45H270 M10 15H270" fill="none" stroke="#e5e9ea" />
        <polyline :points="points.map(p=>p.join(',')).join(' ')" fill="none" stroke="var(--dh-accent)" stroke-width="3" />
        <circle v-for="(p,i) in points" :key="i" :cx="p[0]" :cy="p[1]" r="3" fill="var(--dh-accent)"/>
      </svg>
      <div class="dh-legend"><span v-for="r in rows" :key="r.name">{{r.name}} · {{r.value}}</span></div>
    </template>
    <div v-else class="dh-bars"><div v-for="r in rows" :key="r.name"><span>{{r.name}}</span><i><b :style="{width:r.value/max*100+'%'}"/></i><strong>{{r.value}}</strong></div></div>
    <p v-if="board.kind==='risk'" class="dh-muted">疑似流向异常需结合签收地和授权区域核查。</p>
  </section>
</template>
