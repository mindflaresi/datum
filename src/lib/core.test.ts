import { describe, expect, it } from 'vitest'
import { calibrateAruco, warpOrtho } from './calibrate.ts'
import { coverage } from './capturePlan.ts'
import { detectMarkers, paintMarker } from './detect.ts'
import { edgeUseCounts, extrudePolygon, signedVolume } from './extrude.ts'
import { circlePoints, convexHull, intersectLines, polygonArea, type Point } from './geometry.ts'
import { applyH, computeHomography, invert3, mul3 } from './homography.ts'
import { assessGray } from './imageQuality.ts'
import { hamming, MARKER_PATTERNS, rotatePattern } from './markers.ts'
import { estimateUncertainty, measureSegment, printerCompensation, scaleAdjustForKnown, applyParallax } from './measureMath.ts'
import { suggestOutline } from './outline.ts'
import { DEMO_PART, renderSheetPhoto } from './sampleScene.ts'
import { meshToObj, meshToStl, parseObj, parseStl, yUpToZUp, zUpToYUp } from './stl.ts'
import { boxPositions, inverseTransformPoint, orientForBed, scaleToMatch, transformPoint, transformedDistance } from './transform.ts'

function fillWhite(w: number, h: number): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(w * h * 4)
  rgba.fill(255)
  return rgba
}

function cornerError(actual: Point[], expected: Point[]): number {
  let worst = 0
  for (let i = 0; i < 4; i++) worst = Math.max(worst, Math.hypot(actual[i].x - expected[i].x, actual[i].y - expected[i].y))
  return worst
}

describe('homography', () => {
  it('inverts a 3×3 matrix', () => {
    const m = [2, 0, 0, 0, 3, 0, 0, 0, 4]
    const inv = invert3(m)!
    const I = mul3(m, inv)
    expect(I[0]).toBeCloseTo(1, 6)
    expect(I[4]).toBeCloseTo(1, 6)
    expect(I[8]).toBeCloseTo(1, 6)
    expect(I[1]).toBeCloseTo(0, 6)
  })

  it('recovers a projective mapping, including large pixel coordinates', () => {
    const Htrue = [1.4, 0.15, 40, -0.2, 1.7, -25, 0.0004, -0.0002, 1]
    const src = [
      { x: 0, y: 0 },
      { x: 1800, y: 20 },
      { x: 1760, y: 1400 },
      { x: 30, y: 1380 },
      { x: 900, y: 700 },
    ]
    const dst = src.map((p) => applyH(Htrue, p.x, p.y))
    const H = computeHomography(src, dst)!
    for (const p of src) {
      const q = applyH(H, p.x, p.y)
      const r = applyH(Htrue, p.x, p.y)
      expect(q.x).toBeCloseTo(r.x, 2)
      expect(q.y).toBeCloseTo(r.y, 2)
    }
  })

  it('rejects a collapsed point set', () => {
    const src = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 20, y: 0 },
      { x: 30, y: 0 },
    ]
    const dst = src.map((p) => ({ x: p.x, y: 5 }))
    expect(computeHomography(src, dst)).toBeNull()
  })
})

describe('geometry', () => {
  it('builds a counter-clockwise hull', () => {
    const hull = convexHull([
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 1, y: 1 },
      { x: 0, y: 1 },
      { x: 0.5, y: 0.5 },
    ])
    expect(hull).toHaveLength(4)
    expect(polygonArea(hull)).toBeGreaterThan(0)
  })

  it('intersects two lines', () => {
    const hit = intersectLines({ a: 1, b: 1, c: -1 }, { a: 1, b: -1, c: 0 })
    expect(hit!.x).toBeCloseTo(0.5, 6)
    expect(hit!.y).toBeCloseTo(0.5, 6)
  })
})

