import assert from 'node:assert/strict'
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { _electron } from 'playwright'

// Test the real main process, preload and editor in an empty profile. The only
// substituted OS services are dialogs and the clipboard. File I/O is real.
await mkdir('.cache', { recursive: true })
const tmp = await mkdtemp(path.resolve('.cache/desktop-test-'))
const paths = {
  userData: path.join(tmp, 'profile'),
  start: path.join(tmp, '启动文件.mermaid'),
  open: path.join(tmp, '流程图.mmd'),
  mmd: path.join(tmp, '另存.mmd'),
  svg: path.join(tmp, '导出.svg'),
  png: path.join(tmp, '导出.png')
}
const code = 'flowchart LR\n    A[离线打开] --> QUARTZ'
const packaged = process.env.PACKAGED_APP
const evidence = process.env.EVIDENCE_DIR
if (evidence) await mkdir(evidence, { recursive: true })
const requests = []
const errors = []
const report = {
  startedAt: new Date().toISOString(),
  result: 'incomplete',
  os: os.version(),
  release: os.release(),
  platform: process.platform,
  arch: process.arch,
  archiveSha256: process.env.ARCHIVE_SHA256,
  runId: process.env.GITHUB_RUN_ID,
  substitutes: ['file and confirmation dialogs', 'clipboard'],
  checks: [],
  requests,
  errors
}
function passed(message) {
  report.checks.push(message)
  console.log('✓', message)
}
async function capture(file) {
  if (evidence && page && !page.isClosed()) {
    await page.screenshot({ path: path.join(evidence, file + '.png'), timeout: 8000 })
  }
}
let app
let page

async function until(label, predicate) {
  const deadline = Date.now() + 12_000
  do {
    if (await predicate()) return
    await sleep(60)
  } while (Date.now() < deadline)
  throw Error('Timed out waiting for ' + label)
}

