import type { MeshData } from './extrude.ts'

export const ENDER_3_V2 = {
  name: 'Creality Ender 3 V2',
  bedWidth: 220,
  bedDepth: 220,
  height: 250,
  nozzle: 0.4,
  comfortable: 210,
} as const

export type Transform = {
  scale: number
  rotX: number
  rotY: number
  rotZ: number
  printerComp: number
}

export const IDENTITY_TRANSFORM: Transform = {
  scale: 1,
  rotX: 0,
  rotY: 0,
  rotZ: 0,
  printerComp: 1,
}

export type Bounds = {
  minX: number
  minY: number
  minZ: number
  maxX: number
  maxY: number
  maxZ: number
  sx: number
  sy: number
  sz: number
}

function rotX(a: number, x: number, y: number, z: number): [number, number, number] {
  const c = Math.cos(a)
  const s = Math.sin(a)
  return [x, c * y - s * z, s * y + c * z]
}
function rotY(a: number, x: number, y: number, z: number): [number, number, number] {
  const c = Math.cos(a)
  const s = Math.sin(a)
  return [c * x + s * z, y, -s * x + c * z]
}
function rotZ(a: number, x: number, y: number, z: number): [number, number, number] {
  const c = Math.cos(a)
  const s = Math.sin(a)
  return [c * x - s * y, s * x + c * y, z]
}

/** Scale, then Rx, then Ry, then Rz. Y is up. */
export function transformPoint(x: number, y: number, z: number, t: Transform): [number, number, number] {
  let X = x * t.scale
  let Y = y * t.scale
  let Z = z * t.scale
  ;[X, Y, Z] = rotX(t.rotX, X, Y, Z)
  ;[X, Y, Z] = rotY(t.rotY, X, Y, Z)
  ;[X, Y, Z] = rotZ(t.rotZ, X, Y, Z)
  return [X, Y, Z]
}

export function inverseTransformPoint(x: number, y: number, z: number, t: Transform): [number, number, number] {
  let X = x
  let Y = y
  let Z = z
  ;[X, Y, Z] = rotZ(-t.rotZ, X, Y, Z)
  ;[X, Y, Z] = rotY(-t.rotY, X, Y, Z)
  ;[X, Y, Z] = rotX(-t.rotX, X, Y, Z)
  const s = t.scale || 1
  return [X / s, Y / s, Z / s]
}

export function boundsOf(positions: Float32Array, t: Transform = IDENTITY_TRANSFORM): Bounds {
  let minX = Infinity
  let minY = Infinity
  let minZ = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  let maxZ = -Infinity
  for (let i = 0; i < positions.length; i += 3) {
    const [x, y, z] = transformPoint(positions[i], positions[i + 1], positions[i + 2], t)
    minX = Math.min(minX, x)
    minY = Math.min(minY, y)
    minZ = Math.min(minZ, z)
    maxX = Math.max(maxX, x)
    maxY = Math.max(maxY, y)
    maxZ = Math.max(maxZ, z)
  }
  if (!Number.isFinite(minX)) {
    return { minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0, sx: 0, sy: 0, sz: 0 }
  }
  return { minX, minY, minZ, maxX, maxY, maxZ, sx: maxX - minX, sy: maxY - minY, sz: maxZ - minZ }
}

export function seatShift(bounds: Bounds): { x: number; y: number; z: number } {
  return {
    x: -((bounds.minX + bounds.maxX) / 2),
    y: -bounds.minY,
    z: -((bounds.minZ + bounds.maxZ) / 2),
  }
}

export type BedFit = {
  fits: boolean
  tight: boolean
  width: number
  depth: number
  height: number
  note: string
}

