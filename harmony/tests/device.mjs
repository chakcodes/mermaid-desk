// Test the actual ArkTS bridge against in-memory versions of the device APIs.
// These tests complement the SDK build. They don't simulate the ArkWeb engine.
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import { runInNewContext } from 'node:vm'

const { outputFiles } = await build({
  absWorkingDir: fileURLToPath(new URL('../entry/src/main/ets/bridge/', import.meta.url)),
  stdin: {
    contents: "export * from './NativeBridge'; export * from './Protocol'",
    resolveDir: fileURLToPath(new URL('../entry/src/main/ets/bridge/', import.meta.url)),
  },
  resolveExtensions: ['.ets'],
  loader: { '.ets': 'ts' },
  external: ['@kit.*'],
  platform: 'node', format: 'cjs', bundle: true, write: false
})

export function setup() {
  const device = {
    selected: ['file:///documents/%E5%9B%BE.mmd'],
    saved: ['file:///documents/export.mmd'],
    content: Buffer.alloc(0), opens: 0, closes: 0, syncs: 0,
    async open(uri) { this.opens++; this.lastURI = uri; return { fd: 3 } },
    async close() { this.closes++ },
    async stat() { return { size: this.content.length } },
    async read(_fd, buffer, { offset }) {
      const count = Math.min(5, this.content.length - offset)
      new Uint8Array(buffer).set(this.content.subarray(offset, offset + count))
      return count
    },
    async write(_fd, buffer, { offset }) {
      const count = Math.min(5, buffer.byteLength)
      this.content = Buffer.concat([this.content.subarray(0, offset), Buffer.from(buffer, 0, count), this.content.subarray(offset+count)])
      return count
    },
    async truncate(_, size) { this.content = this.content.subarray(0, size) },
    async fsync() { this.syncs++ },
    OpenMode: { READ_ONLY: 0, READ_WRITE: 1 }
  }
  class Picker {
    async select() { return device.selected }
    async save(options) {
      device.name = options.newFileNames[0]
      device.choices = Array.from(options.fileSuffixChoices)
      return device.saved
    }
  }
  const modules = {
    '@kit.CoreFileKit': {
      fileIo: device,
      picker: { DocumentViewPicker: Picker, DocumentSaveOptions: class {}, DocumentSelectOptions: class {} }
    },
    '@kit.ArkTS': { util: {
      TextEncoder: class { encodeInto(data) { return new TextEncoder().encode(data) } },
      TextDecoder: { create: (...args) => ({ decodeToString: bytes => new TextDecoder(...args).decode(bytes) }) },
      Base64Helper: class { decodeSync(input) { return new Uint8Array(Buffer.from(input, 'base64')) } }
    } },
    '@kit.ImageKit': { image: { createImageSource: bytes => ({
      async createPixelMap(){ return { bytes, async release() { device.pixelsReleased = true } } },
      async release() { device.sourceReleased = true }
    }) } },
    '@kit.BasicServicesKit': { pasteboard: {
      ShareOption: { LOCALDEVICE: 'local' },
      createData: (mime, pixels) => ({
        pixels, getProperty: () => ({}), setProperty: value => { device.share = value.shareOption }
      }),
      getSystemPasteboard: () => ({ async setData(data) { device.copied = Buffer.from(data.pixels.bytes) } })
    } }
  }
  const module = {}
  runInNewContext(outputFiles[0].text, { module, require: key => modules[key] })
  const { NativeBridge, replyScript, localAsset } = module.exports
  const results = new Map()
  const bridge = new NativeBridge(() => ({}), reply => {
    runInNewContext(replyScript(reply), { window: { __mermaidReply: message => results.get(message.id)(message) } })
  })
  function send(request) {
    return new Promise(resolve => {
      results.set(request.id, resolve)
      bridge.postMessage(JSON.stringify(request))
    })
  }
  return { bridge, send, device, localAsset, entry: module.exports.EDITOR_ENTRY, permission: module.exports.BRIDGE_PERMISSION }
}
