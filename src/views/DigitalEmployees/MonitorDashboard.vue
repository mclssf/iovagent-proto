<script setup lang="ts">
import { computed, ref } from 'vue';
import { Icon } from '@packages/icon';
import { strokeIconPaths } from '@/views/AgentWork/strokeIconPaths';
import { stages } from './dashboard';
import { issueActionLabel, type Category, type IssueGroup, type MonitoredOrder, type MonitorRules } from './types';

const props = defineProps<{
  orders: MonitoredOrder[];
  groups: IssueGroup[];
  handledCount: number;
  rules: MonitorRules;
  paused: boolean;
  timingEnabled: { load: boolean; unload: boolean };
}>();
const emit = defineEmits<{
  close: [];
  settings: [];
  inspect: [group: IssueGroup];
  action: [group: IssueGroup];
  timing: [category: Category];
  stage: [stage: typeof stages[number]];
  order: [orderId: string];
}>();
const expanded = ref(false);
const counts = computed(() => stages.map(stage => props.orders.filter(order => order.status === stage).length));
const timing = computed(() => (['装货地超时', '卸货地超时'] as const).map((category, index) => ({
  category, count: new Set(props.groups.filter(group => group.category === category).flatMap(group => group.orderIds)).size,
  limit: index === 0 ? props.rules.loadMinutes : props.rules.unloadMinutes,
  enabled: index === 0 ? props.timingEnabled.load : props.timingEnabled.unload,
})));
const priority = computed(() => {
  const byOrder = new Map<string, IssueGroup[]>();
  for (const group of props.groups) for (const id of group.orderIds) {
    const related = byOrder.get(id) ?? [];
    related.push(group);
    byOrder.set(id, related);
  }
  const ranked = props.orders.flatMap(order => {
    const groups = byOrder.get(order.id);
    return groups ? [{ order, groups, high: groups.filter(group => group.high).length }] : [];
  }).sort((a, b) => b.high - a.high || b.groups.length - a.groups.length);
  const byVehicle = new Map<string, typeof ranked[number]>();
  for (const row of ranked) {
    const key = row.order.plate || row.order.id;
    if (!byVehicle.has(key)) byVehicle.set(key, row);
  }
  const representatives = new Set(byVehicle.values());
  return [...representatives, ...ranked.filter(row => !representatives.has(row))].slice(0, 4)
    .map(item => ({ ...item.order,
      summary: item.groups.map(group => `${group.category}（${group.place}）`).join('、'),
    }));
});
const featuredCategories: Category[] = ['地址解析高风险', '异常停车', '其他在途异常'];
const prioritized = computed(() => {
  const featured = featuredCategories.flatMap(category => {
    const match = props.groups.find(group => group.category === category);
    return match ? [match] : [];
  });
  return [...featured, ...props.groups.filter(group => !featured.includes(group))];
});
const stagesColors = ['#a6b9c6', '#e6bd7a', '#72b9ed', '#8bcfc5', '#b8d9ae'];
const issueIcons: Record<Category, string> = {
  地址解析高风险: strokeIconPaths.map,
  异常停车: strokeIconPaths.truck,
  超时停车风险: strokeIconPaths.truck,
  装货地超时: strokeIconPaths.alarmClock,
  卸货地超时: strokeIconPaths.alarmClock,
  其他在途异常: strokeIconPaths.alert,
};
const shown = computed(() => expanded.value ? prioritized.value : prioritized.value.slice(0, 3));
</script>

