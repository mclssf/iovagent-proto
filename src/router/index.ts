import type { Router } from 'vue-router';

import { createRouter, createWebHashHistory, createWebHistory } from 'vue-router';

export let router!: Router;

export function handleRouter(_routerList: any) {
  router = createRouter({
    history: import.meta.env.VITE_ROUTER_HISTORY === 'hash' ? createWebHashHistory(import.meta.env.VITE_BASE) : createWebHistory(import.meta.env.VITE_BASE),
    routes: [
      {path:'/vehicle-query',name:'vehicle-query-detail',component:()=>import('@/views/AgentWork/views/vehicleQueryDetail.view.vue')},
      {path:'/human-board-preview/:id',name:'human-board-preview',component:()=>import('@/views/DigitalHumans/BoardPreview.vue')},
      {path:'/exported-track',name:'exported-track',component:()=>import('@/views/AgentWork/views/exportedTrack.view.vue')},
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
        path: '/embed/project-chat/:cid/:id',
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
            path: 'my-humans/embeds',
            name: 'agent-work-embed-management',
            component: () => import('@/views/DigitalHumans/EmbedManagement.vue'),
          },
          {
            path: 'my-humans',
            name: 'agent-work-humans',
            component: () => import('@/views/DigitalHumans/StudioView.vue'),
          },
          {
            path: 'digital-human/:id',
            name: 'agent-work-installed-human',
            component: () => import('@/views/DigitalHumans/InstalledView.vue'),
          },
          {path:'history-vehicles',name:'agent-work-history-vehicles',component:()=>import('@/views/AgentWork/views/historyVehicles.view.vue')},
          {path:'query-detail',name:'agent-work-query-detail',component:()=>import('@/views/AgentWork/views/vehicleQueryDetail.view.vue')},
          {path:'history-detail',name:'agent-work-history-detail',component:()=>import('@/views/AgentWork/views/historyDetail.view.vue')},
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
            path: 'risk',
            name: 'agent-work-risk',
            component: () => import('@/views/AgentWork/views/orderList.view.vue'),
            props: { listMode: 'risk' as const },
          },
          {
            path: 'detail',
            name: 'agent-work-detail',
            component: () => import('@/views/AgentWork/views/orderDetail.view.vue'),
          },
          {
            path: 'skills',
            name: 'agent-work-skills',
            component: () => import('@/views/AgentWork/views/skills.view.vue'),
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
      if (to.name === 'digital-human-embed' || to.name === 'project-chat-embed') return { left: 0, top: 0 };
      if (savedPosition) {
        return savedPosition;
      }
      return to.hash ? { behavior: 'smooth', el: to.hash } : { left: 0, top: 0 };
    },
  });

  return router;
}
