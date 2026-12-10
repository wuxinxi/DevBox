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

export type Hex8Order = 'rgba' | 'argb'

export function parseColor(raw: string, hex8Order: Hex8Order = 'rgba'): Rgba | null {
  const s = raw.trim().toLowerCase()
  if (!s) return null

  // Compose / Flutter Color(0xAARRGGBB) or 0xAARRGGBB / 0xRRGGBB
  let m = s.match(/^(?:color\(\s*)?0x([0-9a-f]{6}|[0-9a-f]{8})(?:l)?(?:\s*\))?(?:\.toint\(\))?$/)
  if (m) {
    const h = m[1]!
    if (h.length === 8) {
      return {
        a: Math.round((parseInt(h.slice(0, 2), 16) / 255) * 1000) / 1000,
        r: parseInt(h.slice(2, 4), 16),
        g: parseInt(h.slice(4, 6), 16),
        b: parseInt(h.slice(6, 8), 16),
      }
    }
    return {
      r: parseInt(h.slice(0, 2), 16),
      g: parseInt(h.slice(2, 4), 16),
      b: parseInt(h.slice(4, 6), 16),
      a: 1,
    }
  }

  // SwiftUI / UIKit: Color(red: 1.0, green: 0.3, blue: 0.0) / UIColor(red:..., green:..., blue:..., alpha:...)
  m = s.match(
    /^(?:ui)?color\(\s*red:\s*([\d.]+)\s*,\s*green:\s*([\d.]+)\s*,\s*blue:\s*([\d.]+)(?:\s*,\s*(?:alpha|opacity):\s*([\d.]+))?\s*\)(?:\.opacity\(\s*([\d.]+)\s*\))?$/,
  )
  if (m) {
    const r = clamp(Math.round(+m[1]! * 255), 0, 255)
    const g = clamp(Math.round(+m[2]! * 255), 0, 255)
    const b = clamp(Math.round(+m[3]! * 255), 0, 255)
    const aRaw = m[4] ?? m[5]
    const a = aRaw !== undefined ? clamp(parseFloat(aRaw), 0, 1) : 1
    return { r, g, b, a }
  }

  // HEX 3 / 4 / 6 / 8
  m = s.match(/^#?([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/)
  if (m) {
    let h = m[1]!
    if (h.length <= 4) h = [...h].map((c) => c + c).join('')
    if (h.length === 8 && hex8Order === 'argb') {
      return {
        a: Math.round((parseInt(h.slice(0, 2), 16) / 255) * 1000) / 1000,
        r: parseInt(h.slice(2, 4), 16),
        g: parseInt(h.slice(4, 6), 16),
        b: parseInt(h.slice(6, 8), 16),
      }
    }
    return {
      r: parseInt(h.slice(0, 2), 16),
      g: parseInt(h.slice(2, 4), 16),
      b: parseInt(h.slice(4, 6), 16),
      a: h.length >= 8 ? Math.round((parseInt(h.slice(6, 8), 16) / 255) * 1000) / 1000 : 1,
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

// ---------------------------------------------------------------------------
// Multi-platform color code formatters & Alpha Hex calculator
// ---------------------------------------------------------------------------

export function alphaPctToHex(pct: number): string {
  return clamp(Math.round((clamp(pct, 0, 100) / 100) * 255), 0, 255)
    .toString(16)
    .padStart(2, '0')
    .toUpperCase()
}

export type AlphaCopyMode = 'css-hex8' | 'android-argb' | 'compose' | 'hex-only'

export function formatColorWithAlphaPct(rgba: Rgba, pct: number, mode: AlphaCopyMode): string {
  const rr = clamp(Math.round(rgba.r), 0, 255).toString(16).padStart(2, '0')
  const gg = clamp(Math.round(rgba.g), 0, 255).toString(16).padStart(2, '0')
  const bb = clamp(Math.round(rgba.b), 0, 255).toString(16).padStart(2, '0')
  const aa = alphaPctToHex(pct)
  const rgbLower = `${rr}${gg}${bb}`
  const rgbUpper = rgbLower.toUpperCase()

  switch (mode) {
    case 'css-hex8':
      return `#${rgbLower}${aa.toLowerCase()}`
    case 'android-argb':
      return `#${aa}${rgbUpper}`
    case 'compose':
      return `Color(0x${aa}${rgbUpper})`
    case 'hex-only':
      return aa
  }
}

export interface PlatformSnippet {
  id: string
  label: string
  value: string
  hint?: string
}

export interface PlatformSnippetGroup {
  group: string
  tag: string
  items: PlatformSnippet[]
}

export function buildPlatformSnippets(rgba: Rgba): PlatformSnippetGroup[] {
  const { r, g, b, a } = rgba
  const [h, s, l] = rgbToHsl(r, g, b)
  const rr = clamp(Math.round(r), 0, 255).toString(16).padStart(2, '0')
  const gg = clamp(Math.round(g), 0, 255).toString(16).padStart(2, '0')
  const bb = clamp(Math.round(b), 0, 255).toString(16).padStart(2, '0')
  const aa = clamp(Math.round(a * 255), 0, 255).toString(16).padStart(2, '0')
  const rgbLower = `${rr}${gg}${bb}`
  const rgbUpper = rgbLower.toUpperCase()
  const aaUpper = aa.toUpperCase()
  const alphaPct = Math.round(a * 100)
  const hasAlpha = a < 0.999

  const rf = (r / 255).toFixed(3)
  const gf = (g / 255).toFixed(3)
  const bf = (b / 255).toFixed(3)
  const af = a.toFixed(2)
  const nearestTw = findNearestTailwind(r, g, b)

  return [
    {
      group: 'Web / CSS',
      tag: 'RGBA 顺序',
      items: [
        { id: 'web-hex', label: 'HEX', value: `#${rgbLower}` },
        { id: 'web-hex8', label: 'HEX8 (CSS)', value: `#${rgbLower}${aa}`, hint: 'RRGGBBAA' },
        {
          id: 'web-rgb',
          label: hasAlpha ? 'RGBA' : 'RGB',
          value: hasAlpha ? `rgb(${r} ${g} ${b} / ${alphaPct}%)` : `rgb(${r}, ${g}, ${b})`,
        },
        {
          id: 'web-hsl',
          label: hasAlpha ? 'HSLA' : 'HSL',
          value: hasAlpha ? `hsl(${h} ${s}% ${l}% / ${alphaPct}%)` : `hsl(${h}, ${s}%, ${l}%)`,
        },
        { id: 'web-oklch', label: 'OKLCH', value: formatOklch(r, g, b, a) },
        { id: 'web-tw', label: 'Tailwind 近似', value: nearestTw, hint: `bg-${nearestTw}` },
      ],
    },
    {
      group: 'Android / Flutter',
      tag: 'ARGB 顺序',
      items: [
        { id: 'and-compose', label: 'Compose', value: `Color(0x${aaUpper}${rgbUpper})` },
        { id: 'and-xml', label: 'Android XML', value: `#${aaUpper}${rgbUpper}`, hint: 'AARRGGBB' },
        { id: 'and-int', label: 'Kotlin Int', value: `0x${aaUpper}${rgbUpper}.toInt()` },
        { id: 'and-flutter', label: 'Flutter', value: `Color(0x${aaUpper}${rgbUpper})` },
      ],
    },
    {
      group: 'iOS / Swift',
      tag: '0.0 – 1.0',
      items: [
        {
          id: 'ios-swiftui',
          label: 'SwiftUI',
          value: hasAlpha
            ? `Color(red: ${rf}, green: ${gf}, blue: ${bf}).opacity(${af})`
            : `Color(red: ${rf}, green: ${gf}, blue: ${bf})`,
        },
        {
          id: 'ios-uicolor',
          label: 'UIColor',
          value: `UIColor(red: ${rf}, green: ${gf}, blue: ${bf}, alpha: ${af})`,
        },
      ],
    },
  ]
}

// ---------------------------------------------------------------------------
// Dominant Color Extraction from ImageData (Pure TS K-Means++)
// ---------------------------------------------------------------------------

export interface ExtractedColor {
  r: number
  g: number
  b: number
  hex: string
  ratio: number // 0..100 percentage
}

export function extractDominantColors(imageData: ImageData, k = 8): ExtractedColor[] {
  const { data, width, height } = imageData
  const totalPixels = width * height
  // Sample up to ~8000 pixels for instant <10ms clustering
  const stride = Math.max(1, Math.floor(totalPixels / 8000))
  const samples: [number, number, number][] = []

  for (let i = 0; i < totalPixels; i += stride) {
    const off = i * 4
    const a = data[off + 3]!
    if (a < 128) continue
    samples.push([data[off]!, data[off + 1]!, data[off + 2]!])
  }

  if (samples.length === 0) return []
  const clusterCount = Math.min(k, samples.length)

  // Deterministic K-Means++ initialization (seeded by farthest-point distance)
  const centroids: [number, number, number][] = [samples[Math.floor(samples.length / 2)]!]
  const distSq = (p: [number, number, number], q: [number, number, number]) => {
    const dr = p[0] - q[0]
    const dg = p[1] - q[1]
    const db = p[2] - q[2]
    return dr * dr + dg * dg + db * db
  }

  while (centroids.length < clusterCount) {
    let farthestIdx = 0
    let maxMinDist = -1
    for (let i = 0; i < samples.length; i++) {
      const p = samples[i]!
      let minD = Infinity
      for (const c of centroids) {
        const d = distSq(p, c)
        if (d < minD) minD = d
      }
      if (minD > maxMinDist) {
        maxMinDist = minD
        farthestIdx = i
      }
    }
    if (maxMinDist <= 16) break
    centroids.push([...samples[farthestIdx]!])
  }

  const counts = new Int32Array(centroids.length)
  for (let iter = 0; iter < 8; iter++) {
    const sumR = new Float64Array(centroids.length)
    const sumG = new Float64Array(centroids.length)
    const sumB = new Float64Array(centroids.length)
    counts.fill(0)

    for (let i = 0; i < samples.length; i++) {
      const p = samples[i]!
      let best = 0
      let bestD = Infinity
      for (let c = 0; c < centroids.length; c++) {
        const d = distSq(p, centroids[c]!)
        if (d < bestD) {
          bestD = d
          best = c
        }
      }
      sumR[best]! += p[0]
      sumG[best]! += p[1]
      sumB[best]! += p[2]
      counts[best]!++
    }

    for (let c = 0; c < centroids.length; c++) {
      if (counts[c]! > 0) {
        centroids[c] = [
          Math.round(sumR[c]! / counts[c]!),
          Math.round(sumG[c]! / counts[c]!),
          Math.round(sumB[c]! / counts[c]!),
        ]
      }
    }
  }

  const totalCount = counts.reduce((acc, v) => acc + v, 0) || 1
  const raw: ExtractedColor[] = centroids
    .map((c, idx) => ({
      r: c[0],
      g: c[1],
      b: c[2],
      hex: toHex(c[0], c[1], c[2]),
      ratio: (counts[idx]! / totalCount) * 100,
    }))
    .filter((c) => c.ratio > 0.3)
    .sort((a, b) => b.ratio - a.ratio)

  // Deduplicate very similar hex results
  const merged: ExtractedColor[] = []
  for (const item of raw) {
    const dup = merged.find((m) => distSq([m.r, m.g, m.b], [item.r, item.g, item.b]) < 320)
    if (dup) {
      dup.ratio += item.ratio
    } else {
      merged.push({ ...item })
    }
  }
  return merged.sort((a, b) => b.ratio - a.ratio).slice(0, k)
}
