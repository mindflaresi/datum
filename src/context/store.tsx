import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { calibrateAruco, recalibrate } from '@/lib/calibrate.ts'
import type { Calibration } from '@/lib/calibrate.ts'
import { detectMarkers } from '@/lib/detect.ts'
import { DEFAULT_SETTINGS, type Measurement2D, type Measurement3D, type OutlineModel, type PhotoMeta, type Project, type Settings } from '@/lib/domain.ts'
import { extrudePolygon, type MeshData } from '@/lib/extrude.ts'
import { circlePoints } from '@/lib/geometry.ts'
import { assessRgba } from '@/lib/imageQuality.ts'
import { DEMO_PART, renderSheetPhoto } from '@/lib/sampleScene.ts'
import { deletePhotoBlob, deleteProjectStore, listProjects, loadMesh, loadPhotoBlob, saveMesh, savePhotoBlob, saveProject } from '@/lib/storage.ts'
import { IDENTITY_TRANSFORM, type Transform } from '@/lib/transform.ts'
import { uid } from '@/lib/utils.ts'

type Api = {
  ready: boolean
  memoryOnly: boolean
  projects: Project[]
  project: Project | null
  mesh: MeshData | null
  photoUrls: Record<string, string>
  settings: Settings
  busy: string | null
  setUnit: (unit: Settings['unit']) => void
  setTheme: (theme: Settings['theme']) => void
  setDefaultRuler: (mm: number | null) => void
  createProject: (name?: string) => Promise<void>
  openProject: (id: string) => Promise<void>
  closeProject: () => void
  deleteProject: (id: string) => Promise<void>
  renameProject: (name: string) => void
  loadDemo: () => Promise<void>
  setRuler: (mm: number | null) => void
  setCameraHeight: (mm: number | null) => void
  addPhotoFile: (file: Blob, meta: Pick<PhotoMeta, 'ring' | 'azimuth'>) => Promise<void>
  deletePhoto: (id: string) => Promise<void>
  setActivePhoto: (id: string) => void
  setCalibration: (photoId: string, cal: Calibration | null) => void
  addMeasurement2d: (m: Omit<Measurement2D, 'id'>) => void
  updateMeasurement2d: (id: string, patch: Partial<Measurement2D>) => void
  deleteMeasurement2d: (id: string) => void
  setOutline: (outline: OutlineModel | null) => void
  setMesh: (mesh: MeshData | null, name: string | null, snap?: boolean) => Promise<void>
  setTransform: (patch: Partial<Transform>) => void
  addMeasurement3d: (m: Omit<Measurement3D, 'id'>) => void
  updateMeasurement3d: (id: string, patch: Partial<Measurement3D>) => void
  deleteMeasurement3d: (id: string) => void
  setSnap: (snap: boolean) => void
}

const Ctx = createContext<Api | null>(null)
const SETTINGS_KEY = 'datum-settings'

function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY)
    if (!raw) {
      const theme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
      return { ...DEFAULT_SETTINGS, theme }
    }
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) }
  } catch {
    return DEFAULT_SETTINGS
  }
}

function blankProject(name: string, ruler: number | null): Project {
  const now = Date.now()
  return {
    id: uid(),
    name,
    createdAt: now,
    updatedAt: now,
    rulerMeasuredMm: ruler,
    cameraHeightMm: null,
    photos: [],
    activePhotoId: null,
    calibrations: {},
    measurements2d: [],
    outline: null,
    measurements3d: [],
    transform: { ...IDENTITY_TRANSFORM },
    meshName: null,
    snap: true,
  }
}

async function fileToCanvas(file: Blob): Promise<{ canvas: HTMLCanvasElement; width: number; height: number }> {
  const bmp = await createImageBitmap(file)
  const canvas = document.createElement('canvas')
  canvas.width = bmp.width
  canvas.height = bmp.height
  canvas.getContext('2d')!.drawImage(bmp, 0, 0)
  bmp.close()
  return { canvas, width: canvas.width, height: canvas.height }
}

