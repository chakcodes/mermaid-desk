import { chromium } from 'playwright'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { mkdir, readFile } from 'node:fs/promises'
import { deflateSync } from 'node:zlib'
import assert from 'node:assert/strict'

const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL ?? 'chrome' })
const entry = pathToFileURL(resolve('release/Mermaid Desk.html')).href
const errors = [],
  net = []
const prepare = async (page) => {
  page.setDefaultTimeout(10000)
  page.on('pageerror', (e) => {
    errors.push(e.message)
    console.error(e.message)
  })
  page.on('request', (r) => {
    if (/^(?:wss?|https?):/i.test(r.url())) net.push(r.url().slice(0, 120))
  })
  page.on('dialog', (d) => d.accept())
  await page.goto(entry)
  await page.locator('#drawing svg').first().waitFor({ state: 'attached' })
  assert.equal(await page.evaluate(() => navigator.onLine), false)
}
const ok = (p) => p.waitForFunction(() => document.getElementById('state').textContent === '渲染成功')
const change = async (p, code, mobile = false) => {
  await p
    .locator(mobile ? '.cm-content' : '#editor .view-line')
    .first()
    .click()
  await p.keyboard.press('ControlOrMeta+a')
  await p.keyboard.insertText(code)
}
const log = async (p) =>
  console.log(
    await p.evaluate(() =>
      [...document.querySelectorAll('#state,#detail,#toast,#filename')].map((el) =>
        el.textContent?.slice(0, 150)
      )
    )
  )
