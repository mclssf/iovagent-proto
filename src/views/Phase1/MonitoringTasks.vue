<script lang="ts" setup>
import { computed, ref, watch } from 'vue';
import { ElMessage } from 'element-plus';
import { Icon } from '@packages/icon';
import { agentWorkData } from '@/pinia/agentWork';
import { usePhase1 } from '@/pinia/phase1';
import { useTransportV2 } from '@/pinia/transportV2';
import { strokeIconPaths } from '@/views/AgentWork/strokeIconPaths';
import type { P1SkillId } from '@/views/AgentWork/interface';
import { dateText, phaseSkills, poiMonitorTasks, stateNames } from './catalog';
import { hourlyResults } from './hourlyResults';
import PoiTaskCard from './PoiTaskCard.vue';
import { usePoiDemo } from '@/views/Dispatch/poiDemo';
import MonitorClock from './MonitorClock.vue';
import MonitorTaskDialog from './MonitorTaskDialog.vue';
import { taskRule } from './ruleLanguage';
import { useMonitoringDemo } from '@/views/Dispatch/monitoringDemo';

const props = defineProps<{ projectId: string }>();
const work = agentWorkData();
const demo = useMonitoringDemo();
const monitoring = usePhase1();
const transport = useTransportV2();
const selectedId = ref('');
const editingTask = ref<P1SkillId>();
const search = ref('');
const status = ref('all');
const orderFilter = ref('');
const showBackground = ref(false);
const transferDocument = ref('D26102907103');
const transferBefore = ref('鲁B·C6789');
const transferAfter = ref('津A·B7352');
const transferTime = ref('2026-10-30T10:30');
const transferNow = ref('2026-10-30T09:36');
const transferFeedback = ref('');
const config = computed(() => monitoring.config(props.projectId));
const selected = computed(() => phaseSkills.find(task => task.id === selectedId.value));
const orders = computed(() => monitoring.orders.filter(order => order.projectId === props.projectId));
const enabled = (id: P1SkillId) => config.value.selectedSkills.includes(id);
const transferRecords = computed(() => props.projectId === 'P-HX' && enabled('p1-transfer') ? demo.transferRequests : []);
function submitTransfer() {
  demo.distanceMeters = config.value.parking.transferDetection?.distanceMeters ?? 500;
  demo.overlapMinutes = config.value.parking.transferDetection?.overlapMinutes ?? 30;
  const result = demo.requestTransfer(transferDocument.value.trim(), transferBefore.value.trim(), transferAfter.value.trim(), transferTime.value.replace('T', ' '), transferNow.value.replace('T', ' '));
  transferFeedback.value = 'error' in result ? result.error : result.duplicate ? '同一换车请求已存在' : result.record.source === '识别中' ? '已开始等待停车交会点' : '已生成换车事件';
}
function advanceTransfer() {
  const dispatch = demo.dispatches.find(item => item.id === transferDocument.value || item.waybills.some(waybill => waybill.id === transferDocument.value));
  if (!dispatch) { transferFeedback.value = '未找到单据'; return; }
  const waiting = demo.transferRequests.find(item => item.documentId === dispatch.id && item.source === '识别中');
  if (!waiting) { transferFeedback.value = '该单据没有等待中的换车请求'; return; }
  if (waiting.requestedAt > demo.observedAt(dispatch)) demo.observation[dispatch.id] = waiting.requestedAt;
  demo.resolveWaiting(dispatch);
  transferFeedback.value = '已推进到接口换车时间并完成识别';
}
const count = (id: P1SkillId) => id === 'p1-transfer' ? transferRecords.value.length : hourlyResults(monitoring.logs, transport.orders, props.projectId, id, monitoring.now).length;
const results = computed(() => selected.value ? hourlyResults(monitoring.logs, transport.orders, props.projectId, selected.value.id, monitoring.now, orderFilter.value) : []);
const filtered = computed(() => phaseSkills.filter(task => `${task.name} ${task.description} ${taskRule(config.value, task.id)}`.includes(search.value.trim()) && (status.value === 'all' || (status.value === 'running' ? enabled(task.id) : !enabled(task.id)))));
const poi = usePoiDemo();
const poiTasks = computed(() => poiMonitorTasks
  .filter(task => task.name.toLowerCase().includes(search.value.trim().toLowerCase())
    && (status.value === 'all' || (status.value === 'running') === poi.settingsFor(props.projectId)[task.id])));
