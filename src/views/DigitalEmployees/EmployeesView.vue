<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import { Icon } from '@packages/icon';
import { usePhase1, clone } from '@/pinia/phase1';
import { usePoiDemo } from '@/views/Dispatch/poiDemo';
import { useMonitoringDemo } from '@/views/Dispatch/monitoringDemo';
import { phaseSkills } from '@/views/Phase1/catalog';
import { agentWorkData } from '@/pinia/agentWork';
import { strokeIconPaths } from '@/views/AgentWork/strokeIconPaths';
import { useProjectSkills } from '@/views/AgentWork/projectSkillCatalog';
import { recommendedSkillPrompt } from '@/views/AgentWork/skillPrompts';
import LoadingPlaceEditDialog from '@/views/AgentWork/views/knowledgeBase/LoadingPlaceEditDialog.vue';
import SensitiveAreaFormDialog from '@/views/AgentWork/views/knowledgeBase/SensitiveAreaFormDialog.vue';
import type { ManagedPlace } from '@/views/Dispatch/poiDemo';
import DriverContactDialog from './DriverContactDialog.vue';
import { contactsFor, type DriverContact } from './driverContacts';
import EmployeeAvatar from './EmployeeAvatar.vue';
import EmployeeSettings from './EmployeeSettings.vue';
import MonitorSetup from './MonitorSetup.vue';
import IssueNoticeCard from './IssueNoticeCard.vue';
import LocationSnapshotCard from './LocationSnapshotCard.vue';
import MonitorDashboard from './MonitorDashboard.vue';
import { rolePrompts, roles, type EmployeeConfig, type EmployeeRole } from './catalog';
import { applySetupProposal, enabledSetupTasks, validateSetup } from './monitorSetup';
import { groupIssues, issueLocationCards, issueNoticeCards, stages } from './dashboard';
import { monitorSummary, pendingIssues as pendingSnapshotIssues, useEmployeeMonitor } from './employeeMonitor';
import { employeeStatus, explicitCategory, localIntent, roleFor, useEmployeeSessions, type EmployeeSession, type Message } from './session';
import { categories, defaults, issueActionLabel, validPatch, type Category, type Intent, type IssueGroup, type MonitoredOrder } from './types';

const route = useRoute();
const router = useRouter();
const work = agentWorkData();
const availableSkills = useProjectSkills();
const monitor = useEmployeeMonitor();
const phase = usePhase1();
const poi = usePoiDemo();
const demo = useMonitoringDemo();
const store = useEmployeeSessions();
const role = computed(() => roleFor(route.query.role));
const project = computed(() => work.projects.find(item => item.id === work.currentProjectId));
const roleSkills = computed(() => (role.value?.skills ?? []).flatMap(name => {
  const found = availableSkills.value.find(skill => skill.name === name);
  return found ? [found] : [];
}));
const session = computed(() => project.value && role.value ? store.projects[project.value.id]?.[role.value.id] : undefined);
const configOpen = ref(false);
const issueDialog = ref<
  { mode: 'poi'; record: ManagedPlace; context: string }
  | { mode: 'sensitive'; text: string }
  | { mode: 'driver'; group: IssueGroup; contacts: DriverContact[] }
>();
const projectEmployee = (id: EmployeeRole) => project.value ? store.projects[project.value.id]?.[id] : undefined;
const hasSummoned = (id: EmployeeRole) => {
  const employee = projectEmployee(id);
  return employee && !employee.unsummoned;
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
const groups = computed(() => groupIssues(unresolved.value));
const groupsById = computed(() => new Map(groups.value.map(group => [group.id, group])));
const handledCount = computed(() => Object.keys(session.value?.handled ?? {}).length);
const pendingIssues = computed(() => unresolved.value.filter(issue => session.value?.batch?.issueIds.includes(issue.id)));
const pendingOrderIds = computed(() => [...new Set(pendingIssues.value.map(issue => issue.orderId))]);
const activePrompts = ['查看监控概览', '查看地址解析高风险', '批量标记超时停车风险为已处理'];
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
  ruleError.value = '';
  showDashboard.value = true;
  showMobileDashboard.value = false;
  if (current && selected && (!previous || current.id === previous.id || selected.id !== previousRole?.id)) {
    store.open(current.id, selected.id);
  }
}, { immediate: true });
watch(() => store.projects, () => store.persist(), { deep: true });
watch(() => [session.value?.messages.length, session.value?.setup?.step, session.value?.batch, busy.value], async () => {
  await nextTick();
  if (log.value) log.value.scrollTop = log.value.scrollHeight;
}, { flush: 'post', immediate: true });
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