describe('marker dictionary', () => {
  it('keeps rotations far apart', () => {
    const rots = (bits: string) => {
      const all = [bits]
      for (let i = 0; i < 3; i++) all.push(rotatePattern(all[i]))
      return all
    }
    for (let i = 0; i < MARKER_PATTERNS.length; i++) {
      const mine = rots(MARKER_PATTERNS[i])
      expect(Math.min(...mine.slice(1).map((r) => hamming(MARKER_PATTERNS[i], r)))).toBeGreaterThanOrEqual(5)
      for (let j = i + 1; j < MARKER_PATTERNS.length; j++) {
        let best = 16
        for (const a of mine) for (const b of rots(MARKER_PATTERNS[j])) best = Math.min(best, hamming(a, b))
        expect(best).toBeGreaterThanOrEqual(8)
      }
    }
  })
})

describe('marker detection', () => {
  it('reads an axis-aligned marker and a marker rotated on the page', () => {
    const size = 180
    const margin = 36
    const w = size + margin * 2
    const h = w
    for (const id of [0, 1, 2, 3]) {
      const rgba = fillWhite(w, h)
      paintMarker(rgba, w, h, margin, margin, size, id, 0)
      const hits = detectMarkers(rgba, w, h)
      expect(hits.map((hit) => hit.id)).toEqual([id])
      expect(
        cornerError(hits[0].corners, [
          { x: margin, y: margin },
          { x: margin + size, y: margin },
          { x: margin + size, y: margin + size },
          { x: margin, y: margin + size },
        ]),
      ).toBeLessThan(3)
    }

    const rgba = fillWhite(w, h)
    paintMarker(rgba, w, h, margin, margin, size, 2, 1)
    const hits = detectMarkers(rgba, w, h)
    expect(hits.map((hit) => hit.id)).toEqual([2])
    expect(
      cornerError(hits[0].corners, [
        { x: margin + size, y: margin },
        { x: margin + size, y: margin + size },
        { x: margin, y: margin + size },
        { x: margin, y: margin },
      ]),
    ).toBeLessThan(3.5)
  })

  it('recovers a 60 mm edge from a keystone photo of the sheet', () => {
    const photo = renderSheetPhoto({ keystone: true, noise: 10, gradient: true, blur: 1 })
    const hits = detectMarkers(photo.rgba, photo.width, photo.height)
    expect(hits.map((hit) => hit.id).sort((a, b) => a - b)).toEqual([0, 1, 2, 3])
    const cal = calibrateAruco(hits, 1)!
    expect(cal.reprojMm).toBeLessThan(0.8)
    const measured = measureSegment(cal, photo.topEdgeImg[0], photo.topEdgeImg[1], {
      placementPx: 1.2,
      rulerVerified: true,
    })!
    expect(Math.abs(measured.distanceMm - (DEMO_PART.x1 - DEMO_PART.x0))).toBeLessThan(0.8)
    const ortho = warpOrtho(photo.rgba, photo.width, photo.height, cal, 4)!
    const px = Math.round((0 - ortho.bounds.minX) * ortho.pxPerMm)
    const py = Math.round((0 - ortho.bounds.minY) * ortho.pxPerMm)
    const i = (py * ortho.width + px) * 4
    expect(ortho.rgba[i]).toBeLessThan(80)
  })
})

describe('scale math', () => {
  it('combines marker fit, tap error, and an unverified print', () => {
    const u = estimateUncertainty({
      distanceMm: 100,
      reprojMm: 0.2,
      method: 'aruco',
      mmPerPx: 0.05,
      placementPx: 1,
      rulerVerified: false,
      parallaxMissMm: 0,
    })
    expect(u).toBeGreaterThan(1.5)
    expect(u).toBeLessThan(2.2)
  })

  it('corrects parallax toward the sheet origin', () => {
    const p = applyParallax({ x: 40, y: 0 }, 300, 30)
    expect(p.x).toBeCloseTo(36, 5)
  })

  it('sets a scale tweak from a known length', () => {
    const photo = renderSheetPhoto({ keystone: false })
    const hits = detectMarkers(photo.rgba, photo.width, photo.height)
    const cal = calibrateAruco(hits, 1)!
    const adjust = scaleAdjustForKnown(cal, photo.topEdgeImg[0], photo.topEdgeImg[1], 30)!
    const again = measureSegment({ ...cal, scaleAdjust: adjust }, photo.topEdgeImg[0], photo.topEdgeImg[1], {
      placementPx: 1,
      rulerVerified: true,
    })!
    expect(again.distanceMm).toBeCloseTo(30, 1)
  })

  it('compensates a fat test print', () => {
    expect(printerCompensation(20, 20.4)).toBeCloseTo(20 / 20.4, 6)
  })
})