let active
try {
  await mkdir('artifacts', { recursive: true })
  const p = (active = await browser.newPage({
    offline: true,
    viewport: { width: 1320, height: 830 },
    colorScheme: 'light'
  }))
  await prepare(p)
  assert.match(await p.locator('#drawing').textContent(), /正式上线/)
  await p.screenshot({ path: 'artifacts/desktop.png' })
  await p.click('#mode')
  await ok(p)
  assert.ok(await p.locator('html.dark').count())
  await p.screenshot({ path: 'artifacts/dark.png' })
  await p.click('#mode')
  await ok(p)
  await p.click('#palette')
  await p.locator('#themeMenu button').nth(1).click()
  await ok(p)
  const percent = await p.locator('#percent').innerText()
  await p.click('#plus')
  assert.notEqual(await p.locator('#percent').innerText(), percent)
  await p.click('#fit')
  assert.equal(await p.locator('#percent').innerText(), percent)
  await p.click('#expand')
  assert.equal(await p.locator('#source').isVisible(), false)
  await p.keyboard.press('Escape')
  assert.equal(await p.locator('#source').isVisible(), true)
  console.log('✓ Offline first start with empty profile, theme, zoom, fit, full preview')
  const valid = 'sequenceDiagram\n    Alice->>Bob: 你好，离线测试'
  await change(p, valid)
  await p.locator('#drawing').getByText('你好，离线测试').first().waitFor()
  await change(p, 'flowchart TD\n A --> B[')
  await p.waitForSelector('#state.bad')
  assert.ok(await p.isVisible('#error'))
  assert.ok(await p.isVisible('#stale'))
  await p.click('#export')
  await p.click('#png')
  await p.locator('#toast').filter({ hasText: '渲染成功后' }).waitFor()
  await change(p, valid)
  await ok(p)
  await p.waitForFunction(() =>
    localStorage.getItem(sessionStorage.getItem('mermaid-draft-key'))?.includes('你好，离线测试')
  )
  await p.reload()
  await ok(p)
  assert.ok(await p.isVisible('#dirty'))
  assert.match(await p.locator('#drawing').textContent(), /你好，离线测试/)
  await p.click('#history')
  await p.getByText('保存当前快照').click()
  assert.ok(await p.locator('#content .rows button').count())
  await p.click('#dismiss')
  console.log('✓ Stale preview cannot be exported, error correction, crash draft and history')
  for (const format of ['png', 'svg', 'mmd']) {
    const downloaded = p.waitForEvent('download')
    await p.click('#export')
    await p.click('#' + format)
    const download = await downloaded
    const data = await readFile(await download.path())
    assert.ok(download.suggestedFilename().endsWith('.' + format))
    if (format === 'png') {
      assert.equal(data.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
      const colors = await p.evaluate(async (b64) => {
        const img = new Image()
        img.src = 'data:image/png;base64,' + b64
        await img.decode()
        const canvas = document.createElement('canvas')
        canvas.width = img.width
        canvas.height = img.height
        const ctx = canvas.getContext('2d')
        ctx.drawImage(img, 0, 0)
        return new Set(new Uint32Array(ctx.getImageData(0, 0, img.width, img.height).data.buffer)).size
      }, data.toString('base64'))
      assert.ok(colors > 10, 'PNG must contain a nonblank diagram')
    }
    if (format === 'mmd') assert.equal(data.toString(), valid)
    if (format === 'svg') {
      assert.match(data.toString(), /你好，离线测试/)
      assert.doesNotMatch(data.toString(), /cdnjs|<script|@import|(?:href|src)="https?:/i)
      assert.equal(
        await p.evaluate(
          (data) =>
            new DOMParser().parseFromString(data, 'image/svg+xml').querySelector('parsererror')
              ?.textContent ?? null,
          data.toString()
        ),
        null
      )
    }
  }
  await p.click('#document')
  await p.click('#linkImport')
  const code = 'flowchart LR\n  C[本地链接]-->D'
  await p.fill(
    '#content textarea',
    'https://mermaid.live/edit#pako:' + deflateSync(JSON.stringify({ code })).toString('base64url')
  )
  await p.getByText('导入代码', { exact: true }).click()
  await ok(p)
  assert.match(await p.locator('#drawing').textContent(), /本地链接/)
  console.log('✓ Offline SVG, PNG, MMD downloads and local link import')
  await p.click('#samples')
  const count = await p.locator('#content .tile').count()
  const failures = []
  for (let i = 0; i < count; i++) {
    if (i > 0) await p.click('#samples')
    const sample = p.locator('#content .tile').nth(i)
    const text = await sample.textContent()
    await sample.click()
    await p.locator('#modal').waitFor({ state: 'hidden' })
    await p.waitForFunction(() => !document.getElementById('state').classList.contains('pending'))
    if (!(await p.locator('#drawing svg').count()))
      failures.push([i, text, (await p.locator('#detail').innerText()).slice(0, 130)])
  }
  console.log('Offline examples:', count - failures.length, '/', count, failures)
  await p.close()
  const mobile = (active = await browser.newPage({
    offline: true,
    isMobile: true,
    hasTouch: true,
    viewport: { width: 390, height: 844 },
    colorScheme: 'light'
  }))
  await mobile.addInitScript(() => {
    window.calls = []
    window.mermaidNative = {
      platform: () => 'harmony',
      postMessage(json) {
        const req = JSON.parse(json)
        window.calls.push(req)
        const reply =
          req.action === 'open'
            ? { name: '触屏示例.mmd', data: 'graph TD\n A[触屏打开]-->B' }
            : { name: req.name }
        setTimeout(() => window.__mermaidReply({ ok: true, id: req.id, ...reply }), 10)
      }
    }
  })
  await prepare(mobile)
  await mobile.locator('.cm-content').waitFor()
  await mobile.click('#open')
  await ok(mobile)
  await mobile.waitForFunction(() => document.getElementById('drawing').textContent.includes('触屏打开'))
  await change(mobile, valid, true)
  await ok(mobile)
  await mobile.screenshot({ path: 'artifacts/phone-code.png' })
  await mobile.click('#phoneView')
  await mobile.locator('#drawing').getByText('你好，离线测试').first().waitFor()
  await mobile.screenshot({ path: 'artifacts/phone-preview.png' })
  await mobile.click('#save')
  await mobile.waitForFunction(() => document.getElementById('dirty').hidden)
  await mobile.click('#export')
  await mobile.click('#png')
  await mobile.waitForFunction(() => window.calls.some((req) => req.action === 'export'))
  const calls = await mobile.evaluate(() => window.calls)
  assert.equal(calls.find((req) => req.action === 'save').data, valid)
  assert.match(calls.find((req) => req.action === 'export').data, /^iVBORw0KGgo/)
  console.log('✓ Phone CodeMirror input and preview, simulated ArkWeb open/save/export')
  await mobile.setViewportSize({ width: 640, height: 320 })
  await mobile.click('#palette')
  const hand = mobile.locator('#themeMenu button').filter({ hasText: '手绘' })
  await hand.scrollIntoViewIfNeeded()
  const bounds = await hand.boundingBox()
  assert.ok(bounds.y >= 0 && bounds.y + bounds.height <= 320)
  await hand.tap()
  assert.equal(await mobile.locator('#themeName').innerText(), '手绘')
  console.log('✓ Short landscape menu allows scrolling to the last theme')

  const context = await browser.newContext({ offline: true, viewport: { width: 1320, height: 800 } })
  const a = (active = await context.newPage())
  await prepare(a)
  const split = await a.locator('#split').boundingBox()
  await a.mouse.move(split.x, split.y + 80)
  await a.mouse.down()
  await a.mouse.move(300, split.y + 80, { steps: 5 })
  await a.mouse.up()
  await a.setViewportSize({ width: 760, height: 620 })
  const source = await a.locator('#source').boundingBox()
  const copy = await a.locator('#copyCode').boundingBox()
  assert.ok(source.width >= 290 && copy.x + copy.width <= source.x + source.width)
  await a.setViewportSize({ width: 1320, height: 800 })
  await a.locator('#split').dblclick()
  console.log('✓ Resizing after dragging keeps code actions within the pane')

  const draft = (p) =>
    p.evaluate(
      () => JSON.parse(localStorage.getItem(sessionStorage.getItem('mermaid-draft-key')) ?? 'null')?.code
    )
  const waitDraft = (p, code) =>
    p.waitForFunction(
      (value) =>
        JSON.parse(localStorage.getItem(sessionStorage.getItem('mermaid-draft-key')) ?? 'null')?.code ===
        value,
      code
    )
  await change(a, valid)
  await waitDraft(a, valid)
  const latest = valid + ' V2'
  await change(a, latest)
  await waitDraft(a, latest)
  const b = (active = await context.newPage())
  await prepare(b)
  await b.click('#new')
  assert.equal(await draft(a), latest)
  await b.click('#history')
  await b.locator('#content .draft-row .tile').first().click()
  await waitDraft(b, latest)
  await change(b, valid + ' copy')
  await waitDraft(b, valid + ' copy')
  assert.equal(await draft(a), latest)
  await b.close()
  active = a
  await a.reload()
  await ok(a)
  assert.equal(await draft(a), latest)
  console.log('✓ Independent browser recovery drafts, copy and reload')

  const devtools = await context.newCDPSession(a)
  await devtools.send('Page.setDownloadBehavior', { behavior: 'deny' })
  const blocked = a.waitForEvent('download')
  await a.click('#save')
  assert.ok(await (await blocked).failure())
  assert.ok(await a.isVisible('#dirty'))
  assert.equal(await draft(a), latest)
  a.removeAllListeners('dialog')
  let prompted = false
  a.on('dialog', async (dialog) => {
    prompted = true
    await dialog.dismiss()
  })
  await a.click('#new')
  assert.ok(prompted && (await a.isVisible('#dirty')))
  await change(a, valid)
  assert.ok(await a.isHidden('#confirmDownload'))
  await devtools.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: resolve('artifacts') })
  const confirmed = a.waitForEvent('download')
  await a.click('#save')
  assert.equal(await (await confirmed).failure(), null)
  await a.click('#confirmDownload')
  assert.ok(await a.isHidden('#dirty'))
  assert.equal(await draft(a), undefined)
  await context.close()
  console.log('✓ Canceled downloads retain drafts and replacement prompts until confirmed')
  assert.deepEqual(failures, [])
  assert.deepEqual(errors, [])
  assert.deepEqual(net, [])
  console.log('✓ No page errors or network requests')
} catch (error) {
  if (active && !active.isClosed()) {
    await log(active)
    await active.screenshot({ path: 'artifacts/failure.png' })
  }
  throw error
} finally {
  await browser.close()
}
