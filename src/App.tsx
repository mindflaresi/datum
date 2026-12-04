import { Component, useEffect, useState, type ReactNode } from 'react'
import { Toaster } from 'sonner'
import { SheetArt } from '@/components/SheetArt.tsx'
import { Button } from '@/components/ui/button.tsx'
import { Modal } from '@/components/ui/dialog.tsx'
import { ProjectProvider, useProject } from '@/context/store.tsx'
import { CaptureScreen } from '@/screens/CaptureScreen.tsx'
import { JobsScreen } from '@/screens/JobsScreen.tsx'
import { MeasureScreen } from '@/screens/MeasureScreen.tsx'
import { ModelScreen } from '@/screens/ModelScreen.tsx'
import { SheetScreen } from '@/screens/SheetScreen.tsx'
import { formatIn, formatMm } from '@/lib/measureMath.ts'
import { modelBed, modelReadouts, photoReadouts, rulerLabel } from '@/lib/summary.ts'

const TABS = [
  { id: 'jobs', label: 'Jobs' },
  { id: 'sheet', label: 'Sheet' },
  { id: 'capture', label: 'Shoot' },
  { id: 'measure', label: 'Measure' },
  { id: 'model', label: 'Model' },
] as const

type TabId = (typeof TABS)[number]['id']

export default function App() {
  return (
    <ProjectProvider>
      <Shell />
    </ProjectProvider>
  )
}

