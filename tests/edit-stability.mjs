// Exercise the packaged app with a disposable profile. Observe both painted-frame
// layout and transient layout during Mermaid's asynchronous SVG measurements.
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { _electron } from 'playwright'

await mkdir('.cache', { recursive: true })
const tmp = await mkdtemp(resolve('.cache/edit-stability-'))
const start = join(tmp, '输入测试.mmd')
const valid = 'flowchart TD\n  A[开始] --> B[预览]\n  B --> ENDPOINT'
const packaged = process.env.PACKAGED_APP
const report = {}
let app
try {
  await writeFile(start, valid)
  const args = ['--user-data-dir=' + join(tmp, 'profile'), start]
  app = await _electron.launch({
    executablePath: packaged ? resolve(packaged) : undefined,
    args: packaged ? args : ['.', ...args],
    offline: true
  })
  const page = await app.firstWindow()
  page.setDefaultTimeout(10000)
  const svg = page.locator('#drawing > svg')
  const waitLabel = (text) => svg.filter({ hasText: text }).waitFor()
  await waitLabel('ENDPOINT')
  assert.equal(await page.evaluate(() => navigator.onLine), false)
  const focus = async () => {
    const line = page.locator('#editor .view-lines .view-line').last()
    const rect = await line.boundingBox()
    await page.mouse.click(rect.x + 12, rect.y + rect.height / 2)
    await page.keyboard.press('End')
  }
  await focus()
  const replace = async (value) => {
    await page.keyboard.press('ControlOrMeta+a')
    await page.keyboard.insertText(value)
  }
  await page.evaluate(() => {
    const el = (id) => document.getElementById(id)
    const sizes = () => [el('editor').clientHeight, el('canvas').clientHeight]
    let data
    const collect = (key, value) => {
      if (!data[key].includes(value)) data[key].push(value)
    }
    function sample(frame) {
      if (!data) return
      const [editor, canvas] = sizes()
      collect('editor', editor)
      collect('canvas', canvas)
      if (frame) {
        data.frames++
        collect('frameEditor', editor)
        collect('frameCanvas', canvas)
        if (!el('drawing').querySelector('svg')) data.blankFrames++
        if (el('stale').hidden) data.noWarningFrames++
      }
    }
    window.begin = () => {
      data = {
        frames: 0,
        editor: [],
        canvas: [],
        frameEditor: [],
        frameCanvas: [],
        blankFrames: 0,
        noWarningFrames: 0,
        measurements: 0,
        exposed: 0
      }
      sample(false)
    }
    window.end = () => {
      const result = data
      data = null
      return result
    }
    new MutationObserver((records) => {
      if (!data) return
      for (const r of records) {
        for (const node of r.addedNodes) {
          if (!node.isConnected || !/^ddesk\d+$/.test(node.id)) continue
          data.measurements++
          if (getComputedStyle(node).visibility === 'visible') data.exposed++
          sample(false)
        }
      }
    }).observe(document.body, { childList: true, subtree: true })
    function tick() {
      sample(true)
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
  const begin = () => page.evaluate(() => window.begin())
  const end = () => page.evaluate(() => window.end())
  await begin()
  for (let i = 1; i <= 4; i++) {
    await page.keyboard.type(String(i))
    await waitLabel('ENDPOINT' + '1234'.slice(0, i))
  }
  await sleep(100)
  report.valid = await end()
  const lastGood = await svg.getAttribute('id')
  await replace('flowchart TD\n  A --> B[未完成')
  await page.waitForSelector('#error')
  await sleep(120)
  await begin()
  for (const ch of ['A', 'B', 'C']) {
    await page.keyboard.type(ch)
    await sleep(420)
  }
  report.invalid = await end()
  assert.equal(await svg.getAttribute('id'), lastGood)
  await replace(valid + '5')
  await waitLabel('ENDPOINT5')
  assert.equal(await page.isVisible('#error'), false)
  assert.equal(await page.isVisible('#stale'), false)
  report.recovered = true
  console.log(JSON.stringify(report, null, 2))
  if (process.env.EVIDENCE_DIR) {
    await mkdir(process.env.EVIDENCE_DIR, { recursive: true })
    await writeFile(join(process.env.EVIDENCE_DIR, 'layout.json'), JSON.stringify(report, null, 2) + '\n')
  }
  for (const result of [report.valid, report.invalid]) {
    assert.ok(result.frames > 0)
    assert.ok(result.measurements > 0)
    assert.equal(result.exposed, 0, 'Mermaid measurement SVG must not be visible')
    assert.equal(result.blankFrames, 0)
    assert.equal(result.canvas.length, 1, 'preview height changed while editing')
    assert.equal(result.editor.length, 1, 'editor height changed while editing')
  }
  assert.equal(report.invalid.noWarningFrames, 0, 'warning disappeared between invalid edits')
} finally {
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
