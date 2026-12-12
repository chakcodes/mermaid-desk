'use strict'

const electron = require('electron')
const { app, BrowserWindow, ClipboardItem, clipboard, dialog, ipcMain, Menu, protocol } = electron
const path = require('node:path')
const { DocumentFiles, formats, imageBytes, isDocument } = require('./files.cjs')
const { entry, install } = require('./protocol.cjs')
const menuTemplate = require('./menu.cjs')

const mac = process.platform === 'darwin'
const appName = 'Mermaid Desk'
app.setName(appName)
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'mermaid',
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true }
  }
])

let window
let files
let documentId = 0
let displayName
let ready = false
let busy = false
let started = false
const pending = []

const dialogs = {
  async open() {
    const { canceled, filePaths } = await dialog.showOpenDialog(window, {
      title: '打开 Mermaid 文档',
      properties: ['openFile'],
      filters: [{ name: 'Mermaid', extensions: formats.mmd }]
    })
    return canceled ? null : filePaths[0]
  },
  async save(defaultPath, extensions) {
    const { canceled, filePath } = await dialog.showSaveDialog(window, {
      title: extensions === formats.mmd ? '保存 Mermaid 文档' : '导出图片',
      defaultPath,
      filters: [{ name: extensions[0].toUpperCase(), extensions }]
    })
    return canceled ? null : filePath
  },
  discard: () => confirm('当前文档有未保存的更改。', '取消后可先保存文档。', '放弃更改'),
  overwrite: (name) =>
    confirm('“' + name + '”已存在或已被其他程序更改。', '继续保存会替换该文件。', '仍然保存')
}

function confirm(message, detail, action) {
  return (
    dialog.showMessageBoxSync(window, {
      type: 'warning',
      message,
      detail,
      buttons: ['取消', action],
      cancelId: 0,
      defaultId: 0
    }) === 1
  )
}

function updateTitle(name) {
  if (name !== undefined) displayName = name
  const filename = files.file ? path.basename(files.file) : displayName || '未命名'
  window.setTitle((files.dirty && !mac ? '* ' : '') + filename + ' — ' + appName)
  if (mac) {
    window.setRepresentedFilename(files.file || '')
    window.setDocumentEdited(files.dirty)
  }
}

async function perform(msg, requestedFile) {
  if (busy) return { ok: false, canceled: true }
  busy = true
  try {
    let reply
    switch (msg.action) {
      case 'new':
        reply = files.reset()
        break
      case 'open':
        reply = await files.open(requestedFile)
        break
      case 'save':
        // A stale renderer must never save its contents to a newly bound file.
        if (msg.documentId !== documentId) throw new Error('当前文档已切换，请核对文件后再保存。')
        reply = await files.save(msg)
        break
      case 'export':
        return await files.export(msg)
      case 'copyImage': {
        const bytes = imageBytes('png', msg.data)
        const png = new Blob([bytes], { type: 'image/png' })
        await clipboard.write([new ClipboardItem({ 'image/png': png })])
        return { ok: true }
      }
      default:
        throw new Error('不支持此操作。')
    }
    if (reply.ok) {
      reply.documentId = ++documentId
      updateTitle(reply.name || '')
    }
    return reply
  } finally {
    busy = false
    if (pending.length) setImmediate(flush)
  }
}

function errorMessage(error) {
  if (error.code === 'EACCES' || error.code === 'EPERM') return '没有文件读写权限，请选择其他位置。'
  if (error.code === 'ENOENT') return '文件或目录不存在。'
  if (error.code === 'ENOSPC') return '磁盘空间不足。'
  if (error instanceof TypeError) return '无法读取内容，请检查文件是否为 UTF-8 文本。'
  return error.message || '文件操作失败。'
}

// Only the local document in our top-level window may request file dialogs or writes.
ipcMain.handle('editor:request', async (event, json) => {
  const frame = event.senderFrame
  if (!window || !frame || frame !== window.webContents.mainFrame || frame.url.split('#')[0] !== entry)
    return { ok: false }
  let id
  try {
    const msg = JSON.parse(json)
    id = msg.id
    switch (msg.action) {
      case 'ready':
        ready = true
        setImmediate(flush)
        break
      case 'dirty':
        if (msg.documentId !== documentId) break
        files.dirty = msg.dirty === true
        updateTitle()
        break
      case 'title':
        if (msg.documentId !== documentId) break
        updateTitle(typeof msg.name === 'string' ? msg.name : '')
        break
      default:
        return { id, ...(await perform(msg)) }
    }
    return { id, ok: true }
  } catch (error) {
    return { id, ok: false, error: errorMessage(error) }
  }
})

// File paths enter through OS events or a native picker, never through renderer data.
function enqueue(command) {
  if (command) pending.push(command)
  if (!started) return
  if (!window) createWindow()
  if (window.isMinimized()) window.restore()
  window.focus()
  void flush()
}

async function flush() {
  if (!ready || !pending.length || busy) return
  const { action, file } = pending.shift()
  if (file) {
    try {
      const reply = await perform({ action: 'open' }, file)
      if (reply.ok) window.webContents.send('editor:command', { action: 'opened', ...reply })
    } catch (error) {
      dialog.showErrorBox('打开文档失败', errorMessage(error))
    }
  } else {
    window.webContents.send('editor:command', { action })
    if (pending.length) setImmediate(flush)
  }
}

function createWindow() {
  files = new DocumentFiles(dialogs)
  documentId = 0
  displayName = ''
  ready = false
  window = new BrowserWindow({
    title: appName,
    width: 1320,
    height: 850,
    minWidth: 680,
    minHeight: 480,
    backgroundColor: '#f8f9fb',
    icon: path.join(__dirname, '../assets/icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false
    }
  })
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-frame-navigate', (event) => event.preventDefault())
  window.on('page-title-updated', (event) => event.preventDefault())
  window.on('close', (event) => {
    if (busy || !files.canDiscard()) event.preventDefault()
  })
  window.on('closed', () => {
    window = null
    ready = false
  })
  window.loadURL(entry).catch((error) => dialog.showErrorBox('无法启动编辑器', error.message))
}

const argvFile = process.argv
  .slice(process.defaultApp ? 2 : 1)
  .find((arg) => !arg.startsWith('-') && isDocument(arg))
const file = argvFile ? path.resolve(argvFile) : null

if (!app.requestSingleInstanceLock({ file })) {
  app.quit()
} else {
  if (file) enqueue({ file })
  app.on('open-file', (event, file) => {
    event.preventDefault()
    if (isDocument(file)) enqueue({ file })
  })
  app.on('second-instance', (_event, _argv, _cwd, data) => {
    const file = data?.file
    enqueue(typeof file === 'string' && path.isAbsolute(file) && isDocument(file) ? { file } : null)
  })
  app.whenReady().then(() => {
    install(electron)
    Menu.setApplicationMenu(Menu.buildFromTemplate(menuTemplate(mac, (action) => enqueue({ action }))))
    started = true
    createWindow()
    app.on('activate', () => {
      if (!window) createWindow()
    })
  })
  app.on('window-all-closed', () => {
    if (!mac) app.quit()
  })
}
