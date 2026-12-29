import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createServer } from 'vite'

// 使用 Vite 加载应用内的 TypeScript，原生桥与 HTTP 均由本地桩提供。
async function startVite(t) {
  const vite = await createServer({
    configFile: false,
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  })
  t.after(() => vite.close())
  return vite
}

test('Boss 会话与查询', async t => {
  const vite = await startVite(t)
  const originalFetch = globalThis.fetch
  t.after(() => {
    globalThis.fetch = originalFetch
    delete globalThis.location
    delete globalThis.window
  })
  globalThis.location = new URL('http://localhost:5173/#/board?cid=company')
  let tickets = 0
  globalThis.window = {
    setTimeout,
    daka: {},
    h5_native: {
      login({ appId }, callback) {
        assert.equal(appId, '20261216094421912944')
        callback({ status: '0', code: 'ticket-' + ++tickets })
      },
    },
  }

  let authorized = false
  let expired = false
  let missing = false
  const calls = []
  const result = (data, status = 200) => Response.json({ code: String(status), data }, { status })
  globalThis.fetch = async (input, options) => {
    const url = new URL(input)
    const path = url.pathname.replace('/dkpc/client/boss/', '')
    calls.push({ path, ...options, query: Object.fromEntries(url.searchParams) })
    if (path === 'auth/check') return result(authorized)
    if (path === 'auth/login') return result({ token: 'session-' + tickets })
    if (expired || options.headers.token !== 'session-' + tickets) return result(null, 401)
    if (path === 'auth/me') return result({ tenantId: 17, projects: missing ? [] : [{ id: 29, projectName: 'A' }] })
    if (path === 'dashboard') return missing ? result(null, 404) : result({ summary: { waybillCount: 0 } })
    throw new Error('未知接口')
  }
  const { loadDashboard, bossUser } = await vite.ssrLoadModule('/src/boss/session.ts')
  await assert.rejects(loadDashboard(), /暂未确认企业接入/)
  assert.equal(tickets, 0)
  assert.deepEqual(calls[0].query, { cid: 'company' })
  authorized = true
  location.hash = '#/board'
  calls.length = 0
  await Promise.all([loadDashboard(), loadDashboard()])
  assert.equal(tickets, 1)
  assert.deepEqual(calls.map(c => c.path), ['auth/login', 'auth/me', 'dashboard', 'dashboard'])
  assert.equal(calls[0].method, 'POST')
  assert.deepEqual(JSON.parse(calls[0].body), { ticket: 'ticket-1' })
  assert.deepEqual(calls[0].headers, { 'Content-Type': 'application/json' })
  assert.ok(calls.slice(1).every(c => c.headers.token === 'session-1'))
  assert.deepEqual(calls[2].query, {})
  assert.equal(bossUser.value.projects[0].id, 29)

  const filter = { projectId: 29, periodType: 'WEEK', anchorDate: '2026-11-25' }
  await loadDashboard(filter)
  assert.equal(calls.length, 5)
  assert.deepEqual(calls.at(-1).query, { projectId: '29', periodType: 'WEEK', anchorDate: '2026-11-25' })
  missing = true
  await assert.rejects(loadDashboard(filter), { status: 404 })
  assert.equal(calls.at(-1).path, 'auth/me')
  assert.deepEqual(bossUser.value.projects, [])

  missing = false
  expired = true
  await Promise.all([loadDashboard(), loadDashboard()].map(p => assert.rejects(p, { status: 401 })))
  assert.equal(tickets, 2)
  assert.equal(bossUser.value, undefined)
  expired = false
  await loadDashboard()
  assert.equal(tickets, 3)
  assert.equal(calls.at(-1).headers.token, 'session-3')
})

test('上海时区的完整自然周期、零值与空比率', async t => {
  const vite = await startVite(t)
  const { recentPeriods, percent } = await vite.ssrLoadModule('/src/fleet/periods.ts')
  const monday = new Date('2024-01-01T00:00:00Z')
  assert.equal(recentPeriods('DAY', monday)[0].date, '2023-12-31')
  assert.equal(recentPeriods('WEEK', monday)[0].date, '2023-12-25')
  assert.equal(recentPeriods('MONTH', monday)[0].date, '2023-12-01')
  assert.equal(percent(null), '—')
  assert.equal(percent(0), '0.0%')
  assert.equal(percent(0.125), '12.5%')
})

test('浏览器路由登录保留其他参数，复用会话，401 不再请求原生登录', async t => {
  const vite = await startVite(t)
  const originalFetch = globalThis.fetch
  t.after(() => {
    globalThis.fetch = originalFetch
    delete globalThis.location
    delete globalThis.window
    delete globalThis.history
  })
  globalThis.location = new URL('http://localhost:5173/?a=1#/board?token=test%2Babc&uid=001&keep=2')
  globalThis.window = { setTimeout }
  globalThis.history = { replaceState: (_, __, url) => { location.href = url } }
  const { readEntryLogin, routeLogin } = await vite.ssrLoadModule('/src/boss/routeLogin.ts')
  const entry = readEntryLogin()
  assert.deepEqual(entry, { token: 'test+abc', uid: '001' })
  assert.equal(location.href, 'http://localhost:5173/?a=1#/board?keep=2')
  location.href = 'http://localhost:5173/?token=x&uid=2#/board'
  assert.deepEqual(readEntryLogin(), { token: 'x', uid: '2' })
  assert.equal(location.href, 'http://localhost:5173/#/board')
  assert.equal(routeLogin({ token: 'x', uid: ' ' }), undefined)
  assert.equal(routeLogin({ uid: '1' }), undefined)

  const calls = []
  let expired = false
  globalThis.fetch = async (input, options) => {
    const { pathname } = new URL(input)
    calls.push(pathname)
    assert.deepEqual(options.headers, { token: 'test+abc' })
    if (expired) return Response.json({ code: '401' }, { status: 401 })
    return Response.json({ code: '200', data: pathname.endsWith('/me') ? { tenantId: 17, projects: [] } : {} })
  }
  const { setRouteLogin, loadDashboard, bossUser } = await vite.ssrLoadModule('/src/boss/session.ts')
  setRouteLogin(entry)
  await loadDashboard()
  assert.equal(bossUser.value.uid, '001')
  expired = true
  await assert.rejects(loadDashboard(), { status: 401 })
  assert.equal(bossUser.value, undefined)
  assert.deepEqual(calls.map(path => path.split('/').pop()), ['me', 'dashboard', 'dashboard'])
})