function Shell() {
  const api = useProject()
  const [tab, setTab] = useState<TabId>('jobs')
  const [help, setHelp] = useState(false)
  const { settings, project, setUnit, setTheme, busy } = api

  useEffect(() => {
    const apply = () => {
      const name = location.hash.replace('#', '') as TabId
      if (TABS.some((item) => item.id === name)) setTab(name)
    }
    apply()
    window.addEventListener('hashchange', apply)
    return () => window.removeEventListener('hashchange', apply)
  }, [])

  function go(next: TabId) {
    setTab(next)
    history.replaceState(null, '', `#${next}`)
  }

  return (
    <div className="app-shell app-grid min-h-dvh text-ink">
      <div className="mx-auto flex min-h-dvh w-full max-w-6xl flex-col md:grid md:grid-cols-[200px_minmax(0,1fr)]">
        <aside className="hidden border-r border-line px-4 py-6 md:block">
          <Wordmark />
          <nav className="mt-8 flex flex-col gap-1">
            {TABS.map((item) => (
              <button
                key={item.id}
                className={`rounded-2xl px-3 py-3 text-left ${tab === item.id ? 'bg-accent text-accent-ink' : 'hover:bg-surface'}`}
                onClick={() => go(item.id)}
              >
                {item.label}
              </button>
            ))}
          </nav>
        </aside>
        <div className="flex min-h-dvh flex-col pb-[calc(4.75rem+env(safe-area-inset-bottom))] md:pb-0">
          <header className="flex items-center gap-2 px-4 pt-[max(0.75rem,env(safe-area-inset-top))]">
            <div className="md:hidden">
              <Wordmark />
            </div>
            <p className="min-w-0 flex-1 truncate text-sm text-muted">{project?.name ?? 'No part open'}</p>
            <Button size="sm" variant={settings.unit === 'mm' ? 'lcd' : 'surface'} onClick={() => setUnit(settings.unit === 'mm' ? 'in' : 'mm')}>
              {settings.unit}
            </Button>
            <Button size="sm" variant="surface" onClick={() => setTheme(settings.theme === 'dark' ? 'light' : 'dark')}>
              {settings.theme === 'dark' ? 'Light' : 'Dark'}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setHelp(true)}>
              Help
            </Button>
          </header>
          <main className="min-h-0 flex-1">
            {tab === 'jobs' ? <JobsScreen onOpen={() => go('measure')} /> : null}
            {tab === 'sheet' ? <SheetScreen /> : null}
            {tab === 'capture' ? <CaptureScreen /> : null}
            {tab === 'measure' ? <MeasureScreen onOpenModel={() => go('model')} /> : null}
            {tab === 'model' ? <ModelScreen /> : null}
          </main>
        </div>
      </div>
      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface/95 backdrop-blur md:hidden">
        <div className="grid grid-cols-5 pb-[env(safe-area-inset-bottom)]">
          {TABS.map((item) => (
            <button
              key={item.id}
              data-testid={`tab-${item.id}`}
              className={`min-h-12 text-xs ${tab === item.id ? 'text-accent' : 'text-muted'}`}
              onClick={() => go(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
      </nav>
      {busy ? <p className="fixed left-1/2 top-4 z-50 -translate-x-1/2 rounded-full bg-ink px-4 py-2 text-sm text-bg">{busy}</p> : null}
      <Toaster />
      <Modal open={help} onOpenChange={setHelp} title="How to use Datum on a phone">
        <HelpCopy />
      </Modal>
      <div id="print-sheet" className="print-root">
        <p style={{ fontFamily: 'sans-serif', fontSize: '14pt', margin: '0 0 2mm' }}>Datum scale sheet</p>
        <p style={{ fontFamily: 'sans-serif', fontSize: '9pt', margin: '0 0 3mm', maxWidth: '180mm' }}>
          Print at 100% / actual size. Turn off fit-to-page, headers, and footers. Measure the 50 mm bar with a steel ruler before you trust a part.
        </p>
        <SheetArt />
      </div>
      <div id="print-report" className="print-root">
        <ReportBody />
      </div>
    </div>
  )
}

function Wordmark() {
  return (
    <p className="font-display text-lg font-semibold tracking-[0.18em]">
      DATUM
    </p>
  )
}

function HelpCopy() {
  return (
    <div className="space-y-3 text-sm leading-relaxed">
      <p>1. Print the sheet at 100%. Measure the 50 mm bar and type the real length. A bank card is 85.60 × 53.98 mm if you would rather scale from that.</p>
      <p>2. Set the part inside the corner ticks. Keep all four markers visible. Take one photo from straight above. That single photo is enough to measure and to extrude a flat part.</p>
      <p>3. Walk low, mid, and high rings if you will reconstruct the part in RealityScan, Polycam, KIRI, or Meshroom. Download is not required for the top-down measurement.</p>
      <p>4. Find markers, then tap two points. Zoom in first. Distances on the paper are the accurate ones. If the points sit on top of a tall part, enter the camera height and the feature height so Datum can pull the parallax back.</p>
      <p>5. Trace a flat outline, set the height, and build an STL. Or import a mesh and set the scale from a distance you already know. Check it against the 220 × 220 × 250 mm bed, then export STL in millimeters, Z up, for Cura.</p>
      <p>
        Expect about ±0.5–1 mm on a careful top-down measurement of something sitting on a checked sheet, near the middle of the frame. Phone lenses stretch the corners. This app does not run dense photogrammetry in the browser.
      </p>
    </div>
  )
}

function ReportBody() {
  const { project, mesh } = useProject()
  if (!project) return <p>No part open.</p>
  const bed = modelBed(mesh, project)
  const photos = photoReadouts(project)
  const model = modelReadouts(project)
  return (
    <article style={{ fontFamily: 'sans-serif', padding: '8mm' }}>
      <h1>Datum report — {project.name}</h1>
      <p>{rulerLabel(project.rulerMeasuredMm)}</p>
      {bed ? (
        <p>
          On the bed: {formatMm(bed.fit.width)} × {formatMm(bed.fit.depth)} × {formatMm(bed.fit.height)} mm. {bed.fit.note}
        </p>
      ) : null}
      <ul>
        {[...photos, ...model].map((item) => (
          <li key={item.id}>
            {item.label}: {formatMm(item.mm)} mm ({formatIn(item.mm)} in)
            {item.uncertainty != null ? ` ±${formatMm(item.uncertainty)} mm` : ''}
          </li>
        ))}
      </ul>
      <p>STL export is millimeters, Z up, for a Creality Ender 3 V2.</p>
    </article>
  )
}

class Boundary extends Component<{ children: ReactNode }, { error: string | null }> {
  state = { error: null as string | null }
  static getDerivedStateFromError(error: Error) {
    return { error: error.message }
  }
  render() {
    if (this.state.error) {
      return (
        <div className="p-6">
          <p>Datum hit a problem: {this.state.error}</p>
          <Button onClick={() => location.reload()}>Reload</Button>
        </div>
      )
    }
    return this.props.children
  }
}

export function AppRoot() {
  return (
    <Boundary>
      <App />
    </Boundary>
  )
}
