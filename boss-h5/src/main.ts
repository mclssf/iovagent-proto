import { createApp } from 'vue'
import { createRouter, createWebHashHistory } from 'vue-router'
import App from './App.vue'
import Home from './home/Home.vue'
import './home/home.css'
import { initDebugConsole } from './boss/log'
import { readEntryLogin, routeLogin } from './boss/routeLogin'
import { setRouteLogin } from './boss/session'

setRouteLogin(readEntryLogin())

const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', name: 'daka-chat', component: () => import('./daka-chat/DakaChat.vue') },
    { path: '/fleet', name: 'home', component: Home },
    { path: '/board', name: 'board', component: () => import('./fleet/Board.vue') },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
  scrollBehavior: () => ({ top: 0 }),
})

// 同一标签页粘贴新的 hash 地址不会重新加载脚本。
router.beforeEach(to => {
  if (!('token' in to.query || 'uid' in to.query)) return
  const query = { ...to.query }
  delete query.token
  delete query.uid
  return { path: to.path, query, hash: to.hash, replace: true, force: true }
})

router.afterEach((to, _from, failure) => {
  if (failure) return
  const entry = to.redirectedFrom?.query
  if (entry && ('token' in entry || 'uid' in entry)) {
    setRouteLogin(routeLogin({ token: entry.token, uid: entry.uid }))
  }
  const dakaChat = to.name === 'daka-chat'
  document.body.classList.toggle('daka-chat-route', dakaChat)
  if (!dakaChat) initDebugConsole()
  document.title = to.name === 'board' ? '车队经营看板' : 'AI助手'
})

createApp(App).use(router).mount('#app')
