<script lang="ts" setup>
import { computed, onBeforeUnmount, ref } from 'vue';

import { Icon } from '@packages/icon';

import { strokeIconPaths } from '../../strokeIconPaths';
import { synthesizeAudit, type AuditWaybill, type PhotoSlot } from './auditMockData';
import { addImportedWaybillsPending, auditState, importState } from './auditStore';
import { DIM_RULES, RECOGNITION_ITEMS, isRecOn, resolveRules } from './auditRules';
import { buildImportInsight, type PhotoInsight } from './photoInsights';

const emit = defineEmits<{ close: []; imported: [id: string] }>();

/**
 * 货类不让用户填（2026-11-27 航哥定）：界面上没有货类入口，恒为 UNSET_CARGO。
 * 2026-11-30 起审核规则**已不按货类区分**（航哥：「整体都不用区分货类」），全局只有一套统一模板，
 * 所以这里传什么货类都不影响结果——UNSET_CARGO 只是占位，resolveRules 已忽略该入参。
 */
const UNSET_CARGO = '未识别';

/**
 * 文件名关键词 → 槽位 id（模拟 AI 语义归位）。
 * 航哥 2026-11-30：认不出类型的（如自拍）、类型认得出但本单槽位范围没有该项的、
 * 以及对应识别项本次未启用的，**一律归「无归类」**（原「无需识别」态已取消）——
 * 都不参与核验，但识别卡都要输出「是什么照片 + 包含内容」。
 * 兜底模板没有磅单/出库单等细分单据槽位，语义命中后统一别名到「随车单据」(doc_common)，且单据类可多张同槽。
 * CROSS_ZONE 里的槽位不受上传分区限制：审批豁免证据是手机聊天截图，与装货/卸货环节无关，
 * 而 doc_exempt 在槽位库里的 phase 是 load——不加白名单的话，用户把它拖进卸货区就归位失败。
 */
const CROSS_ZONE = ['doc_exempt'];
const KEYWORDS: [RegExp, string][] = [
  [/空车|empty|车斗/i, 'empty'],
  [/盖前|装货中|loading/i, 'tarp_before_lf'],
  [/盖后|篷布|tarp|雨布/i, 'tarp_after_lf'],
  [/唛头|标识|mark/i, 'mark'],
  [/磅单|过磅|weight/i, 'doc_weight'],
  [/出库单|outbound/i, 'doc_outbound'],
  [/送货单|delivery/i, 'doc_delivery'],
  [/收货|receipt|签收/i, 'doc_receipt'],
  [/绑带|绳索|strap/i, 'strap'],
  [/捆扎|打包带|bundle/i, 'bundle'],
  [/垫木|托架|sleeper/i, 'sleeper'],
  [/铅封|封签|seal/i, 'lead_seal'],
  [/箱号|container/i, 'container_no'],
  [/铺底|垫布|base/i, 'base_cloth'],
  [/审批|豁免|同意|approval|exempt|微信|聊天/i, 'doc_exempt'],
  [/车牌|号牌|plate/i, 'plate_front'],
  [/车尾|挂车|trailer/i, 'plate_rear'],
];

/**
 * 上传分区（航哥 2026-11-27 二次定）：只分 **装货 / 卸货** 两块，去掉「单据或其他」。
 * 两块的约定范围一样：车辆照片 + 单据照片 + 称重照片（+ 视频）。
 * 单据不再单独成块——磅单/出库单属于装货环节，送货单/收货确认书属于卸货环节，按环节归位更自然。
 */
type UploadCat = 'load' | 'unload';

const CATS: { id: UploadCat; label: string; hint: string }[] = [
  { id: 'load', label: '装货照片 / 视频', hint: '车辆照片、单据照片、称重照片，可含视频' },
  { id: 'unload', label: '卸货照片 / 视频', hint: '车辆照片、单据照片、称重照片，可含视频' },
];

