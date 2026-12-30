<script setup lang="ts">
import { computed, ref } from 'vue';
import { Icon } from '@packages/icon';
import AppDialog from '@/components/AppDialog.vue';
import { strokeIconPaths as icons } from '../AgentWork/strokeIconPaths';
import { available, library } from './metricReview';
import type { Board } from './model';

const props=defineProps<{board:Board; codes?:number[]}>();
const open=ref(false);
type Entry={name:string;rule:string;status?:string};

const entries=computed<Entry[]>(()=>{
  const b=props.board;
  if(b.requirements)return b.requirements.filter(available).map(m=>({
    name:m.name,
    rule:m.rule||'尚未填写统计口径',
    status:''
  }));
  if(b.kind!=='waybill')return legacyEntries(b);
  const rows:Entry[]=[];
  for(const code of props.codes||[]){
    const entry=library[code-1];
    if(entry&&!rows.some(r=>r.name===entry.name))rows.push(entry);
  }
  return rows;
});

function legacyEntries(b:Board):Entry[]{
  const arrived={name:'已到货',rule:'统计期内已到达目的地的运单数。'};
  const grouped='按'+b.group+'分组统计';
  if(b.kind==='arrival')return [
    {name:'到货准时率',rule:'准时到货运单数 ÷ 已到货运单数 × 100%。'},arrived,
    {name:'延迟到货',rule:'已到货运单数减去准时到货运单数。'},
    {name:'准时到货分布',rule:grouped+'准时到货的运单数。'}
  ];
  if(b.kind==='risk')return [
    {name:'待核查运单',rule:'统计期内识别为疑似风险、需要核查的运单数。'},
    {name:'风险占比',rule:'待核查运单数 ÷ 统计运单数 × 100%。'},
    {name:'统计运单',rule:'统计期内纳入分析的运单总数。'},
    {name:'疑似风险分布',rule:grouped+'待核查运单数。'}
  ];
  return [
    {name:'发货总量',rule:'统计期内已发货的运单总数。'},arrived,
    {name:'运输中',rule:'发货总量减去已到货运单数。'},
    {name:'发货量分布',rule:grouped+'发货运单数。'}
  ];
}
</script>

<template>
  <button type="button" class="guide-trigger" aria-haspopup="dialog" @click="open=true">
    <Icon :svg="icons.book" :size="14"/>指标说明
  </button>
  <AppDialog v-model="open" title="指标说明" width="min(540px,94vw)" destroy-on-close>
    <div class="guide-title">{{board.name}} · {{entries.length}} 项指标</div>
    <dl class="definitions" tabindex="0" aria-label="指标口径">
      <div v-for="entry in entries" :key="entry.name">
        <dt>{{entry.name}}<span v-if="entry.status">{{entry.status}}</span></dt>
        <dd>{{entry.rule}}</dd>
      </div>
    </dl>
  </AppDialog>
</template>

<style scoped>
.guide-trigger{display:inline-flex;align-items:center;gap:5px;white-space:nowrap;cursor:pointer;border:1px solid var(--rule,#dbe4df);border-radius:5px;padding:6px 9px;font-size:12px;color:inherit;background:var(--paper-bg,white)}
.guide-trigger:hover{color:var(--dh-accent);border-color:currentColor}
.guide-title,.definitions{overflow-wrap:anywhere;line-height:1.6;font-size:13px;color:#586779}
.guide-title{padding-bottom:10px;border-bottom:1px solid #e3e8ef}
.definitions{margin:0;max-height:60dvh;overflow:auto;overscroll-behavior:contain}
.definitions>div{padding:12px 8px 12px 0}
.definitions>div+div{border-top:1px solid #edf0f4}
dt{font-weight:600;color:#1c293b;font-size:14px}
dt span{display:inline-block;margin-left:8px;padding:1px 6px;font-size:12px;font-weight:400;color:#88520c;background:#fff3de;border-radius:4px}
dd{margin:4px 0 0;white-space:pre-line}
</style>
