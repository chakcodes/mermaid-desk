import {
  createIcons,
  FilePlus2,
  FolderOpen,
  Save,
  ChevronDown,
  History,
  Moon,
  Sun,
  Download,
  CodeXml,
  LayoutGrid,
  Undo2,
  Redo2,
  Copy,
  PanelsTopLeft,
  Palette,
  Grid3x3,
  ImagePlus,
  Maximize,
  Minimize,
  Minus,
  Plus,
  Scan,
  SaveAll,
  Link,
  Info,
  FileImage,
  Image,
  FileCode2,
  X
} from 'lucide'
import { getSampleDiagrams } from '../vendor/live/mermaid'
import { version } from 'mermaid/package.json'
import { version as appVersion } from '../package.json'
import { createEditor } from './editor'
import { host, desktop, send, notify, pickFile, download, pngBase64, bindDocument } from './native'
import { LocalHistory, browserDraftKey, starter, readLink, sampleNames } from './documents'
import { DiagramSizeError, draw, schemes, svgText, pngBlob, type Picture } from './diagram'
import { viewport, setupSplitter } from './viewport'
import '@fortawesome/fontawesome-free/css/all.css'
import './style.css'

const el = (id: string) => document.getElementById(id)!
const show = (id: string, visible: boolean) => {
  el(id).hidden = !visible
}
const label = (id: string, text: string) => {
  el(id).textContent = text
}
const modal = el('modal') as HTMLDialogElement
const content = el('content')
const mobile = matchMedia('(max-width:740px)')
const touch = !!(host && !desktop) || (!desktop && (mobile.matches || matchMedia('(pointer:coarse)').matches))
const local = new LocalHistory(
  {
    getItem: (key) => localStorage.getItem(key),
    setItem: (key, value) => localStorage.setItem(key, value),
    removeItem: (key) => localStorage.removeItem(key),
    keys: host ? undefined : () => Object.keys(localStorage)
  },
  host ? undefined : browserDraftKey()
)
const recovered = local.draft()
let name = recovered?.name || '产品发布流程.mmd'
let code = recovered?.code ?? starter
let saved: string | null = recovered ? null : code
let documentVersion = 0
let dark = matchMedia('(prefers-color-scheme:dark)').matches
let theme = 'default'
try {
  dark = (localStorage.mode || (dark ? 'dark' : 'light')) === 'dark'
  if (schemes.some((s) => s[0] === localStorage.scheme)) theme = localStorage.scheme
} catch {}
document.documentElement.classList.toggle('dark', dark)
createIcons({
  icons: {
    FilePlus2,
    FolderOpen,
    Save,
    ChevronDown,
    History,
    Moon,
    Sun,
    Download,
    CodeXml,
    LayoutGrid,
    Undo2,
    Redo2,
    Copy,
    PanelsTopLeft,
    Palette,
    Grid3x3,
    ImagePlus,
    Maximize,
    Minimize,
    Minus,
    Plus,
    Scan,
    SaveAll,
    Link,
    Info,
    FileImage,
    Image,
    FileCode2,
    X
  }
})
label('engine', 'Mermaid ' + version)
let toastTimer = 0
function toast(message: string) {
  label('toast', message)
  show('toast', true)
  clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => show('toast', false), 3000)
}
function run(fn: () => unknown) {
  Promise.resolve()
    .then(fn)
    .catch((error) => {
      toast(error.message || String(error))
      console.warn(error)
    })
}

const editor = createEditor(
  el('editor'),
  code,
  (value) => {
    code = value
    sync()
    schedule(200)
    clearTimeout(persistTimer)
    persistTimer = window.setTimeout(persist, 350)
  },
  touch,
  dark
)
const canvas = viewport()
setupSplitter()
let persistTimer = 0,
  lastHistory = 0
let picture: Picture | null = null
let rendering = false,
  dirtyRender = false,
  resetView = true
let revision = 0,
  timer = 0
