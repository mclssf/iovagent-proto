<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import AppDialog from '@/components/AppDialog.vue';
import { Icon } from '@packages/icon';
import { usePhase1, clone } from '@/pinia/phase1';
import { usePoiDemo } from '@/views/Dispatch/poiDemo';
import { useMonitoringDemo } from '@/views/Dispatch/monitoringDemo';
import { effectiveFilter } from '@/views/Phase1/eventAssessment';
import { p1ConfigError } from '@/views/Phase1/configValidation';
import MonitorTaskFields from '@/views/Phase1/MonitorTaskFields.vue';
import { phaseSkills } from '@/views/Phase1/catalog';
import { agentWorkData } from '@/pinia/agentWork';
import { strokeIconPaths } from '@/views/AgentWork/strokeIconPaths';
import { useProjectSkills } from '@/views/AgentWork/projectSkillCatalog';
import { recommendedSkillPrompt } from '@/views/AgentWork/skillPrompts';
import LoadingPlaceEditDialog from '@/views/AgentWork/views/knowledgeBase/LoadingPlaceEditDialog.vue';
import { deleteSensitiveArea, findAreaByCoord, sensitiveAreaState, upsertSensitiveArea } from '@/views/AgentWork/views/knowledgeBase/sensitiveAreaStore';
import { AREA_NAME_MAX, AREA_TYPE_PRESET, areaDisplayName, clampAreaName } from '@/views/AgentWork/views/knowledgeBase/mockData';
import type { ManagedPlace } from '@/views/Dispatch/poiDemo';
import { contactsFor } from './driverContacts';
import EmployeeAvatar from './EmployeeAvatar.vue';
import EmployeeSettings from './EmployeeSettings.vue';
import MonitorSetup from './MonitorSetup.vue';
import ReviewMarker from '@/views/PrototypeReview/ReviewMarker.vue';
import IssueDisposition from './IssueDisposition.vue';
import IssueNoticeCard from './IssueNoticeCard.vue';
import LocationSnapshotCard from './LocationSnapshotCard.vue';
import ScheduledReminderCard from './ScheduledReminderCard.vue';
import { defaultReminderSchedule, eligibleAddressGroup, scheduledSummaries,
  type ReminderOrder, type ReminderSchedule, type ReminderSummary } from './notificationRules';
import { timingWarningTitles, timingWarnings, type TimingStage } from './etaWarnings';
import MonitorDashboard from './MonitorDashboard.vue';
import { rolePrompts, roles, type EmployeeConfig, type EmployeeRole } from './catalog';
import { applySetupProposal, enabledSetupTasks, validateSetup, type MonitorSetupDraft } from './monitorSetup';
import { applyMonitorParameters, opensMonitorParameters, parseMonitorParameters, type ParameterChange } from './monitorParameters';
import { groupIssues, issueLocationCards, issueNoticeCards, stages } from './dashboard';
import { monitorSummary, pendingIssues as pendingSnapshotIssues, useEmployeeMonitor } from './employeeMonitor';
import { employeeStatus, explicitCategory, localIntent, roleFor, useEmployeeSessions, type EmployeeSession, type Message } from './session';
import { priorityGroups, priorityTotals } from './priorityIssues';
import { applyProjectChange, filterDescription, planRule, type Followup } from './issueFollowup';
import { categories, defaults, validPatch, type Category, type Intent, type IssueAction, type IssueGroup, type IssueNoticeCardData, type MonitoredOrder } from './types';

const route = useRoute();
const router = useRouter();
const work = agentWorkData();
const availableSkills = useProjectSkills();
const monitor = useEmployeeMonitor();
const phase = usePhase1();
const poi = usePoiDemo();
const demo = useMonitoringDemo();
const store = useEmployeeSessions();
const role = computed(() => route.query.role === 'tracking' ? roleFor(route.query.role) : undefined);
const project = computed(() => work.projects.find(item => item.id === work.currentProjectId));
const roleSkills = computed(() => (role.value?.skills ?? []).flatMap(name => {
  const found = availableSkills.value.find(skill => skill.name === name);
  return found ? [found] : [];
}));
const session = computed(() => project.value && role.value ? store.projects[project.value.id]?.[role.value.id] : undefined);
const configOpen = ref(false);
const issueDialog = ref<
  { mode: 'poi'; record: ManagedPlace; context: string; group?: IssueGroup }
  | { mode: 'sensitive'; name: string; radiusM: number; point: readonly [number, number]; group: IssueGroup }
>();
const canSaveSensitivePoint = computed(() => {
  const draft = issueDialog.value;
  return draft?.mode === 'sensitive' && Boolean(draft.name.trim())
    && Number.isInteger(draft.radiusM) && draft.radiusM >= 50 && draft.radiusM <= 20000;
});
const followup = ref<Followup>();
const alertPopupOpen = ref(false);
const followupSaving = ref(false);
const modalWidth = 'min(600px, calc(100vw - 30px))';
const filterChoice = ref('');
const filterPreview = computed(() => {
  const draft = followup.value;
  return draft?.kind === 'project' && draft.change.kind === 'filter'
    ? filterDescription(draft.change.previous, draft.change.key, filterChoice.value) : '';
});
const projectEmployee = (id: EmployeeRole) => project.value ? store.projects[project.value.id]?.[id] : undefined;
const hasSummoned = (id: EmployeeRole) => {
  const employee = projectEmployee(id);
  return id === 'tracking' && employee && !employee.unsummoned;
};
const currentConfig = computed<EmployeeConfig>(() => {
  const config = session.value?.config ?? {
    prompt: role.value ? rolePrompts[role.value.id] : '',
    skillIds: roleSkills.value.map(skill => skill.id),
    channels: [],
  };
  if (!session.value?.monitorInitialized || !project.value) return config;
  const skillIds = config.skillIds.filter(id => !phaseSkills.some(skill => skill.id === id));
  return { ...config, skillIds: [...skillIds, ...phase.config(project.value.id).selectedSkills] };
});
const enabledRoleSkills = computed(() => roleSkills.value.filter(skill => currentConfig.value.skillIds.includes(skill.id)));
const status = computed(() => role.value ? employeeStatus(role.value.id, session.value) : '');
const configured = ref<boolean>();
const modelLost = ref(false);
const input = ref('');
const log = ref<HTMLElement>();
const busy = ref(false);
const showDashboard = ref(true);
const showMobileDashboard = ref(false);
const ruleError = ref('');
let request: AbortController | undefined;
let disposed = false;
const snapshot = computed(() => monitor.forProject(project.value?.id ?? ''));
const unresolved = computed(() => session.value ? pendingSnapshotIssues(snapshot.value, session.value) : []);
const unresolvedIds = computed(() => new Set(unresolved.value.map(issue => issue.id)));
const currentReminderOrders = computed(() => new Map(scheduledSummaries(snapshot.value.issues)
  .map(summary => [summary.label, new Map(summary.orders.map(order => [order.id, order]))])));
const groups = computed(() => groupIssues(unresolved.value));
const groupsById = computed(() => new Map(groups.value.map(group => [group.id, group])));
const allGroups = computed(() => new Map(groupIssues(snapshot.value.issues).map(group => [group.id, group])));
const addressGroups = computed(() => [...allGroups.value.values()].filter(group => groupsById.value.has(group.id) && eligibleAddressGroup(group)));
const handledCount = computed(() => Object.keys(session.value?.handled ?? {}).length);
const pendingIssues = computed(() => unresolved.value.filter(issue => session.value?.batch?.issueIds.includes(issue.id)));
const actionDialogOpen = computed(() => Boolean(alertPopupOpen.value || issueDialog.value || followup.value
  || session.value?.batch || configOpen.value));
const pendingOrderIds = computed(() => [...new Set(pendingIssues.value.map(issue => issue.orderId))]);
const parameterPrompt = '打开参数配置面板';
const activePrompts = ['查看监控概览', '查看重点异常', parameterPrompt];
const modelPath = '/api/digital-employee-model';
const displayedRules = computed(() => session.value?.pausedRules ?? monitor.rulesFor(project.value?.id ?? ''));

