import { bossLog } from './log'
import { getTicket } from './native'
import type { BossUser, Dashboard, DashboardQuery } from './types'

const base = (import.meta.env.DEV ? '/dkpc/client/boss' : import.meta.env.VITE_BOSS_API_BASE?.trim() || '').replace(/\/$/, '')

function requireGateway() {
  if (!base) {
    bossLog('缺少 VITE_BOSS_API_BASE，未发起请求')
    throw new Error('尚未配置经营服务网关')
  }
}

export class BossError extends Error {
  constructor(public status: number, message: string) {
    super(message)
  }
}

async function request<T>(path: string, options: {
  token?: string
  ticket?: string
  query?: DashboardQuery | { cid: string }
} = {}): Promise<T> {
  requireGateway()
  const url = new URL(base + path, location.origin)
  for (const [name, value] of Object.entries(options.query ?? {})) {
    if (value != null && value !== '') url.searchParams.set(name, String(value))
  }
  const { token, ticket } = options
  const method = ticket ? 'POST' : 'GET'
  const endpoint = method + ' ' + url.origin + url.pathname
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 15000)
  try {
    bossLog('发起请求 ' + endpoint)
    // vConsole Network 需要字符串地址才能展示请求详情。
    const response = await fetch(url.href, {
      method,
      headers: {
        ...(token ? { token } : {}),
        ...(ticket ? { 'Content-Type': 'application/json' } : {}),
      },
      body: ticket ? JSON.stringify({ ticket }) : undefined,
      cache: 'no-store',
      redirect: 'error',
      signal: controller.signal,
    })
    const result = await response.json().catch(() => null)
    bossLog('收到响应 ' + path, {
      httpStatus: response.status,
      code: /^\d{1,6}$/.test(String(result?.code)) ? String(result.code) : '未知',
    })
    if (!response.ok || String(result?.code) !== '200' || result.data == null) {
      const status = response.ok ? Number(result?.code) || 500 : response.status
      const fallback = status === 401 ? '登录已过期，请重试' : '经营服务暂不可用，请稍后重试'
      throw new BossError(status, result?.message || fallback)
    }
    return result.data
  } catch (error) {
    if (error instanceof BossError) throw error
    bossLog((controller.signal.aborted ? '请求超时 ' : '网络请求失败 ') + path)
    throw new Error(controller.signal.aborted ? '请求超时，请重试' : '经营服务连接失败，请稍后重试')
  } finally {
    clearTimeout(timeout)
  }
}

export function checkCompany(cid: string) {
  return request<boolean>('/auth/check', { query: { cid } })
}

export async function login() {
  requireGateway()
  const ticket = await getTicket()
  const data = await request<{ token: string }>('/auth/login', { ticket })
  if (typeof data.token !== 'string' || !data.token.trim()) {
    bossLog('登录响应缺少有效 token')
    throw new Error('登录凭证无效，请重试')
  }
  bossLog('登录成功，已获取 token')
  return data.token
}

export function getMe(token: string) {
  return request<BossUser>('/auth/me', { token })
}

export function getDashboard(token: string, query: DashboardQuery) {
  return request<Dashboard>('/dashboard', { token, query })
}
