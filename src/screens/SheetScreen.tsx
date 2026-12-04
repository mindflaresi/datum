import { useEffect, useRef, useState } from 'react'
import { SheetArt } from '@/components/SheetArt.tsx'
import { Button } from '@/components/ui/button.tsx'
import { Field, TextInput } from '@/components/ui/field.tsx'
import { useProject } from '@/context/store.tsx'

export function SheetScreen() {
  const { project, settings, setRuler, setDefaultRuler } = useProject()
  const [paper, setPaper] = useState<'letter' | 'a4'>('letter')
  const [ruler, setLocal] = useState(project?.rulerMeasuredMm?.toString() ?? settings.defaultRulerMm?.toString() ?? '')
  const wrapRef = useRef<HTMLDivElement>(null)
  const innerRef = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(0.45)

  useEffect(() => {
    const wrap = wrapRef.current
    const inner = innerRef.current
    if (!wrap || !inner) return
    const fit = () => {
      const next = wrap.clientWidth / inner.offsetWidth
      setScale(next)
      wrap.style.height = `${inner.offsetHeight * next}px`
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(wrap)
    return () => observer.disconnect()
  }, [])

  function saveRuler() {
    const value = Number(ruler)
    const mm = Number.isFinite(value) && value > 5 ? value : null
    if (project) setRuler(mm)
    else setDefaultRuler(mm)
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-4">
      <div>
        <h2 className="font-display text-2xl font-semibold">Print the scale sheet</h2>
        <p className="mt-1 text-sm text-muted">
          In the print dialog set scale to 100% (actual size) and turn off “fit to page”. Then measure the black 50 mm bar with a real ruler and enter that length. A 49.6 mm bar means the printer ran small, and Datum corrects for it.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant={paper === 'letter' ? 'default' : 'surface'} onClick={() => setPaper('letter')}>
          US Letter
        </Button>
        <Button variant={paper === 'a4' ? 'default' : 'surface'} onClick={() => setPaper('a4')}>
          A4
        </Button>
        <Button
          data-testid="print-sheet"
          onClick={() => {
            document.body.dataset.paper = paper
            document.body.dataset.print = 'sheet'
            const clear = () => {
              delete document.body.dataset.print
            }
            window.addEventListener('afterprint', clear, { once: true })
            window.print()
          }}
        >
          Print sheet
        </Button>
      </div>
      <Field label="The 50 mm bar actually measures" hint={project ? 'Saved on this part.' : 'Saved for the next part you create.'}>
        <div className="flex gap-2">
          <TextInput inputMode="decimal" value={ruler} placeholder="50.0" onChange={(event) => setLocal(event.target.value)} />
          <Button variant="surface" onClick={saveRuler}>
            Save
          </Button>
        </div>
      </Field>
      <div ref={wrapRef} className="relative w-full overflow-hidden rounded-3xl border border-line bg-white">
        <div ref={innerRef} style={{ width: '180mm', transform: `scale(${scale})`, transformOrigin: 'top left' }}>
          <SheetArt />
        </div>
      </div>
      <p className="text-xs text-muted">
        Put the part inside the corner ticks. Keep all four markers uncovered and in the photo. The inner square is 100.00 mm. Markers are 30.00 mm Datum patterns, read by this app.
      </p>
    </div>
  )
}
