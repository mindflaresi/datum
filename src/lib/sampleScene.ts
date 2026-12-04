import { markerCellWhite } from './markerDraw.ts'
import { applyH, computeHomography, invert3 } from './homography.ts'
import type { Point } from './geometry.ts'

export const DEMO_PART = {
  x0: -30,
  y0: -20,
  x1: 30,
  y1: 20,
  height: 8,
  holeR: 5,
  holeX: 15,
  holeY: 0,
}

export type SheetPhoto = {
  rgba: Uint8ClampedArray
  width: number
  height: number
  topEdgeImg: [Point, Point]
}

function shade(worldX: number, worldY: number): [number, number, number] | null {
  for (const id of [0, 1, 2, 3]) {
    const cell = markerCellWhite(id, worldX, worldY)
    if (cell === true) return [250, 250, 248]
    if (cell === false) return [8, 8, 10]
  }
  const inPart =
    worldX >= DEMO_PART.x0 &&
    worldX <= DEMO_PART.x1 &&
    worldY >= DEMO_PART.y0 &&
    worldY <= DEMO_PART.y1 &&
    (worldX - DEMO_PART.holeX) ** 2 + (worldY - DEMO_PART.holeY) ** 2 > DEMO_PART.holeR ** 2
  if (inPart) return [34, 36, 40]
  if (worldY >= 96 && worldY <= 101.2 && worldX >= -25 && worldX <= 25) return [12, 12, 12]
  if (isTick(worldX, worldY)) return [12, 12, 12]
  return null
}

function isTick(x: number, y: number): boolean {
  const corners = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ]
  for (const [sx, sy] of corners) {
    const cx = 50 * sx
    const cy = 50 * sy
    const ix = -sx
    const iy = -sy
    const alongX = (x - cx) * ix
    const alongY = (y - cy) * iy
    const acrossX = Math.abs((x - cx) * sy)
    const acrossY = Math.abs((y - cy) * sx)
    const horiz = alongX >= 0 && alongX <= 8 && acrossY <= 1.15 && Math.abs(y - cy) <= 1.15
    const vert = alongY >= 0 && alongY <= 8 && acrossX <= 1.15 && Math.abs(x - cx) <= 1.15
    if (horiz || vert) return true
  }
  return false
}

function boxBlur(rgba: Uint8ClampedArray, w: number, h: number, radius: number) {
  if (radius <= 0) return
  const copy = rgba.slice()
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let r = 0
      let g = 0
      let b = 0
      let n = 0
      for (let dy = -radius; dy <= radius; dy++) {
        const yy = y + dy
        if (yy < 0 || yy >= h) continue
        for (let dx = -radius; dx <= radius; dx++) {
          const xx = x + dx
          if (xx < 0 || xx >= w) continue
          const i = (yy * w + xx) * 4
          r += copy[i]
          g += copy[i + 1]
          b += copy[i + 2]
          n++
        }
      }
      const o = (y * w + x) * 4
      rgba[o] = r / n
      rgba[o + 1] = g / n
      rgba[o + 2] = b / n
    }
  }
}

export function renderSheetPhoto(opts?: {
  width?: number
  height?: number
  keystone?: boolean
  noise?: number
  gradient?: boolean
  blur?: number
}): SheetPhoto {
  const width = opts?.width ?? 960
  const height = opts?.height ?? 1280
  const world = [
    { x: -100, y: -100 },
    { x: 100, y: -100 },
    { x: 100, y: 120 },
    { x: -100, y: 120 },
  ]
  const image = opts?.keystone
    ? [
        { x: width * 0.12, y: height * 0.1 },
        { x: width * 0.88, y: height * 0.13 },
        { x: width * 0.9, y: height * 0.86 },
        { x: width * 0.08, y: height * 0.82 },
      ]
    : [
        { x: width * 0.08, y: height * 0.06 },
        { x: width * 0.92, y: height * 0.06 },
        { x: width * 0.92, y: height * 0.94 },
        { x: width * 0.08, y: height * 0.94 },
      ]
  const worldToImage = computeHomography(world, image)
  if (!worldToImage) throw new Error('Sample camera is degenerate.')
  const imageToWorld = invert3(worldToImage)
  if (!imageToWorld) throw new Error('Sample camera has no inverse.')
  const rgba = new Uint8ClampedArray(width * height * 4)
  const noiseAmp = opts?.noise ?? 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const worldPt = applyH(imageToWorld, x + 0.5, y + 0.5)
      const ink = shade(worldPt.x, worldPt.y)
      let r = ink ? ink[0] : 236
      let g = ink ? ink[1] : 233
      let b = ink ? ink[2] : 224
      if (opts?.gradient) {
        const k = 0.78 + 0.36 * (x / width)
        r *= k
        g *= k
        b *= k
      }
      if (noiseAmp) {
        let n = (y * width + x) * 374761393 + 17
        n = (n ^ (n >> 13)) * 1274126177
        const j = ((((n ^ (n >> 16)) & 255) / 255) - 0.5) * noiseAmp
        r += j
        g += j
        b += j
      }
      const i = (y * width + x) * 4
      rgba[i] = Math.max(0, Math.min(255, r))
      rgba[i + 1] = Math.max(0, Math.min(255, g))
      rgba[i + 2] = Math.max(0, Math.min(255, b))
      rgba[i + 3] = 255
    }
  }
  if (opts?.blur) boxBlur(rgba, width, height, opts.blur)
  const topA = applyH(worldToImage, DEMO_PART.x0, DEMO_PART.y0)
  const topB = applyH(worldToImage, DEMO_PART.x1, DEMO_PART.y0)
  return { rgba, width, height, topEdgeImg: [topA, topB] }
}