interface Picked {
  name: string;
  /** 字节数：与文件名一起当图像哈希的代理，用于重复检测（正式链路由平台算哈希随入参传） */
  size: number;
  url: string;
  /**
   * 重复判定（v2.5 §08，航哥 2026-12-01：「凡是重复的，我们都直接废弃」）：
   * sameGroup = 同一侧内部重复（废弃后出现的那张，先出现的保留为有效材料）；
   * crossGroup = 装货侧与卸货侧出现同一张图（**两侧都废弃**，并按检出作假 R3 驳回）。
   */
  dup?: 'none' | 'sameGroup' | 'crossGroup';
  /** 与哪个文件重复（同组指向先出现的那张，跨组指向对侧那张） */
  dupOf?: string;
  ratio: number;
  kind: 'image' | 'video';
  /** 归位到的槽位 id（视频归到卸货视频；认不出类型的归到 UNCLASSIFIED） */
  slotId: string;
  /** 文件名是否命中槽位语义（false = 无归类，航哥 2026-11-28） */
  matched: boolean;
  /** 文件名命中的原始语义槽位 id（可能不在本单槽位池，如磅单→doc_weight；用于识别卡报出真实类型） */
  semId?: string;
  /** 来自哪个上传分区 */
  cat: UploadCat;
}

/** 无归类桶的标识：不在槽位库里，只用于分组展示与识别属性 */
const UNCLASSIFIED = 'unclassified';

const stage = ref<'pick' | 'running'>('pick');
const stageText = ref('');
const picked = ref<Picked[]>([]);
const errorText = ref('');
const timers: number[] = [];

/** 全部选填：一个字段都不填、只丢照片进来也能审 */
const form = ref({
  id: '',
  plate: '',
  trailerPlate: '',
  batchNo: '',
  pieces: '',
  unitWeight: '',
});

/** 当前套用的规则：货类未识别 → 通用兜底模板 */
const rules = computed(() => resolveRules(UNSET_CARGO));
const allSlots = computed(() => rules.value.slots);
const requiredSlots = computed(() => allSlots.value.filter((s) => s.required));

/**
 * **有效材料** = 未被废弃的文件（航哥 2026-12-01：凡重复一律废弃）。
 * 废弃图仍会渲染、仍返回识别信息（归档留痕、便于人工查证），但**不进任何计数**：
 * 实到张数、覆盖槽位、防作假分母都只数有效材料——否则"用一张图充两个槽位"反而能把完整性刷满。
 */
const validPicked = computed(() => picked.value.filter((p) => !p.dup || p.dup === 'none'));
const discardedPicked = computed(() => picked.value.filter((p) => !!p.dup && p.dup !== 'none'));
const imageCount = computed(() => validPicked.value.filter((p) => p.kind === 'image').length);
const videoCount = computed(() => validPicked.value.filter((p) => p.kind === 'video').length);
const coveredSlotIds = computed(() => [...new Set(validPicked.value.filter((p) => p.slotId !== UNCLASSIFIED).map((p) => p.slotId))]);

/**
 * 每个分区可归位的槽位池：单据区只吃 doc_* 槽位，装/卸货区不吃 doc_*。
 * 分开区之后归位比"全靠文件名猜"准得多——用户已经告诉我们这批文件属于哪一类。
 */
const catSlots = computed(() => {
  const all = allSlots.value;
  // 单据槽位按自己的 phase 归到装货或卸货，不再单独一块
  return {
    load: all.filter((s) => s.phase === 'load'),
    unload: all.filter((s) => s.phase === 'unload'),
  } as Record<UploadCat, typeof all>;
});

function pickedOf(cat: UploadCat) {
  return picked.value.filter((p) => p.cat === cat);
}

/** 本次生效的信息识别项（第①层勾选结果），浓缩展示在弹窗底部 */
const activeRecLabels = computed(() => RECOGNITION_ITEMS.filter((r) => isRecOn(r.id)).map((r) => r.label));

/** 唯一的开始条件：有文件。运单号/车牌都不再拦人 */
const canStart = computed(() => picked.value.length > 0);

/** 运单号不填就自动生成——采用灵动系统的运单号规则（航哥 2026-11-28）：
 *  YSD + yyyyMMdd + 当日 5 位序号（如 YSD2026110205110），序号在队列内当日已有单基础上递增，保证不撞号 */
