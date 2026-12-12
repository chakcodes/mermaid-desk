type Action = 'open' | 'new' | 'save' | 'export' | 'copyImage' | 'title' | 'dirty' | 'ready'
interface Payload {
  name?: string
  format?: 'png' | 'svg' | 'mmd'
  data?: string
  saveAs?: boolean
  dirty?: boolean
}
interface Reply {
  id: string
  ok: boolean
  documentId?: number
  canceled?: boolean
  error?: string
  name?: string
  data?: string
}
declare global {
  interface Window {
    mermaidNative?: { postMessage(json: string): void; platform?: string | (() => string) }
    __mermaidReply: (reply: Reply) => void
  }
}
export const host = window.mermaidNative
export const desktop = host?.platform === 'desktop'
const pending = new Map<string, (reply: Reply) => void>()
window.__mermaidReply = (reply) => pending.get(reply.id)?.(reply)
window.addEventListener('mermaid-reply', (event) => {
  window.__mermaidReply(JSON.parse((event as CustomEvent).detail))
})
let serial = 0
let documentId = 0
export function bindDocument(reply: Pick<Reply, 'ok' | 'documentId'>) {
  if (desktop && reply.ok && reply.documentId !== undefined) documentId = reply.documentId
}
export function send(action: Action, payload: Payload = {}): Promise<Reply> {
  const id = String(++serial)
  return new Promise((resolve, reject) => {
    if (!host) return reject(Error('无法连接到客户端'))
    // Electron's picker can stay open indefinitely. Never ignore its eventual
    // reply after the main process has changed the active file.
    const timer = desktop
      ? undefined
      : setTimeout(() => {
          pending.delete(id)
          reject(Error('文件操作超时，请重试'))
        }, 300000)
    pending.set(id, (reply) => {
      clearTimeout(timer)
      pending.delete(id)
      bindDocument(reply)
      if (reply.ok || reply.canceled) resolve(reply)
      else reject(Error(reply.error || '文件操作失败'))
    })
    try {
      host.postMessage(
        JSON.stringify({ id, action, documentId: desktop ? documentId : undefined, ...payload })
      )
    } catch (error) {
      pending.delete(id)
      clearTimeout(timer)
      reject(error)
    }
  })
}
export function notify(action: 'dirty' | 'ready' | 'title', payload: Payload = {}) {
  if (desktop) host!.postMessage(JSON.stringify({ id: String(++serial), action, documentId, ...payload }))
}
export function download(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}
export function pickFile(): Promise<File | null> {
  return new Promise((resolve) => {
    const picker = document.createElement('input')
    picker.type = 'file'
    picker.accept = '.mmd,.mermaid,text/plain'
    picker.onchange = () => resolve(picker.files?.[0] || null)
    picker.oncancel = () => resolve(null)
    picker.click()
  })
}
export function pngBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1])
    reader.onerror = () => reject(Error('图片编码失败'))
    reader.readAsDataURL(blob)
  })
}