onMounted(async () => {
  document.addEventListener('visibilitychange', readVisibleMessages);
  try {
    const response = await fetch(modelPath);
    configured.value = response.ok && (await response.json()).configured === true;
  } catch { configured.value = false; }
});
onBeforeUnmount(() => {
  disposed = true;
  request?.abort();
  document.removeEventListener('visibilitychange', readVisibleMessages);
});

watch([project, role], ([current, selected], [previous, previousRole]) => {
  request?.abort();
  request = undefined;
  busy.value = false;
  input.value = '';
  configOpen.value = false;
  issueDialog.value = undefined;
  followup.value = undefined;
  alertPopupOpen.value = false;
  ruleError.value = '';
  showDashboard.value = true;
  showMobileDashboard.value = false;
  if (current && selected && (!previous || current.id === previous.id || selected.id !== previousRole?.id)) {
    store.open(current.id, selected.id);
  }
}, { immediate: true });
watch(() => store.projects, () => store.persist(), { deep: true });
watch(() => [session.value, session.value?.messages.length, session.value?.setup?.step, busy.value], async (_, previous) => {
  const stream = log.value;
  const atBottom = !stream || stream.scrollHeight - stream.clientHeight - stream.scrollTop < 80;
  const sessionChanged = previous?.[0] !== session.value;
  if (actionDialogOpen.value || (!sessionChanged && !atBottom)) return;
  const messages = session.value?.messages;
  if (!sessionChanged && messages?.at(-1)?.operationResult) return;
  await nextTick();
  if (!log.value || actionDialogOpen.value) return;
  log.value.scrollTop = log.value.scrollHeight;
}, { immediate: true });
watch(() => [session.value, session.value?.unread, configOpen.value, showDashboard.value, showMobileDashboard.value], readVisibleMessages, { flush: 'post' });

function readVisibleMessages() {
  if (session.value?.unread && !configOpen.value && document.visibilityState === 'visible' && log.value?.getClientRects().length) {
    store.read(session.value);
  }
}

function selectRole(id?: EmployeeRole) {
  return router.push({ name: 'agent-work-digital-employees', query: id ? { role: id } : {} });
}

async function simulatePriorityAlert() {
  if (!project.value) return;
  const error = monitor.queueDemoAlert(project.value.id);
  if (error) {
    ElMessage.info(error);
    return;
  }
  await selectRole();
  ElMessage.success('约 3 秒后收到模拟提醒，可点击跟单员查看。');
}

function openSkill(event: Event) {
  const select = event.target as HTMLSelectElement;
  const skill = enabledRoleSkills.value.find(item => item.id === select.value);
  select.value = '';
  if (!skill) return;
  if (skill.wechatSource || ['需登录', '需连接'].includes(skill.usage)) {
    void router.push({ name: 'agent-work-skills' });
    return;
  }
  work.startNewConversation();
  work.agentInput = recommendedSkillPrompt(skill);
  void router.push({ name: 'agent-work-agent' });
}

function add(text: string, source?: Message['source'], orderIds?: string[], issueIds?: string[]) {
  const locations = issueIds?.length ? issueLocationCards(groups.value.filter(group => issueIds.includes(group.id))) : undefined;
  session.value?.messages.push({ side: 'employee', text, source, orderIds, issueIds, locations });
}

function saveConfig(config: EmployeeConfig, schedule: ReminderSchedule) {
  const state = session.value;
  if (!state) return;
  if (state.monitorInitialized && project.value) {
    const policy = phase.config(project.value.id);
    const selected = phaseSkills.filter(skill => config.skillIds.includes(skill.id)).map(skill => skill.id);
    if (selected.length !== policy.selectedSkills.length || selected.some(id => !policy.selectedSkills.includes(id))) {
      policy.selectedSkills = selected;
      if (!savePhaseConfig(project.value.id, policy)) {
        ElMessage.error(phase.error);
        return;
      }
    }
  }
  state.config = config;
  state.reminderSchedule = schedule;
  configOpen.value = false;
  store.persist();
}

function toggleRunning() {
  const state = session.value;
  if (!state) return;
  if (state.pausedAt) {
    state.pausedAt = undefined;
    state.pausedSnapshot = undefined;
    state.pausedRules = undefined;
    add('已恢复运行。');
  } else {
    if (state.active) {
      state.pausedSnapshot = { orders: snapshot.value.orders, issues: snapshot.value.issues };
      state.pausedRules = { ...displayedRules.value };
    }
    state.pausedAt = Date.now();
    add('已暂停运行，已有记录可继续查看。');
  }
  store.persist();
}

function setupDraft(projectId: string, state: EmployeeSession, mode: MonitorSetupDraft['mode']): MonitorSetupDraft {
  const { merge, sync, radius } = poi.settingsFor(projectId);
  return { mode, step: mode === 'initialize' ? 'skills' : 'parameters', scope: state.active?.scope ?? defaults.scope,
    config: phase.config(projectId), poi: { merge, sync, radius } };
}

function openSetup(mode: MonitorSetupDraft['mode']) {
  const state = session.value;
  if (!state || !project.value) return;
  state.batch = undefined;
  state.setup = setupDraft(project.value.id, state, mode);
  showMobileDashboard.value = false;
  ruleError.value = '';
}

function initializeDemo() {
  if (!session.value || busy.value || role.value?.id !== 'tracking') return;
  configOpen.value = false;
  openSetup('initialize');
  session.value.messages.push({ side: 'user', text: '演示跟单员初始化' });
  add(`先选择「${project.value?.name}」需要的在途监控检查项。已按项目当前设置预选，你可以增减检查项，下一步再配置对应参数。`);
}

function nextSetup() {
  const state = session.value;
  if (!state?.setup || !enabledSetupTasks(state.setup).length) return;
  const draft = clone(state.setup);
  draft.step = 'parameters';
  if (draft.proposal) {
    applySetupProposal(draft, draft.proposal);
    draft.proposal = undefined;
  }
  state.setup = draft;
  ruleError.value = '';
  if (draft.requestedParameters?.length) {
    const updated = clone(draft);
    const { error, summary } = applyMonitorParameters(updated, draft.requestedParameters);
    if (error) ruleError.value = error;
    else {
      updated.requestedParameters = undefined;
      state.setup = updated;
      add(`已填入参数草稿：${summary}。请核对后确认。`, '本地解析');
      return;
    }
  }
  add(`已选 ${enabledSetupTasks(draft).length} 项。请核对监控范围及参数，确认后应用到当前项目。`);
}

function previousSetup() {
  if (session.value?.setup) session.value.setup.step = 'skills';
  ruleError.value = '';
}

function cancelRules() {
  if (session.value) session.value.setup = undefined;
  ruleError.value = '';
  add('已取消本次监控配置。');
}

function editRules() {
  const state = session.value;
  if (!state) return;
  if (state.setup) {
    showMobileDashboard.value = false;
    void nextTick(() => log.value?.scrollTo(0, log.value.scrollHeight));
    return;
  }
  openSetup(state.active ? 'edit' : 'initialize');
}

function openParameters(source?: Message['source']) {
  editRules();
  add(session.value?.setup?.step === 'skills'
    ? '请先选择在途监控检查项，下一步可配置参数。'
    : '已打开在途监控参数配置，也可以直接告诉我需要修改的值，例如「离线时长改为 60 分钟」。', source);
}

function savePhaseConfig(projectId: string, config: ReturnType<typeof phase.config>) {
  if (config.selectedSkills.includes('p1-parking')) config.parking.enabled = true;
  if (config.selectedSkills.includes('p1-offline')) config.offline.enabled = true;
  if (config.selectedSkills.includes('p1-deviation')) config.deviation.enabled = true;
  if (!phase.saveConfig(projectId, config, config.version)) return false;
  const target = work.projects.find(item => item.id === projectId);
  if (target) target.skillIds = [...(target.skillIds ?? []).filter(id => !phaseSkills.some(skill => skill.id === id)), ...config.selectedSkills];
  if (projectId === 'P-HX' && config.selectedSkills.includes('p1-highway')) demo.runHighwaySample();
  return true;
}

