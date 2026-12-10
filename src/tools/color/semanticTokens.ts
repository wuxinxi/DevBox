import {
  contrastRatio,
  luminance,
  oklchToRgb,
  rgbToOklch,
  toHex,
  type Rgba,
} from './colorMath'

export type SemanticExportFormat = 'css' | 'tailwind' | 'compose' | 'swiftui'
export type ShadowElevation = 'sm' | 'md' | 'lg'

export interface SemanticModeTokens {
  bgCanvas: string
  bgSurface: string
  bgSubtle: string
  border: string
  textPrimary: string
  textSecondary: string
  textMuted: string
  accent: string
  accentHover: string
  accentPressed: string
  accentSoft: string
  accentFocusRing: string
  onAccent: '#ffffff' | '#18181b'
  disabledBg: string
  disabledText: string
  /** Contrast ratio of textSecondary on bgSurface */
  bodyContrast: number
  /** Contrast ratio of onAccent on accent */
  accentContrast: number
}

export interface PureGreyComparison {
  bgCanvas: string
  bgSubtle: string
  border: string
  textPrimary: string
  textSecondary: string
}

export interface SemanticThemeResult {
  light: SemanticModeTokens
  dark: SemanticModeTokens
  pureGreyLight: PureGreyComparison
  pureGreyDark: PureGreyComparison
  brandHue: number
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

function hexFromOklch(l: number, c: number, h: number): string {
  const [r, g, b] = oklchToRgb(l, c, h)
  return toHex(r, g, b)
}

function rgbFromHex(hex: string): [number, number, number] {
  const clean = hex.replace('#', '')
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ]
}

function pairContrast(fgHex: string, bgHex: string): number {
  const [r1, g1, b1] = rgbFromHex(fgHex)
  const [r2, g2, b2] = rgbFromHex(bgHex)
  return contrastRatio(r1, g1, b1, luminance(r2, g2, b2))
}

function bestOnColor(bgHex: string): { hex: '#ffffff' | '#18181b'; ratio: number } {
  const [r, g, b] = rgbFromHex(bgHex)
  const oklch = rgbToOklch(r, g, b)
  // Perceptual OKLCH lightness threshold (matching APCA / modern design systems):
  // Vivid brand colors like orange (#ff4d00, L≈0.67), blue, purple, red, teal look crisp with white text;
  // only genuinely light pastels / yellows (L >= 0.78) switch to dark ink.
  const useDark = oklch.l >= 0.78
  const hex = useDark ? '#18181b' : '#ffffff'
  const ratio = contrastRatio(r, g, b, useDark ? luminance(24, 24, 27) : 1)
  return { hex, ratio }
}

/**
 * Generates semantic Light & Dark theme tokens following "Color for Designers":
 * - Brand-tinted neutrals (avoiding dead pure grey)
 * - Full 5 interactive states (Default / Hover / Pressed / Focus Ring / Disabled)
 * - Dark mode uses elevated dark greys + desaturated brand accent (never naive inversion)
 */
