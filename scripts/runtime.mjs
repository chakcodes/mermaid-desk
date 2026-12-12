import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { mkdir, rename } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
export const version = require('electron/package.json').version
const checksums = require('electron/checksums.json')
export const runtimeDir = resolve('.cache/electron')
async function sha256(file) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(file)) hash.update(chunk)
  return hash.digest('hex')
}
export async function runtime(target) {
  const name = 'electron-v' + version + '-' + target + '.zip'
  const wanted = checksums[name]
  if (!wanted) throw Error('Unsupported target: ' + target)
  await mkdir(runtimeDir, { recursive: true })
  const file = resolve(runtimeDir, name)
  if ((await sha256(file).catch(() => null)) !== wanted) {
    console.log('Downloading', name)
    const response = await fetch(
      'https://github.com/electron/electron/releases/download/v' + version + '/' + name,
      { signal: AbortSignal.timeout(300000) }
    )
    if (!response.ok) throw Error(name + ': ' + response.status)
    await pipeline(response.body, createWriteStream(file + '.part'))
    if ((await sha256(file + '.part')) !== wanted) throw Error('Checksum mismatch: ' + name)
    await rename(file + '.part', file)
  }
  console.log('SHA-256 OK', name)
  return file
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  for (const result of await Promise.allSettled(process.argv.slice(2).map(runtime))) {
    if (result.status === 'rejected') {
      console.error(result.reason)
      process.exitCode = 1
    }
  }
}
