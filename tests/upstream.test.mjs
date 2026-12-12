import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Two local repositories simulate a future release, without GitHub or a submodule download.
test('upstream sync accepts clean changes, rejects drift and leaves conflicting updates untouched', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'mermaid-sync-'))
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 3 }))
  const origin = join(dir, 'official')
  const client = join(dir, 'client')
  const sub = 'upstream/mermaid-live-editor'
  const git = (cwd, ...args) =>
    execFileSync(
      'git',
      [
        '-c',
        'user.name=Fixture',
        '-c',
        'user.email=fixture@example.invalid',
        '-c',
        'commit.gpgSign=false',
        '-c',
        'core.autocrlf=false',
        ...args
      ],
      { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
    ).trim()
  const commit = (cwd) => {
    git(cwd, 'add', '-A')
    git(cwd, 'commit', '-qm', 'fixture')
    return git(cwd, 'rev-parse', 'HEAD')
  }
  const run = (...args) =>
    spawnSync(process.execPath, ['scripts/upstream.mjs', ...args], { cwd: client, encoding: 'utf8' })
  const success = (...args) => {
    const result = run(...args)
    assert.equal(result.status, 0, result.stderr)
  }
  mkdirSync(client)
  mkdirSync(join(origin, 'src/lib/util'), { recursive: true })
  git(origin, 'init', '-b', 'develop')
  cpSync('vendor', join(client, 'vendor'), { recursive: true })
  cpSync('scripts/upstream.mjs', join(client, 'scripts/upstream.mjs'))
  cpSync('.gitmodules', join(client, '.gitmodules'))
  cpSync('.gitattributes', join(client, '.gitattributes'))
  for (const name of ['mermaid.ts', 'monacoExtra.ts', 'diagramTypes.ts']) {
    cpSync('vendor/live/' + name, join(origin, 'src/lib/util', name))
  }
  git(
    origin,
    'apply',
    '--reverse',
    '--directory=src/lib/util',
    join(client, 'vendor/patches/mermaid.ts.patch'),
    join(client, 'vendor/patches/monacoExtra.ts.patch')
  )
  cpSync('vendor/live/LICENSE', join(origin, 'LICENSE'))
  const meta = JSON.parse(readFileSync('vendor/live/upstream.json', 'utf8'))
  writeFileSync(
    join(origin, 'package.json'),
    JSON.stringify({ ...meta, name: 'mermaid-live-editor', license: 'MIT' })
  )
  const first = commit(origin)
  writeFileSync(
    join(client, 'vendor/live/upstream.json'),
    JSON.stringify({ ...meta, commit: first }, null, 2) + '\n'
  )
  git(client, 'init', '-b', 'main')
  git(client, 'clone', '-q', origin, sub)
  git(join(client, sub), 'switch', '--detach')
  commit(client)
  success('check')
  const diagram = join(origin, 'src/lib/util/diagramTypes.ts')
  writeFileSync(diagram, '\n// New upstream revision\n', { flag: 'a' })
  const next = commit(origin)
  success('sync')
  assert.equal(git(join(client, sub), 'rev-parse', 'HEAD'), next)
  assert.match(readFileSync(join(client, 'vendor/live/diagramTypes.ts'), 'utf8'), /New upstream revision/)
  success('check')
  commit(client)

  const renderer = join(client, 'vendor/live/mermaid.ts')
  const good = readFileSync(renderer, 'utf8')
  assert.match(good, /mermaid.render\(id, code, container\)/)
  writeFileSync(renderer, good + '// pending edit\n')
  assert.notEqual(run('check').status, 0)
  assert.match(run('sync').stderr, /避免覆盖/)
  assert.match(readFileSync(renderer, 'utf8'), /pending edit/)
  writeFileSync(renderer, good)

  writeFileSync(join(origin, 'src/lib/util/mermaid.ts'), '// upstream replaced the render API\n')
  commit(origin)
  assert.match(run('sync').stderr, /mermaid.ts.patch/)
  assert.equal(git(join(client, sub), 'rev-parse', 'HEAD'), next)
  assert.equal(git(client, 'status', '--porcelain'), '')
  success('check')
})
