import { measureSegment } from './measureMath.ts'
import { printScaleOf } from './sheet.ts'
import { bedFit, boundsOf, transformedDistance, type BedFit } from './transform.ts'
import type { Project } from './domain.ts'
import type { MeshData } from './extrude.ts'

export type Readout = {
  id: string
  kind: 'photo' | 'model'
  label: string
  mm: number
  inches: number
  uncertainty: number | null
}

export function photoReadouts(project: Project): Readout[] {
  const verified = project.rulerMeasuredMm != null
  return project.measurements2d.flatMap((m) => {
    const cal = project.calibrations[m.photoId]
    if (!cal) return []
    const result = measureSegment(cal, m.a, m.b, {
      placementPx: m.placementPx,
      rulerVerified: verified,
      cameraHeightMm: project.cameraHeightMm ?? undefined,
      featureHeightMm: m.featureHeightMm,
    })
    if (!result) return []
    return [
      {
        id: m.id,
        kind: 'photo' as const,
        label: m.label,
        mm: result.distanceMm,
        inches: result.distanceMm / 25.4,
        uncertainty: result.uncertaintyMm,
      },
    ]
  })
}

export function modelReadouts(project: Project): Readout[] {
  return project.measurements3d.map((m) => {
    const mm = transformedDistance(m.a, m.b, project.transform)
    return { id: m.id, kind: 'model' as const, label: m.label, mm, inches: mm / 25.4, uncertainty: null }
  })
}

export function modelBed(mesh: MeshData | null, project: Project | null): { fit: BedFit; bounds: ReturnType<typeof boundsOf> } | null {
  if (!mesh || !project) return null
  const bounds = boundsOf(mesh.positions, project.transform)
  return { bounds, fit: bedFit(bounds, project.transform.printerComp || 1) }
}

export function rulerLabel(measured: number | null): string {
  if (measured == null) return 'Printed ruler not checked — treat distances as about ±1.5%.'
  const scale = printScaleOf(measured)
  if (Math.abs(scale - 1) < 0.002) return `Ruler checked at ${measured.toFixed(1)} mm.`
  return `Ruler reads ${measured.toFixed(2)} mm instead of 50. Distances use that scale.`
}
