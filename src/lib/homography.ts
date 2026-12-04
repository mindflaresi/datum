import { polygonArea, type Point } from './geometry.ts'

export function applyH(H: number[], x: number, y: number): Point {
  const u = H[0] * x + H[1] * y + H[2]
  const v = H[3] * x + H[4] * y + H[5]
  const w = H[6] * x + H[7] * y + H[8]
  return { x: u / w, y: v / w }
}

export function mul3(A: number[], B: number[]): number[] {
  const C = new Array<number>(9).fill(0)
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      C[r * 3 + c] = A[r * 3] * B[c] + A[r * 3 + 1] * B[3 + c] + A[r * 3 + 2] * B[6 + c]
    }
  }
  return C
}

export function invert3(m: number[]): number[] | null {
  const a = m[0]
  const b = m[1]
  const c = m[2]
  const d = m[3]
  const e = m[4]
  const f = m[5]
  const g = m[6]
  const h = m[7]
  const i = m[8]
  const c00 = e * i - f * h
  const c01 = f * g - d * i
  const c02 = d * h - e * g
  const c10 = c * h - b * i
  const c11 = a * i - c * g
  const c12 = b * g - a * h
  const c20 = b * f - c * e
  const c21 = c * d - a * f
  const c22 = a * e - b * d
  const det = a * c00 + b * c01 + c * c02
  if (!Number.isFinite(det) || Math.abs(det) < 1e-14) return null
  const inv = 1 / det
  return [c00 * inv, c10 * inv, c20 * inv, c01 * inv, c11 * inv, c21 * inv, c02 * inv, c12 * inv, c22 * inv]
}

function normalize(pts: Point[]): { pts: Point[]; T: number[] } {
  const n = pts.length
  let cx = 0
  let cy = 0
  for (const p of pts) {
    cx += p.x
    cy += p.y
  }
  cx /= n
  cy /= n
  let mean = 0
  for (const p of pts) mean += Math.hypot(p.x - cx, p.y - cy)
  mean /= n
  const s = mean < 1e-9 ? 1 : Math.SQRT2 / mean
  const T = [s, 0, -s * cx, 0, s, -s * cy, 0, 0, 1]
  return {
    pts: pts.map((p) => ({ x: s * (p.x - cx), y: s * (p.y - cy) })),
    T,
  }
}

function degenerate(pts: Point[]): boolean {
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
  const span = Math.max(maxX - minX, maxY - minY)
  if (span < 1e-9) return true
  let maxArea = 0
  const step = Math.max(1, Math.floor(pts.length / 12))
  for (let i = 0; i < pts.length; i += step) {
    for (let j = i + step; j < pts.length; j += step) {
      for (let k = j + step; k < pts.length; k += step) {
        maxArea = Math.max(maxArea, Math.abs(polygonArea([pts[i], pts[j], pts[k]])))
      }
    }
  }
  return maxArea < span * span * 1e-6
}

function jacobiRotate(A: number[][], V: number[][], p: number, q: number) {
  const n = A.length
  const app = A[p][p]
  const aqq = A[q][q]
  const apq = A[p][q]
  if (Math.abs(apq) < 1e-18) return
  const tau = (aqq - app) / (2 * apq)
  const t = Math.sign(tau || 1) / (Math.abs(tau) + Math.sqrt(1 + tau * tau))
  const c = 1 / Math.sqrt(1 + t * t)
  const s = t * c
  A[p][p] = c * c * app - 2 * s * c * apq + s * s * aqq
  A[q][q] = s * s * app + 2 * s * c * apq + c * c * aqq
  A[p][q] = 0
  A[q][p] = 0
  for (let k = 0; k < n; k++) {
    if (k === p || k === q) continue
    const akp = A[k][p]
    const akq = A[k][q]
    A[k][p] = A[p][k] = c * akp - s * akq
    A[k][q] = A[q][k] = s * akp + c * akq
  }
  for (let k = 0; k < n; k++) {
    const vkp = V[k][p]
    const vkq = V[k][q]
    V[k][p] = c * vkp - s * vkq
    V[k][q] = s * vkp + c * vkq
  }
}

/** Cyclic Jacobi. Returns the eigenvector for the smallest eigenvalue of a symmetric matrix. */
function jacobiSmallest(S: number[][]): number[] {
  const n = S.length
  const A = S.map((row) => row.slice())
  const V = Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => (r === c ? 1 : 0)))
  for (let sweep = 0; sweep < 24; sweep++) {
    let max = 0
    for (let p = 0; p < n - 1; p++) {
      for (let q = p + 1; q < n; q++) max = Math.max(max, Math.abs(A[p][q]))
    }
    if (max < 1e-15) break
    for (let p = 0; p < n - 1; p++) {
      for (let q = p + 1; q < n; q++) jacobiRotate(A, V, p, q)
    }
  }
  let minI = 0
  for (let i = 1; i < n; i++) if (A[i][i] < A[minI][minI]) minI = i
  const vec = V.map((row) => row[minI])
  const norm = Math.hypot(...vec) || 1
  return vec.map((v) => v / norm)
}

/** Direct linear transform. Maps `src` points onto `dst`. */
export function computeHomography(src: Point[], dst: Point[]): number[] | null {
  if (src.length < 4 || src.length !== dst.length) return null
  if (degenerate(src) || degenerate(dst)) return null
  const ns = normalize(src)
  const nd = normalize(dst)
  const n = src.length
  const rows: number[][] = []
  for (let i = 0; i < n; i++) {
    const x = ns.pts[i].x
    const y = ns.pts[i].y
    const u = nd.pts[i].x
    const v = nd.pts[i].y
    rows.push([-x, -y, -1, 0, 0, 0, u * x, u * y, u])
    rows.push([0, 0, 0, -x, -y, -1, v * x, v * y, v])
  }
  const S = Array.from({ length: 9 }, () => new Array<number>(9).fill(0))
  for (const r of rows) {
    for (let i = 0; i < 9; i++) {
      for (let j = i; j < 9; j++) S[i][j] += r[i] * r[j]
    }
  }
  for (let i = 0; i < 9; i++) for (let j = 0; j < i; j++) S[i][j] = S[j][i]
  const h = jacobiSmallest(S)
  const TdInv = invert3(nd.T)
  if (!TdInv) return null
  let H = mul3(mul3(TdInv, h), ns.T)
  if (H.some((v) => !Number.isFinite(v))) return null
  if (Math.abs(H[8]) > 1e-12) {
    const s = H[8]
    H = H.map((v) => v / s)
  }
  return H
}

export function meanTransferError(H: number[], src: Point[], dst: Point[]): number {
  let sum = 0
  for (let i = 0; i < src.length; i++) {
    const p = applyH(H, src[i].x, src[i].y)
    sum += Math.hypot(p.x - dst[i].x, p.y - dst[i].y)
  }
  return sum / Math.max(1, src.length)
}

export function scaleHomography(H: number[], scale: number): number[] {
  return [scale * H[0], scale * H[1], scale * H[2], scale * H[3], scale * H[4], scale * H[5], H[6], H[7], H[8]]
}
