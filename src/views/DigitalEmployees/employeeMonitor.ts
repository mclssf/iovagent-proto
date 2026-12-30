import { computed, watch } from 'vue';
import { defineStore } from 'pinia';
import { agentWorkData } from '@/pinia/agentWork';
import { monitoringConfig } from '@/views/Phase1/configBridge';
import { useTransportV2 } from '@/pinia/transportV2';
import { useMonitoringDemo } from '@/views/Dispatch/monitoringDemo';
import { usePoiDemo } from '@/views/Dispatch/poiDemo';
import { groupIssues, issueNoticeCards, monitorSnapshot, stages, type MonitorSnapshot } from './dashboard';
import { demoPrioritySamples, priorityTotals } from './priorityIssues';
import { defaultReminderSchedule, immediateGroups, reminderSlot, scheduledSummaries } from './notificationRules';
import { defaults } from './types';
import { useEmployeeSessions, type EmployeeSession } from './session';

export function pendingIssues(snapshot: MonitorSnapshot, session: EmployeeSession) {
  return snapshot.issues.filter(issue => !session.handled[issue.id]);
}

export function monitorSummary(snapshot: MonitorSnapshot, session: EmployeeSession) {
  const { orders } = snapshot;
  const issues = pendingIssues(snapshot, session);
  const byStatus = stages.map(stage => `${stage} ${orders.filter(order => order.status === stage).length} 单`).join('、');
  return `当前监控 ${orders.length} 单。\n${byStatus}。\n待处理异常 ${groupIssues(issues).length} 组，涉及 ${new Set(issues.map(issue => issue.orderId)).size} 单。`;
}

