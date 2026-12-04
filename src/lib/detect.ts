import {
  angleDeg,
  convexHull,
  dist,
  fitLine,
  intersectLines,
  polygonArea,
  simplifyClosed,
  type Point,
} from './geometry.ts'
import { applyH, computeHomography } from './homography.ts'
import { lookupMarker, markerGrid } from './markers.ts'

export type MarkerHit = {
  id: number
  /** Top-left, top-right, bottom-right, bottom-left in full-resolution pixels. */
  corners: [Point, Point, Point, Point]
  contrast: number
}

const MAX_DET = 1400

export function rgbaToGray(rgba: Uint8ClampedArray, width: number, height: number): Uint8Array {
  const gray = new Uint8Array(width * height)
  for (let i = 0, p = 0; i < gray.length; i++, p += 4) {
    gray[i] = (rgba[p] * 77 + rgba[p + 1] * 150 + rgba[p + 2] * 29) >> 8
  }
  return gray
}

function bilinear(gray: Uint8Array, w: number, h: number, x: number, y: number): number {
  if (x < 0 || y < 0 || x > w - 1 || y > h - 1) return 255
  const x0 = Math.floor(x)
  const y0 = Math.floor(y)
  const x1 = Math.min(w - 1, x0 + 1)
  const y1 = Math.min(h - 1, y0 + 1)
  const tx = x - x0
  const ty = y - y0
  const i00 = gray[y0 * w + x0]
  const i10 = gray[y0 * w + x1]
  const i01 = gray[y1 * w + x0]
  const i11 = gray[y1 * w + x1]
  return (i00 * (1 - tx) + i10 * tx) * (1 - ty) + (i01 * (1 - tx) + i11 * tx) * ty
}

function downscale(gray: Uint8Array, w: number, h: number, dw: number, dh: number): Uint8Array {
  const out = new Uint8Array(dw * dh)
  for (let y = 0; y < dh; y++) {
    const y0 = Math.floor((y * h) / dh)
    const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * h) / dh))
    for (let x = 0; x < dw; x++) {
      const x0 = Math.floor((x * w) / dw)
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * w) / dw))
      let sum = 0
      let n = 0
      for (let yy = y0; yy < y1; yy++) {
        const row = yy * w
        for (let xx = x0; xx < x1; xx++) {
          sum += gray[row + xx]
          n++
        }
      }
      out[y * dw + x] = n ? sum / n : 0
    }
  }
  return out
}

function otsu(values: ArrayLike<number>, bins = 256): number {
  const hist = new Uint32Array(bins)
  let total = 0
  for (let i = 0; i < values.length; i++) {
    const v = Math.max(0, Math.min(bins - 1, values[i] | 0))
    hist[v]++
    total++
  }
  if (!total) return 128
  let sum = 0
  for (let i = 0; i < bins; i++) sum += i * hist[i]
  let sumB = 0
  let wB = 0
  let max = -1
  let threshold = 128
  for (let t = 0; t < bins; t++) {
    wB += hist[t]
    if (!wB) continue
    const wF = total - wB
    if (!wF) break
    sumB += t * hist[t]
    const mB = sumB / wB
    const mF = (sum - sumB) / wF
    const between = wB * wF * (mB - mF) * (mB - mF)
    if (between > max) {
      max = between
      threshold = t
    }
  }
  return threshold
}

function paintDark(gray: Uint8Array, pred: (pixel: number, index: number) => boolean): Uint8Array | null {
  const out = new Uint8Array(gray.length)
  let count = 0
  for (let i = 0; i < gray.length; i++) {
    if (pred(gray[i], i)) {
      out[i] = 1
      count++
    }
  }
  if (count < 40 || count > gray.length * 0.72) return null
  return out
}

