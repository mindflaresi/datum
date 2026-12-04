/**
 * Datum's own 4×4 marker dictionary (not a claim of OpenCV DICT_4X4 ids).
 * A cell value of "1" is white. Patterns were picked so every rotation of every
 * marker stays at least Hamming distance 8 from the others, and no marker
 * matches a rotation of itself. The black border is added at draw time.
 */
export const MARKER_PATTERNS = [
  '0000000000111111',
  '0000010111000011',
  '0001011011110100',
  '0101110110011101',
] as const

const DICT = new Map<string, number>()
for (let id = 0; id < MARKER_PATTERNS.length; id++) DICT.set(MARKER_PATTERNS[id], id)

/** 6×6 grid including the black border. `true` means white. */
export function markerGrid(id: number): boolean[][] {
  const bits = MARKER_PATTERNS[id]
  if (!bits) throw new Error(`Unknown marker ${id}`)
  const grid = Array.from({ length: 6 }, () => Array<boolean>(6).fill(false))
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) grid[r + 1][c + 1] = bits[r * 4 + c] === '1'
  }
  return grid
}

export function lookupMarker(bits: string): number | undefined {
  return DICT.get(bits)
}

export function rotatePattern(bits: string): string {
  const g = [0, 1, 2, 3].map((i) => bits.slice(i * 4, i * 4 + 4).split(''))
  let out = ''
  for (let c = 0; c < 4; c++) for (let r = 3; r >= 0; r--) out += g[r][c]
  return out
}

export function hamming(a: string, b: string): number {
  let d = 0
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) d++
  return d
}
