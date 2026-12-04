import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Stage, type StageHandle, type StageLine, type StagePoly } from '@/components/Stage.tsx'
import { Button } from '@/components/ui/button.tsx'
import { Field, TextInput } from '@/components/ui/field.tsx'
import { useProject } from '@/context/store.tsx'
import { imageToWorld, orthoPixelToWorld, warpOrtho, worldToImage, worldToOrthoPixel, calibrateAruco, calibrateCorners, calibrateDistance, type OrthoImage } from '@/lib/calibrate.ts'
import { detectMarkers, rgbaToGray } from '@/lib/detect.ts'
import type { Point } from '@/lib/geometry.ts'
import { KNOWN_LENGTHS, formatIn, formatMm, scaleAdjustForKnown } from '@/lib/measureMath.ts'
import { suggestOutline } from '@/lib/outline.ts'
import { extrudePolygon, nozzleWarnings, outlineProblems } from '@/lib/extrude.ts'
import { printScaleOf } from '@/lib/sheet.ts'
import { photoReadouts, rulerLabel } from '@/lib/summary.ts'
import { toCsv } from '@/lib/utils.ts'
import { downloadBlob } from '@/lib/utils.ts'

type Mode = 'look' | 'measure' | 'corners' | 'known' | 'trace'

export function MeasureScreen({ onOpenModel }: { onOpenModel: () => void }) {
  const api = useProject()
  const { project, photoUrls, settings } = api
  const photo = project?.photos.find((item) => item.id === project.activePhotoId) ?? null
  const cal = photo && project ? project.calibrations[photo.id] : undefined
  const [mode, setMode] = useState<Mode>('look')
  const [space, setSpace] = useState<'photo' | 'ortho'>('photo')
  const [source, setSource] = useState<HTMLCanvasElement | null>(null)
  const [viewSize, setViewSize] = useState({ w: 1, h: 1 })
  const [pending, setPending] = useState<Point | null>(null)
  const [corners, setCorners] = useState<Point[]>([])
  const [known, setKnown] = useState<Point[]>([])
  const [knownMm, setKnownMm] = useState('85.60')
  const [height, setHeight] = useState('3')
  const [status, setStatus] = useState('Open a top photo.')
  const originalRef = useRef<HTMLCanvasElement | null>(null)
  const orthoRef = useRef<OrthoImage | null>(null)
  const readouts = project ? photoReadouts(project) : []
  const activeReadout = readouts.filter((item) => project?.measurements2d.find((m) => m.id === item.id)?.photoId === photo?.id).at(-1)

  useEffect(() => {
    const url = photo ? photoUrls[photo.id] : null
    if (!url || !project || !photo) {
      setSource(null)
      return
    }
    let cancel = false
    const run = async () => {
      setStatus('Loading photo…')
      const blob = await fetch(url).then((res) => res.blob())
      const bmp = await createImageBitmap(blob)
      const canvas = document.createElement('canvas')
      canvas.width = bmp.width
      canvas.height = bmp.height
      canvas.getContext('2d')!.drawImage(bmp, 0, 0)
      bmp.close()
      if (cancel) return
      originalRef.current = canvas
      const current = project.calibrations[photo.id]
      if (current?.homography) showOrtho(canvas, current)
      else {
        orthoRef.current = null
        setSpace('photo')
        setSource(canvas)
        setViewSize({ w: canvas.width, h: canvas.height })
        setStatus('No scale yet. Find the markers, tap the four corners, or enter a known length.')
      }
    }
    void run()
    return () => {
      cancel = true
    }
    // Recalibrate when the ruler changes the homography.
  }, [photo?.id, photoUrls, cal?.homography, cal?.scaleAdjust, cal?.printScale])

  function showOrtho(canvas: HTMLCanvasElement, current = cal) {
    if (!current?.homography) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const rgba = ctx.getImageData(0, 0, canvas.width, canvas.height)
    const ortho = warpOrtho(rgba.data, canvas.width, canvas.height, current, 6)
    if (!ortho) return
    orthoRef.current = ortho
    const view = document.createElement('canvas')
    view.width = ortho.width
    view.height = ortho.height
    view.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(ortho.rgba), ortho.width, ortho.height), 0, 0)
    setSpace('ortho')
    setSource(view)
    setViewSize({ w: view.width, h: view.height })
    setStatus(`Markers fit to ${current.reprojMm.toFixed(2)} mm. Pinch in before you tap.`)
  }

  function toImage(point: Point): Point | null {
    if (space === 'photo' || !orthoRef.current || !cal) return point
    const world = orthoPixelToWorld(orthoRef.current, point.x, point.y)
    return worldToImage(cal, world)
  }
  function toView(point: Point): Point | null {
    if (space === 'photo' || !orthoRef.current || !cal) return point
    const world = imageToWorld(cal, point)
    if (!world) return null
    return worldToOrthoPixel(orthoRef.current, world)
  }

  async function findMarkers() {
    const canvas = originalRef.current
    if (!canvas || !photo || !project) return
    setStatus('Finding markers…')
    await new Promise((resolve) => setTimeout(resolve, 30))
    const rgba = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
    const hits = detectMarkers(rgba.data, canvas.width, canvas.height)
    const next = calibrateAruco(hits, printScaleOf(project.rulerMeasuredMm))
    if (!next) {
      toast.error('No markers in this photo. Tap the four inner corners, or use a known length.')
      setStatus('Markers not found.')
      return
    }
    api.setCalibration(photo.id, next)
    showOrtho(canvas, next)
    toast.success(`Found marker${next.markerIds.length === 1 ? '' : 's'} ${next.markerIds.join(', ')}.`)
  }

  function onTap(point: Point) {
    if (!photo || !project) return
    const image = toImage(point)
    if (!image) return
    if (mode === 'measure') {
      if (!pending) {
        setPending(image)
        return
      }
      api.addMeasurement2d({
        photoId: photo.id,
        label: `M${project.measurements2d.length + 1}`,
        a: pending,
        b: image,
        placementPx: 8,
        featureHeightMm: 0,
      })
      setPending(null)
      return
    }
    if (mode === 'corners') {
      const next = [...corners, image].slice(0, 4)
      setCorners(next)
      if (next.length === 4) {
        const fitted = calibrateCorners(next as [Point, Point, Point, Point], printScaleOf(project.rulerMeasuredMm))
        if (!fitted) {
          toast.error('Those corners are not a usable square.')
          setCorners([])
          return
        }
        api.setCalibration(photo.id, fitted)
        const canvas = originalRef.current
        if (canvas) showOrtho(canvas, fitted)
        setCorners([])
        setMode('measure')
      }
      return
    }
    if (mode === 'known') {
      const next = [...known, image].slice(0, 2)
      setKnown(next)
      return
    }
    if (mode === 'trace') {
      if (!cal?.homography) {
        toast.error('Tracing needs the marker sheet or the four corners, so the outline is not skewed.')
        return
      }
      const outline = project.outline?.photoId === photo.id ? project.outline : { photoId: photo.id, outer: [], holes: [] as Point[][], heightMm: Number(height) || 3 }
      api.setOutline({ ...outline, outer: [...outline.outer, image] })
    }
  }

  function onHandle(id: string, point: Point) {
    if (!project) return
    const image = toImage(point)
    if (!image) return
    const [kind, mid, end] = id.split(':')
    if (kind !== 'm' || !mid || !end) return
    api.updateMeasurement2d(mid, end === 'a' ? { a: image, placementPx: 4 } : { b: image, placementPx: 4 })
  }

  function applyKnown() {
    if (!photo || known.length < 2) return
    const mm = Number(knownMm)
    if (!(mm > 0)) return
    if (cal?.homography) {
      const adjust = scaleAdjustForKnown(cal, known[0], known[1], mm)
      if (adjust == null) return
      const next = { ...cal, scaleAdjust: adjust }
      api.setCalibration(photo.id, next)
      const canvas = originalRef.current
      if (canvas) showOrtho(canvas, next)
      toast.success('Scale tweak applied.')
    } else {
      const distance = calibrateDistance(known[0], known[1], mm)
      if (!distance) return
      api.setCalibration(photo.id, distance)
      toast.success('Flat scale set. Perspective is not corrected.')
    }
    setKnown([])
    setMode('measure')
  }

  function suggest() {
    const ortho = orthoRef.current
    if (!ortho || !cal || !photo || !project) {
      toast.error('Straighten the photo with the markers first.')
      return
    }
    const gray = rgbaToGray(ortho.rgba, ortho.width, ortho.height)
    const found = suggestOutline(gray, ortho.width, ortho.height, { bounds: ortho.bounds, pxPerMm: ortho.pxPerMm })
    if (!found) {
      toast.error('The part does not stand out from the paper. Trace it yourself.')
      return
    }
    const outer = found.outer.map((p) => worldToImage(cal, p)).filter((p): p is Point => !!p)
    const holes = found.holes.map((hole) => hole.map((p) => worldToImage(cal, p)).filter((p): p is Point => !!p))
    api.setOutline({ photoId: photo.id, outer, holes, heightMm: Number(height) || 3 })
    setMode('trace')
  }

  function build() {
    if (!project || !photo || !cal?.homography || !project.outline) return
    const outline = project.outline
    const outer = outline.outer.map((p) => imageToWorld(cal, p)).filter((p): p is Point => !!p)
    const holes = outline.holes.map((hole) => hole.map((p) => imageToWorld(cal, p)).filter((p): p is Point => !!p))
    const problems = outlineProblems(outer, holes, Number(height))
    if (problems.length) {
      toast.error(problems[0])
      return
    }
    for (const warning of nozzleWarnings(outer, holes, Number(height))) toast.warning(warning)
    const mesh = extrudePolygon(outer, holes, Number(height))
    api.setOutline({ ...outline, heightMm: Number(height) })
    void api.setMesh(mesh, project.name, true)
    onOpenModel()
  }

  const outline = project && photo && project.outline?.photoId === photo.id ? project.outline : null
  const lines: StageLine[] = []
  const handles: StageHandle[] = []
  const polygons: StagePoly[] = []
  if (project && photo) {
    for (const mark of project.measurements2d.filter((item) => item.photoId === photo.id)) {
      const a = toView(mark.a)
      const b = toView(mark.b)
      if (!a || !b) continue
      lines.push({ a, b, color: '#d6ff4a' })
      handles.push({ id: `m:${mark.id}:a`, ...a, color: '#d6ff4a' }, { id: `m:${mark.id}:b`, ...b, color: '#d6ff4a' })
    }
    if (pending) {
      const view = toView(pending)
      if (view) handles.push({ id: 'pending', ...view, color: '#ff5c2a' })
    }
    for (const point of [...corners, ...known]) {
      const view = toView(point)
      if (view) handles.push({ id: `draft${point.x}`, ...view, color: '#ffd15c' })
    }
    if (outline) {
      const pts = outline.outer.map((p) => toView(p)).filter((p): p is Point => !!p)
      if (pts.length) polygons.push({ points: pts, color: '#ff5c2a', closed: false })
    }
  }

  return (
    <div className="mx-auto flex h-full w-full max-w-6xl flex-col gap-3 px-3 py-3 lg:grid lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="flex min-h-[52dvh] flex-col gap-2">
        <div className="flex gap-2 overflow-auto">
          {project?.photos.map((item) => (
            <Button key={item.id} size="sm" variant={item.id === photo?.id ? 'default' : 'surface'} onClick={() => api.setActivePhoto(item.id)}>
              {item.ring}
              {item.azimuth != null ? ` ${item.azimuth}°` : ''}
            </Button>
          ))}
        </div>
        <div className="min-h-0 flex-1">
          {source ? (
            <Stage source={source} width={viewSize.w} height={viewSize.h} lines={lines} handles={handles} polygons={polygons} onTap={onTap} onHandle={onHandle} />
          ) : (
            <div className="flex h-full items-center justify-center rounded-3xl border border-dashed border-line p-6 text-sm text-muted">
              Shoot a top-down photo, or open the sample bracket. Measurements need the part and the sheet in the same picture.
            </div>
          )}
        </div>
      </div>
      <div className="space-y-3 overflow-auto pb-2">
        <div className="lcd px-4 py-3" data-testid="caliper">
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-lcd/70">{activeReadout?.label ?? 'No measurement yet'}</p>
          <p className="font-mono text-4xl" data-testid="caliper-mm">
            {activeReadout ? formatMm(settings.unit === 'mm' ? activeReadout.mm : activeReadout.inches) : '—'}
            <span className="ml-2 text-base">{settings.unit}</span>
          </p>
          <p className="font-mono text-sm text-lcd/80">
            {activeReadout ? `${formatMm(activeReadout.mm)} mm · ${formatIn(activeReadout.mm)} in` : 'Tap two points'}
            {activeReadout?.uncertainty != null ? ` · ±${formatMm(activeReadout.uncertainty)} mm` : ''}
          </p>
        </div>
        <p className="text-xs text-muted">{rulerLabel(project?.rulerMeasuredMm ?? null)} {status}</p>
        <div className="flex flex-wrap gap-2">
          {(['look', 'measure', 'corners', 'known', 'trace'] as Mode[]).map((item) => (
            <Button key={item} size="sm" variant={mode === item ? 'default' : 'surface'} onClick={() => setMode(item)}>
              {item === 'look' ? 'Pan' : item === 'measure' ? 'Measure' : item === 'corners' ? '4 corners' : item === 'known' ? 'Known length' : 'Trace'}
            </Button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" data-testid="detect-markers" disabled={!photo} onClick={() => void findMarkers()}>
            Find markers
          </Button>
          <Button size="sm" variant="surface" disabled={!cal?.homography} onClick={suggest}>
            Suggest outline
          </Button>
          {space === 'ortho' ? (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                const canvas = originalRef.current
                if (!canvas) return
                setSpace('photo')
                setSource(canvas)
                setViewSize({ w: canvas.width, h: canvas.height })
              }}
            >
              Original photo
            </Button>
          ) : cal?.homography ? (
            <Button size="sm" variant="ghost" onClick={() => originalRef.current && showOrtho(originalRef.current)}>
              Straightened
            </Button>
          ) : null}
        </div>
        {mode === 'known' ? (
          <div className="space-y-2 rounded-3xl border border-line bg-surface p-3">
            <p className="text-sm">Tap the two ends of a known edge. {known.length}/2</p>
            <div className="flex flex-wrap gap-2">
              {KNOWN_LENGTHS.map((item) => (
                <Button key={item.id} size="sm" variant="surface" onClick={() => setKnownMm(String(item.mm))}>
                  {item.label}
                </Button>
              ))}
            </div>
            <Field label="Known length (mm)">
              <TextInput value={knownMm} inputMode="decimal" onChange={(event) => setKnownMm(event.target.value)} />
            </Field>
            <Button disabled={known.length < 2} onClick={applyKnown}>
              Apply length
            </Button>
          </div>
        ) : null}
        {mode === 'trace' && outline ? (
          <div className="space-y-2 rounded-3xl border border-line bg-surface p-3">
            <Field label="Height (mm)" hint="A 0.4 mm nozzle likes walls of at least 0.8 mm and holes you can drill if they are under 1.2 mm.">
              <TextInput value={height} inputMode="decimal" onChange={(event) => setHeight(event.target.value)} />
            </Field>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="surface" onClick={() => api.setOutline({ ...outline, outer: outline.outer.slice(0, -1) })}>
                Undo point
              </Button>
              <Button size="sm" variant="ghost" onClick={() => api.setOutline(null)}>
                Clear trace
              </Button>
              <Button data-testid="build-stl" onClick={build}>
                Build STL
              </Button>
            </div>
          </div>
        ) : null}
        <ul className="space-y-2">
          {readouts
            .filter((item) => item.kind === 'photo' && project?.measurements2d.find((m) => m.id === item.id)?.photoId === photo?.id)
            .map((item) => (
              <li key={item.id} className="flex items-center gap-2 rounded-2xl border border-line bg-surface px-3 py-2">
                <div className="min-w-0 flex-1">
                  <input
                    className="w-full bg-transparent text-sm outline-none"
                    value={project?.measurements2d.find((m) => m.id === item.id)?.label ?? ''}
                    onChange={(event) => api.updateMeasurement2d(item.id, { label: event.target.value })}
                  />
                  <p className="font-mono text-xs text-muted">
                    {formatMm(item.mm)} mm · {formatIn(item.mm)} in
                    {item.uncertainty != null ? ` ±${formatMm(item.uncertainty)}` : ''}
                  </p>
                </div>
                <Button size="sm" variant="ghost" onClick={() => api.deleteMeasurement2d(item.id)}>
                  Delete
                </Button>
              </li>
            ))}
        </ul>
        <Button
          size="sm"
          variant="surface"
          onClick={() => {
            if (!project) return
            const rows = [['label', 'mm', 'inches', 'uncertainty_mm']]
            for (const item of readouts) rows.push([item.label, item.mm.toFixed(3), item.inches.toFixed(4), item.uncertainty?.toFixed(3) ?? ''])
            downloadBlob(new Blob([toCsv(rows)], { type: 'text/csv' }), `${project.name}-measurements.csv`)
          }}
        >
          Download CSV
        </Button>
      </div>
    </div>
  )
}
