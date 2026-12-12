import type { Picture } from './diagram'
const byId = (id: string) => document.getElementById(id)!
export function viewport() {
  const area = byId('canvas'),
    box = byId('drawing')
  let w = 1,
    h = 1,
    k = 1,
    dx = 0,
    dy = 0,
    auto = true
  function paint() {
    const midx = area.clientWidth / 2
    const midy = (area.clientHeight - 48) / 2
    dx = Math.max(-midx - (k * w) / 2 + 30, Math.min(midx + (k * w) / 2 - 30, dx))
    dy = Math.max(-midy - (k * h) / 2 + 30, Math.min(midy + (k * h) / 2 - 30, dy))
    box.style.transform =
      'translate(' + (midx + dx - (w * k) / 2) + 'px,' + (midy + dy - (h * k) / 2) + 'px) scale(' + k + ')'
    byId('percent').textContent = Math.max(1, Math.round(k * 100)) + '%'
  }
  function fit() {
    k = Math.max(0.005, Math.min(1.7, (area.clientWidth - 54) / w, (area.clientHeight - 116) / h))
    auto = true
    dx = dy = 0
    paint()
  }
  function zoom(value: number, x = 0, y = 0) {
    const ratio = Math.min(8, Math.max(0.005, value)) / k
    dx = x + (dx - x) * ratio
    dy = y + (dy - y) * ratio
    k *= ratio
    auto = false
    paint()
  }
  byId('fit').onclick = fit
  byId('percent').onclick = () => {
    dx = dy = 0
    zoom(1)
  }
  byId('minus').onclick = () => zoom(k / 1.2)
  byId('plus').onclick = () => zoom(k * 1.2)
  new ResizeObserver(() => (auto ? fit() : paint())).observe(area)
  area.addEventListener(
    'wheel',
    (ev) => {
      ev.preventDefault()
      const rect = area.getBoundingClientRect()
      zoom(
        k * Math.exp(-Math.max(-180, Math.min(180, ev.deltaY)) * (ev.ctrlKey ? 0.009 : 0.002)),
        ev.clientX - rect.left - rect.width / 2,
        ev.clientY - rect.top - (rect.height - 48) / 2
      )
    },
    { passive: false }
  )
  area.ondblclick = (ev) => {
    if (ev.target === area) fit()
  }
  const pointers = new Map<number, PointerEvent>()
  function gesture() {
    const [a, b] = [...pointers.values()]
    const rect = area.getBoundingClientRect()
    return {
      x: ((b?.clientX ?? a.clientX) + a.clientX - rect.width) / 2 - rect.left,
      y: ((b?.clientY ?? a.clientY) + a.clientY - rect.height + 48) / 2 - rect.top,
      distance: b ? Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) : 0
    }
  }
  area.onpointerdown = (ev) => {
    if (ev.target !== area || ev.button !== 0) return
    pointers.set(ev.pointerId, ev)
    area.setPointerCapture(ev.pointerId)
  }
  area.onpointermove = (ev) => {
    if (!pointers.has(ev.pointerId)) return
    const prev = gesture()
    pointers.set(ev.pointerId, ev)
    const now = gesture()
    dx += now.x - prev.x
    dy += now.y - prev.y
    auto = false
    if (prev.distance > 0) zoom((k * now.distance) / prev.distance, now.x, now.y)
    else paint()
  }
  area.onlostpointercapture = (ev) => {
    pointers.delete(ev.pointerId)
  }
  return {
    fit,
    show(pic: Picture, reset: boolean) {
      box.replaceChildren(pic.node)
      w = pic.width
      h = pic.height
      if (auto || reset) fit()
      else paint()
    }
  }
}
export function setupSplitter() {
  const split = byId('split')
  function resize(px: number) {
    const width = Math.max(290, Math.min(innerWidth - 330, px))
    document.documentElement.style.setProperty('--width', (100 * width) / innerWidth + '%')
  }
  split.onpointerdown = (e) => {
    split.setPointerCapture(e.pointerId)
    split.classList.add('drag')
  }
  split.onpointermove = (e) => {
    if (split.hasPointerCapture(e.pointerId)) resize(e.clientX)
  }
  split.onlostpointercapture = () => split.classList.remove('drag')
  split.onkeydown = (e) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault()
      resize(split.getBoundingClientRect().left + (e.key === 'ArrowLeft' ? -25 : 25))
    }
  }
  split.ondblclick = () => document.documentElement.style.removeProperty('--width')
}
