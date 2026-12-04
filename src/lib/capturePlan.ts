export const AZIMUTHS = [0, 45, 90, 135, 180, 225, 270, 315] as const

export const RINGS = [
  {
    id: 'top',
    label: 'Top',
    hint: 'Hold the phone flat, directly above. Every marker stays in frame, and the part sits in the middle.',
  },
  {
    id: 'high',
    label: 'High',
    hint: 'A steep view, about 70° from the table. Keep the whole sheet visible.',
  },
  {
    id: 'mid',
    label: 'Mid',
    hint: 'About 45°. This is the ring RealityScan and Meshroom use the most.',
  },
  {
    id: 'low',
    label: 'Low',
    hint: 'Nearly from the side, about 20° up, so the vertical faces are in the photos.',
  },
] as const

export type RingId = (typeof RINGS)[number]['id']

export function coverage(photos: { ring: string; azimuth: number | null }[]): {
  score: number
  top: boolean
  low: number
  mid: number
  high: number
} {
  const uniq = (ring: string) =>
    new Set(photos.filter((p) => p.ring === ring && p.azimuth != null).map((p) => p.azimuth)).size
  const top = photos.some((p) => p.ring === 'top')
  const low = uniq('low')
  const mid = uniq('mid')
  const high = uniq('high')
  const score = (top ? 0.34 : 0) + Math.min(1, mid / 8) * 0.33 + Math.min(1, low / 8) * 0.18 + Math.min(1, high / 8) * 0.15
  return { score, top, low, mid, high }
}

export function suggestRing(betaDeg: number | null): RingId | null {
  if (betaDeg == null || !Number.isFinite(betaDeg)) return null
  const tilt = Math.abs(betaDeg)
  if (tilt < 18) return 'top'
  if (tilt < 35) return 'high'
  if (tilt < 58) return 'mid'
  return 'low'
}
