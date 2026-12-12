'use strict'

const path = require('node:path')
const { pathToFileURL } = require('node:url')
const entry = 'mermaid://editor/index.html'

function resourcePath(root, url) {
  try {
    const { protocol, host, username, password, pathname } = new URL(url)
    if (protocol !== 'mermaid:' || host !== 'editor' || username || password) return null
    const parts = decodeURIComponent(pathname).slice(1).split('/')
    if (parts.some((part) => !part || part === '.' || part === '..' || /[\\:\x00]/.test(part))) return null
    return path.join(root, ...parts)
  } catch {
    return null
  }
}

function install({ protocol, net, session }) {
  const root = path.join(__dirname, '../web-dist')
  const policy = [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data: blob:",
    "worker-src 'self' blob:",
    "connect-src 'self' data: blob:",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'"
  ].join('; ')
  protocol.handle('mermaid', async (request) => {
    const resource = resourcePath(root, request.url)
    if (!resource || request.method !== 'GET') return new Response(null, { status: 404 })
    try {
      const response = await net.fetch(pathToFileURL(resource).href)
      if (!resource.endsWith('.html')) return response
      const headers = new Headers(response.headers)
      headers.set('Content-Security-Policy', policy)
      return new Response(response.body, { status: response.status, headers })
    } catch {
      return new Response(null, { status: 404 })
    }
  })
  const ses = session.defaultSession
  ses.webRequest.onBeforeRequest(({ url }, done) => done({ cancel: /^(https?|wss?|ftp):/i.test(url) }))
  ses.on('will-download', (event) => event.preventDefault())
  ses.setPermissionCheckHandler((_contents, permission) => permission === 'clipboard-sanitized-write')
  ses.setPermissionRequestHandler((_contents, permission, done) =>
    done(permission === 'clipboard-sanitized-write')
  )
}

module.exports = { entry, resourcePath, install }