function adaptiveMask(gray: Uint8Array, w: number, h: number, block: number, C: number): Uint8Array | null {
  if (block % 2 === 0) block += 1
  const r = (block - 1) >> 1
  const stride = w + 1
  const integral = new Float64Array(stride * (h + 1))
  for (let y = 0; y < h; y++) {
    let row = 0
    for (let x = 0; x < w; x++) {
      row += gray[y * w + x]
      integral[(y + 1) * stride + (x + 1)] = integral[y * stride + (x + 1)] + row
    }
  }
  const rect = (x0: number, y0: number, x1: number, y1: number) => {
    const A = integral[y0 * stride + x0]
    const B = integral[y0 * stride + (x1 + 1)]
    const C0 = integral[(y1 + 1) * stride + x0]
    const D = integral[(y1 + 1) * stride + (x1 + 1)]
    return D - B - C0 + A
  }
  return paintDark(gray, (_pixel, index) => {
    const x = index % w
    const y = (index / w) | 0
    const x0 = Math.max(0, x - r)
    const y0 = Math.max(0, y - r)
    const x1 = Math.min(w - 1, x + r)
    const y1 = Math.min(h - 1, y + r)
    const area = (x1 - x0 + 1) * (y1 - y0 + 1)
    const mean = rect(x0, y0, x1, y1) / area
    return gray[index] < mean - C
  })
}

function componentBoundaries(bin: Uint8Array, w: number, h: number): Point[][] {
  const visited = new Uint8Array(bin.length)
  const stack = new Int32Array(bin.length)
  const minArea = 70
  const maxArea = Math.floor(w * h * 0.62)
  const found: Point[][] = []
  const deltas: Array<[number, number]> = [
    [1, 0],
    [1, 1],
    [0, 1],
    [-1, 1],
    [-1, 0],
    [-1, -1],
    [0, -1],
    [1, -1],
  ]
  for (let start = 0; start < bin.length; start++) {
    if (!bin[start] || visited[start]) continue
    let sp = 0
    stack[sp++] = start
    visited[start] = 1
    const boundary: Point[] = []
    let area = 0
    let touches = false
    let overflow = false
    while (sp > 0) {
      const p = stack[--sp]
      const x = p % w
      const y = (p / w) | 0
      area++
      if (area > maxArea) overflow = true
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) touches = true
      let edge = x === 0 || y === 0 || x === w - 1 || y === h - 1
      if (!edge) {
        edge = !bin[p - 1] || !bin[p + 1] || !bin[p - w] || !bin[p + w]
      }
      if (edge && !overflow) boundary.push({ x, y })
      for (const [dx, dy] of deltas) {
        const nx = x + dx
        const ny = y + dy
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
        const ni = ny * w + nx
        if (!bin[ni] || visited[ni]) continue
        visited[ni] = 1
        stack[sp++] = ni
      }
    }
    if (!touches && !overflow && area >= minArea && boundary.length >= 16) found.push(boundary)
  }
  return found
}

function dropWeakest(pts: Point[]): Point[] {
  let bestI = 0
  let bestD = Infinity
  for (let i = 0; i < pts.length; i++) {
    const d = Math.abs(
      (pts[(i + 1) % pts.length].x - pts[(i + pts.length - 1) % pts.length].x) *
        (pts[i].y - pts[(i + pts.length - 1) % pts.length].y) -
        (pts[(i + 1) % pts.length].y - pts[(i + pts.length - 1) % pts.length].y) *
          (pts[i].x - pts[(i + pts.length - 1) % pts.length].x),
    )
    if (d < bestD) {
      bestD = d
      bestI = i
    }
  }
  return pts.filter((_, i) => i !== bestI)
}

function quadFromBoundary(boundary: Point[]): Point[] | null {
  const hull = convexHull(boundary)
  if (hull.length < 4) return null
  if (hull.length === 4) return hull
  let eps = 1
  let prev = hull
  for (let k = 0; k < 10; k++) {
    const simplified = simplifyClosed(hull, eps)
    if (simplified.length === 4) return simplified
    if (simplified.length < 4) {
      if (prev.length === 5) return dropWeakest(prev)
      return null
    }
    prev = simplified
    eps *= 1.45
  }
  if (prev.length === 5) return dropWeakest(prev)
  return null
}

function shapeOk(q: Point[]): boolean {
  if (q.length !== 4) return false
  const sides = [0, 1, 2, 3].map((i) => dist(q[i], q[(i + 1) % 4]))
  const minS = Math.min(...sides)
  const maxS = Math.max(...sides)
  if (minS < 12 || maxS / minS > 5.2) return false
  for (let i = 0; i < 4; i++) {
    const ang = angleDeg(q[(i + 3) % 4], q[i], q[(i + 1) % 4])
    if (ang < 28 || ang > 155) return false
  }
  return Math.abs(polygonArea(q)) >= 80
}