function commitMonitorSettings(projectId: string, state: EmployeeSession, draft: MonitorSetupDraft) {
  const error = validateSetup(draft);
  if (error) return error;
  const config = clone(draft.config);
  const current = phase.config(projectId);
  if ((!state.monitorInitialized || JSON.stringify(current) !== JSON.stringify(config)) && !savePhaseConfig(projectId, config)) return phase.error;

  const currentPoi = poi.settingsFor(projectId);
  if (currentPoi.merge !== draft.poi.merge || currentPoi.sync !== draft.poi.sync || currentPoi.radius !== draft.poi.radius) {
    poi.updateSettings(projectId, draft.poi);
  }
  state.active = { scope: draft.scope,
    loadMinutes: config.stageRules?.loadStage.minutes ?? defaults.loadMinutes,
    unloadMinutes: config.stageRules?.unloadStage.minutes ?? defaults.unloadMinutes,
    parkingMinutes: config.parking.thresholdMinutes };
  state.monitorInitialized = true;
  state.setup = undefined;
  state.batch = undefined;
  store.persist();
  return '';
}

function activate() {
  const state = session.value;
  const draft = state?.setup;
  const currentProject = project.value;
  if (!state || !draft || draft.step !== 'parameters' || !currentProject || busy.value) return;
  const starting = !state.active || draft.mode === 'initialize';
  const enabled = enabledSetupTasks(draft);
  ruleError.value = commitMonitorSettings(currentProject.id, state, draft);
  if (ruleError.value) return;
  showDashboard.value = true;
  showMobileDashboard.value = true;
  const applied = `监控范围：${draft.scope === 'all' ? '全部运单' : '未完成运单'}。\n已启用 ${enabled.length} 项：${enabled.map(task => task.name).join('、')}。`;
  if (starting) {
    state.pausedAt = undefined;
    state.pausedSnapshot = undefined;
    state.pausedRules = undefined;
    state.briefDueAt = Date.now() + 4500;
    add(`初始化完成，已开始监控。\n${applied}\n首份监控简报将在这里更新。`);
  } else {
    add(`已保存监控规则。\n${applied}${state.pausedAt ? '\n跟单员将在恢复后更新简报。' : '\n' + summary()}`);
  }
  store.persist();
}

function updateParameters(state: EmployeeSession, changes: ParameterChange[]) {
  const currentProject = project.value;
  if (!currentProject) return;
  if (!state.active && !state.setup) openSetup('initialize');
  if (state.setup?.step === 'skills') {
    state.setup.requestedParameters = [...(state.setup.requestedParameters ?? []), ...changes];
    add('已记录参数。请先选择对应检查项，下一步会带入表单。', '本地解析');
    return;
  }
  const draft = state.setup ? clone(state.setup) : setupDraft(currentProject.id, state, 'edit');
  const { error, summary } = applyMonitorParameters(draft, changes);
  if (error) {
    add(error, '本地解析');
    return;
  }
  if (state.setup) {
    draft.requestedParameters = undefined;
    state.setup = draft;
    ruleError.value = '';
    add(`已填入参数草稿：${summary}。请确认保存。`, '本地解析');
    return;
  }
  const saveError = commitMonitorSettings(currentProject.id, state, draft);
  add(saveError || `已更新当前项目的在途监控：${summary}。${state.pausedAt ? '恢复监控后按新参数执行。' : ''}`, '本地解析');
}

function summary() {
  return session.value ? monitorSummary(snapshot.value, session.value) : '';
}

function inspect(category: Category, place?: string, source?: Message['source'], groupId?: string) {
  const state = session.value;
  if (!state) return;
  state.focus = { category, place };
  const matching = groups.value.filter(group => group.category === category && (!place || group.place === place) && (!groupId || group.id === groupId));
  const orderIds = [...new Set(matching.flatMap(group => group.orderIds))];
  const title = [category, place].filter(Boolean).join(' · ');
  if (!matching.length) {
    add(`${title}当前没有待处理运单。`, source);
  } else if (category === '装货地超时' || category === '卸货地超时') {
    const detailsByOrder = new Map<string, Set<string>>();
    for (const group of matching) for (const issue of group.issues) {
      const details = detailsByOrder.get(issue.orderId) ?? new Set<string>();
      details.add(`${issue.place} · ${issue.description}`);
      detailsByOrder.set(issue.orderId, details);
    }
    const timingOrders = snapshot.value.orders.flatMap(order => {
      const details = detailsByOrder.get(order.id);
      return details ? [{ order, details: [...details] }] : [];
    });
    state.messages.push({ side: 'employee', text: `${title}，涉及 ${timingOrders.length} 单。`, source, timingOrders });
  } else {
    state.messages.push({ side: 'employee', text: `${title}，涉及 ${orderIds.length} 单。`, source, riskCards: issueNoticeCards(matching) });
  }
  showMobileDashboard.value = false;
}

const minuteFormat = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 1 });

function inspectTimingWarning(stage: TimingStage) {
  const state = session.value;
  if (!state) return;
  const orders = timingWarnings(snapshot.value.orders, stage);
  const label = timingWarningTitles[stage];
  state.messages.push({ side: 'employee', text: orders.length ? `${label}，预计超时 ${orders.length} 单。`
    : `当前没有预计${stage === 'load' ? '装货' : '卸货'}超时的运单。`, timingWarning: { stage, orders } });
  showMobileDashboard.value = false;
}

function inspectGroup(group: IssueGroup) {
  inspect(group.category, group.place, undefined, group.id);
}

function messageGroups(message: Message) {
  return groups.value.filter(group => message.issueIds?.includes(group.id));
}

function riskCards(message: Message) {
  return (message.riskCards ?? []).flatMap(card => {
    if (card.category !== '地址解析高风险') return [card];
    const group = allGroups.value.get(card.id);
    const point = poi.records.find(record => record.id === group?.issues[0]?.poiId);
    if (!group || point?.risk !== '高风险') return [];
    if (!message.liveAddress) return [card];
    return eligibleAddressGroup(group) ? issueNoticeCards([group]) : [];
  });
}

const conversation = computed(() => (session.value?.messages ?? []).flatMap(message => {
  const cards = riskCards(message);
  const priorityNotice = message.notice === '模拟重点异常' || message.notice === '监控提醒';
  if (priorityNotice && !cards.length) return [];
  const totals = priorityNotice ? { groups: cards.length, orders: new Set(cards.flatMap(card => card.orderIds)).size } : undefined;
  return [{ message, cards, totals }];
}));

function resolveGroup(group: IssueGroup, action: '已处理' | '已忽略', orderIds = group.orderIds) {
  const state = session.value;
  if (!state) return;
  for (const issue of group.issues) {
    if (orderIds.includes(issue.orderId) && !state.handled[issue.id]) state.handled[issue.id] = { action, time: Date.now() };
  }
  store.persist();
}

function groupResolution(card: IssueNoticeCardData) {
  if (groupsById.value.has(card.id)) return '';
  const group = allGroups.value.get(card.id);
  if (!group || !session.value) return '已归档';
  return group.issues.every(issue => session.value?.handled[issue.id]?.action === '已忽略') ? '已忽略' : '已处理';
}

function timingDriverContacts(order: MonitoredOrder) {
  const contacts = contactsFor({ issues: [{ orderId: order.id }] }, [order]);
  return contacts.length ? contacts : [{ plate: order.plate, name: order.driver || '待补录', phone: undefined }];
}

function cardContacts(card: IssueNoticeCardData, orderId: string) {
  const group = allGroups.value.get(card.id);
  const order = ordersById.value.get(orderId);
  if (!order) return [];
  const context = { ...group, issues: group?.issues.filter(issue => issue.orderId === orderId) ?? [{ orderId }] };
  return contactsFor(context, [order]);
}