<template>
  <aside class="employee-dashboard" aria-label="监控看板">
    <header class="dash-header">
      <span class="dash-icon" aria-hidden="true"><Icon :svg="strokeIconPaths.panels" :size="17" /></span>
      <h2>监控看板</h2>
      <span class="dash-controls">
        <button type="button" title="调整监控规则" aria-label="调整监控规则" @click="emit('settings')">
          <Icon :svg="strokeIconPaths.settings" :size="15" /><span>规则</span>
        </button>
        <button type="button" title="收起看板" aria-label="收起看板" @click="emit('close')"><Icon :svg="strokeIconPaths.x" :size="16" /></button>
      </span>
    </header>

    <div class="dash-content">
      <section class="overview" aria-label="运单监控概览">
        <div class="total">
          <div><span>监控运单</span><p><strong>{{ orders.length }}</strong><small>单</small></p></div>
          <span class="live-label" :class="{ paused }"><i></i>{{ paused ? '已暂停' : '演示监控中' }}</span>
        </div>
        <div class="stage-band" aria-hidden="true">
          <span v-for="(stage, index) in stages" v-show="counts[index] > 0" :key="stage"
            :style="{ flexGrow: counts[index], backgroundColor: stagesColors[index] }"></span>
        </div>
        <div class="stage-grid">
          <button v-for="(stage, index) in stages" :key="stage" type="button" @click="emit('stage', stage)">
            <strong>{{ counts[index] }}</strong><span><i :style="{ backgroundColor: stagesColors[index] }"></i>{{ stage }}</span>
          </button>
        </div>
      </section>
      <section class="dash-section">
        <div class="section-heading"><h3>时效监控</h3></div>
        <div class="timing-grid">
          <button v-for="item in timing" :key="item.category" type="button" :disabled="!item.enabled" @click="emit('timing', item.category)">
            <span class="timing-label"><Icon :svg="strokeIconPaths.alarmClock" :size="14" />{{ item.category }}</span>
            <b v-if="item.enabled" :class="{ alert: item.count }">{{ item.count }} <small>单</small></b>
            <small>{{ item.enabled ? `阈值 ${item.limit} 分钟` : '未启用' }}</small>
          </button>
        </div>
      </section>
      <section class="dash-section">
        <div class="section-heading">
          <div class="heading-with-count"><h3>重点异常</h3><span class="issue-count">{{ groups.length }} 组待处理</span></div>
          <button v-if="groups.length > 3" type="button" class="expand" :aria-expanded="expanded" aria-controls="dashboard-issue-list" @click="expanded = !expanded">
            {{ expanded ? '收起' : '查看全部' }}<Icon :svg="strokeIconPaths.chevron" :size="12" />
          </button>
        </div>
        <p v-if="handledCount" class="handled">已处置 {{ handledCount }} 条</p>
        <p v-if="!groups.length" class="empty">当前范围内没有待处理异常。</p>
        <div id="dashboard-issue-list" class="issue-list">
          <article v-for="group in shown" :key="group.id" class="issue-entry">
            <button class="issue-row" type="button" @click="emit('inspect', group)">
              <span :class="['issue-icon', { high: group.high }]" aria-hidden="true"><Icon :svg="issueIcons[group.category]" :size="17" /></span>
              <span class="issue-copy"><span :class="['risk', { high: group.high }]">{{ group.category }}</span><b>{{ group.place }}</b><small>{{ group.description }}</small></span>
              <span class="issue-volume"><strong>{{ group.orderIds.length }}</strong><small>单</small><Icon :svg="strokeIconPaths.chevron" :size="13" /></span>
            </button>
            <button type="button" class="issue-cta" :aria-label="`${issueActionLabel(group.category)}：${group.place}`" @click="emit('action', group)">
              {{ issueActionLabel(group.category) }}
            </button>
          </article>
        </div>
      </section>
      <section class="dash-section dash-waybills">
        <div class="section-heading"><h3>重点关注运单</h3></div>
        <p v-if="!priority.length" class="empty">暂无需要重点关注的运单。</p>
        <button v-for="order in priority" :key="order.id" class="order-row" type="button" @click="emit('order', order.id)">
          <span class="order-glyph" aria-hidden="true"><Icon :svg="strokeIconPaths.truck" :size="16" /></span>
          <span class="order-copy"><b>{{ order.route }}</b><span><strong>{{ order.plate }}</strong> · {{ order.id }}</span><small>{{ order.summary }}</small></span>
          <Icon :svg="strokeIconPaths.chevron" :size="14" />
        </button>
      </section>
    </div>
  </aside>
</template>

