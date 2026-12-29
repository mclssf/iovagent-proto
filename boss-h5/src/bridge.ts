const channel = 'fleet:v1'
const debugBridge = import.meta.env.DEV || location.origin === 'https://test-zc.95155.com'

type ParentMessage =
  | { type: 'connect' }
  | { type: 'ask'; text: string; speechText?: string; source?: 'shortcut' }

type HomeMessage =
  | { type: 'ready' | 'history' }
  | { type: 'shortcuts'; list: { title: string; icon?: string; tone?: 'orange' | 'blue'; text?: string }[] }
  | { type: 'reply'; question: string; answer: string }

export function send(origin: string, message: HomeMessage) {
  const data = { channel, ...message }
  window.parent.postMessage(data, origin === 'null' ? '*' : origin)
  if (debugBridge && message.type === 'shortcuts') {
    console.log('[快捷问题] 车队版发送 shortcuts', origin, data)
  }
  if (debugBridge && message.type === 'reply') {
    console.info('[对话] 车队版发送 reply', origin)
  }
}

export function receive(event: MessageEvent): ParentMessage | null {
  if (window.parent === window || event.source !== window.parent) return null
  const data = event.data
  if (data?.channel !== channel) return null
  if (data.type === 'connect') return data
  if (data.type === 'ask' && typeof data.text === 'string' && data.text.length > 0 && data.text.length <= 2000) {
    if (debugBridge && data.source === 'shortcut') {
      console.log('[快捷问题] 车队版收到 ask', event.origin, data)
    }
    if (debugBridge && data.speechText === data.text) {
      console.log('[语音识别] 车队版收到 ask', event.origin, data.speechText, data)
    }
    return data
  }
  return null
}
