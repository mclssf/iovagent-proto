import { onUnmounted, watch } from 'vue'
import { bindDrawer } from './drawerProtocol'
import { drawerConfig } from './home/drawer'

const isFleetTestSite = location.origin === 'https://test-zc.95155.com'

// 侧栏配置由车队业务维护。独立打开时无需与父窗口通信。
export function useFleetDrawer(enabled: () => boolean) {
  const debug = import.meta.env.DEV || isFleetTestSite
  if (debug) {
    console.info('[侧栏初始化] 车队版加载配置',
      window.parent === window ? '独立打开，不发送消息' : 'iframe 内嵌', drawerConfig)
  }
  if (window.parent === window) return
  const drawer = bindDrawer({
    debug,
    getConfig: () => enabled() ? drawerConfig : null,
    async onClick(click) {
      if (click.section !== 'bottom' || !enabled()) return
      const { showToast } = await import('vant/es/toast')
      await import('vant/es/toast/style')
      showToast('演示环境暂未接入充值')
    },
  })
  watch(enabled, drawer.refresh)
  onUnmounted(drawer.dispose)
}
