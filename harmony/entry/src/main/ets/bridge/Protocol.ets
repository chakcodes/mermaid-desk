const EDITOR_HOST = 'mermaid-desk.invalid';
const EDITOR_ROOT = 'https://' + EDITOR_HOST + '/';
export const BRIDGE_PERMISSION = '{"javascriptProxyPermission":{"urlPermissionList":[{"scheme":"https","host":"' +
  EDITOR_HOST + '","port":"","path":"/index.html"}]}}';
export const EDITOR_ENTRY = EDITOR_ROOT + 'index.html';
export const DOCUMENT_LIMIT = 16 * 1024 * 1024;

export interface NativeRequest {
  id: string;
  action: string;
  name?: string;
  format?: string;
  data?: string;
}

export interface NativeReply {
  id: string;
  ok: boolean;
  canceled?: boolean;
  name?: string;
  data?: string;
  error?: string;
}

export interface WebAsset {
  path: string;
  mime: string;
}

// Only map paths of packaged resources. Never pass a URL supplied by a page to the filesystem.
export function localAsset(url: string): WebAsset | undefined {
  if (!url.startsWith(EDITOR_ROOT)) {
    return undefined;
  }
  const path = url.substring(EDITOR_ROOT.length).split(/[?#]/)[0];
  switch (path) {
    case 'index.html':
      return { path: 'web/index.html', mime: 'text/html' };
    case 'app.js':
      return { path: 'web/app.js', mime: 'text/javascript' };
    case 'app.css':
      return { path: 'web/app.css', mime: 'text/css' };
    case 'notices.txt':
      return { path: 'web/notices.txt', mime: 'text/plain' };
    default:
      return undefined;
  }
}

export function fileName(uri: string): string {
  return decodeURIComponent(uri.split(/[?#]/)[0].split('/').pop() ?? '');
}

export function safeName(name: string, format: string): string {
  const base = name.split(/[\\/]/).pop() ?? '';
  const stem = base.replace(/\.(mmd|mermaid|txt|svg|png)$/i, '')
    .replace(/[\x00-\x1f<>:"|?*]/g, '_').replace(/^[. ]+|[. ]+$/g, '').substring(0, 72);
  return (stem || 'diagram') + '.' + format;
}

export function replyScript(reply: NativeReply): string {
  // Serialize exactly one JSON value; quotes and newlines in document contents stay data.
  const json = JSON.stringify(reply).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  return 'window.__mermaidReply(' + json + ');void 0';
}
