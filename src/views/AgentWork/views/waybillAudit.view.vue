<script lang="ts" setup>
import { Icon } from '@packages/icon';

import { strokeIconPaths } from '../strokeIconPaths';
import WaybillAuditBoard from './knowledgeBase/WaybillAuditBoard.vue';

/**
 * 运单审核 · 独立整页（航哥 2026-12-01）。
 * 原先运单审核是「我的知识库」下的二级页签（旧版 audit + 新版 audit2 两个同名页签），
 * 现搬到左侧「项目」分组下，与「异常运单列表」同级、位于其下方。
 *
 * 本页只有审核台（队列 + 详情），不含知识库的总览 / 路线 / POI 页签，也不含地图。
 * `hide-rules` 固定为真：不提供审核规则配置入口（判定标准内置固定）。
 * 连续审批（禅模式）与人工审批操作已整体下线，整单结论由 AI 给出并直接落地。
 */
</script>

<template>
  <div class="relative flex h-full flex-col overflow-hidden bg-[#fcfcfc]">
    <div class="flex h-12 items-center justify-between gap-4 border-b border-[#eeeeec] bg-[#fcfcfc] px-4">
      <div class="flex items-center gap-2.5">
        <div class="flex h-7 w-7 items-center justify-center rounded-md bg-[#f2f2ef] text-slate-700">
          <Icon :svg="strokeIconPaths.scanText" :size="16" />
        </div>
        <h1 class="text-sm font-semibold leading-5 text-slate-950">运单审核</h1>
      </div>
    </div>
    <!-- ⚠️ 这里必须是 overflow-y-auto（页面级滚动），不能是 overflow-hidden。
         WaybillAuditBoard 的根元素是自然高度的 `flex flex-col gap-4`（没有 h-full），
         它内部的队列区 / 详情区靠 `flex-1 + min-h-0 + overflow-y-auto` 滚动，
         而这要求父级给出确定高度。外层若用 overflow-hidden，内容超出部分会被直接裁掉，
         表现就是航哥遇到的「详情上下滑动滑不到底部」（2026-12-01）。 -->
    <!-- ⚠️ 这里必须是 overflow-hidden + 固定高度链，不能是 overflow-y-auto。
     审核台内部是「左队列 / 右详情」各自滚动的工作台布局，靠 flex-1 + min-h-0 分配高度，
     要求从页面根到这里每一层都有确定高度。外层一旦自己滚，高度就传不下去，
     详情区超过一屏的部分会被卡住滑不到底（航哥 2026-12-02 报的正是这个）。 -->
    <div class="min-h-0 flex-1 overflow-hidden px-5 py-5">
      <WaybillAuditBoard />
    </div>
  </div>
</template>
