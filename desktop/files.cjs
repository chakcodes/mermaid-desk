'use strict'

const fs = require('node:fs/promises')
const path = require('node:path')
const { randomUUID } = require('node:crypto')

const canceled = { ok: false, canceled: true }
const formats = { mmd: ['mmd', 'mermaid'], png: ['png'], svg: ['svg'] }
const maxDocumentSize = 16 * 1024 * 1024
const extension = (file) => path.extname(file).slice(1).toLowerCase()
const isDocument = (file) => formats.mmd.includes(extension(file))

function suggestedName(name, format) {
  const base = path.win32
    .basename(String(name || '未命名'))
    .replace(/\.(mmd|mermaid|png|svg)$/i, '')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .trim()
  return (base || '未命名') + '.' + format
}

// All paths come from the OS. Renderer requests contain content and a suggested basename only.
async function readDocument(file) {
  if (!isDocument(file)) throw new Error('请选择 .mmd 或 .mermaid 文档。')
  const stat = await fs.stat(file)
  if (!stat.isFile() || stat.size > maxDocumentSize) throw new Error('请选择不超过 16 MB 的文档。')
  return new TextDecoder('utf-8', { fatal: true }).decode(await fs.readFile(file))
}

function imageBytes(format, data) {
  if (typeof data !== 'string' || !data) throw new Error('图片为空。')
  if (format === 'svg') return Buffer.from(data, 'utf8')
  if (format === 'png') {
    const buffer = Buffer.from(data, 'base64')
    if (buffer.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return buffer
  }
  throw new Error('无法识别图片格式。')
}

function documentBytes(data) {
  if (typeof data !== 'string' || Buffer.byteLength(data) > maxDocumentSize) {
    throw new Error('文档必须是 16 MB 以内的文本。')
  }
  return Buffer.from(data)
}

async function sameFile(file, current) {
  if (!current) return false
  if (file === current) return true
  // Different spellings can name the same file on case-insensitive volumes.
  try {
    const a = await fs.stat(file, { bigint: true })
    const b = await fs.stat(current, { bigint: true })
    return a.dev === b.dev && a.ino === b.ino
  } catch (error) {
    if (error.code === 'ENOENT') return false
    throw error
  }
}

async function writeAtomically(file, data) {
  const stat = await fs.lstat(file).catch((error) => {
    if (error.code !== 'ENOENT') throw error
  })
  if (stat && !stat.isFile()) throw new Error('请选择普通文件，避免替换目录或符号链接。')
  if (stat) {
    // rename() checks the directory permissions and can replace a read-only
    // file. Check the existing file too, without creating or truncating it.
    if (!(stat.mode & 0o222)) throw new Error('文件为只读，请另存到其他位置。')
    const handle = await fs.open(file, fs.constants.O_WRONLY)
    await handle.close()
  }
  const temp = path.join(path.dirname(file), '.mermaid-' + randomUUID())
  try {
    await fs.writeFile(temp, data, { flag: 'wx', mode: stat ? stat.mode & 0o777 : 0o600 })
    await fs.rename(temp, file)
  } catch (error) {
    await fs.unlink(temp).catch(() => {})
    throw error
  }
}

class DocumentFiles {
  constructor(dialogs) {
    this.dialogs = dialogs
    this.dirty = false
    this.file = null
  }

  canDiscard() {
    return !this.dirty || this.dialogs.discard()
  }

  reset() {
    if (!this.canDiscard()) return canceled
    this.file = null
    this.saved = null
    this.dirty = false
    return { ok: true }
  }

  async open(file) {
    const chosen = file || (await this.dialogs.open())
    if (!chosen) return canceled
    const data = await readDocument(chosen)
    if (!this.canDiscard()) return canceled
    this.file = chosen
    this.saved = data
    this.dirty = false
    return { ok: true, name: path.basename(chosen), data }
  }

  async choose(name, format) {
    const suggested = suggestedName(name || (this.file && path.basename(this.file)), format)
    const file = await this.dialogs.save(suggested, formats[format])
    if (!file) return null
    if (formats[format].includes(extension(file))) return file
    if (path.extname(file)) throw new Error('请选择 .' + format + ' 文件。')
    // Some Linux file pickers do not automatically add the requested extension.
    const target = file + '.' + format
    const exists = await fs.lstat(target).catch((error) => {
      if (error.code !== 'ENOENT') throw error
    })
    return !exists || this.dialogs.overwrite(path.basename(target)) ? target : null
  }

  async save({ name, data, saveAs }) {
    const bytes = documentBytes(data)
    const file = !saveAs && this.file ? this.file : await this.choose(name, 'mmd')
    if (!file) return canceled
    if (await sameFile(file, this.file)) {
      const current = await readDocument(file).catch((error) => {
        if (error.code !== 'ENOENT') throw error
      })
      if (current !== this.saved && !this.dialogs.overwrite(path.basename(file))) return canceled
    }
    await writeAtomically(file, bytes)
    this.file = file
    this.saved = data
    // The editor decides if additional edits occurred while the save dialog was visible.
    return { ok: true, name: path.basename(file) }
  }

  async export({ name, format, data }) {
    const bytes = format === 'mmd' ? documentBytes(data) : imageBytes(format, data)
    const file = await this.choose(name, format)
    if (!file) return canceled
    if (await sameFile(file, this.file)) throw new Error('请选择其他文件，或使用“保存”更新当前文档。')
    await writeAtomically(file, bytes)
    return { ok: true, name: path.basename(file) }
  }
}

module.exports = { DocumentFiles, formats, imageBytes, isDocument, suggestedName }