export function generateSemanticTheme(brand: Rgba, tintStrength = 60): SemanticThemeResult {
  const base = rgbToOklch(brand.r, brand.g, brand.b)
  const h = base.c < 0.01 ? 250 : base.h
  const tint = (clamp(tintStrength, 0, 100) / 100) * 0.022

  // Light Mode
  const lBgCanvas = hexFromOklch(0.985, tint * 0.45, h)
  const lBgSurface = '#ffffff'
  const lBgSubtle = hexFromOklch(0.955, tint * 0.65, h)
  const lBorder = hexFromOklch(0.892, tint * 0.78, h)
  const lTextPrimary = hexFromOklch(0.205, tint * 0.85, h)
  const lTextSecondary = hexFromOklch(0.455, tint * 0.7, h)
  const lTextMuted = hexFromOklch(0.565, tint * 0.55, h)

  const lAccent = toHex(brand.r, brand.g, brand.b)
  const lAccentHover = hexFromOklch(clamp(base.l - 0.045, 0.22, 0.92), base.c * 0.98, h)
  const lAccentPressed = hexFromOklch(clamp(base.l - 0.09, 0.18, 0.88), base.c * 0.94, h)
  const lAccentSoft = hexFromOklch(0.945, Math.min(base.c * 0.28, 0.055), h)
  const lFocusRing = `rgba(${brand.r}, ${brand.g}, ${brand.b}, 0.55)`
  const lOnAccent = bestOnColor(lAccent)
  const lDisabledBg = hexFromOklch(0.925, tint * 0.35, h)
  const lDisabledText = hexFromOklch(0.615, tint * 0.3, h)

  // Dark Mode (elevated dark grey surfaces + desaturated, slightly brighter accent)
  const dBgCanvas = hexFromOklch(0.165, tint * 0.7, h)
  const dBgSurface = hexFromOklch(0.212, tint * 0.78, h)
  const dBgSubtle = hexFromOklch(0.262, tint * 0.82, h)
  const dBorder = hexFromOklch(0.325, tint * 0.85, h)
  const dTextPrimary = hexFromOklch(0.96, tint * 0.35, h)
  const dTextSecondary = hexFromOklch(0.755, tint * 0.5, h)
  const dTextMuted = hexFromOklch(0.605, tint * 0.45, h)

  const dAccentL = clamp(base.l + 0.085, 0.62, 0.77)
  const dAccentC = base.c * 0.82
  const [dr, dg, db] = oklchToRgb(dAccentL, dAccentC, h)
  const dAccent = toHex(dr, dg, db)
  const dAccentHover = hexFromOklch(clamp(dAccentL + 0.055, 0.65, 0.84), dAccentC * 0.96, h)
  const dAccentPressed = hexFromOklch(clamp(dAccentL - 0.055, 0.52, 0.72), dAccentC * 0.94, h)
  const dAccentSoft = hexFromOklch(0.275, Math.min(base.c * 0.36, 0.068), h)
  const dFocusRing = `rgba(${dr}, ${dg}, ${db}, 0.45)`
  const dOnAccent = bestOnColor(dAccent)
  const dDisabledBg = hexFromOklch(0.255, tint * 0.35, h)
  const dDisabledText = hexFromOklch(0.515, tint * 0.3, h)

  return {
    brandHue: Math.round(h),
    light: {
      bgCanvas: lBgCanvas,
      bgSurface: lBgSurface,
      bgSubtle: lBgSubtle,
      border: lBorder,
      textPrimary: lTextPrimary,
      textSecondary: lTextSecondary,
      textMuted: lTextMuted,
      accent: lAccent,
      accentHover: lAccentHover,
      accentPressed: lAccentPressed,
      accentSoft: lAccentSoft,
      accentFocusRing: lFocusRing,
      onAccent: lOnAccent.hex,
      disabledBg: lDisabledBg,
      disabledText: lDisabledText,
      bodyContrast: pairContrast(lTextSecondary, lBgSurface),
      accentContrast: lOnAccent.ratio,
    },
    dark: {
      bgCanvas: dBgCanvas,
      bgSurface: dBgSurface,
      bgSubtle: dBgSubtle,
      border: dBorder,
      textPrimary: dTextPrimary,
      textSecondary: dTextSecondary,
      textMuted: dTextMuted,
      accent: dAccent,
      accentHover: dAccentHover,
      accentPressed: dAccentPressed,
      accentSoft: dAccentSoft,
      accentFocusRing: dFocusRing,
      onAccent: dOnAccent.hex,
      disabledBg: dDisabledBg,
      disabledText: dDisabledText,
      bodyContrast: pairContrast(dTextSecondary, dBgSurface),
      accentContrast: dOnAccent.ratio,
    },
    pureGreyLight: {
      bgCanvas: hexFromOklch(0.985, 0, 0),
      bgSubtle: hexFromOklch(0.955, 0, 0),
      border: hexFromOklch(0.892, 0, 0),
      textPrimary: hexFromOklch(0.205, 0, 0),
      textSecondary: hexFromOklch(0.455, 0, 0),
    },
    pureGreyDark: {
      bgCanvas: hexFromOklch(0.165, 0, 0),
      bgSubtle: hexFromOklch(0.262, 0, 0),
      border: hexFromOklch(0.325, 0, 0),
      textPrimary: hexFromOklch(0.96, 0, 0),
      textSecondary: hexFromOklch(0.755, 0, 0),
    },
  }
}

// ---------------------------------------------------------------------------
// Multi-platform Theme Export (CSS / Tailwind v4 / Android Compose / SwiftUI)
// ---------------------------------------------------------------------------

function toComposeColor(hex: string): string {
  const clean = hex.replace('#', '').toUpperCase()
  return `Color(0xFF${clean})`
}

function toSwiftColor(hex: string): string {
  const [r, g, b] = rgbFromHex(hex)
  return `Color(red: ${(r / 255).toFixed(3)}, green: ${(g / 255).toFixed(3)}, blue: ${(b / 255).toFixed(3)})`
}