function saveConfig(config: EmployeeConfig) {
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
      state.seenIssueIds = undefined;
    }
  } else if (state.config?.skillIds.join() !== config.skillIds.join()) state.seenIssueIds = undefined;
  state.config = config;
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

function openSetup(mode: 'initialize' | 'edit') {
  const state = session.value;
  if (!state || !project.value) return;
  const config = phase.config(project.value.id);
  const { merge, sync, radius } = poi.settingsFor(project.value.id);
  state.batch = undefined;
  state.setup = { mode, step: 'skills', scope: state.active?.scope ?? defaults.scope, config, poi: { merge, sync, radius } };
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
  const draft = session.value?.setup;
  if (!draft || !enabledSetupTasks(draft).length) return;
  draft.step = 'parameters';
  if (draft.proposal) {
    applySetupProposal(draft, draft.proposal);
    draft.proposal = undefined;
  }
  ruleError.value = '';
  add(`已选 ${enabledSetupTasks(draft).length} 项。请设置监控范围和各检查项的规则，确认后应用到当前项目。`);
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

function activate() {
  const state = session.value;
  const draft = state?.setup;
  const currentProject = project.value;
  if (!state || !draft || draft.step !== 'parameters' || !currentProject || busy.value) return;
  ruleError.value = validateSetup(draft);
  if (ruleError.value) return;
  const config = clone(draft.config);
  if (!savePhaseConfig(currentProject.id, config)) {
    ruleError.value = phase.error;
    if (phase.config(currentProject.id).version !== config.version) {
      openSetup(draft.mode);
      ruleError.value = phase.error;
    }
    return;
  }

  poi.updateSettings(currentProject.id, draft.poi);
  const starting = !state.active || draft.mode === 'initialize';
  const enabled = enabledSetupTasks(draft);
  state.active = { scope: draft.scope,
    loadMinutes: config.stageRules?.loadStage.minutes ?? defaults.loadMinutes,
    unloadMinutes: config.stageRules?.unloadStage.minutes ?? defaults.unloadMinutes,
    parkingMinutes: config.parking.thresholdMinutes };
  state.monitorInitialized = true;
  state.setup = undefined;
  state.batch = undefined;
  state.seenIssueIds = undefined;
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
  const action = issueActionLabel(category);
  const guidance = category === '地址解析高风险' ? '请核对装卸货地的详细地址和地图位置，再进行位置矫正。'
    : action === '添加敏感点' ? '请先核实停车地点。若需持续关注该区域，可将停车点添加到知识库。'
    : '建议联系关联司机，核实车辆位置和异常原因。';
  add(matching.length ? `${title}，涉及 ${orderIds.length} 单。\n${matching.map(group =>
    `${group.place}（${group.orderIds.length} 单） · ${group.description}`).join('\n')}\n${guidance}`
    : `${title}当前没有待处理运单。`, source, orderIds, matching.map(group => group.id));
  showMobileDashboard.value = false;
}

function inspectGroup(group: IssueGroup) {
  inspect(group.category, group.place, undefined, group.id);
}

function messageGroups(message: Message) {
  return groups.value.filter(group => message.issueIds?.includes(group.id));
}

function riskCards(message: Message) {
  if (message.riskCards?.length) return message.riskCards;
  if (message.notice !== '模拟重点异常' && message.notice !== '监控提醒') return [];
  const oldLocations = new Map(message.locations?.map(location => [location.id, location]));
  return issueNoticeCards(messageGroups(message)).map(card => ({ ...card, location: oldLocations.get(card.id) ?? card.location }));
}

const conversation = computed(() => (session.value?.messages ?? []).map(message => ({ message, cards: riskCards(message) })));

function openCardAction(id: string) {
  const group = groupsById.value.get(id);
  if (group) openIssueAction(group);
}

function closeIssueDialog() {
  issueDialog.value = undefined;
}

function openIssueAction(group: IssueGroup) {
  const action = issueActionLabel(group.category);
  if (group.category === '地址解析高风险') {
    const poiId = group.issues[0]?.poiId;
    const record = poi.records.find(point => point.id === poiId);
    if (!record) {
      ElMessage.warning('该异常的关联地点已变更，请从知识库核对当前 POI。');
      return;
    }
    issueDialog.value = { mode: 'poi', record, context: `地址解析高风险 · 涉及 ${group.orderIds.length} 单。请核对地址和地图位置后确认。` };
  } else if (action === '添加敏感点') {
    const point = group.issues.find(issue => issue.coordinate)?.coordinate;
    issueDialog.value = { mode: 'sensitive', text: point ? `${group.place}，${point.map(value => value.toFixed(6)).join(', ')}` : group.place };
  } else {
    issueDialog.value = { mode: 'driver', group, contacts: contactsFor(group, snapshot.value.orders) };
  }
}

function boardIssueAction(group: IssueGroup) {
  inspectGroup(group);
  openIssueAction(group);
}

function poiSaved(confirmed: boolean) {
  if (issueDialog.value?.mode !== 'poi') return;
  const name = issueDialog.value.record.name;
  add(confirmed ? `已确认「${name}」在知识库中的位置，已重新核对关联运单。` : `已保存「${name}」的修改，可核对位置后确认。`);
}

function sensitiveSaved(result: { names: string[] }) {
  add(`已将${result.names.length ? '「' + result.names.join('、') + '」' : '停车点'}录入知识库的敏感区域。`);
}

function driverSmsSent(contact: DriverContact, message: string) {
  closeIssueDialog();
  showMobileDashboard.value = false;
  add(`已记录短信模拟发送。\n演示收件人：${contact.name}（${contact.plate}）\n${message}`, undefined, contact.orderIds);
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
  const count = pendingOrderIds.value.length;
  state.batch = undefined;
  if (!confirm) {
    add('已取消批量处置。');
    return;
  }
  if (!picked.length) {
    add('该范围内已无待处理异常。');
    return;
  }
  for (const issue of picked) state.handled[issue.id] = { action, time: Date.now() };
  add(`${label}：${picked.length} 条异常（${count} 单）已标记为「${action}」。${label.includes('地址') ? ' 地点仍以知识库中的确认状态为准。' : ''}`);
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
  else add('你可以查看监控概览、询问一类异常、调整阈值，或批量标记处理。', source);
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
          <h1>数字员工</h1>
          <p>选择角色，开始当前项目的工作。</p>
        </div>
        <div class="current-project"><Icon :svg="strokeIconPaths.folder" :size="15" />{{ project?.name ?? '请先选择项目' }}</div>
      </header>
      <div class="role-grid">
        <article v-for="item in roles" :key="item.id" :data-role="item.id" class="employee-card">
          <div class="portrait-panel">
            <span v-if="hasSummoned(item.id)" class="summoned-state">
              <i aria-hidden="true"></i>{{ employeeStatus(item.id, projectEmployee(item.id)) }}
            </span>
            <span v-if="projectEmployee(item.id)?.unread" class="directory-unread">{{ projectEmployee(item.id)?.unread }} 条新消息</span>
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
            <button class="summon" type="button" :disabled="!project" :aria-label="`${hasSummoned(item.id) ? '继续与' : '召唤'}${item.name}`" @click="selectRole(item.id)">
              <Icon :svg="hasSummoned(item.id) ? strokeIconPaths.msg : strokeIconPaths.plus" :size="16" />
              {{ hasSummoned(item.id) ? '继续对话' : '召唤' + item.name }}
            </button>
          </footer>
        </article>
      </div>
    </div>

    <div v-else class="employee-chat" :data-role="role.id">
      <header class="chat-header">
        <button class="icon-button back" type="button" title="返回数字员工" aria-label="返回数字员工" @click="selectRole()"><Icon :svg="strokeIconPaths.chevron" :size="16" /></button>
        <EmployeeAvatar :role="role.id" class="header-avatar" />
        <div class="chat-title"><h1>{{ role.name }}</h1><p>{{ project?.name }}</p></div>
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
          <article v-for="({ message, cards }, index) in conversation" :key="index" :class="['message', message.side, { notice: message.notice }]">
            <EmployeeAvatar v-if="message.side === 'employee'" :role="role.id" class="message-icon" />
            <div class="message-body">
              <div v-if="message.side === 'employee'" class="message-by">{{ role.name }}<small v-if="message.source">{{ message.source }}</small><span v-if="message.notice" class="notice-label">{{ message.notice }}</span></div>
              <p>{{ !message.riskCards?.length && cards.length ? message.text.split('\n')[0] : message.text }}</p>
              <div v-if="cards.length" class="message-risk-cards" aria-label="按风险分类的提醒">
                <IssueNoticeCard v-for="card in cards" :key="card.id" :card="card"
                  :actionable="groupsById.has(card.id)" @action="openCardAction">
                  <template #orders>
                    <template v-for="id in card.orderIds" :key="id">
                      <RouterLink v-if="ordersById.has(id)" :to="orderHref(ordersById.get(id)!)">{{ id }}</RouterLink>
                      <span v-else>{{ id }}</span>
                    </template>
                  </template>
                </IssueNoticeCard>
              </div>
              <details v-if="!cards.length && message.orderIds?.length" class="message-orders" :open="message.orderIds.length < 4">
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
                <button v-for="group in messageGroups(message)" :key="group.id" type="button" class="asset-button issue-action"
                   :aria-label="`${issueActionLabel(group.category)}：${group.place}`" @click="openIssueAction(group)">
                  {{ issueActionLabel(group.category) }}<span v-if="message.issueIds.length > 1"> · {{ group.place }}</span>
                </button>
              </div>
            </div>
          </article>
          <MonitorSetup v-if="session.setup" :draft="session.setup" :busy="busy" :error="ruleError"
            @next="nextSetup" @back="previousSetup" @cancel="cancelRules" @save="activate" />
          <div v-if="session.batch" class="action-card">
            <h2>确认批量处置</h2>
            <p>{{ session.batch.label }} · {{ pendingIssues.length }} 条异常 · {{ pendingOrderIds.length }} 单</p>
            <details v-if="pendingOrderIds.length" class="message-orders">
              <summary>核对运单范围</summary>
              <div class="order-links">
                <RouterLink v-for="id in pendingOrderIds" :key="id" :to="orderHref(ordersById.get(id)!)">{{ id }}</RouterLink>
              </div>
            </details>
            <div class="action-buttons">
              <button type="button" class="asset-button" @click="finishBatch(false)">取消</button>
              <button type="button" class="primary" :disabled="busy || !pendingOrderIds.length" @click="finishBatch(true)">确认{{ session.batch.action === '已忽略' ? '忽略' : '处置' }}</button>
            </div>
          </div>
          <p v-if="busy" class="busy" role="status">正在理解你的指令…</p>
        </div>
      </div>

      <footer class="compose-area">
        <div class="compose-inner">
          <div v-if="role.id === 'tracking'" class="suggestions">
            <button v-for="prompt in session.active && !session.setup ? activePrompts : []" :key="prompt" type="button" :disabled="busy" @click="send(prompt)">{{ prompt }}</button>
            <button v-if="session.active && !session.pausedAt && !session.setup" type="button" class="demo-alert-action"
              :disabled="Boolean(session.demoAlertDueAt)" @click="simulatePriorityAlert"><Icon :svg="strokeIconPaths.bellRing" :size="13" />模拟重点异常</button>
            <button v-if="!session.active && !session.setup" type="button" :disabled="busy" @click="initializeDemo">演示初始化</button>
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

    <MonitorDashboard v-if="session?.active && showDashboard" :key="project?.id" :orders="snapshot.orders" :groups="groups" :rules="displayedRules"
      :paused="Boolean(session.pausedAt)" :timing-enabled="monitor.timingFor(project?.id ?? '')"
      :handled-count="handledCount" @close="showDashboard = false; showMobileDashboard = false" @settings="editRules"
      @inspect="inspectGroup" @action="boardIssueAction" @timing="inspect" @stage="inspectStage" @order="inspectOrder" />
    <LoadingPlaceEditDialog v-if="issueDialog?.mode === 'poi'" :kind="issueDialog.record.type"
      :record="issueDialog.record" :context="issueDialog.context" @saved="poiSaved" @close="closeIssueDialog" />
    <SensitiveAreaFormDialog v-else-if="issueDialog?.mode === 'sensitive'" :model-value="true" mode="create"
      :initial-text="issueDialog.text" @saved="sensitiveSaved" @update:model-value="closeIssueDialog" />
    <DriverContactDialog v-else-if="issueDialog?.mode === 'driver'" :group="issueDialog.group"
      :contacts="issueDialog.contacts" @sent="driverSmsSent" @close="closeIssueDialog" />
    <EmployeeSettings v-if="configOpen && role && session" :role="role.id" :name="role.name" :status="status"
      :skills="roleSkills" :config="currentConfig" @close="configOpen = false" @save="saveConfig"
      @demo="initializeDemo" @toggle="toggleRunning" />
  </section>
</template>

<style scoped src="./employees.css"></style>
