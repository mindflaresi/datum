import { pointsBBox, polygonArea, simplifyClosed, type Point } from './geometry.ts'

function keyOf(p: Point): string {
  return `${p.x.toFixed(3)},${p.y.toFixed(3)}`
}

function allLoops(mask: Uint8Array, w: number, h: number): Point[][] {
  const segs: [Point, Point][] = []
  const edgeAt = (x: number, y: number, edge: number): Point => {
    if (edge === 0) return { x: x + 0.5, y }
    if (edge === 1) return { x: x + 1, y: y + 0.5 }
    if (edge === 2) return { x: x + 0.5, y: y + 1 }
    return { x, y: y + 0.5 }
  }
  for (let y = 0; y < h - 1; y++) {
    for (let x = 0; x < w - 1; x++) {
      const tl = mask[y * w + x] === 1
      const tr = mask[y * w + x + 1] === 1
      const br = mask[(y + 1) * w + x + 1] === 1
      const bl = mask[(y + 1) * w + x] === 1
      const corners = [tl, tr, br, bl]
      const crossings: number[] = []
      for (let e = 0; e < 4; e++) if (corners[e] !== corners[(e + 1) % 4]) crossings.push(e)
      const pairs: [number, number][] = []
      if (crossings.length === 2) pairs.push([crossings[0], crossings[1]])
      else if (crossings.length === 4) {
        if (tl === br) pairs.push([0, 1], [2, 3])
        else pairs.push([3, 0], [1, 2])
      }
      const solids: Point[] = []
      if (tl) solids.push({ x, y })
      if (tr) solids.push({ x: x + 1, y })
      if (br) solids.push({ x: x + 1, y: y + 1 })
      if (bl) solids.push({ x, y: y + 1 })
      let sx = 0
      let sy = 0
      for (const p of solids) {
        sx += p.x
        sy += p.y
      }
      sx /= Math.max(1, solids.length)
      sy /= Math.max(1, solids.length)
      for (const [e1, e2] of pairs) {
        let a = edgeAt(x, y, e1)
        let b = edgeAt(x, y, e2)
        const cross = (b.x - a.x) * (sy - a.y) - (b.y - a.y) * (sx - a.x)
        if (cross < 0) {
          const tmp = a
          a = b
          b = tmp
        }
        segs.push([a, b])
      }
    }
  }

  const next = new Map<string, { p: Point; key: string }[]>()
  const pointByKey = new Map<string, Point>()
  for (const [a, b] of segs) {
    const ka = keyOf(a)
    const kb = keyOf(b)
    pointByKey.set(ka, a)
    pointByKey.set(kb, b)
    const list = next.get(ka) ?? []
    list.push({ p: b, key: kb })
    next.set(ka, list)
  }
  const used = new Set<string>()
  const loops: Point[][] = []
  for (const [ka, outs] of next) {
    for (const first of outs) {
      if (used.has(ka + '>' + first.key)) continue
      const loop: Point[] = [pointByKey.get(ka)!]
      let cur = ka
      let closed = false
      for (let guard = 0; guard < segs.length + 4; guard++) {
        const options = next.get(cur) ?? []
        let step: { p: Point; key: string } | null = null
        for (const opt of options) {
          const uk = cur + '>' + opt.key
          if (used.has(uk)) continue
          step = opt
          used.add(uk)
          break
        }
        if (!step) break
        if (step.key === ka && loop.length >= 3) {
          closed = true
          break
        }
        loop.push(step.p)
        cur = step.key
      }
      if (closed) loops.push(loop)
    }
  }
  return loops
}

export type SuggestedOutline = {
  outer: Point[]
  holes: Point[][]
}

export function suggestOutline(
  gray: Uint8Array,
  width: number,
  height: number,
  opts: {
    bounds: { minX: number; minY: number; maxX: number; maxY: number }
    pxPerMm: number
    /** Keep the trace inside the printed corner marks. */
    innerHalfMm?: number
  },
): SuggestedOutline | null {
  const inner = opts.innerHalfMm ?? 47
  const samples: number[] = []
  for (let y = 0; y < height; y += 3) {
    for (let x = 0; x < width; x += 3) samples.push(gray[y * width + x])
  }
  samples.sort((a, b) => a - b)
  const paper = samples[samples.length >> 1] ?? 240
  const threshold = paper - 28
  const mask = new Uint8Array(width * height)
  let dark = 0
  for (let y = 1; y < height - 1; y++) {
    const wy = opts.bounds.minY + (y + 0.5) / opts.pxPerMm
    if (Math.abs(wy) > inner) continue
    for (let x = 1; x < width - 1; x++) {
      const wx = opts.bounds.minX + (x + 0.5) / opts.pxPerMm
      if (Math.abs(wx) > inner) continue
      if (gray[y * width + x] < threshold) {
        mask[y * width + x] = 1
        dark++
      }
    }
  }
  if (dark < 30) return null
  const loops = allLoops(mask, width, height)
  const worldLoops = loops
    .map((loop) => {
      const eps = Math.max(1.25, opts.pxPerMm * 0.7)
      const simplified = simplifyClosed(loop, eps)
      return simplified.map((p) => ({
        x: opts.bounds.minX + p.x / opts.pxPerMm,
        y: opts.bounds.minY + p.y / opts.pxPerMm,
      }))
    })
    .filter((loop) => loop.length >= 3 && Math.abs(polygonArea(loop)) > 4)
    .sort((a, b) => Math.abs(polygonArea(b)) - Math.abs(polygonArea(a)))
  if (!worldLoops.length) return null
  const outer = worldLoops[0]
  const holes = worldLoops.slice(1).filter((loop) => {
    const bb = pointsBBox(loop)
    const c = { x: (bb.minX + bb.maxX) / 2, y: (bb.minY + bb.maxY) / 2 }
    return c.x > pointsBBox(outer).minX && c.x < pointsBBox(outer).maxX && c.y > pointsBBox(outer).minY && c.y < pointsBBox(outer).maxY
  })
  return { outer, holes }
}

export { allLoops as traceMaskLoops }
