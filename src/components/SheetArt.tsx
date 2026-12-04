import type { CSSProperties } from 'react'
import { markerGrid } from '@/lib/markers.ts'
import { MARKER_IDS } from '@/lib/sheet.ts'

function MarkerBlock({ id }: { id: number }) {
  const grid = markerGrid(id)
  const cells = []
  for (let row = 0; row < 6; row++) {
    for (let col = 0; col < 6; col++) {
      if (!grid[row][col]) cells.push(<rect key={`${row}-${col}`} x={col - 0.02} y={row - 0.02} width={1.04} height={1.04} fill="#000" />)
    }
  }
  return (
    <svg viewBox="0 0 6 6" width="30mm" height="30mm" shapeRendering="crispEdges" aria-hidden>
      <rect width="6" height="6" fill="#fff" />
      {cells}
    </svg>
  )
}

const ORIGIN_X = 90
const ORIGIN_Y = 96

function at(x: number, y: number): CSSProperties {
  return { position: 'absolute', left: `${ORIGIN_X + x}mm`, top: `${ORIGIN_Y + y}mm` }
}

export function SheetArt() {
  const markers = [
    { id: 0, x: -85, y: -85 },
    { id: 1, x: 55, y: -85 },
    { id: 2, x: 55, y: 55 },
    { id: 3, x: -85, y: 55 },
  ]
  return (
    <div className="relative bg-white text-black" style={{ width: '180mm', height: '214mm' }}>
      {markers.map((marker) => (
        <div key={marker.id} style={at(marker.x, marker.y)}>
          <MarkerBlock id={marker.id} />
        </div>
      ))}
      {[
        [-50, -50, 1, -1],
        [50, -50, -1, -1],
        [50, 50, -1, 1],
        [-50, 50, 1, 1],
      ].map(([x, y, sx, sy]) => (
        <div key={`${x}${y}`} style={at(x, y)} aria-hidden>
          <div style={{ width: '8mm', height: '1.1mm', background: '#111', transform: `scaleX(${sx})`, transformOrigin: 'top left' }} />
          <div style={{ width: '1.1mm', height: '8mm', background: '#111', transform: `scaleY(${sy})`, transformOrigin: 'top left' }} />
        </div>
      ))}
      <div style={{ ...at(-25, 98), width: '50mm', height: '12mm' }}>
        <div style={{ height: '2.4mm', background: '#111' }} />
        {Array.from({ length: 6 }, (_, i) => (
          <div
            key={i}
            style={{
              position: 'absolute',
              left: `${i * 10}mm`,
              top: 0,
              width: '0.35mm',
              height: i === 0 || i === 5 ? '5.2mm' : '3.4mm',
              background: '#111',
            }}
          />
        ))}
        <div style={{ marginTop: '5.4mm', fontSize: '3.1mm', textAlign: 'center', fontFamily: 'IBM Plex Mono, ui-monospace, monospace' }}>
          50 mm
        </div>
      </div>
      <div
        style={{
          ...at(-28, -4),
          width: '56mm',
          textAlign: 'center',
          color: '#b7b2a6',
          fontSize: '3.4mm',
          letterSpacing: '0.18em',
        }}
      >
        PLACE PART
      </div>
      <div style={{ position: 'absolute', left: '4mm', bottom: '3mm', fontSize: '2.6mm', fontFamily: 'IBM Plex Mono, ui-monospace, monospace' }}>
        Datum markers {MARKER_IDS.join(' ')} · 30 mm · inner square 100 mm · print at 100%
      </div>
    </div>
  )
}
