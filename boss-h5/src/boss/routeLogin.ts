import type { LocationQuery } from 'vue-router'

export interface RouteLogin {
  token: string
  uid: string
}

// 两个字段必须来自同一组查询参数，避免拿不同来源的身份拼接登录。
export function routeLogin(query: Pick<LocationQuery, 'token' | 'uid'>): RouteLogin | undefined {
  const { token, uid } = query
  if (typeof token !== 'string' || typeof uid !== 'string') return
  if (!token.trim() || !uid.trim() || /[\r\n]/.test(token)) return
  return { token: token.trim(), uid: uid.trim() }
}

// 在路由、vConsole 初始化前清理入口地址，保留其他参数和路由。
export function readEntryLogin(): RouteLogin | undefined {
  const url = new URL(location.href)
  const split = url.hash.indexOf('?')
  const hash = new URLSearchParams(split < 0 ? '' : url.hash.slice(split + 1))
  const hasLogin = (params: URLSearchParams) => params.has('token') || params.has('uid')
  if (!hasLogin(hash) && !hasLogin(url.searchParams)) return
  const source = hasLogin(hash) ? hash : url.searchParams
  const login = routeLogin({ token: source.get('token'), uid: source.get('uid') })
  for (const key of ['token', 'uid']) {
    hash.delete(key)
    url.searchParams.delete(key)
  }
  if (split >= 0) {
    const rest = hash.toString()
    url.hash = url.hash.slice(0, split) + (rest ? '?' + rest : '')
  }
  history.replaceState(history.state, '', url.href)
  return login
}