function snapshot() {
  return { code, name, timestamp: Date.now() }
}
function remember() {
  try {
    local.remember(snapshot())
    lastHistory = Date.now()
  } catch {
    toast('本地历史空间不足，请保存为文件')
  }
}
function persist() {
  clearTimeout(persistTimer)
  try {
    local.writeDraft(code === saved ? null : snapshot())
    label('draft', code === saved ? '' : '草稿已存于本机')
    if (code !== saved && Date.now() - lastHistory > 60000) remember()
  } catch {
    label('draft', '草稿未保存，请保存文件')
  }
}
function sync(force = false) {
  // A subsequent edit invalidates the download that was waiting for confirmation.
  show('confirmDownload', false)
  el('confirmDownload').onclick = null
  const dirty = code !== saved
  const renamed = el('filename').textContent !== name
  const changed = el('dirty').hidden === dirty
  label('filename', name)
  el('filename').title = name
  show('dirty', dirty)
  label('counts', code.split('\n').length + ' 行  ·  ' + code.length + ' 字符')
  label('draft', dirty ? '未保存更改' : '')
  if (force || changed) notify('dirty', { dirty })
  if (force || renamed) notify('title', { name })
  document.title = name + ' — Mermaid Desk'
}
function status(text: string, cls = '') {
  label('state', text)
  el('state').className = cls
}
function clearError() {
  if (el('error').hidden) return
  show('error', false)
  show('stale', false)
  editor.setError(null)
}
function schedule(delay = 0) {
  revision++
  clearTimeout(timer)
  dirtyRender = false
  // Keep the last diagnostic in place during edits. Hiding it on every key
  // resizes Monaco twice when the next render still has a syntax error.
  if (el('error').hidden) status('正在渲染', 'pending')
  timer = window.setTimeout(() => {
    dirtyRender = true
    void refresh()
  }, delay)
}
async function refresh() {
  if (rendering || !dirtyRender) return
  dirtyRender = false
  const requested = revision
  if (!code.trim()) {
    clearError()
    picture = null
    el('drawing').replaceChildren()
    label('empty', '输入 Mermaid 代码，或从示例库开始')
    show('empty', true)
    label('kind', '')
    status('等待输入', 'pending')
    return
  }
  rendering = true
  try {
    const next = await draw(code, theme, dark)
    if (requested !== revision) return
    clearError()
    picture = next
    const paper = next.background !== '#ffffff' ? 'dark' : 'light'
    el('canvas').dataset.paper = paper
    canvas.show(next, resetView)
    resetView = false
    label('kind', next.type)
    show('empty', false)
    status('渲染成功')
  } catch (reason) {
    if (requested !== revision) return
    const text = (reason instanceof Error ? reason.message : String(reason)).slice(0, 1200)
    const tooLarge = reason instanceof DiagramSizeError
    const line = Number(text.match(/line\s+(\d+)/i)?.[1]) || 1
    editor.setError(tooLarge ? null : line, text)
    status(tooLarge ? '图表过大' : '语法错误', 'bad')
    show('error', true)
    label('problem', tooLarge ? '图表超过渲染上限，仍可保存源码' : '请检查第 ' + line + ' 行附近的代码')
    label('detail', text)
    label('stale', tooLarge ? '图表过大，保留上次预览' : '代码有误，保留上次预览')
    show('stale', !!picture)
    show('empty', !picture)
    label('empty', tooLarge ? '请缩短或拆分图表后再预览' : '修正代码后将自动预览')
  } finally {
    rendering = false
    if (dirtyRender) void refresh()
  }
}
function currentPicture() {
  if (!picture || el('state').className) throw Error('请在图表渲染成功后再导出')
  return picture
}
function mobilePane(preview: boolean) {
  document.body.classList.toggle('viewing', preview)
  el('phoneView').classList.toggle('active', preview)
  el('phoneCode').classList.toggle('active', !preview)
  editor.layout()
}
function load(filename: string, source: string, edited = false) {
  documentVersion++
  if (code !== saved) remember()
  clearError()
  code = source
  name = filename
  saved = edited ? null : source
  editor.setValue(code)
  picture = null
  el('drawing').replaceChildren()
  resetView = true
  sync(true)
  persist()
  schedule()
  if (modal.open) modal.close()
  document.body.classList.remove('expanded')
  mobilePane(false)
  if (!touch) editor.focus()
}
function confirmReplace() {
  return code === saved || window.confirm('当前文档有未保存的更改，继续替换？')
}
async function fresh(filename = '未命名.mmd', source = '', edited = false) {
  if (desktop ? !(await send('new')).ok : !confirmReplace()) return
  load(filename, source, edited)
}
async function openFile() {
  if (host) {
    const reply = await send('open')
    if (reply.ok && (desktop || confirmReplace())) load(reply.name!, reply.data!)
  } else {
    const file = await pickFile()
    if (file) await importFile(file)
  }
}
async function importFile(file: File) {
  if (file.size > 16 * 1024 * 1024 || !/\.(mermaid|mmd|txt)$/i.test(file.name))
    throw Error('请打开 16 MB 以内的 Mermaid 文本文件')
  const source = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
  await fresh(file.name, source)
}
function markSaved(chosen: string, data: string) {
  name = chosen
  saved = data
  sync(true)
  persist()
  try {
    local.remember({ code: data, name: chosen, timestamp: Date.now() })
  } catch {
    toast('文档已保存，历史记录空间不足')
    return
  }
  if (code === saved) label('draft', host ? '已保存到文件' : '已确认下载')
  toast('已保存 ' + chosen)
}
async function save(saveAs = false, copy = false) {
  const data = code
  const file = name.replace(/\.(mermaid|mmd|txt)$/i, '') + '.mmd'
  const version = documentVersion
  if (!host) {
    download(file, new Blob([data], { type: 'text/plain;charset=utf-8' }))
    // Anchor downloads have no success callback, including when the browser cancels them.
    if (!copy && code !== saved) {
      persist()
      show('confirmDownload', true)
      el('confirmDownload').onclick = () => {
        if (version === documentVersion && data === code) markSaved(file, data)
      }
    }
    toast('已请求下载 ' + file + '，请检查浏览器下载记录')
    return
  }
  const reply = await send(copy && desktop ? 'export' : 'save', { format: 'mmd', saveAs, name: file, data })
  if (!reply.ok) return
  const chosen = reply.name || file
  if (!copy && version === documentVersion) markSaved(chosen, data)
  else toast('已保存 ' + chosen)
}
async function exportPicture(format: 'png' | 'svg', copy = false) {
  const pic = currentPicture()
  let file = name.replace(/\.(mermaid|mmd|txt)$/i, '') + '.' + format
  const svg = format === 'svg' ? svgText(pic) : ''
  const blob = svg ? new Blob([svg], { type: 'image/svg+xml' }) : await pngBlob(pic)
  if (host) {
    const reply = await send(copy ? 'copyImage' : 'export', {
      format,
      name: file,
      data: svg || (await pngBase64(blob))
    })
    if (!reply.ok) return
    file = reply.name || file
  } else if (copy) {
    if (!navigator.clipboard?.write) throw Error('此浏览器不支持复制图片，请导出 PNG')
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
  } else download(file, blob)
  toast(copy ? '图片已复制' : (host ? '已导出 ' : '已请求下载 ') + file)
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', cls = '') {
  const node = document.createElement(tag)
  node.textContent = text
  node.className = cls
  return node
}
function dialog(title: string) {
  modal.querySelector('h3')!.textContent = title
  content.replaceChildren()
  if (!modal.open) modal.showModal()
}
function tile(title: string, detail: string, action: () => unknown) {
  const btn = element('button', title, 'tile')
  btn.append(element('small', detail))
  btn.onclick = () => run(action)
  return btn
}
function samples() {
  dialog('示例库')
  const input = element('input')
  input.placeholder = '搜索图表类型或示例'
  const list = element('div', '', 'list')
  const all = Object.entries(getSampleDiagrams())
  const cards = [tile('产品发布流程', '中文示例', () => fresh('产品发布流程.mmd', starter))]
  const extras: HTMLButtonElement[] = []
  for (const [key, examples] of all) {
    const title = sampleNames[key] || key
    examples.forEach((example, i) => {
      const btn = tile(i ? example.title : title, i ? title : key, () => fresh(title + '.mmd', example.code))
      if (i) extras.push(btn)
      else cards.push(btn)
    })
  }
  cards.push(...extras)
  list.append(...cards)
  input.oninput = () =>
    cards.forEach(
      (b) => (b.hidden = !b.textContent?.toLowerCase().includes(input.value.trim().toLowerCase()))
    )
  content.append(input, list)
  if (!touch) input.focus()
}
function history() {
  dialog('本地历史')
  const drafts = local.otherDrafts()
  if (drafts.length) {
    const rows = element('div', '', 'rows')
    for (const { key, doc } of drafts) {
      const row = element('div', '', 'draft-row')
      const restore = tile(
        doc.name,
        new Date(doc.timestamp).toLocaleString() + ' · ' + doc.code.split('\n').length + ' 行',
        () => fresh(doc.name, doc.code, true)
      )
      const remove = element('button', '删除')
      remove.onclick = () => {
        if (!confirm('删除这份恢复草稿？其他标签页可能仍在编辑它。')) return
        if (!local.removeDraft(key, doc)) {
          alert('草稿已更新或已删除，请重新查看。')
        }
        history()
      }
      row.append(restore, remove)
      rows.append(row)
    }
    content.append(element('p', '其他标签页和上次会话的草稿。点击可恢复为独立副本。'), rows)
  }
  const entries = local.list()
  const list = element('div', '', 'rows')
  for (const entry of entries) {
    list.append(
      tile(
        entry.name,
        new Date(entry.timestamp).toLocaleString() + ' · ' + entry.code.split('\n').length + ' 行',
        () => fresh(entry.name, entry.code, true)
      )
    )
  }
  const saveNow = element('button', '保存当前快照', 'primary')
  saveNow.onclick = () => {
    remember()
    history()
  }
  content.append(
    element(
      'p',
      entries.length
        ? '选择快照可恢复为独立草稿，原文件保持不变。'
        : '暂无快照。保存文档或编辑时会自动记录，最多保留 30 份。'
    ),
    list,
    saveNow
  )
  if (entries.length) {
    const clear = element('button', '清空历史')
    clear.onclick = () => {
      if (confirm('确定清空本机保存的历史快照？')) {
        local.clear()
        history()
      }
    }
    content.append(clear)
  }
}
function importLink() {
  dialog('导入分享链接')
  const input = element('textarea')
  input.rows = 4
  input.placeholder = 'https://mermaid.live/edit#pako:…'
  const go = element('button', '导入代码', 'primary')
  const error = element('p')
  go.onclick = () => {
    try {
      const source = readLink(input.value)
      run(() => fresh('分享图表.mmd', source, true))
    } catch {
      error.textContent = '无法识别链接。请粘贴完整的 pako 或 base64 链接。'
    }
  }
  content.append(element('p', '只在本机解码图表源码，忽略链接中的外部配置。'), input, error, go)
  input.focus()
}
async function about() {
  dialog('Mermaid Desk  ' + appVersion)
  content.append(
    element(
      'p',
      '基于 Mermaid Live Editor · Mermaid ' +
        version +
        '。文档和历史记录保存在本机。图表主题是本机预览偏好，需要随文档携带的配置可写入 Mermaid 文件头。'
    )
  )
  const inline = document.querySelector<HTMLTemplateElement>('#notices')
  content.append(
    element('div', inline?.content.textContent || (await (await fetch('notices.txt')).text()), 'license')
  )
}
function themeMenu() {
  const menu = el('themeMenu')
  menu.replaceChildren()
  for (const [id, title, color] of schemes) {
    if (theme === id) label('themeName', title)
    const btn = element('button', title, id === theme ? 'active' : '')
    const swatch = element('span', '', 'swatch')
    swatch.style.backgroundColor = color
    btn.prepend(swatch)
    btn.onclick = () => {
      theme = id
      try {
        localStorage.scheme = theme
      } catch {}
      themeMenu()
      schedule()
    }
    menu.append(btn)
  }
}
function mode() {
  dark = !dark
  try {
    localStorage.mode = dark ? 'dark' : 'light'
  } catch {}
  document.documentElement.classList.toggle('dark', dark)
  editor.setDark(dark)
  schedule()
}
function expand() {
  document.body.classList.toggle('expanded')
  requestAnimationFrame(() => {
    editor.layout()
    canvas.fit()
  })
}
function closePop() {
  document.querySelectorAll<HTMLElement>('.pop').forEach((p) => (p.hidden = true))
  document.querySelectorAll('[data-menu]').forEach((b) => b.setAttribute('aria-expanded', 'false'))
}
document.addEventListener('click', (event) => {
  const btn = (event.target as Element).closest<HTMLElement>('[data-menu]')
  const pop = btn?.dataset.menu ? el(btn.dataset.menu) : null
  const closed = pop?.hidden
  closePop()
  if (btn && pop && closed) {
    pop.hidden = false
    btn.setAttribute('aria-expanded', 'true')
    const rect = btn.getBoundingClientRect()
    const below = innerHeight - rect.bottom - 15
    const above = rect.top - 15
    pop.style.maxHeight = ''
    const upward = pop.offsetHeight > below && above > below
    pop.style.maxHeight = Math.max(0, upward ? above : below) + 'px'
    pop.style.left = Math.max(8, Math.min(innerWidth - 8, rect.right) - pop.offsetWidth) + 'px'
    pop.style.top = (upward ? rect.top - 7 - pop.offsetHeight : rect.bottom + 7) + 'px'
    pop.scrollTop = 0
  }
})
window.addEventListener('resize', closePop)
mobile.addEventListener('change', () => {
  document.body.classList.remove('expanded')
  mobilePane(false)
})
const actions: Record<string, () => unknown> = {
  new: () => fresh(),
  open: openFile,
  save: () => save(),
  saveAs: () => save(true),
  mmd: () => save(true, true),
  svg: () => exportPicture('svg'),
  png: () => exportPicture('png'),
  copyImage: () => exportPicture('png', true),
  undo: () => editor.undo(),
  redo: () => editor.redo(),
  copyCode: async () => {
    try {
      await navigator.clipboard.writeText(code)
    } catch {
      const input = element('textarea')
      input.value = code
      document.body.append(input)
      input.select()
      const ok = document.execCommand('copy')
      input.remove()
      if (!ok) throw Error('无法复制，请在编辑器中选择代码')
    }
    toast('代码已复制')
  },
  expand,
  mode,
  history,
  samples,
  linkImport: importLink,
  about,
  dots: () => el('dots').setAttribute('aria-pressed', String(el('canvas').classList.toggle('grid'))),
  dismiss: () => modal.close(),
  phoneView: () => mobilePane(true),
  phoneCode: () => mobilePane(false),
  phoneHistory: history,
  phoneMode: mode
}
for (const [key, fn] of Object.entries(actions)) el(key).onclick = () => run(fn)
window.addEventListener('mermaid-command', (event) => {
  const command = JSON.parse((event as CustomEvent).detail)
  if (command.action === 'opened') {
    bindDocument(command)
    load(command.name, command.data)
  } else if (Object.hasOwn(actions, command.action)) run(actions[command.action])
})
document.addEventListener('keydown', (ev) => {
  if (modal.open) return
  if (ev.key === 'Escape') {
    if (document.querySelector('.pop:not([hidden])')) closePop()
    else if (document.body.classList.contains('expanded')) expand()
  }
  if (desktop || !(ev.metaKey || ev.ctrlKey) || ev.altKey) return
  const action = ({ s: ev.shiftKey ? 'saveAs' : 'save', n: 'new', o: 'open' } as Record<string, string>)[
    ev.key.toLowerCase()
  ]
  if (action) {
    ev.preventDefault()
    run(actions[action])
  }
})
window.addEventListener('dragover', (ev) => {
  if (ev.dataTransfer?.types.includes('Files')) ev.preventDefault()
})
window.addEventListener(
  'drop',
  (ev) => {
    const file = ev.dataTransfer?.files[0]
    if (file) {
      ev.preventDefault()
      run(() => importFile(file))
    }
  },
  true
)
window.addEventListener('pagehide', () => {
  // A normal desktop close already ran the native discard prompt. A crash
  // has no pagehide event and leaves the most recent recovery draft intact.
  if (desktop) {
    clearTimeout(persistTimer)
    try {
      local.writeDraft(null)
    } catch {}
  } else persist()
})
document.addEventListener('visibilitychange', () => {
  if (document.hidden) persist()
})
themeMenu()
sync(true)
schedule()
notify('ready')
if (recovered) toast('已恢复本机草稿，请另存为文件')
else if (local.otherDrafts().length) toast('在「本地历史」中可以恢复其他草稿')
