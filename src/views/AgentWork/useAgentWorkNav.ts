import type { Order, PageId } from '@/views/AgentWork/interface';
import type { TaskAttachment } from './dailyTasks';

import { useRoute, useRouter } from 'vue-router';

import { ElMessage } from 'element-plus';

import { agentWorkData } from '@/pinia/agentWork';
import { dispatchForWaybill } from '@/views/Dispatch/dispatchScenarios';
import { useMonitoringDemo } from '@/views/Dispatch/monitoringDemo';

/** 与 `router/index` 中子路由 `name` 一致 */
export const agentWorkRouteName: Record<PageId, string> = {
  agent: 'agent-work-agent',
  skills: 'agent-work-skills',
  digitalEmployees: 'agent-work-digital-employees',
  humans: 'agent-work-humans',
  longTasks: 'agent-work-long-tasks',
  dailyTasks: 'agent-work-daily-tasks',
  dispatches: 'agent-work-dispatches',
  events: 'agent-work-events',
  orders: 'agent-work-orders',
  risk: 'agent-work-risk',
  detail: 'agent-work-detail',
  cargoSources: 'agent-work-cargo-sources',
  cargoQuotes: 'agent-work-cargo-quotes',
  privateCapacity: 'agent-work-private-capacity',
  analytics: 'agent-work-analytics',
  projects: 'agent-work-projects',
  projectCreate: 'agent-work-project-create',
  downloads: 'agent-work-downloads',
  knowledgeBase: 'agent-work-knowledge-base',
  knowledgeBaseEmpty: 'agent-work-knowledge-base-empty',
};

export function useAgentWorkNav() {
  const route = useRoute();
  const router = useRouter();
  const store = agentWorkData();
  const demo = useMonitoringDemo();

  function goPage(page: PageId, query: Record<string, string> = {}) {
    if (page === 'projectCreate') {
      if (route.name === agentWorkRouteName.projectCreate) return Promise.resolve();
      return router.push({ name: agentWorkRouteName[page], query: { from: route.fullPath, ...query } });
    }
    return router.push({ name: agentWorkRouteName[page], query });
  }

  function openOrderDetail(order: Order) {
    store.setSelectedOrder(order);
    const dispatch = demo.dispatches.find(item => item.waybills.some(waybill => waybill.id === order.id)) ?? dispatchForWaybill(order.id);
    if (dispatch) return router.push({ name: 'agent-work-dispatch-waybill-detail', params: { dispatchId: dispatch.id, waybillId: order.id }, query: { mode: 'transfer' } });
    return goPage('detail');
  }

  function createDownload(scope: string) {
    store.startDownloadTask(scope);
    ElMessage.success('已创建下载任务');
    return goPage('downloads');
  }

  function sendAgent(text?: string, attachments?: TaskAttachment[]) {
    store.appendAgentExchange(text, goPage, attachments);
  }

  return { goPage, openOrderDetail, createDownload, sendAgent };
}
