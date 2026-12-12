// Offline integration test of the packaged web UI with the real bridge logic.
// Playwright substitutes for ArkWeb, and the file picker and clipboard use memory.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { unzipSync } from 'fflate'
import { chromium } from 'playwright'
import { setup } from './device.mjs'

const bytes = readFileSync(new URL('../entry/build/default/outputs/default/entry-default-unsigned.hap', import.meta.url))
const files = unzipSync(bytes)
const { send, localAsset, device, entry } = setup()
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome', headless: true })
try {
  const page = await browser.newPage({
    offline: true, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true
  })
  page.setDefaultTimeout(8000)
  const external = []
  const errors = []
  const messages = []
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/*', async route => {
    const url = route.request().url()
    const asset = localAsset(url)
    if (!asset) {
      external.push(url)
      return route.abort()
    }
    const body = files['resources/rawfile/' + asset.path]
    if (!body) return route.fulfill({ status:404 })
    return route.fulfill({ body: Buffer.from(body), contentType: asset.mime + ';charset=utf-8' })
  })
  await page.exposeFunction('nativeMessage', async json => {
    const req = JSON.parse(json)
    const reply = await send(req)
    messages.push(req.action)
    return reply
  })
  await page.addInitScript(() => {
    window.mermaidNative = {
      platform: () => 'harmony',
      postMessage(json) { window.nativeMessage(json).then(window.__mermaidReply) }
    }
  })
  await page.goto(entry)
  await page.locator('.cm-content').waitFor()
  const tap = (id) => page.locator('#' + id).tap()
  const rendered = async () => page.waitForFunction(() => document.querySelector('#state').textContent==='渲染成功')
  const toast = async text => page.locator('#toast').filter({hasText:text}).waitFor({state:'visible'})
  await rendered()
  const doc = 'flowchart TD\r\n A[离线作图] --> B[本地保存]'
  device.content = Buffer.from(doc)
  await tap('open')
  await page.locator('.cm-content').filter({hasText:'离线作图'}).waitFor()
  await rendered()
  await page.locator('.cm-content').focus()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.insertText('\n B --> C[导出图表]')
  await page.locator('#dirty').waitFor({state:'visible'})
  // Simulate an LF clipboard on a CRLF document without using the system clipboard.
  await page.locator('.cm-content').evaluate(el => {
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', '\n C --> D\n D --> E')
    el.dispatchEvent(new ClipboardEvent('paste', { bubbles:true, cancelable:true, clipboardData }))
  })
  await page.waitForFunction(() => document.querySelectorAll('.cm-line').length === 5)
  assert.match(await page.locator('#counts').textContent(), /^5 行/)
  await rendered()
  device.content = Buffer.alloc(0)
  await tap('save')
  await toast('已保存')
  assert.equal(device.content.toString('utf8'), doc+'\r\n B --> C[导出图表]\r\n C --> D\r\n D --> E')
  await tap('phoneView')
  await page.locator('#drawing svg').first().waitFor()
  assert.match(await page.locator('#drawing').textContent(), /导出图表/)
  for(const format of ['svg','png']) {
    device.saved = ['file:///documents/renamed.' + format]
    device.content = Buffer.alloc(0)
    await tap('export')
    await tap(format)
    await toast('renamed.'+format)
    if (format==='png') assert.equal(device.content.toString('hex', 0, 8),'89504e470d0a1a0a')
    else assert.match(device.content.toString('utf8'), /离线作图/)
  }
  await tap('copyImage')
  await toast('图片已复制')
  assert.ok(device.copied.equals(device.content))
  await tap('document')
  await tap('about')
  await page.locator('.license').filter({hasText:'MIT License'}).waitFor()
  assert.deepEqual(messages,['open','save','export','export','copyImage'])
  assert.deepEqual(errors,[])
  assert.deepEqual(external,[])
  console.log('HAP web UI + mocked device APIs in offline mobile Chromium passed: open, save, preview, SVG, PNG, clipboard, notices.')
} finally {
  await browser.close()
}