try {
  await writeFile(paths.start, 'flowchart LR\n    A[启动文件] --> B[已载入]')
  await writeFile(paths.open, code)
  const args = ['--user-data-dir=' + paths.userData, paths.start]
  app = await _electron.launch({
    executablePath: packaged ? path.resolve(packaged) : undefined,
    args: packaged ? args : ['.', ...args],
    offline: true,
    timeout: 40_000
  })
  app.context().on('request', (request) => {
    if (/^(https?|wss?):/.test(request.url())) requests.push(request.url())
  })
  report.runtime = await app.evaluate(({ app }) => ({
    name: app.getName(),
    version: app.getVersion(),
    platform: process.platform,
    arch: process.arch,
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    packaged: app.isPackaged
  }))
  console.log(report.os, report.release, report.runtime)
  if (packaged) assert.equal(report.runtime.packaged, true)
  if (process.env.EXPECT_PLATFORM) {
    assert.equal(report.runtime.platform, process.env.EXPECT_PLATFORM)
    assert.equal(report.runtime.arch, 'x64')
  }
  const profile = await app.evaluate(({ app, dialog, clipboard }, paths) => {
    const mock = (globalThis.desktopTest = { confirms: 0, answer: 0, saves: [], copied: 0 })
    dialog.showOpenDialog = async () => {
      await new Promise((resolve) => setTimeout(resolve, 100))
      return { canceled: false, filePaths: [paths.open] }
    }
    dialog.showSaveDialog = async (_parent, opts) => {
      const format = opts.filters[0].extensions[0]
      mock.saves.push(format)
      if (format === 'mmd') await new Promise((resolve) => setTimeout(resolve, 100))
      return { canceled: false, filePath: paths[format] }
    }
    dialog.showMessageBoxSync = () => {
      mock.confirms++
      return mock.answer
    }
    Object.defineProperty(clipboard, 'write', {
      value: async (items) => {
        const blob = await items[0].getType('image/png')
        if (blob.type === 'image/png') mock.copied = blob.size
      }
    })
    return app.getPath('userData')
  }, paths)
  assert.equal(path.resolve(profile), paths.userData, 'test must have an isolated profile')
  page = await app.firstWindow()
  page.setDefaultTimeout(15_000)
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error') console.error(msg.text())
  })
  await page.locator('#editor .monaco-editor').first().waitFor()
  const drawing = (label) => page.locator('#drawing svg').filter({ hasText: label }).first().waitFor()
  const click = (id) => page.locator('#' + id).click()
  const dirty = (yes) => page.waitForFunction((yes) => document.querySelector('#dirty').hidden === !yes, yes)
  const state = () => app.evaluate(() => globalThis.desktopTest)
  const menu = (label) =>
    app.evaluate(({ Menu }, label) => {
      const file = Menu.getApplicationMenu().items.find((item) => item.label === '文件')
      file.submenu.items.find((item) => item.label === label).click()
    }, label)
  const append = async (suffix) => {
    // Monaco overlays the text layer with a transparent input surface.
    const line = page.locator('#editor .monaco-editor .view-lines .view-line').nth(1)
    await line.waitFor()
    const box = await line.boundingBox()
    await page.mouse.click(box.x + 18, box.y + box.height / 2)
    await page.keyboard.press('End')
    await page.keyboard.type(suffix)
    await dirty(true)
  }
  await drawing('启动文件')
  assert.equal(await page.locator('#filename').innerText(), path.basename(paths.start))
  report.online = await page.evaluate(() => navigator.onLine)
  assert.equal(report.online, false)
  assert.deepEqual(await page.evaluate(() => [window.mermaidNative.platform, typeof window.require]), [
    'desktop',
    'undefined'
  ])
  await capture('launch')
  await click('save')
  await page
    .locator('#toast')
    .filter({ hasText: path.basename(paths.start) })
    .waitFor()
  passed('isolated offline launch, CLI document, Monaco and SVG')

  // Let a simulated slow picker outlive the old five-minute renderer timeout.
  // Compress only long renderer timers, leaving the native process and UI timers alone.
  await page.evaluate(() => {
    const timer = (window.originalTimer = window.setTimeout)
    window.setTimeout = (fn, ms, ...args) => timer(fn, ms >= 300_000 ? 1 : ms, ...args)
  })
  await click('open')
  await drawing('离线打开')
  assert.equal(await page.locator('#filename').innerText(), path.basename(paths.open))
  const stale = await page.evaluate(
    () =>
      new Promise((resolve) => {
        const id = 'old-document'
        const timeout = setTimeout(() => resolve(null), 5000)
        function receive(event) {
          const reply = JSON.parse(event.detail)
          if (reply.id !== id) return
          clearTimeout(timeout)
          window.removeEventListener('mermaid-reply', receive)
          resolve(reply)
        }
        window.addEventListener('mermaid-reply', receive)
        window.mermaidNative.postMessage(JSON.stringify({ id, action: 'save', documentId: 0, data: 'old' }))
      })
  )
  assert.ok(stale, 'stale save must return an explicit response')
  assert.equal(stale.ok, false)
  assert.match(stale.error, /文档已切换/)
  assert.equal(await readFile(paths.open, 'utf8'), code)
  await append('2')
  await drawing('QUARTZ2')
  await click('save')
  await dirty(false)
  assert.equal(await readFile(paths.open, 'utf8'), code + '2')
  assert.deepEqual((await state()).saves, [])
  await menu('另存为…')
  await page.waitForFunction(
    (name) => document.getElementById('filename').textContent === name,
    path.basename(paths.mmd)
  )
  await page.evaluate(() => {
    window.setTimeout = window.originalTimer
    delete window.originalTimer
  })
  assert.equal(await readFile(paths.mmd, 'utf8'), code + '2')
  await append('3')
  await drawing('QUARTZ23')
  await menu('保存')
  await dirty(false)
  assert.equal(await readFile(paths.mmd, 'utf8'), code + '23')
  assert.equal(await readFile(paths.open, 'utf8'), code + '2')
  await capture('edit')
  passed('delayed open and save-as, stale save rejected, edit, save and new file binding')

  for (const format of ['svg', 'png']) {
    await click('export')
    await click(format)
    await until('export ' + format, () =>
      readFile(paths[format]).then(
        (buf) => buf.length > 0,
        () => false
      )
    )
    await page
      .locator('#toast')
      .filter({ hasText: path.basename(paths[format]) })
      .waitFor()
  }
  const svg = await readFile(paths.svg, 'utf8')
  assert.match(svg, /<svg\b/)
  assert.match(svg, /QUARTZ23/)
  assert.doesNotMatch(svg, /cdnjs\.cloudflare\.com|@import\s+url\(https?:/i)
  const png = await readFile(paths.png)
  assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
  assert.ok(png.readUInt32BE(16) > 50 && png.readUInt32BE(20) > 10)
  report.png = await page.evaluate(async (data) => {
    const image = new Image()
    image.src = 'data:image/png;base64,' + data
    await image.decode()
    const { width, height } = image
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    ctx.drawImage(image, 0, 0)
    const pixels = new Uint32Array(ctx.getImageData(0, 0, width, height).data.buffer)
    return { width, height, colors: new Set(pixels).size }
  }, png.toString('base64'))
  assert.ok(report.png.colors > 10, 'expected a non-blank exported PNG')
  if (evidence) {
    for (const ext of ['mmd', 'svg', 'png']) {
      await copyFile(paths[ext], path.join(evidence, 'export.' + ext))
    }
  }
  assert.deepEqual((await state()).saves, ['mmd', 'svg', 'png'])
  await page.evaluate(() => {
    // A browser fallback must never touch the user's real clipboard either.
    Object.defineProperty(navigator, 'clipboard', { value: undefined })
  })
  await click('copyImage')
  await until('mock clipboard', async () => (await state()).copied > 50)
  passed('SVG, decoded PNG with varied pixels, PNG clipboard payload (mocked clipboard)')

  await append('4')
  await drawing('QUARTZ234')
  await click('new')
  await until('new cancellation dialog', async () => (await state()).confirms === 1)
  await dirty(true)
  await drawing('QUARTZ234')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
  await until('close cancellation dialog', async () => (await state()).confirms === 2)
  await drawing('QUARTZ234')
  await app.evaluate(() => {
    globalThis.desktopTest.answer = 1
  })
  await click('new')
  await dirty(false)
  await page.waitForFunction(() => !document.querySelector('#drawing svg'))
  assert.equal((await state()).confirms, 3)
  assert.equal(await readFile(paths.mmd, 'utf8'), code + '23')
  assert.deepEqual(requests, [])
  assert.deepEqual(errors, [])
  passed('canceled new/close, confirmed discard, no external page requests')
  report.result = 'passed'
} catch (error) {
  report.result = 'failed'
  report.failure = String(error)
  await capture('failure').catch(() => {})
  if (page && !page.isClosed()) {
    console.error(
      'Desktop status:',
      await page.evaluate(() =>
        ['filename', 'state', 'toast', 'problem'].map((id) => document.getElementById(id)?.textContent)
      )
    )
  }
  throw error
} finally {
  if (evidence) {
    report.finishedAt = new Date().toISOString()
    await writeFile(path.join(evidence, 'report.json'), JSON.stringify(report, null, 2) + '\n')
  }
  if (app) {
    await app
      .evaluate(({ dialog }) => {
        dialog.showMessageBoxSync = () => 1
      })
      .catch(() => {})
    await app.close()
  }
  await rm(tmp, { recursive: true, force: true, maxRetries: 3 })
}