export function exportSemanticTheme(theme: SemanticThemeResult, format: SemanticExportFormat): string {
  const { light: L, dark: D } = theme

  if (format === 'css') {
    return `:root {
  /* Neutrals (Brand-Tinted) */
  --bg-canvas: ${L.bgCanvas};
  --bg-surface: ${L.bgSurface};
  --bg-subtle: ${L.bgSubtle};
  --border-default: ${L.border};
  --text-primary: ${L.textPrimary};
  --text-secondary: ${L.textSecondary};
  --text-muted: ${L.textMuted};

  /* Accent & Interactive States */
  --accent: ${L.accent};
  --accent-hover: ${L.accentHover};
  --accent-pressed: ${L.accentPressed};
  --accent-soft: ${L.accentSoft};
  --accent-ring: ${L.accentFocusRing};
  --on-accent: ${L.onAccent};
  --disabled-bg: ${L.disabledBg};
  --disabled-text: ${L.disabledText};
}

[data-theme="dark"] {
  --bg-canvas: ${D.bgCanvas};
  --bg-surface: ${D.bgSurface};
  --bg-subtle: ${D.bgSubtle};
  --border-default: ${D.border};
  --text-primary: ${D.textPrimary};
  --text-secondary: ${D.textSecondary};
  --text-muted: ${D.textMuted};

  --accent: ${D.accent};
  --accent-hover: ${D.accentHover};
  --accent-pressed: ${D.accentPressed};
  --accent-soft: ${D.accentSoft};
  --accent-ring: ${D.accentFocusRing};
  --on-accent: ${D.onAccent};
  --disabled-bg: ${D.disabledBg};
  --disabled-text: ${D.disabledText};
}`
  }

  if (format === 'tailwind') {
    return `@theme {
  --color-canvas: ${L.bgCanvas};
  --color-surface: ${L.bgSurface};
  --color-subtle: ${L.bgSubtle};
  --color-line: ${L.border};
  --color-ink: ${L.textPrimary};
  --color-ink-secondary: ${L.textSecondary};
  --color-ink-muted: ${L.textMuted};

  --color-accent: ${L.accent};
  --color-accent-hover: ${L.accentHover};
  --color-accent-pressed: ${L.accentPressed};
  --color-accent-soft: ${L.accentSoft};
  --color-on-accent: ${L.onAccent};
}

.dark {
  --color-canvas: ${D.bgCanvas};
  --color-surface: ${D.bgSurface};
  --color-subtle: ${D.bgSubtle};
  --color-line: ${D.border};
  --color-ink: ${D.textPrimary};
  --color-ink-secondary: ${D.textSecondary};
  --color-ink-muted: ${D.textMuted};

  --color-accent: ${D.accent};
  --color-accent-hover: ${D.accentHover};
  --color-accent-pressed: ${D.accentPressed};
  --color-accent-soft: ${D.accentSoft};
  --color-on-accent: ${D.onAccent};
}`
  }

  if (format === 'compose') {
    return `import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.ui.graphics.Color

val AppLightColorScheme = lightColorScheme(
    primary = ${toComposeColor(L.accent)},
    onPrimary = ${toComposeColor(L.onAccent)},
    primaryContainer = ${toComposeColor(L.accentSoft)},
    background = ${toComposeColor(L.bgCanvas)},
    surface = ${toComposeColor(L.bgSurface)},
    surfaceVariant = ${toComposeColor(L.bgSubtle)},
    onBackground = ${toComposeColor(L.textPrimary)},
    onSurface = ${toComposeColor(L.textPrimary)},
    onSurfaceVariant = ${toComposeColor(L.textSecondary)},
    outline = ${toComposeColor(L.border)},
)

val AppDarkColorScheme = darkColorScheme(
    primary = ${toComposeColor(D.accent)},
    onPrimary = ${toComposeColor(D.onAccent)},
    primaryContainer = ${toComposeColor(D.accentSoft)},
    background = ${toComposeColor(D.bgCanvas)},
    surface = ${toComposeColor(D.bgSurface)},
    surfaceVariant = ${toComposeColor(D.bgSubtle)},
    onBackground = ${toComposeColor(D.textPrimary)},
    onSurface = ${toComposeColor(D.textPrimary)},
    onSurfaceVariant = ${toComposeColor(D.textSecondary)},
    outline = ${toComposeColor(D.border)},
)

object AppStateColors {
    val lightAccentHover = ${toComposeColor(L.accentHover)}
    val lightAccentPressed = ${toComposeColor(L.accentPressed)}
    val darkAccentHover = ${toComposeColor(D.accentHover)}
    val darkAccentPressed = ${toComposeColor(D.accentPressed)}
}`
  }

  // SwiftUI
  return `import SwiftUI

enum AppTheme {
    enum Light {
        static let bgCanvas = ${toSwiftColor(L.bgCanvas)}
        static let bgSurface = ${toSwiftColor(L.bgSurface)}
        static let bgSubtle = ${toSwiftColor(L.bgSubtle)}
        static let border = ${toSwiftColor(L.border)}
        static let textPrimary = ${toSwiftColor(L.textPrimary)}
        static let textSecondary = ${toSwiftColor(L.textSecondary)}
        static let accent = ${toSwiftColor(L.accent)}
        static let accentHover = ${toSwiftColor(L.accentHover)}
        static let accentPressed = ${toSwiftColor(L.accentPressed)}
        static let accentSoft = ${toSwiftColor(L.accentSoft)}
        static let onAccent = ${toSwiftColor(L.onAccent)}
    }

    enum Dark {
        static let bgCanvas = ${toSwiftColor(D.bgCanvas)}
        static let bgSurface = ${toSwiftColor(D.bgSurface)}
        static let bgSubtle = ${toSwiftColor(D.bgSubtle)}
        static let border = ${toSwiftColor(D.border)}
        static let textPrimary = ${toSwiftColor(D.textPrimary)}
        static let textSecondary = ${toSwiftColor(D.textSecondary)}
        static let accent = ${toSwiftColor(D.accent)}
        static let accentHover = ${toSwiftColor(D.accentHover)}
        static let accentPressed = ${toSwiftColor(D.accentPressed)}
        static let accentSoft = ${toSwiftColor(D.accentSoft)}
        static let onAccent = ${toSwiftColor(D.onAccent)}
    }
}`
}

