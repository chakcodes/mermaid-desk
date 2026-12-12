// node scripts/package.mjs [all | darwin-arm64 | win32-x64 | linux-x64] [--out release]
import { execFileSync } from 'node:child_process'
import { copyFile, mkdir, mkdtemp, readFile, rename, rm, utimes, writeFile } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { packager } from '@electron/packager'
import { runtime, version as electronVersion } from './runtime.mjs'

const archives = new Map([
  ['darwin-arm64', 'Mermaid-Desk-macOS-arm64.zip'],
  ['win32-x64', 'Mermaid-Desk-Windows-x64.zip'],
  ['linux-x64', 'Mermaid-Desk-Linux-x64.tar.gz']
])
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { out: { type: 'string', default: 'release' } }
})
const target = positionals[0] ?? process.platform + '-' + process.arch
if (positionals.length > 1 || (target !== 'all' && !archives.has(target))) {
  throw Error('Choose all, darwin-arm64, win32-x64 or linux-x64')
}
const targets = target === 'all' ? [...archives.keys()] : [target]
if (targets.includes('darwin-arm64') && process.platform !== 'darwin') {
  throw Error('macOS packaging requires sips, iconutil and codesign on a Mac')
}

const { name, productName, main, version, license } = JSON.parse(await readFile('package.json', 'utf8'))
const output = resolve(values.out)
const bundleId = 'dev.mermaiddesk.app'
const typeId = 'dev.mermaiddesk.diagram'
const documentTypes = {
  CFBundleDocumentTypes: [
    {
      CFBundleTypeName: 'Mermaid diagram',
      CFBundleTypeRole: 'Editor',
      LSHandlerRank: 'Alternate',
      LSItemContentTypes: [typeId]
    }
  ],
  UTImportedTypeDeclarations: [
    {
      UTTypeIdentifier: typeId,
      UTTypeDescription: 'Mermaid diagram',
      UTTypeConformsTo: ['public.plain-text'],
      UTTypeTagSpecification: { 'public.filename-extension': ['mmd', 'mermaid'] }
    }
  ]
}

async function stage(dir) {
  // The renderer is already bundled. Never ship the project, tests or build dependencies.
  const files = [
    'web-dist/index.html',
    'web-dist/app.js',
    'web-dist/app.css',
    'web-dist/notices.txt',
    'desktop/main.cjs',
    'desktop/files.cjs',
    'desktop/menu.cjs',
    'desktop/preload.cjs',
    'desktop/protocol.cjs',
    'assets/icon.png',
    'LICENSE',
    'vendor/live/LICENSE'
  ]
  for (const file of files) {
    await mkdir(join(dir, dirname(file)), { recursive: true })
    await copyFile(file, join(dir, file))
  }
  await writeFile(join(dir, 'package.json'), JSON.stringify({ name, productName, main, version, license }))
}

function run(command, args, cwd) {
  execFileSync(command, args, { cwd, env: { ...process.env, COPYFILE_DISABLE: '1' } })
}

async function macIcon(work) {
  const icons = join(work, 'app.iconset')
  const file = join(work, 'app.icns')
  await mkdir(icons)
  for (const size of [16, 32, 128, 256, 512]) {
    for (const scale of [1, 2]) {
      const px = String(size * scale)
      const icon = 'icon_' + size + 'x' + size + (scale === 2 ? '@2x' : '') + '.png'
      run('sips', ['-z', px, px, 'assets/icon.png', '--out', join(icons, icon)])
    }
  }
  run('iconutil', ['-c', 'icns', icons, '-o', file])
  return file
}

async function macArchive(folder, archive, work) {
  const app = join(folder, productName + '.app')
  const destination = join(output, basename(app))
  // These two licenses are siblings of the .app in the official Electron ZIP.
  for (const file of ['LICENSE', 'LICENSES.chromium.html']) {
    await copyFile(join(folder, file), join(app, 'Contents/Resources', file))
  }
  // The upstream ZIP timestamps the directory in 1980. Show this build's date in Finder.
  await utimes(app, new Date(), new Date())
  // Ad-hoc signing allows local testing on Apple Silicon. No system identity is selected.
  run('codesign', ['--force', '--deep', '--sign', '-', app])
  run('codesign', ['--verify', '--deep', '--strict', app])
  run('ditto', ['-c', '-k', '--norsrc', '--keepParent', app, archive])
  // Replace only a previously generated app of this project, never an unrelated output directory.
  const previous = join(work, 'previous.app')
  const plist = await readFile(join(destination, 'Contents/Info.plist'), 'utf8').catch((error) => {
    if (error.code !== 'ENOENT') throw error
    return null
  })
  if (plist !== null) {
    if (!plist.includes('<string>' + bundleId + '</string>')) throw Error('Unexpected app: ' + destination)
    run('codesign', ['--verify', '--deep', '--strict', destination])
    await rename(destination, previous)
  }
  try {
    await rename(app, destination)
  } catch (error) {
    if (plist !== null) await rename(previous, destination)
    throw error
  }
  console.log('Ad-hoc signed and verified:', destination)
}

async function pack(target, dir, work) {
  const [platform, arch] = target.split('-')
  const zip = await runtime(target)
  const app = platform === 'linux' ? name : productName
  const [folder] = await packager({
    dir,
    name: productName,
    executableName: app,
    appVersion: version,
    out: join(work, 'build'),
    tmpdir: work,
    platform,
    arch,
    electronVersion,
    electronZipDir: dirname(zip),
    asar: true,
    prune: false,
    ...(platform === 'darwin' && {
      icon: await macIcon(work),
      appBundleId: bundleId,
      appCategoryType: 'public.app-category.productivity',
      extendInfo: documentTypes,
      darwinDarkModeSupport: true,
      quiet: true
    }),
    ...(platform === 'win32' && {
      icon: resolve('assets/icon.ico'),
      win32metadata: { CompanyName: productName }
    })
  })
  if (!folder) throw Error('No package created for ' + target)
  const archive = join(work, archives.get(target))
  if (platform === 'darwin') {
    await macArchive(folder, archive, work)
  } else {
    await rename(folder, join(work, app))
    if (platform === 'linux') {
      // Omit the build machine's user and group names from the distributed archive.
      const owner =
        process.platform === 'linux'
          ? ['--owner=0', '--group=0', '--numeric-owner']
          : ['--uid', '0', '--gid', '0', '--uname', 'root', '--gname', 'root']
      run('tar', ['-czf', archive, ...owner, app], work)
    } else if (process.platform === 'win32') run('tar.exe', ['-a', '-cf', archive, app], work)
    else run('zip', ['-q', '-r', archive, app], work)
  }
  const dest = join(output, basename(archive))
  await rename(archive, dest)
  console.log('Packaged:', dest)
}

await mkdir(output, { recursive: true })
const work = await mkdtemp(join(output, '.pack-'))
try {
  const dir = join(work, 'source')
  await stage(dir)
  for (const item of targets) await pack(item, dir, work)
} finally {
  await rm(work, { recursive: true, force: true })
}