export const useEmployeeMonitor = defineStore('digital-employee-monitor', () => {
  const workspace = agentWorkData();
  const sessions = useEmployeeSessions();
  const transport = useTransportV2();
  const demo = useMonitoringDemo();
  const poi = usePoiDemo();

  function profileFor(projectId: string) {
    if (sessions.projects[projectId]?.tracking?.monitorInitialized) return monitoringConfig(transport.effective(projectId));
  }

  function rulesFor(projectId: string) {
    const legacy = sessions.projects[projectId]?.tracking?.active ?? defaults;
    const profile = profileFor(projectId);
    if (!profile) return legacy;
    const rules = profile.stageRules;
    return { scope: legacy.scope,
      loadMinutes: (rules?.loadStage.enabled ? rules.loadStage : rules?.loadNode)?.minutes ?? legacy.loadMinutes,
      unloadMinutes: (rules?.unloadStage.enabled ? rules.unloadStage : rules?.unloadNode)?.minutes ?? legacy.unloadMinutes,
      parkingMinutes: profile.parking.thresholdMinutes };
  }

  function timingFor(projectId: string) {
    const profile = profileFor(projectId);
    if (!profile) {
      const enabled = sessions.projects[projectId]?.tracking?.config?.skillIds.includes('p1-late') ?? true;
      return { load: enabled, unload: enabled };
    }
    const enabled = profile.selectedSkills.includes('p1-late');
    const rules = profile.stageRules;
    return { load: enabled && Boolean(rules?.loadStage.enabled || rules?.loadNode.enabled),
      unload: enabled && Boolean(rules?.unloadStage.enabled || rules?.unloadNode.enabled) };
  }

  const running = computed(() => workspace.projects.flatMap(project => {
    const session = sessions.projects[project.id]?.tracking;
    if (!session?.active || session.pausedAt) return [];
    const profile = profileFor(project.id);
    let skillIds = session.config?.skillIds;
    if (profile) {
      const poiRules = poi.settingsFor(project.id);
      skillIds = [...profile.selectedSkills];
      if (poiRules.merge || poiRules.sync || skillIds.includes('p1-status')) skillIds.push('route-risk-expert');
      if (skillIds.includes('p1-parking') && profile.assessments.parking.enabled) skillIds.push('custom-fence-expert');
    }
    return [{ session, projectId: project.id, snapshot: monitorSnapshot(project.id, rulesFor(project.id),
      transport.orders, transport.preparationNow, demo, poi, skillIds, timingFor(project.id)) }];
  }));

  function forProject(projectId: string): MonitorSnapshot {
    const session = sessions.projects[projectId]?.tracking;
    const snapshot = session?.pausedSnapshot ?? running.value.find(item => item.projectId === projectId)?.snapshot;
    if (!snapshot) return { orders: [], issues: [] };
    if (!session?.demoIssues?.length) return snapshot;
    const orders = new Set(snapshot.orders.map(order => order.id));
    return { orders: snapshot.orders, issues: [...snapshot.issues, ...session.demoIssues.filter(issue => orders.has(issue.orderId))] };
  }

  function notifyImmediate(session: EmployeeSession, groups: ReturnType<typeof immediateGroups>, simulated = false) {
    if (!groups.length) return;
    const totals = priorityTotals(groups);
    const orders = [...new Set(groups.flatMap(group => group.orderIds))];
    sessions.notify(session, `${totals.groups} 组重点异常，涉及 ${totals.orders} 单。`,
      simulated ? '模拟重点异常' : '监控提醒', orders, undefined, issueNoticeCards(groups), { liveAddress: true });
  }

  function notifyScheduled(session: EmployeeSession, issues: MonitorSnapshot['issues'], simulated = false) {
    const scheduled = scheduledSummaries(issues);
    if (!scheduled.length) return;
    sessions.notify(session, simulated ? '模拟定时汇总 · 当前全部待处理高风险异常' : '当前全部待处理高风险异常',
      '定时异常汇总', undefined, undefined, undefined, { scheduled });
  }

  function queueDemoAlert(projectId: string) {
    const runningProject = running.value.find(item => item.projectId === projectId);
    if (!runningProject) return '请先启动或恢复跟单员监控。';
    const { session } = runningProject;
    if (session.demoAlertDueAt) return '重点异常提醒已安排，请稍候。';
    const config = monitoringConfig(transport.effective(projectId));
    session.demoIssues = demoPrioritySamples(runningProject.snapshot.orders, poi, config.lateArrival.graceMinutes,
      profileFor(projectId)?.selectedSkills ?? session.config?.skillIds);
    const pending = pendingIssues(forProject(projectId), session);
    if (!immediateGroups(forProject(projectId).issues, pending).length && !scheduledSummaries(pending).length) return '当前范围没有待处理的重点异常。';
    session.demoAlertDueAt = Date.now() + 3000;
    sessions.persist();
    return '';
  }

  watch(() => running.value.map(({ session, snapshot }) => ({
    session, groups: immediateGroups(snapshot.issues, pendingIssues(snapshot, session)),
  })), entries => {
    for (const { session, groups } of entries) {
      const previous = session.notifiedImmediateKeys ?? [];
      const keys = (group: typeof groups[number]) => group.category === '地址解析高风险'
        ? [group.id] : group.issues.map(issue => issue.id);
      const current = groups.flatMap(keys);
      const fresh = groups.filter(group => keys(group).some(key => !previous.includes(key)));
      if (current.length === previous.length && current.every(key => previous.includes(key))) continue;
      session.notifiedImmediateKeys = current;
      notifyImmediate(session, fresh);
      sessions.persist();
    }
  }, { immediate: true });

  function tick() {
    const now = Date.now();
    for (const { session, snapshot, projectId } of running.value) {
      if (session.demoAlertDueAt && session.demoAlertDueAt <= now) {
        session.demoAlertDueAt = undefined;
        const current = forProject(projectId);
        const pending = pendingIssues(current, session);
        notifyImmediate(session, immediateGroups(current.issues, pending), true);
        notifyScheduled(session, pending, true);
        sessions.persist();
      }
      const slot = reminderSlot(now, session.reminderSchedule ?? defaultReminderSchedule);
      if (slot && slot !== session.lastReminderSlot) {
        session.lastReminderSlot = slot;
        notifyScheduled(session, pendingIssues(forProject(projectId), session));
        sessions.persist();
      }
      if (!session.briefDueAt || session.briefDueAt > now) continue;
      session.briefDueAt = undefined;
      sessions.notify(session, monitorSummary(snapshot, session), '监控简报');
    }
  }

  return { forProject, rulesFor, timingFor, queueDemoAlert, tick };
});
