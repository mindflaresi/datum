import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import type { MeshData } from '@/lib/extrude.ts'
import { boundsOf, inverseTransformPoint, seatShift, transformPoint, type Transform } from '@/lib/transform.ts'
import type { Measurement3D } from '@/lib/domain.ts'

export function ModelViewer({
  mesh,
  transform,
  measurements,
  snap,
  color,
  wire,
  theme,
  onPick,
}: {
  mesh: MeshData | null
  transform: Transform
  measurements: Measurement3D[]
  snap: boolean
  color: string
  wire: boolean
  theme: 'dark' | 'light'
  onPick: (point: [number, number, number]) => void
}) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const labelsRef = useRef<HTMLDivElement>(null)
  const dropRef = useRef<(() => void) | null>(null)
  const state = useRef({
    mesh,
    transform,
    measurements,
    snap,
    color,
    wire,
    theme,
    onPick,
  })
  state.current = { mesh, transform, measurements, snap, color, wire, theme, onPick }

  useEffect(() => {
    const wrap = wrapRef.current
    if (!wrap) return
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1))
    renderer.setSize(wrap.clientWidth, wrap.clientHeight)
    renderer.shadowMap.enabled = true
    wrap.appendChild(renderer.domElement)
    renderer.domElement.className = 'h-full w-full'
    renderer.domElement.style.touchAction = 'none'

    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 8000)
    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    const hemi = new THREE.HemisphereLight('#f4f0e4', '#2a2722', 1.15)
    const dir = new THREE.DirectionalLight('#fff6ea', 2.1)
    dir.position.set(80, 160, 60)
    dir.castShadow = true
    dir.shadow.mapSize.set(1024, 1024)
    dir.shadow.camera.left = -140
    dir.shadow.camera.right = 140
    dir.shadow.camera.top = 140
    dir.shadow.camera.bottom = -140
    scene.add(hemi, dir)
    const grid = new THREE.GridHelper(220, 22, '#ff5c2a', '#3d463c')
    scene.add(grid)
    const bed = new THREE.Mesh(
      new THREE.PlaneGeometry(220, 220),
      new THREE.MeshStandardMaterial({ color: '#1a1e1b', roughness: 1 }),
    )
    bed.rotation.x = -Math.PI / 2
    bed.position.y = -0.05
    bed.receiveShadow = true
    scene.add(bed)
    const part = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.MeshStandardMaterial({ color: '#e7d7c3', roughness: 0.48, metalness: 0.04 }),
    )
    part.castShadow = true
    part.visible = false
    scene.add(part)
    const dots = new THREE.Group()
    scene.add(dots)
    const lines = new THREE.Group()
    scene.add(lines)

    let fitted = ''
    const raycaster = new THREE.Raycaster()
    const pointer = new THREE.Vector2()
    let downX = 0
    let downY = 0

    const seatOf = () => {
      const current = state.current
      if (!current.mesh) return { x: 0, y: 0, z: 0, bounds: null }
      const bounds = boundsOf(current.mesh.positions, current.transform)
      return { ...seatShift(bounds), bounds }
    }

    const rebuild = () => {
      const current = state.current
      scene.background = new THREE.Color(current.theme === 'dark' ? '#141815' : '#d9d3c6')
      const material = part.material as THREE.MeshStandardMaterial
      material.color.set(current.color)
      material.wireframe = current.wire
      material.needsUpdate = true
      if (!current.mesh) {
        part.visible = false
        return
      }
      const seat = seatOf()
      const src = current.mesh.positions
      const baked = new Float32Array(src.length)
      for (let i = 0; i < src.length; i += 3) {
        const [x, y, z] = transformPoint(src[i], src[i + 1], src[i + 2], current.transform)
        baked[i] = x + seat.x
        baked[i + 1] = y + seat.y
        baked[i + 2] = z + seat.z
      }
      const geom = new THREE.BufferGeometry()
      geom.setAttribute('position', new THREE.BufferAttribute(baked, 3))
      const index = current.mesh.indices.length ? current.mesh.indices : Uint32Array.from({ length: src.length / 3 }, (_, i) => i)
      geom.setIndex(new THREE.BufferAttribute(index, 1))
      geom.computeVertexNormals()
      part.geometry.dispose()
      part.geometry = geom
      part.visible = true
      const key = `${src.length}:${current.transform.scale}`
      if (key !== fitted && seat.bounds) {
        fitted = key
        const radius = Math.max(seat.bounds.sx, seat.bounds.sy, seat.bounds.sz, 30)
        camera.position.set(radius * 0.95, radius * 0.72, radius * 1.15)
        controls.target.set(0, seat.bounds.sy * 0.35, 0)
        controls.update()
      }
    }

    const rebuildMarks = () => {
      const current = state.current
      dots.clear()
      lines.clear()
      const seat = seatOf()
      const labelHost = labelsRef.current
      if (labelHost) labelHost.innerHTML = ''
      for (const mark of current.measurements) {
        const A = transformPoint(mark.a[0], mark.a[1], mark.a[2], current.transform)
        const B = transformPoint(mark.b[0], mark.b[1], mark.b[2], current.transform)
        const a = new THREE.Vector3(A[0] + seat.x, A[1] + seat.y, A[2] + seat.z)
        const b = new THREE.Vector3(B[0] + seat.x, B[1] + seat.y, B[2] + seat.z)
        const geom = new THREE.BufferGeometry().setFromPoints([a, b])
        lines.add(new THREE.Line(geom, new THREE.LineBasicMaterial({ color: '#d6ff4a' })))
        for (const p of [a, b]) {
          const dot = new THREE.Mesh(
            new THREE.SphereGeometry(1.1, 12, 12),
            new THREE.MeshBasicMaterial({ color: '#d6ff4a' }),
          )
          dot.position.copy(p)
          dots.add(dot)
        }
        if (labelHost) {
          const el = document.createElement('div')
          el.dataset.ax = String(a.x)
          el.dataset.ay = String(a.y)
          el.dataset.az = String(a.z)
          el.dataset.bx = String(b.x)
          el.dataset.by = String(b.y)
          el.dataset.bz = String(b.z)
          el.textContent = mark.label
          el.className = 'absolute -translate-x-1/2 -translate-y-full rounded-full bg-lcd-bg px-2 py-0.5 font-mono text-[10px] text-lcd'
          labelHost.appendChild(el)
        }
      }
    }

    const pick = (clientX: number, clientY: number) => {
      const current = state.current
      if (!current.mesh || !part.visible) return
      const rect = renderer.domElement.getBoundingClientRect()
      pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1
      pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1
      raycaster.setFromCamera(pointer, camera)
      const hit = raycaster.intersectObject(part, false)[0]
      if (!hit) return
      const seat = seatOf()
      if (current.snap && hit.face) {
        const geom = part.geometry
        const attr = geom.getAttribute('position')
        let best = hit.point
        let bestD = 18
        for (const index of [hit.face.a, hit.face.b, hit.face.c]) {
          const v = new THREE.Vector3().fromBufferAttribute(attr as THREE.BufferAttribute, index).project(camera)
          const sx = (v.x * 0.5 + 0.5) * rect.width
          const sy = (-v.y * 0.5 + 0.5) * rect.height
          const d = Math.hypot(sx - (clientX - rect.left), sy - (clientY - rect.top))
          if (d < bestD) {
            bestD = d
            best = new THREE.Vector3().fromBufferAttribute(attr as THREE.BufferAttribute, index)
          }
        }
        if (best !== hit.point) {
          const baseIndex = [hit.face.a, hit.face.b, hit.face.c].find((index) => {
            const v = new THREE.Vector3().fromBufferAttribute(attr as THREE.BufferAttribute, index)
            return v.distanceTo(best) < 1e-4
          })
          if (baseIndex != null) {
            const src = current.mesh.positions
            current.onPick([src[baseIndex * 3], src[baseIndex * 3 + 1], src[baseIndex * 3 + 2]])
            return
          }
        }
      }
      const base = inverseTransformPoint(hit.point.x - seat.x, hit.point.y - seat.y, hit.point.z - seat.z, current.transform)
      current.onPick(base)
    }

    const onDown = (event: PointerEvent) => {
      downX = event.clientX
      downY = event.clientY
    }
    const onUp = (event: PointerEvent) => {
      if (Math.hypot(event.clientX - downX, event.clientY - downY) < 6) pick(event.clientX, event.clientY)
    }
    renderer.domElement.addEventListener('pointerdown', onDown)
    renderer.domElement.addEventListener('pointerup', onUp)
    dropRef.current = () => {
      const rect = renderer.domElement.getBoundingClientRect()
      pick(rect.left + rect.width / 2, rect.top + rect.height / 2)
    }

    let frame = 0
    const loop = () => {
      frame = requestAnimationFrame(loop)
      const w = wrap.clientWidth
      const h = wrap.clientHeight
      if (renderer.domElement.width !== Math.floor(w * renderer.getPixelRatio()) || camera.aspect !== w / Math.max(1, h)) {
        camera.aspect = w / Math.max(1, h)
        camera.updateProjectionMatrix()
        renderer.setSize(w, h)
      }
      controls.update()
      renderer.render(scene, camera)
      const host = labelsRef.current
      if (!host) return
      const width = renderer.domElement.clientWidth
      const height = renderer.domElement.clientHeight
      for (const el of host.children) {
        const node = el as HTMLDivElement
        const mid = new THREE.Vector3(
          (Number(node.dataset.ax) + Number(node.dataset.bx)) / 2,
          (Number(node.dataset.ay) + Number(node.dataset.by)) / 2,
          (Number(node.dataset.az) + Number(node.dataset.bz)) / 2,
        )
        mid.project(camera)
        node.style.left = `${(mid.x * 0.5 + 0.5) * width}px`
        node.style.top = `${(-mid.y * 0.5 + 0.5) * height}px`
        node.style.display = mid.z < 1 ? 'block' : 'none'
      }
    }
    let signature = ''
    const sync = () => {
      const current = state.current
      const next = JSON.stringify({
        n: current.mesh?.positions.length ?? 0,
        t: current.transform,
        m: current.measurements,
        color: current.color,
        wire: current.wire,
        theme: current.theme,
        snap: current.snap,
      })
      if (next === signature) return
      signature = next
      rebuild()
      rebuildMarks()
    }
    sync()
    loop()
    const poll = window.setInterval(sync, 150)

    return () => {
      cancelAnimationFrame(frame)
      window.clearInterval(poll)
      renderer.domElement.removeEventListener('pointerdown', onDown)
      renderer.domElement.removeEventListener('pointerup', onUp)
      controls.dispose()
      renderer.dispose()
      wrap.removeChild(renderer.domElement)
    }
  }, [])

  return (
    <div ref={wrapRef} className="relative h-full min-h-72 w-full overflow-hidden rounded-3xl" data-testid="model-view">
      <div ref={labelsRef} className="pointer-events-none absolute inset-0" />
      <button
        type="button"
        className="absolute bottom-3 left-1/2 z-10 min-h-11 -translate-x-1/2 rounded-full bg-lcd px-4 font-mono text-xs text-lcd-bg"
        onClick={() => dropRef.current?.()}
      >
        Drop point at crosshair
      </button>
      <div className="pointer-events-none absolute left-1/2 top-1/2 size-6 -translate-x-1/2 -translate-y-1/2 rounded-full border border-lcd" />
    </div>
  )
}
