export interface Rgba {
  r: number
  g: number
  b: number
  a: number
}

export interface Hsva {
  h: number
  s: number
  v: number
  a: number
}

export interface Oklch {
  l: number // 0..1
  c: number // 0..0.4
  h: number // 0..360
}

export interface ScaleStop {
  step: number
  hex: string
  oklch: string
  isAnchor: boolean
  textColor: '#ffffff' | '#18181b'
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

export function toHex(r: number, g: number, b: number, a = 1): string {
  const base =
    '#' +
    [r, g, b]
      .map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0'))
      .join('')
  if (a < 0.999) {
    return base + clamp(Math.round(a * 255), 0, 255).toString(16).padStart(2, '0')
  }
  return base
}

export function hsvToRgb(h: number, s: number, v: number): [number, number, number] {
  h = ((h % 360) + 360) % 360
  s = clamp(s, 0, 100) / 100
  v = clamp(v, 0, 100) / 100
  const c = v * s
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
  const m = v - c
  const seg = Math.floor(h / 60) % 6
  const table: [number, number, number][] = [
    [c, x, 0],
    [x, c, 0],
    [0, c, x],
    [0, x, c],
    [x, 0, c],
    [c, 0, x],
  ]
  const [r, g, b] = table[seg]!
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)]
}

export function rgbToHsv(r: number, g: number, b: number): [number, number, number] {
  r /= 255
  g /= 255
  b /= 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const d = max - min
  const v = max
  const s = max ? d / max : 0
  let h = 0
  if (d) {
    if (max === r) h = 60 * (((g - b) / d) % 6)
    else if (max === g) h = 60 * ((b - r) / d + 2)
    else h = 60 * ((r - g) / d + 4)
  }
  return [Math.round((h + 360) % 360), Math.round(s * 100), Math.round(v * 100)]
}

export function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  h = ((h % 360) + 360) % 360
  const c = (1 - Math.abs(2 * l - 1)) * s
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
  const m = l - c / 2
  const seg = Math.floor(h / 60) % 6
  const table: [number, number, number][] = [
    [c, x, 0],
    [x, c, 0],
    [0, c, x],
    [0, x, c],
    [x, 0, c],
    [c, 0, x],
  ]
  const [r, g, b] = table[seg]!
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)]
}

export function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255
  g /= 255
  b /= 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  const d = max - min
  if (!d) return [0, 0, Math.round(l * 100)]
  const s = d / (1 - Math.abs(2 * l - 1))
  let h: number
  if (max === r) h = 60 * (((g - b) / d) % 6)
  else if (max === g) h = 60 * ((b - r) / d + 2)
  else h = 60 * ((r - g) / d + 4)
  return [Math.round((h + 360) % 360), Math.round(s * 100), Math.round(l * 100)]
}

// sRGB <-> Linear sRGB <-> Oklab <-> OKLCH
function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

function linearToSrgb(c: number): number {
  return c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055
}

export function rgbToOklab(r: number, g: number, b: number): [number, number, number] {
  const lr = srgbToLinear(r / 255)
  const lg = srgbToLinear(g / 255)
  const lb = srgbToLinear(b / 255)

  const l_ = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb)
  const m_ = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb)
  const s_ = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb)

  const L = 0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_
  const a = 1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_
  const bVal = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_
  return [L, a, bVal]
}

export function rgbToOklch(r: number, g: number, b: number): Oklch {
  const [L, a, bVal] = rgbToOklab(r, g, b)
  const c = Math.sqrt(a * a + bVal * bVal)
  const h = c < 1e-5 ? 0 : ((Math.atan2(bVal, a) * 180) / Math.PI + 360) % 360
  return { l: L, c, h }
}

function oklchToLinearRgb(l: number, c: number, h: number): [number, number, number] {
  const hr = (h * Math.PI) / 180
  const a = c * Math.cos(hr)
  const b = c * Math.sin(hr)

  const l_ = l + 0.3963377774 * a + 0.2158037573 * b
  const m_ = l - 0.1055613458 * a - 0.0638541728 * b
  const s_ = l - 0.0894841775 * a - 1.291485548 * b

  const l3 = l_ * l_ * l_
  const m3 = m_ * m_ * m_
  const s3 = s_ * s_ * s_

  const r = +4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3
  const g = -1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3
  const bl = -0.0041960863 * l3 - 0.7034186147 * m3 + 1.707614701 * s3
  return [r, g, bl]
}

function inGamut(r: number, g: number, b: number): boolean {
  return r >= -1e-4 && r <= 1.0001 && g >= -1e-4 && g <= 1.0001 && b >= -1e-4 && b <= 1.0001
}

/**
 * Convert OKLCH to valid sRGB using binary-search chroma reduction so hue & lightness stay accurate.
 */
