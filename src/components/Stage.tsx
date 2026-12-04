import { useEffect, useRef, useState } from 'react'
import type { Point } from '@/lib/geometry.ts'

export type StageLine = { a: Point; b: Point; color: string }
export type StageHandle = { id: string; x: number; y: number; color: string }
export type StagePoly = { points: Point[]; color: string; closed?: boolean }

export function Stage({
  source,
  width,
  height,
  lines = [],
  handles = [],
  polygons = [],
  onTap,
  onHandle,
}: {
  source: CanvasImageSource | null
  width: number
  height: number
  lines?: StageLine[]
  handles?: StageHandle[]
  polygons?: StagePoly[]
  onTap?: (point: Point) => void
  onHandle?: (id: string, point: Point) => void
}) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const drag = useRef<{ kind: 'pan' | 'handle'; id?: string; lx: number; ly: number; moved: boolean; pinch?: number } | null>(null)

  useEffect(() => {
    const wrap = wrapRef.current
    if (!wrap || !width || !height) return
    const scale = Math.min(wrap.clientWidth / width, wrap.clientHeight / height)
    setZoom(scale || 1)
    setPan({
      x: (wrap.clientWidth - width * scale) / 2,
      y: (wrap.clientHeight - height * scale) / 2,
    })
  }, [source, width, height])

  useEffect(() => {
    const canvas = canvasRef.current
    const wrap = wrapRef.current
    if (!canvas || !wrap) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const w = wrap.clientWidth
    const h = wrap.clientHeight
    canvas.width = Math.max(1, Math.floor(w * dpr))
    canvas.height = Math.max(1, Math.floor(h * dpr))
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, w, h)
    ctx.fillStyle = '#0c0f0c'
    ctx.fillRect(0, 0, w, h)
    if (!source || !width || !height) return
    ctx.setTransform(dpr * zoom, 0, 0, dpr * zoom, dpr * pan.x, dpr * pan.y)
    ctx.imageSmoothingEnabled = zoom < 1.4
    ctx.drawImage(source, 0, 0, width, height)
    ctx.lineWidth = 2 / zoom
    for (const poly of polygons) {
      if (poly.points.length < 2) continue
      ctx.beginPath()
      ctx.strokeStyle = poly.color
      poly.points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)))
      if (poly.closed) ctx.closePath()
      ctx.stroke()
    }
    for (const line of lines) {
      ctx.beginPath()
      ctx.strokeStyle = line.color
      ctx.moveTo(line.a.x, line.a.y)
      ctx.lineTo(line.b.x, line.b.y)
      ctx.stroke()
    }
    for (const handle of handles) {
      ctx.beginPath()
      ctx.fillStyle = handle.color
      ctx.arc(handle.x, handle.y, 7 / zoom, 0, Math.PI * 2)
      ctx.fill()
      ctx.lineWidth = 2 / zoom
      ctx.strokeStyle = '#101310'
      ctx.stroke()
    }
  }, [source, width, height, zoom, pan, lines, handles, polygons])

  function local(clientX: number, clientY: number): Point {
    const rect = canvasRef.current!.getBoundingClientRect()
    return { x: (clientX - rect.left - pan.x) / zoom, y: (clientY - rect.top - pan.y) / zoom }
  }

  function hitHandle(p: Point): string | null {
    let best: string | null = null
    let bestD = 22 / zoom
    for (const handle of handles) {
      const d = Math.hypot(handle.x - p.x, handle.y - p.y)
      if (d < bestD) {
        bestD = d
        best = handle.id
      }
    }
    return best
  }

  return (
    <div
      ref={wrapRef}
      className="relative h-full min-h-64 w-full overflow-hidden rounded-3xl bg-[#0c0f0c]"
      style={{ touchAction: 'none' }}
    >
      <canvas
        ref={canvasRef}
        className="h-full w-full"
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId)
          pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
          const p = local(event.clientX, event.clientY)
          const handle = hitHandle(p)
          drag.current = { kind: handle ? 'handle' : 'pan', id: handle ?? undefined, lx: event.clientX, ly: event.clientY, moved: false }
        }}
        onPointerMove={(event) => {
          const prev = pointers.current.get(event.pointerId)
          pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
          if (pointers.current.size === 2) {
            const [a, b] = [...pointers.current.values()]
            const dist = Math.hypot(a.x - b.x, a.y - b.y)
            const last = drag.current?.pinch
            if (last) {
              const factor = dist / last
              const rect = canvasRef.current!.getBoundingClientRect()
              const cx = (a.x + b.x) / 2 - rect.left
              const cy = (a.y + b.y) / 2 - rect.top
              setZoom((z) => {
                const next = Math.min(12, Math.max(0.15, z * factor))
                setPan((panNow) => ({
                  x: cx - ((cx - panNow.x) * next) / z,
                  y: cy - ((cy - panNow.y) * next) / z,
                }))
                return next
              })
            }
            drag.current = { kind: 'pan', lx: event.clientX, ly: event.clientY, moved: true, pinch: dist }
            return
          }
          if (!drag.current || !prev) return
          const dx = event.clientX - drag.current.lx
          const dy = event.clientY - drag.current.ly
          if (Math.hypot(event.clientX - prev.x, event.clientY - prev.y) > 2) drag.current.moved = true
          drag.current.lx = event.clientX
          drag.current.ly = event.clientY
          if (drag.current.kind === 'pan') setPan((p) => ({ x: p.x + dx, y: p.y + dy }))
          if (drag.current.kind === 'handle' && drag.current.id) onHandle?.(drag.current.id, local(event.clientX, event.clientY))
        }}
        onPointerUp={(event) => {
          pointers.current.delete(event.pointerId)
          const info = drag.current
          drag.current = null
          if (!info || info.moved) return
          const p = local(event.clientX, event.clientY)
          if (info.kind === 'handle') return
          onTap?.(p)
        }}
        onPointerCancel={(event) => {
          pointers.current.delete(event.pointerId)
          drag.current = null
        }}
        onWheel={(event) => {
          event.preventDefault()
          const rect = event.currentTarget.getBoundingClientRect()
          const cx = event.clientX - rect.left
          const cy = event.clientY - rect.top
          const factor = event.deltaY > 0 ? 0.9 : 1.1
          setZoom((z) => {
            const next = Math.min(12, Math.max(0.15, z * factor))
            setPan((panNow) => ({
              x: cx - ((cx - panNow.x) * next) / z,
              y: cy - ((cy - panNow.y) * next) / z,
            }))
            return next
          })
        }}
      />
      <div className="pointer-events-none absolute bottom-2 right-2 rounded-full bg-black/55 px-2 py-1 font-mono text-[10px] text-white">
        {Math.round(zoom * 100)}%
      </div>
    </div>
  )
}
