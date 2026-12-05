import { zipSync, strToU8 } from 'fflate'
import { exportSvgToPngBlob, svgToAndroidVector } from './svgEngine'

export interface PathCmd {
  type: string
  args: number[]
}

const CMD_ARG_COUNTS: Record<string, number> = {
  M: 2,
  m: 2,
  L: 2,
  l: 2,
  H: 1,
  h: 1,
  V: 1,
  v: 1,
  C: 6,
  c: 6,
  S: 4,
  s: 4,
  Q: 4,
  q: 4,
  T: 2,
  t: 2,
  A: 7,
  a: 7,
  Z: 0,
  z: 0,
}

/**
 * Full SVG Path `d` command parser supporting implicit repeats,
 * negative-separated numbers, scientific notation, and compact arc flags.
 */
export function parseSvgPathCommands(d: string): PathCmd[] {
  const cmds: PathCmd[] = []
  let i = 0
  const len = d.length

  const skipSep = () => {
    while (i < len && /[\s,]/.test(d[i])) i++
  }

  const readNumber = (): number | null => {
    skipSep()
    const match = d.slice(i).match(/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/)
    if (!match) return null
    i += match[0].length
    return Number(match[0])
  }

  const readFlag = (): number | null => {
    skipSep()
    if (i < len && (d[i] === '0' || d[i] === '1')) {
      const v = d[i] === '1' ? 1 : 0
      i++
      return v
    }
    return null
  }

  let currentCmd = ''
  while (i < len) {
    skipSep()
    if (i >= len) break
    const ch = d[i]
    if (/[a-zA-Z]/.test(ch)) {
      currentCmd = ch
      i++
    } else if (!currentCmd) {
      break
    }

    const expected = CMD_ARG_COUNTS[currentCmd]
    if (expected === undefined) {
      i++
      continue
    }

    if (expected === 0) {
      cmds.push({ type: currentCmd, args: [] })
      currentCmd = ''
      continue
    }

    const args: number[] = []
    let ok = true
    for (let k = 0; k < expected; k++) {
      const isArcFlag = (currentCmd === 'A' || currentCmd === 'a') && (k === 3 || k === 4)
      const val = isArcFlag ? readFlag() : readNumber()
      if (val === null) {
        ok = false
        break
      }
      args.push(val)
    }
    if (!ok) break

    cmds.push({ type: currentCmd, args })
    // Per SVG spec, subsequent coordinate pairs after M/m are treated as L/l
    if (currentCmd === 'M') currentCmd = 'L'
    else if (currentCmd === 'm') currentCmd = 'l'
  }

  return cmds
}

function fmtF(n: number): string {
  const rounded = Math.round(n * 1000) / 1000
  const s = String(rounded)
  return s.includes('.') ? `${s}f` : `${s}.0f`
}

function fmtSwift(n: number): string {
  const rounded = Math.round(n * 1000) / 1000
  return String(rounded)
}