<style scoped>
.employee-dashboard { min-width: 0; min-height: 0; background: #fff; display: flex; flex-direction: column; border-left: 1px solid #dce6ea; color: #192e3e; }
.dash-header { height: 57px; flex: 0 0 57px; display: flex; align-items: center; gap: 8px; padding: 0 16px; border-bottom: 1px solid #e5ecef; }
.dash-icon { display: grid; place-items: center; width: 29px; aspect-ratio: 1; border-radius: 6px; color: #37627a; background: #edf4f7; }
h2 { font-size: 15px; font-weight: 680; }
.dash-controls { display: flex; margin-left: auto; gap: 5px; color: #4c6576; }
.dash-controls button { display: flex; align-items: center; justify-content: center; gap: 5px; min-width: 30px; min-height: 31px; padding: 0 6px; border-radius: 5px; font-size: 12px; }
.dash-controls button:first-child { border: 1px solid #e1e9ed; }
.dash-controls button:hover, .timing-grid button:hover, .issue-row:hover, .order-row:hover { background: #f2f7f9; }
button:focus-visible { outline: 2px solid #286b94; outline-offset: -2px; }
.dash-content { min-height: 0; overflow-y: auto; padding: 14px clamp(12px, 1.8cqi, 20px) 24px; overscroll-behavior: contain; scrollbar-gutter: stable; }
.overview { padding: 14px 13px 9px; background: #1c384b; color: #fff; border-radius: 8px; }
.total, .section-heading { display: flex; justify-content: space-between; align-items: flex-start; gap: 6px; }
.total > div > span { font-size: 12px; color: #d7e5ef; }
.total p { display: flex; align-items: baseline; gap: 5px; line-height: 1.05; margin-top: 3px; }
.total strong { font-size: 37px; font-weight: 660; font-variant-numeric: tabular-nums; letter-spacing: -.035em; }
small { color: #546a77; font-size: 11px; font-weight: 400; }
.total small { color: #d5e3ed; }
.live-label { display: inline-flex; align-items: center; gap: 6px; color: #e0f5ed; font-size: 10px; padding: 4px 6px; background: #345969; border-radius: 4px; white-space: nowrap; }
.live-label i, .stage-grid i { width: 6px; height: 6px; display: inline-block; flex: none; border-radius: 50%; background: #9dd7c0; }
.live-label.paused { background: #604f46; color: #fff0d5; }
.live-label.paused i { background: #efb974; }
.stage-band { height: 7px; display: flex; gap: 2px; background-color: #37586a; border-radius: 3px; overflow: hidden; margin: 12px 0 7px; }
.stage-band > span { flex-basis: 0; min-width: 0; }
.stage-grid { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); }
.stage-grid button { min-width: 0; border-radius: 5px; display: grid; grid-template-rows: auto auto; justify-items: start; gap: 3px; padding: 5px 4px; }
.stage-grid button:hover { background: #2b4d61; }
.stage-grid button:focus-visible { outline-color: #9fd0f5; }
.stage-grid strong { font-size: 17px; font-weight: 650; line-height: 1.2; font-variant-numeric: tabular-nums; }
.stage-grid span { display: inline-flex; align-items: center; gap: 3px; font-size: 10px; color: #e0ebf2; white-space: nowrap; }
.dash-section { margin-top: 15px; }
.section-heading { min-height: 29px; align-items: center; }
h3 { font-size: 14px; font-weight: 680; line-height: 1.45; }
.heading-with-count { display: flex; align-items: center; flex-wrap: wrap; column-gap: 7px; }
.issue-count, .handled { color: #576f7d; font-size: 11px; }
.handled { margin: -1px 0 4px; }
.timing-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 7px; }
.timing-grid button { min-width: 0; text-align: left; display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 1px 4px; border: 1px solid #e1eaef; background: #f9fbfc; border-radius: 6px; padding: 8px; }
.timing-label { display: inline-flex; align-items: center; gap: 4px; font-size: 11px; line-height: 1.25; color: #355669; }
.timing-label :deep(svg) { flex: none; }
.timing-grid b { grid-column: 2; grid-row: 1 / span 2; font-size: 20px; line-height: 1.15; font-weight: 650; font-variant-numeric: tabular-nums; color: #224251; white-space: nowrap; }
.timing-grid b.alert { color: #9b452d; }
.timing-grid > button > small { margin-top: 2px; font-size: 10px; }
.issue-list { border: 1px solid #e2e9ed; border-radius: 7px; }
.issue-list:empty { display: none; }
.issue-row, .order-row { width: 100%; min-width: 0; display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 8px; text-align: left; overflow-wrap: anywhere; }
.issue-row { padding: 8px 8px 5px; }
.issue-entry { display: grid; padding-bottom: 5px; }
.issue-cta { justify-self: start; margin-left: 46px; padding: 3px 6px; border-radius: 4px; color: #23615f; font-size: 11px; font-weight: 650; }
.issue-cta:hover { background: #ecf5f3; text-decoration: underline; }
.issue-entry + .issue-entry, .order-row + .order-row { border-top: 1px solid #e9eef1; }
.issue-icon, .order-glyph { display: grid; place-items: center; width: 31px; aspect-ratio: 1; border-radius: 6px; align-self: start; background: #faf3e5; color: #79612e; }
.issue-icon.high { background: #faeee7; color: #9b452d; }
.issue-copy, .order-copy { min-width: 0; display: grid; gap: 2px; }
.issue-copy .risk { color: #785b2b; font-size: 10px; line-height: 1.35; }
.issue-copy .risk.high { color: #93442e; }
.issue-copy b, .order-copy b { color: #223a4b; font-size: 12px; font-weight: 660; }
.issue-copy small, .order-copy small { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; line-height: 1.5; }
.issue-volume { display: flex; align-items: baseline; gap: 2px; color: #376178; white-space: nowrap; }
.issue-volume strong { font-size: 17px; font-variant-numeric: tabular-nums; }
.issue-volume :deep(svg) { align-self: center; margin-left: 1px; }
.order-row { padding: 8px 3px; color: #516e80; }
.order-glyph { background: #edf4f7; color: #416680; }
.order-copy > span, .empty { color: #4d6879; font-size: 11px; }
.order-copy strong { color: #35566d; font-weight: 630; }
.expand { flex: none; align-items: center; display: inline-flex; gap: 2px; color: #33647c; font-size: 11px; padding: 4px 2px; }
.expand:hover { text-decoration: underline; }
@container employee-workspace (max-width: 345px) {
  .dash-content { padding-inline: 8px; }
  .timing-label :deep(svg) { display: none; }
  .stage-grid i { width: 4px; height: 4px; }
}
</style>
