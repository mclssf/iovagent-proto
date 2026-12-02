<script lang="ts" setup>
import { computed } from 'vue';

import { ElMessage, ElMessageBox } from 'element-plus';

import { AREA_SOURCE_LABEL, AREA_STATUS_LABEL, formatRadius } from './mockData';
import { deleteSensitiveArea, setAreaStatus } from './sensitiveAreaStore';
import type { AreaLineRef } from './lineSensitiveStats';
import type { SensitiveArea } from './mockData';

const props = defineProps<{
  area: SensitiveArea;
  /** 途经该点位并产生停靠的线路（仅市到市维度，由父级过滤） */
  lineRefs: AreaLineRef[];
}>();

const emit = defineEmits<{
  back: [];
  edit: [];
  deleted: [];
}>();

const isAi = computed(() => props.area.source === 'ai');
const isPending = computed(() => props.area.source === 'ai' && props.area.status === 'pending');
const isIgnored = computed(() => props.area.status === 'ignored');

async function handleConfirm() {
  setAreaStatus(props.area.id, 'active');
  ElMessage.success(`已确认「${props.area.name}」生效`);
}

async function handleIgnore() {
  setAreaStatus(props.area.id, 'ignored');
  ElMessage.success(`已忽略「${props.area.name}」，不再计入线路关联与检索`);
  emit('back');
}

async function handleDelete() {
  try {
    await ElMessageBox.confirm(
      `将彻底删除「${props.area.name}」，删除后不可恢复。若只是暂时不想收到该点位报警，建议改用「忽略」。`,
      '彻底删除敏感区域',
      { type: 'warning', confirmButtonText: '彻底删除', cancelButtonText: '取消' },
    );
  } catch {
    return;
  }
  deleteSensitiveArea(props.area.id);
  ElMessage.success(`已彻底删除「${props.area.name}」`);
  emit('deleted');
}

function copyWaybill(text: string) {
  if (!navigator?.clipboard) {
    ElMessage.info(text);
    return;
  }
  navigator.clipboard.writeText(text).then(
    () => ElMessage.success(`已复制运单号 ${text}`),
    () => ElMessage.info(text),
  );
}
</script>

