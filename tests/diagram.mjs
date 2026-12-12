// Regression tests for exported content, beyond successful creation of a file.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { Resvg } from '@resvg/resvg-js'
import { chromium } from 'playwright'

const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL ?? 'chrome' })
try {
  const page = await browser.newPage({ offline: true, colorScheme: 'light' })
  page.setDefaultTimeout(12000)
  await page.goto(pathToFileURL('release/Mermaid Desk.html').href)
  const success = () => page.waitForFunction(() => document.querySelector('#state').innerText === '渲染成功')
  await success()
  const load = async (name, code) => {
    await page.evaluate(
      ({ name, code }) => {
        const dataTransfer = new DataTransfer()
        dataTransfer.items.add(new File([code], name))
        window.dispatchEvent(new DragEvent('drop', { dataTransfer, cancelable: true }))
      },
      { name, code }
    )
    await page.waitForFunction((name) => document.querySelector('#filename').textContent === name, name)
    await page.waitForFunction(() => !document.querySelector('#state.pending'))
  }
  const download = async (format) => {
    const downloaded = page.waitForEvent('download')
    await page.click('#export')
    await page.click('#' + format)
    return readFile(await (await downloaded).path())
  }

  await page.click('#samples')
  await page.locator('#content .tile').filter({ hasText: 'Framework Comparison with Polygon Grid' }).click()
  await page.locator('#drawing svg text').filter({ hasText: 'Documentation' }).waitFor()
  const margins = await page.locator('#drawing > svg').evaluate((svg) => {
    const area = svg.getBoundingClientRect()
    return [...svg.querySelectorAll('text')].map((label) => {
      const r = label.getBoundingClientRect()
      return Math.min(r.left - area.left, area.right - r.right, r.top - area.top, area.bottom - r.bottom)
    })
  })
  assert.ok(Math.min(...margins) >= 0, 'radar title, axes and legend fit inside the viewBox')
  const png = await download('png')
  const sidesClear = await page.evaluate(async (data) => {
    const image = new Image()
    image.src = 'data:image/png;base64,' + data
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.width
    canvas.height = image.height
    const ctx = canvas.getContext('2d')
    ctx.drawImage(image, 0, 0)
    return [0, image.width - 1].every((x) =>
      ctx.getImageData(x, 0, 1, image.height).data.every((byte) => byte === 255)
    )
  }, png.toString('base64'))
  assert.ok(sidesClear, 'the actual PNG must have no cropped pixels at either side')

  const sequence = '\n---\nsequenceDiagram\n A->>B: Hello'
  await load('dark.mmd', '---\nconfig:\n  theme: dark' + sequence)
  assert.equal(await page.getAttribute('#canvas', 'data-paper'), 'dark')
  const dark = await download('svg')
  assert.match(dark.toString(), /background-color: rgb\(29, 30, 38\)/)
  assert.deepEqual([...new Resvg(dark).render().pixels.slice(0, 4)], [29, 30, 38, 255])
  await page.click('#mode')
  await success()
  await load('light.mmd', '---\nconfig:\n  theme: default' + sequence)
  assert.equal(await page.getAttribute('#canvas', 'data-paper'), 'light')
  assert.match((await download('svg')).toString(), /background-color: rgb\(255, 255, 255\)/)
  await page.click('#mode')
  await success()
  await load('override.mmd', '---\nconfig:\n  theme: default\n  sequence:\n    theme: dark' + sequence)
  assert.equal(await page.getAttribute('#canvas', 'data-paper'), 'dark')

  await load('labels.mmd', 'flowchart TD\n A[TEST] --> B[END]')
  const svg = (await download('svg')).toString()
  // Remove only the fallback label contents. The original HTML and all geometry
  // remain identical, so a pixel difference proves the SVG text is being drawn.
  const withoutText = svg.replace(/(<tspan\b[^>]*>)(?:TEST|END)(<\/tspan>)/g, '$1$2')
  const raster = (xml) => new Resvg(xml).render().asPng()
  assert.ok(!raster(svg).equals(raster(withoutText)), 'Resvg must show the exported labels')

  const longLabel = 'This is the name of a very long line which overflows and has to wrap'
  await load('wrapped.mmd', 'flowchart TD\n A[' + longLabel + ']')
  const wrapped = (await download('svg')).toString()
  const lines = [...wrapped.matchAll(/<tspan\b[^>]*>([^<]*)<\/tspan>/g)].map((match) => match[1])
  assert.ok(lines.length > 1, 'soft wraps must carry over to SVG text')
  assert.equal(lines.join(''), longLabel)

  const large = 'flowchart TD\n A --> B\n' + 'A;\n'.repeat(166670)
  await load('oversize.mmd', large)
  await page.waitForSelector('#state.bad')
  assert.match(await page.innerText('#detail'), /500000/)
  assert.equal(await page.locator('#drawing > svg').count(), 0)
  await page.click('#export')
  await page.click('#png')
  await page.locator('#toast').filter({ hasText: '渲染成功后' }).waitFor()
  assert.equal((await download('mmd')).toString(), large)
  console.log('✓ Radar bounds and PNG, document themes, SVG text in Resvg, oversized diagram handling')
} finally {
  await browser.close()
}
