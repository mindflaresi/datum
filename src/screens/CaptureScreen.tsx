import JSZip from 'jszip'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button.tsx'
import { AZIMUTHS, RINGS, coverage, suggestRing, type RingId } from '@/lib/capturePlan.ts'
import { useProject } from '@/context/store.tsx'
import { downloadBlob } from '@/lib/utils.ts'

export function CaptureScreen() {
  const { project, addPhotoFile, deletePhoto, photoUrls } = useProject()
  const videoRef = useRef<HTMLVideoElement>(null)
  const [stream, setStream] = useState<MediaStream | null>(null)
  const [cameraError, setCameraError] = useState<string | null>(null)
  const [ring, setRing] = useState<RingId>('top')
  const [azimuth, setAzimuth] = useState(0)
  const [resolution, setResolution] = useState('')
  const [tilt, setTilt] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const galleryRef = useRef<HTMLInputElement>(null)
  const score = coverage(project?.photos ?? [])

  useEffect(() => {
    return () => {
      stream?.getTracks().forEach((track) => track.stop())
    }
  }, [stream])

  async function startCamera() {
    setCameraError(null)
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('This browser has no camera API. Use the full-resolution camera button, or add a photo from the gallery.')
      return
    }
    try {
      const next = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 3840 },
          height: { ideal: 2160 },
        },
      })
      setStream(next)
      const video = videoRef.current
      if (video) {
        video.srcObject = next
        await video.play()
        setResolution(`${video.videoWidth}×${video.videoHeight}`)
      }
    } catch {
      setCameraError('Camera permission was blocked. On iPhone, use Safari (not an in-app browser) and allow the camera, or take a full-resolution photo instead.')
    }
  }

  async function enableTilt() {
    const orientation = DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> }
    try {
      if (orientation.requestPermission) {
        const result = await orientation.requestPermission()
        if (result !== 'granted') return
      }
      window.addEventListener('deviceorientation', (event) => {
        const suggested = suggestRing(event.beta)
        if (suggested) setTilt(`${Math.round(event.beta ?? 0)}° suggests the ${suggested} ring`)
      })
    } catch {
      toast.error('Tilt is unavailable in this browser.')
    }
  }

  async function shootPreview() {
    const video = videoRef.current
    if (!video || !video.videoWidth) return
    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    canvas.getContext('2d')!.drawImage(video, 0, 0)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92))
    if (!blob) return
    await addPhotoFile(blob, { ring, azimuth: ring === 'top' ? null : azimuth })
    advance()
  }

  function advance() {
    if (ring === 'top') {
      setRing('mid')
      return
    }
    const index = AZIMUTHS.indexOf(azimuth as (typeof AZIMUTHS)[number])
    setAzimuth(AZIMUTHS[(index + 1) % AZIMUTHS.length])
  }

  async function onFiles(files: FileList | null) {
    if (!files?.length) return
    for (const file of files) await addPhotoFile(file, { ring, azimuth: ring === 'top' ? null : azimuth })
    advance()
  }

  return (
    <div className="mx-auto flex h-full w-full max-w-3xl flex-col gap-3 px-4 py-3">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-semibold">Walk around the part</h2>
          <p className="text-sm text-muted">Top photo is enough to measure. The rings are for RealityScan, Polycam, or Meshroom.</p>
        </div>
        <p className="font-mono text-sm text-lcd" data-testid="coverage">
          {Math.round(score.score * 100)}%
        </p>
      </div>
      <div className="relative min-h-72 flex-1 overflow-hidden rounded-3xl bg-black">
        <video ref={videoRef} className="h-full w-full object-cover" playsInline muted autoPlay />
        {!stream ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#121612] p-6 text-center text-sm text-[#d7d2c6]">
            <Guide ring={ring} />
            <p>{RINGS.find((item) => item.id === ring)?.hint}</p>
            {cameraError ? <p className="text-warn">{cameraError}</p> : null}
          </div>
        ) : (
          <div className="pointer-events-none absolute inset-3 rounded-2xl border border-white/50" />
        )}
        {resolution ? <p className="absolute left-3 top-3 rounded-full bg-black/60 px-2 py-1 font-mono text-[10px] text-white">{resolution}</p> : null}
      </div>
      <div className="flex gap-2 overflow-auto">
        {RINGS.map((item) => (
          <Button key={item.id} size="sm" variant={ring === item.id ? 'default' : 'surface'} onClick={() => setRing(item.id)}>
            {item.label}
            {item.id === 'top' && score.top ? ' ✓' : ''}
          </Button>
        ))}
      </div>
      {ring !== 'top' ? (
        <div className="grid grid-cols-4 gap-2">
          {AZIMUTHS.map((deg) => {
            const taken = project?.photos.some((photo) => photo.ring === ring && photo.azimuth === deg)
            return (
              <Button key={deg} size="sm" variant={azimuth === deg ? 'lcd' : 'surface'} onClick={() => setAzimuth(deg)}>
                {deg}°{taken ? ' ✓' : ''}
              </Button>
            )
          })}
        </div>
      ) : null}
      {tilt ? <p className="text-xs text-muted">{tilt}</p> : null}
      <div className="grid grid-cols-2 gap-2">
        <Button onClick={() => (stream ? shootPreview() : startCamera())} disabled={!project} data-testid="shutter">
          {stream ? 'Capture preview' : 'Start camera'}
        </Button>
        <Button variant="surface" disabled={!project} onClick={() => fileRef.current?.click()}>
          Full-resolution photo
        </Button>
        <Button variant="surface" disabled={!project} onClick={() => galleryRef.current?.click()}>
          Add from gallery
        </Button>
        <Button variant="ghost" onClick={() => void enableTilt()}>
          Use tilt
        </Button>
        <Button
          variant="surface"
          disabled={!project?.photos.length}
          onClick={() => {
            if (!project) return
            const zip = new JSZip()
            const notes = {
              rulerMeasuredMm: project.rulerMeasuredMm,
              markersMm: 30,
              innerSquareMm: 100,
              photos: project.photos.map((item) => ({ id: item.id, ring: item.ring, azimuth: item.azimuth, width: item.width, height: item.height })),
            }
            zip.file('datum.json', JSON.stringify(notes, null, 2))
            zip.file(
              'README.txt',
              'Datum photo set. Reconstruct in RealityScan, Polycam, KIRI, or Meshroom, then import the STL or GLB back into Datum and scale it with a known distance. Marker squares are 30 mm when the sheet is printed at 100% and the 50 mm bar matches a ruler.\n',
            )
            void (async () => {
              for (const item of project.photos) {
                const url = photoUrls[item.id]
                if (!url) continue
                const bytes = await fetch(url).then((res) => res.arrayBuffer())
                const azimuth = item.azimuth == null ? 'top' : String(item.azimuth).padStart(3, '0')
                zip.file(`${item.ring}-${azimuth}.jpg`, bytes)
              }
              downloadBlob(await zip.generateAsync({ type: 'blob' }), 'datum-photos.zip')
            })()
          }}
        >
          Download photo set
        </Button>
      </div>
      {!project ? <p className="text-sm text-warn">Create a part on the Jobs tab before shooting.</p> : null}
      <div className="flex gap-2 overflow-auto pb-1">
        {project?.photos.map((photo) => (
          <button key={photo.id} className="relative shrink-0" onClick={() => deletePhoto(photo.id)} type="button">
            {photoUrls[photo.id] ? <img src={photoUrls[photo.id]} alt="" className="h-16 w-16 rounded-xl object-cover" /> : null}
            <span className="absolute bottom-1 left-1 rounded bg-black/70 px-1 font-mono text-[9px] text-white">
              {photo.ring}
              {photo.sharpness === 'blurry' ? ' soft' : ''}
            </span>
          </button>
        ))}
      </div>
      <input ref={fileRef} className="hidden" type="file" accept="image/*" capture="environment" onChange={(event) => void onFiles(event.target.files)} />
      <input ref={galleryRef} className="hidden" type="file" accept="image/*" multiple onChange={(event) => void onFiles(event.target.files)} />
    </div>
  )
}

function Guide({ ring }: { ring: RingId }) {
  return (
    <svg viewBox="0 0 160 120" className="h-28 w-44" aria-hidden>
      <rect x="28" y="28" width="104" height="72" fill="#f4f0e6" />
      <rect x="34" y="34" width="16" height="16" fill="#111" />
      <rect x="110" y="34" width="16" height="16" fill="#111" />
      <rect x="110" y="78" width="16" height="16" fill="#111" />
      <rect x="34" y="78" width="16" height="16" fill="#111" />
      <path d="M70 62h28l-8 16H62z" fill="#3a3d44" />
      {ring !== 'top' ? <path d="M80 8 L92 28 H68 Z" fill="#ff5c2a" transform={`rotate(${ring === 'low' ? 70 : ring === 'mid' ? 45 : 25} 80 40)`} /> : <circle cx="80" cy="18" r="6" fill="#ff5c2a" />}
    </svg>
  )
}
