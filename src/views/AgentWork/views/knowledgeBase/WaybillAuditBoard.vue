<script lang="ts" setup>
import { computed, ref, watch } from 'vue';

import { Icon } from '@packages/icon';

import { strokeIconPaths } from '../../strokeIconPaths';
import {
  FEEDBACK_LABEL,
  HUMAN_LABEL,
  VERDICT_LABEL,
  auditImageUrl,
  fieldSource,
  photoRatio,
  plateText,
  FIELD_SOURCE_LABEL,
  type AuditVerdict,
  type AuditWaybill,
  type PhotoSlot,
} from './auditMockData';
import {
  AUDIT_FILTERS,
  DISPOSITION_TONE,
  abnormalDimCount,
  auditFilterCounts,
  auditKpi,
  auditQueue,
  auditState,
  importState,
  openImport,
  selectAuditWaybill,
  selectedWaybill,
  setAuditFilter,
  checkGroupViews,
  checkIssueCount,
  checkSkippedCount,
  conclusionText,
  defaultCollapsedGroups,
  displayChecks,
  recogLabel,
  recogProgress,
  recogStage,
} from './auditStore';
import AuditImportDialog from './AuditImportDialog.vue';
import PhotoInsightCard from './PhotoInsightCard.vue';
import {
  FILE_VERDICT_TONE,
  INSIGHT_CLS_LABEL,
  fileBadgeOf,
  fileVerdictOf,
  insightOf,
  type PhotoInsight,
} from './photoInsights';

// 审核规则面板与禅模式已于 2026-12-02 整体下线，本组件不再有 hideRules 分支。

const waybill = selectedWaybill;
const kpi = auditKpi;
const queue = auditQueue;

const queueIndex = computed(() => queue.value.findIndex((w) => w.id === waybill.value?.id));
/** 还没出结论（待识别 / 识别中）——这两种状态下都不能人工审批 */
const isQueued = computed(() => !!waybill.value && waybill.value.status !== 'audited');
const curStage = computed(() => (waybill.value ? recogStage(waybill.value.id) : ''));
const curProgress = computed(() => (waybill.value ? recogProgress(waybill.value.id) : 0));

/** 装货区分组：拍照节点 / 唛头·单据·豁免证据 / 不参与核验照片（航哥 2026-11-28）。计数各自独立，不混口径 */
const slotGroups = computed(() => (waybill.value?.loadSlots.filter((s) => !s.kind) ?? []));
const docGroups = computed(() => (waybill.value?.loadSlots.filter((s) => !!s.kind && s.kind !== 'unclassified') ?? []));
/** 不参与核验照片：装货/卸货区里「无需识别」或「无归类」的，单独成组展示，都不参与核验 */
const unclassGroups = computed(() => ([
  ...(waybill.value?.loadSlots ?? []),
  ...(waybill.value?.unloadSlots ?? []),
].filter((s) => s.kind === 'unclassified')));
const exemptDocs = computed(() => docGroups.value.filter((s) => s.kind === 'exempt'));
const loadPhotoCount = computed(() => slotGroups.value.reduce((sum, s) => sum + s.count, 0));
const docPhotoCount = computed(() => docGroups.value.reduce((sum, s) => sum + s.count, 0));
const unloadPhotoCount = computed(
  () => waybill.value?.unloadSlots.reduce((sum, s) => sum + s.count, 0) ?? 0,
);
const slotCovered = computed(() => slotGroups.value.filter((s) => !s.missing && s.count > 0).length);
const archivedTotal = computed(
  () => loadPhotoCount.value + docPhotoCount.value + unloadPhotoCount.value + (waybill.value?.videos.length ?? 0),
);

/**
 * 只渲染「有实拍文件」或「必拍却缺项」的节点。
 * 46/48 单没有真实影像，全铺占位卡会让页面看起来像半成品；归档态用一句话交代 + 可展开。
 */
const showAllSlots = ref(false);
function visible(groups: PhotoSlot[]) {
  return showAllSlots.value ? groups : groups.filter((s) => s.files.length > 0 || s.missing);
}
const visLoadSlots = computed(() => visible(slotGroups.value));
const visDocGroups = computed(() => visible(docGroups.value));
const visUnloadSlots = computed(() => visible((waybill.value?.unloadSlots ?? []).filter((s) => s.kind !== 'unclassified')));
const visUnclass = computed(() => visible(unclassGroups.value));
const visVideos = computed(() => {
  const list = waybill.value?.videos ?? [];
  return showAllSlots.value ? list : list.filter((v) => !!v.file);
});
const hiddenCount = computed(
  () => (slotGroups.value.length - visLoadSlots.value.length)
    + (docGroups.value.length - visDocGroups.value.length)
    + (((waybill.value?.unloadSlots ?? []).filter((s) => s.kind !== 'unclassified').length) - visUnloadSlots.value.length)
    + ((waybill.value?.videos.length ?? 0) - visVideos.value.length)
    + (unclassGroups.value.length - visUnclass.value.length),
);
const nothingToShow = computed(
  () => !visLoadSlots.value.length && !visDocGroups.value.length
    && !visUnloadSlots.value.length && !visVideos.value.length && !visUnclass.value.length,
);

/**
 * AI识别结果（航哥 2026-11-30 定）：条目名 = 判定标准的条目名，顺序 = 装货 → 卸货 → 一致性 → 通用。
 *
 * **2026-12-01 加分组折叠**（航哥：「项罗列得比较大…能不能有一个折叠的效果？不然要划挺远才看到图片」）：
 * 17 项全铺开有 6~7 行方块，把下方照片区顶得很远。改为按组折叠——有异常的组默认展开，
 * 全合格的组默认收起成一行摘要（收起时也把异常理由写出来，不藏结论）。逻辑在 checkGroupViews 里，
 * 审核台详情用它做分组折叠（禅模式已下线）。
 */
const checkGroupList = computed(() => (waybill.value ? checkGroupViews(waybill.value) : []));
const checkTotal = computed(() => (waybill.value ? displayChecks(waybill.value).length : 0));
const issueCount = computed(() => (waybill.value ? checkIssueCount(waybill.value) : 0));
const skippedCount = computed(() => (waybill.value ? checkSkippedCount(waybill.value) : 0));

