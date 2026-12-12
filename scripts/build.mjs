import { build } from 'esbuild'
import { mkdir, readFile, writeFile, readdir, copyFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { Resvg } from '@resvg/resvg-js'
import pngToIco from 'png-to-ico'
const require = createRequire(import.meta.url)
const dist = 'web-dist'
const raw = 'harmony/entry/src/main/resources/rawfile/web'
for (const path of [dist, raw, 'release']) await mkdir(path, { recursive: true })
const logo = await readFile('assets/icon.svg', 'utf8')
const icon = (size) => new Resvg(logo, { fitTo: { mode: 'width', value: size } }).render().asPng()
await writeFile('assets/icon.png', icon(1024))
await writeFile('assets/icon.ico', await pngToIco([16, 32, 48, 64, 128, 256].map(icon)))
const bundle = {
  bundle: true,
  minify: true,
  platform: 'browser',
  target: 'chrome109',
  format: 'iife',
  legalComments: 'inline',
  define: { 'process.env.NODE_ENV': '"production"' },
  loader: { '.woff': 'dataurl', '.woff2': 'dataurl', '.ttf': 'dataurl', '.svg': 'dataurl', '.png': 'dataurl' }
}
const worker = {
  name: 'inline-worker',
  setup(b) {
    b.onResolve({ filter: /\?inline-worker$/ }, (args) => ({
      path: require.resolve(args.path.split('?')[0]),
      namespace: 'worker'
    }))
    b.onLoad({ filter: /.*/, namespace: 'worker' }, async ({ path }) => {
      const result = await build({ ...bundle, entryPoints: [path], write: false })
      return { contents: result.outputFiles[0].text, loader: 'text' }
    })
  }
}
const result = await build({
  ...bundle,
  entryPoints: ['web/app.ts'],
  outfile: dist + '/app.js',
  plugins: [worker],
  metafile: true
})
let notices = 'Mermaid Desk\n' + (await readFile('LICENSE', 'utf8'))
notices += '\n\nMermaid Live Editor\n' + (await readFile('vendor/live/LICENSE', 'utf8'))
const packages = new Set(
  Object.keys(result.metafile.inputs)
    .filter((s) => s.startsWith('node_modules/'))
    .map((s) => s.match(/^(.*node_modules\/(?:@[^/]+\/)?[^/]+)/)?.[1])
    .filter(Boolean)
)
for (const dir of [...packages].sort()) {
  const files = await readdir(dir)
  if (!files.includes('package.json')) continue
  const meta = JSON.parse(await readFile(join(dir, 'package.json'), 'utf8'))
  notices += '\n\n' + meta.name + ' ' + meta.version + ' (' + (meta.license || 'see package') + ')\n'
  for (const file of files.filter((f) =>
    /^(licen[cs]e|copying|thirdpartynotices)([-.](?:txt|md|mit|apache|2.0))?$/i.test(f)
  )) {
    notices += await readFile(join(dir, file), 'utf8').catch(() => '')
  }
}
await writeFile(dist + '/notices.txt', notices)
const template = (await readFile('web/index.html', 'utf8'))
  .replace('<!--LOGO-->', logo)
  .replace("script-src 'self' 'unsafe-inline'", "script-src 'self'")
await writeFile(dist + '/index.html', template)
for (const file of ['index.html', 'app.js', 'app.css', 'notices.txt'])
  await copyFile(join(dist, file), join(raw, file))
// Also provide a single-file build for testing or opening without installing the native hosts.
const js = (await readFile(dist + '/app.js', 'utf8')).replace(/<\/script/gi, '<\\/script')
const css = (await readFile(dist + '/app.css', 'utf8')).replace(/<\/style/gi, '<\\/style')
const hash = createHash('sha256').update(js).digest('base64')
const portable = template
  .replace("script-src 'self'", "script-src 'sha256-" + hash + "'")
  .replace('<link rel="stylesheet" href="app.css">', () => '<style>' + css + '</style>')
  .replace('<script src="app.js"></script>', () => '<script>' + js + '</script>')
  .replace(
    '<!--NOTICES-->',
    () => '<template id="notices">' + notices.replaceAll('&', '&amp;').replaceAll('<', '&lt;') + '</template>'
  )
await writeFile('release/Mermaid Desk.html', portable)
console.log(
  'Bundled desktop, HarmonyOS and standalone HTML',
  (Buffer.byteLength(portable) / 2 ** 20).toFixed(1) + ' MiB'
)
