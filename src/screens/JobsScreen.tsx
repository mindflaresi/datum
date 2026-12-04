import { useState } from 'react'
import { Button } from '@/components/ui/button.tsx'
import { Modal } from '@/components/ui/dialog.tsx'
import { Field, TextInput } from '@/components/ui/field.tsx'
import { useProject } from '@/context/store.tsx'

export function JobsScreen({ onOpen }: { onOpen: () => void }) {
  const { ready, projects, project, busy, createProject, openProject, deleteProject, loadDemo, memoryOnly } = useProject()
  const [name, setName] = useState('')
  const [open, setOpen] = useState(false)
  const [pendingDelete, setPendingDelete] = useState<string | null>(null)

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 py-4">
      <section className="rounded-3xl border border-line bg-surface p-4 shadow-[var(--shadow)]">
        <p className="font-mono text-[11px] uppercase tracking-[0.22em] text-accent">Ender 3 V2 · 220 × 220 × 250 mm</p>
        <h2 className="mt-1 font-display text-3xl font-semibold tracking-tight">True size, from the bench.</h2>
        <ol className="mt-3 space-y-2 text-sm text-muted">
          <li>1. Print the marker sheet at 100% and measure the 50 mm bar.</li>
          <li>2. Photograph the part from above, then walk around it.</li>
          <li>3. Measure in millimeters, or import a mesh and scale it.</li>
          <li>4. Export an STL in millimeters for Cura.</li>
        </ol>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button onClick={() => setOpen(true)} data-testid="new-part">
            New part
          </Button>
          <Button
            variant="surface"
            disabled={!!busy}
            data-testid="open-sample"
            onClick={async () => {
              await loadDemo()
              onOpen()
            }}
          >
            {busy ?? 'Open the sample bracket'}
          </Button>
        </div>
        {memoryOnly ? (
          <p className="mt-3 text-xs text-warn">This browser is not keeping parts after a refresh. Leave private mode if you want them saved.</p>
        ) : null}
      </section>
      <section className="space-y-2">
        <h3 className="font-mono text-xs uppercase tracking-[0.16em] text-muted">Parts on this phone</h3>
        {!ready ? <p className="text-sm text-muted">Checking saved parts…</p> : null}
        {ready && projects.length === 0 ? (
          <p className="rounded-3xl border border-dashed border-line px-4 py-8 text-sm text-muted">
            Nothing saved yet. Start a part, or open the sample bracket to try measuring without a camera.
          </p>
        ) : null}
        {projects.map((item) => (
          <article key={item.id} className="flex items-center gap-3 rounded-3xl border border-line bg-surface px-4 py-3">
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">{item.name}</p>
              <p className="font-mono text-[11px] text-muted">
                {item.photos.length} photos · {item.measurements2d.length + item.measurements3d.length} measurements
                {item.meshName ? ' · mesh' : ''}
                {project?.id === item.id ? ' · open' : ''}
              </p>
            </div>
            <Button
              size="sm"
              variant="surface"
              onClick={async () => {
                await openProject(item.id)
                onOpen()
              }}
            >
              Open
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setPendingDelete(item.id)}>
              Delete
            </Button>
          </article>
        ))}
      </section>
      <Modal open={open} onOpenChange={setOpen} title="Name the part">
        <Field label="Name">
          <TextInput value={name} placeholder="Door latch" onChange={(event) => setName(event.target.value)} autoFocus />
        </Field>
        <Button
          className="mt-4"
          onClick={async () => {
            await createProject(name)
            setName('')
            setOpen(false)
            onOpen()
          }}
        >
          Create
        </Button>
      </Modal>
      <Modal open={!!pendingDelete} onOpenChange={(value) => !value && setPendingDelete(null)} title="Delete this part?">
        <p className="text-sm text-muted">Photos, measurements, and the mesh saved in this browser go with it.</p>
        <Button
          className="mt-4"
          variant="danger"
          onClick={async () => {
            if (pendingDelete) await deleteProject(pendingDelete)
            setPendingDelete(null)
          }}
        >
          Delete part
        </Button>
      </Modal>
    </div>
  )
}