function groupPlace(group: IssueGroup) {
  const issue = group.issues[0];
  const point = poi.records.find(record => issue.poiId && record.id === issue.poiId);
  if (point || issue.priority !== '未经过起终点') return point;

  const isPickup = /起点/.test(issue.typeLabel ?? '');
  const order = ordersById.value.get(issue.orderId);
  const dispatch = order?.dispatchId && demo.dispatches.find(item => item.id === order.dispatchId);
  if (dispatch) {
    const waybill = dispatch.waybills.find(item => item.id === issue.orderId);
    const stopId = isPickup ? waybill?.pickupId : waybill?.deliveryId;
    const placeId = stopId && poi.placeId(`${dispatch.id}:${stopId}`);
    if (placeId) return poi.records.find(record => record.id === placeId);
  }
  const matches = poi.records.filter(record => record.type === (isPickup ? '装货地' : '卸货地')
    && (!record.projectId || record.projectId === project.value?.id)
    && [record.name, record.address, ...record.aliases].includes(issue.place));
  return matches.length === 1 ? matches[0] : undefined;
}

const confirmingLocations = new Set<string>();

async function confirmLocation(group: IssueGroup, record: ManagedPlace, projectId: string) {
  const state = session.value;
  if (!state || confirmingLocations.has(record.id) || !record.risk) return;
  confirmingLocations.add(record.id);
  try {
    const saved = await poi.adjustPlace(record.id, record, projectId, phase.config(projectId).fenceRadii);
    if (!saved) { ElMessage.error('确认位置失败，请核对地点。'); return; }
    if (session.value !== state) return;
    resolveGroup(group, '已处理');
    ElMessage.success(`已确认「${saved.name}」，POI 风险已清除。`);
  } catch (error) {
    ElMessage.error((error as Error).message);
  } finally {
    confirmingLocations.delete(record.id);
  }
}

function showOperationResult(text: string, orderIds?: string[]) {
  session.value?.messages.push({ side: 'employee', text, orderIds, operationResult: true });
}

function openCardAction(id: string, action: IssueAction) {
  const group = groupsById.value.get(id);
  const current = project.value;
  if (!group || !current || !session.value || busy.value) return;
  followup.value = undefined;
  filterChoice.value = '';
  showMobileDashboard.value = false;
  const base = { groupId: id };
  if (action === 'sensitive') {
    const issue = group.issues.find(item => item.location?.coordinate ?? item.coordinate);
    openSensitivePoint(group, group.place, issue?.location?.coordinate ?? issue?.coordinate);
    return;
  }
  if (action === 'delete-sensitive' && group.category === '敏感点异常') {
    const area = sensitiveAreaState.areas.find(point => point.id === group.issues[0].poiId);
    if (!area) {
      ElMessage.info('该敏感点已移除，请重新核对。');
      return;
    }
    followup.value = { ...base, kind: 'delete-sensitive', areaId: area.id, title: '删除敏感点',
      basis: `确定从知识库删除「${areaDisplayName(area)}」？删除后该点将停止触发提醒，历史通知保留。` };
    return;
  }
  if (action === 'confirm' || action === 'ignore') {
    const skip = action === 'ignore';
    followup.value = { ...base, kind: 'resolve', skip, title: skip ? '忽略异常' : '确认异常',
      basis: `「${group.place}」这组异常涉及 ${group.orderIds.length} 单。${skip ? '确认后忽略本组提醒。' : '确认后记录本组已核实。'}` };
    return;
  }
  const record = groupPlace(group);
  if (action === 'rules') {
    openRuleEditor(group);
    return;
  }
  if (action === 'correct' || action === 'confirm-position' || action === 'fence') {
    if (!record) {
      ElMessage.info('关联地点已变更，请到知识库核对当前装卸货地。');
      return;
    }
    if (action === 'confirm-position') {
      void confirmLocation(group, record, current.id);
    } else if (action === 'correct') {
      issueDialog.value = { mode: 'poi', record, group, context: `涉及 ${group.orderIds.length} 单。请核对地图位置后保存。` };
    } else if (record.fence === '多边形') {
      ElMessage.info('该地点使用多边形围栏，请通过「位置矫正」调整边界。');
    } else {
      const radii = phase.config(current.id).fenceRadii;
      const radius = record.type === '装货地' ? radii.origin : radii.destination;
      followup.value = { ...base, kind: 'radius', title: '规则调整', recordId: record.id,
        basis: `调整「${record.name}」的圆形围栏半径。`, radiusMeters: record.radiusMeters ?? radius ?? 5000 };
    }
    return;
  }
  openActivityEditor(group, action);
}

function openRuleEditor(group: IssueGroup, issueId?: string) {
  if (!project.value) return;
  const taskId = group.issues[0].priority === '晚发晚到' ? 'p1-late' : 'p1-deviation';
  followup.value = { groupId: group.id, issueId, kind: 'rules', taskId,
    config: phase.config(project.value.id), title: '调整规则',
    basis: `修改当前项目的${taskId === 'p1-late' ? '晚发晚到' : '轨迹偏离'}规则。` };
}

function openActivityEditor(group: IssueGroup, action: IssueAction, issueId?: string) {
  if (!project.value || (action !== 'filter' && action !== 'duration')) return;
  const config = phase.config(project.value.id);
  const suggestion = planRule(group, action, config);
  if (typeof suggestion !== 'string') {
    followup.value = { ...suggestion, issueId };
    return;
  }
  const taskId = group.issues[0].priority === '超时停车' ? 'p1-parking' : 'p1-offline';
  const activity = taskId === 'p1-parking' ? 'parking' : 'offline';
  if (action === 'filter') {
    config.assessments[activity].filterRule = effectiveFilter(config.assessments[activity], activity);
    config.assessments[activity].enabled = true;
  }
  followup.value = { groupId: group.id, issueId, kind: 'rules', taskId, config,
    activityField: action, title: action === 'filter' ? '调整过滤规则' : '调整时长', basis: suggestion };
}

async function finishFollowup(confirm: boolean) {
  const draft = followup.value;
  const current = project.value;
  const state = session.value;
  if (!draft || !current || !state || followupSaving.value) return;
  if (!confirm) {
    followup.value = undefined;
    return;
  }
  const group = draft.issueId
    ? groupIssues(unresolved.value.filter(issue => issue.id === draft.issueId))[0]
    : groupsById.value.get(draft.groupId);
  if (!group) {
    followup.value = undefined;
    ElMessage.info('这组异常已更新，请重新核对。');
    return;
  }
  let result = '';
  let resolution: '已处理' | '已忽略' = '已忽略';
  if (draft.kind === 'resolve') {
    resolution = draft.skip ? '已忽略' : '已处理';
    result = draft.skip ? '已忽略这组异常。' : '已确认这组异常。';
  } else if (draft.kind === 'delete-sensitive') {
    if (!deleteSensitiveArea(draft.areaId)) {
      followup.value = undefined;
      ElMessage.info('该敏感点已移除。');
      return;
    }
    result = `已从知识库删除「${group.place}」。`;
  } else if (draft.kind === 'radius') {
    const record = poi.records.find(point => point.id === draft.recordId);
    if (!record || record.fence !== '圆形') {
      ElMessage.info('地点围栏已更新，请重新核对。');
      return;
    }
    const radiusMeterValue = draft.radiusMeters;
    if (typeof radiusMeterValue !== 'number' || !Number.isInteger(radiusMeterValue) || radiusMeterValue < 1 || radiusMeterValue > 50000) {
      ElMessage.error('围栏半径须为 1–50000 米的整数。');
      return;
    }
    followupSaving.value = true;
    try {
      const saved = await poi.adjustPlace(record.id, { ...record, radiusMeters: radiusMeterValue }, current.id, phase.config(current.id).fenceRadii);
      if (session.value !== state || followup.value !== draft) return;
      if (!saved) { ElMessage.error('围栏保存失败，请核对地点。'); return; }
      result = `已保存「${record.name}」的围栏半径 ${radiusMeterValue} 米。近 7 天回算 ${saved.waybills} 单。`;
    } catch (error) {
      ElMessage.error((error as Error).message);
      return;
    } finally {
      followupSaving.value = false;
    }
  } else if (draft.kind === 'rules') {
    const config = phase.config(current.id);
    if (config.version !== draft.config.version) {
      ElMessage.info('项目规则已更新，请重新打开后修改。');
      return;
    }
    const error = p1ConfigError(draft.config);
    if (error || !savePhaseConfig(current.id, draft.config)) { ElMessage.error(error || phase.error); return; }
    if (state.active && draft.taskId === 'p1-parking') state.active.parkingMinutes = draft.config.parking.thresholdMinutes;
    result = '已保存当前项目的监控规则。';
  } else {
    const config = phase.config(current.id);
    const change = draft.change;
    if (change.kind === 'filter' && !change.options.includes(filterChoice.value)) return;
    if (change.kind === 'filter' && filterPreview.value !== filterDescription(
      effectiveFilter(config.assessments[change.key], change.key), change.key, filterChoice.value)) {
      ElMessage.info('过滤规则已被更新，请重新生成建议。');
      return;
    }
    applyProjectChange(config, change, filterChoice.value);
    const error = p1ConfigError(config);
    if (error || !savePhaseConfig(current.id, config)) { ElMessage.error(error || phase.error); return; }
    if (change.kind === 'threshold' && change.key === 'parking' && state.active) state.active.parkingMinutes = change.minutes;
    result = change.kind === 'filter' ? `已保存新的过滤规则：
${filterPreview.value}`
      : `已保存「${draft.title.replace('调整', '')}」为 ${change.minutes} 分钟。`;
  }
  resolveGroup(group, resolution);
  followup.value = undefined;
  showOperationResult(`${result}
${group.place} · 涉及 ${group.orderIds.length} 单。${resolution === '已忽略' && draft.kind !== 'resolve' ? (draft.issueId ? ' 所选异常已忽略，历史记录保留。' : ' 本组提醒已忽略，历史记录保留。') : ''}`, group.orderIds);
}

