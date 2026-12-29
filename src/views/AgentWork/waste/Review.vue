<script setup lang="ts">
import { computed, ref } from 'vue';
import { ElCheckbox, ElInput, ElSelect, ElOption, ElMessage } from 'element-plus';
import { useWaste } from '@/pinia/solidWaste';
import { chinaTime, dateOf, minute } from './records';
import { phase, type Conclusion, type Review } from './risk';

const props = defineProps<{ record: Review }>();
const waste = useWaste();
const evidence = ref('');
const result = ref<Conclusion>('合理停靠');
const extra = ref(false);
const until = ref('');
const purpose = ref('');
const minutesLeft = computed(() => Math.ceil((props.record.deadline - waste.now) / minute));
function submit() {
  const permit = extra.value && result.value === '合理停靠';
  if (permit && (!purpose.value.trim() || until.value < dateOf(waste.now))) return ElMessage.warning('请填写停靠用途及有效期');
  waste.conclude(props.record, result.value, evidence.value, permit ? { purpose: purpose.value.trim(), until: until.value }
    : extra.value && result.value === '异常去向已核实' ? 'focus' : undefined);
  evidence.value = '';
  extra.value = false;
  ElMessage.success(props.record.closed ? '核查已办结' : '已保存，继续跟进');
}
</script>

<template>
  <section class="review text-xs leading-5 text-slate-700">
    <div class="flex flex-wrap items-center gap-2">
      <strong class="text-[13px] text-slate-900">{{ record.order }} · {{ phase(record) }}</strong>
      <span v-if="!record.taken && minutesLeft > 0" class="text-amber-800">{{ minutesLeft }} 分钟后升级</span>
      <button v-if="!record.taken" class="primary ml-auto" @click="waste.take(record)">接手核查</button>
    </div>
    <p class="my-1">{{ chinaTime(record.at) }} 预警 · {{ record.reason }}</p>
    <details v-for="(n,i) in record.notices" :key="i" class="py-0.5">
      <summary class="cursor-pointer">
        {{ n.level }} · {{ n.phone }} · <span :class="n.status === '已送达' ? 'text-green-700' : 'text-red-700'">短信{{ n.status }}</span>
      </summary>
      <p class="mt-1 rounded bg-slate-50 p-2">{{ n.body }}<br>{{ chinaTime(n.at) }} {{ n.status === '已送达' ? '已提交 · 已送达' : n.reason }}</p>
      <button v-if="n.status !== '已送达' && !record.closed && !record.notices.slice(i+1).some(m=>m.level===n.level)" class="text-blue-700" @click="waste.retry(record,i)">重试短信</button>
    </details>
    <p v-for="(log,i) in record.history" :key="i" class="mt-2 break-words border-l-2 border-slate-200 pl-2">
      {{ chinaTime(log.time) }} · {{ log.operator }}<br>{{ log.text }}
    </p>
    <form v-if="record.taken && !record.closed" class="mt-3 grid gap-2" @submit.prevent="submit">
      <ElInput v-model="evidence" type="textarea" :rows="2" maxlength="500" aria-label="核查依据" placeholder="填写核查依据、凭证号或下一步安排" />
      <ElSelect v-model="result" aria-label="核查结论" @change="extra = false">
        <ElOption v-for="option in ['合理停靠','异常去向已核实','证据不足继续跟进']" :key="option" :label="option" :value="option" />
      </ElSelect>
      <ElCheckbox v-if="result !== '证据不足继续跟进'" v-model="extra">{{ result === '合理停靠' ? '登记为本项目该物料的正常停靠区' : '设为重点关注点位' }}</ElCheckbox>
      <template v-if="extra && result === '合理停靠'">
        <ElInput v-model="purpose" maxlength="70" placeholder="停靠用途" aria-label="停靠用途" />
        <label>有效至 <input v-model="until" type="date" class="rounded border border-slate-300 p-1" :min="dateOf(waste.now)"></label>
      </template>
      <button type="submit" class="primary justify-self-start" :disabled="!evidence.trim()">保存结论</button>
    </form>
  </section>
</template>
<style scoped>
.primary { background: #101828; color: white; padding: 5px 12px; border-radius: 6px; }
.primary:hover { background: #334155; }
.primary:disabled { opacity: .45; cursor: not-allowed; }
.review { overflow-wrap: anywhere; }
.review form { grid-template-columns: minmax(0,1fr); }
</style>
