'use strict'

const { contextBridge, ipcRenderer } = require('electron')

// Only JSON strings cross the isolated-world boundary, never IPC or Node handles.
contextBridge.exposeInMainWorld('mermaidNative', {
  platform: 'desktop',
  postMessage(json) {
    if (typeof json !== 'string') return
    ipcRenderer
      .invoke('editor:request', json)
      .catch(() => ({ id: JSON.parse(json).id, ok: false, error: '无法连接到客户端，请重试。' }))
      .then((reply) => {
        window.dispatchEvent(new CustomEvent('mermaid-reply', { detail: JSON.stringify(reply) }))
      })
  }
})
ipcRenderer.on('editor:command', (_event, command) => {
  // Monaco and CodeMirror own their undo stacks. Other inputs use Chromium's.
  if (
    (command.action === 'undo' || command.action === 'redo') &&
    document.activeElement?.matches('input, textarea, [contenteditable="true"]') &&
    !document.activeElement.closest('.monaco-editor, .cm-editor')
  ) {
    document.execCommand(command.action)
    return
  }
  window.dispatchEvent(new CustomEvent('mermaid-command', { detail: JSON.stringify(command) }))
})
