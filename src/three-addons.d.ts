declare module 'three' {
  export class Loader {
    constructor(manager?: unknown)
  }
  export class Object3D {
    traverse(callback: (obj: Mesh) => void): void
    updateMatrixWorld(force?: boolean): void
  }
  export class Color {
    constructor(hex: string)
  }
  export class Vector2 {
    constructor(x?: number, y?: number)
    x: number
    y: number
  }
  export class Vector3 {
    constructor(x?: number, y?: number, z?: number)
    x: number
    y: number
    z: number
    set(x: number, y: number, z: number): this
    copy(v: Vector3): this
    project(camera: unknown): this
    fromBufferAttribute(attr: unknown, index: number): this
    applyMatrix4(matrix: unknown): this
    distanceTo(v: Vector3): number
  }
  export class BufferGeometry {
    setAttribute(name: string, attribute: unknown): void
    setIndex(attribute: unknown): void
    computeVertexNormals(): void
    dispose(): void
    getAttribute(name: string): { count: number }
    index: { count: number; getX(index: number): number } | null
    setFromPoints(points: Vector3[]): BufferGeometry
  }
  export class BufferAttribute {
    constructor(array: ArrayLike<number>, itemSize: number)
  }
  export class MeshStandardMaterial {
    constructor(parameters?: object)
    color: { set(color: string): void }
    wireframe: boolean
    needsUpdate: boolean
    roughness: number
    metalness: number
  }
  export class MeshBasicMaterial {
    constructor(parameters?: object)
  }
  export class Mesh {
    constructor(geometry?: unknown, material?: unknown)
    isMesh: boolean
    geometry: BufferGeometry
    material: MeshStandardMaterial
    castShadow: boolean
    receiveShadow: boolean
    visible: boolean
    rotation: { x: number }
    position: { y: number; copy(v: Vector3): void }
    matrixWorld: unknown
  }
  export class WebGLRenderer {
    constructor(parameters?: object)
    domElement: HTMLCanvasElement
    shadowMap: { enabled: boolean }
    setPixelRatio(value: number): void
    setSize(width: number, height: number): void
    render(scene: unknown, camera: unknown): void
    dispose(): void
    getPixelRatio(): number
  }
  export class Scene {
    add(...objects: unknown[]): void
    background: unknown
  }
  export class Camera {}
  export class PerspectiveCamera extends Camera {
    constructor(fov: number, aspect: number, near: number, far: number)
    aspect: number
    position: { set(x: number, y: number, z: number): void }
    updateProjectionMatrix(): void
  }
  export class HemisphereLight {
    constructor(sky: string, ground: string, intensity: number)
  }
  export class DirectionalLight {
    constructor(color: string, intensity: number)
    position: { set(x: number, y: number, z: number): void }
    castShadow: boolean
    shadow: {
      mapSize: { set(width: number, height: number): void }
      camera: { left: number; right: number; top: number; bottom: number }
    }
  }
  export class GridHelper {
    constructor(size: number, divisions: number, color1: string, color2: string)
  }
  export class PlaneGeometry {
    constructor(width: number, height: number)
  }
  export class SphereGeometry {
    constructor(radius: number, widthSegments: number, heightSegments: number)
  }
  export class Group {
    add(...objects: unknown[]): void
    clear(): void
    children: unknown[]
  }
  export class Line {
    constructor(geometry: unknown, material: unknown)
  }
  export class LineBasicMaterial {
    constructor(parameters?: object)
  }
  export class Raycaster {
    setFromCamera(pointer: Vector2, camera: unknown): void
    intersectObject(object: unknown, recursive: boolean): Array<{ point: Vector3; face: { a: number; b: number; c: number } | null }>
  }
}

declare module 'three/addons/loaders/GLTFLoader.js' {
  import { Loader, Object3D } from 'three'
  export class GLTFLoader extends Loader {
    parseAsync(data: ArrayBuffer | string, path: string): Promise<{ scene: Object3D }>
  }
}

declare module 'three/addons/exporters/GLTFExporter.js' {
  export class GLTFExporter {
    parseAsync(input: object, options?: { binary?: boolean }): Promise<ArrayBuffer | object>
  }
}

declare module 'three/addons/controls/OrbitControls.js' {
  import type { Camera, Vector3 } from 'three'
  export class OrbitControls {
    constructor(camera: Camera, domElement?: HTMLElement)
    enabled: boolean
    enableDamping: boolean
    target: Vector3
    update(): void
    dispose(): void
  }
}