/** 折叠状态：存被收起的组名。换单时按「全合格组收起」重新初始化 */
const collapsedGroups = ref<Set<string>>(new Set());
watch(
  () => waybill.value?.id,
  () => {
    collapsedGroups.value = new Set(waybill.value ? defaultCollapsedGroups(waybill.value) : []);
  },
  { immediate: true },
);
function isCollapsed(group: string): boolean {
  return collapsedGroups.value.has(group);
}
/** Set 必须整体换引用才会触发响应式，原地 add/delete 不重渲染 */
function toggleGroup(group: string): void {
  const next = new Set(collapsedGroups.value);
  if (next.has(group)) next.delete(group);
  else next.add(group);
  collapsedGroups.value = next;
}
function toggleAllGroups(): void {
  collapsedGroups.value = collapsedGroups.value.size
    ? new Set()
    : new Set(checkGroupList.value.map((g) => g.group));
}


/** 车牌/挂车/批次号的来源标识：AI 识别与人工录入打标，客户系统推送不打标 */
function srcBadge(w: AuditWaybill, key: 'plate' | 'trailerPlate' | 'batchNo') {
  const s = fieldSource(w, key);
  if (s === 'push') return null;
  return {
    label: FIELD_SOURCE_LABEL[s],
    cls: s === 'ai'
      ? 'border-blue-200 bg-blue-50 text-blue-700'
      : 'border-slate-300 bg-slate-100 text-slate-600',
  };
}
const srcBadges = computed(() => (waybill.value
  ? {
    plate: srcBadge(waybill.value, 'plate'),
    trailerPlate: srcBadge(waybill.value, 'trailerPlate'),
    batchNo: srcBadge(waybill.value, 'batchNo'),
  }
  : null));

/** 照片地址：内置样本走静态资源，导入批次走 blob */
function photoSrc(file: string): string {
  if (file.startsWith('blob:')) return file;
  return auditImageUrl(waybill.value?.id ?? '', file);
}

// file / insight / isVideo：点击预览的右栏要显示全部重要内容（航哥 2026-12-01）
const preview = ref<{ src: string; label: string; file: string; insight: PhotoInsight | null; isVideo?: boolean } | null>(null);
function openPreview(slot: PhotoSlot, file: string) {
  hover.value = null;
  resetView();
  preview.value = { src: photoSrc(file), label: slot.slot, file, insight: insightOf(waybill.value, file, slot) };
}

/** 大图的缩放与旋转状态（航哥 2026-11-27：点开之后能调方向和大小） */
const view = ref({ zoom: 1, rotate: 0 });
const zoomPct = computed(() => Math.round(view.value.zoom * 100));
function zoomBy(delta: number) {
  view.value.zoom = Math.min(4, Math.max(0.4, +(view.value.zoom + delta).toFixed(2)));
}
function rotateBy(deg: number) {
  view.value.rotate = (view.value.rotate + deg + 360) % 360;
}
function resetView() {
  view.value = { zoom: 1, rotate: 0 };
}


/**
 * 悬停浮层（航哥 2026-11-27 加、2026-11-28 升级两栏）：鼠标移到缩略图上即弹出，
 * 左边大图、右边 AI 识别卡（照片类型/清晰度/内容/单据字段）；点击仍然打开全屏预览。
 * 浮层 pointer-events-none，不会挡住鼠标继续移动。
 */
// file：契约的 id 字段，新版页签的识别卡要显示文件名（航哥 2026-12-01）
const hover = ref<{ src: string; label: string; file: string; x: number; y: number; insight: PhotoInsight | null; isVideo?: boolean } | null>(null);
function onThumbEnter(e: MouseEvent, slot: PhotoSlot, file: string) {
  if (preview.value) return;
  hover.value = {
    src: photoSrc(file),
    label: slot.slot,
    file,
    x: e.clientX,
    y: e.clientY,
    insight: insightOf(waybill.value, file, slot),
  };
}
/** 视频悬停（航哥 2026-11-28：视频以抽帧形式识别）：左栏给抽帧占位，右栏照常给识别卡 */
function onVideoEnter(e: MouseEvent, label: string, file: string) {
  if (preview.value) return;
  hover.value = {
    src: '',
    label,
    file,
    x: e.clientX,
    y: e.clientY,
    insight: insightOf(waybill.value, file, { slot: label, files: [], count: 1 }),
    isVideo: true,
  };
}
function onThumbMove(e: MouseEvent) {
  if (!hover.value) return;
  hover.value.x = e.clientX;
  hover.value.y = e.clientY;
}
function onThumbLeave() {
  hover.value = null;
}
/** 靠右/靠下时翻到光标另一侧，避免大图溢出视口 */
const hoverStyle = computed(() => {
  if (!hover.value) return {};
  const flipX = hover.value.x > window.innerWidth * 0.55;
  const flipY = hover.value.y > window.innerHeight * 0.55;
  return {
    left: `${hover.value.x}px`,
    top: `${hover.value.y}px`,
    transform: `translate(${flipX ? 'calc(-100% - 14px)' : '14px'}, ${flipY ? 'calc(-100% - 14px)' : '14px'})`,
  };
});

/** 照片卡按实测宽高比预留位置：横竖混排不跳动，object-contain 不裁掉证据 */
function ratioStyle(file: string) {
  const ratio = waybill.value ? photoRatio(waybill.value, file) : 0.75;
  return { aspectRatio: String(ratio) };
}


const VERDICT_CHIP: Record<AuditVerdict, string> = {
  pass: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  fail: 'border-red-200 bg-red-50 text-red-700',
  warn: 'border-amber-200 bg-amber-50 text-amber-700',
  undetermined: 'border-slate-200 bg-slate-50 text-slate-600',
  skipped: 'border-slate-200 bg-slate-50 text-slate-400',
};
/** 方块底色：不合格红、存疑琥珀、无法判定灰、不适用虚线淡灰、通过白底 */
const CARD_TONE: Record<AuditVerdict, string> = {
  pass: 'border-[#e3e3df] bg-white',
  fail: 'border-red-200 bg-red-50/50',
  warn: 'border-amber-200 bg-amber-50/50',
  undetermined: 'border-slate-300 bg-slate-50',
  skipped: 'border-dashed border-[#deded9] bg-[#fbfbfa]',
};