function orderAround(pts: Point[]): Point[] {
  let cx = 0
  let cy = 0
  for (const p of pts) {
    cx += p.x
    cy += p.y
  }
  cx /= pts.length
  cy /= pts.length
  return pts.slice().sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx))
}

function sampleCell(
  gray: Uint8Array,
  w: number,
  h: number,
  H: number[],
  col: number,
  row: number,
): number {
  const u = (col + 0.5) / 6
  const v = (row + 0.5) / 6
  let sum = 0
  let n = 0
  for (const du of [-0.16, 0, 0.16]) {
    for (const dv of [-0.16, 0, 0.16]) {
      const p = applyH(H, u + du / 6, v + dv / 6)
      sum += bilinear(gray, w, h, p.x, p.y)
      n++
    }
  }
  return sum / n
}

function matchGrid(luma: number[][]): { id: number; contrast: number } | null {
  const flat = luma.flat()
  let min = 255
  let max = 0
  for (const v of flat) {
    min = Math.min(min, v)
    max = Math.max(max, v)
  }
  const thresholds = [otsu(flat.map((v) => Math.round(v))), (min + max) / 2]
  let best: { id: number; contrast: number } | null = null
  for (const t of thresholds) {
    const white = luma.map((row) => row.map((v) => v > t))
    let borderOk = true
    for (let i = 0; i < 6 && borderOk; i++) {
      if (white[0][i] || white[5][i] || white[i][0] || white[i][5]) borderOk = false
    }
    if (!borderOk) continue
    let key = ''
    for (let r = 1; r <= 4; r++) for (let c = 1; c <= 4; c++) key += white[r][c] ? '1' : '0'
    const id = lookupMarker(key)
    if (id === undefined) continue
    let ws = 0
    let wn = 0
    let bs = 0
    let bn = 0
    for (let r = 0; r < 6; r++) {
      for (let c = 0; c < 6; c++) {
        if (white[r][c]) {
          ws += luma[r][c]
          wn++
        } else {
          bs += luma[r][c]
          bn++
        }
      }
    }
    if (!wn || !bn) continue
    const contrast = ws / wn - bs / bn
    if (contrast < 18) continue
    if (!best || contrast > best.contrast) best = { id, contrast }
  }
  return best
}

function identifyQuad(
  gray: Uint8Array,
  w: number,
  h: number,
  corners: Point[],
): { id: number; corners: [Point, Point, Point, Point]; contrast: number } | null {
  const ordered = orderAround(corners)
  const windings: Point[][] = [ordered, [ordered[0], ordered[3], ordered[2], ordered[1]]]
  let best: { id: number; corners: [Point, Point, Point, Point]; contrast: number } | null = null
  for (const wind of windings) {
    for (let s = 0; s < 4; s++) {
      const c = [0, 1, 2, 3].map((i) => wind[(i + s) % 4])
      const H = computeHomography(
        [
          { x: 0, y: 0 },
          { x: 1, y: 0 },
          { x: 1, y: 1 },
          { x: 0, y: 1 },
        ],
        c,
      )
      if (!H) continue
      const luma: number[][] = []
      for (let r = 0; r < 6; r++) {
        const row: number[] = []
        for (let col = 0; col < 6; col++) row.push(sampleCell(gray, w, h, H, col, r))
        luma.push(row)
      }
      const hit = matchGrid(luma)
      if (!hit) continue
      const corners4 = c as [Point, Point, Point, Point]
      if (!best || hit.contrast > best.contrast) best = { id: hit.id, contrast: hit.contrast, corners: corners4 }
    }
  }
  return best
}

