import mermaid, { type MermaidConfig } from 'mermaid'
import { render } from '../vendor/live/mermaid'
import { describeDiagram } from '../vendor/live/diagramTypes'
import { sampleNames } from './documents'
mermaid.initialize({ startOnLoad: false, securityLevel: 'strict' })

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
let serial = 0
export async function draw(code: string, style: string, dark: boolean): Promise<Picture> {
  const night = style === 'dark' || ((style === 'default' || style === 'hand') && dark)
  const bg = night ? '#1d1e26' : '#ffffff'
  const theme = night ? 'dark' : style === 'default' || style === 'hand' ? 'base' : style
  const config: MermaidConfig = {
    startOnLoad: false,
    securityLevel: 'strict',
    suppressErrorRendering: true,
    theme: theme as MermaidConfig['theme'],
    look: style === 'hand' ? 'handDrawn' : 'classic',
    fontFamily: systemFont,
    maxTextSize: 500000,
    flowchart: { curve: 'basis', nodeSpacing: 42, rankSpacing: 46, diagramPadding: 20 },
    themeVariables:
      theme === 'base'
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
    const vb = node.viewBox.baseVal
    const width = Math.ceil(vb.width || parseFloat(node.getAttribute('width') || '0'))
    const height = Math.ceil(vb.height || parseFloat(node.getAttribute('height') || '0'))
    if (!(width > 0 && height > 0 && isFinite(width) && isFinite(height))) throw Error('图表尺寸无效')
    node.style.maxWidth = 'none'
    node.setAttribute('width', String(width))
    node.setAttribute('height', String(height))
    const type = diagramType ? describeDiagram(diagramType)?.id || diagramType : 'Mermaid'
    return { node, width, height, type: typeNames[type] || sampleNames[type] || type, background: bg }
  } finally {
    measure.replaceChildren()
  }
}

export function svgText(pic: Picture) {
  const copy = pic.node.cloneNode(true) as SVGSVGElement
  copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  copy.style.backgroundColor = pic.background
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
  image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgText(pic))
  await image.decode()
  ctx.fillStyle = pic.background
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(Error('无法生成图片'))), 'image/png')
  )
}