/**
 * 图级结论角标（v2.5 §02，航哥 2026-12-01：「有没有说某一张图片到底是合格还是不合格」）。
 * 放**左上角**，与右上角的「无需识别 / 无归类」属性角标分开，两者不互相遮挡。
 * 只给**不合格 / 存疑 / 重复废弃**打标——合格是默认态，满屏徽章等于没有徽章。
 * 结论由 fileVerdictOf 从该图的作假 / 清晰度 / 字段状态**自下而上推导**，不手写。
 */
function fileBadge(file: string, s: PhotoSlot): { label: string; cls: string; title: string } | null {
  const ins = insightOf(waybill.value, file, s);
  if (ins?.dup && ins.dup !== 'none') {
    return {
      label: ins.dup === 'crossGroup' ? '跨组重复·已废弃' : '同组重复·已废弃',
      cls: FILE_VERDICT_TONE['不合格'],
      title: `与${ins.dupOf ?? '另一张'}重复，已废弃：不计入实到张数、不参与判定`,
    };
  }
  const v = fileVerdictOf(ins);
  if (!fileBadgeOf(v.verdict)) return null;
  return {
    label: v.verdict,
    cls: FILE_VERDICT_TONE[v.verdict],
    title: v.issues.map((x) => `${x.code}${x.field ? ' ' + x.field : ''}：${x.text}`).join('；'),
  };
}

/** 每张图的属性角标（航哥 2026-11-28 二轮：角标叠加在图上，缩略图下方不留任何文字）；参与核验是默认态不标 */
function fileTag(file: string, s: PhotoSlot): { label: string; dashed: boolean } | null {
  const ins = insightOf(waybill.value, file, s);
  if (!ins || ins.cls === 'verify') return null;
  // ⚠️ 原先非 verify 一律标「无归类」，那是"三态并两态"时期的遗留；三态恢复后这一组里
  // **混着两种**：noNeed（类型认得出，只是范围不含 / 能力暂未上线）与 unclassified（压根认不出）。
  // 一律写「无归类」会把前者说成认不出，提示对象也错（该找运营 vs 可提示司机）。
  return { label: INSIGHT_CLS_LABEL[ins.cls], dashed: true };
}
</script>

