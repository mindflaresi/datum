import earcut from 'earcut'
import {
  pointInPolygon,
  pointSegmentDistance,
  pointsBBox,
  polygonSelfIntersects,
  withWinding,
  type Point,
} from './geometry.ts'

export type MeshData = {
  positions: Float32Array
  indices: Uint32Array
}

export function signedVolume(positions: Float32Array, indices: Uint32Array): number {
  let v = 0
  for (let i = 0; i < indices.length; i += 3) {
    const ia = indices[i] * 3
    const ib = indices[i + 1] * 3
    const ic = indices[i + 2] * 3
    const ax = positions[ia]
    const ay = positions[ia + 1]
    const az = positions[ia + 2]
    const bx = positions[ib]
    const by = positions[ib + 1]
    const bz = positions[ib + 2]
    const cx = positions[ic]
    const cy = positions[ic + 1]
    const cz = positions[ic + 2]
    v += ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)
  }
  return v / 6
}

export function edgeUseCounts(indices: Uint32Array): Map<string, number> {
  const counts = new Map<string, number>()
  for (let i = 0; i < indices.length; i += 3) {
    const tri = [indices[i], indices[i + 1], indices[i + 2]]
    for (let e = 0; e < 3; e++) {
      const a = tri[e]
      const b = tri[(e + 1) % 3]
      const key = a < b ? `${a}_${b}` : `${b}_${a}`
      counts.set(key, (counts.get(key) ?? 0) + 1)
    }
  }
  return counts
}

export function extrudePolygon(outerIn: Point[], holesIn: Point[][], height: number): MeshData {
  if (outerIn.length < 3) throw new Error('An outline needs at least 3 points.')
  if (!(height > 0)) throw new Error('Height has to be greater than zero.')
  const outer = withWinding(outerIn, true)
  const holes = holesIn.map((hole) => withWinding(hole, false))
  const rings = [outer, ...holes]
  const positions: number[] = []
  const bStarts: number[] = []
  const tStarts: number[] = []
  const addRing = (ring: Point[], y: number) => {
    const start = positions.length / 3
    for (const p of ring) positions.push(p.x, y, p.y)
    return start
  }
  for (const ring of rings) bStarts.push(addRing(ring, 0))
  for (const ring of rings) tStarts.push(addRing(ring, height))

  const flat: number[] = []
  const holeIdx: number[] = []
  for (let r = 0; r < rings.length; r++) {
    if (r > 0) holeIdx.push(flat.length / 2)
    for (const p of rings[r]) flat.push(p.x, p.y)
  }
  const tris = earcut(flat, holeIdx, 2)
  const indices: number[] = []
  const bottomBase = bStarts[0]
  const topBase = tStarts[0]
  for (let i = 0; i < tris.length; i += 3) {
    const a = tris[i]
    const b = tris[i + 1]
    const c = tris[i + 2]
    indices.push(topBase + a, topBase + b, topBase + c)
    indices.push(bottomBase + a, bottomBase + c, bottomBase + b)
  }
  for (let r = 0; r < rings.length; r++) {
    const n = rings[r].length
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n
      const b0 = bStarts[r] + i
      const b1 = bStarts[r] + j
      const t0 = tStarts[r] + i
      const t1 = tStarts[r] + j
      indices.push(b0, b1, t1, b0, t1, t0)
    }
  }
  const pos = new Float32Array(positions)
  const idx = new Uint32Array(indices)
  if (signedVolume(pos, idx) < 0) {
    for (let i = 0; i < idx.length; i += 3) {
      const tmp = idx[i + 1]
      idx[i + 1] = idx[i + 2]
      idx[i + 2] = tmp
    }
  }
  return { positions: pos, indices: idx }
}

export function outlineProblems(outer: Point[], holes: Point[][], height: number): string[] {
  const problems: string[] = []
  if (outer.length < 3) problems.push('The outline needs at least three points.')
  if (!(height > 0)) problems.push('Enter a height in millimeters.')
  if (outer.length >= 3 && polygonSelfIntersects(outer)) problems.push('The outline crosses itself.')
  for (const hole of holes) {
    if (hole.length < 3) {
      problems.push('A hole needs at least three points.')
      continue
    }
    if (polygonSelfIntersects(hole)) problems.push('A hole outline crosses itself.')
    if (outer.length >= 3 && hole.some((p) => !pointInPolygon(p, outer))) {
      problems.push('A hole sits outside the part.')
    }
  }
  return problems
}

export function nozzleWarnings(outer: Point[], holes: Point[][], height: number): string[] {
  const warnings: string[] = []
  if (height > 0 && height < 0.8) {
    warnings.push('Under 0.8 mm tall. A 0.4 mm nozzle and 0.2 mm layers will only get a couple of layers down.')
  }
  const bb = pointsBBox(outer)
  if (bb.width > 220 || bb.height > 220) {
    warnings.push('The footprint is larger than the Ender 3 V2 bed (220 × 220 mm).')
  }
  if (height > 250) warnings.push('Taller than the Ender 3 V2 can print (250 mm).')
  let minWall = Infinity
  for (const hole of holes) {
    const hb = pointsBBox(hole)
    const holeSize = Math.min(hb.width, hb.height)
    if (holeSize < 1.2) {
      warnings.push('A hole is under 1.2 mm. Print it solid and drill it, or open it up.')
    }
    for (const p of hole) {
      for (let i = 0; i < outer.length; i++) {
        minWall = Math.min(minWall, pointSegmentDistance(p, outer[i], outer[(i + 1) % outer.length]))
      }
    }
  }
  if (minWall < 0.8) {
    warnings.push('A wall is under 0.8 mm — two lines from a 0.4 mm nozzle. It may not stick.')
  }
  return warnings
}
