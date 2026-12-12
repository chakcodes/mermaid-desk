'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs/promises')
const os = require('node:os')
const { DocumentFiles, imageBytes, suggestedName } = require('./files.cjs')
const { resourcePath } = require('./protocol.cjs')
const menuTemplate = require('./menu.cjs')

const diagram = 'flowchart LR\n  A[编辑] --> B[保存]\n'
const canceled = { ok: false, canceled: true }

async function editor(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'mermaid-desk-'))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  const dialogs = { open: () => null, save: () => null, discard: () => false, overwrite: () => false }
  const doc = new DocumentFiles(dialogs)
  const a = path.join(root, '流程图.mmd')
  const b = path.join(root, '架构.Mermaid')
  await fs.writeFile(a, '\ufeff' + diagram)
  return { doc, dialogs, root, a, b }
}

test('open/save use native file selection, then save-as rebinds only on success', async (t) => {
  const { doc, dialogs, a, b, root } = await editor(t)
  dialogs.open = () => a
  assert.deepEqual(await doc.open(), { ok: true, data: diagram, name: '流程图.mmd' })
  assert.deepEqual(await doc.save({ name: b, data: 'a' }), { ok: true, name: '流程图.mmd' })
  assert.equal(await fs.readFile(a, 'utf8'), 'a')
  assert.deepEqual(await doc.save({ saveAs: true, name: b, data: diagram }), canceled)
  assert.equal(doc.file, a)
  dialogs.save = (name) => {
    assert.equal(name, '架构.mmd')
    return b
  }
  assert.deepEqual(await doc.save({ saveAs: true, name: b, data: diagram }), {
    ok: true,
    name: '架构.Mermaid'
  })
  assert.equal(doc.file, b)
  await doc.save({ data: '' })
  assert.equal(await fs.readFile(b, 'utf8'), '')
  assert.equal(await fs.readFile(a, 'utf8'), 'a')
  assert.deepEqual((await fs.readdir(root)).sort(), [path.basename(a), path.basename(b)].sort())
})

test('dirty new/open, canceled selection and invalid document never lose file binding', async (t) => {
  const { doc, a, b, dialogs } = await editor(t)
  await doc.open(a)
  doc.dirty = true
  assert.deepEqual(doc.reset(), canceled)
  assert.deepEqual(await doc.open(), canceled)
  await fs.writeFile(b, 'sequenceDiagram')
  assert.deepEqual(await doc.open(b), canceled)
  await assert.rejects(doc.open(a + '.json'), /Mermaid|mermaid/)
  await fs.writeFile(b, Buffer.from([255]))
  await assert.rejects(doc.open(b), /utf-8/i)
  assert.equal(doc.file, a)
  assert.equal(doc.dirty, true)
  dialogs.discard = () => true
  assert.equal(doc.reset().ok, true)
  assert.equal(doc.file, null)
  assert.deepEqual(await doc.save({ name: a, data: 'no path' }), canceled)
})

test('external modifications require confirmation before an atomic replacement', async (t) => {
  const { doc, dialogs, a } = await editor(t)
  await doc.open(a)
  await fs.writeFile(a, 'external change')
  assert.deepEqual(await doc.save({ data: 'local change' }), canceled)
  assert.equal(await fs.readFile(a, 'utf8'), 'external change')
  dialogs.overwrite = () => true
  await doc.save({ data: diagram })
  assert.equal(await fs.readFile(a, 'utf8'), diagram)
})

test('a writable directory does not allow replacement of a read-only file', async (t) => {
  const { doc, dialogs, a, b } = await editor(t)
  await doc.open(a)
  doc.dirty = true
  await fs.chmod(a, 0o444)
  try {
    await assert.rejects(doc.save({ data: 'edited' }), /只读/)
    assert.equal(doc.dirty, true)
    assert.equal(doc.file, a)
    dialogs.save = () => b
    assert.equal((await doc.save({ data: 'edited', saveAs: true })).ok, true)
    assert.equal(await fs.readFile(b, 'utf8'), 'edited')
    dialogs.save = () => a
    await assert.rejects(doc.export({ format: 'mmd', data: 'copy' }), /只读/)
    assert.equal(await fs.readFile(a, 'utf8'), '\ufeff' + diagram)
  } finally {
    await fs.chmod(a, 0o644)
  }
})

