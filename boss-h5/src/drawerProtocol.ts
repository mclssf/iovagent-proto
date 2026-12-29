/** 新菜单使用 title，旧业务的 little 仍可使用。 */
export type DrawerItem = ({ title: string } | { title?: undefined; little: string }) & {
  icon?: string
  /** 传 0 显示 0，省略或传 null 隐藏。 */
  count?: number | null
  /** 数字角标。0 隐藏，省略时按 hasUnread 显示普通红点。 */
  unreadCount?: number
  /** 未提供消息数时使用的红点开关。 */
  hasUnread?: boolean
  /** 大卡 startNativePage 的页面编码。旧菜单不传时仍可在子页处理点击。 */
  code?: string | number
  /** 原生参数整体透传，浏览器使用 pageUrl。 */
  args?: Record<string, unknown> & { pageUrl?: string }
}

export interface DrawerConfig {
  top?: { icon?: string; name?: string; description?: string } | null
  middle?: { list?: DrawerItem[] } | null
  /** number 可传格式化后的金额，传 bottom: null 隐藏底部。 */
  bottom?: {
    title?: string
    number?: number | string
    /** 金额右上角的消息数。省略、为 0 或没有金额时隐藏。 */
    unreadCount?: number
    buttonText?: string
  } | null
}

export type DrawerClick =
  | ({ section: 'middle'; index: number } & Pick<DrawerItem, 'code' | 'args'>)
  | { section: 'bottom' }

export type DrawerMessage =
  | { type: 'drawerRequest' }
  | { type: 'drawerInit'; payload: DrawerConfig | null }
  | { type: 'drawerClick'; payload: DrawerClick }

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) &&
    Object.getPrototypeOf(value) === Object.prototype
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 200
}

function isNavigation(value: Record<string, unknown>) {
  const { code, args } = value
  return (code === undefined || isText(code) || (typeof code === 'number' && Number.isSafeInteger(code))) &&
    (args === undefined || (isObject(args) && (args.pageUrl === undefined || typeof args.pageUrl === 'string')))
}

function isCount(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function isItem(value: unknown): value is DrawerItem {
  return isObject(value) && isText(value.title === undefined ? value.little : value.title) &&
    (value.icon === undefined || typeof value.icon === 'string') &&
    (value.count == null || isCount(value.count)) &&
    (value.unreadCount === undefined || isCount(value.unreadCount)) &&
    (value.hasUnread === undefined || typeof value.hasUnread === 'boolean') && isNavigation(value)
}

function optionalText(value: unknown, max = 200) {
  return value === undefined || (typeof value === 'string' && value.length <= max)
}

export function isDrawerConfig(value: unknown): value is DrawerConfig {
  if (!isObject(value)) return false
  const { top, middle, bottom } = value
  if (top != null && !(isObject(top) && optionalText(top.icon, 2048) &&
    optionalText(top.name) && optionalText(top.description, 500))) return false
  if (middle != null) {
    if (!isObject(middle)) return false
    const list = middle.list
    if (list !== undefined && !(Array.isArray(list) && list.length <= 100 && Array.from(list).every(isItem))) return false
  }
  return bottom == null || (isObject(bottom) && optionalText(bottom.title) &&
    (Number.isFinite(bottom.number) || optionalText(bottom.number)) &&
    (bottom.unreadCount === undefined || isCount(bottom.unreadCount)) && optionalText(bottom.buttonText))
}

export function isDrawerClick(value: unknown): value is DrawerClick {
  return isObject(value) && (value.section === 'bottom' ||
    (value.section === 'middle' && typeof value.index === 'number' && Number.isSafeInteger(value.index) &&
      value.index >= 0 && isNavigation(value)))
}

/** 业务 iframe 使用。配置应由普通 JSON 对象组成，不要直接传 Vue Proxy。 */
export function bindDrawer(options: {
  debug?: boolean
  getConfig: () => DrawerConfig | null
  onClick: (click: DrawerClick) => void
}) {
  let parentOrigin = ''
  function refresh() {
    if (!parentOrigin) return
    const payload = options.getConfig()
    if (payload !== null && !isDrawerConfig(payload)) throw new TypeError('侧栏数据格式不正确')
    window.parent.postMessage({ channel: 'fleet:v1', type: 'drawerInit', payload }, parentOrigin === 'null' ? '*' : parentOrigin)
    if (options.debug) console.info('[侧栏初始化] 子页面发送 drawerInit', parentOrigin, payload)
  }
  function receive(event: MessageEvent) {
    if (window.parent === window || event.source !== window.parent) return
    const data = event.data
    if (data?.channel !== 'fleet:v1') return
    if (data.type === 'drawerRequest') {
      parentOrigin = event.origin
      refresh()
    } else if (data.type === 'drawerClick' && isDrawerClick(data.payload)) {
      parentOrigin = event.origin
      options.onClick(data.payload)
    }
  }
  window.addEventListener('message', receive)
  // SPA 路由晚于 load 挂载时，父页面的首次请求可能已经发出。
  if (document.readyState === 'complete' && window.parent !== window && document.referrer) {
    parentOrigin = new URL(document.referrer).origin
    refresh()
  }
  return {
    refresh,
    dispose() {
      window.removeEventListener('message', receive)
      parentOrigin = ''
    },
  }
}
