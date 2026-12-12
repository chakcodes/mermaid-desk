// Only the update command needs network. Never run scripts from the upstream checkout.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

process.chdir(fileURLToPath(new URL('..', import.meta.url)))
const upstream = 'upstream/mermaid-live-editor'
const vendor = 'vendor/live'
const sources = ['mermaid.ts', 'diagramTypes.ts', 'monacoExtra.ts']
const files = [...sources, 'LICENSE', 'upstream.json']
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
const repo = (...args) => git('-C', upstream, ...args)
const blob = (sha, file) => execFileSync('git', ['-C', upstream, 'cat-file', 'blob', sha + ':' + file])

function prepare(sha, temp) {
  const pkg = JSON.parse(blob(sha, 'package.json'))
  if (pkg.name !== 'mermaid-live-editor' || pkg.license !== 'MIT') {
    throw Error('上游项目名称或许可已改变，请先检查。')
  }
  const engines = [
    'mermaid',
    '@mermaid-js/examples',
    '@mermaid-js/layout-tidy-tree',
    '@mermaid-js/mermaid-zenuml',
    'monaco-editor'
  ]
  const dependencies = Object.fromEntries(
    engines.map((name) => [name, pkg.dependencies?.[name] ?? pkg.devDependencies?.[name] ?? null])
  )
  const meta = { commit: sha, version: pkg.version, dependencies }
  writeFileSync(temp + '/upstream.json', JSON.stringify(meta, null, 2) + '\n')
  writeFileSync(temp + '/LICENSE', blob(sha, 'LICENSE'))
  for (const name of sources) {
    writeFileSync(temp + '/' + name, blob(sha, 'src/lib/util/' + name))
  }
  // Apply in a scratch directory first. A conflicting patch must not touch the app or gitlink.
  git(
    'apply',
    '--directory=' + temp,
    'vendor/patches/mermaid.ts.patch',
    'vendor/patches/monacoExtra.ts.patch'
  )
  return meta
}

function main() {
  const [mode, target, ...extra] = process.argv.slice(2)
  if (
    !['check', 'sync'].includes(mode) ||
    extra.length ||
    (target !== undefined && (mode !== 'sync' || !/^[a-f\d]{40}$/i.test(target)))
  ) {
    throw Error('用法: npm run upstream:check 或 npm run upstream:sync [-- 完整提交SHA]')
  }
  const update = mode === 'sync'
  if (!existsSync(upstream + '/.git')) {
    if (!update) throw Error('请先运行 git submodule update --init --checkout -- ' + upstream)
    git('submodule', 'update', '--init', '--checkout', '--', upstream)
  }
  const current = repo('rev-parse', 'HEAD')
  if (repo('status', '--porcelain')) throw Error('上游子模块中有本地改动，请先处理。')
  let next = current
  if (update) {
    const dirty = git('status', '--porcelain', '--', upstream, ...files.map((name) => vendor + '/' + name))
    if (dirty) throw Error('请先处理子模块或生成文件中的改动，避免覆盖。\n' + dirty)
    const branch = git('config', '-f', '.gitmodules', '--get', 'submodule.mermaid-live-editor.branch')
    repo('fetch', '--no-tags', '--depth=1', 'origin', target || 'refs/heads/' + branch)
    next = repo('rev-parse', 'FETCH_HEAD^{commit}')
  }
  mkdirSync('.cache', { recursive: true })
  const temp = mkdtempSync('.cache/live-')
  try {
    const meta = prepare(next, temp)
    const changed = files.filter(
      (name) =>
        !existsSync(vendor + '/' + name) ||
        !readFileSync(temp + '/' + name).equals(readFileSync(vendor + '/' + name))
    )
    if (!update && changed.length) throw Error('子模块与生成文件不一致: ' + changed.join(', '))
    if (update && (changed.length || next !== current)) {
      if (next !== current) repo('switch', '--detach', next)
      for (const name of changed) writeFileSync(vendor + '/' + name, readFileSync(temp + '/' + name))
      console.log('已更新', changed.join(', '))
      console.log('请检查 git diff --submodule=short，并运行 npm run check 和 npm test。')
    }
    console.log('Mermaid Live Editor', meta.version, next)
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
}

try {
  main()
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
