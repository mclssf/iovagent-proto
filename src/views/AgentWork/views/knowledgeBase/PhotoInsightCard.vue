<script lang="ts" setup>
import { computed } from 'vue';
import {
  contractCard, contractFakeText,
  type ContractHit, type InsightCls, type PhotoInsight,
} from './photoInsights';

/**
 * 照片/视频 AI 识别卡。审核台详情与点击预览共用本组件。
 *
 * 三种模式（航哥 2026-12-01）——**字段名一律中文**，界面上不出现接口英文字段名：
 *  · legacy：旧版页签的原五段式呈现，原样保留不动。
 *  · hover ：鼠标悬停。**只给重点信息**——审批员悬停一张图只需回答四件事：
 *            这张图能不能用、读出了什么、值对不对、有问题是为什么。
 *            非重点字段（文件名 / 拍摄节点 / 文件类型）不显示；
 *            默认态不占行（valid=true 的「有效材料」、fake 的「未检出」都不显示，
 *            与「合格不打角标」同一个道理——满屏信息等于没有信息）。
 *            OCR 只给前 3 行，超出提示「点击查看全文」。
 *  · full  ：点击预览后的右栏。**全部重要内容**，可上下滑动，OCR 全文不截断。
 */
const props = withDefaults(defineProps<{
  insight: PhotoInsight | null;
  label: string;
  mode?: 'hover' | 'full';
  fileName?: string;
  isVideo?: boolean;
}>(), { mode: 'hover', fileName: '', isVideo: false });

/** 契约投影视图：hover / full 两种模式共用同一份数据，只是展示密度不同 */
const cc = computed(() => (props.insight
  ? contractCard(props.insight, props.fileName, props.label, props.isVideo)
  : null));

/** 悬停时 OCR 只显示前 3 行，其余引导点击预览看全文（航哥 2026-12-01） */
const OCR_PREVIEW_LINES = 3;
const ocrPreview = computed(() => (cc.value?.ocr ?? []).slice(0, OCR_PREVIEW_LINES));
const ocrRest = computed(() => Math.max(0, (cc.value?.ocr?.length ?? 0) - OCR_PREVIEW_LINES));

/** 契约 attr 归因码 → 中文。这是"AI 没读出来"与"画面本来就没有"的分水岭，必须让审批员看懂 */
const ATTR_LABEL: Record<string, string> = {
  A1: '画面确无此项', A2: '成像不达标', A3: '构图受限', A4: '识别失败',
};

/** 三态徽章配色。noNeed 与 unclassified 都是「不参与核验」，但成因与责任方不同：
 *  noNeed（无需识别）= 审核范围没有 / 能力未上线 → 配置问题，琥珀（提示运营）
 *  unclassified（无归类）= 压根认不出是什么 → 上传内容问题，灰虚线（弱化、仅归档） */
const CLS_TONE: Record<InsightCls, string> = {
  verify: 'border-sky-300/40 bg-sky-400/15 text-sky-200',
  noNeed: 'border-amber-300/40 bg-amber-400/15 text-amber-200',
  unclassified: 'border-dashed border-slate-400/50 bg-slate-400/10 text-slate-400',
};
/** 比对结果（契约 hit 五值）配色：一致绿 / 不一致红 / 未识别出·无基准琥珀 / 不适用灰 */
const CONTRACT_HIT_TONE: Record<ContractHit, string> = {
  一致: 'text-emerald-300', 不一致: 'text-red-300',
  未识别出: 'text-amber-300', 无基准: 'text-amber-300', 不适用: 'text-slate-400',
};
const VERDICT_TONE: Record<string, string> = {
  合格: 'text-emerald-300', 不合格: 'text-red-300', 存疑: 'text-amber-300', 不适用: 'text-slate-400',
};
/** 作废成因中文（契约 fake.duplicate） */
const DUP_LABEL: Record<string, string> = {
  none: '', sameGroup: '同组重复', crossGroup: '跨组重复',
};
</script>