export function oklchToRgb(l: number, c: number, h: number): [number, number, number] {
  l = clamp(l, 0, 1)
  c = Math.max(0, c)
  let [r, g, b] = oklchToLinearRgb(l, c, h)
  if (!inGamut(r, g, b)) {
    let lo = 0
    let hi = c
    for (let i = 0; i < 14; i++) {
      const mid = (lo + hi) / 2
      const [mr, mg, mb] = oklchToLinearRgb(l, mid, h)
      if (inGamut(mr, mg, mb)) {
        lo = mid
        r = mr
        g = mg
        b = mb
      } else {
        hi = mid
      }
    }
  }
  return [
    clamp(Math.round(linearToSrgb(clamp(r, 0, 1)) * 255), 0, 255),
    clamp(Math.round(linearToSrgb(clamp(g, 0, 1)) * 255), 0, 255),
    clamp(Math.round(linearToSrgb(clamp(b, 0, 1)) * 255), 0, 255),
  ]
}

export function formatOklch(r: number, g: number, b: number, a = 1): string {
  const { l, c, h } = rgbToOklch(r, g, b)
  const base = `${(l * 100).toFixed(1)}% ${c.toFixed(3)} ${Math.round(h)}`
  return a < 0.999 ? `oklch(${base} / ${Math.round(a * 100)}%)` : `oklch(${base})`
}

export function parseColor(raw: string): Rgba | null {
  const s = raw.trim().toLowerCase()
  if (!s) return null

  // HEX 3 / 4 / 6 / 8
  let m = s.match(/^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/)
  if (m) {
    let h = m[1]!
    if (h.length <= 4) h = [...h].map((c) => c + c).join('')
    return {
      r: parseInt(h.slice(0, 2), 16),
      g: parseInt(h.slice(2, 4), 16),
      b: parseInt(h.slice(4, 6), 16),
      a: h.length >= 8 ? Math.round((parseInt(h.slice(6, 8), 16) / 255) * 100) / 100 : 1,
    }
  }

  // rgb() / rgba() / bare RGB
  m =
    s.match(/^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:[\s,/]+([\d.]+%?))?\s*\)$/) ||
    s.match(/^(\d+)[\s,]+(\d+)[\s,]+(\d+)$/)
  if (m) {
    const aRaw = m[4]
    const a = aRaw === undefined ? 1 : aRaw.endsWith('%') ? parseFloat(aRaw) / 100 : parseFloat(aRaw)
    return {
      r: clamp(+m[1]!, 0, 255),
      g: clamp(+m[2]!, 0, 255),
      b: clamp(+m[3]!, 0, 255),
      a: clamp(a, 0, 1),
    }
  }

  // hsl() / hsla()
  m = s.match(/^hsla?\(\s*([\d.]+)(?:deg)?[\s,]+([\d.]+)%?[\s,]+([\d.]+)%?(?:[\s,/]+([\d.]+%?))?\s*\)$/)
  if (m) {
    const [r, g, b] = hslToRgb(+m[1]!, clamp(+m[2]!, 0, 100) / 100, clamp(+m[3]!, 0, 100) / 100)
    const aRaw = m[4]
    const a = aRaw === undefined ? 1 : aRaw.endsWith('%') ? parseFloat(aRaw) / 100 : parseFloat(aRaw)
    return { r, g, b, a: clamp(a, 0, 1) }
  }

  // oklch(L C H [/ A])
  m = s.match(/^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)(?:deg)?(?:\s*\/\s*([\d.]+%?))?\s*\)$/)
  if (m) {
    const l = m[2] === '%' ? +m[1]! / 100 : +m[1]!
    const [r, g, b] = oklchToRgb(l, +m[3]!, +m[4]!)
    const aRaw = m[5]
    const a = aRaw === undefined ? 1 : aRaw.endsWith('%') ? parseFloat(aRaw) / 100 : parseFloat(aRaw)
    return { r, g, b, a: clamp(a, 0, 1) }
  }

  return null
}

