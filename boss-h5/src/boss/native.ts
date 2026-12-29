import { bossLog } from './log'

const testHost = /(^|[.-])test([.-]|$)|^localhost$|^127\.|^192\.168\.|^10\.|^172\.(1[6-9]|2\d|3[01])\.|^\[::1\]$/i
export const isTest = import.meta.env.DEV || testHost.test(location.hostname)
const appId = isTest ? '20261216094421912944' : '20261216142430786329'

export function logLoginEnvironment() {
  bossLog('开始登录', {
    host: location.host,
    page: location.hash.startsWith('#/board') ? '车队经营看板' : '首页',
    iframe: window.parent !== window,
    appId,
    daka: !!window.daka,
    nativeLogin: typeof window.h5_native?.login === 'function',
  })
}

export async function waitForNativeBridge() {
  // 部分 WebView 会在页面脚本执行后才注入大卡对象。
  for (let i = 0; i < 15 && (!window.daka || !window.h5_native?.login); i++) {
    await new Promise(resolve => setTimeout(resolve, 100))
  }
}

export async function getTicket(): Promise<string> {
  await waitForNativeBridge()
  const bridge = window.h5_native
  if (!window.daka || typeof bridge?.login !== 'function') {
    bossLog('大卡环境或登录桥不可用，未请求 /auth/login', {
      daka: !!window.daka,
      nativeLogin: typeof bridge?.login === 'function',
    })
    throw new Error('请在大卡 App 内打开并登录')
  }
  return new Promise<string>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      bossLog('大卡登录回调超时，未请求 /auth/login')
      reject(new Error('大卡登录超时，请重试'))
    }, 20000)
    function fail() {
      clearTimeout(timer)
      bossLog('取票失败，未请求 /auth/login')
      reject(new Error('未获取到大卡登录凭证，请确认已登录后重试'))
    }
    try {
      bossLog('调用 window.h5_native.login', { appId })
      const result = bridge.login({ appId }, response => {
        clearTimeout(timer)
        const success = String(response?.status) === '0'
        const hasTicket = typeof response?.code === 'string' && !!response.code.trim()
        bossLog('大卡登录回调', { success, hasTicket })
        if (success && hasTicket && response.code) {
          resolve(response.code)
        } else fail()
      })
      Promise.resolve(result).catch(fail)
    } catch {
      fail()
    }
  })
}