<template>
  <div class="flex h-full min-h-0 flex-col">
    <!-- 头部 -->
    <div class="shrink-0 border-b border-[#eeeeec] px-3 py-2.5">
      <div class="flex items-center gap-2">
        <button
          type="button"
          class="flex h-6 shrink-0 items-center gap-1 rounded-md border border-[#e3e3df] bg-white px-1.5 text-[11px] text-slate-600 transition hover:bg-[#f2f2ef] hover:text-slate-900"
          @click="emit('back')"
        >
          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6" /></svg>
          列表
        </button>
        <p class="min-w-0 flex-1 truncate text-[13px] font-semibold text-slate-900" :title="area.name">{{ area.name }}</p>
      </div>
      <div class="mt-1.5 flex flex-wrap items-center gap-1">
        <span
          class="rounded px-1.5 py-0.5 text-[10px] font-semibold"
          :class="isAi ? 'bg-violet-50 text-violet-700' : 'bg-red-50 text-red-700'"
        >{{ AREA_SOURCE_LABEL[area.source] }}</span>
        <span
          class="rounded px-1.5 py-0.5 text-[10px] font-semibold"
          :class="isPending ? 'bg-amber-50 text-amber-700' : isIgnored ? 'bg-slate-100 text-slate-500' : 'bg-emerald-50 text-emerald-700'"
        >{{ AREA_STATUS_LABEL[area.status] }}</span>
        <span class="rounded bg-[#f2f2ef] px-1.5 py-0.5 text-[10px] text-slate-600">半径 {{ formatRadius(area.radiusM) }}</span>
      </div>

      <!-- 核心指标：均为「该点位」口径，全面板唯一，不做跨线路加总 -->
      <div class="mt-2 grid grid-cols-3 gap-1.5">
        <div class="rounded-md border border-[#f0e2e2] bg-[#fdf8f8] px-2 py-1.5">
          <p class="text-[10px] text-slate-500">异常停靠运单</p>
          <p class="text-[15px] font-semibold leading-5 text-red-700">{{ area.discovery.waybillCount }} 单</p>
        </div>
        <div class="rounded-md border border-[#e9e9e5] bg-[#fbfbfa] px-2 py-1.5">
          <p class="text-[10px] text-slate-500">涉及车辆</p>
          <p class="text-[15px] font-semibold leading-5 text-slate-900">{{ area.discovery.vehicleCount }} 辆</p>
        </div>
        <div class="rounded-md border border-[#e9e9e5] bg-[#fbfbfa] px-2 py-1.5">
          <p class="text-[10px] text-slate-500">途经线路</p>
          <p class="text-[15px] font-semibold leading-5 text-slate-900">{{ lineRefs.length }} 条</p>
        </div>
      </div>
    </div>

    <div class="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-3">
      <!-- 途经线路明细：每条都是「该线路内」口径，不与点位级指标混算 -->
      <section>
        <div class="mb-1.5 flex items-baseline justify-between gap-2">
          <p class="text-xs font-semibold text-slate-900">途经线路明细</p>
          <span class="shrink-0 text-[10px] text-slate-400">市到市 · {{ lineRefs.length }} 条</span>
        </div>

        <ul v-if="lineRefs.length > 0" class="space-y-1">
          <li
            v-for="ref in lineRefs"
            :key="`${ref.mode}-${ref.line.id}`"
            class="rounded-md border border-[#e9e9e5] bg-white px-2 py-1.5"
          >
            <div class="flex items-center justify-between gap-2">
              <span class="min-w-0 flex-1 truncate text-[11px] font-medium text-slate-800">
                {{ ref.line.from }} → {{ ref.line.to }}
              </span>
              <span class="shrink-0 text-[10px] text-slate-500">
                停靠 <b class="font-semibold text-red-600">{{ ref.stops }}</b> 次
              </span>
            </div>
            <p class="mt-0.5 text-[10px] text-slate-400">
              该线运单 {{ ref.line.waybillCount.toLocaleString() }} 单，其中 {{ (ref.ratio * 100).toFixed(1) }}% 在此停靠
            </p>
          </li>
        </ul>
        <p v-else class="rounded-md border border-dashed border-[#e3e3df] px-2 py-3 text-[11px] leading-5 text-slate-400">
          暂无市到市线路在此点位产生停靠。上方异常停靠数据按该点位全部途经线路统计。
        </p>
      </section>

      <!-- 发现溯源 -->
      <section>
        <p class="mb-1.5 text-xs font-semibold text-slate-900">{{ isAi ? '识别溯源' : '录入溯源' }}</p>
        <div class="rounded-md border border-[#e9e9e5] bg-[#fbfbfa] px-2.5 py-2">
          <dl class="space-y-1.5 text-[11px]">
            <div class="flex gap-2">
              <dt class="w-[68px] shrink-0 text-slate-400">数据来源</dt>
              <dd class="min-w-0 flex-1 text-slate-700">{{ area.discovery.batch }}</dd>
            </div>
            <div class="flex gap-2">
              <dt class="w-[68px] shrink-0 text-slate-400">{{ isAi ? '命中规则' : '录入方式' }}</dt>
              <dd class="min-w-0 flex-1 text-slate-700">{{ area.discovery.rule }}</dd>
            </div>
            <div v-if="area.discovery.sampleWaybills.length" class="flex gap-2">
              <dt class="w-[68px] shrink-0 text-slate-400">运单样例</dt>
              <dd class="min-w-0 flex-1">
                <button
                  v-for="waybill in area.discovery.sampleWaybills"
                  :key="waybill"
                  type="button"
                  class="mr-1 mt-0.5 inline-block rounded border border-[#e3e3df] bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-600 transition hover:border-slate-400 hover:text-slate-900"
                  title="点击复制运单号"
                  @click="copyWaybill(waybill)"
                >
                  {{ waybill }}
                </button>
              </dd>
            </div>
          </dl>
        </div>
      </section>

      <!-- 基础信息 -->
      <section>
        <p class="mb-1.5 text-xs font-semibold text-slate-900">点位信息</p>
        <div class="rounded-md border border-[#e9e9e5] bg-[#fbfbfa] px-2.5 py-2">
          <dl class="space-y-1.5 text-[11px]">
            <div class="flex gap-2">
              <dt class="w-[68px] shrink-0 text-slate-400">经纬度</dt>
              <dd class="min-w-0 flex-1 font-mono text-slate-700">{{ area.lng.toFixed(6) }}, {{ area.lat.toFixed(6) }}</dd>
            </div>
            <div class="flex gap-2">
              <dt class="w-[68px] shrink-0 text-slate-400">所属区域</dt>
              <dd class="min-w-0 flex-1 text-slate-700">{{ area.region }}</dd>
            </div>
            <div class="flex gap-2">
              <dt class="w-[68px] shrink-0 text-slate-400">详细地址</dt>
              <dd class="min-w-0 flex-1 text-slate-700">{{ area.address }}</dd>
            </div>
            <div class="flex gap-2">
              <dt class="w-[68px] shrink-0 text-slate-400">{{ isAi ? '识别时间' : '录入时间' }}</dt>
              <dd class="min-w-0 flex-1 text-slate-700">{{ area.createdAt }}</dd>
            </div>
          </dl>
        </div>
      </section>
    </div>

    <!-- 操作区 -->
    <div class="shrink-0 border-t border-[#eeeeec] bg-[#fbfbfa] px-3 py-2.5">
      <div v-if="isPending" class="mb-2 flex items-center gap-2">
        <button
          type="button"
          class="h-8 flex-1 rounded bg-slate-900 text-xs font-medium text-white transition hover:bg-slate-800"
          @click="handleConfirm"
        >
          确认生效
        </button>
        <button
          type="button"
          class="h-8 flex-1 rounded border border-[#deded9] bg-white text-xs font-medium text-slate-600 transition hover:bg-[#f0f0ed]"
          @click="handleIgnore"
        >
          忽略
        </button>
      </div>
      <div class="flex items-center justify-between gap-2">
        <button
          type="button"
          class="text-[11px] text-red-600 transition hover:text-red-700"
          @click="handleDelete"
        >
          彻底删除
        </button>
        <button
          type="button"
          class="h-8 rounded border border-[#deded9] bg-white px-3.5 text-xs font-medium text-slate-700 transition hover:bg-[#f0f0ed]"
          @click="emit('edit')"
        >
          编辑
        </button>
      </div>
    </div>
  </div>
</template>
