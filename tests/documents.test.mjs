import test from 'node:test'
import assert from 'node:assert/strict'
import { deflateSync } from 'node:zlib'
import { LocalHistory, readLink } from '../web/documents.ts'
const source = 'flowchart TD\n  A[中文]-->B'
function store() {
  const map = new Map()
  return {
    keys: () => [...map.keys()],
    getItem: (key) => map.get(key),
    setItem: (k, v) => map.set(k, v),
    removeItem: (k) => map.delete(k)
  }
}
test('read legacy and compressed Mermaid Live links locally, never import external config', () => {
  const json = Buffer.from(JSON.stringify({ code: source, mermaid: 'ignored' }))
  assert.equal(readLink('https://mermaid.live/edit#pako:' + deflateSync(json).toString('base64url')), source)
  assert.equal(readLink('#base64:' + json.toString('base64')), source)
  assert.equal(readLink(json.toString('base64url')), source)
  assert.throws(() => readLink('https://mermaid.live/?gist=example'))
  assert.throws(() => readLink('pako:' + deflateSync('x'.repeat(3000000)).toString('base64')))
})
test('each browser tab owns a separate recovery draft, including when another tab saves or starts over', () => {
  const storage = store()
  const a = new LocalHistory(storage, 'draft-v2:a')
  const b = new LocalHistory(storage, 'draft-v2:b')
  const legacy = new LocalHistory(storage)
  const doc = { name: '示例.mmd', code: source, timestamp: 1 }
  legacy.writeDraft(doc)
  a.writeDraft({ ...doc, timestamp: 2, code: 'A' })
  b.writeDraft({ ...doc, timestamp: 3, code: 'B' })
  assert.deepEqual(
    a.otherDrafts().map((x) => x.doc.code),
    ['B', source]
  )
  b.writeDraft(null)
  b.clear()
  assert.equal(a.draft().code, 'A')
  assert.equal(legacy.draft().code, source)
  const shared = b.otherDrafts()[0]
  a.writeDraft({ ...doc, timestamp: 4, code: 'A2' })
  assert.equal(b.removeDraft(shared.key, shared.doc), false)
  assert.equal(a.draft().code, 'A2')
  assert.equal(b.removeDraft('draft-v1', doc), true)
  assert.equal(legacy.draft(), null)
})
test('history is bounded, latest-first and independent from the dirty draft', () => {
  const local = store()
  const history = new LocalHistory(local)
  const doc = { name: '示例.mmd', code: source, timestamp: 100 }
  history.writeDraft(doc)
  for (let i = 0; i < 35; i++) history.remember({ ...doc, code: source + i, timestamp: i })
  history.remember({ ...doc, code: source + 30 })
  assert.equal(history.list().length, 30)
  assert.equal(history.list()[0].timestamp, 100)
  assert.equal(history.list().filter((v) => v.code === source + 30).length, 1)
  history.clear()
  assert.deepEqual(history.list(), [])
  assert.deepEqual(history.draft(), doc)
  history.writeDraft(null)
  assert.equal(history.draft(), null)
})
test('malformed local data and denied storage never prevent launch', () => {
  const local = store()
  local.setItem('history-v1', '[{},null]')
  local.setItem('draft-v1', '???')
  assert.equal(new LocalHistory(local).draft(), null)
  assert.deepEqual(new LocalHistory(local).list(), [])
  local.getItem = () => {
    throw Error('denied')
  }
  assert.equal(new LocalHistory(local).draft(), null)
  assert.deepEqual(new LocalHistory(local).list(), [])
})