function refineCorners(gray: Uint8Array, w: number, h: number, corners: Point[]): Point[] {
  const lines = []
  for (let i = 0; i < 4; i++) {
    const a = corners[i]
    const b = corners[(i + 1) % 4]
    const dx = b.x - a.x
    const dy = b.y - a.y
    const len = Math.hypot(dx, dy)
    if (len < 8) return corners
    const nx = -dy / len
    const ny = dx / len
    const pts: Point[] = []
    const steps = 22
    for (let s = 2; s < steps - 1; s++) {
      const px = a.x + (dx * s) / steps
      const py = a.y + (dy * s) / steps
      let bestT = 0
      let bestG = 0
      for (let t = -7; t <= 7; t++) {
        const x = px + nx * t
        const y = py + ny * t
        const g = Math.abs(bilinear(gray, w, h, x + nx, y + ny) - bilinear(gray, w, h, x - nx, y - ny))
        if (g > bestG) {
          bestG = g
          bestT = t
        }
      }
      if (bestG > 14) pts.push({ x: px + nx * bestT, y: py + ny * bestT })
    }
    lines.push(pts.length >= 6 ? fitLine(pts) : null)
  }
  if (lines.some((l) => !l)) return corners
  const next: Point[] = []
  for (let i = 0; i < 4; i++) {
    const hit = intersectLines(lines[(i + 3) % 4]!, lines[i]!)
    const side = dist(corners[i], corners[(i + 1) % 4])
    if (!hit || dist(hit, corners[i]) > side * 0.2) return corners
    next.push(hit)
  }
  return next
}

function detectOn(gray: Uint8Array, w: number, h: number): MarkerHit[] {
  const odd = (n: number) => (n % 2 === 0 ? n + 1 : n)
  const globalT = otsu(gray)
  const passes: (Uint8Array | null)[] = [
    adaptiveMask(gray, w, h, odd(Math.max(31, Math.round(Math.min(w, h) / 18))), 6),
    paintDark(gray, (pixel) => pixel <= globalT),
    adaptiveMask(gray, w, h, odd(Math.max(15, Math.round(Math.min(w, h) / 40))), 8),
  ]
  const hits: MarkerHit[] = []
  const seen = new Set<number>()
  for (const bin of passes) {
    if (!bin) continue
    const boundaries = componentBoundaries(bin, w, h)
    for (const boundary of boundaries) {
      const quad = quadFromBoundary(boundary)
      if (!quad || !shapeOk(quad)) continue
      const hit = identifyQuad(gray, w, h, quad)
      if (!hit || seen.has(hit.id)) continue
      seen.add(hit.id)
      hits.push(hit)
    }
    if (hits.length >= 4) break
  }
  return hits
}

export function detectMarkers(rgba: Uint8ClampedArray, width: number, height: number): MarkerHit[] {
  const full = rgbaToGray(rgba, width, height)
  const long = Math.max(width, height)
  const scale = long > MAX_DET ? MAX_DET / long : 1
  const dw = Math.max(8, Math.round(width * scale))
  const dh = Math.max(8, Math.round(height * scale))
  const gray = scale === 1 ? full : downscale(full, width, height, dw, dh)
  const hits = detectOn(gray, dw, dh)
  const toFull = (p: Point): Point => ({ x: p.x / scale, y: p.y / scale })
  return hits.map((hit) => {
    const scaled = hit.corners.map(toFull)
    const refined = refineCorners(full, width, height, scaled)
    const confirmed = identifyQuad(full, width, height, refined)
    if (confirmed && confirmed.id === hit.id) {
      return { id: hit.id, contrast: confirmed.contrast, corners: confirmed.corners }
    }
    return { id: hit.id, contrast: hit.contrast, corners: scaled as [Point, Point, Point, Point] }
  })
}

/** Draw one marker into an RGBA buffer. Used by tests and the sample photograph. */
export function paintMarker(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  x0: number,
  y0: number,
  size: number,
  id: number,
  rotation: 0 | 1 | 2 | 3 = 0,
): void {
  const grid = markerGrid(id)
  const cell = size / 6
  const x1 = x0 + size
  const y1 = y0 + size
  for (let y = Math.max(0, Math.floor(y0)); y < Math.min(height, Math.ceil(y1)); y++) {
    for (let x = Math.max(0, Math.floor(x0)); x < Math.min(width, Math.ceil(x1)); x++) {
      if (x < x0 || y < y0 || x >= x1 || y >= y1) continue
      let lx = x - x0
      let ly = y - y0
      for (let r = 0; r < rotation; r++) {
        const nlx = ly
        const nly = size - 1 - lx
        lx = nlx
        ly = nly
      }
      const col = Math.min(5, Math.floor(lx / cell))
      const row = Math.min(5, Math.floor(ly / cell))
      const white = grid[row][col]
      const v = white ? 252 : 6
      const p = (y * width + x) * 4
      rgba[p] = v
      rgba[p + 1] = v
      rgba[p + 2] = v
      rgba[p + 3] = 255
    }
  }
}
