// Conversions between sRGB and the CIE xy space Hue uses, after Philips' published formulas.

export type RGB = [number, number, number] // 0..255
export interface XY {
  x: number
  y: number
}

const toLinear = (v: number): number => (v > 0.04045 ? ((v + 0.055) / 1.055) ** 2.4 : v / 12.92)
const fromLinear = (v: number): number => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)
const clamp = (v: number, lo = 0, hi = 1): number => Math.min(hi, Math.max(lo, v))

export function rgbToXy([r, g, b]: RGB): XY {
  const [lr, lg, lb] = [r, g, b].map((v) => toLinear(v / 255))
  const X = lr * 0.664511 + lg * 0.154324 + lb * 0.162028
  const Y = lr * 0.283881 + lg * 0.668433 + lb * 0.047685
  const Z = lr * 0.000088 + lg * 0.07231 + lb * 0.986039
  const sum = X + Y + Z
  if (sum === 0) return { x: 0.3127, y: 0.329 }
  return { x: +(X / sum).toFixed(4), y: +(Y / sum).toFixed(4) }
}

/** Full-brightness RGB for an xy point; brightness is shown separately. */
export function xyToRgb({ x, y }: XY): RGB {
  if (y <= 0) return [255, 255, 255]
  const Y = 1
  const X = (Y / y) * x
  const Z = (Y / y) * (1 - x - y)
  let r = X * 1.656492 - Y * 0.354851 - Z * 0.255038
  let g = -X * 0.707196 + Y * 1.655397 + Z * 0.036152
  let b = X * 0.051713 - Y * 0.121364 + Z * 1.01153
  const max = Math.max(r, g, b, 1)
  ;[r, g, b] = [r, g, b].map((v) => clamp(v / max))
  return [r, g, b].map((v) => Math.round(clamp(fromLinear(v)) * 255)) as RGB
}

/** Approximate RGB for a color temperature given in mirek (1e6 / kelvin). */
export function mirekToRgb(mirek: number): RGB {
  const t = 1e6 / mirek / 100
  const r = t <= 66 ? 255 : 329.7 * (t - 60) ** -0.1332
  const g = t <= 66 ? 99.47 * Math.log(t) - 161.12 : 288.12 * (t - 60) ** -0.0755
  const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.52 * Math.log(t - 10) - 305.04
  return [r, g, b].map((v) => Math.round(clamp(v, 0, 255))) as RGB
}

export function hsvToRgb(h: number, s: number, v: number): RGB {
  const f = (n: number): number => {
    const k = (n + h / 60) % 6
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1))
  }
  return [f(5), f(3), f(1)].map((c) => Math.round(c * 255)) as RGB
}

export function rgbToHsv([r, g, b]: RGB): [number, number, number] {
  const [rn, gn, bn] = [r / 255, g / 255, b / 255]
  const max = Math.max(rn, gn, bn)
  const d = max - Math.min(rn, gn, bn)
  let h = 0
  if (d) {
    if (max === rn) h = ((gn - bn) / d) % 6
    else if (max === gn) h = (bn - rn) / d + 2
    else h = (rn - gn) / d + 4
  }
  return [(h * 60 + 360) % 360, max ? d / max : 0, max]
}

export const css = ([r, g, b]: RGB, alpha = 1): string => `rgba(${r}, ${g}, ${b}, ${alpha})`

/** What color a light is currently showing, for swatches and glows. */
export function lightRgb(light: { color?: { xy: XY }; color_temperature?: { mirek: number | null; mirek_valid: boolean } } & Record<string, unknown>): RGB {
  const ct = light.color_temperature
  if (ct?.mirek_valid && ct.mirek) return mirekToRgb(ct.mirek)
  if (light.color?.xy) return xyToRgb(light.color.xy)
  return [255, 214, 170]
}
