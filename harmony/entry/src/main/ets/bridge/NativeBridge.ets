import { common } from '@kit.AbilityKit';
import { util } from '@kit.ArkTS';
import { pasteboard } from '@kit.BasicServicesKit';
import { fileIo as fs, picker } from '@kit.CoreFileKit';
import { image } from '@kit.ImageKit';
import { DOCUMENT_LIMIT, fileName, NativeReply, NativeRequest, safeName } from './Protocol';

async function readDocument(uri: string): Promise<string> {
  try {
    const file = await fs.open(uri, fs.OpenMode.READ_ONLY);
    try {
      const size = (await fs.stat(file.fd)).size;
      if (size > DOCUMENT_LIMIT) {
        throw new RangeError('文件超过 16 MiB，无法打开');
      }
      const bytes = new Uint8Array(size);
      let position = 0;
      while (position < size) {
        const part = new ArrayBuffer(Math.min(size - position, 256 * 1024));
        const count = await fs.read(file.fd, part, { offset: position });
        if (count <= 0) {
          throw new Error('未能读取完整文件');
        }
        bytes.set(new Uint8Array(part, 0, count), position);
        position += count;
      }
      return util.TextDecoder.create('utf-8', { fatal: true }).decodeToString(bytes).replace(/^\uFEFF/, '');
    } finally {
      await fs.close(file);
    }
  } catch (error) {
    if (error instanceof RangeError) {
      throw error;
    }
    throw new Error('未能打开此文件，请选择 UTF-8 编码的 Mermaid 文档');
  }
}

async function writeDocument(uri: string, bytes: Uint8Array): Promise<void> {
  // The picker grants a single URI. We cannot assume permission to create
  // and atomically rename a sibling, so only write to an empty target.
  let file: fs.File;
  try {
    file = await fs.open(uri, fs.OpenMode.READ_WRITE);
  } catch {
    throw new Error('无法打开保存位置，请另选文件');
  }
  try {
    let size: number;
    try {
      size = (await fs.stat(file.fd)).size;
    } catch {
      throw new Error('无法确认目标文件是否为空，请另选文件');
    }
    if (size !== 0) {
      throw new Error('目标文件已有内容，请换一个新文件名保存');
    }
    try {
      let position = 0;
      while (position < bytes.length) {
        const part = bytes.buffer.slice(position, Math.min(position + 256 * 1024, bytes.length));
        const count = await fs.write(file.fd, part, { offset: position });
        if (count <= 0) {
          throw new Error('未能写入完整文件');
        }
        position += count;
      }
      await fs.fsync(file.fd);
    } catch {
      try {
        await fs.truncate(file.fd, 0);
      } catch {
        throw new Error('写入失败，目标文件可能不完整，请另存为新文件');
      }
      throw new Error('写入文件失败，请检查可用空间并重试');
    }
  } finally {
    try {
      await fs.close(file);
    } catch {
      throw new Error('未能确认保存结果，请检查文件并另存');
    }
  }
}

async function copyImage(bytes: Uint8Array): Promise<void> {
  try {
    const source = image.createImageSource(bytes.buffer);
    try {
      const pixels = await source.createPixelMap();
      try {
        const contents = pasteboard.createData(pasteboard.MIMETYPE_PIXELMAP, pixels);
        const settings = contents.getProperty();
        settings.shareOption = pasteboard.ShareOption.LOCALDEVICE;
        contents.setProperty(settings);
        await pasteboard.getSystemPasteboard().setData(contents);
      } finally {
        await pixels.release();
      }
    } finally {
      await source.release();
    }
  } catch {
    throw new Error('未能复制图片，请尝试导出 PNG');
  }
}

export class NativeBridge {
  private busy: boolean = false;
  private getHost: () => common.UIAbilityContext;
  private reply: (response: NativeReply) => void;

  constructor(getHost: () => common.UIAbilityContext, reply: (response: NativeReply) => void) {
    this.getHost = getHost;
    this.reply = reply;
  }

  platform(): string {
    return 'harmony';
  }

  postMessage(json: string): void {
    let request: NativeRequest;
    try {
      request = JSON.parse(json) as NativeRequest;
    } catch {
      return;
    }
    if (!request || typeof request.id !== 'string' || !request.id || request.id.length > 128) {
      return;
    }
    if (this.busy) {
      this.reply({ id: request.id, ok: false, error: '请先完成当前文件操作' });
      return;
    }
    this.busy = true;
    this.execute(request).then((result: NativeReply) => {
      this.busy = false;
      this.reply(result);
    }, (error: Error) => {
      this.busy = false;
      this.reply({ id: request.id, ok: false, error: error.message || '文件操作失败' });
    });
  }

  private async execute(request: NativeRequest): Promise<NativeReply> {
    const id = request.id;
    if (request.action === 'new') {
      return { id: id, ok: true };
    }
    if (request.action === 'open') {
      const options = new picker.DocumentSelectOptions();
      options.maxSelectNumber = 1;
      options.fileSuffixFilters = ['Mermaid|.mmd,.mermaid,.txt'];
      const results = await new picker.DocumentViewPicker(this.getHost()).select(options);
      if (!results.length) {
        return { id: id, ok: false, canceled: true };
      }
      const uri = results[0];
      const name = fileName(uri);
      if (!/\.(mmd|mermaid|txt)$/i.test(name)) {
        throw new Error('请选择 .mmd、.mermaid 或 .txt 文件');
      }
      return { id: id, ok: true, name: name, data: await readDocument(uri) };
    }

    if (typeof request.data !== 'string') {
      throw new Error('缺少文档或图片数据');
    }
    let format: string;
    if (request.action === 'copyImage') {
      format = 'png';
    } else if (request.action === 'save') {
      format = 'mmd';
    } else if (request.action === 'export' && (request.format === 'png' || request.format === 'svg')) {
      format = request.format;
    } else {
      throw new Error('不支持的操作或格式');
    }

    if (format === 'png' && !request.data.startsWith('iVBORw0KGgo')) {
      throw new Error('PNG 数据无效');
    }
    const bytes = format === 'png' ? new util.Base64Helper().decodeSync(request.data) :
      new util.TextEncoder().encodeInto(request.data);
    if (request.action === 'copyImage') {
      await copyImage(bytes);
      return { id: id, ok: true };
    }
    if (format === 'mmd' && bytes.byteLength > DOCUMENT_LIMIT) {
      throw new Error('文件超过 16 MiB，无法保存');
    }
    const options = new picker.DocumentSaveOptions();
    options.newFileNames = [safeName(request.name ?? 'diagram', format)];
    options.fileSuffixChoices = format === 'mmd' ?
      ['Mermaid|.mmd', 'Mermaid|.mermaid', 'Text|.txt'] : [format.toUpperCase() + '|.' + format];
    const results = await new picker.DocumentViewPicker(this.getHost()).save(options);
    if (!results.length) {
      return { id: id, ok: false, canceled: true };
    }
    const name = fileName(results[0]);
    if (format === 'mmd' ? !/\.(mmd|mermaid|txt)$/i.test(name) : !name.toLowerCase().endsWith('.' + format)) {
      throw new Error('请使用 .' + format + ' 扩展名另存文件');
    }
    await writeDocument(results[0], bytes);
    return { id: id, ok: true, name: name };
  }
}
