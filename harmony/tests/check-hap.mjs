import { readFileSync } from 'node:fs'
import { strict as assert } from 'node:assert'
import { unzipSync } from 'fflate'

const hap = 'entry/build/default/outputs/default/entry-default-unsigned.hap'
const files = unzipSync(readFileSync(hap))
const manifest = JSON.parse(new TextDecoder().decode(files['module.json']))
assert.equal(manifest.app.bundleName, 'com.mermaiddesk.editor')
assert.equal(manifest.app.buildMode, 'release')
assert.equal(manifest.module.mainElement, 'EntryAbility')
assert.ok(files['ets/modules.abc']?.length, 'Missing ArkTS bytecode')
for (const name of ['index.html','app.js','app.css','notices.txt']) {
  const asset = files['resources/rawfile/web/' + name]
  assert.ok(asset?.length, `Missing ${name}`)
  assert.ok(readFileSync('../web-dist/'+name).equals(asset), `Stale packaged file ${name}`)
}
console.log('Verified release manifest, ArkTS bytecode and four offline web assets in ' + hap)
