// IP 访问也开启联调日志，不改变登录 appId 和跳转地址的环境判断。
const debug = /(^|[.-])test([.-]|$)|^localhost$|^\d+(\.\d+){3}$|^\[.*:.*\]$/i.test(location.hostname)

type Details = Record<string, boolean | number | string>
let ready: Promise<void> | undefined

// 提前注册 Network，只让登录等待调试工具，不阻塞 iframe 握手。
export function initDebugConsole() {
  if (!debug || ready) return
  ready = import('vconsole').then(({ default: VConsole }) => {
    new VConsole({
      defaultPlugins: ['system', 'network', 'element', 'storage'],
      log: { showTimestamps: true },
    })
  }).catch(() => {
    console.warn('[Boss登录] vConsole 加载失败，使用浏览器控制台')
  })
}

export async function waitForDebugConsole() {
  if (!ready) return
  // 调试脚本加载过慢时仍允许正常登录。
  let timer: number | undefined
  const timeout = new Promise<void>(resolve => {
    timer = window.setTimeout(resolve, 3000)
  })
  await Promise.race([ready, timeout])
  clearTimeout(timer)
}

// 只记录步骤和状态，不传入请求体、响应对象或原始异常。
export function bossLog(step: string, details?: Details) {
  if (!debug) return
  console.log('[Boss登录]', step, details ?? '')
}
