import type { Calibration } from './calibrate.ts'
import type { RingId } from './capturePlan.ts'
import type { Point } from './geometry.ts'
import type { Exposure, Sharpness } from './imageQuality.ts'
import type { Transform } from './transform.ts'

export type Settings = {
  unit: 'mm' | 'in'
  theme: 'dark' | 'light'
  defaultRulerMm: number | null
}

export type PhotoMeta = {
  id: string
  width: number
  height: number
  createdAt: number
  ring: RingId
  azimuth: number | null
  blur: number
  exposure: Exposure
  sharpness: Sharpness
}

export type Measurement2D = {
  id: string
  photoId: string
  label: string
  a: Point
  b: Point
  placementPx: number
  featureHeightMm: number
}

export type OutlineModel = {
  photoId: string
  outer: Point[]
  holes: Point[][]
  heightMm: number
}

export type Measurement3D = {
  id: string
  label: string
  a: [number, number, number]
  b: [number, number, number]
}

export type Project = {
  id: string
  name: string
  createdAt: number
  updatedAt: number
  rulerMeasuredMm: number | null
  cameraHeightMm: number | null
  photos: PhotoMeta[]
  activePhotoId: string | null
  calibrations: Record<string, Calibration>
  measurements2d: Measurement2D[]
  outline: OutlineModel | null
  measurements3d: Measurement3D[]
  transform: Transform
  meshName: string | null
  snap: boolean
}

export const DEFAULT_SETTINGS: Settings = {
  unit: 'mm',
  theme: 'dark',
  defaultRulerMm: null,
}
