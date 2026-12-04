import type { Point } from './geometry.ts'

/** Outer black square of each printed marker, in millimeters at 100% scale. */
export const MARKER_MM = 30
/** Nominal center of each marker, measured from the sheet origin. */
export const MARKER_HALF_SPAN = 70
export const MARKER_IDS = [0, 1, 2, 3] as const
export const RULER_MM = 50
/** Half-size of the inner corner-mark square. The square is 100 mm across. */
export const INNER_HALF = 50

export type MarkerId = (typeof MARKER_IDS)[number]

/**
 * Physical size divided by the nominal size.
 * Enter the length your ruler reads on the printed 50 mm bar.
 */
export function printScaleOf(measuredRulerMm: number | null | undefined): number {
  if (measuredRulerMm == null || !Number.isFinite(measuredRulerMm) || measuredRulerMm <= 5) return 1
  return measuredRulerMm / RULER_MM
}

export function markerCenter(id: number, printScale = 1): Point {
  const s = MARKER_HALF_SPAN * printScale
  if (id === 0) return { x: -s, y: -s }
  if (id === 1) return { x: s, y: -s }
  if (id === 2) return { x: s, y: s }
  return { x: -s, y: s }
}

/** Canonical order: top-left, top-right, bottom-right, bottom-left. Y grows down the page. */
export function markerCornersWorld(id: number, printScale = 1): [Point, Point, Point, Point] {
  const c = markerCenter(id, printScale)
  const h = (MARKER_MM / 2) * printScale
  return [
    { x: c.x - h, y: c.y - h },
    { x: c.x + h, y: c.y - h },
    { x: c.x + h, y: c.y + h },
    { x: c.x - h, y: c.y + h },
  ]
}

export function innerCornersWorld(printScale = 1): [Point, Point, Point, Point] {
  const h = INNER_HALF * printScale
  return [
    { x: -h, y: -h },
    { x: h, y: -h },
    { x: h, y: h },
    { x: -h, y: h },
  ]
}

export function sheetBounds(printScale = 1, scaleAdjust = 1): {
  minX: number
  minY: number
  maxX: number
  maxY: number
} {
  const k = printScale * scaleAdjust
  return { minX: -96 * k, minY: -96 * k, maxX: 96 * k, maxY: 112 * k }
}