export function ProjectProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<Settings>(loadSettings)
  const [projects, setProjects] = useState<Project[]>([])
  const [project, setProject] = useState<Project | null>(null)
  const [mesh, setMeshState] = useState<MeshData | null>(null)
  const [photoUrls, setPhotoUrls] = useState<Record<string, string>>({})
  const [ready, setReady] = useState(false)
  const [memoryOnly, setMemoryOnly] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)

  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme
    const meta = document.querySelector('meta[name="theme-color"]')
    meta?.setAttribute('content', settings.theme === 'dark' ? '#101310' : '#e7e1d4')
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings))
  }, [settings])

  useEffect(() => {
    listProjects()
      .then(setProjects)
      .catch(() => setMemoryOnly(true))
      .finally(() => setReady(true))
  }, [])

  useEffect(() => {
    if (!project || memoryOnly) return
    const handle = window.setTimeout(() => {
      saveProject(project).catch((error: unknown) => {
        const name = error instanceof DOMException ? error.name : ''
        toast.error(name === 'QuotaExceededError' ? 'This phone is out of storage for photos.' : 'Could not save this part.')
      })
    }, 250)
    return () => window.clearTimeout(handle)
  }, [project, memoryOnly])

  function patch(fn: (current: Project) => Project) {
    setProject((current) => (current ? { ...fn(current), updatedAt: Date.now() } : current))
    setProjects((list) => {
      if (!project) return list
      const next = { ...fn(project), updatedAt: Date.now() }
      const without = list.filter((item) => item.id !== next.id)
      return [next, ...without]
    })
  }

  async function remember(next: Project, blobs?: Record<string, Blob>, nextMesh?: MeshData | null) {
    setProject(next)
    setProjects((list) => [next, ...list.filter((item) => item.id !== next.id)])
    if (blobs) {
      const urls: Record<string, string> = {}
      for (const [id, blob] of Object.entries(blobs)) urls[id] = URL.createObjectURL(blob)
      setPhotoUrls(urls)
    }
    if (nextMesh !== undefined) setMeshState(nextMesh)
    if (memoryOnly) return
    await saveProject(next)
    if (blobs) {
      for (const [id, blob] of Object.entries(blobs)) await savePhotoBlob(next.id, id, blob)
    }
    if (nextMesh !== undefined) await saveMesh(next.id, nextMesh)
  }

  async function openProject(id: string) {
    const found = projects.find((item) => item.id === id)
    if (!found) return
    setBusy('Opening part…')
    try {
      const urls: Record<string, string> = {}
      if (!memoryOnly) {
        for (const photo of found.photos) {
          const blob = await loadPhotoBlob(found.id, photo.id)
          if (blob) urls[photo.id] = URL.createObjectURL(blob)
        }
        setMeshState(await loadMesh(found.id))
      }
      setPhotoUrls((prev) => {
        for (const url of Object.values(prev)) URL.revokeObjectURL(url)
        return urls
      })
      setProject(found)
    } finally {
      setBusy(null)
    }
  }

  const api = useMemo<Api>(() => {
    return {
      ready,
      memoryOnly,
      projects,
      project,
      mesh,
      photoUrls,
      settings,
      busy,
      setUnit: (unit) => setSettings((s) => ({ ...s, unit })),
      setTheme: (theme) => setSettings((s) => ({ ...s, theme })),
      setDefaultRuler: (mm) => setSettings((s) => ({ ...s, defaultRulerMm: mm })),
      createProject: async (name) => {
        const next = blankProject(name?.trim() || `Part ${projects.length + 1}`, settings.defaultRulerMm)
        await remember(next, {}, null)
      },
      openProject,
      closeProject: () => setProject(null),
      deleteProject: async (id) => {
        if (!memoryOnly) await deleteProjectStore(id).catch(() => undefined)
        setProjects((list) => list.filter((item) => item.id !== id))
        if (project?.id === id) {
          setProject(null)
          setMeshState(null)
        }
      },
      renameProject: (name) => patch((p) => ({ ...p, name: name.trim() || p.name })),
      loadDemo: async () => {
        setBusy('Building the sample bracket…')
        try {
          const photo = renderSheetPhoto({ keystone: true, noise: 8, gradient: true, blur: 1 })
          const hits = detectMarkers(photo.rgba, photo.width, photo.height)
          const cal = hits.length ? calibrateAruco(hits, 1) : null
          const canvas = document.createElement('canvas')
          canvas.width = photo.width
          canvas.height = photo.height
          canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(photo.rgba), photo.width, photo.height), 0, 0)
          const blob = await new Promise<Blob>((resolve, reject) => {
            canvas.toBlob((value) => (value ? resolve(value) : reject(new Error('encode'))), 'image/jpeg', 0.92)
          })
          const quality = assessRgba(photo.rgba, photo.width, photo.height)
          const photoId = uid()
          const meshData = extrudePolygon(
            [
              { x: DEMO_PART.x0, y: DEMO_PART.y0 },
              { x: DEMO_PART.x1, y: DEMO_PART.y0 },
              { x: DEMO_PART.x1, y: DEMO_PART.y1 },
              { x: DEMO_PART.x0, y: DEMO_PART.y1 },
            ],
            [circlePoints(DEMO_PART.holeX, DEMO_PART.holeY, DEMO_PART.holeR, 28)],
            DEMO_PART.height,
          )
          const now = Date.now()
          const next = blankProject('Sample bracket', 50)
          next.createdAt = now
          next.cameraHeightMm = 400
          next.photos = [
            {
              id: photoId,
              width: photo.width,
              height: photo.height,
              createdAt: now,
              ring: 'top',
              azimuth: null,
              blur: quality.blur,
              exposure: quality.exposure,
              sharpness: quality.sharpness,
            },
          ]
          next.activePhotoId = photoId
          if (cal) next.calibrations[photoId] = cal
          if (cal) {
            next.measurements2d = [
              {
                id: uid(),
                photoId,
                label: 'Across the top',
                a: photo.topEdgeImg[0],
                b: photo.topEdgeImg[1],
                placementPx: 1.2,
                featureHeightMm: 0,
              },
            ]
          }
          next.meshName = 'Sample bracket'
          next.snap = true
          next.measurements3d = [
            { id: uid(), label: 'Top edge', a: [DEMO_PART.x0, DEMO_PART.height, DEMO_PART.y0], b: [DEMO_PART.x1, DEMO_PART.height, DEMO_PART.y0] },
            { id: uid(), label: 'Thickness', a: [0, 0, 0], b: [0, DEMO_PART.height, 0] },
          ]
          await remember(next, { [photoId]: blob }, meshData)
          if (!cal) toast.error('The sample photo did not show its markers. The 3D bracket is still here.')
        } finally {
          setBusy(null)
        }
      },
      setRuler: (mm) => {
        patch((p) => {
          const calibrations = { ...p.calibrations }
          for (const [id, cal] of Object.entries(calibrations)) {
            const next = recalibrate(cal, mm == null ? 1 : mm / 50)
            if (next) calibrations[id] = next
          }
          return { ...p, rulerMeasuredMm: mm, calibrations }
        })
        setSettings((s) => ({ ...s, defaultRulerMm: mm }))
      },
      setCameraHeight: (mm) => patch((p) => ({ ...p, cameraHeightMm: mm })),
      addPhotoFile: async (file, meta) => {
        if (!project) {
          toast.error('Create a part before adding photos.')
          return
        }
        setBusy('Reading photo…')
        try {
          const { canvas, width, height } = await fileToCanvas(file)
          const rgba = canvas.getContext('2d')!.getImageData(0, 0, width, height)
          const quality = assessRgba(rgba.data, width, height)
          const jpeg = await new Promise<Blob>((resolve, reject) => {
            canvas.toBlob((value) => (value ? resolve(value) : reject(new Error('encode'))), 'image/jpeg', 0.92)
          })
          const photo: PhotoMeta = {
            id: uid(),
            width,
            height,
            createdAt: Date.now(),
            ring: meta.ring,
            azimuth: meta.azimuth,
            blur: quality.blur,
            exposure: quality.exposure,
            sharpness: quality.sharpness,
          }
          if (!memoryOnly) await savePhotoBlob(project.id, photo.id, jpeg)
          setPhotoUrls((urls) => ({ ...urls, [photo.id]: URL.createObjectURL(jpeg) }))
          patch((p) => ({
            ...p,
            photos: [...p.photos, photo],
            activePhotoId: photo.id,
          }))
          if (quality.sharpness === 'blurry') toast.warning('That frame looks soft. Brace your elbows and shoot it again.')
          else if (quality.exposure !== 'ok') toast.warning(quality.exposure === 'dark' ? 'That frame is dark.' : 'That frame is blown out.')
        } catch {
          toast.error('This photo could not be read. On iPhone, set the camera to Most Compatible (JPEG).')
        } finally {
          setBusy(null)
        }
      },
      deletePhoto: async (id) => {
        if (!project) return
        if (!memoryOnly) await deletePhotoBlob(project.id, id).catch(() => undefined)
        setPhotoUrls((urls) => {
          if (urls[id]) URL.revokeObjectURL(urls[id])
          const next = { ...urls }
          delete next[id]
          return next
        })
        patch((p) => {
          const calibrations = { ...p.calibrations }
          delete calibrations[id]
          const photos = p.photos.filter((photo) => photo.id !== id)
          return {
            ...p,
            photos,
            calibrations,
            measurements2d: p.measurements2d.filter((m) => m.photoId !== id),
            outline: p.outline?.photoId === id ? null : p.outline,
            activePhotoId: p.activePhotoId === id ? (photos.at(-1)?.id ?? null) : p.activePhotoId,
          }
        })
      },
      setActivePhoto: (id) => patch((p) => ({ ...p, activePhotoId: id })),
      setCalibration: (photoId, cal) =>
        patch((p) => {
          const calibrations = { ...p.calibrations }
          if (cal) calibrations[photoId] = cal
          else delete calibrations[photoId]
          return { ...p, calibrations }
        }),
      addMeasurement2d: (m) => patch((p) => ({ ...p, measurements2d: [...p.measurements2d, { ...m, id: uid() }] })),
      updateMeasurement2d: (id, partial) =>
        patch((p) => ({
          ...p,
          measurements2d: p.measurements2d.map((m) => (m.id === id ? { ...m, ...partial } : m)),
        })),
      deleteMeasurement2d: (id) => patch((p) => ({ ...p, measurements2d: p.measurements2d.filter((m) => m.id !== id) })),
      setOutline: (outline) => patch((p) => ({ ...p, outline })),
      setMesh: async (next, name, snap) => {
        setMeshState(next)
        if (project && !memoryOnly) await saveMesh(project.id, next).catch(() => toast.error('Could not store the mesh.'))
        patch((p) => ({
          ...p,
          meshName: name,
          snap: snap ?? p.snap,
          measurements3d: [],
        }))
      },
      setTransform: (partial) => patch((p) => ({ ...p, transform: { ...p.transform, ...partial } })),
      addMeasurement3d: (m) => patch((p) => ({ ...p, measurements3d: [...p.measurements3d, { ...m, id: uid() }] })),
      updateMeasurement3d: (id, partial) =>
        patch((p) => ({
          ...p,
          measurements3d: p.measurements3d.map((m) => (m.id === id ? { ...m, ...partial } : m)),
        })),
      deleteMeasurement3d: (id) => patch((p) => ({ ...p, measurements3d: p.measurements3d.filter((m) => m.id !== id) })),
      setSnap: (snap) => patch((p) => ({ ...p, snap })),
    }
    // The API closes over the latest project on purpose. Screens call it from events.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, memoryOnly, projects, project, mesh, photoUrls, settings, busy])

  return <Ctx.Provider value={api}>{children}</Ctx.Provider>
}

export function useProject() {
  const ctx = useContext(Ctx)
  if (!ctx) throw new Error('useProject outside provider')
  return ctx
}