watch(() => props.projectId, () => { selectedId.value = ''; orderFilter.value = ''; });
watch(selectedId, () => { orderFilter.value = ''; showBackground.value = false; });

watch([() => props.projectId, () => enabled('p1-highway')], ([projectId, isEnabled]) => {
  if (projectId === 'P-HX' && isEnabled) demo.runHighwaySample();
}, { immediate: true });

function toggle(id: P1SkillId) {
  const next = monitoring.config(props.projectId);
  next.selectedSkills = enabled(id) ? next.selectedSkills.filter(item => item !== id) : [...next.selectedSkills, id];
  if (!monitoring.saveConfig(props.projectId, next, next.version)) { ElMessage.error(monitoring.error); return; }
  const project = work.projects.find(item => item.id === props.projectId);
  if (project) project.skillIds = [...(project.skillIds || []).filter(item => !phaseSkills.some(task => task.id === item)), ...next.selectedSkills];
}
</script>

<template>
  <div class="dt-page-body" :class="{ 'has-panel': selected }">
    <div class="dt-task-column">
      <MonitorClock />
      <div class="dt-list-toolbar">
        <div class="dt-list-heading"><span>{{ phaseSkills.length + poiMonitorTasks.length }} 项监听任务 <span class="dt-secondary">· {{ phaseSkills.filter(task => enabled(task.id)).length + Number(poi.settingsFor(projectId).merge) + Number(poi.settingsFor(projectId).sync) }} 项已开启</span></span></div>
        <div class="dt-filters"><div class="dt-search"><Icon :svg="strokeIconPaths.search" :size="14" /><input v-model="search" aria-label="搜索监听任务" placeholder="搜索监听任务" /></div><select v-model="status" aria-label="监听任务状态筛选"><option value="all">全部状态</option><option value="running">已开启</option><option value="paused">已停止</option></select></div>
      </div>
      <section class="dt-task-area" data-review-task-list aria-label="在途监听任务列表" @review-show-tasks="search = ''; status = 'all'">
        <div v-if="filtered.length || poiTasks.length" class="dt-task-grid">
          <article v-for="task in filtered" :key="task.id" class="dt-task-card" :class="{ selected: selectedId === task.id }">
            <component :is="task.id === 'p1-highway' ? 'div' : 'button'" class="dt-task-main"
              v-bind="task.id === 'p1-highway' ? {} : { type: 'button', 'aria-label': `查看任务 ${task.name}`, 'aria-pressed': selectedId === task.id }"
              @click="task.id !== 'p1-highway' && (selectedId = task.id)">
              <div class="dt-task-heading"><span class="dt-task-symbol"><Icon :svg="task.id === 'p1-highway' ? strokeIconPaths.route : task.id === 'p1-late' ? strokeIconPaths.alarmClock : strokeIconPaths.zap" :size="17" /></span><h2>{{ task.name }}</h2><span class="dt-badge" :class="{ blue: enabled(task.id) }">{{ enabled(task.id) ? '已开启' : '已停止' }}</span></div>
              <p class="dt-trigger">系统任务 · {{ task.id === 'p1-highway' ? '条件触发 · 车辆驶入或驶出高速' : task.id === 'p1-transfer' ? '两车停车记录交叉分析' : task.id === 'p1-weather' ? '天气消息触发 · 次日0点预计生效' : task.id === 'p1-late' ? '定时检查 · 晚发晚到与经过记录' : '条件触发 · 收到订阅基础事件' }}</p>
              <p class="dt-task-description" :title="task.description">{{ task.description }}</p><p v-if="task.id !== 'p1-highway'" class="dt-task-description" :title="taskRule(config, task.id)">{{ taskRule(config, task.id) }}</p>
            </component>
            <footer class="dt-task-footer">
              <div class="dt-task-meta"><span v-if="task.id !== 'p1-highway'">{{ count(task.id) }} 条{{ task.id === 'p1-transfer' ? '换车请求' : '小时结果' }}</span></div>
              <div class="dt-task-actions">
                <button v-if="task.id !== 'p1-highway'" type="button" class="dt-icon" :aria-label="`编辑 ${task.name}`" title="编辑" @click="editingTask = task.id"><Icon :svg="strokeIconPaths.edit" :size="15" /></button>
                <button type="button" class="dt-icon" :aria-label="`${enabled(task.id) ? '暂停' : '开始'} ${task.name}`" @click="toggle(task.id)"><Icon :svg="enabled(task.id) ? strokeIconPaths.pause : strokeIconPaths.play" :size="15" /></button>
              </div>
            </footer>
          </article>
          <PoiTaskCard v-for="task in poiTasks" :key="task.id" :type="task.id" :project-id="projectId" />
        </div>
        <div v-else class="dt-empty compact">没有匹配的监听任务</div>
      </section>
    </div>
    <aside v-if="selected" class="dt-run-panel" aria-label="监听任务运行面板">
      <header class="dt-run-header"><div class="dt-title"><Icon :svg="strokeIconPaths.bot" :size="16" /><h2>{{ selected.name }}</h2></div><div class="dt-actions"><button type="button" class="dt-background-toggle" :aria-expanded="showBackground" @click="showBackground = !showBackground">任务背景</button><button type="button" class="dt-icon" aria-label="关闭运行面板" @click="selectedId = ''"><Icon :svg="strokeIconPaths.x" :size="16" /></button></div></header>
      <div class="dt-run-body"><div class="dt-run-scroll" :key="selected.id"><template v-if="selected.id === 'p1-transfer'"><div class="dt-run-section-heading"><h3>换车请求与识别结果 <span class="dt-secondary">{{ transferRecords.length }} 条</span></h3></div><form class="transfer-request-form" @submit.prevent="submitTransfer"><label>运单／调度单号<input v-model="transferDocument" /></label><label>换车前车牌<input v-model="transferBefore" /></label><label>换车后车牌<input v-model="transferAfter" /></label><label>接口换车时间<input v-model="transferTime" type="datetime-local" /></label><label>模拟受理时间<input v-model="transferNow" type="datetime-local" /></label><div class="transfer-request-actions"><button type="submit">提交换车请求</button><button type="button" @click="advanceTransfer">模拟到接口时间</button></div><p v-if="transferFeedback" role="status">{{ transferFeedback }}</p></form><section v-for="record in transferRecords" :key="record.id" class="dt-run"><header><strong>{{ record.beforePlate }} → {{ record.afterPlate }}</strong></header><p class="dt-run-result">{{ record.source }} · {{ record.actualAt || '等待符合条件的停车记录' }}</p><p class="dt-run-context">客户换车时间：{{ record.requestedAt }} · 调度单 {{ record.documentId }} · 使用参数 {{ record.distanceLimit }} 米／{{ record.overlapLimit }} 分钟</p><p v-if="record.coordinate" class="dt-run-context">前车位置：{{ record.coordinate[1].toFixed(5) }}°N，{{ record.coordinate[0].toFixed(5) }}°E</p><p v-else class="dt-run-context">{{ record.source === '接口时间' ? '暂无定位' : '等待确定换车位置' }}</p><p v-if="record.source === '停车匹配'" class="dt-run-context">停车点相距 {{ record.distance }} 米 · 同时停车 {{ record.overlapMinutes }} 分钟 · 证据 {{ record.evidenceIds?.join('、') }}</p><p v-else-if="record.source === '接口时间'" class="dt-secondary">未匹配到停车交会点，按接口时间确定。</p></section><p v-if="!transferRecords.length" class="dt-empty compact">尚无换车请求</p></template><template v-else><div class="dt-run-section-heading"><h3>执行结果 <span class="dt-secondary">{{ results.length }} 条小时结果</span></h3><select v-model="orderFilter" aria-label="任务运单范围"><option value="">全部运单</option><option v-for="order in orders" :key="order.id" :value="order.id">{{ order.id }}</option></select></div><p class="dt-secondary">每个北京时间整点汇总上一小时，含开始时间、不含结束时间。</p>
        <section v-for="run in results" :key="run.id" class="dt-run"><header><strong>{{ dateText(run.start) }} — {{ dateText(run.end) }}</strong></header><p class="dt-run-result">监控运单 {{ run.orderIds.length }} · 事件 {{ run.events }}<template v-if="selected.id === 'p1-status'"> · 状态更新 {{ run.updates }}</template></p><p v-if="selected.id !== 'p1-status'" class="dt-run-context">高风险异常 {{ run.highRisk }} · 低风险异常 {{ run.lowRisk }}</p><template v-if="selected.id === 'p1-status'"><h4>状态更新明细</h4><div v-for="(row, index) in run.updateRows" :key="index" class="dt-run-context"><strong>{{ row.orderId }}</strong><p>{{ row.fence }} · {{ row.direction }} · 更新为{{ stateNames[row.state as keyof typeof stateNames] || row.state }}</p><small>{{ dateText(row.at) }}</small></div><p v-if="!run.updateRows.length" class="dt-secondary">本小时无状态更新</p></template><template v-else><h4>异常事件明细</h4><div v-for="row in run.riskRows" :key="row.id" class="dt-run-context"><strong>{{ row.orderId }} · {{ row.type }}</strong><span class="dt-badge" :class="row.risk === '高风险' ? 'warning' : 'blue'">{{ row.risk }}</span><p>{{ row.parameters }} · {{ dateText(row.at) }}</p><p v-if="row.basis">研判依据：{{ row.basis }}</p></div><p v-if="!run.riskRows.length" class="dt-secondary">本小时无异常事件</p></template></section><div v-if="!results.length" class="dt-empty compact">暂无已结算的小时结果。当前小时在下个整点结算。</div></template>
      </div><aside class="dt-background-rail" :class="{ 'is-open': showBackground }"><section class="dt-task-summary"><div class="dt-summary-title"><h2>{{ selected.name }}</h2><span class="dt-badge blue">{{ enabled(selected.id) ? '已开启' : '已停止' }}</span></div><dl class="dt-summary-metrics"><div><dt>结果数量</dt><dd>{{ count(selected.id) }} 条</dd></div><div><dt>配置版本</dt><dd>v{{ config.version }}</dd></div></dl><p>{{ selected.description }}</p><p>{{ taskRule(config, selected.id) }}</p><p>配置更新只影响后续处理；监控截止时间不延长。</p></section></aside></div>
    </aside>
    <MonitorTaskDialog v-if="editingTask" :task-id="editingTask" :project-id="projectId" @close="editingTask = undefined" />
  </div>
</template>

<style scoped>
.transfer-request-form{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px;margin:0 0 14px;padding:12px;border:1px solid #d9e0e6;border-radius:6px;background:#f8fafb}.transfer-request-form label{display:grid;gap:4px;color:#526171;font-size:12px}.transfer-request-form input{min-width:0;border:1px solid #cfd9dc;border-radius:4px;padding:6px;background:#fff;color:#253044}.transfer-request-actions{display:flex;align-items:center;gap:7px;grid-column:1/-1}.transfer-request-actions button{border:1px solid #1765a3;border-radius:4px;padding:6px 9px;background:#1765a3;color:#fff;cursor:pointer}.transfer-request-actions button+button{background:#fff;color:#1765a3}.transfer-request-form p{grid-column:1/-1;margin:0;color:#315d85}@media(max-width:520px){.transfer-request-form{grid-template-columns:1fr}}
</style>
