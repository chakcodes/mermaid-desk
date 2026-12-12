// Packaging regression check on the macOS build host. No non-macOS binaries are started.
import { extractFile } from '@electron/asar'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { strict as assert } from 'node:assert'
import { access, constants, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { unzipSync } from 'fflate'
const root = await mkdtemp('release/.verify-')
const mac = 'Mermaid-Desk-macOS-arm64.zip'
const win = 'Mermaid-Desk-Windows-x64.zip'
const linux = 'Mermaid-Desk-Linux-x64.tar.gz'
const hap = 'Mermaid-Desk-HarmonyOS-unsigned.hap'
const run = (tool, ...args) => execFileSync(tool, args, { encoding: 'utf8' }).trim()
try {
  run('ditto', '-x', '-k', 'release/' + mac, root)
  run('unzip', '-q', 'release/' + win, '-d', root)
  run('tar', '-xzf', 'release/' + linux, '-C', root)
  run('codesign', '--verify', '--strict', '--deep', join(root, 'Mermaid Desk.app'))
  const executables = [
    ['Mermaid Desk.app/Contents/MacOS/Mermaid Desk', /Mach-O.*arm64/i],
    ['Mermaid Desk/Mermaid Desk.exe', /PE32\+.*x86-64/i],
    ['mermaid-desk/mermaid-desk', /ELF 64-bit.*x86-64/i]
  ]
  for (const [file, arch] of executables) {
    const info = run('file', '-b', join(root, file))
    assert.match(info, arch)
    console.log('✓', file, info.slice(0, 85))
  }
  await access(join(root, 'mermaid-desk/mermaid-desk'), constants.X_OK)
  const source = 'release/Mermaid Desk.app/Contents/Resources/app.asar'
  const asar = await readFile(source)
  for (const path of [
    'Mermaid Desk.app/Contents/Resources',
    'Mermaid Desk/resources',
    'mermaid-desk/resources'
  ]) {
    assert.ok((await readFile(join(root, path, 'app.asar'))).equals(asar), path)
  }
  const files = unzipSync(await readFile('release/' + hap))
  assert.ok(files['ets/modules.abc']?.length)
  assert.ok(
    (await readFile('harmony/entry/build/default/outputs/default/entry-default-unsigned.hap')).equals(
      await readFile('release/' + hap)
    )
  )
  for (const file of ['app.js', 'app.css', 'index.html', 'notices.txt']) {
    const asset = await readFile('web-dist/' + file)
    assert.ok(extractFile(source, 'web-dist/' + file).equals(asset), file)
    assert.ok(asset.equals(files['resources/rawfile/web/' + file]), file)
  }
  const notices = await readFile('web-dist/notices.txt', 'utf8')
  const html = await readFile('release/Mermaid Desk.html', 'utf8')
  for (const file of ['LICENSE', 'vendor/live/LICENSE']) {
    const license = await readFile(file, 'utf8')
    assert.equal(extractFile(source, file).toString(), license)
    assert.ok(notices.includes(license), file)
    assert.ok(html.includes(license.replaceAll('&', '&amp;').replaceAll('<', '&lt;')), file)
  }
  assert.equal(JSON.parse(extractFile(source, 'package.json').toString()).license, 'MIT')
  for (const file of ['main', 'files', 'menu', 'preload', 'protocol']) {
    const filename = 'desktop/' + file + '.cjs'
    assert.ok(extractFile(source, filename).equals(await readFile(filename)), filename)
  }
  console.log(
    '✓ Identical app.asar on all desktops. Desktop and HAP assets match current build byte for byte.'
  )
  let manifest = ''
  for (const file of [mac, win, linux, hap, 'Mermaid Desk.html']) {
    const digest = createHash('sha256')
      .update(await readFile('release/' + file))
      .digest('hex')
    manifest += digest + '  ' + file + '\n'
  }
  await writeFile('release/SHA256SUMS', manifest)
} finally {
  await rm(root, { recursive: true, force: true })
}
