import mermaid, { type MermaidConfig } from 'mermaid'
import { render } from '../vendor/live/mermaid'
import { describeDiagram } from '../vendor/live/diagramTypes'
import { sampleNames } from './documents'

const maxTextSize = 500_000
mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', maxTextSize })

export class DiagramSizeError extends Error {
  constructor(length: number) {
    super(
      `当前源码有 ${length} 个字符，单图上限为 ${maxTextSize} 个字符。请保存源码，拆分后再预览或导出图片。`
    )
  }
}

export const schemes = [
  ['default', '默认', '#cabdff'],
  ['redux-color', '缤纷', '#64a1ff'],
  ['forest', '森林', '#6ed79d'],
  ['neutral', '黑白', '#c0c0c7'],
  ['dark', '夜幕', '#35334d'],
  ['hand', '手绘', '#ebc16d']
]
const systemFont = '"PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", Arial, sans-serif'
export interface Picture {
  node: SVGSVGElement
  width: number
  height: number
  type: string
  background: string
}
const typeNames: Record<string, string> = {
  flowchart: '流程图',
  sequence: '时序图',
  gantt: '甘特图',
  class: '类图',
  state: '状态图',
  er: '实体关系图',
  pie: '饼图',
  gitGraph: 'Git 分支图',
  journey: '用户旅程图',
  mindmap: '思维导图',
  timeline: '时间线',
  architecture: '架构图'
}
// Ask Mermaid to resolve YAML and init directives. Per-diagram themes take
// precedence over global ones. Plain documents need no second parse.
async function documentTheme(code: string) {
  if (!code.includes('theme') || !(/^\s*---/.test(code) || code.includes('%%{'))) return
  const { config, diagramType } = await mermaid.parse(code)
  const info = describeDiagram(diagramType)
  const key = info?.configSection ?? info?.id ?? diagramType
  const section = config[key as keyof MermaidConfig]
  const theme = section && typeof section === 'object' && 'theme' in section ? section.theme : config.theme
  if (typeof theme === 'string' && theme !== 'null') return theme
}

// Radar axes can extend past Mermaid's fixed square. Measure in SVG units
// before mounting, with the same viewBox for preview, PNG and SVG export.
function fitRadar(node: SVGSVGElement, measure: HTMLElement) {
  measure.replaceChildren(node)
  const box = node.getBBox()
  const vb = node.viewBox.baseVal
  const pad = 10
  const x = Math.min(vb.x, Math.floor(box.x - pad))
  const y = Math.min(vb.y, Math.floor(box.y - pad))
  const right = Math.max(vb.x + vb.width, Math.ceil(box.x + box.width + pad))
  const bottom = Math.max(vb.y + vb.height, Math.ceil(box.y + box.height + pad))
  node.setAttribute('viewBox', [x, y, right - x, bottom - y].join(' '))
}

