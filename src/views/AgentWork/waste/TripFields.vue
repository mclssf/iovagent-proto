<script setup lang="ts">
import { computed } from 'vue';
import { useWaste } from '@/pinia/solidWaste';
import { balance, chinaTime, receiptStatus, type Trip } from './records';
import Review from './Review.vue';

const props = defineProps<{ trip: Trip }>();
const waste = useWaste();
const t = props.trip;
const receiptRows = computed(() => waste.uploads.get(t.id) || []);
const diff = balance(t);
</script>

<template>
  <div class="fields text-xs leading-5 text-slate-700">
    <details>
      <summary>固废信息 · {{ t.material }} / {{ t.weight.toFixed(2) }} 吨</summary>
      <p>华东一厂 · {{ t.material === '炉渣' ? '2 号机组 · 渣仓' : t.material === '粉煤灰' ? '1 号机组 · 3 号灰库' : '1 号机组 · 石膏库' }}</p>
      <p>装车批次：ZC-{{ t.id }} · 合同：HT-{{ t.receiver.name }}</p>
      <p>约定接收：{{ t.receiver.name }} · {{ t.acceptance }}</p>
      <p>签收单位：{{ t.acceptance === '已签收' ? t.receiver.name : '—' }} · 经办人：陈敏</p>
      <p>出门凭证：MJ-{{ t.id }} · 回单：{{ t.acceptance === '已签收' ? 'HD-'+t.id : '—' }}</p>
    </details>
    <details>
      <summary>收发磅单 · {{ diff.label }}</summary>
      <p>出厂磅单 F-{{ t.id }} · {{ t.weight.toFixed(2) }} 吨</p>
      <p v-if="t.conflict">收方 S-{{ t.id }}-01、S-{{ t.id }}-02 两次称重，待确认有效磅次。</p>
      <p v-else>收方磅单 {{ t.received == null ? '—' : 'S-'+t.id+' · '+t.received.toFixed(2)+' 吨' }}</p>
      <p>差率 {{ diff.percent == null ? '—' : diff.percent.toFixed(2)+'%' }} · 合同容差 {{ t.tolerance.toFixed(2) }}%</p>
      <p v-if="t.id==='GF-016'">F-GF-016-01 已作废 · 计量员复磅后以 F-GF-016 为准</p>
    </details>
    <details>
      <summary>环保记录 · {{ waste.receiptSummary(t.id) }}</summary>
      <div v-for="row in receiptRows" :key="row.id" class="mb-2 border-l-2 border-slate-200 pl-2">
        <strong>{{ row.platform }} · {{ row.item }} · {{ receiptStatus(row) }}</strong>
        <p>应传 {{ chinaTime(row.due) }} · {{ row.owner }}</p>
        <p v-for="(a,i) in row.attempts" :key="i">{{ chinaTime(a.at) }} {{ a.status }} {{ a.reason }}
          <span v-if="a.status!=='待回执'"> · HZ-{{ row.id }}-{{ i+1 }}</span></p>
        <button v-if="receiptStatus(row)==='失败'" class="text-blue-700" @click="waste.confirmReceipt(row)">补录成功回执</button>
      </div>
    </details>
    <Review v-if="waste.reviews[t.id]" :record="waste.reviews[t.id]" class="py-3" />
  </div>
</template>

<style scoped>
.fields { margin-bottom: 10px; }
details { padding: 7px 0; border-bottom: 1px solid #e5eaf2; }
summary { cursor: pointer; color: #244363; font-weight: 500; }
details[open] summary { margin-bottom: 6px; }
</style>