export function toPascalCase(name: string): string {
  const cleaned = name
    .replace(/[^a-zA-Z0-9_]/g, ' ')
    .replace(/_/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join('')
  return cleaned || 'CustomIcon'
}

export function toSnakeCase(name: string): string {
  const cleaned = name
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase()
  return cleaned || 'custom_icon'
}

function parseSvgRoot(svg: string): {
  svgEl: Element
  width: number
  height: number
  vpW: number
  vpH: number
} | null {
  if (!svg.trim()) return null
  const parser = new DOMParser()
  const doc = parser.parseFromString(svg, 'image/svg+xml')
  const svgEl = doc.documentElement
  if (!svgEl || svgEl.tagName.toLowerCase() !== 'svg') return null

  const vb = (svgEl.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number)
  const rawW = parseFloat(svgEl.getAttribute('width') || '')
  const rawH = parseFloat(svgEl.getAttribute('height') || '')
  const vpW = vb.length === 4 && Number.isFinite(vb[2]) && vb[2] > 0 ? vb[2] : Number.isFinite(rawW) && rawW > 0 ? rawW : 24
  const vpH = vb.length === 4 && Number.isFinite(vb[3]) && vb[3] > 0 ? vb[3] : Number.isFinite(rawH) && rawH > 0 ? rawH : 24
  const width = Number.isFinite(rawW) && rawW > 0 ? rawW : vpW
  const height = Number.isFinite(rawH) && rawH > 0 ? rawH : vpH
  return { svgEl, width, height, vpW, vpH }
}

function shapeToD(el: Element): string | null {
  const tag = el.tagName.toLowerCase()
  const num = (attr: string, def = 0) => {
    const v = parseFloat(el.getAttribute(attr) || '')
    return Number.isFinite(v) ? v : def
  }
  if (tag === 'path') return el.getAttribute('d')?.trim() || null
  if (tag === 'circle') {
    const cx = num('cx')
    const cy = num('cy')
    const r = num('r')
    if (r <= 0) return null
    return `M${cx - r},${cy}a${r},${r} 0 1,0 ${r * 2},0a${r},${r} 0 1,0 -${r * 2},0Z`
  }
  if (tag === 'ellipse') {
    const cx = num('cx')
    const cy = num('cy')
    const rx = num('rx')
    const ry = num('ry')
    if (rx <= 0 || ry <= 0) return null
    return `M${cx - rx},${cy}a${rx},${ry} 0 1,0 ${rx * 2},0a${rx},${ry} 0 1,0 -${rx * 2},0Z`
  }
  if (tag === 'rect') {
    const x = num('x')
    const y = num('y')
    const w = num('width')
    const h = num('height')
    const rx = Math.min(num('rx', num('ry')), w / 2)
    const ry = Math.min(num('ry', rx), h / 2)
    if (w <= 0 || h <= 0) return null
    if (rx <= 0 && ry <= 0) return `M${x},${y}h${w}v${h}h-${w}Z`
    return `M${x + rx},${y}h${w - 2 * rx}a${rx},${ry} 0 0,1 ${rx},${ry}v${h - 2 * ry}a${rx},${ry} 0 0,1 -${rx},${ry}h-${w - 2 * rx}a${rx},${ry} 0 0,1 -${rx},-${ry}v-${h - 2 * ry}a${rx},${ry} 0 0,1 ${rx},-${ry}Z`
  }
  if (tag === 'line') return `M${num('x1')},${num('y1')}L${num('x2')},${num('y2')}`
  if (tag === 'polygon' || tag === 'polyline') {
    const pts = (el.getAttribute('points') || '')
      .trim()
      .split(/[\s,]+/)
      .map(Number)
      .filter((n) => Number.isFinite(n))
    if (pts.length < 4) return null
    const out = [`M${pts[0]},${pts[1]}`]
    for (let i = 2; i + 1 < pts.length; i += 2) out.push(`L${pts[i]},${pts[i + 1]}`)
    if (tag === 'polygon') out.push('Z')
    return out.join('')
  }
  return null
}

function toComposeColorLiteral(raw: string | null): string | null {
  if (!raw) return null
  const v = raw.trim()
  if (!v || v === 'none' || v === 'transparent' || v.startsWith('url(')) return null
  if (v.toLowerCase() === 'currentcolor') return 'Color.Black'
  if (/^#[0-9a-fA-F]{3}$/.test(v)) {
    const hex = `${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}`.toUpperCase()
    return `Color(0xFF${hex})`
  }
  if (/^#[0-9a-fA-F]{6}$/.test(v)) return `Color(0xFF${v.slice(1).toUpperCase()})`
  if (/^#[0-9a-fA-F]{8}$/.test(v)) {
    return `Color(0x${v.slice(7, 9).toUpperCase()}${v.slice(1, 7).toUpperCase()})`
  }
  return 'Color.Black'
}

export function svgToComposeImageVector(svg: string, iconName = 'DevIcon', baseDp = 24): string {
  const parsed = parseSvgRoot(svg)
  if (!parsed) return ''
  const { svgEl, vpW, vpH } = parsed
  const propName = toPascalCase(iconName)

  const rootFill = svgEl.getAttribute('fill')
  const rootStroke = svgEl.getAttribute('stroke')
  const rootStrokeW = svgEl.getAttribute('stroke-width')
  const rootCap = svgEl.getAttribute('stroke-linecap')
  const rootJoin = svgEl.getAttribute('stroke-linejoin')

  const elements = svgEl.querySelectorAll('path,circle,ellipse,rect,line,polygon,polyline')
  const pathBlocks: string[] = []

  for (const el of Array.from(elements)) {
    const d = shapeToD(el)
    if (!d) continue
    const cmds = parseSvgPathCommands(d)
    if (!cmds.length) continue

    const fillRaw = el.getAttribute('fill') ?? rootFill
    const strokeRaw = el.getAttribute('stroke') ?? rootStroke
    const fillColor = fillRaw === 'none' ? null : toComposeColorLiteral(fillRaw ?? (strokeRaw ? null : '#000000'))
    const strokeColor = toComposeColorLiteral(strokeRaw)
    const strokeW = parseFloat(el.getAttribute('stroke-width') ?? rootStrokeW ?? '')
    const cap = el.getAttribute('stroke-linecap') ?? rootCap
    const join = el.getAttribute('stroke-linejoin') ?? rootJoin
    const fillRule = el.getAttribute('fill-rule')

    const pathParams: string[] = []
    if (fillColor) pathParams.push(`fill = SolidColor(${fillColor})`)
    if (fillRule === 'evenodd') pathParams.push('pathFillType = PathFillType.EvenOdd')
    if (strokeColor) {
      pathParams.push(`stroke = SolidColor(${strokeColor})`)
      pathParams.push(`strokeLineWidth = ${fmtF(Number.isFinite(strokeW) ? strokeW : 1)}`)
      if (cap === 'round') pathParams.push('strokeLineCap = StrokeCap.Round')
      else if (cap === 'square') pathParams.push('strokeLineCap = StrokeCap.Square')
      if (join === 'round') pathParams.push('strokeLineJoin = StrokeJoin.Round')
      else if (join === 'bevel') pathParams.push('strokeLineJoin = StrokeJoin.Bevel')
    }

    const bodyLines: string[] = []
    for (const c of cmds) {
      const a = c.args
      switch (c.type) {
        case 'M':
          bodyLines.push(`moveTo(${fmtF(a[0])}, ${fmtF(a[1])})`)
          break
        case 'm':
          bodyLines.push(`moveToRelative(${fmtF(a[0])}, ${fmtF(a[1])})`)
          break
        case 'L':
          bodyLines.push(`lineTo(${fmtF(a[0])}, ${fmtF(a[1])})`)
          break
        case 'l':
          bodyLines.push(`lineToRelative(${fmtF(a[0])}, ${fmtF(a[1])})`)
          break
        case 'H':
          bodyLines.push(`horizontalLineTo(${fmtF(a[0])})`)
          break
        case 'h':
          bodyLines.push(`horizontalLineToRelative(${fmtF(a[0])})`)
          break
        case 'V':
          bodyLines.push(`verticalLineTo(${fmtF(a[0])})`)
          break
        case 'v':
          bodyLines.push(`verticalLineToRelative(${fmtF(a[0])})`)
          break
        case 'C':
          bodyLines.push(`curveTo(${a.map(fmtF).join(', ')})`)
          break
        case 'c':
          bodyLines.push(`curveToRelative(${a.map(fmtF).join(', ')})`)
          break
        case 'S':
          bodyLines.push(`reflectiveCurveTo(${a.map(fmtF).join(', ')})`)
          break
        case 's':
          bodyLines.push(`reflectiveCurveToRelative(${a.map(fmtF).join(', ')})`)
          break
        case 'Q':
          bodyLines.push(`quadTo(${a.map(fmtF).join(', ')})`)
          break
        case 'q':
          bodyLines.push(`quadToRelative(${a.map(fmtF).join(', ')})`)
          break
        case 'T':
          bodyLines.push(`reflectiveQuadTo(${a.map(fmtF).join(', ')})`)
          break
        case 't':
          bodyLines.push(`reflectiveQuadToRelative(${a.map(fmtF).join(', ')})`)
          break
        case 'A':
          bodyLines.push(
            `arcTo(${fmtF(a[0])}, ${fmtF(a[1])}, ${fmtF(a[2])}, ${a[3] === 1}, ${a[4] === 1}, ${fmtF(a[5])}, ${fmtF(a[6])})`,
          )
          break
        case 'a':
          bodyLines.push(
            `arcToRelative(${fmtF(a[0])}, ${fmtF(a[1])}, ${fmtF(a[2])}, ${a[3] === 1}, ${a[4] === 1}, ${fmtF(a[5])}, ${fmtF(a[6])})`,
          )
          break
        case 'Z':
        case 'z':
          bodyLines.push('close()')
          break
      }
    }

    const header = pathParams.length ? `path(\n            ${pathParams.join(',\n            ')}\n        )` : 'path'
    pathBlocks.push(
      `        ${header} {\n            ${bodyLines.join('\n            ')}\n        }`,
    )
  }

  return `import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathFillType
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.path
import androidx.compose.ui.unit.dp

val ${propName}Icon: ImageVector by lazy {
    ImageVector.Builder(
        name = "${propName}",
        defaultWidth = ${Math.round(baseDp)}.dp,
        defaultHeight = ${Math.round(baseDp)}.dp,
        viewportWidth = ${fmtF(vpW)},
        viewportHeight = ${fmtF(vpH)},
    ).apply {
${pathBlocks.join('\n')}
    }.build()
}
`
}

export function svgToSwiftUiShape(svg: string, iconName = 'DevIcon'): string {
  const parsed = parseSvgRoot(svg)
  if (!parsed) return ''
  const { svgEl, vpW, vpH } = parsed
  const structName = `${toPascalCase(iconName)}Shape`

  const elements = svgEl.querySelectorAll('path,circle,ellipse,rect,line,polygon,polyline')
  const swiftLines: string[] = []

  const pt = (x: number, y: number) => `CGPoint(x: ${fmtSwift(x)} * sx, y: ${fmtSwift(y)} * sy)`

  for (const el of Array.from(elements)) {
    const tag = el.tagName.toLowerCase()
    const num = (attr: string, def = 0) => {
      const v = parseFloat(el.getAttribute(attr) || '')
      return Number.isFinite(v) ? v : def
    }

    // Native SwiftUI primitives for circles/ellipses/rects give super crisp output
    if (tag === 'circle') {
      const cx = num('cx')
      const cy = num('cy')
      const r = num('r')
      if (r > 0) {
        swiftLines.push(
          `path.addEllipse(in: CGRect(x: ${fmtSwift(cx - r)} * sx, y: ${fmtSwift(cy - r)} * sy, width: ${fmtSwift(r * 2)} * sx, height: ${fmtSwift(r * 2)} * sy))`,
        )
        continue
      }
    }
    if (tag === 'rect') {
      const x = num('x')
      const y = num('y')
      const w = num('width')
      const h = num('height')
      const rx = num('rx', num('ry'))
      if (w > 0 && h > 0) {
        if (rx > 0) {
          swiftLines.push(
            `path.addRoundedRect(in: CGRect(x: ${fmtSwift(x)} * sx, y: ${fmtSwift(y)} * sy, width: ${fmtSwift(w)} * sx, height: ${fmtSwift(h)} * sy), cornerSize: CGSize(width: ${fmtSwift(rx)} * sx, height: ${fmtSwift(rx)} * sy))`,
          )
        } else {
          swiftLines.push(
            `path.addRect(CGRect(x: ${fmtSwift(x)} * sx, y: ${fmtSwift(y)} * sy, width: ${fmtSwift(w)} * sx, height: ${fmtSwift(h)} * sy))`,
          )
        }
        continue
      }
    }

    const d = shapeToD(el)
    if (!d) continue
    const cmds = parseSvgPathCommands(d)
    let cx = 0
    let cy = 0
    let sx0 = 0
    let sy0 = 0
    let lastCtrlX = 0
    let lastCtrlY = 0
    let lastCmd = ''

    for (const c of cmds) {
      const a = c.args
      switch (c.type) {
        case 'M':
          cx = a[0]
          cy = a[1]
          sx0 = cx
          sy0 = cy
          swiftLines.push(`path.move(to: ${pt(cx, cy)})`)
          break
        case 'm':
          cx += a[0]
          cy += a[1]
          sx0 = cx
          sy0 = cy
          swiftLines.push(`path.move(to: ${pt(cx, cy)})`)
          break
        case 'L':
          cx = a[0]
          cy = a[1]
          swiftLines.push(`path.addLine(to: ${pt(cx, cy)})`)
          break
        case 'l':
          cx += a[0]
          cy += a[1]
          swiftLines.push(`path.addLine(to: ${pt(cx, cy)})`)
          break
        case 'H':
          cx = a[0]
          swiftLines.push(`path.addLine(to: ${pt(cx, cy)})`)
          break
        case 'h':
          cx += a[0]
          swiftLines.push(`path.addLine(to: ${pt(cx, cy)})`)
          break
        case 'V':
          cy = a[0]
          swiftLines.push(`path.addLine(to: ${pt(cx, cy)})`)
          break
        case 'v':
          cy += a[0]
          swiftLines.push(`path.addLine(to: ${pt(cx, cy)})`)
          break
        case 'C':
          swiftLines.push(
            `path.addCurve(to: ${pt(a[4], a[5])}, control1: ${pt(a[0], a[1])}, control2: ${pt(a[2], a[3])})`,
          )
          lastCtrlX = a[2]
          lastCtrlY = a[3]
          cx = a[4]
          cy = a[5]
          break
        case 'c': {
          const c1x = cx + a[0]
          const c1y = cy + a[1]
          const c2x = cx + a[2]
          const c2y = cy + a[3]
          const ex = cx + a[4]
          const ey = cy + a[5]
          swiftLines.push(
            `path.addCurve(to: ${pt(ex, ey)}, control1: ${pt(c1x, c1y)}, control2: ${pt(c2x, c2y)})`,
          )
          lastCtrlX = c2x
          lastCtrlY = c2y
          cx = ex
          cy = ey
          break
        }
        case 'S':
        case 's': {
          const isRel = c.type === 's'
          const r1x = /[CcSs]/.test(lastCmd) ? 2 * cx - lastCtrlX : cx
          const r1y = /[CcSs]/.test(lastCmd) ? 2 * cy - lastCtrlY : cy
          const c2x = isRel ? cx + a[0] : a[0]
          const c2y = isRel ? cy + a[1] : a[1]
          const ex = isRel ? cx + a[2] : a[2]
          const ey = isRel ? cy + a[3] : a[3]
          swiftLines.push(
            `path.addCurve(to: ${pt(ex, ey)}, control1: ${pt(r1x, r1y)}, control2: ${pt(c2x, c2y)})`,
          )
          lastCtrlX = c2x
          lastCtrlY = c2y
          cx = ex
          cy = ey
          break
        }
        case 'Q':
        case 'q': {
          const isRel = c.type === 'q'
          const qx = isRel ? cx + a[0] : a[0]
          const qy = isRel ? cy + a[1] : a[1]
          const ex = isRel ? cx + a[2] : a[2]
          const ey = isRel ? cy + a[3] : a[3]
          swiftLines.push(`path.addQuadCurve(to: ${pt(ex, ey)}, control: ${pt(qx, qy)})`)
          lastCtrlX = qx
          lastCtrlY = qy
          cx = ex
          cy = ey
          break
        }
        case 'T':
        case 't': {
          const isRel = c.type === 't'
          const qx = /[QqTt]/.test(lastCmd) ? 2 * cx - lastCtrlX : cx
          const qy = /[QqTt]/.test(lastCmd) ? 2 * cy - lastCtrlY : cy
          const ex = isRel ? cx + a[0] : a[0]
          const ey = isRel ? cy + a[1] : a[1]
          swiftLines.push(`path.addQuadCurve(to: ${pt(ex, ey)}, control: ${pt(qx, qy)})`)
          lastCtrlX = qx
          lastCtrlY = qy
          cx = ex
          cy = ey
          break
        }
        case 'A':
        case 'a': {
          const ex = c.type === 'a' ? cx + a[5] : a[5]
          const ey = c.type === 'a' ? cy + a[6] : a[6]
          const mx = (cx + ex) / 2
          const my = (cy + ey) / 2
          swiftLines.push(`path.addQuadCurve(to: ${pt(ex, ey)}, control: ${pt(mx, my)})`)
          cx = ex
          cy = ey
          break
        }
        case 'Z':
        case 'z':
          swiftLines.push('path.closeSubpath()')
          cx = sx0
          cy = sy0
          break
      }
      lastCmd = c.type
    }
  }

  return `import SwiftUI

struct ${structName}: Shape {
    func path(in rect: CGRect) -> Path {
        var path = Path()
        let sx = rect.width / ${fmtSwift(vpW)}
        let sy = rect.height / ${fmtSwift(vpH)}
        ${swiftLines.join('\n        ')}
        return path
    }
}

// 使用示例：
// ${structName}()
//     .fill(Color.accentColor)
//     .frame(width: 24, height: 24)
`
}

async function blobToUint8(blob: Blob): Promise<Uint8Array> {
  return new Uint8Array(await blob.arrayBuffer())
}

/**
 * Generates an Android res/ drawable ZIP containing:
 * - drawable/ic_<name>.xml (VectorDrawable)
 * - drawable-mdpi / hdpi / xhdpi / xxhdpi / xxxhdpi PNG slices
 */
export async function exportAndroidDrawableZip(
  svg: string,
  iconName: string,
  baseDp = 24,
): Promise<Blob> {
  const snake = toSnakeCase(iconName)
  const fileBase = snake.startsWith('ic_') ? snake : `ic_${snake}`
  const vectorXml = svgToAndroidVector(svg)

  const densities: Array<{ dir: string; scale: number }> = [
    { dir: 'drawable-mdpi', scale: 1 },
    { dir: 'drawable-hdpi', scale: 1.5 },
    { dir: 'drawable-xhdpi', scale: 2 },
    { dir: 'drawable-xxhdpi', scale: 3 },
    { dir: 'drawable-xxxhdpi', scale: 4 },
  ]

  const entries: Record<string, Uint8Array> = {
    [`res/drawable/${fileBase}.xml`]: strToU8(vectorXml),
  }

  const pngs = await Promise.all(
    densities.map(async (d) => {
      const blob = await exportSvgToPngBlob(svg, baseDp, baseDp, d.scale)
      return { dir: d.dir, bytes: await blobToUint8(blob) }
    }),
  )
  for (const p of pngs) {
    entries[`res/${p.dir}/${fileBase}.png`] = p.bytes
  }

  const zipped = zipSync(entries, { level: 6 })
  const copy = new Uint8Array(zipped.length)
  copy.set(zipped)
  return new Blob([copy], { type: 'application/zip' })
}

/**
 * Generates an Xcode Assets.xcassets `.imageset` ZIP ready to drag into Xcode:
 * - 'png-3x': @1x, @2x, @3x PNG + Contents.json
 * - 'single-svg': Xcode 12+ Single-Scale Vector SVG + Contents.json (preserves-vector-representation)
 */
export async function exportIosImagesetZip(
  svg: string,
  iconName: string,
  basePt = 24,
  mode: 'png-3x' | 'single-svg' = 'png-3x',
  isTemplate = false,
): Promise<Blob> {
  const assetName = toPascalCase(iconName)
  const folder = `${assetName}.imageset`
  const entries: Record<string, Uint8Array> = {}

  if (mode === 'single-svg') {
    entries[`${folder}/${assetName}.svg`] = strToU8(svg)
    const contents = {
      images: [
        {
          filename: `${assetName}.svg`,
          idiom: 'universal',
        },
      ],
      info: { author: 'xcode', version: 1 },
      properties: {
        'preserves-vector-representation': true,
        ...(isTemplate ? { 'template-rendering-intent': 'template' } : {}),
      },
    }
    entries[`${folder}/Contents.json`] = strToU8(JSON.stringify(contents, null, 2))
  } else {
    const scales: Array<{ suffix: string; scale: number; label: string }> = [
      { suffix: '', scale: 1, label: '1x' },
      { suffix: '@2x', scale: 2, label: '2x' },
      { suffix: '@3x', scale: 3, label: '3x' },
    ]
    const pngs = await Promise.all(
      scales.map(async (s) => {
        const blob = await exportSvgToPngBlob(svg, basePt, basePt, s.scale)
        return { filename: `${assetName}${s.suffix}.png`, scale: s.label, bytes: await blobToUint8(blob) }
      }),
    )
    for (const p of pngs) {
      entries[`${folder}/${p.filename}`] = p.bytes
    }
    const contents = {
      images: pngs.map((p) => ({
        filename: p.filename,
        idiom: 'universal',
        scale: p.scale,
      })),
      info: { author: 'xcode', version: 1 },
      ...(isTemplate ? { properties: { 'template-rendering-intent': 'template' } } : {}),
    }
    entries[`${folder}/Contents.json`] = strToU8(JSON.stringify(contents, null, 2))
  }

  const zipped = zipSync(entries, { level: 6 })
  const copy = new Uint8Array(zipped.length)
  copy.set(zipped)
  return new Blob([copy], { type: 'application/zip' })
}
