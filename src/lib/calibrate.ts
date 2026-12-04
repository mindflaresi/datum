import type { MarkerHit } from './detect.ts'
import type { Point } from './geometry.ts'
import { applyH, computeHomography, invert3, meanTransferError, scaleHomography } from './homography.ts'
import { innerCornersWorld, markerCornersWorld, sheetBounds } from './sheet.ts'

export type MarkerCornerSet = {
  id: number
  corners: [Point, Point, Point, Point]
}

export type Calibration = {
  method: 'aruco' | 'corners' | 'distance'
  /** Image pixels → sheet millimeters, before the fine scale tweak. */
  homography: number[] | null
  reprojMm: number
  markerIds: number[]
  markers: MarkerCornerSet[]
  printScale: number
  /** Extra uniform scale. 1 means "trust the sheet". */
  scaleAdjust: number
  mmPerPx: number | null
  refImg: [Point, Point] | null
  refMm: number | null
}

function fitMarkers(markers: MarkerCornerSet[], printScale: number): { H: number[]; err: number } | null {
  if (!markers.length) return null
  const img: Point[] = []
  const world: Point[] = []
  for (const marker of markers) {
    const wc = markerCornersWorld(marker.id, printScale)
    for (let i = 0; i < 4; i++) {
      img.push(marker.corners[i])
      world.push(wc[i])
    }
  }
  const H = computeHomography(img, world)
  if (!H) return null
  return { H, err: meanTransferError(H, img, world) }
}

export function calibrateAruco(hits: MarkerHit[], printScale: number): Calibration | null {
  const markers = hits.map((hit) => ({ id: hit.id, corners: hit.corners }))
  const full = fitMarkers(markers, printScale)
  if (!full) return null
  let chosenMarkers = markers
  let chosen = full
  if (markers.length >= 3 && full.err > 0.75) {
    let worst = 0
    let worstErr = -1
    for (let i = 0; i < markers.length; i++) {
      const wc = markerCornersWorld(markers[i].id, printScale)
      let err = 0
      for (let k = 0; k < 4; k++) {
        const p = applyH(full.H, markers[i].corners[k].x, markers[i].corners[k].y)
        err += Math.hypot(p.x - wc[k].x, p.y - wc[k].y)
      }
      err /= 4
      if (err > worstErr) {
        worstErr = err
        worst = i
      }
    }
    const subset = markers.filter((_, i) => i !== worst)
    const refit = fitMarkers(subset, printScale)
    if (refit && refit.err < chosen.err) {
      chosen = refit
      chosenMarkers = subset
    }
  }
  return {
    method: 'aruco',
    homography: chosen.H,
    reprojMm: chosen.err,
    markerIds: chosenMarkers.map((m) => m.id),
    markers: chosenMarkers,
    printScale,
    scaleAdjust: 1,
    mmPerPx: null,
    refImg: null,
    refMm: null,
  }
}

export function recalibrate(cal: Calibration, printScale: number): Calibration | null {
  if (cal.method === 'aruco' && cal.markers.length) {
    const hits: MarkerHit[] = cal.markers.map((m) => ({ id: m.id, corners: m.corners, contrast: 1 }))
    const next = calibrateAruco(hits, printScale)
    if (!next) return null
    next.scaleAdjust = cal.scaleAdjust
    return next
  }
  if (cal.method === 'corners' && cal.markers[0]) {
    const next = calibrateCorners(cal.markers[0].corners, printScale)
    if (!next) return null
    next.scaleAdjust = cal.scaleAdjust
    return next
  }
  return { ...cal, printScale }
}

export function calibrateCorners(
  corners: [Point, Point, Point, Point],
  printScale: number,
): Calibration | null {
  const world = innerCornersWorld(printScale)
  const H = computeHomography(corners, world)
  if (!H) return null
  return {
    method: 'corners',
    homography: H,
    reprojMm: meanTransferError(H, corners, world),
    markerIds: [],
    markers: [{ id: -1, corners }],
    printScale,
    scaleAdjust: 1,
    mmPerPx: null,
    refImg: null,
    refMm: null,
  }
}

