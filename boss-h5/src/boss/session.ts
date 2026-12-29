import { shallowRef } from 'vue'
import { BossError, checkCompany, getDashboard, getMe, login } from './api'
import { bossLog, waitForDebugConsole } from './log'
import { logLoginEnvironment, waitForNativeBridge } from './native'
import type { RouteLogin } from './routeLogin'
import type { BossUser, DashboardQuery } from './types'

// 会话只保存在内存中，凭证不写入 Vue 状态、浏览器存储或 iframe 消息。
interface Session {
  token: string
  uid?: string
  user?: Promise<BossUser>
}
let current: Promise<Session> | undefined
export const bossUser = shallowRef<BossUser & { uid?: string }>()
export const sessionVersion = shallowRef(0)
let browserLogin: RouteLogin | undefined

export function setRouteLogin(login?: RouteLogin) {
  if (window.daka) return
  browserLogin = login
  current = undefined
  bossUser.value = undefined
  sessionVersion.value++
}

async function openSession(entry?: RouteLogin): Promise<Session> {
  await waitForDebugConsole()
  logLoginEnvironment()
  const cid = new URLSearchParams(location.search).get('cid')?.trim()
    || new URLSearchParams(location.hash.split('?')[1]).get('cid')?.trim()
  if (cid && !(await checkCompany(cid))) {
    bossLog('企业预检未通过，停止登录')
    throw new Error('暂未确认企业接入，请稍后重试或联系管理员')
  }
  if (entry) {
    // WebView 可能延迟注入原生桥，优先使用大卡当前账号。
    await waitForNativeBridge()
    if (!window.daka) {
      bossLog('浏览器使用路由登录信息，跳过 /auth/login')
      return { ...entry }
    }
    if (browserLogin === entry) browserLogin = undefined
  }
  return { token: await login() }
}

function session() {
  if (current) bossLog('复用当前会话或正在进行的登录')
  if (!current) {
    const pending = openSession(browserLogin).catch(error => {
      if (current === pending) current = undefined
      throw error
    })
    current = pending
  }
  return current
}

function userFor(active: Session) {
  if (!active.user) {
    active.user = getMe(active.token)
      .then(user => active.uid ? { ...user, uid: active.uid } : user)
      .catch(error => {
        active.user = undefined
        throw error
      })
  }
  return active.user
}

async function queryDashboard(active: Session, query: DashboardQuery) {
  const pending = current
  try {
    return await getDashboard(active.token, query)
  } catch (error) {
    if (error instanceof BossError && error.status === 404 && query.projectId != null && pending === current) {
      active.user = undefined
      const user = await userFor(active)
      if (pending === current) bossUser.value = user
    }
    throw error
  }
}

// me 与 dashboard 并发，共用一次登录。失效的旧请求不能注销新会话。
export async function loadDashboard(query: DashboardQuery = {}) {
  for (let attempt = 0; ; attempt++) {
    const pending = session()
    let fromRoute = false
    try {
      const active = await pending
      fromRoute = !!active.uid
      if (pending !== current) throw new Error('登录状态已变更，请重试')
      const [user, dashboard] = await Promise.all([
        userFor(active),
        queryDashboard(active, query),
      ])
      if (pending !== current) throw new Error('登录状态已变更，请重试')
      bossUser.value = user
      return dashboard
    } catch (error) {
      if (!(error instanceof BossError) || error.status !== 401) throw error
      if (pending === current) {
        current = undefined
        bossUser.value = undefined
        if (fromRoute) browserLogin = undefined
      }
      if (fromRoute) {
        bossLog('路由登录信息已失效，请重新提供有效参数')
        throw new BossError(401, '登录已过期，请使用新的 token 和 uid 重新打开页面')
      }
      bossLog(attempt > 0 ? '再次收到 401，停止重试' : '收到 401，重新登录一次')
      if (attempt > 0) throw error
    }
  }
}
