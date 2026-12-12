// This script writes to the system clipboard on a fresh hosted VM only.
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { basename, resolve, relative } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'
import { _electron } from 'playwright'

assert.equal(process.env.GITHUB_ACTIONS, 'true')
assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted')
assert.equal(process.platform, 'win32')
const folder = resolve('results')
await mkdir(folder, { recursive: true })
const script = fileURLToPath(new URL('native.ps1', import.meta.url))
const source = resolve(folder, '离线图.mmd')
const code = 'flowchart LR\n    Start[系统测试] --> Done[Native]'
await writeFile(source, code, { flag: 'wx' })
const report = { run: process.env.GITHUB_RUN_ID, checks: [], failures: [] }
let current = 'launch'
const record = () => writeFileSync(resolve(folder, 'native.json'), JSON.stringify(report, null, 2) + '\n')
const deadline = setTimeout(() => {
  report.failures.push('Watchdog timeout at ' + current)
  record()
  console.error(report)
  process.exit(1)
}, 70000)
deadline.unref()
function step(name) {
  current = name
  console.log(name)
  record()
}
step('launch')
const app = await _electron.launch({
  executablePath: process.env.PACKAGED_APP,
  args: ['--user-data-dir=' + resolve('empty-profile'), source],
  offline: true,
  timeout: 30000
})
const electron = await app.evaluate(({ app }) => ({
  pid: process.pid,
  exe: process.execPath,
  packaged: app.isPackaged
}))
assert.equal(electron.packaged, true)
assert.equal(relative(process.env.PACKAGED_APP, electron.exe), '')
report.mainPid = electron.pid
report.launcherPid = app.process().pid
const run = async (action, path) => {
  const { stdout } = await promisify(execFile)(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-STA', '-File', script, action, String(electron.pid), path],
    { timeout: 19000 }
  )
  console.log(stdout.trim())
}
try {
  step('load input')
  const page = await app.firstWindow()
  page.setDefaultTimeout(14000)
  // Observe the actual OS response. Do not change arguments or supply a path.
  await app.evaluate(({ dialog }) => {
    const show = dialog.showSaveDialog.bind(dialog)
    globalThis.chosenFiles = []
    dialog.showSaveDialog = async (...args) => {
      const result = await show(...args)
      globalThis.chosenFiles.push(result)
      return result
    }
  })
  page.on('console', (message) => {
    if (message.type() === 'error') console.error(message.text())
  })
  await page.evaluate(() => {
    new MutationObserver(() => console.log(document.querySelector('#toast').innerText)).observe(
      document.querySelector('#toast'),
      { childList: true, subtree: true }
    )
  })
  page.on('console', (message) => {
    if (message.type() === 'log') console.log(message.text())
  })
  await page.locator('#drawing svg').filter({ hasText: 'Native' }).first().waitFor()
  assert.equal(await page.evaluate(() => navigator.onLine), false)
  const click = (id) => page.locator('#' + id).click()
  const copied = resolve(folder, 'clipboard.png')
  try {
    step('copy image')
    await click('copyImage')
    await run('clipboard', copied)
    const png = await readFile(copied)
    assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
    assert.ok(png.length > 1000)
    report.checks.push('Windows clipboard image read with Windows Forms')
  } catch (error) {
    report.failures.push(String(error))
    console.error(error.message)
  }
  for (const format of ['svg', 'png']) {
    step('use file dialog for ' + format)
    const file = resolve(folder, '离线图.' + format)
    await click('export')
    await Promise.all([run('choose', file), click(format)])
    let data, chosen
    for (let i = 0; i < 50 && !data?.length; i++) {
      if (!chosen) chosen = await app.evaluate(() => globalThis.chosenFiles.shift())
      if (chosen) {
        assert.equal(chosen.canceled, false)
        assert.equal(basename(chosen.filePath), basename(file))
        data = await readFile(chosen.filePath).catch(() => null)
      }
      await sleep(100)
    }
    console.log('OS returned', chosen?.filePath, 'bytes', data?.length)
    assert.ok(data?.length > 1000)
    if (relative(file, chosen.filePath)) await writeFile(file, data, { flag: 'wx' })
    if (format === 'svg') assert.match(data.toString(), /Native/)
    else assert.equal(data.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
    report.checks.push('System Save As dialog + ' + format.toUpperCase() + ' export')
    report[format] = { name: basename(chosen.filePath), bytes: data.length }
  }
  step('capture')
  await page.screenshot({ path: resolve(folder, 'native.png') })
} catch (error) {
  report.failures.push(String(error))
  console.error(error.message)
} finally {
  step('exit')
  console.log(report)
  if (report.failures.length) {
    app.process().kill()
    process.exit(1)
  }
  await app.close()
}
clearTimeout(deadline)
