import type { Calibration } from './calibrate.ts'
import { imageToWorld } from './calibrate.ts'
import type { Point } from './geometry.ts'

export const MM_PER_IN = 25.4

export const KNOWN_LENGTHS = [
  { id: 'card-long', label: 'Bank card, long edge', mm: 85.6 },
  { id: 'card-short', label: 'Bank card, short edge', mm: 53.98 },
  { id: 'quarter', label: 'US quarter diameter', mm: 24.26 },
  { id: 'penny', label: 'US penny diameter', mm: 19.05 },
  { id: 'euro', label: '€1 coin diameter', mm: 23.25 },
  { id: 'inch', label: '1 inch', mm: 25.4 },
] as const

export function formatMm(mm: number, digits = 2): string {
  if (!Number.isFinite(mm)) return '—'
  return mm.toFixed(digits)
}

export function formatIn(mm: number): string {
  if (!Number.isFinite(mm)) return '—'
  return (mm / MM_PER_IN).toFixed(3)
}

/**
 * Pull a point that sits above the sheet back toward the camera nadir.
 * The camera is assumed to be directly above the sheet origin.
 * Observed sheet intersection × (cameraHeight − featureHeight) / cameraHeight.
 */
export function applyParallax(point: Point, cameraHeightMm: number, featureHeightMm: number): Point {
  if (!(cameraHeightMm > featureHeightMm + 0.5) || !(featureHeightMm > 0)) return point
  const k = (cameraHeightMm - featureHeightMm) / cameraHeightMm
  return { x: point.x * k, y: point.y * k }
}

export function estimateUncertainty(args: {
  distanceMm: number
  reprojMm: number
  method: Calibration['method']
  mmPerPx: number
  /** One-endpoint uncertainty in source-image pixels. */
  placementPx: number
  rulerVerified: boolean
  parallaxMissMm: number
}): number {
  const tap = args.mmPerPx * args.placementPx * Math.SQRT2
  const fit =
    args.method === 'aruco'
      ? Math.max(args.reprojMm, 0.05) * 1.5
      : args.method === 'corners'
        ? 0.6
        : args.distanceMm * 0.02
  const print = (args.rulerVerified ? 0.004 : 0.015) * args.distanceMm
  const perspective = args.method === 'distance' ? args.distanceMm * 0.015 : 0
  const para = args.parallaxMissMm
  return Math.sqrt(tap * tap + fit * fit + print * print + perspective * perspective + para * para)
}

export function measureSegment(
  cal: Calibration,
  aImg: Point,
  bImg: Point,
  opts: {
    placementPx: number
    rulerVerified: boolean
    cameraHeightMm?: number
    featureHeightMm?: number
  },
): { distanceMm: number; uncertaintyMm: number; aWorld: Point | null; bWorld: Point | null } | null {
  const px = Math.hypot(aImg.x - bImg.x, aImg.y - bImg.y)
  if (px < 0.5) return null

  if (!cal.homography) {
    if (!cal.mmPerPx) return null
    const distanceMm = px * cal.mmPerPx * cal.scaleAdjust
    const uncertaintyMm = estimateUncertainty({
      distanceMm,
      reprojMm: 0,
      method: 'distance',
      mmPerPx: cal.mmPerPx * cal.scaleAdjust,
      placementPx: opts.placementPx,
      rulerVerified: opts.rulerVerified,
      parallaxMissMm: 0,
    })
    return { distanceMm, uncertaintyMm, aWorld: null, bWorld: null }
  }

  const aw = imageToWorld(cal, aImg)
  const bw = imageToWorld(cal, bImg)
  if (!aw || !bw) return null
  const raw = Math.hypot(aw.x - bw.x, aw.y - bw.y)
  const cam = opts.cameraHeightMm ?? 0
  const feat = opts.featureHeightMm ?? 0
  const a = applyParallax(aw, cam, feat)
  const b = applyParallax(bw, cam, feat)
  const distanceMm = Math.hypot(a.x - b.x, a.y - b.y)
  const mid = { x: (aImg.x + bImg.x) / 2, y: (aImg.y + bImg.y) / 2 }
  const p0 = imageToWorld(cal, mid)
  const p1 = imageToWorld(cal, { x: mid.x + 1, y: mid.y })
  const mmPerPx = p0 && p1 ? Math.hypot(p0.x - p1.x, p0.y - p1.y) : raw / px
  const uncertaintyMm = estimateUncertainty({
    distanceMm,
    reprojMm: cal.reprojMm,
    method: cal.method,
    mmPerPx,
    placementPx: opts.placementPx,
    rulerVerified: opts.rulerVerified,
    parallaxMissMm: feat > 0 ? 0.25 * Math.abs(raw - distanceMm) : 0,
  })
  return { distanceMm, uncertaintyMm, aWorld: a, bWorld: b }
}

/** Scale tweak that makes the image segment read `knownMm` on the current calibration. */
export function scaleAdjustForKnown(cal: Calibration, aImg: Point, bImg: Point, knownMm: number): number | null {
  const base = measureSegment({ ...cal, scaleAdjust: 1 }, aImg, bImg, { placementPx: 1, rulerVerified: true })
  if (!base || base.distanceMm <= 1e-6 || !(knownMm > 0)) return null
  return knownMm / base.distanceMm
}

export function printerCompensation(expectedMm: number, printedMm: number): number | null {
  if (!(expectedMm > 0) || !(printedMm > 0)) return null
  return expectedMm / printedMm
}
