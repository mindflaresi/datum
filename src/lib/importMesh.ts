import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import * as THREE from 'three'
import type { MeshData } from './extrude.ts'
import { parseObj, parseStl, zUpToYUp } from './stl.ts'

export type RawMesh = {
  positions: Float32Array
  indices: Uint32Array
  name: string
}

function mapZUp(positions: Float32Array): Float32Array {
  const out = new Float32Array(positions.length)
  for (let i = 0; i < positions.length; i += 3) {
    const [x, y, z] = zUpToYUp(positions[i], positions[i + 1], positions[i + 2])
    out[i] = x
    out[i + 1] = y
    out[i + 2] = z
  }
  return out
}

export async function readMeshFile(file: File, zUp: boolean): Promise<RawMesh> {
  const name = file.name.replace(/\.[^.]+$/, '')
  const lower = file.name.toLowerCase()
  if (lower.endsWith('.stl')) {
    const parsed = parseStl(await file.arrayBuffer())
    return { name, indices: parsed.indices, positions: zUp ? mapZUp(parsed.positions) : parsed.positions }
  }
  if (lower.endsWith('.obj')) {
    const parsed = parseObj(await file.text())
    return { name, indices: parsed.indices, positions: zUp ? mapZUp(parsed.positions) : parsed.positions }
  }
  if (lower.endsWith('.glb') || lower.endsWith('.gltf')) {
    const loader = new GLTFLoader()
    const gltf = await loader.parseAsync(await file.arrayBuffer(), '')
    gltf.scene.updateMatrixWorld(true)
    const positions: number[] = []
    const indices: number[] = []
    gltf.scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh
      if (!mesh.isMesh) return
      const geom = mesh.geometry
      const attr = geom.getAttribute('position')
      if (!attr) return
      const start = positions.length / 3
      const v = new THREE.Vector3()
      for (let i = 0; i < attr.count; i++) {
        v.fromBufferAttribute(attr as THREE.BufferAttribute, i).applyMatrix4(mesh.matrixWorld)
        positions.push(v.x, v.y, v.z)
      }
      if (geom.index) {
        for (let i = 0; i < geom.index.count; i++) indices.push(start + geom.index.getX(i))
      } else {
        for (let i = 0; i < attr.count; i++) indices.push(start + i)
      }
    })
    const raw = new Float32Array(positions)
    return { name, indices: new Uint32Array(indices), positions: zUp ? mapZUp(raw) : raw }
  }
  throw new Error('Use an STL, OBJ, or GLB file.')
}

export function asMesh(raw: RawMesh): MeshData {
  return { positions: raw.positions, indices: raw.indices }
}

export async function meshToGlb(mesh: MeshData): Promise<ArrayBuffer> {
  const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js')
  const geom = new THREE.BufferGeometry()
  geom.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3))
  geom.setIndex(new THREE.BufferAttribute(mesh.indices, 1))
  geom.computeVertexNormals()
  const material = new THREE.MeshStandardMaterial({ color: '#e7d7c3', roughness: 0.55, metalness: 0.02 })
  const object = new THREE.Mesh(geom, material)
  const exporter = new GLTFExporter()
  const result = await exporter.parseAsync(object, { binary: true })
  return result as ArrayBuffer
}