function closeIssueDialog() {
  issueDialog.value = undefined;
}

function reminderDetails(summary: ReminderSummary): ReminderSummary {
  if (summary.orders.every(order => order.locations)) return summary;
  const current = currentReminderOrders.value.get(summary.label);
  return { ...summary, orders: summary.orders.map(order => ({
    ...order, locations: order.locations ?? current?.get(order.id)?.locations,
  })) };
}

function openReminderAction(label: string, order: ReminderOrder, action: IssueAction, issueId?: string) {
  const state = session.value;
  const current = project.value;
  if (!state || !current || busy.value) return;
  if (action === 'confirm' || action === 'ignore') {
    const pending = (order.locations ?? []).filter(point => unresolvedIds.value.has(point.id));
    if (!pending.length) return;
    followup.value = undefined;
    state.setup = undefined;
    state.batch = {
      label: `${label} · ${order.id}`,
      action: action === 'confirm' ? '已处理' : '已忽略',
      issueIds: pending.map(point => point.id),
    };
    return;
  }

  const issue = snapshot.value.issues.find(item => item.id === issueId && item.orderId === order.id);
  if (!issue) {
    ElMessage.info('该异常已归档，可在运单详情中核对历史记录。');
    return;
  }
  const [group] = groupIssues([issue]);
  if (!group) return;
  if (!unresolvedIds.value.has(issue.id)) {
    ElMessage.info('当前地点的异常已处置，请选择待处理的异常地点。');
    return;
  }
  if (action === 'sensitive') {
    openSensitivePoint(group, issue.place, issue.location?.coordinate ?? issue.coordinate);
    return;
  }
  state.batch = undefined;
  filterChoice.value = '';
  followup.value = undefined;
  if (action === 'rules') {
    openRuleEditor(group, issue.id);
    return;
  }
  openActivityEditor(group, action, issue.id);
}

function poiSaved(confirmed: boolean) {
  if (issueDialog.value?.mode !== 'poi') return;
  const { record, group } = issueDialog.value;
  if (confirmed && group) resolveGroup(group, '已忽略');
  const name = record.name;
  showOperationResult(confirmed ? `已确认「${name}」在知识库中的位置，本组提醒已忽略，历史记录保留。` : `已保存「${name}」的修改，可核对位置后确认。`, group?.orderIds);
}

function openSensitivePoint(group: IssueGroup, name: string, point?: readonly [number, number]) {
  if (!point || !point.every(Number.isFinite) || Math.abs(point[0]) > 180 || Math.abs(point[1]) > 90) {
    ElMessage.warning('该停车点缺少有效位置，无法加入敏感点。');
    return;
  }
  const existing = findAreaByCoord(point[1], point[0]);
  issueDialog.value = {
    mode: 'sensitive',
    name: clampAreaName(existing?.name || name),
    radiusM: existing?.radiusM ?? AREA_TYPE_PRESET.watering.radiusM,
    point,
    group,
  };
}

function saveSensitivePoint() {
  const draft = issueDialog.value;
  if (draft?.mode !== 'sensitive' || !canSaveSensitivePoint.value) return;
  const [lng, lat] = draft.point;
  const { area } = upsertSensitiveArea({
    name: clampAreaName(draft.name),
    lat,
    lng,
    radiusM: draft.radiusM,
    origin: 'text',
  });
  resolveGroup(draft.group, '已处理');
  closeIssueDialog();
  showOperationResult(`已将「${areaDisplayName(area)}」保存到知识库的敏感区域，范围为半径 ${area.radiusM} 米。`, draft.group.orderIds);
}

function inspectStage(stage: typeof stages[number]) {
  const ids = snapshot.value.orders.filter(order => order.status === stage).map(order => order.id);
  add(`${stage}运单 ${ids.length} 单。`, undefined, ids);
  showMobileDashboard.value = false;
}

function inspectOrder(id: string) {
  const order = snapshot.value.orders.find(item => item.id === id);
  if (!order) return;
  const found = unresolved.value.filter(issue => issue.orderId === id);
  add(`${id} · ${order.route} · ${order.plate}\n${found.length
    ? found.map(issue => `${issue.category} · ${issue.place}。 ${issue.description}`).join('\n')
    : '当前暂无待处理异常。'}`, undefined, [id], groups.value.filter(group => group.orderIds.includes(id)).map(group => group.id));
  showMobileDashboard.value = false;
}

function orderHref(order: MonitoredOrder) {
  return order.dispatchId
    ? { name: 'agent-work-dispatch-waybill-detail', params: { dispatchId: order.dispatchId, waybillId: order.id }, query: { mode: 'transfer' } }
    : { name: 'agent-work-transport-detail', query: { orderId: order.id } };
}
const ordersById = computed(() => new Map(snapshot.value.orders.map(order => [order.id, order])));

function finishBatch(confirm: boolean) {
  const state = session.value;
  if (!state?.batch) return;
  const { action, label } = state.batch;
  const picked = pendingIssues.value;
  const orderIds = pendingOrderIds.value;
  const count = orderIds.length;
  state.batch = undefined;
  if (!confirm) return;
  if (!picked.length) {
    ElMessage.info('该范围内已无待处理异常。');
    return;
  }
  for (const issue of picked) state.handled[issue.id] = { action, time: Date.now() };
  showOperationResult(`${label}：${picked.length} 条异常（${count} 单）已标记为「${action}」。${label.includes('地址') ? ' 地点仍以知识库中的确认状态为准。' : ''}`, orderIds);
}

function planBatch(text: string, intent: Intent, source: Message['source']) {
  const state = session.value;
  if (!state?.active) return;
  const all = /(?:所有|全部|全量)(?:的|待处理)?异常/.test(text);
  const category = explicitCategory(text) ?? (categories.includes(intent.category) ? intent.category : undefined)
    ?? (/这组|这些|刚才|上述|这个地点/.test(text) ? state.focus?.category : undefined);
  const mentionedPlaces = [...new Set(groups.value.filter(group => text.includes(group.place)).map(group => group.place))];
  const place = mentionedPlaces.length === 1 ? mentionedPlaces[0]
    : /这组|这些|刚才|上述|这个地点/.test(text) ? state.focus?.place : undefined;
  const action = intent.action;
  const partial = /除了|排除|除外|不要|不含|其中|车牌|运单号|今天|昨天|上周|本周|部分|低风险|仅高风险|先处理前|[A-Za-z]{1,4}-?\d{4,}/.test(text);
  const requestedPlace = intent.place || mentionedPlaces[0];
  if (!/处理|忽略|结案|归档|关闭/.test(text) || !['已处理', '已忽略'].includes(action)
    || (!all && !category) || partial || mentionedPlaces.length > 1 || Boolean(requestedPlace && requestedPlace !== place)) {
    add('请明确处置动作和一个异常范围，例如「将超时停车风险标记为已处理」，或先在看板选择一组再说「忽略这组异常」。也可以明确指定「全部异常」。', source);
    return;
  }
  const picked = unresolved.value.filter(issue => (all || issue.category === category) && (!place || issue.place === place));
  const label = [all ? '全部异常' : category, place].filter(Boolean).join(' · ');
  if (!picked.length) {
    add(`${label}当前没有可处置的待处理记录。`, source);
    return;
  }
  state.batch = { issueIds: picked.map(issue => issue.id), label, action };
  state.setup = undefined;
  const ids = [...new Set(picked.map(issue => issue.orderId))];
  add(`待确认：将「${label}」的 ${picked.length} 条异常标记为「${action}」，涉及 ${ids.length} 单。请核对范围后确认。`, source);
}

