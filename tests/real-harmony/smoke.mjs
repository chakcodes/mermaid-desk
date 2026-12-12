// Real HDC target only. No emulator creation, license acceptance, signing, or automatic device selection.
import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as wait } from 'node:timers/promises'
import { unzipSync } from 'fflate'

const root = fileURLToPath(new URL('../../', import.meta.url))
const bundled = join(root, 'harmony/.toolchain/command-line-tools/sdk/default/openharmony/toolchains/hdc')
const hdc = process.env.HDC || (existsSync(bundled) ? bundled : 'hdc')
const target = process.argv[2]
if (!target || target.startsWith('-') || !/^[A-Za-z0-9._:-]+$/.test(target)) {
  console.error('Usage: node tests/real-harmony/smoke.mjs <dedicated-test-target> [signed-or-emulator.hap]')
  process.exit(2)
}
const hap = resolve(process.argv[3] || join(root, 'release/Mermaid-Desk-HarmonyOS-unsigned.hap'))
const data = readFileSync(hap)
const manifest = JSON.parse(
  new TextDecoder().decode(unzipSync(data, { filter: (f) => f.name === 'module.json' })['module.json'])
)
const app = 'com.mermaiddesk.editor'
if (manifest.app.bundleName !== app || manifest.module.mainElement !== 'EntryAbility') {
  throw new Error('Unexpected application bundle or entry point')
}
const uuid = randomUUID()
const out = join(root, 'artifacts/real-harmony', uuid)
mkdirSync(out, { recursive: true })
const report = {
  time: new Date().toISOString(),
  sha256: createHash('sha256').update(data).digest('hex'),
  bundle: app,
  installed: false,
  started: false,
  screenshot: false,
  rendered: false
}
function run(...args) {
  return execFileSync(hdc, args, { encoding: 'utf8', timeout: 60000, maxBuffer: 4 * 1024 * 1024 }).trim()
}
const device = (...args) => run('-t', target, ...args)
const shell = (...args) => device('shell', ...args)
async function capture(file, command) {
  const remote = '/data/local/tmp/mermaiddesk-' + uuid + '-' + file
  const local = join(out, file)
  try {
    shell(...command, remote)
    device('file', 'recv', remote, local)
    return readFileSync(local)
  } finally {
    // Only remove our own uniquely named capture, never a pre-existing file.
    shell('rm', '-f', remote)
  }
}
function nodes(root) {
  return [root.attributes || {}, ...(root.children || []).flatMap(nodes)]
}
try {
  const listed = run('list', 'targets').split(/\s+/)
  if (!listed.includes(target)) throw new Error('Specified test target is not connected')
  report.hdc = run('-v')
  report.system = shell('param', 'get', 'const.ohos.fullname')
  report.model = shell('param', 'get', 'const.product.model')
  const current = shell('bm', 'dump', '-a')
  if (!current || /fail|error/i.test(current.split('\n')[0]))
    throw new Error('Could not check installed bundles')
  if (current.includes(app)) throw new Error('Existing installation found. Use a fresh dedicated target.')
  const installation = device('install', hap)
  if (!/success/i.test(installation)) throw new Error(installation)
  report.installed = true
  const started = shell('aa', 'start', '-b', app, '-a', 'EntryAbility')
  if (!/success/i.test(started)) throw new Error(started)
  await wait(4000)
  const pid = shell('pidof', app)
  if (!/^\d+(\s+\d+)*$/.test(pid)) throw new Error('No running application process')
  report.started = true
  report.pid = pid
  const screenshot = await capture('startup.jpeg', ['snapshot_display', '-f'])
  report.screenshot = screenshot[0] === 255 && screenshot[1] === 216
  if (!report.screenshot) throw new Error('Invalid screen capture')
  const tree = nodes(JSON.parse((await capture('startup.json', ['uitest', 'dumpLayout', '-p'])).toString()))
  const preview = tree.find((n) => n.text === '预览' && n.bounds)
  if (preview) {
    const bounds = preview.bounds.match(/\d+/g)?.map(Number)
    if (bounds?.length === 4) {
      const [x1, y1, x2, y2] = bounds
      shell(
        'uitest',
        'uiInput',
        'click',
        String(Math.floor((x1 + x2) / 2)),
        String(Math.floor((y1 + y2) / 2))
      )
      await wait(1200)
    }
  }
  await capture('preview.jpeg', ['snapshot_display', '-f'])
  const after = nodes(JSON.parse((await capture('preview.json', ['uitest', 'dumpLayout', '-p'])).toString()))
  report.rendered =
    after.some((n) => n.text === '渲染成功') && after.some((n) => /提交需求|正式上线/.test(n.text || ''))
  if (!report.rendered)
    throw new Error('Rendering unconfirmed by UiTest. Inspect screenshots before reporting a pass.')
} catch (error) {
  report.error = error.message
  process.exitCode = 1
} finally {
  writeFileSync(join(out, 'result.json'), JSON.stringify(report, null, 2) + '\n')
  console.log(out, report)
}