export function calibrateDistance(a: Point, b: Point, knownMm: number): Calibration | null {
  const px = Math.hypot(b.x - a.x, b.y - a.y)
  if (px < 2 || !(knownMm > 0)) return null
  return {
    method: 'distance',
    homography: null,
    reprojMm: 0,
    markerIds: [],
    markers: [],
    printScale: 1,
    scaleAdjust: 1,
    mmPerPx: knownMm / px,
    refImg: [a, b],
    refMm: knownMm,
  }
}

export function imageToWorld(cal: Calibration, p: Point): Point | null {
  if (!cal.homography) return null
  const w = applyH(cal.homography, p.x, p.y)
  return { x: w.x * cal.scaleAdjust, y: w.y * cal.scaleAdjust }
}

export function worldToImage(cal: Calibration, p: Point): Point | null {
  if (!cal.homography) return null
  const inv = invert3(cal.homography)
  if (!inv) return null
  const s = cal.scaleAdjust || 1
  return applyH(inv, p.x / s, p.y / s)
}

export type OrthoImage = {
  rgba: Uint8ClampedArray
  width: number
  height: number
  pxPerMm: number
  bounds: { minX: number; minY: number; maxX: number; maxY: number }
}

export function warpOrtho(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  cal: Calibration,
  pxPerMm = 8,
): OrthoImage | null {
  if (!cal.homography) return null
  const bounds = sheetBounds(cal.printScale, cal.scaleAdjust)
  const dw = Math.max(2, Math.round((bounds.maxX - bounds.minX) * pxPerMm))
  const dh = Math.max(2, Math.round((bounds.maxY - bounds.minY) * pxPerMm))
  const H = scaleHomography(cal.homography, cal.scaleAdjust)
  const inv = invert3(H)
  if (!inv) return null
  const out = new Uint8ClampedArray(dw * dh * 4)
  for (let y = 0; y < dh; y++) {
    const wy = bounds.minY + (y + 0.5) / pxPerMm
    for (let x = 0; x < dw; x++) {
      const wx = bounds.minX + (x + 0.5) / pxPerMm
      const src = applyH(inv, wx, wy)
      const pi = (y * dw + x) * 4
      if (src.x < 0 || src.y < 0 || src.x >= width - 1 || src.y >= height - 1) continue
      const x0 = Math.floor(src.x)
      const y0 = Math.floor(src.y)
      const x1 = x0 + 1
      const y1 = y0 + 1
      const tx = src.x - x0
      const ty = src.y - y0
      const i00 = (y0 * width + x0) * 4
      const i10 = (y0 * width + x1) * 4
      const i01 = (y1 * width + x0) * 4
      const i11 = (y1 * width + x1) * 4
      for (let c = 0; c < 4; c++) {
        const v0 = rgba[i00 + c] * (1 - tx) + rgba[i10 + c] * tx
        const v1 = rgba[i01 + c] * (1 - tx) + rgba[i11 + c] * tx
        out[pi + c] = v0 * (1 - ty) + v1 * ty
      }
    }
  }
  return { rgba: out, width: dw, height: dh, pxPerMm, bounds }
}

export function orthoPixelToWorld(
  ortho: OrthoImage,
  x: number,
  y: number,
): Point {
  return {
    x: ortho.bounds.minX + x / ortho.pxPerMm,
    y: ortho.bounds.minY + y / ortho.pxPerMm,
  }
}

export function worldToOrthoPixel(ortho: OrthoImage, p: Point): Point {
  return {
    x: (p.x - ortho.bounds.minX) * ortho.pxPerMm,
    y: (p.y - ortho.bounds.minY) * ortho.pxPerMm,
  }
}