function nextId(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const prefix = `YSD${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
  const taken = new Set(auditState.waybills.map((w) => w.id));
  let max = 0;
  taken.forEach((id) => {
    if (id.startsWith(prefix)) {
      const n = parseInt(id.slice(prefix.length), 10);
      if (Number.isFinite(n) && n > max) max = n;
    }
  });
  let seq = max + 1;
  while (taken.has(`${prefix}${String(seq).padStart(5, '0')}`)) seq += 1;
  return `${prefix}${String(seq).padStart(5, '0')}`;
}

function clearTimers() {
  timers.forEach((t) => window.clearTimeout(t));
  timers.length = 0;
}
onBeforeUnmount(() => {
  clearTimers();
  picked.value.forEach((p) => URL.revokeObjectURL(p.url));
});

/** 实测宽高比：横竖构图差异大，先量再排，否则缩略图会跳动 */
function measureRatio(file: File, url: string): Promise<number> {
  return new Promise((resolve) => {
    if (file.type.startsWith('video')) {
      const v = document.createElement('video');
      v.preload = 'metadata';
      v.onloadedmetadata = () => resolve(v.videoWidth && v.videoHeight ? +(v.videoWidth / v.videoHeight).toFixed(2) : 1.78);
      v.onerror = () => resolve(1.78);
      v.src = url;
      return;
    }
    const img = new Image();
    img.onload = () => resolve(img.naturalWidth && img.naturalHeight ? +(img.naturalWidth / img.naturalHeight).toFixed(2) : 0.75);
    img.onerror = () => resolve(0.75);
    img.src = url;
  });
}

/**
 * 全自动归位：分区先定大类，再在**该分区的槽位池内**按文件名语义归位。
 * - 细分单据槽位（磅单/出库单/送货单/收货确认书）不在池里时，别名到「随车单据」(doc_common)；
 * - 单据类槽位可多张共存（一单多张单据是常态），车辆方位节点保持一节点一张；
 * - 语义完全不命中的（例如自拍）归入「无归类」（航哥 2026-11-28），不再硬塞必拍节点——
 *   旧兜底会拿自拍顶替节点照片，让完整性虚高、客户对不上账。
 * 追加而不是覆盖：往同一分区再拖一批不会把前一批冲掉。
 */
function assignSlots(files: File[], urls: string[], ratios: number[], cat: UploadCat) {
  const pool = catSlots.value[cat];
  if (!pool.length) return;
  const used = new Set(pickedOf(cat).map((p) => p.slotId));
  const inPool = (id: string) => pool.some((s) => s.id === id);
  // 重复检测（v2.5 §08）：原型用「文件名 + 字节数」作图像哈希的代理。
  // ⚠️ 同节点连拍两张相似但不同的照片是**合法**的（哈希不同），别把补拍误判成作假。
  const seen = new Map<string, Picked>();
  picked.value.forEach((p) => { if (!p.dup || p.dup === 'none') seen.set(`${p.name}|${p.size}`, p); });
  const added: Picked[] = files.map((f, i) => {
    const isVideo = f.type.startsWith('video');
    let slotId = UNCLASSIFIED;
    let matched = false;
    let semId: string | undefined;
    if (isVideo) {
      // 视频只可能是卸货视频；万一丢进别的分区，也归到 unload_video
      slotId = pool.find((s) => s.id === 'unload_video')?.id ?? 'unload_video';
      matched = true;
    } else {
      const sem = KEYWORDS.find(([re]) => re.test(f.name));
      semId = sem?.[1];
      if (sem) {
        let id = sem[1];
        // 兜底模板没有细分单据槽位 → 别名到随车单据
        if (id.startsWith('doc_') && id !== 'doc_exempt' && !inPool(id) && inPool('doc_common')) {
          id = 'doc_common';
        }
        if ((CROSS_ZONE.includes(id) || inPool(id)) && (id.startsWith('doc_') || !used.has(id))) {
          slotId = id;
          matched = true;
        }
      }
    }
    if (matched && !slotId.startsWith('doc_')) used.add(slotId);
    const pk: Picked = { name: f.name, size: f.size, url: urls[i], ratio: ratios[i], kind: isVideo ? 'video' as const : 'image' as const, slotId, matched, semId, cat };
    const key = `${f.name}|${f.size}`;
    const prev = seen.get(key);
    if (prev) {
      pk.dup = prev.cat === cat ? 'sameGroup' : 'crossGroup';
      pk.dupOf = prev.url;
      // 跨组重复：装货侧与卸货侧出现同一张图 → **两侧都废弃**（一张图不可能同时是装货现场和卸货现场）
      if (pk.dup === 'crossGroup') { prev.dup = 'crossGroup'; prev.dupOf = pk.url; }
    } else {
      seen.set(key, pk);   // 同组重复时不登记新的一张：先出现的才是保留下来的有效材料
    }
    return pk;
  });
  picked.value = [...picked.value, ...added];
}

/** 50 个上限是两个分区合计（与接口 photos[] 上限一致） */
function guardCount(incoming: number): boolean {
  if (incoming > 50 || picked.value.length + incoming > 50) {
    errorText.value = `两个分区合计最多 50 个文件（已选 ${picked.value.length} 个，本次 ${incoming} 个）`;
    return false;
  }
  return true;
}

async function onFiles(event: Event, cat: UploadCat) {
  const input = event.target as HTMLInputElement;
  const files = [...(input.files ?? [])].filter((f) => f.type.startsWith('image') || f.type.startsWith('video'));
  input.value = '';
  if (!files.length) { errorText.value = '未识别到图片或视频文件'; return; }
  if (!guardCount(files.length)) return;
  errorText.value = '';
  const urls = files.map((f) => URL.createObjectURL(f));
  assignSlots(files, urls, await Promise.all(files.map((f, i) => measureRatio(f, urls[i]))), cat);
}

function onDrop(event: DragEvent, cat: UploadCat) {
  event.preventDefault();
  const files = [...(event.dataTransfer?.files ?? [])].filter((f) => f.type.startsWith('image') || f.type.startsWith('video'));
  if (!files.length) return;
  if (!guardCount(files.length)) return;
  errorText.value = '';
  const urls = files.map((f) => URL.createObjectURL(f));
  Promise.all(files.map((f, i) => measureRatio(f, urls[i]))).then((ratios) => assignSlots(files, urls, ratios, cat));
}


function startAudit() {
  if (!canStart.value || stage.value === 'running') return;
  stage.value = 'running';
  stageText.value = '已加入识别队列';
  importState.running = true;
  importState.stage = stageText.value;
  // 结论不在弹窗里展示：直接入队成「待识别」，识别进度在队列卡片和运单详情里跑（航哥 2026-11-27）
  timers.push(window.setTimeout(() => {
    const id = commitToQueue();
    importState.running = false;
    importState.stage = '';
    importState.open = false;
    if (id) emit('imported', id);
  }, 420));
}

/** 结论与内置样本走同一套收敛规则（synthesizeAudit）；入队先是「待识别」，识别跑完才转「待人工确认」 */
function commitToQueue(): string {
  // 件数与单件毛重（航哥 2026-12-01 加回导入表单）→ 登记基准：
  // 件数一致直接拿登记件数比对；重量一致的登记毛重 = 件数 × 单件毛重(kg)。
  // 留空或无法解析 → 传 undefined，对应判定项照旧「不适用」，不伪造通过。
  const piecesNum = Number.parseInt(form.value.pieces.trim(), 10);
  const unitKg = Number.parseFloat(form.value.unitWeight.trim());
  const regPieces = Number.isFinite(piecesNum) && piecesNum > 0 ? `${piecesNum} 件` : '';
  const regWeight = regPieces && Number.isFinite(unitKg) && unitKg > 0
    ? `${((piecesNum * unitKg) / 1000).toFixed(2)} 吨`
    : '';
  const importantDims = DIM_RULES
    .filter((d) => rules.value.dims.some((x) => x.dim === d.dim) && d.defaultImportant)
    .map((d) => d.dim);
  const r = synthesizeAudit({
    cargo: UNSET_CARGO,
    plate: form.value.plate.trim(),
    trailerPlate: form.value.trailerPlate.trim(),
    batchNo: form.value.batchNo.trim(),
    pieces: regPieces || undefined,
    registeredWeight: regWeight || undefined,
    dims: rules.value.dims.map((d) => d.dim),
    importantDims,
    requiredSlots: requiredSlots.value.map((s) => ({ id: s.id, label: s.label })),
    coveredSlots: coveredSlotIds.value,
    imageCount: imageCount.value,
    videoCount: videoCount.value,
    hasExemptDoc: validPicked.value.some((p) => p.slotId === 'doc_exempt'),
    // 跨组重复 → 防作假判不合格（R3 驳回，且不受图片质量门槛压制）；同组重复只废弃不驳
    crossGroupDupCount: discardedPicked.value.filter((p) => p.dup === 'crossGroup').length,
    sameGroupDupCount: discardedPicked.value.filter((p) => p.dup === 'sameGroup').length,
  });

  // ⚠️ ratios / insights 都以 blob URL 为键：槽位 files 存的是 url，photoRatio / insightOf 按 file(=url) 查表。
  // ratios 之前误用 p.name 作键，导入照片的实测宽高比永远查不到（全走 0.75 兜底），本轮一并修复。
  const ratios: Record<string, number> = {};
  const insights: Record<string, PhotoInsight> = {};
  const groups = new Map<string, Picked[]>();
  /** 因重复被废弃的文件：不进槽位、不计入实到张数，落到「不参与核验照片」分组（v2.5 §07 成因⑥） */
  const discarded: Picked[] = [];
  picked.value.forEach((p) => {
    ratios[p.url] = p.ratio;
    // 识别卡在提交识别这一刻按当时的规则勾选定稿（verify / unclassified），不回溯
    const ins = buildImportInsight({
      fileName: p.name,
      slotId: p.slotId,
      matched: p.matched,
      semId: p.semId,
      cat: p.cat,
      isVideo: p.kind === 'video',
      plate: form.value.plate.trim(),
      batchNo: form.value.batchNo.trim(),
    });
    // 废弃图**仍返回完整识别信息**（归档留痕、便于人工查证），只是不作为有效材料
    insights[p.url] = (p.dup && p.dup !== 'none')
      ? {
          ...ins,
          dup: p.dup,
          dupOf: p.dupOf,
          valid: false,
          usedBy: p.dup === 'crossGroup'
            ? '跨组重复（装货与卸货出现同一张图），已废弃：不计入实到张数、不参与核验，按检出作假处理'
            : '同组重复（同一侧出现同一张图），已废弃：不计入实到张数、不参与核验',
        }
      : ins;
    if (p.dup && p.dup !== 'none') { discarded.push(p); return; }
    const list = groups.get(p.slotId) ?? [];
    list.push(p);
    groups.set(p.slotId, list);
  });
  const buildSlots = (phase: 'load' | 'unload'): PhotoSlot[] => {
    const slots = allSlots.value
      .filter((s) => s.phase === phase)
      .map((s) => {
        const files = (groups.get(s.id) ?? []).map((f) => f.url);
        return {
          slot: s.label,
          ruleId: s.id,
          kind: s.id === 'mark' ? 'mark' : s.id === 'doc_exempt' ? 'exempt' : s.id.startsWith('doc_') ? 'doc' : undefined,
          files,
          count: files.length,
          note: files.length ? s.check : '',
          missing: files.length === 0 && s.required,
        } as PhotoSlot;
      })
      .filter((s) => s.count > 0 || s.missing);
    // 不参与核验的照片单独成槽（航哥 2026-11-28，11-30 三态恢复后改名）：详情里单独分组展示。
    // v2.5 §07 起这一组还收容**因重复被废弃的图**（成因⑥）——它们同样不参与核验，但要标出废弃原因。
    const un = [
      ...(groups.get(UNCLASSIFIED) ?? []).filter((f) => f.cat === phase),
      ...discarded.filter((f) => f.cat === phase),
    ];
    if (un.length) {
      slots.push({
        // 这一组里混着三种：noNeed（类型认得出，只是本单范围没有/识别能力未上线）、
        // unclassified（压根认不出，如自拍）、以及**重复废弃**。组名不能只叫「无归类」。
        slot: `不参与核验照片（${phase === 'load' ? '装货区' : '卸货区'}）`,
        kind: 'unclassified',
        files: un.map((f) => f.url),
        count: un.length,
        note: '无需识别、未检出业务类型或重复废弃，均不参与核验',
      });
    }
    return slots;
  };

  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
  // 承运商 / 装卸货地已从导入表单去掉（2026-11-27）：接口推送才带这些，导入路径留空，由详情区显示「未提供」。
  // 件数与单件毛重 2026-12-01 加回（航哥）：作「件数一致 / 重量一致」的登记基准（见 commitToQueue 前段解析）。
  const waybill: AuditWaybill = {
    id: form.value.id.trim() || nextId(),
    plate: form.value.plate.trim(),
    trailerPlate: form.value.trailerPlate.trim(),
    cargo: UNSET_CARGO,
    batchNo: form.value.batchNo.trim(),
    pieces: regPieces,
    weight: regWeight,
    loadPlace: '',
    unloadPlace: '',
    carrier: '',
    fieldSources: {
      ...(form.value.plate.trim() ? { plate: 'manual' as const } : {}),
      ...(form.value.trailerPlate.trim() ? { trailerPlate: 'manual' as const } : {}),
      ...(form.value.batchNo.trim() ? { batchNo: 'manual' as const } : {}),
    },
    loadTime: stamp,
    pushTime: stamp,
    status: 'queued',
    hasImages: true,
    origin: 'import',
    ratios,
    insights,
    loadSlots: buildSlots('load'),
    unloadSlots: buildSlots('unload'),
    videos: picked.value.filter((p) => p.kind === 'video').map((p) => ({ file: p.url, label: '卸货视频', duration: '—' })),
    // 结论先留空：识别跑完由 store 的 beginRecognition 回调落进来
    disposition: 'pass',
    summary: '',
    dimensions: [],
    human: 'pending',
    feedback: '',
    comment: '',
    auditor: '',
    auditedAt: '',
  };
  addImportedWaybillsPending([waybill], {
    [waybill.id]: { dimensions: r.dimensions, disposition: r.disposition, summary: r.summary },
  });
  return waybill.id;
}

function handleClose() {
  if (stage.value === 'running') return;
  clearTimers();
  importState.running = false;
  importState.stage = '';
  importState.open = false;
  emit('close');
}
</script>

<template>
  <Teleport to="body">
    <div class="fixed inset-0 z-[1200] flex items-center justify-center bg-slate-950/40 p-4 sm:p-6" role="presentation">
      <div
        class="flex w-full max-w-[1040px] flex-col overflow-hidden rounded-xl bg-white shadow-[0_24px_70px_rgba(15,23,42,0.24),0_4px_16px_rgba(15,23,42,0.08)]"
        style="height: min(86vh, 900px)"
        role="dialog"
        aria-modal="true"
        aria-labelledby="audit-import-title"
      >
        <div class="flex items-start justify-between gap-4 border-b border-[#e7e7e3] px-5 py-4">
          <div class="min-w-0">
            <h2 id="audit-import-title" class="text-base font-semibold leading-6 text-slate-950">导入照片审核</h2>
            <p class="mt-1 text-xs leading-5 text-slate-500">
              与接口推送同一条链路：<b class="font-medium text-slate-700">只要有照片就能审</b>。这里只做分类上传，运单信息全部选填；提交后进入「待识别」队列，由大卡数字人完成归位与逐项核验。
            </p>
          </div>
          <button
            type="button"
            class="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-400 transition hover:bg-[#f2f2ef] hover:text-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
            aria-label="关闭"
            title="关闭"
            :disabled="stage === 'running'"
            @click="handleClose"
          >
            <Icon :svg="strokeIconPaths.x" :size="15" />
          </button>
        </div>

        <div class="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
          <!-- 上传：只分 装货 / 卸货 两块（航哥 2026-11-27 二次定，去掉「单据或其他」） -->
          <div>
            <div class="mb-1.5 flex items-center justify-between">
              <span class="text-xs font-medium text-slate-600">
                照片 / 视频上传
                <span class="ml-1 font-normal text-slate-400">按装货、卸货分两块传，归位更准</span>
              </span>
              <span class="text-[11px] text-slate-400">
                共 {{ picked.length }} 个（图片 {{ imageCount }} · 视频 {{ videoCount }}）· 两块合计上限 50
              </span>
            </div>
            <div class="grid grid-cols-2 gap-2.5">
              <div v-for="c in CATS" :key="c.id" class="rounded-md border border-[#e3e3df] bg-white p-2">
                <p class="text-[11px] font-medium leading-4 text-slate-700">{{ c.label }}</p>
                <p class="mb-1.5 mt-0.5 text-[10.5px] leading-4 text-slate-400">{{ c.hint }}</p>
                <label
                  class="flex cursor-pointer flex-col items-center justify-center gap-1 rounded border border-dashed border-[#c8c8c2] bg-[#fbfbfa] px-2 py-3 transition hover:border-slate-400 hover:bg-[#f7f7f5]"
                  @drop.prevent="onDrop($event, c.id)"
                  @dragover.prevent
                >
                  <Icon :svg="strokeIconPaths.upload" :size="15" svg-class="text-slate-400" />
                  <span class="text-[10.5px] text-slate-500">点击选择或拖入</span>
                  <!-- 每块都有自己的 hidden input，这是点击选文件的唯一入口，漏掉就点不动 -->
                  <input
                    type="file"
                    class="hidden"
                    multiple
                    accept="image/*,video/*"
                    @change="onFiles($event, c.id)"
                  />
                </label>
                <p v-if="pickedOf(c.id).length" class="mt-1.5 text-[10.5px] leading-4 text-slate-600">
                  已选 <b class="text-slate-900">{{ pickedOf(c.id).length }}</b> 个
                </p>
              </div>
            </div>
            <p class="mt-1.5 text-[11px] leading-4 text-slate-400">JPEG / PNG / HEIC / MP4 · 只上传照片也能出结论</p>
            <p v-if="errorText" class="mt-1 text-[11px] text-red-600">{{ errorText }}</p>
          </div>

          <!-- 已选文件：只做分类回显（航哥 2026-11-27：导入页只是导入，此时此刻不识别）。
               节点归位、必拍齐全与否都是识别阶段的结论，一律不在这里出现。 -->
          <div v-if="picked.length">
            <p class="mb-1.5 text-xs text-slate-600">
              已选 <b class="text-slate-900">{{ picked.length }}</b> 个文件
              <span class="ml-1 text-slate-400">· 提交后由大卡数字人识别与核验</span>
            </p>
            <div class="space-y-2 rounded-md border border-[#e3e3df] bg-[#fbfbfa] p-2.5">
              <!-- ⚠️ 必须用 <template v-for> + 内层 v-if，不能把 v-show 直接挂在 v-for 元素上：
                   实测首帧 picked 为空时 v-show 写入的内联 display:none 在数据更新后不会还原，
                   装货区已经归位了照片（标题都显示「1 个」、figure 也渲染了）却整块不可见，
                   用户会以为拖拽上传失败。v-if 走的是创建/销毁，不存在残留内联样式的问题。 -->
              <template v-for="c in CATS" :key="c.id">
              <div v-if="pickedOf(c.id).length">
                <p class="mb-1 text-[10.5px] text-slate-400">{{ c.label }} · {{ pickedOf(c.id).length }} 个</p>
                <div class="flex flex-wrap gap-2">
                  <figure v-for="p in pickedOf(c.id)" :key="p.url" class="m-0 w-[76px]">
                    <img
                      v-if="p.kind === 'image'"
                      :src="p.url"
                      :alt="p.name"
                      :style="{ aspectRatio: String(p.ratio) }"
                      class="h-[62px] w-full rounded border border-[#e3e3df] bg-[#f2f2ef] object-contain"
                    />
                    <div v-else class="flex h-[62px] w-full items-center justify-center rounded border border-[#e3e3df] bg-slate-800 text-white">
                      <Icon :svg="strokeIconPaths.eye" :size="14" />
                    </div>
                    <!-- 只显示文件名：槽位标签是识别结果，导入阶段不该出现 -->
                    <figcaption class="mt-1 truncate text-[10px] text-slate-500" :title="p.name">
                      {{ p.name }}
                    </figcaption>
                  </figure>
                </div>
              </div>
              </template>
            </div>
          </div>

          <!-- 运单信息：六项全部选填 -->
          <div>
            <div class="mb-1.5 flex items-baseline justify-between">
              <span class="text-xs font-medium text-slate-600">
                运单信息
                <span class="ml-1 font-normal text-slate-400">全部选填，不填也能审</span>
              </span>
              <span class="text-[11px] text-slate-400">填得越全，可比对的项越多</span>
            </div>
            <div class="grid grid-cols-3 gap-2.5">
              <label class="block text-[11px] text-slate-500">
                <span class="mb-1 block">运单号</span>
                <input v-model="form.id" type="text" placeholder="不填自动生成" class="h-9 w-full rounded border border-[#deded9] bg-[#fbfbfa] px-2.5 text-xs text-slate-800 outline-none focus:border-blue-400 focus:bg-white" />
              </label>
              <label class="block text-[11px] text-slate-500">
                <span class="mb-1 block">车牌号</span>
                <input v-model="form.plate" type="text" placeholder="冀A88888" class="h-9 w-full rounded border border-[#deded9] bg-[#fbfbfa] px-2.5 text-xs text-slate-800 outline-none focus:border-blue-400 focus:bg-white" />
              </label>
              <label class="block text-[11px] text-slate-500">
                <span class="mb-1 block">挂车号</span>
                <input v-model="form.trailerPlate" type="text" placeholder="冀A8888挂" class="h-9 w-full rounded border border-[#deded9] bg-[#fbfbfa] px-2.5 text-xs text-slate-800 outline-none focus:border-blue-400 focus:bg-white" />
              </label>
              <label class="block text-[11px] text-slate-500">
                <span class="mb-1 block">批次号</span>
                <input v-model="form.batchNo" type="text" placeholder="不填则跳过批次比对" class="h-9 w-full rounded border border-[#deded9] bg-[#fbfbfa] px-2.5 text-xs text-slate-800 outline-none focus:border-blue-400 focus:bg-white" />
              </label>
              <label class="block text-[11px] text-slate-500">
                <span class="mb-1 block">件数</span>
                <input v-model="form.pieces" type="text" inputmode="numeric" placeholder="如 152，不填则件数不比对" class="h-9 w-full rounded border border-[#deded9] bg-[#fbfbfa] px-2.5 text-xs text-slate-800 outline-none focus:border-blue-400 focus:bg-white" />
              </label>
              <label class="block text-[11px] text-slate-500">
                <span class="mb-1 block">单件毛重（kg）</span>
                <input v-model="form.unitWeight" type="text" inputmode="decimal" placeholder="如 250，与件数折算登记毛重" class="h-9 w-full rounded border border-[#deded9] bg-[#fbfbfa] px-2.5 text-xs text-slate-800 outline-none focus:border-blue-400 focus:bg-white" />
              </label>
            </div>
            <!-- 浓缩展示本次生效的「信息识别项」（航哥 2026-11-27），跟着右上审核规则的勾选走 -->
            <div class="mt-2 rounded-md border border-[#e3e3df] bg-[#fbfbfa] px-2.5 py-2">
              <p class="mb-1 text-[11px] leading-4 text-slate-500">
                提交后将识别 <b class="font-medium text-slate-900">{{ activeRecLabels.length }}</b> 项信息
                <span class="ml-1 text-slate-400">· 识别进度与结论在队列和运单详情里看</span>
              </p>
              <div class="flex flex-wrap gap-1">
                <span
                  v-for="lb in activeRecLabels"
                  :key="lb"
                  class="rounded border border-slate-200 bg-white px-1.5 py-px text-[10.5px] leading-4 text-slate-600"
                >{{ lb }}</span>
              </div>
            </div>
          </div>

          <!-- 入队提示：不再放假进度条。
               真实的识别进度在队列卡片与运单详情里跑（store 的 RECOG_STAGES），
               弹窗里再摆一条恒为 0% 的进度只会自相矛盾。 -->
          <div v-if="stage === 'running'" class="flex items-center gap-2 rounded-md border border-[#e3e3df] bg-[#fbfbfa] px-4 py-3">
            <Icon :svg="strokeIconPaths.refresh" :size="14" svg-class="animate-spin text-slate-500" />
            <span class="text-xs text-slate-700">{{ stageText }}，正在打开该单…</span>
          </div>
        </div>

        <div class="flex items-center justify-between gap-3 border-t border-[#e7e7e3] bg-[#fbfbfa] px-5 py-3.5">
          <span class="text-[11px] leading-4 text-slate-500">
            {{ picked.length
              ? `已就绪 ${picked.length} 个文件，可直接开始识别`
              : '先上传至少 1 张照片或视频' }}
          </span>
          <div class="flex shrink-0 items-center gap-2">
            <button
              v-if="stage === 'pick'"
              type="button"
              class="h-9 rounded-md px-3 text-sm text-slate-600 transition hover:bg-[#f0f0ed] hover:text-slate-900"
              @click="handleClose"
            >
              取消
            </button>
            <button
              type="button"
              class="h-9 rounded-md bg-slate-900 px-4 text-sm font-medium text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-300"
              :disabled="!canStart || stage === 'running'"
              @click="startAudit"
            >
              {{ stage === 'running' ? '识别中…' : '开始识别并入队' }}
            </button>
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>
