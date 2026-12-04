export type Exposure = 'dark' | 'ok' | 'bright'
export type Sharpness = 'blurry' | 'soft' | 'sharp'

export type Quality = {
  blur: number
  exposure: Exposure
  sharpness: Sharpness
  mean: number
  clipped: number
}

function downsample(gray: Uint8Array, w: number, h: number, dw: number, dh: number): Uint8Array {
  const out = new Uint8Array(dw * dh)
  for (let y = 0; y < dh; y++) {
    const y0 = Math.floor((y * h) / dh)
    const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * h) / dh))
    for (let x = 0; x < dw; x++) {
      const x0 = Math.floor((x * w) / dw)
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * w) / dw))
      let sum = 0
      let n = 0
      for (let yy = y0; yy < y1; yy++) {
        for (let xx = x0; xx < x1; xx++) {
          sum += gray[yy * w + xx]
          n++
        }
      }
      out[y * dw + x] = n ? sum / n : 0
    }
  }
  return out
}

export function assessGray(gray: Uint8Array, width: number, height: number): Quality {
  const long = Math.max(width, height)
  const scale = long > 280 ? 280 / long : 1
  const w = Math.max(8, Math.round(width * scale))
  const h = Math.max(8, Math.round(height * scale))
  const g = scale === 1 ? gray : downsample(gray, width, height, w, h)
  let sum = 0
  let clipped = 0
  for (let i = 0; i < g.length; i++) {
    sum += g[i]
    if (g[i] < 8 || g[i] > 247) clipped++
  }
  const mean = sum / g.length
  let acc = 0
  let acc2 = 0
  let n = 0
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const c = g[y * w + x]
      const lap = c * 4 - g[y * w + x - 1] - g[y * w + x + 1] - g[(y - 1) * w + x] - g[(y + 1) * w + x]
      acc += lap
      acc2 += lap * lap
      n++
    }
  }
  const m = n ? acc / n : 0
  const blur = n ? acc2 / n - m * m : 0
  const exposure: Exposure = mean < 55 ? 'dark' : mean > 205 ? 'bright' : 'ok'
  const sharpness: Sharpness = blur < 35 ? 'blurry' : blur < 90 ? 'soft' : 'sharp'
  return { blur, exposure, sharpness, mean, clipped: clipped / g.length }
}

export function assessRgba(rgba: Uint8ClampedArray, width: number, height: number): Quality {
  const gray = new Uint8Array(width * height)
  for (let i = 0, p = 0; i < gray.length; i++, p += 4) {
    gray[i] = (rgba[p] * 77 + rgba[p + 1] * 150 + rgba[p + 2] * 29) >> 8
  }
  return assessGray(gray, width, height)
}