function applyIntent(text: string, result: Intent, source: Message['source'], state: EmployeeSession) {
  if (result.kind === 'panel') {
    openParameters(source);
    return;
  }
  if (result.kind === 'configure') {
    const patch = validPatch(result.rules);
    if (!Object.keys(patch).length && !/默认|初始化|规则/.test(text)) {
      add('请告诉我需要调整的项目和分钟数，或打开参数表单。', source);
      return;
    }
    if (!state.setup) openSetup(state.active ? 'edit' : 'initialize');
    const draft = state.setup;
    if (!draft) return;
    if (draft.step === 'skills') {
      draft.proposal = { ...draft.proposal, ...patch };
      add('请先选择在途监控检查项。下一步会把你输入的参数带入所选检查项，再由你确认。', source);
    } else {
      applySetupProposal(draft, patch);
      add('已更新所选检查项的参数草稿，请核对后确认。', source);
    }
    return;
  }
  if (!state.active) {
    add('请先选择在途监控检查项，再配置范围和规则。点击「演示初始化」即可开始。', source);
    return;
  }
  if (result.kind === 'batch') planBatch(text, result, source);
  else if (result.kind === 'inspect' && categories.includes(result.category)) {
    const place = groups.value.find(group => group.category === result.category && text.includes(group.place))?.place;
    inspect(result.category, place, source);
  } else if (result.kind === 'summary') add(summary(), source);
  else add('你可以查看监控概览或批量处理异常。要修改参数，可以说「停车时长改为 60 分钟」或「打开参数配置面板」。', source);
}

async function send(value = input.value) {
  const state = session.value;
  const text = value.trim();
  if (!state || !text || text.length > 500 || busy.value) return;
  state.messages.push({ side: 'user', text });
  input.value = '';
  if (role.value?.id !== 'tracking') {
    add(role.value?.id === 'entry'
      ? '请在数字人技能中选择实际数据来源。表格运单、群消息、邮箱和 TMS 各自提供对应入口。'
      : '请在数字人技能中选择需要复核的技能，例如轨迹真实性专家或运单纠错。');
    return;
  }
  if (followup.value && /^(确认|确认修改|确定|取消)[。！!\s]*$/.test(text)) {
    finishFollowup(!text.startsWith('取消'));
    return;
  }
  if (state.active && /^查看重点异常[。！!\s]*$/.test(text)) {
    const selected = priorityGroups(groups.value).concat(addressGroups.value);
    const totals = priorityTotals(selected);
    if (totals.groups) state.messages.push({ side: 'employee', text: `合并后 ${totals.groups} 组重点异常，涉及 ${totals.orders} 单。`,
      notice: '监控提醒', liveAddress: true, riskCards: issueNoticeCards(selected) });
    else add('当前没有待核查的重点异常。');
    return;
  }
  if (/^(确认|确认处置|确定|取消|取消处置)[。！!\s]*$/.test(text) && state.batch) {
    finishBatch(!text.startsWith('取消'));
    return;
  }
  if (/^(演示初始化|模拟初始化|演示跟单员初始化)[。！!\s]*$/.test(text)) {
    state.messages.pop();
    initializeDemo();
    return;
  }
  if (state.setup && /^(确认|确认并开始监控|开始监控|保存规则|取消)[。！!\s]*$/.test(text)) {
    if (text.startsWith('取消')) cancelRules();
    else if (state.setup.step === 'skills') add('请先勾选检查项，点击「下一步：配置参数」，核对后再启动。');
    else activate();
    return;
  }
  if (state.batch) {
    state.batch = undefined;
    add('上一次批量处置草稿已取消。');
  }
  if (opensMonitorParameters(text)) {
    openParameters('本地解析');
    return;
  }
  const parameters = parseMonitorParameters(text);
  if (parameters) {
    if (parameters.errors.length) add(parameters.errors.join('\n'), '本地解析');
    else updateParameters(state, parameters.changes);
    return;
  }
  if (configured.value === false) {
    applyIntent(text, localIntent(text), '本地解析', state);
    return;
  }
  const controller = new AbortController();
  request = controller;
  busy.value = true;
  let result: Intent;
  let source: Message['source'] = '公司模型';
  try {
    const response = await fetch(modelPath, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ message: text, phase: state.active && state.setup?.mode !== 'initialize' ? 'active' : 'setup', topic: state.focus?.category, roleBrief: currentConfig.value.prompt }),
      signal: controller.signal,
    });
    if (!response.ok) throw new Error('Model unavailable');
    result = (await response.json()).intent;
    if (!result?.kind) throw new Error('Model unavailable');
    configured.value = true;
    modelLost.value = false;
  } catch {
    if (controller.signal.aborted || disposed || session.value !== state) return;
    modelLost.value = true;
    result = localIntent(text);
    source = '本地解析';
  } finally {
    if (request === controller) {
      request = undefined;
      busy.value = false;
    }
  }
  if (!disposed && session.value === state) applyIntent(text, result, source, state);
}

function onEnter(event: KeyboardEvent) {
  if (event.isComposing || event.shiftKey) return;
  event.preventDefault();
  void send();
}
</script>