<template>
  <div class="flex h-full flex-col gap-4 overflow-hidden">
    <!-- 说明条 + 入口 -->
    <div class="flex items-start gap-3 rounded-xl border border-[#e3e3df] bg-white px-4 py-3">
      <span class="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
        <Icon :svg="strokeIconPaths.scanText" :size="16" />
      </span>
      <div class="min-w-0 flex-1">
        <h3 class="text-sm font-semibold text-slate-900">运单审核台</h3>
        <p class="mt-0.5 text-xs leading-5 text-slate-500">
          接口推送与本地导入的运单及影像资料，由系统按既定核验规则自动完成拍照节点归位与逐项核验。核验通过的运单直接归档，仅存在疑点者转入人工确认队列。
        </p>
      </div>
      <div class="flex shrink-0 items-center gap-2">
        <button
          type="button"
          class="flex h-8 items-center gap-1.5 rounded-md px-3 text-xs bg-slate-900 text-white shadow-sm transition hover:bg-slate-800 hover:shadow focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
          @click="openImport"
        >
          <Icon :svg="strokeIconPaths.upload" :size="13" />
          导入照片审核
        </button>
              </div>
    </div>

    <!-- KPI 四张卡（航哥 2026-11-27 重排）：总数 → AI审核通过 → AI审核驳回 → 需人工审核。
         原第 3 张「待人工确认」挪到第 4 位并改名「需人工审核」，原第 4 张「异常单」提到第 3 位改名「AI审核驳回」。 -->
    <div class="grid grid-cols-4 gap-3">
      <!-- KPI 副标精简（航哥 2026-11-30）：
           · 运单总数下的「审核通过 N 单 · 审核驳回 N 单」删掉——右边两张卡已经显示了，纯重复；
           · 「待识别 N 单」从 AI审核通过卡挪到运单总数下（它描述的是总数里有多少还没识别，不是通过率的一部分）；
           · 通过率、占已识别百分比全部删掉——比例不是这屏要看的，看绝对数就够。 -->
      <div class="rounded-xl border border-[#e3e3df] bg-white px-4 py-3">
        <p class="text-[11px] text-slate-500">运单总数</p>
        <p class="mt-1 text-2xl font-bold tracking-tight text-slate-900">{{ kpi.total }}</p>
        <p class="mt-0.5 truncate text-[11px] text-slate-400">待识别 {{ kpi.queued }} 单</p>
      </div>
      <div class="rounded-xl border border-[#e3e3df] bg-white px-4 py-3">
        <p class="text-[11px] text-slate-500">AI审核通过</p>
        <p class="mt-1 text-2xl font-bold tracking-tight text-emerald-600">{{ kpi.passCount }}</p>
      </div>
      <div class="rounded-xl border border-[#e3e3df] bg-white px-4 py-3">
        <p class="text-[11px] text-slate-500">AI审核驳回</p>
        <p class="mt-1 text-2xl font-bold tracking-tight text-red-600">{{ kpi.rejectCount }}</p>
      </div>
      <div class="rounded-xl border border-[#e3e3df] bg-white px-4 py-3">
        <p class="text-[11px] text-slate-500">需人工审核</p>
        <p class="mt-1 text-2xl font-bold tracking-tight text-amber-600">{{ kpi.reviewCount }}</p>
        <p class="mt-0.5 truncate text-[11px] text-slate-400">待人工确认 {{ kpi.pending }} 单 · 已处理 {{ kpi.processed }} 单</p>
      </div>
    </div>

    <!-- 工作台：左队列（审核结果） + 右单据详情 -->
    <!-- 主体高度自适应（原来是写死的 h-[760px]）：大屏不浪费、小屏不溢出，
     队列区与详情区在内部各自滚动，互不干扰 -->
    <div class="flex min-h-0 flex-1 gap-4">
      <aside class="flex w-[280px] shrink-0 flex-col overflow-hidden rounded-xl border border-[#e3e3df] bg-white">
        <div class="border-b border-[#ededea] px-3 py-2.5">
          <div class="flex items-center justify-between">
            <h4 class="text-[13px] font-semibold text-slate-900">审核队列</h4>
            <span class="text-[11px] text-slate-400">{{ queue.length }} / {{ kpi.total }} 单</span>
          </div>
          <div class="mt-2 flex flex-wrap gap-1">
            <button
              v-for="f in AUDIT_FILTERS"
              :key="f.id"
              type="button"
              class="rounded-md border px-2 py-0.5 text-[11px] transition"
              :class="auditState.filter === f.id
                ? 'border-slate-900 bg-slate-900 text-white'
                : 'border-[#deded9] bg-white text-slate-500 hover:text-slate-900'"
              @click="setAuditFilter(f.id)"
            >
              {{ f.label }} {{ auditFilterCounts[f.id] }}
            </button>
          </div>
        </div>
        <div class="min-h-0 flex-1 overflow-y-auto">
          <button
            v-for="w in queue"
            :key="w.id"
            type="button"
            class="block w-full border-b border-[#f1f1ee] px-3 py-2.5 text-left transition hover:bg-[#f7f7f5]"
            :class="waybill?.id === w.id ? 'bg-[#f7f7f5] shadow-[inset_2px_0_0_0_#0f172a]' : ''"
            @click="selectAuditWaybill(w.id)"
          >
            <div class="flex items-center justify-between gap-2">
              <span class="truncate font-mono text-[11px] text-slate-700">{{ w.id }}</span>
              <!-- 待识别 / 识别中：蓝色徽章，识别中额外带转圈 -->
              <span
                v-if="w.status !== 'audited'"
                class="flex shrink-0 items-center gap-1 rounded border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[10px] text-blue-700"
              >
                <Icon v-if="w.status === 'recognizing'" :svg="strokeIconPaths.refresh" :size="9" svg-class="animate-spin" />
                {{ recogLabel(w) }}
              </span>
              <span
                v-else
                class="shrink-0 rounded border px-1.5 py-0.5 text-[10px]"
                :class="DISPOSITION_TONE[w.disposition].chip"
              >{{ DISPOSITION_TONE[w.disposition].label }}</span>
            </div>
            <!-- 识别中的单在队列卡上直接给一条进度，不用点进详情 -->
            <div v-if="w.status === 'recognizing'" class="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                class="h-full rounded-full bg-blue-500 transition-all duration-500"
                :style="{ width: recogProgress(w.id) + '%' }"
              ></div>
            </div>
            <!-- 车牌号 / 挂车号：不论有没有值都带上字段名（航哥 2026-11-27） -->
            <p class="mt-1 truncate text-xs font-medium text-slate-900">
              车牌号：{{ w.plate || '未提供' }}
              <span class="ml-2 font-normal text-slate-500">挂车号：{{ w.trailerPlate || '未提供' }}</span>
            </p>
            <p class="mt-0.5 truncate text-[11px] text-slate-400">提交时间 {{ w.pushTime }}</p>
            <!-- 左下角的「待人工确认」与「影像」标签已按航哥要求去掉，这一行只留导入来源与异常项数 -->
            <div class="mt-1.5 flex items-center justify-end gap-1.5">
              <span v-if="w.origin === 'import'" class="rounded bg-emerald-50 px-1 py-0.5 text-[10px] text-emerald-700">导入</span>
              <span v-if="w.status === 'audited' && abnormalDimCount(w) > 0" class="text-[10px] text-red-600">
                异常 {{ abnormalDimCount(w) }} 项
              </span>
            </div>
          </button>
          <p v-if="queue.length === 0" class="px-3 py-10 text-center text-xs leading-5 text-slate-400">
            当前筛选条件下暂无运单
          </p>
        </div>
      </aside>

      <!-- 单据详情（审核结果） -->
      <section class="flex min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-[#e3e3df] bg-white">
        <template v-if="waybill">
          <div class="border-b border-[#ededea] px-4 py-3">
            <div class="flex items-center justify-between gap-3">
              <div class="flex min-w-0 items-center gap-2">
                <h4 class="truncate font-mono text-sm font-semibold text-slate-950">{{ waybill.id }}</h4>
                <span
                  v-if="!isQueued"
                  class="shrink-0 rounded border px-1.5 py-0.5 text-[10px]"
                  :class="DISPOSITION_TONE[waybill.disposition].chip"
                >{{ DISPOSITION_TONE[waybill.disposition].label }}</span>
                <span v-if="waybill.origin === 'import'" class="shrink-0 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] text-emerald-700">
                  本地导入
                </span>
              </div>
              <div class="flex shrink-0 items-center gap-2">
                <span class="text-[11px] text-slate-400">第 {{ queueIndex + 1 }} / {{ queue.length }} 单</span>
              </div>
            </div>
            <!-- 运单信息（航哥 2026-12-01：件数与毛重要在这里呈现）：车牌 / 挂车 / 批次号 / 件数 / 毛重。
                 前三项带来源标识（AI 识别、人工录入打标，系统推送不打标）。
                 ⚠️ 毛重就是「重量」——V1.7 已裁定重量只返一个值且取毛重，不存在第二个重量字段。
                 导入链路这两个值来自「件数 × 单件毛重」折算（V1.9），系统推送单由客户系统传。 -->
            <div class="mt-2 grid grid-cols-3 gap-x-4 gap-y-1.5 text-[11px]">
              <div class="flex min-w-0 items-center gap-1">
                <span class="shrink-0 text-slate-400">车牌</span>
                <span class="truncate font-medium text-slate-800">{{ plateText(waybill) }}</span>
                <span v-if="srcBadges?.plate" class="shrink-0 rounded border px-1 py-px text-[9px] leading-none" :class="srcBadges.plate.cls">{{ srcBadges.plate.label }}</span>
              </div>
              <div class="flex min-w-0 items-center gap-1">
                <span class="shrink-0 text-slate-400">挂车</span>
                <span class="truncate font-medium text-slate-800">{{ waybill.trailerPlate || '—' }}</span>
                <span v-if="srcBadges?.trailerPlate" class="shrink-0 rounded border px-1 py-px text-[9px] leading-none" :class="srcBadges.trailerPlate.cls">{{ srcBadges.trailerPlate.label }}</span>
              </div>
              <div class="flex min-w-0 items-center gap-1">
                <span class="shrink-0 text-slate-400">批次号</span>
                <span class="truncate font-medium text-slate-800">{{ waybill.batchNo || '系统未传' }}</span>
                <span v-if="srcBadges?.batchNo" class="shrink-0 rounded border px-1 py-px text-[9px] leading-none" :class="srcBadges.batchNo.cls">{{ srcBadges.batchNo.label }}</span>
              </div>
              <div class="flex min-w-0 items-center gap-1">
                <span class="shrink-0 text-slate-400">件数</span>
                <span class="truncate font-medium text-slate-800">{{ waybill.pieces || '未提供' }}</span>
              </div>
              <div class="flex min-w-0 items-center gap-1">
                <span class="shrink-0 text-slate-400">毛重</span>
                <span class="truncate font-medium text-slate-800">{{ waybill.weight || '未提供' }}</span>
              </div>
            </div>
            <!-- 规则不在运单里调（航哥 2026-11-27）：这里只陈述核验了几项，不给入口。
                 ⚠️ 文案口径反复过一次：11-30 上午曾改成"展示项跟随审核规则勾选"，
                 当天下午航哥改口「不变，并且展示也不应该跟随」——已出结论的单按快照定稿。
                 所以这句回到"按出结论时的规则定稿"。改这里前先确认 displayChecks 走的是快照。 -->
            <p class="mt-2 text-[11px] text-slate-400">
              本单核验 {{ checkTotal }} 项
            </p>
          </div>

          <!-- 结论 + 人工处理状态（两行，不再单独占一张卡） -->
          <div
            v-if="!isQueued"
            class="border-b border-[#ededea] px-4 py-3"
            :class="waybill.disposition === 'reject' ? 'bg-red-50/60' : waybill.disposition === 'review' ? 'bg-amber-50/60' : 'bg-emerald-50/50'"
          >
            <div class="flex items-start gap-2.5">
              <span class="mt-0.5 shrink-0" :class="waybill.disposition === 'pass' ? 'text-emerald-600' : waybill.disposition === 'review' ? 'text-amber-600' : 'text-red-600'">
                <Icon :svg="waybill.disposition === 'pass' ? strokeIconPaths.check : strokeIconPaths.alert" :size="15" />
              </span>
              <p class="text-xs leading-5 text-slate-700">
                {{ conclusionText(waybill) }}
              </p>
            </div>
            <p v-if="waybill.human !== 'pending'" class="mt-1.5 pl-[26px] text-[11px] leading-4 text-slate-500">
              {{ waybill.auditor }} 于 {{ waybill.auditedAt }} 处理 · {{ HUMAN_LABEL[waybill.human] }}
              <template v-if="waybill.feedback">
                · 反馈「{{ FEEDBACK_LABEL[waybill.feedback as 'correct' | 'wrong' | 'offline'] }}」
              </template>
              <template v-if="waybill.comment">· 意见：{{ waybill.comment }}</template>
            </p>
          </div>
          <div v-else class="border-b border-[#ededea] bg-slate-50 px-4 py-3">
            <div class="flex items-center gap-2 text-xs">
              <Icon
                :svg="strokeIconPaths.refresh"
                :size="14"
                :svg-class="waybill.status === 'recognizing' ? 'animate-spin text-blue-600' : 'text-slate-400'"
              />
              <b class="font-medium text-slate-900">{{ recogLabel(waybill) }}</b>
              <span class="truncate text-slate-500">{{ curStage }}</span>
              <span class="ml-auto shrink-0 tabular-nums text-slate-400">{{ curProgress }}%</span>
            </div>
            <div class="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
              <div class="h-full rounded-full bg-blue-500 transition-all duration-500" :style="{ width: curProgress + '%' }"></div>
            </div>
            <p class="mt-1.5 text-[11px] leading-4 text-slate-400">
              出结论后自动转入人工审批；识别期间「人工审批」按钮置灰，不可提前处理。
            </p>
          </div>

          <div class="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4">
            <template v-if="!isQueued">
              <!-- 一、AI识别结果：四组小标题（装货 / 卸货 / 一致性 / 通用），组内顺序 = 判定标准顺序，
                   卡片名 = 判定标准条目名（装卸货同名条目不加前缀，靠分组小标题区分），理由 ≤15 字。
                   2026-12-01 起分组可折叠：默认只展开有异常的组，全合格组收成一行摘要（航哥：不折叠要划很远才看到照片）。 -->
              <section>
                <div class="mb-2 flex items-baseline justify-between gap-2">
                  <h5 class="shrink-0 text-[13px] font-semibold text-slate-900">AI识别结果</h5>
                  <div class="flex min-w-0 items-baseline justify-end gap-2.5">
                    <span class="truncate text-[11px] text-slate-400">
                      共 {{ checkTotal }} 项<template v-if="issueCount"> · 异常 {{ issueCount }} 项</template><template v-if="skippedCount"> · 不适用 {{ skippedCount }} 项</template>
                    </span>
                    <button
                      type="button"
                      data-testid="toggle-all-groups"
                      class="shrink-0 rounded border border-[#e3e3df] bg-white px-1.5 py-px text-[10px] leading-4 text-slate-500 hover:border-slate-300 hover:text-slate-700"
                      @click="toggleAllGroups"
                    >{{ collapsedGroups.size ? '全部展开' : '全部收起' }}</button>
                  </div>
                </div>
                <div v-for="grp in checkGroupList" :key="grp.group" class="mb-2 last:mb-0">
                  <!-- 组标题本身就是折叠开关（航哥 2026-12-01）：收起时摘要写在同一行，
                       异常组把理由带出来、合格组写「N 项合格」，不展开也不会藏掉结论 -->
                  <button
                    type="button"
                    :data-group-toggle="grp.group"
                    :aria-expanded="!isCollapsed(grp.group)"
                    class="mb-1 flex w-full items-center gap-1.5 rounded px-1 py-0.5 text-left hover:bg-[#f7f7f5]"
                    @click="toggleGroup(grp.group)"
                  >
                    <span class="shrink-0 text-[10px] leading-none text-slate-400">{{ isCollapsed(grp.group) ? '▸' : '▾' }}</span>
                    <span class="shrink-0 text-[11px] font-medium text-slate-500">
                      {{ grp.group }}<span class="ml-1 font-normal text-slate-400">· {{ grp.items.length }} 项</span>
                    </span>
                    <span
                      v-if="grp.issueCount"
                      class="shrink-0 rounded border border-red-200 bg-red-50 px-1.5 py-px text-[10px] leading-4 text-red-700"
                    >异常 {{ grp.issueCount }}</span>
                    <span
                      v-if="isCollapsed(grp.group)"
                      class="min-w-0 flex-1 truncate text-[10.5px] leading-4 text-slate-400"
                      :title="grp.preview"
                    >{{ grp.preview }}</span>
                  </button>
                  <div v-if="!isCollapsed(grp.group)" class="grid grid-cols-2 gap-2 xl:grid-cols-3">
                    <div
                      v-for="c in grp.items"
                      :key="c.id"
                      :data-check="c.id"
                      class="rounded-lg border px-2.5 py-2"
                      :class="CARD_TONE[c.verdict]"
                    >
                      <div class="flex items-center justify-between gap-1.5">
                        <span class="min-w-0 truncate text-xs font-medium text-slate-900" :title="c.label">{{ c.label }}</span>
                        <span class="shrink-0 rounded border px-1.5 py-px text-[10px]" :class="VERDICT_CHIP[c.verdict]">
                          {{ VERDICT_LABEL[c.verdict] }}
                        </span>
                      </div>
                      <p class="mt-1 text-[11px] leading-4 text-slate-500">{{ c.reason }}</p>
                      <!-- 系统未传该字段时的标识：结论仍是一致，但要让人看出没真比对过 -->
                      <span
                        v-if="c.notice"
                        class="mt-1 inline-flex items-center rounded border border-slate-200 bg-slate-50 px-1.5 py-px text-[10px] leading-4 text-slate-500"
                      >{{ c.notice }}</span>
                    </div>
                  </div>
                </div>
              </section>

              <!-- 二、照片：只放实拍与缺项；横竖构图按实测比例自适应 -->
              <section>
                <div class="mb-2 flex items-center justify-between">
                  <h5 class="text-[13px] font-semibold text-slate-900">照片</h5>
                  <span class="text-[11px] text-slate-400">
                    装货 {{ loadPhotoCount }} 张 · 单据 {{ docPhotoCount }} 张 · 卸货 {{ unloadPhotoCount }} 张 · 视频 {{ waybill.videos.length }} 段
                  </span>
                </div>

                <p
                  v-if="nothingToShow"
                  class="rounded-lg border border-[#e3e3df] bg-[#fbfbfa] px-3 py-2.5 text-[11px] leading-5 text-slate-500"
                >
                  本单 {{ archivedTotal }} 项材料已由接口推送并归档，逐项核验未检出异常，无需人工复核影像。
                </p>

                <template v-else>
                  <div v-if="visLoadSlots.length" class="mb-2">
                    <p class="mb-1.5 text-[11px] text-slate-500">装货 · 命中 {{ slotCovered }}/{{ slotGroups.length }} 个节点</p>
                    <div class="flex flex-wrap items-start gap-2">
                      <figure v-for="s in visLoadSlots" :key="s.slot" class="m-0 min-w-0">
                        <div
                          v-if="s.missing"
                          class="flex h-[104px] w-[86px] flex-col items-center justify-center gap-1 rounded-md border border-dashed border-red-300 bg-red-50/50 text-red-500"
                        >
                          <Icon :svg="strokeIconPaths.alert" :size="14" />
                          <span class="px-0.5 text-center text-[10px] leading-3">{{ s.slot }}</span>
                          <span class="text-[10px]">未上传</span>
                        </div>
                        <div v-for="f in s.files" :key="f" class="relative inline-block align-top">
                          <img
                            :src="photoSrc(f)"
                            :alt="s.slot"
                            :style="ratioStyle(f)"
                            loading="lazy"
                            class="h-[104px] max-w-[240px] cursor-zoom-in rounded-md border border-[#e3e3df] bg-[#f2f2ef] object-contain transition hover:opacity-90"
                            @click="openPreview(s, f)"
                            @mouseenter="onThumbEnter($event, s, f)"
                            @mousemove="onThumbMove"
                            @mouseleave="onThumbLeave"
                          />
                          <!-- 属性角标叠加在图上（航哥 2026-11-28：缩略图下方不挂任何文字） -->
                          <!-- 图级结论角标（v2.5）：左上角，不合格 / 存疑 / 重复废弃才打标 -->
                          <span
                            v-if="fileBadge(f, s)"
                            data-testid="file-verdict-badge"
                            class="absolute left-1 top-1 rounded border px-1 py-px text-[9px] leading-4 backdrop-blur-sm"
                            :class="fileBadge(f, s)?.cls"
                            :title="fileBadge(f, s)?.title"
                          >{{ fileBadge(f, s)?.label }}</span>
                          <span
                            v-if="fileTag(f, s)"
                            class="absolute right-1 top-1 rounded bg-white/85 px-1 py-px text-[9px] leading-4 text-slate-600 backdrop-blur-sm"
                            :class="fileTag(f, s)?.dashed ? 'border border-dashed border-slate-400' : ''"
                          >{{ fileTag(f, s)?.label }}</span>
                        </div>
                      </figure>
                    </div>
                  </div>

                  <div v-if="visDocGroups.length" class="mb-2">
                    <p class="mb-1.5 text-[11px] text-slate-500">唛头与随车单据</p>
                    <div class="flex flex-wrap items-start gap-2">
                      <figure v-for="s in visDocGroups" :key="s.slot" class="m-0 min-w-0">
                        <div v-for="f in s.files" :key="f" class="relative inline-block align-top">
                          <img
                            :src="photoSrc(f)"
                            :alt="s.slot"
                            :style="ratioStyle(f)"
                            loading="lazy"
                            class="h-[130px] max-w-[320px] cursor-zoom-in rounded-md border bg-[#f2f2ef] object-contain transition hover:opacity-90"
                            :class="s.kind === 'exempt' ? 'border-amber-300' : 'border-[#e3e3df]'"
                            @click="openPreview(s, f)"
                            @mouseenter="onThumbEnter($event, s, f)"
                            @mousemove="onThumbMove"
                            @mouseleave="onThumbLeave"
                          />
                          <!-- 图级结论角标（v2.5）：左上角，不合格 / 存疑 / 重复废弃才打标 -->
                          <span
                            v-if="fileBadge(f, s)"
                            data-testid="file-verdict-badge"
                            class="absolute left-1 top-1 rounded border px-1 py-px text-[9px] leading-4 backdrop-blur-sm"
                            :class="fileBadge(f, s)?.cls"
                            :title="fileBadge(f, s)?.title"
                          >{{ fileBadge(f, s)?.label }}</span>
                          <span
                            v-if="fileTag(f, s)"
                            class="absolute right-1 top-1 rounded bg-white/85 px-1 py-px text-[9px] leading-4 text-slate-600 backdrop-blur-sm"
                            :class="fileTag(f, s)?.dashed ? 'border border-dashed border-slate-400' : ''"
                          >{{ fileTag(f, s)?.label }}</span>
                        </div>
                      </figure>
                    </div>
                  </div>

                  <div v-if="visUnloadSlots.length || visVideos.length">
                    <p class="mb-1.5 text-[11px] text-slate-500">卸货</p>
                    <div class="flex flex-wrap items-start gap-2">
                      <figure v-for="v in visVideos" :key="v.label" class="m-0">
                        <video
                          v-if="v.file"
                          :src="photoSrc(v.file)"
                          controls
                          preload="metadata"
                          class="h-[130px] rounded-md border border-[#e3e3df] bg-black"
                          @mouseenter="onVideoEnter($event, v.label, v.file)"
                          @mousemove="onThumbMove"
                          @mouseleave="onThumbLeave"
                        ></video>
                      </figure>
                      <figure v-for="s in visUnloadSlots" :key="s.slot" class="m-0 min-w-0">
                        <div
                          v-if="s.missing"
                          class="flex h-[104px] w-[86px] flex-col items-center justify-center gap-1 rounded-md border border-dashed border-red-300 bg-red-50/50 text-red-500"
                        >
                          <Icon :svg="strokeIconPaths.alert" :size="14" />
                          <span class="px-0.5 text-center text-[10px] leading-3">{{ s.slot }}</span>
                          <span class="text-[10px]">未上传</span>
                        </div>
                        <div v-for="f in s.files" :key="f" class="relative inline-block align-top">
                          <img
                            :src="photoSrc(f)"
                            :alt="s.slot"
                            :style="ratioStyle(f)"
                            loading="lazy"
                            class="h-[104px] max-w-[240px] cursor-zoom-in rounded-md border border-[#e3e3df] bg-[#f2f2ef] object-contain transition hover:opacity-90"
                            @click="openPreview(s, f)"
                            @mouseenter="onThumbEnter($event, s, f)"
                            @mousemove="onThumbMove"
                            @mouseleave="onThumbLeave"
                          />
                          <!-- 属性角标叠加在图上（航哥 2026-11-28：缩略图下方不挂任何文字） -->
                          <!-- 图级结论角标（v2.5）：左上角，不合格 / 存疑 / 重复废弃才打标 -->
                          <span
                            v-if="fileBadge(f, s)"
                            data-testid="file-verdict-badge"
                            class="absolute left-1 top-1 rounded border px-1 py-px text-[9px] leading-4 backdrop-blur-sm"
                            :class="fileBadge(f, s)?.cls"
                            :title="fileBadge(f, s)?.title"
                          >{{ fileBadge(f, s)?.label }}</span>
                          <span
                            v-if="fileTag(f, s)"
                            class="absolute right-1 top-1 rounded bg-white/85 px-1 py-px text-[9px] leading-4 text-slate-600 backdrop-blur-sm"
                            :class="fileTag(f, s)?.dashed ? 'border border-dashed border-slate-400' : ''"
                          >{{ fileTag(f, s)?.label }}</span>
                        </div>
                      </figure>
                    </div>
                  </div>
                  <!-- 不参与核验照片（航哥 2026-11-28，11-30 三态恢复后改名）：含无需识别与无归类两种，只归档展示；
                       悬停同样给识别卡，说明「疑似是什么、为什么无归类」 -->
                  <div v-if="visUnclass.length">
                    <p class="mb-1.5 text-[11px] text-slate-500">不参与核验照片 · 无需识别或未检出业务类型，仅归档展示</p>
                    <div class="flex flex-wrap items-start gap-2">
                      <figure v-for="s in visUnclass" :key="s.slot" class="m-0 min-w-0">
                        <div v-for="f in s.files" :key="f" class="relative inline-block align-top">
                          <img
                            :src="photoSrc(f)"
                            :alt="s.slot"
                            :style="ratioStyle(f)"
                            loading="lazy"
                            class="h-[104px] max-w-[240px] cursor-zoom-in rounded-md border border-dashed border-slate-300 bg-[#f2f2ef] object-contain opacity-90 transition hover:opacity-100"
                            @click="openPreview(s, f)"
                            @mouseenter="onThumbEnter($event, s, f)"
                            @mousemove="onThumbMove"
                            @mouseleave="onThumbLeave"
                          />
                          <!-- 图级结论角标（左上）：因重复被废弃的图落在本组，靠它标出废弃原因 -->
                          <span
                            v-if="fileBadge(f, s)"
                            data-testid="file-verdict-badge"
                            class="absolute left-1 top-1 rounded border px-1 py-px text-[9px] leading-4 backdrop-blur-sm"
                            :class="fileBadge(f, s)?.cls"
                            :title="fileBadge(f, s)?.title"
                          >{{ fileBadge(f, s)?.label }}</span>
                          <!-- 属性角标（右上）：如实区分「无需识别」与「无归类」，不再一律写无归类 -->
                          <span
                            v-if="fileTag(f, s)"
                            class="absolute right-1 top-1 rounded border border-dashed border-slate-400 bg-white/85 px-1 py-px text-[9px] leading-4 text-slate-600 backdrop-blur-sm"
                          >{{ fileTag(f, s)?.label }}</span>
                        </div>
                      </figure>
                    </div>
                  </div>
                </template>

                <p v-if="exemptDocs.length" class="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] leading-5 text-amber-800">
                  检出线下审批截图：图片不完整已由领导同意。缺项不直接驳回，审批时选「线下已协商」放行，处理过程留痕可统计。
                </p>

                <button
                  v-if="hiddenCount || showAllSlots"
                  type="button"
                  class="mt-2 text-[11px] text-blue-600 underline decoration-dotted transition hover:text-blue-700"
                  @click="showAllSlots = !showAllSlots"
                >
                  {{ showAllSlots ? '只看异常与实拍照片' : `展开全部 ${hiddenCount} 个已归档节点` }}
                </button>
              </section>
              </template>
              <!-- 识别中：AI识别结果与照片区都用骨架方块占位，让人看出"正在逐项跑" -->
              <template v-else>
              <section>
                <div class="mb-2 flex items-baseline justify-between">
                  <h5 class="text-[13px] font-semibold text-slate-900">AI识别结果</h5>
                  <span class="text-[11px] text-slate-400">识别中，逐项生成…</span>
                </div>
                <div class="grid grid-cols-2 gap-2 xl:grid-cols-3">
                  <div
                    v-for="n in 6"
                    :key="n"
                    class="animate-pulse rounded-lg border border-[#ededea] bg-[#fbfbfa] px-2.5 py-2"
                    :style="{ animationDelay: `${n * 90}ms` }"
                  >
                    <div class="h-3 w-2/5 rounded bg-slate-200"></div>
                    <div class="mt-2 h-2.5 w-4/5 rounded bg-slate-100"></div>
                  </div>
                </div>
              </section>
              <section>
                <h5 class="mb-2 text-[13px] font-semibold text-slate-900">照片</h5>
                <div class="flex flex-wrap gap-2">
                  <div
                    v-for="n in 4"
                    :key="n"
                    class="h-[86px] w-[112px] animate-pulse rounded-lg border border-[#ededea] bg-[#fbfbfa]"
                    :style="{ animationDelay: `${n * 120}ms` }"
                  ></div>
                </div>
              </section>
              </template>
              </div>
              </template>
        <div v-else class="flex flex-1 flex-col items-center justify-center gap-2 text-slate-400">
          <Icon :svg="strokeIconPaths.scanText" :size="22" />
          <p class="text-sm">请选择左侧运单查看审核结果</p>
        </div>
      </section>
    </div>

    <!-- 悬停两栏浮层（航哥 2026-11-28）：一边显示图片，一边显示根据图片提取的内容；点击才进全屏预览 -->
    <Teleport to="body">
      <div
        v-if="hover && !preview"
        class="pointer-events-none fixed z-[1280] flex items-stretch gap-2 rounded-lg border border-white/20 bg-slate-900/95 p-2 shadow-[0_18px_50px_rgba(15,23,42,0.45)]"
        :style="hoverStyle"
      >
        <div class="flex min-w-0 flex-col">
          <!-- 视频没有静帧：左栏给抽帧占位，识别信息全在右栏识别卡（航哥 2026-11-28） -->
          <div
            v-if="hover.isVideo"
            class="flex h-[190px] w-[340px] flex-col items-center justify-center gap-1.5 rounded bg-slate-800 text-slate-300"
          >
            <span class="text-2xl leading-none">▶</span>
            <span class="text-[11px]">{{ hover.label }} · 抽帧识别</span>
          </div>
          <img v-else :src="hover.src" :alt="hover.label" class="block max-h-[58vh] w-[340px] rounded object-contain" />
          <p class="mt-1 max-w-[340px] truncate px-0.5 text-[11px] text-slate-200">{{ hover.label }}</p>
        </div>
        <PhotoInsightCard
          :insight="hover.insight"
          :label="hover.label"
          :file-name="hover.file"
          :is-video="hover.isVideo"
          mode="hover"
        />
      </div>
    </Teleport>

    <!-- 大图预览 -->
    <Teleport to="body">
      <div
        v-if="preview"
        class="fixed inset-0 z-[1300] flex items-start justify-center gap-5 overflow-hidden bg-slate-950/85 p-6"
        role="presentation"
        @click="preview = null"
      >
        <!-- 左栏：大图 + 缩放旋转（航哥 2026-12-01：点击后左图右文，右栏放全部重要内容） -->
        <div class="flex min-w-0 flex-1 flex-col items-center justify-center gap-3 self-stretch" @click.stop>
        <img
          :src="preview.src"
          :alt="preview.label"
          class="max-h-[72vh] max-w-full rounded-lg object-contain transition-transform duration-200"
          :style="{ transform: `scale(${view.zoom}) rotate(${view.rotate}deg)` }"
          @click.stop
        />
        <div class="max-w-[720px] text-center" @click.stop>
          <p class="text-sm font-medium text-white">{{ preview.label }}</p>
        </div>
        <!-- 缩放与旋转工具条：全部按钮操作，不绑键盘快捷键 -->
        <div class="flex items-center gap-1 rounded-lg bg-white/10 px-1.5 py-1 backdrop-blur" @click.stop>
          <button type="button" class="h-8 w-8 rounded-md text-base leading-none text-white transition hover:bg-white/15" title="缩小" aria-label="缩小" @click="zoomBy(-0.25)">−</button>
          <span class="w-12 text-center text-xs tabular-nums text-white/90">{{ zoomPct }}%</span>
          <button type="button" class="h-8 w-8 rounded-md text-base leading-none text-white transition hover:bg-white/15" title="放大" aria-label="放大" @click="zoomBy(0.25)">+</button>
          <span class="mx-0.5 h-4 w-px bg-white/20"></span>
          <button type="button" class="h-8 rounded-md px-2.5 text-xs text-white transition hover:bg-white/15" title="逆时针旋转 90 度" @click="rotateBy(-90)">↺ 左转</button>
          <button type="button" class="h-8 rounded-md px-2.5 text-xs text-white transition hover:bg-white/15" title="顺时针旋转 90 度" @click="rotateBy(90)">↻ 右转</button>
          <span class="mx-0.5 h-4 w-px bg-white/20"></span>
          <button
            type="button"
            class="h-8 rounded-md px-2.5 text-xs text-white transition hover:bg-white/15 disabled:cursor-not-allowed disabled:text-white/30"
            :disabled="view.zoom === 1 && view.rotate === 0"
            @click="resetView"
          >重置</button>
        </div>
        </div>

        <!-- 右栏：全部重要内容，可上下滑动（只在新版页签出现；旧版页签保持纯图片预览） -->
        <PhotoInsightCard
          :insight="preview.insight"
          :label="preview.label"
          :file-name="preview.file"
          :is-video="preview.isVideo"
          mode="full"
        />

        <button
          type="button"
          class="absolute right-6 top-6 flex h-9 w-9 items-center justify-center rounded-md bg-white/10 text-white transition hover:bg-white/20"
          aria-label="关闭预览"
          @click.stop="preview = null"
        >
          <Icon :svg="strokeIconPaths.x" :size="16" />
        </button>
      </div>
    </Teleport>

    <!-- 导入弹窗（审核规则面板与禅模式均已整体下线，此处的规则弹窗分支为不可达死代码） -->
    <AuditImportDialog v-if="importState.open" @close="importState.open = false" @imported="importState.open = false" />
  </div>
</template>