describe('extrusion and STL', () => {
  it('extrudes a holed plate into a watertight solid of the right volume', () => {
    const outer = [
      { x: -30, y: -20 },
      { x: 30, y: -20 },
      { x: 30, y: 20 },
      { x: -30, y: 20 },
    ]
    const hole = circlePoints(15, 0, 5, 28)
    const mesh = extrudePolygon(outer, [hole], 8)
    const expected = (Math.abs(polygonArea(outer)) - Math.abs(polygonArea(hole))) * 8
    expect(signedVolume(mesh.positions, mesh.indices)).toBeCloseTo(expected, 2)
    for (const count of edgeUseCounts(mesh.indices).values()) expect(count).toBe(2)

    const stl = meshToStl(mesh)
    const parsed = parseStl(stl)
    let minZ = Infinity
    let maxZ = -Infinity
    let minX = Infinity
    let maxX = -Infinity
    let minY = Infinity
    let maxY = -Infinity
    for (let i = 0; i < parsed.positions.length; i += 3) {
      const [x, y, z] = [parsed.positions[i], parsed.positions[i + 1], parsed.positions[i + 2]]
      minX = Math.min(minX, x)
      maxX = Math.max(maxX, x)
      minY = Math.min(minY, y)
      maxY = Math.max(maxY, y)
      minZ = Math.min(minZ, z)
      maxZ = Math.max(maxZ, z)
    }
    expect(maxX - minX).toBeCloseTo(60, 3)
    expect(maxY - minY).toBeCloseTo(40, 3)
    expect(maxZ - minZ).toBeCloseTo(8, 3)
    expect(minZ).toBeCloseTo(0, 3)
  })

  it('round-trips an OBJ and a Y-up point through Z-up', () => {
    expect(zUpToYUp(...yUpToZUp(1, 2, 3))).toEqual([1, 2, 3])
    const mesh = extrudePolygon(
      [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 4 },
        { x: 0, y: 4 },
      ],
      [],
      2,
    )
    const parsed = parseObj(meshToObj(mesh))
    expect(parsed.indices.length).toBe(mesh.indices.length)
    expect(parsed.positions[0]).toBeCloseTo(yUpToZUp(mesh.positions[0], mesh.positions[1], mesh.positions[2])[0], 4)
  })

  it('reads an ASCII STL triangle', () => {
    const text = `solid t
      facet normal 0 0 1
        outer loop
          vertex 0 0 0
          vertex 1 0 0
          vertex 0 1 0
        endloop
      endfacet
    endsolid t`
    const bytes = new TextEncoder().encode(text)
    const mesh = parseStl(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength))
    expect(mesh.indices.length).toBe(3)
    expect(mesh.positions[3]).toBeCloseTo(1, 5)
  })
})

