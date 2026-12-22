import type { Router } from 'vue-router';

import { createRouter, createWebHashHistory, createWebHistory } from 'vue-router';
import { dispatchId, waybills } from '@/views/Dispatch/dispatchDemo';

export let router!: Router;

export function handleRouter(_routerList: any) {
  router = createRouter({
    history: import.meta.env.VITE_ROUTER_HISTORY === 'hash' ? createWebHashHistory(import.meta.env.VITE_BASE) : createWebHistory(import.meta.env.VITE_BASE),
    routes: [
      {
        path: '/',
        name: 'main',
        redirect: '/login',
      },
      {
        path: '/login',
        name: 'login',
        component: () => import('@/views/LoginAgent.vue'),
      },
      {
        path: '/tms/dispatches',
        name: 'tms-dispatches',
        component: () => import('@/views/Dispatch/TmsDispatchShell.vue'),
      },
      {
        path: '/tms/dispatches/:dispatchId',
        name: 'tms-dispatch-detail',
        component: () => import('@/views/Dispatch/TmsDispatchShell.vue'),
      },
      {
        path: '/embed/project-chat/:cid/:id?',
        name: 'project-chat-embed',
        component: () => import('@/views/DigitalHumans/EmbedView.vue'),
      },
      {
        path: '/embed/digital-human/:id',
        name: 'digital-human-embed',
        component: () => import('@/views/DigitalHumans/EmbedView.vue'),
      },
      {
        path: '/agent-ops',
        name: 'agent-ops',
        component: () => import('@/views/AgentOpsConfig.vue'),
      },
      {
        path: '/index',
        component: () => import('@/views/AgentWork/index.view.vue'),
        redirect: { name: 'agent-work-agent' },
        children: [
          {
            path: 'digital-employees',
            name: 'agent-work-digital-employees',
            component: () => import('@/views/DigitalEmployees/EmployeesView.vue'),
          },
          {
            path: 'skills',
            name: 'agent-work-skills',
            component: () => import('@/views/AgentWork/views/skills.view.vue'),
          },
          {
            path: 'my-humans',
            name: 'agent-work-humans',
            component: () => import('@/views/DigitalHumans/StudioView.vue'),
          },
          {
            path: 'my-humans/embeds',
            name: 'agent-work-embed-management',
            component: () => import('@/views/DigitalHumans/EmbedManagement.vue'),
          },
          {
            path: 'digital-human/:id',
            name: 'agent-work-installed-human',
            component: () => import('@/views/DigitalHumans/InstalledView.vue'),
          },
          { path: 'events', name: 'agent-work-events', redirect: to=>({path:'/index/daily-tasks',query:{...to.query,taskId:to.query.taskId||'p1-status',panel:'events'}}) },
          { path: 'config', name: 'agent-work-config', redirect: '/index/knowledge-base' },
          { path: 'projects/detail', name: 'agent-work-project-detail', component: () => import('@/views/TransportV2/ProjectDetail.vue') },
          {
            path: 'agent',
            name: 'agent-work-agent',
            component: () => import('@/views/AgentWork/views/agent.view.vue'),
          },
          {
            path: 'daily-tasks',
            name: 'agent-work-daily-tasks',
            component: () => import('@/views/AgentWork/views/dailyTasks.view.vue'),
          },
          {
            path: 'tasks',
            name: 'agent-work-long-tasks',
            component: () => import('@/views/AgentWork/views/longTasks.view.vue'),
          },
          {
            path: 'orders',
            name: 'agent-work-orders',
            component: () => import('@/views/AgentWork/views/orderList.view.vue'),
            props: { listMode: 'orders' as const },
          },
          {
            path: 'dispatches',
            name: 'agent-work-dispatches',
            component: () => import('@/views/Dispatch/DispatchWorkspace.vue'),
          },
          {
            path: 'dispatches/:dispatchId/waybills/:waybillId',
            name: 'agent-work-dispatch-waybill-detail',
            component: () => import('@/views/AgentWork/views/orderDetail.view.vue'),
          },
          {
            path: 'dispatches/:dispatchId',
            name: 'agent-work-dispatch-detail',
            component: () => import('@/views/Dispatch/DispatchWorkspace.vue'),
          },
          {
            path: 'risk',
            name: 'agent-work-risk',
            component: () => import('@/views/AgentWork/views/orderList.view.vue'),
            props: { listMode: 'risk' as const },
          },
          {
            path: 'detail',
            name: 'agent-work-detail',
            redirect: () => ({ name: 'agent-work-dispatch-waybill-detail', params: { dispatchId, waybillId: waybills[0]!.id }, query: { mode: 'transfer' } }),
          },
          {
            path: 'transport/orders',
            name: 'agent-work-transport-orders',
            component: () => import('@/views/TransportV2/TransportWorkspace.vue'),
          },
          {
            path: 'transport/detail',
            name: 'agent-work-transport-detail',
            component: () => import('@/views/TransportV2/TransportWorkspace.vue'),
          },
          {
            path: 'transport/risk',
            name: 'agent-work-transport-risk',
            component: () => import('@/views/TransportV2/EventWorkspace.vue'),
          },
          {
            path: 'cargo-sources',
            name: 'agent-work-cargo-sources',
            component: () => import('@/views/AgentWork/views/cargoList.view.vue'),
          },
          {
            path: 'cargo-quotes',
            name: 'agent-work-cargo-quotes',
            component: () => import('@/views/AgentWork/views/cargoQuotes.view.vue'),
          },
          {
            path: 'private-capacity',
            name: 'agent-work-private-capacity',
            component: () => import('@/views/AgentWork/views/privateCapacity.view.vue'),
          },
          {
            path: 'analytics',
            name: 'agent-work-analytics',
            component: () => import('@/views/AgentWork/views/analytics.view.vue'),
          },
          {
            path: 'projects',
            name: 'agent-work-projects',
            component: () => import('@/views/AgentWork/views/projects.view.vue'),
          },
          {
            path: 'projects/new',
            name: 'agent-work-project-create',
            component: () => import('@/views/AgentWork/views/projectCreate.view.vue'),
          },
          {
            path: 'downloads',
            name: 'agent-work-downloads',
            component: () => import('@/views/AgentWork/views/downloads.view.vue'),
          },
          {
            path: 'knowledge-base',
            name: 'agent-work-knowledge-base',
            component: () => import('@/views/AgentWork/views/knowledgeBase.view.vue'),
          },
          {
            path: 'knowledge-base-empty',
            name: 'agent-work-knowledge-base-empty',
            component: () => import('@/views/AgentWork/views/knowledgeBase.view.vue'),
            props: { emptyMode: true },
          },
        ],
      },
    ],
    scrollBehavior: (to, _from, savedPosition) => {
      if (savedPosition) {
        return savedPosition;
      }
      return to.hash ? { behavior: 'smooth', el: to.hash } : { left: 0, top: 0 };
    },
  });

  return router;
}
