import { markerCenter, MARKER_MM } from './sheet.ts'
import { markerGrid } from './markers.ts'

/** `true` white, `false` black, `null` outside the marker. */
export function markerCellWhite(id: number, x: number, y: number, printScale = 1): boolean | null {
  const c = markerCenter(id, printScale)
  const size = MARKER_MM * printScale
  const lx = x - (c.x - size / 2)
  const ly = y - (c.y - size / 2)
  if (lx < 0 || ly < 0 || lx >= size || ly >= size) return null
  const col = Math.min(5, Math.floor((lx / size) * 6))
  const row = Math.min(5, Math.floor((ly / size) * 6))
  return markerGrid(id)[row][col]
}