let serial = 0
export async function draw(code: string, style: string, dark: boolean): Promise<Picture> {
  // Above this limit Mermaid returns a valid SVG containing only an error.
  if (code.length > maxTextSize) throw new DiagramSizeError(code.length)
  const auto = style === 'default' || style === 'hand'
  const override = await documentTheme(code)
  const theme = override ?? (auto ? (dark ? 'dark' : 'base') : style)
  const bg = theme.includes('dark') ? '#1d1e26' : '#ffffff'
  const config: MermaidConfig = {
    startOnLoad: false,
    securityLevel: 'strict',
    suppressErrorRendering: true,
    theme: theme as MermaidConfig['theme'],
    look: style === 'hand' ? 'handDrawn' : 'classic',
    fontFamily: systemFont,
    maxTextSize,
    flowchart: { curve: 'basis', nodeSpacing: 42, rankSpacing: 46, diagramPadding: 20 },
    themeVariables:
      !override && theme === 'base'
        ? {
            fontFamily: systemFont,
            background: bg,
            primaryColor: '#eeeaff',
            primaryBorderColor: '#8e79dc',
            primaryTextColor: '#30244d',
            lineColor: '#787992',
            edgeLabelBackground: '#f7f7fd',
            secondaryColor: '#e3efff',
            tertiaryColor: '#f1f4f9'
          }
        : { fontFamily: systemFont }
  }
  const id = 'desk' + ++serial
  const measure = document.getElementById('mermaid-measure')!
  try {
    const { svg, diagramType } = await render(config, code, id, measure)
    const template = document.createElement('template')
    template.innerHTML = svg
    const node = template.content.querySelector('svg')
    if (!node) throw Error('没有生成图表')
    node.querySelectorAll('script,iframe,object,embed').forEach((el) => el.remove())
    for (const el of node.querySelectorAll('*')) {
      for (const attr of el.getAttributeNames()) {
        if (/^on/i.test(attr)) el.removeAttribute(attr)
        if (/^(xlink:href|href|src)$/i.test(attr) && !/^(#|data:image\/)/i.test(el.getAttribute(attr)!))
          el.removeAttribute(attr)
      }
    }
    const type = diagramType ? describeDiagram(diagramType)?.id || diagramType : 'Mermaid'
    if (type === 'radar') fitRadar(node, measure)
    const vb = node.viewBox.baseVal
    const width = Math.ceil(vb.width || parseFloat(node.getAttribute('width') || '0'))
    const height = Math.ceil(vb.height || parseFloat(node.getAttribute('height') || '0'))
    if (!(width > 0 && height > 0 && isFinite(width) && isFinite(height))) throw Error('图表尺寸无效')
    node.style.maxWidth = 'none'
    node.setAttribute('width', String(width))
    node.setAttribute('height', String(height))
    return { node, width, height, type: typeNames[type] || sampleNames[type] || type, background: bg }
  } finally {
    measure.replaceChildren()
  }
}

// innerText omits soft wraps. Recover the actual browser line breaks for
// plain labels using the layout already measured by the preview.
function labelLines(label: HTMLElement, value: string) {
  const node = label.querySelector('p')?.firstChild ?? label.firstChild
  if (!(node instanceof Text) || node.data !== value) return value.split(/\n+/)
  const range = document.createRange()
  const lines: string[] = []
  function wraps(end: number) {
    range.setEnd(node!, end)
    const rects = range.getClientRects()
    // Mixed scripts can produce several runs on the same visual line.
    return rects.length > 1 && rects[0].bottom <= rects[rects.length - 1].top
  }
  let start = 0
  while (start < value.length) {
    range.setStart(node, start)
    let lo = start + 1
    let hi = Math.min(start + 32, value.length)
    while (!wraps(hi)) {
      lo = hi
      if (hi === value.length) break
      hi = Math.min(value.length, start + 2 * (hi - start))
    }
    while (hi - lo > 1) {
      const mid = Math.floor((lo + hi) / 2)
      if (wraps(mid)) hi = mid
      else lo = mid
    }
    lines.push(value.slice(start, lo))
    start = lo
  }
  return lines
}

// Keep the exact HTML layout in browsers. Readers without XHTML support
// (including Resvg) use the SVG text in the same Mermaid label group.
function addTextFallbacks(original: SVGSVGElement, copy: SVGSVGElement) {
  const svg = 'http://www.w3.org/2000/svg'
  const originals = original.querySelectorAll('foreignObject')
  copy.querySelectorAll('foreignObject').forEach((foreign, index) => {
    const box = originals[index]
    const label = box.querySelector<HTMLElement>('span.nodeLabel, span.edgeLabel')
    if (!label) return
    const value = (label.innerText || label.textContent || '').trim()
    if (!value) return
    const lines = labelLines(label, value)
    const style = getComputedStyle(label)
    const text = document.createElementNS(svg, 'text')
    text.style.fill = style.color
    text.style.stroke = 'none'
    text.style.fontFamily = style.fontFamily
    text.style.fontSize = style.fontSize
    text.style.fontWeight = style.fontWeight
    text.setAttribute('text-anchor', 'middle')
    text.setAttribute('dominant-baseline', 'central')
    const { x, y, width, height } = box.getBBox()
    lines.forEach((line, i) => {
      const span = document.createElementNS(svg, 'tspan')
      span.setAttribute('x', String(x + width / 2))
      span.setAttribute('y', String(y + (height * (i + 0.5)) / lines.length))
      span.textContent = line
      text.append(span)
    })
    const fallback = document.createElementNS(svg, 'g')
    if (label.classList.contains('edgeLabel')) {
      const backing = document.createElementNS(svg, 'rect')
      backing.setAttribute('width', String(width))
      backing.setAttribute('height', String(height))
      backing.style.fill = style.backgroundColor
      fallback.append(backing)
    }
    fallback.append(text)
    const choice = document.createElementNS(svg, 'switch')
    foreign.replaceWith(choice)
    foreign.setAttribute('requiredExtensions', 'http://www.w3.org/1999/xhtml')
    choice.append(foreign, fallback)
  })
}

export function svgText(pic: Picture, addFallbacks = true) {
  const copy = pic.node.cloneNode(true) as SVGSVGElement
  copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  copy.style.backgroundColor = pic.background
  if (addFallbacks) {
    addTextFallbacks(pic.node, copy)
    // Some SVG readers ignore the root CSS background, leaving light text
    // on transparent paper. Paint the same background inside the viewBox.
    const vb = pic.node.viewBox.baseVal
    const paper = document.createElementNS('http://www.w3.org/2000/svg', 'rect')
    paper.setAttribute('x', String(vb.x))
    paper.setAttribute('y', String(vb.y))
    paper.setAttribute('width', String(vb.width || pic.width))
    paper.setAttribute('height', String(vb.height || pic.height))
    paper.style.fill = pic.background
    copy.prepend(paper)
  }
  // Include only local icon definitions. Exported SVGs must not point back to the app or a CDN.
  if (copy.querySelector('[class*="fa-"],.katex')) {
    const styles = document.createElementNS('http://www.w3.org/2000/svg', 'style')
    styles.textContent = Array.from(document.styleSheets)
      .flatMap((sheet) => {
        try {
          return Array.from(sheet.cssRules)
            .filter((rule) =>
              /\.fa[-,:{.]|font-family: ["']?Font Awesome|\.katex|font-family: ["']?KaTeX/.test(rule.cssText)
            )
            .map((r) => r.cssText)
        } catch {
          return []
        }
      })
      .join('\n')
    copy.prepend(styles)
  }
  return new XMLSerializer().serializeToString(copy)
}
export async function pngBlob(pic: Picture) {
  const scale = Math.min(
    2,
    8192 / pic.width,
    8192 / pic.height,
    Math.sqrt(16_000_000 / (pic.width * pic.height))
  )
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(pic.width * scale))
  canvas.height = Math.max(1, Math.round(pic.height * scale))
  const ctx = canvas.getContext('2d')
  if (!ctx) throw Error('无法创建导出画布')
  const image = new Image()
  image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgText(pic, false))
  await image.decode()
  ctx.fillStyle = pic.background
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(Error('无法生成图片'))), 'image/png')
  )
}