// WCAG 2.1 relative luminance & contrast
export function luminance(r: number, g: number, b: number): number {
  const f = (v: number) => {
    v /= 255
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
}

export function contrastRatio(r: number, g: number, b: number, otherLum: number): number {
  const L = luminance(r, g, b)
  const [lo, hi] = L < otherLum ? [L, otherLum] : [otherLum, L]
  return (hi + 0.05) / (lo + 0.05)
}

export function wcagGrade(ratio: number): 'AAA' | 'AA' | 'AA 大字' | '不足' {
  if (ratio >= 7) return 'AAA'
  if (ratio >= 4.5) return 'AA'
  if (ratio >= 3) return 'AA 大字'
  return '不足'
}

// 11-step Tailwind-style 50..950 scale in perceptually uniform OKLCH
const SCALE_TARGETS: { step: number; l: number; cFactor: number }[] = [
  { step: 50, l: 0.975, cFactor: 0.14 },
  { step: 100, l: 0.94, cFactor: 0.28 },
  { step: 200, l: 0.875, cFactor: 0.48 },
  { step: 300, l: 0.79, cFactor: 0.72 },
  { step: 400, l: 0.70, cFactor: 0.92 },
  { step: 500, l: 0.61, cFactor: 1.0 },
  { step: 600, l: 0.53, cFactor: 0.96 },
  { step: 700, l: 0.45, cFactor: 0.86 },
  { step: 800, l: 0.37, cFactor: 0.72 },
  { step: 900, l: 0.29, cFactor: 0.56 },
  { step: 950, l: 0.21, cFactor: 0.40 },
]

export function generateDesignScale(rgba: Rgba): ScaleStop[] {
  const base = rgbToOklch(rgba.r, rgba.g, rgba.b)
  // Find which stop is closest in lightness to the input color so we anchor it cleanly
  let anchorIdx = 5
  let minDiff = Infinity
  SCALE_TARGETS.forEach((t, idx) => {
    const d = Math.abs(t.l - base.l)
    if (d < minDiff) {
      minDiff = d
      anchorIdx = idx
    }
  })

  const anchorFactor = SCALE_TARGETS[anchorIdx]!.cFactor
  const peakChroma = anchorFactor > 0.05 ? Math.min(0.32, base.c / anchorFactor) : base.c

  return SCALE_TARGETS.map((t, idx) => {
    if (idx === anchorIdx) {
      const hexStr = toHex(rgba.r, rgba.g, rgba.b)
      const whiteRatio = contrastRatio(rgba.r, rgba.g, rgba.b, 1)
      const darkRatio = contrastRatio(rgba.r, rgba.g, rgba.b, luminance(24, 24, 27))
      return {
        step: t.step,
        hex: hexStr,
        oklch: formatOklch(rgba.r, rgba.g, rgba.b),
        isAnchor: true,
        textColor: whiteRatio >= darkRatio ? '#ffffff' : '#18181b',
      }
    }
    const [r, g, b] = oklchToRgb(t.l, peakChroma * t.cFactor, base.h)
    const whiteRatio = contrastRatio(r, g, b, 1)
    const darkRatio = contrastRatio(r, g, b, luminance(24, 24, 27))
    return {
      step: t.step,
      hex: toHex(r, g, b),
      oklch: formatOklch(r, g, b),
      isAnchor: false,
      textColor: whiteRatio >= darkRatio ? '#ffffff' : '#18181b',
    }
  })
}

export type ScaleExportFormat = 'css' | 'tailwind' | 'json'

export function buildScaleExport(
  stops: ScaleStop[],
  rawName: string,
  format: ScaleExportFormat,
  useOklch = false,
): string {
  const name =
    rawName
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'brand'

  if (format === 'json') {
    const obj: Record<string, string> = {}
    for (const s of stops) obj[String(s.step)] = useOklch ? s.oklch : s.hex
    return JSON.stringify({ [name]: obj }, null, 2)
  }

  const lines = stops.map((s) => `  --color-${name}-${s.step}: ${useOklch ? s.oklch : s.hex};`)
  if (format === 'tailwind') {
    return `@theme {\n${lines.join('\n')}\n}`
  }
  return `:root {\n${lines.join('\n')}\n}`
}

// Nearest Tailwind reference palette (500/600 representative anchors + neutrals)
const TW_REFS: [string, number, number, number][] = [
  ['slate-500', 100, 116, 139],
  ['slate-800', 30, 41, 59],
  ['gray-500', 107, 114, 128],
  ['zinc-900', 24, 24, 27],
  ['stone-500', 120, 113, 108],
  ['red-500', 239, 68, 68],
  ['red-600', 220, 38, 38],
  ['orange-500', 249, 115, 22],
  ['orange-600', 234, 88, 12],
  ['amber-500', 245, 158, 11],
  ['yellow-400', 250, 204, 21],
  ['lime-500', 132, 204, 22],
  ['green-500', 34, 197, 94],
  ['emerald-500', 16, 185, 129],
  ['teal-500', 20, 184, 166],
  ['teal-700', 15, 118, 110],
  ['cyan-500', 6, 182, 212],
  ['sky-500', 14, 165, 233],
  ['blue-500', 59, 130, 246],
  ['blue-600', 37, 99, 235],
  ['indigo-500', 99, 102, 241],
  ['violet-500', 139, 92, 246],
  ['violet-600', 124, 58, 237],
  ['purple-500', 168, 85, 247],
  ['fuchsia-500', 217, 70, 239],
  ['pink-500', 236, 72, 153],
  ['rose-500', 244, 63, 94],
  ['rose-600', 225, 29, 72],
]

export function findNearestTailwind(r: number, g: number, b: number): string {
  const [L1, a1, b1] = rgbToOklab(r, g, b)
  let best = 'brand'
  let bestDist = Infinity
  for (const [name, rr, gg, bb] of TW_REFS) {
    const [L2, a2, b2] = rgbToOklab(rr, gg, bb)
    const d = (L1 - L2) ** 2 + (a1 - a2) ** 2 + (b1 - b2) ** 2
    if (d < bestDist) {
      bestDist = d
      best = name
    }
  }
  return best
}

export function randomPleasingColor(): string {
  const h = Math.floor(Math.random() * 360)
  const l = 0.52 + Math.random() * 0.16
  const c = 0.14 + Math.random() * 0.09
  const [r, g, b] = oklchToRgb(l, c, h)
  return toHex(r, g, b)
}
