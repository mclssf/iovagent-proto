import { computed, watch } from 'vue';
import { defineStore } from 'pinia';
import { agentWorkData } from '@/pinia/agentWork';
import { monitoringConfig } from '@/views/Phase1/configBridge';
import { useTransportV2 } from '@/pinia/transportV2';
import { useMonitoringDemo } from '@/views/Dispatch/monitoringDemo';
import { usePoiDemo } from '@/views/Dispatch/poiDemo';
import { groupIssues, issueNoticeCards, monitorSnapshot, stages, type MonitorSnapshot } from './dashboard';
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
    return session?.pausedSnapshot ?? running.value.find(item => item.projectId === projectId)?.snapshot ?? { orders: [], issues: [] };
  }

  function demoGroups(snapshot: MonitorSnapshot, session: EmployeeSession) {
    const high = groupIssues(pendingIssues(snapshot, session)).filter(group => group.high);
    const featured = (['地址解析高风险', '异常停车', '其他在途异常'] as const).flatMap(category => {
      const group = high.find(item => item.category === category);
      return group ? [group] : [];
    });
    const located = high.filter(group => group.issues.some(issue => issue.location?.coordinate));
    return [...new Set([...featured, ...located, ...high])].slice(0, 3);
  }

  function queueDemoAlert(projectId: string) {
    const runningProject = running.value.find(item => item.projectId === projectId);
    if (!runningProject) return '请先启动或恢复跟单员监控。';
    const { session, snapshot } = runningProject;
    if (session.demoAlertDueAt) return '重点异常提醒已安排，请稍候。';
    if (!demoGroups(snapshot, session).length) return '当前范围没有待处理的重点异常。';
    session.demoAlertDueAt = Date.now() + 3000;
    sessions.persist();
    return '';
  }

  watch(running, (entries) => {
    let changed = false;
    for (const { session, snapshot } of entries) {
      const previous = session.seenIssueIds;
      const ids = new Set(previous ?? []);
      const fresh = snapshot.issues.filter(issue => !ids.has(issue.id));
      if (previous && !fresh.length) continue;
      session.seenIssueIds = [...ids, ...fresh.map(issue => issue.id)];
      changed = true;
      if (!previous || session.briefDueAt) continue;
      const groups = groupIssues(fresh.filter(issue => !session.handled[issue.id]));
      if (!groups.length) continue;
      const orders = [...new Set(groups.flatMap(group => group.orderIds))];
      sessions.notify(session, `新增 ${groups.length} 组在途异常，涉及 ${orders.length} 单。`,
        '监控提醒', orders, groups.map(group => group.id), issueNoticeCards(groups));
    }
    if (changed) sessions.persist();
  }, { immediate: true });

  function tick() {
    const now = Date.now();
    for (const { session, snapshot } of running.value) {
      if (session.demoAlertDueAt && session.demoAlertDueAt <= now) {
        session.demoAlertDueAt = undefined;
        const groups = demoGroups(snapshot, session);
        if (groups.length) {
          const ids = [...new Set(groups.flatMap(group => group.orderIds))];
          sessions.notify(session, `请优先核查 ${groups.length} 组重点异常，涉及 ${ids.length} 单。`,
            '模拟重点异常', ids, groups.map(group => group.id), issueNoticeCards(groups));
        } else sessions.persist();
      }
      if (!session.briefDueAt || session.briefDueAt > now) continue;
      session.briefDueAt = undefined;
      const featured = groupIssues(pendingIssues(snapshot, session))[0];
      sessions.notify(session, monitorSummary(snapshot, session) + (featured
        ? `\n请优先关注 ${featured.place}的${featured.category}，涉及 ${featured.orderIds.length} 单。` : ''), '监控简报', featured?.orderIds, featured ? [featured.id] : undefined, featured ? issueNoticeCards([featured]) : undefined);
    }
  }

  return { forProject, rulesFor, timingFor, queueDemoAlert, tick };
});
