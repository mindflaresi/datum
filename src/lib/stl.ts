import type { MeshData } from './extrude.ts'

export function yUpToZUp(x: number, y: number, z: number): [number, number, number] {
  return [x, -z, y]
}

export function zUpToYUp(x: number, y: number, z: number): [number, number, number] {
  return [x, z, -y]
}

function faceNormal(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  cx: number,
  cy: number,
  cz: number,
): [number, number, number] {
  const ux = bx - ax
  const uy = by - ay
  const uz = bz - az
  const vx = cx - ax
  const vy = cy - ay
  const vz = cz - az
  let nx = uy * vz - uz * vy
  let ny = uz * vx - ux * vz
  let nz = ux * vy - uy * vx
  const len = Math.hypot(nx, ny, nz) || 1
  nx /= len
  ny /= len
  nz /= len
  return [nx, ny, nz]
}

/** Binary STL, millimeters, Z-up, the convention Cura and the Ender 3 V2 expect. */
export function meshToStl(mesh: MeshData): ArrayBuffer {
  const n = mesh.indices.length / 3
  const buf = new ArrayBuffer(84 + n * 50)
  const view = new DataView(buf)
  const header = 'DATUM mm Z-up'
  for (let i = 0; i < 80; i++) view.setUint8(i, i < header.length ? header.charCodeAt(i) : 0)
  view.setUint32(80, n, true)
  let o = 84
  const p = mesh.positions
  for (let t = 0; t < n; t++) {
    const ia = mesh.indices[t * 3] * 3
    const ib = mesh.indices[t * 3 + 1] * 3
    const ic = mesh.indices[t * 3 + 2] * 3
    const a = yUpToZUp(p[ia], p[ia + 1], p[ia + 2])
    const b = yUpToZUp(p[ib], p[ib + 1], p[ib + 2])
    const c = yUpToZUp(p[ic], p[ic + 1], p[ic + 2])
    const normal = faceNormal(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2])
    for (const v of normal) {
      view.setFloat32(o, v, true)
      o += 4
    }
    for (const vert of [a, b, c]) {
      for (const v of vert) {
        view.setFloat32(o, v, true)
        o += 4
      }
    }
    view.setUint16(o, 0, true)
    o += 2
  }
  return buf
}

export function isBinaryStl(buf: ArrayBuffer): boolean {
  if (buf.byteLength < 84) return false
  const tris = new DataView(buf).getUint32(80, true)
  if (!Number.isFinite(tris) || tris < 0) return false
  return buf.byteLength === 84 + tris * 50
}

/** Positions are returned in the file's own coordinates. */
export function parseStl(buf: ArrayBuffer): MeshData {
  if (isBinaryStl(buf)) {
    const view = new DataView(buf)
    const n = view.getUint32(80, true)
    const positions = new Float32Array(n * 9)
    const indices = new Uint32Array(n * 3)
    let o = 84
    for (let t = 0; t < n; t++) {
      o += 12
      for (let v = 0; v < 3; v++) {
        const base = (t * 3 + v) * 3
        positions[base] = view.getFloat32(o, true)
        o += 4
        positions[base + 1] = view.getFloat32(o, true)
        o += 4
        positions[base + 2] = view.getFloat32(o, true)
        o += 4
        indices[t * 3 + v] = t * 3 + v
      }
      o += 2
    }
    return { positions, indices }
  }
  const text = new TextDecoder().decode(buf)
  const positions: number[] = []
  const re = /vertex\s+([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)\s+([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)\s+([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)/g
  let match: RegExpExecArray | null
  while ((match = re.exec(text))) {
    positions.push(Number(match[1]), Number(match[2]), Number(match[3]))
  }
  const indices = new Uint32Array(positions.length / 3)
  for (let i = 0; i < indices.length; i++) indices[i] = i
  return { positions: new Float32Array(positions), indices }
}

export function meshToObj(mesh: MeshData): string {
  const lines = ['# Datum OBJ millimeters Z-up']
  const p = mesh.positions
  for (let i = 0; i < p.length; i += 3) {
    const [x, y, z] = yUpToZUp(p[i], p[i + 1], p[i + 2])
    lines.push(`v ${x} ${y} ${z}`)
  }
  for (let i = 0; i < mesh.indices.length; i += 3) {
    lines.push(`f ${mesh.indices[i] + 1} ${mesh.indices[i + 1] + 1} ${mesh.indices[i + 2] + 1}`)
  }
  return lines.join('\n') + '\n'
}

export function parseObj(text: string): MeshData {
  const vs: number[] = []
  const idx: number[] = []
  for (const raw of text.split(/\r?\n/)) {
    const s = raw.trim()
    if (s.startsWith('v ')) {
      const parts = s.split(/\s+/)
      vs.push(Number(parts[1]), Number(parts[2]), Number(parts[3]))
    } else if (s.startsWith('f ')) {
      const ids = s
        .split(/\s+/)
        .slice(1)
        .map((part) => {
          const i = Number.parseInt(part.split('/')[0] ?? '', 10)
          if (!Number.isFinite(i) || i === 0) return -1
          return i < 0 ? vs.length / 3 + i : i - 1
        })
      if (ids.some((i) => i < 0)) continue
      for (let k = 1; k < ids.length - 1; k++) idx.push(ids[0], ids[k], ids[k + 1])
    }
  }
  return { positions: new Float32Array(vs), indices: new Uint32Array(idx) }
}
