import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setup } from './device.mjs'

test('Only the local editor can load rawfile assets', () => {
  const { localAsset, entry, permission } = setup()
  const allowed = JSON.parse(permission).javascriptProxyPermission.urlPermissionList
  assert.equal(allowed.length, 1)
  assert.equal(allowed[0].scheme+'://'+allowed[0].host+allowed[0].path, entry)
  const root='https://mermaid-desk.invalid/'
  for (const path of ['index.html#pako:...', 'app.js?v=1', 'app.css', 'notices.txt']) {
    assert.equal(localAsset(root + path).path, 'web/' + path.split(/[?#]/)[0])
  }
  assert.equal(localAsset(root + 'notices.txt').mime,'text/plain')
  for (const path of ['other.js', '../foo.js', '%2e%2e/x.js', '\\escape.js', 'other.html', '/test.js', 'app.ets']) {
    assert.equal(localAsset(root + path), undefined)
  }
  assert.equal(localAsset('https://mermaid-desk.invalid.evil/index.html'), undefined)
})

test('ArkTS bridge returns UTF-8, partial reads and script-like text intact', async () => {
  const { send, device, bridge } = setup()
  assert.equal(bridge.platform(), 'harmony')
  const code = 'flowchart TD\n甲-->|😀|乙\n%% ");throw Error(1);//\u2028\u2029'
  device.content = Buffer.from('\ufeff' + code)
  const reply = await send({ id: '1', action: 'open' })
  assert.equal(reply.data, code)
  assert.equal(reply.name, '图.mmd')
  assert.equal(device.closes, 1)
})

test('Native save respects picker URI, UTF-8, short writes, and truncation', async () => {
  const { send, device } = setup()
  device.content = Buffer.alloc(300)
  const code = 'graph TD\n甲-->乙'
  assert.ok((await send({ id:'1', action:'save', name:'../../图.mmd', data:code })).ok)
  assert.equal(device.lastURI, device.saved[0])
  assert.equal(device.name, '图.mmd')
  assert.equal(device.content.toString('utf8'), code)
  assert.ok((await send({ id:'2', action:'save', data:'' })).ok)
  assert.equal(device.content.length, 0)
  assert.equal(device.opens, device.closes)
})

test('Exports preserve SVG and PNG bytes, image clipboard is local to device', async () => {
  const { send, device } = setup()
  const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
  const svg='<svg><text>汉字</text></svg>'
  assert.ok((await send({ id:'1', action:'export', format:'svg', data:svg })).ok)
  assert.equal(device.content.toString('utf8'), svg)
  assert.ok((await send({ id:'2', action:'export', format:'png', data:png })).ok)
  assert.equal(device.content.toString('base64'), png)
  assert.ok((await send({ id:'3', action:'copyImage', data:png })).ok)
  assert.equal(device.copied.toString('base64'), png)
  assert.equal(device.share, 'local')
  assert.ok(device.pixelsReleased && device.sourceReleased)
})

test('Cancellation and invalid formats never write local files, failure closes the descriptor', async () => {
  const { send, device } = setup()
  device.selected=[]
  device.saved=[]
  assert.ok((await send({id:'1', action:'open'})).canceled)
  assert.ok((await send({id:'2', action:'save', data:'doc'})).canceled)
  assert.ok((await send({id:'3', action:'export', format:'exe', data:'doc'})).error)
  assert.ok((await send({id:'4', action:'copyImage', data:'not png'})).error)
  assert.equal(device.opens, 0)
  device.selected=['file:///doc.mmd']
  device.content = Buffer.from([0xff])
  assert.ok((await send({id:'5', action:'open'})).error)
  device.stat = async () => ({ size: 16*1024*1024+1 })
  assert.match((await send({id:'6', action:'open'})).error,/16 MiB/)
  assert.equal(device.closes, 2)
})
