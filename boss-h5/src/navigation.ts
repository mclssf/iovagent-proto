import type { Router } from 'vue-router'
import { drawerConfig } from './home/drawer'

declare global {
  interface Window {
    daka?: unknown
    h5_native?: {
      login(
        params: { appId: string },
        callback: (response: { status: number | string; code?: string }) => void,
      ): void | Promise<void>
      execNative(
        event: 'startNativePage' | 'closeWindow',
        params: {
          code: string
          args: { pageUrl?: string }
        },
      ): void
    }
  }
}

function invokeNative(event: 'startNativePage' | 'closeWindow', code: string, args: { pageUrl?: string }) {
  if (!window.daka || !window.h5_native?.execNative) return false
  try {
    window.h5_native.execNative(event, { code, args })
    return true
  } catch {
    return false
  }
}

export function openBoard(router: Router) {
  const { code, args } = drawerConfig.middle.list[0]
  if (!invokeNative('startNativePage', code, args)) void router.push({ name: 'board' })
}

export function closeBoard(router: Router) {
  if (invokeNative('closeWindow', '', {})) return
  if (history.state?.back === '/fleet') router.back()
  else void router.replace({ name: 'home' })
}