test('aliases cannot overwrite the current document as a copy or bypass change detection', async (t) => {
  const { doc, dialogs, a } = await editor(t)
  const alias = a.replace(/\.mmd$/, '.MMD')
  // A hard link exercises the same identity check on case-sensitive filesystems.
  try {
    await fs.link(a, alias)
  } catch (error) {
    if (error.code !== 'EEXIST') throw error
  }
  await doc.open(a)
  doc.dirty = true
  dialogs.save = () => alias
  await assert.rejects(doc.export({ format: 'mmd', data: 'local change' }), /当前文档/)
  assert.equal(await fs.readFile(a, 'utf8'), '\ufeff' + diagram)
  await fs.writeFile(a, 'external change')
  assert.deepEqual(await doc.save({ saveAs: true, data: 'local change' }), canceled)
  assert.equal(await fs.readFile(alias, 'utf8'), 'external change')
  assert.equal(doc.file, a)
  assert.equal(doc.dirty, true)
})

test('SVG and PNG exports preserve active document and reject invalid formats', async (t) => {
  const { doc, dialogs, a, root } = await editor(t)
  await doc.open(a)
  dialogs.save = (name) => path.join(root, name)
  const data = '<svg><text>开始</text></svg>'
  const svg = { format: 'svg', name: '../图.mmd', data }
  await doc.export(svg)
  assert.equal(await fs.readFile(path.join(root, '图.svg'), 'utf8'), data)
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVQYV2NgYAAAAAMAASsJTYQAAAAASUVORK5CYII='
  await doc.export({ format: 'png', data: png })
  assert.deepEqual(await fs.readFile(path.join(root, '流程图.png')), Buffer.from(png, 'base64'))
  dialogs.save = () => path.join(root, '图')
  assert.deepEqual(await doc.export(svg), canceled)
  dialogs.save = () => a
  await assert.rejects(doc.export(svg), /svg/)
  assert.throws(() => imageBytes('png', 'bad'), /图片/)
  assert.throws(() => imageBytes('other', 'x'), /图片/)
  assert.equal(doc.file, a)
  assert.equal(suggestedName('C:\\Users\\diagram.mermaid', 'png'), 'diagram.png')
})

test('MMD export writes an independent source copy without changing the document binding', async (t) => {
  const { doc, dialogs, a, b } = await editor(t)
  await doc.open(a)
  doc.dirty = true
  dialogs.save = () => b
  await doc.export({ format: 'mmd', data: 'flowchart TB\nA --> B' })
  assert.equal(await fs.readFile(b, 'utf8'), 'flowchart TB\nA --> B')
  assert.equal(doc.file, a)
  assert.equal(doc.dirty, true)
  dialogs.save = () => a
  await assert.rejects(doc.export({ format: 'mmd', data: '' }), /当前文档/)
})

test('app protocol confines assets to the editor bundle, including encoded paths', () => {
  const root = path.resolve('web-dist')
  assert.equal(
    resourcePath(root, 'mermaid://editor/assets/%E5%9B%BE.svg?v=1'),
    path.join(root, 'assets', '图.svg')
  )
  for (const url of [
    'file:///example',
    'https://editor/app.js',
    'mermaid://other/index.html',
    'mermaid://editor/..%2foutside',
    'mermaid://editor/%5C..%5Coutside',
    'mermaid://editor/C:/outside',
    'mermaid://editor/%00',
    'mermaid://editor/%xx'
  ])
    assert.equal(resourcePath(root, url), null)
})

test('native save, save-as and export menu actions work on macOS and PC', () => {
  for (const mac of [true, false]) {
    const sent = []
    const menu = menuTemplate(mac, (action) => sent.push(action))
    const file = menu.find((item) => item.label === '文件')
    for (const item of file.submenu) item.click?.()
    assert.deepEqual(sent, ['new', 'open', 'save', 'saveAs', 'svg', 'png', 'copyImage'])
  }
})
