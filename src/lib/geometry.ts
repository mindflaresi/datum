export type Point = { x: number; y: number }

export type Line = { a: number; b: number; c: number }

export function dist(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

export function cross(o: Point, a: Point, b: Point): number {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x)
}

export function polygonArea(pts: Point[]): number {
  let sum = 0
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]
    const q = pts[(i + 1) % pts.length]
    sum += p.x * q.y - q.x * p.y
  }
  return sum / 2
}

export function pointsBBox(pts: Point[]): {
  minX: number
  minY: number
  maxX: number
  maxY: number
  width: number
  height: number
} {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const p of pts) {
    minX = Math.min(minX, p.x)
    minY = Math.min(minY, p.y)
    maxX = Math.max(maxX, p.x)
    maxY = Math.max(maxY, p.y)
  }
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY }
}

export function centroid(pts: Point[]): Point {
  let x = 0
  let y = 0
  for (const p of pts) {
    x += p.x
    y += p.y
  }
  const n = Math.max(1, pts.length)
  return { x: x / n, y: y / n }
}

export function convexHull(points: Point[]): Point[] {
  const sorted = points.slice().sort((a, b) => (a.x === b.x ? a.y - b.y : a.x - b.x))
  const uniq: Point[] = []
  for (const p of sorted) {
    const last = uniq[uniq.length - 1]
    if (!last || last.x !== p.x || last.y !== p.y) uniq.push(p)
  }
  if (uniq.length <= 2) return uniq
  const lower: Point[] = []
  for (const p of uniq) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop()
    lower.push(p)
  }
  const upper: Point[] = []
  for (let i = uniq.length - 1; i >= 0; i--) {
    const p = uniq[i]
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop()
    upper.push(p)
  }
  lower.pop()
  upper.pop()
  return lower.concat(upper)
}

export function pointLineDistance(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len = Math.hypot(dx, dy)
  if (len < 1e-9) return dist(p, a)
  return Math.abs(dx * (a.y - p.y) - dy * (a.x - p.x)) / len
}

export function pointSegmentDistance(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len2 = dx * dx + dy * dy
  if (len2 < 1e-12) return dist(p, a)
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2
  t = Math.max(0, Math.min(1, t))
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy))
}

function rdpOpen(pts: Point[], epsilon: number): Point[] {
  if (pts.length < 3) return pts.slice()
  let maxD = 0
  let index = 0
  const end = pts.length - 1
  for (let i = 1; i < end; i++) {
    const d = pointLineDistance(pts[i], pts[0], pts[end])
    if (d > maxD) {
      maxD = d
      index = i
    }
  }
  if (maxD > epsilon) {
    const left = rdpOpen(pts.slice(0, index + 1), epsilon)
    const right = rdpOpen(pts.slice(index), epsilon)
    return left.slice(0, -1).concat(right)
  }
  return [pts[0], pts[end]]
}

export function simplifyClosed(points: Point[], epsilon: number): Point[] {
  let pts = points
  if (
    pts.length > 1 &&
    pts[0].x === pts[pts.length - 1].x &&
    pts[0].y === pts[pts.length - 1].y
  ) {
    pts = pts.slice(0, -1)
  }
  if (pts.length <= 2) return pts.slice()
  const n = pts.length
  let maxD = -1
  let ia = 0
  let ib = 1
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const d = dist(pts[i], pts[j])
      if (d > maxD) {
        maxD = d
        ia = i
        ib = j
      }
    }
  }
  const chain: Point[][] = [[], []]
  const starts = [ia, ib]
  const ends = [ib, ia]
  for (let c = 0; c < 2; c++) {
    let i = starts[c]
    chain[c].push(pts[i])
    while (i !== ends[c]) {
      i = (i + 1) % n
      chain[c].push(pts[i])
    }
  }
  const s1 = rdpOpen(chain[0], epsilon)
  const s2 = rdpOpen(chain[1], epsilon)
  return s1.slice(0, -1).concat(s2.slice(0, -1))
}

export function fitLine(pts: Point[]): Line | null {
  if (pts.length < 2) return null
  let cx = 0
  let cy = 0
  for (const p of pts) {
    cx += p.x
    cy += p.y
  }
  cx /= pts.length
  cy /= pts.length
  let xx = 0
  let xy = 0
  let yy = 0
  for (const p of pts) {
    const x = p.x - cx
    const y = p.y - cy
    xx += x * x
    xy += x * y
    yy += y * y
  }
  const theta = 0.5 * Math.atan2(2 * xy, xx - yy)
  const dx = Math.cos(theta)
  const dy = Math.sin(theta)
  const a = -dy
  const b = dx
  const c = -(a * cx + b * cy)
  return { a, b, c }
}

export function intersectLines(l1: Line, l2: Line): Point | null {
  const det = l1.a * l2.b - l2.a * l1.b
  if (Math.abs(det) < 1e-10) return null
  const x = (-l1.c * l2.b + l1.b * l2.c) / det
  const y = (-l1.a * l2.c + l1.c * l2.a) / det
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null
  return { x, y }
}

function orient(a: Point, b: Point, c: Point): number {
  return cross(a, b, c)
}

export function segmentsIntersect(a: Point, b: Point, c: Point, d: Point): boolean {
  const o1 = orient(a, b, c)
  const o2 = orient(a, b, d)
  const o3 = orient(c, d, a)
  const o4 = orient(c, d, b)
  if (o1 === 0 || o2 === 0 || o3 === 0 || o4 === 0) return false
  return o1 > 0 !== o2 > 0 && o3 > 0 !== o4 > 0
}

export function polygonSelfIntersects(pts: Point[]): boolean {
  const n = pts.length
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const adjacent = Math.abs(i - j) <= 1 || (i === 0 && j === n - 1) || (j === 0 && i === n - 1)
      if (adjacent) continue
      if (segmentsIntersect(pts[i], pts[(i + 1) % n], pts[j], pts[(j + 1) % n])) return true
    }
  }
  return false
}

export function pointInPolygon(p: Point, poly: Point[]): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x
    const yi = poly[i].y
    const xj = poly[j].x
    const yj = poly[j].y
    const hit = yi > p.y !== yj > p.y && p.x < ((xj - xi) * (p.y - yi)) / (yj - yi + 0) + xi
    if (hit) inside = !inside
  }
  return inside
}

export function circlePoints(cx: number, cy: number, r: number, n = 32): Point[] {
  const pts: Point[] = []
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2
    pts.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) })
  }
  return pts
}

export function withWinding(pts: Point[], ccw: boolean): Point[] {
  const positive = polygonArea(pts) > 0
  if (positive === ccw) return pts.slice()
  return pts.slice().reverse()
}

export function angleDeg(a: Point, b: Point, c: Point): number {
  const v1x = a.x - b.x
  const v1y = a.y - b.y
  const v2x = c.x - b.x
  const v2y = c.y - b.y
  const d1 = Math.hypot(v1x, v1y)
  const d2 = Math.hypot(v2x, v2y)
  if (d1 < 1e-9 || d2 < 1e-9) return 0
  const cos = Math.min(1, Math.max(-1, (v1x * v2x + v1y * v2y) / (d1 * d2)))
  return (Math.acos(cos) * 180) / Math.PI
}
