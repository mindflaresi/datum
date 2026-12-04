import { useState } from 'react'
import { toast } from 'sonner'
import { ModelViewer } from '@/components/ModelViewer.tsx'
import { Button } from '@/components/ui/button.tsx'
import { Modal } from '@/components/ui/dialog.tsx'
import { Field, TextInput } from '@/components/ui/field.tsx'
import { useProject } from '@/context/store.tsx'
import { meshToGlb, readMeshFile, type RawMesh } from '@/lib/importMesh.ts'
import { formatIn, formatMm, printerCompensation } from '@/lib/measureMath.ts'
import { modelBed, modelReadouts } from '@/lib/summary.ts'
import { meshToObj, meshToStl } from '@/lib/stl.ts'
import { bakeForExport, longestSide, orientForBed, scalePositions, scaleToMatch } from '@/lib/transform.ts'
import { downloadBlob, shareOrDownload, toCsv } from '@/lib/utils.ts'

const COLORS = ['#e7d7c3', '#f4f4f4', '#1d1d1d', '#ff5c2a', '#2f6fed']

export function ModelScreen() {
  const api = useProject()
  const { project, mesh, settings } = api
  const [color, setColor] = useState(COLORS[0])
  const [wire, setWire] = useState(false)
  const [pending, setPending] = useState<[number, number, number] | null>(null)
  const [known, setKnown] = useState('10')
  const [expected, setExpected] = useState('20')
  const [printed, setPrinted] = useState('20')
  const [importing, setImporting] = useState<RawMesh | null>(null)
  const [importFile, setImportFile] = useState<File | null>(null)
  const [zUp, setZUp] = useState(true)
  const bed = modelBed(mesh, project)
  const readouts = project ? modelReadouts(project) : []
  const latest = readouts.at(-1)

  function onPick(point: [number, number, number]) {
    if (!pending) {
      setPending(point)
      return
    }
    api.addMeasurement3d({ label: `M${(project?.measurements3d.length ?? 0) + 1}`, a: pending, b: point })
    setPending(null)
  }

  function applyKnown() {
    if (!project || !latest) return
    const mark = project.measurements3d.find((item) => item.id === latest.id)
    if (!mark) return
    const base = Math.hypot(mark.a[0] - mark.b[0], mark.a[1] - mark.b[1], mark.a[2] - mark.b[2])
    const scale = scaleToMatch(base, Number(known))
    if (scale == null) return
    api.setTransform({ scale })
  }

  async function onFile(file: File | undefined) {
    if (!file || !project) return
    const lower = file.name.toLowerCase()
    const assumeZ = lower.endsWith('.stl')
    setZUp(assumeZ)
    try {
      const raw = await readMeshFile(file, assumeZ)
      if (!raw.positions.length) {
        toast.error('That file has no triangles.')
        return
      }
      setImportFile(file)
      setImporting(raw)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not read that mesh.')
    }
  }

  function acceptUnit(factor: number) {
    if (!importing || !project) return
    const positions = scalePositions(importing.positions, factor)
    void api.setMesh({ positions, indices: importing.indices }, importing.name, positions.length / 3 < 20000)
    setImporting(null)
    api.setTransform({ scale: 1, rotX: 0, rotY: 0, rotZ: 0, printerComp: 1 })
  }

  async function exportStl() {
    if (!mesh || !project) return
    const baked = bakeForExport(mesh, project.transform)
    const blob = new Blob([meshToStl(baked)], { type: 'model/stl' })
    await shareOrDownload(blob, `${slug(project.name)}.stl`, 'model/stl')
  }

  return (
    <div className="mx-auto flex h-full w-full max-w-6xl flex-col gap-3 px-3 py-3 lg:grid lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="relative min-h-[48dvh]">
        <ModelViewer
          mesh={mesh}
          transform={project?.transform ?? { scale: 1, rotX: 0, rotY: 0, rotZ: 0, printerComp: 1 }}
          measurements={pending && project ? [...project.measurements3d] : (project?.measurements3d ?? [])}
          snap={project?.snap ?? false}
          color={color}
          wire={wire}
          theme={settings.theme}
          onPick={onPick}
        />
        {!mesh ? (
          <div className="pointer-events-none absolute inset-x-6 top-6 rounded-3xl bg-surface/90 p-4 text-sm">
            The orange grid is the Ender 3 V2 bed, 220 mm square. Import a mesh, or trace a flat part in Measure and build an STL.
          </div>
        ) : null}
      </div>
      <div className="space-y-3 overflow-auto pb-2">
        <div className="lcd px-4 py-3">
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-lcd/70">On the bed · W × D × H</p>
          <p className="font-mono text-3xl" data-testid="bbox">
            {bed
              ? `${formatMm(bed.fit.width)} × ${formatMm(bed.fit.depth)} × ${formatMm(bed.fit.height)}`
              : '—'}
          </p>
          <p className="font-mono text-xs text-lcd/80">
            {bed ? `${bed.fit.note}` : 'No mesh yet.'}
            {latest ? ` ${latest.label} ${formatMm(latest.mm)} mm · ${formatIn(latest.mm)} in.` : ''}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={!project} onClick={() => document.getElementById('mesh-file')?.click()}>
            Import mesh
          </Button>
          <Button size="sm" variant="surface" data-testid="export-stl" disabled={!mesh} onClick={() => void exportStl()}>
            STL
          </Button>
          <Button
            size="sm"
            variant="surface"
            disabled={!mesh || !project}
            onClick={() => {
              if (!mesh || !project) return
              downloadBlob(new Blob([meshToObj(bakeForExport(mesh, project.transform))], { type: 'text/plain' }), `${slug(project.name)}.obj`)
            }}
          >
            OBJ
          </Button>
          <Button
            size="sm"
            variant="surface"
            disabled={!mesh || !project}
            onClick={() => {
              if (!mesh || !project) return
              void meshToGlb(bakeForExport(mesh, project.transform)).then((buf) => {
                downloadBlob(new Blob([buf], { type: 'model/gltf-binary' }), `${slug(project.name)}.glb`)
              })
            }}
          >
            GLB
          </Button>
        </div>
        <input id="mesh-file" className="hidden" type="file" accept=".stl,.obj,.glb,.gltf" onChange={(event) => void onFile(event.target.files?.[0])} />
        <div className="flex flex-wrap gap-2">
          {COLORS.map((swatch) => (
            <button key={swatch} type="button" className="size-8 rounded-full border border-line" style={{ background: swatch }} onClick={() => setColor(swatch)} />
          ))}
          <Button size="sm" variant={wire ? 'default' : 'surface'} onClick={() => setWire((value) => !value)}>
            Wireframe
          </Button>
          <Button size="sm" variant={project?.snap ? 'default' : 'surface'} onClick={() => api.setSnap(!project?.snap)}>
            Snap to corners
          </Button>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="surface" disabled={!mesh} onClick={() => api.setTransform({ rotX: (project?.transform.rotX ?? 0) + Math.PI / 2 })}>
            Rotate X
          </Button>
          <Button size="sm" variant="surface" disabled={!mesh} onClick={() => api.setTransform({ rotY: (project?.transform.rotY ?? 0) + Math.PI / 2 })}>
            Rotate Y
          </Button>
          <Button size="sm" variant="surface" disabled={!mesh} onClick={() => api.setTransform({ rotZ: (project?.transform.rotZ ?? 0) + Math.PI / 2 })}>
            Rotate Z
          </Button>
          <Button
            size="sm"
            variant="surface"
            disabled={!mesh}
            onClick={() => {
              if (!mesh || !project) return
              const pose = orientForBed(mesh.positions, project.transform.scale)
              api.setTransform({ rotX: pose.rotX, rotY: pose.rotY, rotZ: pose.rotZ })
              toast(pose.fits ? 'Oriented to the bed, shortest height that fits.' : 'Still too big for a 220 × 220 × 250 mm bed.')
            }}
          >
            Orient for bed
          </Button>
        </div>
        {pending ? <p className="text-sm text-muted">First point is down. Tap the second point, or use the crosshair.</p> : <p className="text-sm text-muted">Tap the model twice to measure. Drag to orbit.</p>}
        <Field label="Selected distance is actually (mm)">
          <div className="flex gap-2">
            <TextInput value={known} inputMode="decimal" onChange={(event) => setKnown(event.target.value)} />
            <Button variant="surface" disabled={!latest} onClick={applyKnown}>
              Set scale
            </Button>
          </div>
        </Field>
        <div className="rounded-3xl border border-line bg-surface p-3">
          <p className="text-sm font-medium">Printer compensation</p>
          <p className="text-xs text-muted">A feature that should be this long printed at the measured length. Export scales so the next print matches the model. On-screen measurements stay true to the object.</p>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <Field label="Should be">
              <TextInput value={expected} inputMode="decimal" onChange={(event) => setExpected(event.target.value)} />
            </Field>
            <Field label="Printed at">
              <TextInput value={printed} inputMode="decimal" onChange={(event) => setPrinted(event.target.value)} />
            </Field>
          </div>
          <Button
            className="mt-2"
            size="sm"
            variant="surface"
            onClick={() => {
              const factor = printerCompensation(Number(expected), Number(printed))
              if (factor == null) return
              api.setTransform({ printerComp: factor })
              toast.success(`Export scale is ${(factor * 100).toFixed(2)}% of the model.`)
            }}
          >
            Apply to export ({((project?.transform.printerComp ?? 1) * 100).toFixed(2)}%)
          </Button>
        </div>
        <ul className="space-y-2">
          {readouts.map((item) => (
            <li key={item.id} className="flex items-center gap-2 rounded-2xl border border-line bg-surface px-3 py-2">
              <div className="min-w-0 flex-1">
                <input
                  className="w-full bg-transparent text-sm outline-none"
                  value={project?.measurements3d.find((m) => m.id === item.id)?.label ?? ''}
                  onChange={(event) => api.updateMeasurement3d(item.id, { label: event.target.value })}
                />
                <p className="font-mono text-xs text-muted">
                  {formatMm(item.mm)} mm · {formatIn(item.mm)} in
                </p>
              </div>
              <Button size="sm" variant="ghost" onClick={() => api.deleteMeasurement3d(item.id)}>
                Delete
              </Button>
            </li>
          ))}
        </ul>
        <Button
          size="sm"
          variant="surface"
          disabled={!project}
          onClick={() => {
            if (!project) return
            const rows: (string | number)[][] = [['label', 'space', 'mm', 'inches']]
            if (bed) rows.push(['Bounding box W x D x H', 'model', `${bed.fit.width.toFixed(3)} x ${bed.fit.depth.toFixed(3)} x ${bed.fit.height.toFixed(3)}`, ''])
            for (const item of readouts) rows.push([item.label, 'model', item.mm.toFixed(3), item.inches.toFixed(4)])
            downloadBlob(new Blob([toCsv(rows)], { type: 'text/csv' }), `${slug(project.name)}-model.csv`)
          }}
        >
          Measurements CSV
        </Button>
      </div>
      <Modal open={!!importing} onOpenChange={(open) => !open && setImporting(null)} title="How big is the real part?">
        {importing ? (
          <UnitChoices
            rawMax={longestSide(importing.positions)}
            zUp={zUp}
            onZUp={(value) => {
              if (!importFile) return
              setZUp(value)
              void readMeshFile(importFile, value).then(setImporting).catch(() => toast.error('Could not reinterpret that file.'))
            }}
            onPick={acceptUnit}
          />
        ) : null}
      </Modal>
    </div>
  )
}

function UnitChoices({
  rawMax,
  zUp,
  onZUp,
  onPick,
}: {
  rawMax: number
  zUp: boolean
  onZUp: (value: boolean) => void
  onPick: (factor: number) => void
}) {
  const options = [
    { label: 'File is millimeters', mm: rawMax, factor: 1 },
    { label: 'File is meters', mm: rawMax * 1000, factor: 1000 },
    { label: 'File is inches', mm: rawMax * 25.4, factor: 25.4 },
  ]
  const suggested = rawMax < 1 ? 1000 : 1
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted">
        The longest side in the file is {rawMax.toFixed(3)} units. Pick the reading that matches the real object. STL from a slicer is usually millimeters. Many scans are meters.
      </p>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={zUp} onChange={(event) => onZUp(event.target.checked)} />
        Z is up (slicer STL). Leave off for glTF and most OBJ files.
      </label>
      {options.map((option) => (
        <Button key={option.label} variant={option.factor === suggested ? 'default' : 'surface'} className="w-full" onClick={() => onPick(option.factor)}>
          {option.label}: {option.mm.toFixed(1)} mm
        </Button>
      ))}
    </div>
  )
}

function slug(name: string) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'datum-part'
}