export function bedFit(bounds: Bounds, comp = 1): BedFit {
  const width = bounds.sx * comp
  const depth = bounds.sz * comp
  const height = bounds.sy * comp
  const fits = width <= ENDER_3_V2.bedWidth + 1e-4 && depth <= ENDER_3_V2.bedDepth + 1e-4 && height <= ENDER_3_V2.height + 1e-4
  const tight = fits && (width > ENDER_3_V2.comfortable || depth > ENDER_3_V2.comfortable || height > 240)
  let note = 'Fits the Ender 3 V2.'
  if (!fits) {
    const bits: string[] = []
    if (width > ENDER_3_V2.bedWidth) bits.push(`${width.toFixed(1)} mm wide`)
    if (depth > ENDER_3_V2.bedDepth) bits.push(`${depth.toFixed(1)} mm deep`)
    if (height > ENDER_3_V2.height) bits.push(`${height.toFixed(1)} mm tall`)
    note = `Doesn't fit: ${bits.join(', ')}. The bed is 220 × 220 × 250 mm.`
  } else if (tight) {
    note = 'Fits, but leave room for a skirt — aim under 210 mm on the bed.'
  }
  return { fits, tight, width, depth, height, note }
}

export type Orientation = {
  rotX: number
  rotY: number
  rotZ: number
  fits: boolean
  tight: boolean
  width: number
  depth: number
  height: number
}

export function orientForBed(positions: Float32Array, scale: number): Orientation {
  const quarters = [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2]
  let best: Orientation | null = null
  let bestKey: [number, number, number] | null = null
  for (const rotX of quarters) {
    for (const rotY of quarters) {
      for (const rotZ of quarters) {
        const b = boundsOf(positions, { scale, rotX, rotY, rotZ, printerComp: 1 })
        const fit = bedFit(b)
        const overflow = Math.max(
          b.sx / ENDER_3_V2.bedWidth,
          b.sz / ENDER_3_V2.bedDepth,
          b.sy / ENDER_3_V2.height,
        )
        const key: [number, number, number] = fit.fits ? [0, b.sy, b.sx * b.sz] : [1, overflow, b.sy]
        const better =
          !bestKey ||
          key[0] < bestKey[0] ||
          (key[0] === bestKey[0] && key[1] < bestKey[1] - 1e-6) ||
          (key[0] === bestKey[0] && Math.abs(key[1] - bestKey[1]) <= 1e-6 && key[2] < bestKey[2])
        if (better) {
          bestKey = key
          best = { rotX, rotY, rotZ, fits: fit.fits, tight: fit.tight, width: fit.width, depth: fit.depth, height: fit.height }
        }
      }
    }
  }
  return best!
}

export function transformedDistance(
  a: [number, number, number],
  b: [number, number, number],
  t: Transform,
): number {
  const A = transformPoint(a[0], a[1], a[2], t)
  const B = transformPoint(b[0], b[1], b[2], t)
  return Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2])
}

export function scaleToMatch(baseDistance: number, knownMm: number): number | null {
  if (!(baseDistance > 1e-9) || !(knownMm > 0)) return null
  return knownMm / baseDistance
}

/** Bake scale, rotation, bed seating, and optional printer compensation into a copy. */
export function bakeForExport(mesh: MeshData, t: Transform): MeshData {
  const bounds = boundsOf(mesh.positions, t)
  const seat = seatShift(bounds)
  const comp = t.printerComp || 1
  const positions = new Float32Array(mesh.positions.length)
  for (let i = 0; i < mesh.positions.length; i += 3) {
    const [x, y, z] = transformPoint(mesh.positions[i], mesh.positions[i + 1], mesh.positions[i + 2], t)
    positions[i] = (x + seat.x) * comp
    positions[i + 1] = (y + seat.y) * comp
    positions[i + 2] = (z + seat.z) * comp
  }
  return { positions, indices: mesh.indices }
}

export function longestSide(positions: Float32Array): number {
  const b = boundsOf(positions)
  return Math.max(b.sx, b.sy, b.sz)
}

export function scalePositions(positions: Float32Array, factor: number): Float32Array {
  const out = new Float32Array(positions.length)
  for (let i = 0; i < positions.length; i++) out[i] = positions[i] * factor
  return out
}

export function boxPositions(sx: number, sy: number, sz: number): Float32Array {
  const pts: number[] = []
  for (const x of [0, sx]) for (const y of [0, sy]) for (const z of [0, sz]) pts.push(x, y, z)
  return new Float32Array(pts)
}