<template>
  <section class="employees" :class="{ 'dashboard-open': session?.active && showDashboard, 'dashboard-mobile': showMobileDashboard }">
    <div v-if="!role || !session" class="role-directory">
      <header class="directory-header">
        <div>
          <h1>智能助理</h1>
          <p>选择角色，开始当前项目的工作。</p>
        </div>
        <div class="current-project"><Icon :svg="strokeIconPaths.folder" :size="15" />{{ project?.name ?? '请先选择项目' }}</div>
      </header>
      <div class="role-grid">
        <article v-for="item in roles" :key="item.id" :data-role="item.id" class="employee-card">
          <div class="portrait-panel">
            <span v-if="hasSummoned(item.id) || item.id !== 'tracking'" class="summoned-state">
              <i aria-hidden="true"></i>{{ employeeStatus(item.id, projectEmployee(item.id)) }}
            </span>
            <span v-if="item.id === 'tracking' && projectEmployee(item.id)?.unread" class="directory-unread">{{ projectEmployee(item.id)?.unread }} 条新消息</span>
            <EmployeeAvatar :role="item.id" />
            <span class="portrait-glyph" aria-hidden="true"><Icon :svg="item.icon" :size="19" /></span>
          </div>
          <div class="role-copy">
            <h2>{{ item.name }}</h2>
            <p class="card-description">{{ item.description }}</p>
            <div class="tags"><span v-for="tag in item.tags" :key="tag">{{ tag }}</span></div>
            <ul class="capability-list">
              <li v-for="capability in item.capabilities" :key="capability"><Icon :svg="strokeIconPaths.check" :size="14" />{{ capability }}</li>
            </ul>
            <details class="skill-details"><summary>关联技能</summary><p>{{ item.skills.join('、') }}</p></details>
          </div>
          <footer class="card-footer">
            <button v-if="item.id === 'tracking'" class="summon" type="button" :disabled="!project" :aria-label="`${hasSummoned(item.id) ? '继续与' : '召唤'}${item.name}`" @click="selectRole(item.id)">
              <Icon :svg="hasSummoned(item.id) ? strokeIconPaths.msg : strokeIconPaths.plus" :size="16" />
              {{ hasSummoned(item.id) ? '继续对话' : '召唤' + item.name }}
            </button>
          </footer>
        </article>
      </div>
    </div>

    <div v-else class="employee-chat" :data-role="role.id">
      <header class="chat-header">
        <button class="icon-button back" type="button" title="返回智能助理" aria-label="返回智能助理" @click="selectRole()"><Icon :svg="strokeIconPaths.chevron" :size="16" /></button>
        <EmployeeAvatar :role="role.id" class="header-avatar" />
        <div class="chat-title"><h1>{{ role.name }}</h1><p>{{ project?.name }}</p></div>
        <span v-if="role.id === 'tracking'" class="flex shrink-0"><ReviewMarker change="trackingNotices" /></span>
        <div class="chat-actions">
          <button type="button" class="asset-button config-button" aria-label="数字人配置" @click="configOpen = true">
            <Icon :svg="strokeIconPaths.settings" :size="15" />配置
          </button>
          <button v-if="session.active" type="button" class="asset-button mobile-board" @click="showDashboard = true; showMobileDashboard = true">看板</button>
          <button v-if="session.active && !showDashboard" type="button" class="asset-button desktop-board" @click="showDashboard = true">监控看板</button>
        </div>
      </header>

      <div ref="log" class="chat-stream" role="log" aria-label="员工对话" aria-live="polite">
        <div class="chat-inner">
          <article v-for="({ message, cards, totals }, index) in conversation" :key="index" :data-priority-message="totals || message.scheduled?.length ? '' : undefined"
            :class="['message', message.side, { notice: message.notice }]">
            <EmployeeAvatar v-if="message.side === 'employee'" :role="role.id" class="message-icon" />
            <div class="message-body">
              <div v-if="message.side === 'employee'" class="message-by">{{ role.name }}<small v-if="message.source">{{ message.source }}</small><span v-if="message.notice" class="notice-label">{{ message.notice }}</span></div>
              <div v-if="totals" class="priority-totals" aria-label="重点异常概况">
                <span><strong>{{ totals.groups }}</strong> 组异常（合并后）</span>
                <span><strong>{{ totals.orders }}</strong> 单受影响（去重）</span>
              </div>
              <section v-else-if="message.operationResult" class="chat-operation-result" aria-label="处置结果">
                <h2>处置结果</h2>
                <p>{{ message.text }}</p>
                <ul v-if="message.orderIds?.length" class="result-orders" aria-label="涉及运单">
                  <li v-for="id in message.orderIds" :key="id">
                    <RouterLink v-if="ordersById.has(id)" :to="orderHref(ordersById.get(id)!)">{{ id }}</RouterLink>
                    <span v-else>{{ id }}</span>
                  </li>
                </ul>
              </section>
              <p v-else>{{ message.text }}</p>
              <ul v-if="message.timingWarning?.orders.length" class="timing-order-list" aria-label="预计超时运单列表">
                <li v-for="row in message.timingWarning.orders" :key="row.order.id" class="notice-order">
                  <div class="notice-order-id">
                    <RouterLink :to="orderHref(row.order)">{{ row.order.id }}</RouterLink>
                    <span>{{ row.order.route }}</span>
                    <span>{{ row.order.plate }}</span>
                    <strong>{{ row.order.status }}</strong>
                  </div>
                  <p class="timing-order-detail">{{ row.place }}</p>
                  <dl class="notice-order-fields">
                    <div><dt>{{ message.timingWarning.stage === 'load' ? '要求装货时间' : '要求卸货时间' }}</dt><dd>{{ row.plannedAt }}</dd></div>
                    <div><dt>预计到达时间（ETA）</dt><dd>{{ row.eta }}</dd></div>
                    <div><dt>预计超时时间</dt><dd>{{ minuteFormat.format(row.overdueMinutes) }} 分钟</dd></div>
                    <template v-for="contact in timingDriverContacts(row.order)" :key="contact.plate">
                      <div><dt>司机姓名</dt><dd>{{ contact.name }}</dd></div>
                      <div><dt>司机手机号</dt><dd>{{ contact.phone ?? '待补录' }}</dd></div>
                    </template>
                  </dl>
                </li>
              </ul>
              <ul v-if="message.timingOrders?.length" class="timing-order-list" aria-label="超时运单列表">
                <li v-for="row in message.timingOrders" :key="row.order.id" class="notice-order">
                  <div class="notice-order-id">
                    <RouterLink :to="orderHref(row.order)">{{ row.order.id }}</RouterLink>
                    <span>{{ row.order.route }}</span>
                    <span>{{ row.order.plate }}</span>
                    <strong>{{ row.order.status }}</strong>
                  </div>
                  <p v-for="detail in row.details" :key="detail" class="timing-order-detail">{{ detail }}</p>
                </li>
              </ul>
              <div v-if="message.scheduled?.length" class="message-risk-cards">
                <ScheduledReminderCard v-for="summary in message.scheduled" :key="summary.label" :summary="reminderDetails(summary)"
                  :pending-ids="unresolvedIds" @popup="alertPopupOpen = $event" @action="openReminderAction" />
              </div>
              <div v-if="cards.length" class="message-risk-cards" aria-label="结构化异常">
                <IssueNoticeCard v-for="card in cards" :key="card.id" :card="card"
                  :actionable="groupsById.has(card.id)" :resolution="groupResolution(card)" @action="openCardAction">
                  <template #orders>
                    <div v-for="id in card.orderIds" :key="id" class="notice-order">
                      <div class="notice-order-id">
                        <RouterLink v-if="ordersById.has(id)" :to="orderHref(ordersById.get(id)!)">{{ id }}</RouterLink>
                        <strong v-else>{{ id }}</strong>
                        <span>{{ ordersById.get(id)?.route ?? '线路待补录' }}</span>
                        <span v-if="ordersById.has(id) && (card.category === '装货地超时' || card.category === '卸货地超时')">{{ ordersById.get(id)?.status }}</span>
                      </div>
                      <dl v-for="contact in cardContacts(card, id)" :key="contact.plate" class="notice-order-fields">
                        <div><dt>车牌号</dt><dd>{{ contact.plate }}</dd></div>
                        <div><dt>司机姓名</dt><dd>{{ contact.name }}</dd></div>
                        <div><dt>司机手机号</dt><dd>{{ contact.phone ?? '待补录' }}</dd></div>
                        <div v-if="card.priority === '晚发晚到'"><dt>最新 ETA</dt><dd>{{ allGroups.get(card.id)?.issues.find(issue => issue.orderId === id)?.evidence?.eta || card.etaByOrder?.[id] || '暂无预测' }}</dd></div>
                        <div><dt>承运商</dt><dd>{{ ordersById.get(id)?.carrier ?? '待补录' }}</dd></div>
                      </dl>
                    </div>
                  </template>
                </IssueNoticeCard>
              </div>
              <details v-if="!message.operationResult && !cards.length && message.orderIds?.length" class="message-orders" :open="message.orderIds.length < 4">
                <summary>查看 {{ message.orderIds.length }} 单</summary>
                <div class="order-links">
                  <template v-for="id in message.orderIds" :key="id">
                    <RouterLink v-if="ordersById.has(id)" :to="orderHref(ordersById.get(id)!)">{{ id }}</RouterLink>
                    <span v-else>{{ id }}</span>
                  </template>
                </div>
              </details>
              <div v-if="!cards.length && message.locations?.length" class="message-locations" aria-label="异常地点截图">
                <LocationSnapshotCard v-for="location in message.locations" :key="location.id" :location="location" />
              </div>
              <div v-if="!cards.length && message.issueIds?.length" class="issue-actions">
                <IssueDisposition v-for="group in messageGroups(message)" :key="group.id" actionable
                  :category="group.category" :priority="group.issues[0].priority"
                  @action="openCardAction(group.id, $event)" />
              </div>
            </div>
          </article>
          <MonitorSetup v-if="session.setup" :draft="session.setup" :busy="busy" :error="ruleError"
            @next="nextSetup" @back="previousSetup" @cancel="cancelRules" @save="activate" />
          <p v-if="busy" class="busy" role="status">正在理解你的指令…</p>
        </div>
      </div>

      <footer class="compose-area">
        <div class="compose-inner">
          <div v-if="role.id === 'tracking'" class="suggestions">
            <button v-for="prompt in session.active && !session.setup ? activePrompts : []" :key="prompt" type="button" :disabled="busy" @click="send(prompt)">{{ prompt }}</button>
            <button v-if="session.active && !session.pausedAt && !session.setup" type="button" class="demo-alert-action"
              :disabled="Boolean(session.demoAlertDueAt)" @click="simulatePriorityAlert"><Icon :svg="strokeIconPaths.bellRing" :size="13" />模拟重点异常</button>
            <template v-if="!session.active && !session.setup">
              <button type="button" :disabled="busy" @click="initializeDemo">演示初始化</button>
              <button type="button" :disabled="busy" @click="send(parameterPrompt)">{{ parameterPrompt }}</button>
            </template>
            <template v-if="session.active && session.focus && !session.batch && !session.setup">
              <button type="button" :disabled="busy" @click="send('忽略这组异常')">忽略这组异常</button>
              <button type="button" :disabled="busy" @click="send('标记这组异常为已处理')">标记这组为已处理</button>
            </template>
          </div>
          <div class="skill-actions">
            <select v-if="enabledRoleSkills.length" class="skill-link" aria-label="选择关联技能" @change="openSkill">
              <option value="">使用关联技能</option>
              <option v-for="skill in enabledRoleSkills" :key="skill.id" :value="skill.id">{{ skill.name }}</option>
            </select>
            <RouterLink v-if="role.id !== 'tracking'" class="skill-link" :to="{ name: 'agent-work-skills' }">
              打开数字人技能 <Icon :svg="strokeIconPaths.chevron" :size="14" />
            </RouterLink>
          </div>
          <form class="composer" @submit.prevent="send()">
            <textarea v-model="input" maxlength="500" rows="2" aria-label="输入指令" :placeholder="`给${role.name}发消息`" @keydown.enter="onEnter" />
            <button type="submit" class="send" :disabled="busy || !input.trim()" aria-label="发送指令"><Icon :svg="strokeIconPaths.arrowUp" :size="18" /></button>
          </form>
          <p v-if="role.id === 'tracking'" class="model-state" role="status">
            {{ modelLost ? '公司模型暂不可用 · 当前可使用本地解析' : configured === true ? '公司模型 · 演示运单数据' : configured === false ? '本地解析 · 演示运单数据' : '正在检查公司模型配置' }}
          </p>
        </div>
      </footer>
    </div>

    <MonitorDashboard v-if="session?.active && showDashboard" :key="project?.id" :orders="snapshot.orders" :groups="groups" :address-groups="addressGroups"
      :paused="Boolean(session.pausedAt)"
      :handled-count="handledCount" @close="showDashboard = false; showMobileDashboard = false" @settings="editRules"
      @inspect="inspectGroup" @timing="inspectTimingWarning" @stage="inspectStage" @order="inspectOrder" />
    <LoadingPlaceEditDialog v-if="issueDialog?.mode === 'poi'" :kind="issueDialog.record.type"
      :record="issueDialog.record" :project-id="project?.id" :context="issueDialog.context" @saved="poiSaved" @close="closeIssueDialog" />
    <AppDialog v-else-if="issueDialog?.mode === 'sensitive'" :model-value="true" title="加入敏感点"
      width="min(400px, calc(100vw - 30px))" @update:model-value="closeIssueDialog">
      <form class="modal-content" id="sensitive-point-form" @submit.prevent="saveSensitivePoint">
        <label class="modal-field">名称
          <input v-model="issueDialog.name" :maxlength="AREA_NAME_MAX" required />
        </label>
        <label class="modal-field">范围（半径，米）
          <input v-model.number="issueDialog.radiusM" type="number" min="50" max="20000" step="1" required />
        </label>
      </form>
      <template #footer>
        <div class="action-buttons">
          <button type="button" @click="closeIssueDialog">取消</button>
          <button type="submit" class="primary" form="sensitive-point-form" :disabled="!canSaveSensitivePoint">确认加入</button>
        </div>
      </template>
    </AppDialog>
    <AppDialog v-if="followup" :model-value="true" :title="followup.title" :width="modalWidth"
      :show-close="!followupSaving" :close-on-press-escape="!followupSaving" @update:model-value="finishFollowup(false)">
      <div class="modal-content">
        <p>{{ followup.basis }}</p>
        <p v-if="followup.kind !== 'resolve' && followup.kind !== 'delete-sensitive'" class="followup-effect">保存后，{{ followup.issueId ? '所选异常' : '本组提醒' }}将标记为已忽略。</p>
        <label v-if="followup.kind === 'radius'" class="modal-field">围栏半径（米）
          <input v-model.number="followup.radiusMeters" type="number" min="1" max="50000" step="1" />
        </label>
        <template v-if="followup.kind === 'rules'">
          <template v-if="followup.taskId === 'p1-parking' || followup.taskId === 'p1-offline'">
            <label v-if="followup.activityField === 'filter'" class="modal-field">过滤规则
              <textarea v-model="followup.config.assessments[followup.taskId === 'p1-parking' ? 'parking' : 'offline'].filterRule" rows="5" maxlength="2000" />
            </label>
            <label v-else class="modal-field">时长（分钟）
              <input v-model.number="followup.config[followup.taskId === 'p1-parking' ? 'parking' : 'offline'].thresholdMinutes" type="number" min="10" max="4320" />
            </label>
          </template>
          <MonitorTaskFields v-else :draft="followup.config" :task-id="followup.taskId" />
        </template>
        <fieldset v-if="followup.kind === 'project' && followup.change.kind === 'filter'" class="followup-types">
          <legend>周边 POI 类型</legend>
          <label v-for="category in followup.change.options" :key="category">
            <input v-model="filterChoice" type="radio" name="followup-filter" :value="category" /> {{ category }}
          </label>
          <div v-if="filterPreview" class="followup-rule">
            <strong>更新后的过滤规则</strong>
            <p>{{ filterPreview }}</p>
          </div>
        </fieldset>
      </div>
      <template #footer><div class="action-buttons">
        <button type="button" class="asset-button" :disabled="followupSaving" @click="finishFollowup(false)">取消</button>
        <button type="button" class="primary" :class="{ 'delete-sensitive-button': followup.kind === 'delete-sensitive' }" :disabled="busy || followupSaving || (followup.kind === 'project' && followup.change.kind === 'filter' && !filterChoice)"
          @click="finishFollowup(true)">{{ followup.kind === 'resolve' ? (followup.skip ? '确认忽略' : '确认核实') : followup.kind === 'delete-sensitive' ? '确认删除' : '确认修改' }}</button>
      </div></template>
    </AppDialog>
    <AppDialog v-if="session?.batch" :model-value="true" :title="pendingOrderIds.length === 1 ? '确认运单处置' : '确认批量处置'"
      :width="modalWidth" @update:model-value="finishBatch(false)">
      <div class="modal-content">
        <p>{{ session.batch.label }} · {{ pendingIssues.length }} 条异常 · {{ pendingOrderIds.length }} 单</p>
        <details v-if="pendingOrderIds.length" class="message-orders">
          <summary>核对运单范围</summary>
          <div class="order-links">
            <RouterLink v-for="id in pendingOrderIds" :key="id" :to="orderHref(ordersById.get(id)!)">{{ id }}</RouterLink>
          </div>
        </details>
      </div>
      <template #footer><div class="action-buttons">
        <button type="button" class="asset-button" @click="finishBatch(false)">取消</button>
        <button type="button" class="primary" :disabled="busy || !pendingOrderIds.length" @click="finishBatch(true)">确认{{ session.batch.action === '已忽略' ? '忽略' : '处置' }}</button>
      </div></template>
    </AppDialog>
    <EmployeeSettings v-if="configOpen && role && session" :role="role.id" :name="role.name" :status="status"
      :skills="roleSkills" :config="currentConfig" :schedule="session.reminderSchedule ?? defaultReminderSchedule" @close="configOpen = false" @save="saveConfig"
      @demo="initializeDemo" @toggle="toggleRunning" />
  </section>
</template>

<style scoped src="./employees.css"></style>