describe('bed orientation', () => {
  it('stands a 230 mm bar up so it fits the 250 mm height', () => {
    const pose = orientForBed(boxPositions(230, 20, 20), 1)
    expect(pose.fits).toBe(true)
    expect(pose.height).toBeCloseTo(230, 4)
    expect(pose.width).toBeLessThanOrEqual(220)
    expect(pose.depth).toBeLessThanOrEqual(220)
  })

  it('leaves a flat plate flat', () => {
    const pose = orientForBed(boxPositions(80, 6, 50), 1)
    expect(pose.fits).toBe(true)
    expect(pose.height).toBeCloseTo(6, 4)
  })

  it('reports a part that cannot fit', () => {
    const pose = orientForBed(boxPositions(300, 10, 10), 1)
    expect(pose.fits).toBe(false)
  })

  it('keeps distance under rotation and applies scale', () => {
    const t = { scale: 2, rotX: 0.4, rotY: 1.1, rotZ: -0.3, printerComp: 1 }
    const d = transformedDistance([0, 0, 0], [10, 0, 0], t)
    expect(d).toBeCloseTo(20, 5)
    const p = transformPoint(3, -4, 5, t)
    const back = inverseTransformPoint(p[0], p[1], p[2], t)
    expect(back[0]).toBeCloseTo(3, 5)
    expect(back[1]).toBeCloseTo(-4, 5)
    expect(back[2]).toBeCloseTo(5, 5)
    expect(scaleToMatch(10, 85.6)).toBeCloseTo(8.56, 5)
  })
})

describe('outline suggestion', () => {
  it('traces a dark rectangle and its hole on the sheet plane', () => {
    const pxPerMm = 4
    const bounds = { minX: -80, minY: -80, maxX: 80, maxY: 80 }
    const w = 160 * pxPerMm
    const h = w
    const gray = new Uint8Array(w * h).fill(236)
    const paint = (x0: number, y0: number, x1: number, y1: number, value: number) => {
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) gray[y * w + x] = value
    }
    const toPx = (mm: number) => Math.round((mm - bounds.minX) * pxPerMm)
    paint(toPx(-30), toPx(-20), toPx(30), toPx(20), 30)
    const cx = toPx(15)
    const cy = toPx(0)
    const r = 5 * pxPerMm
    for (let y = cy - r; y <= cy + r; y++) {
      for (let x = cx - r; x <= cx + r; x++) {
        if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) gray[y * w + x] = 236
      }
    }
    const outline = suggestOutline(gray, w, h, { bounds, pxPerMm, innerHalfMm: 70 })!
    expect(outline).toBeTruthy()
    const width = Math.max(...outline.outer.map((p) => p.x)) - Math.min(...outline.outer.map((p) => p.x))
    const depth = Math.max(...outline.outer.map((p) => p.y)) - Math.min(...outline.outer.map((p) => p.y))
    expect(width).toBeGreaterThan(58)
    expect(width).toBeLessThan(62)
    expect(depth).toBeGreaterThan(38)
    expect(depth).toBeLessThan(42)
    expect(outline.holes.length).toBeGreaterThanOrEqual(1)
  })
})

describe('capture quality and coverage', () => {
  it('flags a dark frame and ranks a sharp edge above a blurred one', () => {
    const dark = assessGray(new Uint8Array(80 * 60).fill(10), 80, 60)
    expect(dark.exposure).toBe('dark')
    const w = 120
    const h = 90
    const sharp = new Uint8Array(w * h)
    const soft = new Uint8Array(w * h)
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const on = ((x / 4) | 0) % 2 === 0
        sharp[y * w + x] = on ? 20 : 220
        soft[y * w + x] = on ? 90 : 150
      }
    }
    expect(assessGray(sharp, w, h).blur).toBeGreaterThan(assessGray(soft, w, h).blur)
  })

  it('weights the top photo and the mid ring', () => {
    const onlyTop = coverage([{ ring: 'top', azimuth: null }])
    expect(onlyTop.score).toBeCloseTo(0.34, 5)
    const mid = coverage([
      { ring: 'top', azimuth: null },
      ...[0, 45, 90, 135, 180, 225, 270, 315].map((azimuth) => ({ ring: 'mid', azimuth })),
    ])
    expect(mid.score).toBeCloseTo(0.67, 5)
    expect(mid.mid).toBe(8)
  })
})