// ---------------------------------------------------------------------------
// Tinted Shadow Generator ("Tint your shadows" — ambient hue instead of black)
// ---------------------------------------------------------------------------

export interface TintedShadowResult {
  surfaceHex: string
  shadowBaseHex: string
  tintedCss: string
  blackCss: string
  snippets: Record<SemanticExportFormat, string>
}

export function buildTintedShadow(brand: Rgba, elevation: ShadowElevation): TintedShadowResult {
  const base = rgbToOklch(brand.r, brand.g, brand.b)
  const h = base.c < 0.01 ? 250 : base.h

  // Soft tinted ambient surface for preview
  const [sr, sg, sb] = oklchToRgb(0.955, Math.min(base.c * 0.2, 0.032), h)
  const surfaceHex = toHex(sr, sg, sb)

  // Deep hue-matched shadow color (dark, slightly saturated version of ambient hue)
  const [tr, tg, tb] = oklchToRgb(0.28, Math.min(Math.max(base.c * 0.45, 0.055), 0.11), h)
  const shadowBaseHex = toHex(tr, tg, tb)
  const shadowHexUpper = shadowBaseHex.replace('#', '').toUpperCase()

  const presets: Record<
    ShadowElevation,
    { y1: number; b1: number; a1: number; y2: number; b2: number; a2: number; dp: number; swiftR: number }
  > = {
    sm: { y1: 1, b1: 3, a1: 0.12, y2: 4, b2: 10, a2: 0.1, dp: 4, swiftR: 6 },
    md: { y1: 4, b1: 10, a1: 0.12, y2: 14, b2: 28, a2: 0.16, dp: 10, swiftR: 16 },
    lg: { y1: 8, b1: 18, a1: 0.14, y2: 24, b2: 48, a2: 0.22, dp: 18, swiftR: 28 },
  }
  const p = presets[elevation]

  const tintedCss = `0 ${p.y1}px ${p.b1}px rgba(${tr}, ${tg}, ${tb}, ${p.a1}), 0 ${p.y2}px ${p.b2}px rgba(${tr}, ${tg}, ${tb}, ${p.a2})`
  const blackCss = `0 ${p.y1}px ${p.b1}px rgba(0, 0, 0, ${p.a1}), 0 ${p.y2}px ${p.b2}px rgba(0, 0, 0, ${(p.a2 + 0.06).toFixed(2)})`

  const tailwindShadow = `shadow-[0_${p.y1}px_${p.b1}px_rgba(${tr},${tg},${tb},${p.a1}),0_${p.y2}px_${p.b2}px_rgba(${tr},${tg},${tb},${p.a2})]`
  const composeShadow = `Modifier.shadow(\n    elevation = ${p.dp}.dp,\n    shape = RoundedCornerShape(16.dp),\n    ambientColor = Color(0xFF${shadowHexUpper}),\n    spotColor = Color(0xFF${shadowHexUpper}),\n)`
  const swiftShadow = `.shadow(\n    color: Color(red: ${(tr / 255).toFixed(3)}, green: ${(tg / 255).toFixed(3)}, blue: ${(tb / 255).toFixed(3)}).opacity(${p.a2}),\n    radius: ${p.swiftR},\n    x: 0,\n    y: ${Math.round(p.y2 / 2)}\n)`

  return {
    surfaceHex,
    shadowBaseHex,
    tintedCss,
    blackCss,
    snippets: {
      css: `box-shadow: ${tintedCss};`,
      tailwind: tailwindShadow,
      compose: composeShadow,
      swiftui: swiftShadow,
    },
  }
}