<template>
  <div
    class="flex shrink-0 flex-col gap-1.5 rounded-md bg-slate-800/80 p-2.5"
    :class="[
      mode === 'full' ? 'w-[336px] max-h-[80vh] overflow-y-auto self-start' : 'w-[288px] self-stretch overflow-hidden',
    ]"
  >
    <template v-if="insight">
      <!-- ══════════ hover / full：中文字段名 + 契约投影 ══════════ -->
      <template v-if="cc">
        <!-- 标题：材料类型 · 子类型 + 装卸货侧 / 审核范围徽章（身份信息压成一行，不各占一行） -->
        <div class="flex items-start justify-between gap-2">
          <p class="min-w-0 text-xs font-semibold leading-5 text-white">
            {{ cc.kind }}<span v-if="cc.sub" class="ml-1 font-normal text-slate-300">· {{ cc.sub }}</span>
          </p>
          <div class="flex shrink-0 items-center gap-1">
            <span v-if="cc.phase" data-testid="phase-tag"
              class="rounded border border-white/20 bg-white/10 px-1.5 py-px text-[10px] leading-4 text-slate-200">{{ cc.phase }}</span>
            <span data-testid="cls-tag" class="rounded border px-1.5 py-px text-[10px] leading-4"
              :class="CLS_TONE[insight.cls]">{{ cc.cls }}</span>
          </div>
        </div>
        <p class="text-[11px] leading-4 text-sky-100">{{ cc.desc }}</p>

        <!-- 重点：图片质量 / 图级结论 / 问题原因 -->
        <div class="rounded border border-white/10 bg-slate-900/60 p-1.5">
          <p class="flex items-baseline justify-between gap-2 text-[11px] leading-5">
            <span class="shrink-0 text-slate-400">图片质量</span>
            <span class="min-w-0 break-all text-right text-slate-100" data-testid="c-quality">{{ cc.quality }}</span>
          </p>
          <p class="flex items-baseline justify-between gap-2 text-[11px] leading-5">
            <span class="shrink-0 text-slate-400">图级结论</span>
            <span class="min-w-0 break-all text-right font-medium" :class="VERDICT_TONE[cc.verdict]"
              data-testid="c-verdict">{{ cc.verdict }}</span>
          </p>
          <!-- 问题原因：没有问题时不占行（[] 空数组不该给审批员看） -->
          <p v-if="cc.issues.length" class="flex items-baseline justify-between gap-2 text-[11px] leading-5">
            <span class="shrink-0 text-slate-400">问题原因</span>
            <span class="min-w-0 break-all text-right text-red-300" data-testid="c-issues">
              <template v-for="(iss, i) in cc.issues" :key="i">{{ i ? '；' : '' }}{{ iss.code }}<template v-if="iss.field"> {{ iss.field }}</template> {{ iss.text }}</template>
            </span>
          </p>
          <!-- 有效材料：默认态不显示，只有废弃了才提示（并写明作废原因） -->
          <p v-if="!cc.valid" class="flex items-baseline justify-between gap-2 text-[11px] leading-5">
            <span class="shrink-0 text-slate-400">有效材料</span>
            <span class="min-w-0 break-all text-right text-red-300" data-testid="c-valid">
              否 · {{ DUP_LABEL[cc.fake.duplicate] || '不参与核验' }}已废弃，不计入实到张数
            </span>
          </p>
          <!-- 作假判定：未检出是默认态不显示；检出了必须醒目 -->
          <p v-if="contractFakeText(cc.fake) !== '未检出'" class="flex items-baseline justify-between gap-2 text-[11px] leading-5">
            <span class="shrink-0 text-slate-400">作假判定</span>
            <span class="min-w-0 break-all text-right text-red-300" data-testid="c-fake">{{ contractFakeText(cc.fake) }}</span>
          </p>
          <!-- full 模式补齐：文件名 / 拍摄节点 / 文件类型（悬停时这些是噪音，点击看大图时才需要） -->
          <template v-if="mode === 'full'">
            <p class="flex items-baseline justify-between gap-2 text-[11px] leading-5">
              <span class="shrink-0 text-slate-400">文件名</span>
              <span class="min-w-0 break-all text-right text-slate-200" data-testid="c-id">{{ cc.id }}</span>
            </p>
            <p class="flex items-baseline justify-between gap-2 text-[11px] leading-5">
              <span class="shrink-0 text-slate-400">拍摄节点</span>
              <span class="min-w-0 break-all text-right text-slate-200">{{ cc.slot }}</span>
            </p>
            <p class="flex items-baseline justify-between gap-2 text-[11px] leading-5">
              <span class="shrink-0 text-slate-400">文件类型</span>
              <span class="min-w-0 break-all text-right text-slate-200">{{ cc.type }}</span>
            </p>
            <p v-if="cc.valid" class="flex items-baseline justify-between gap-2 text-[11px] leading-5">
              <span class="shrink-0 text-slate-400">有效材料</span>
              <span class="min-w-0 break-all text-right text-slate-200">是</span>
            </p>
            <p v-if="contractFakeText(cc.fake) === '未检出'" class="flex items-baseline justify-between gap-2 text-[11px] leading-5">
              <span class="shrink-0 text-slate-400">作假判定</span>
              <span class="min-w-0 break-all text-right text-slate-400">未检出</span>
            </p>
          </template>
        </div>

        <!-- 识别信息：骨架行。中文字段名 + 识别值 + 比对结果（+ 未识别出原因） -->
        <div v-if="cc.rows.length" class="rounded border border-white/10 bg-slate-900/60 p-1.5">
          <p class="mb-0.5 text-[10px] leading-4 text-slate-400">
            识别信息<span class="text-slate-500">（{{ cc.rows.length }} 项 · 识别不出也保留该行）</span>
          </p>
          <div v-for="r in cc.rows" :key="r.label" class="border-t border-white/5 py-1 first:border-t-0">
            <p class="flex items-baseline justify-between gap-2 text-[11px] leading-5">
              <span class="shrink-0 text-slate-400">
                {{ r.label }}<i v-if="r.src === 'ai'" data-testid="ai-tag"
                  class="ml-1 not-italic rounded border border-sky-300/50 bg-sky-400/15 px-1 text-[9px] leading-4 text-sky-300">AI补挂</i>
              </span>
              <span class="min-w-0 break-all text-right" :class="r.value == null ? 'text-slate-500' : 'text-slate-100'"
                :data-testid="`c-val-${r.label}`">{{ r.value ?? '未识别出' }}</span>
            </p>
            <p class="flex items-baseline justify-end gap-1.5 text-[10px] leading-4">
              <span :class="CONTRACT_HIT_TONE[r.hit]" :data-testid="`c-hit-${r.label}`">{{ r.hit }}</span>
              <span v-if="r.value == null && r.attr" class="text-slate-500" :data-testid="`c-attr-${r.label}`">
                · {{ ATTR_LABEL[r.attr] || r.attr }}
              </span>
            </p>
          </div>
        </div>

        <!-- 票面文字：hover 只给前 3 行并引导点击；full 给全文 -->
        <div v-if="cc.ocr?.length" class="rounded border border-white/10 bg-slate-900/60 p-1.5">
          <p class="mb-0.5 text-[10px] leading-4 text-slate-400">
            票面文字<span v-if="mode === 'full'" class="text-slate-500">（全量识别 {{ cc.ocr.length }} 行）</span>
          </p>
          <p v-for="(line, i) in (mode === 'full' ? cc.ocr : ocrPreview)" :key="i"
            class="break-all text-[10.5px] leading-[1.55] text-slate-200">{{ line }}</p>
          <p v-if="mode !== 'full' && ocrRest > 0" class="mt-0.5 text-[10px] leading-4 text-sky-300/80" data-testid="c-ocr-more">
            …另有 {{ ocrRest }} 行，点击查看图片后在右侧阅读全文
          </p>
        </div>
        <p v-else-if="mode === 'full'" class="rounded border border-white/10 bg-slate-900/60 p-1.5 text-[10.5px] leading-4 text-slate-500">
          票面文字：无（该类型不返 OCR）
        </p>

        <!-- 用于判定：写判定标准名；不参与核验时写具体成因 -->
        <p class="mt-auto pt-0.5 text-[10.5px] leading-4" :class="insight.cls === 'verify' ? 'text-sky-300/90' : 'text-slate-400'">
          <span class="text-slate-400">{{ insight.cls === 'verify' ? '用于判定：' : '不参与原因：' }}</span>
          <span data-testid="c-usedby">{{ cc.usedBy || '—' }}</span>
        </p>
      </template>

    </template>

    <!-- 兜底：没有识别卡时退回槽位名，不留空白右栏 -->
    <template v-else>
      <p class="text-xs font-semibold leading-5 text-white">{{ label }}</p>
      <p class="text-[11px] leading-5 text-slate-300">识别明细未随单推送</p>
    </template>
  </div>
</template>
