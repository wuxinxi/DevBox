import { zipSync } from 'fflate'
import { decodeAxml } from './analyzer'
import { resolveResourceRef, type ResourceTable } from './arsc'
import type { ZipArchive, ZipEntry } from './zipReader'

export type ImageGroup = 'mipmap' | 'drawable' | 'assets' | 'other'

export function isImageEntry(entry: ZipEntry): boolean {
  if (entry.isDir) return false
  return /\.(png|webp|jpe?g|gif|bmp)$/i.test(entry.name)
}

export function isDrawableXmlEntry(entry: ZipEntry): boolean {
  if (entry.isDir) return false
  const n = entry.name
  const lower = n.toLowerCase()
  if (!lower.endsWith('.xml')) return false
  if (lower === 'androidmanifest.xml' || lower.startsWith('meta-inf/')) return false
  // Exclude clearly non-drawable un-obfuscated Android resource directories
  if (/^res\/(?:layout|anim|animator|menu|values|navigation|interpolator|transition|raw|font|xml)(?:-|\/)/i.test(lower)) {
    return false
  }
  return true
}

export function getImageGroup(path: string): ImageGroup {
  const lower = path.toLowerCase()
  if (lower.includes('mipmap')) return 'mipmap'
  if (lower.startsWith('assets/')) return 'assets'
  if (lower.startsWith('res/') || lower.includes('drawable')) return 'drawable'
  return 'other'
}

export function mimeForImage(path: string): string {
  const lower = path.toLowerCase()
  if (lower.endsWith('.png')) return 'image/png'
  if (lower.endsWith('.webp')) return 'image/webp'
  if (lower.endsWith('.gif')) return 'image/gif'
  if (lower.endsWith('.bmp')) return 'image/bmp'
  return 'image/jpeg'
}

/**
 * Convert Android hex color (#RGB, #ARGB, #RRGGBB, #AARRGGBB) to CSS color.
 * Returns null for resource references like @0x7f... or ?0x...
 */
export function androidColorToCss(
  raw: string | null | undefined,
  fallback?: string,
  resTable?: ResourceTable | null,
): string | null {
  if (!raw) return fallback ?? null
  let s = raw.trim()
  if (!s) return fallback ?? null
  if (s.startsWith('@0x') && resTable) {
    const resolved = resolveResourceRef(resTable, s)
    if (resolved?.color) s = resolved.color
    else return fallback ?? null
  }
  if (s.startsWith('@') || s.startsWith('?')) return fallback ?? null
  if (s === 'none' || s === 'transparent') return 'transparent'

  const hex = s.match(/^#([0-9a-fA-F]{3,8})$/)?.[1]
  if (!hex) return fallback ?? null

  if (hex.length === 3 || hex.length === 6) return `#${hex}`
  if (hex.length === 4) {
    const a = parseInt(hex[0]! + hex[0]!, 16) / 255
    const r = parseInt(hex[1]! + hex[1]!, 16)
    const g = parseInt(hex[2]! + hex[2]!, 16)
    const b = parseInt(hex[3]! + hex[3]!, 16)
    return `rgba(${r}, ${g}, ${b}, ${Number(a.toFixed(3))})`
  }
  if (hex.length === 8) {
    const a = parseInt(hex.slice(0, 2), 16) / 255
    const r = parseInt(hex.slice(2, 4), 16)
    const g = parseInt(hex.slice(4, 6), 16)
    const b = parseInt(hex.slice(6, 8), 16)
    return a >= 0.999
      ? `#${hex.slice(2)}`
      : `rgba(${r}, ${g}, ${b}, ${Number(a.toFixed(3))})`
  }
  return fallback ?? null
}

function getAttr(el: Element, localName: string): string | null {
  for (const attr of Array.from(el.attributes)) {
    const name = attr.name.includes(':') ? attr.name.split(':').pop()! : attr.name
    if (name === localName) return attr.value
  }
  return null
}

function parseNumberAttr(val: string | null, fallback = 0): number {
  if (!val) return fallback
  const n = parseFloat(val)
  return Number.isFinite(n) ? n : fallback
}

function escapeAttr(val: string): string {
  return val.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

export interface DrawablePreview {
  kind: 'vector' | 'shape' | 'other'
  rootTag: string
  svg?: string
  shapeStyle?: Record<string, string>
  xml: string
}

function serializeVectorNode(el: Element, fallbackColor: string, resTable?: ResourceTable | null): string {
  const tag = el.localName.toLowerCase()

  if (tag === 'group') {
    const tx = parseNumberAttr(getAttr(el, 'translateX'), 0)
    const ty = parseNumberAttr(getAttr(el, 'translateY'), 0)
    const rot = parseNumberAttr(getAttr(el, 'rotation'), 0)
    const px = parseNumberAttr(getAttr(el, 'pivotX'), 0)
    const py = parseNumberAttr(getAttr(el, 'pivotY'), 0)
    const sx = parseNumberAttr(getAttr(el, 'scaleX'), 1)
    const sy = parseNumberAttr(getAttr(el, 'scaleY'), 1)

    const transforms: string[] = []
    if (tx !== 0 || ty !== 0) transforms.push(`translate(${tx} ${ty})`)
    if (rot !== 0) transforms.push(`rotate(${rot} ${px} ${py})`)
    if (sx !== 1 || sy !== 1) {
      if (px !== 0 || py !== 0) transforms.push(`translate(${px} ${py}) scale(${sx} ${sy}) translate(${-px} ${-py})`)
      else transforms.push(`scale(${sx} ${sy})`)
    }

    const children = Array.from(el.children)
      .map((c) => serializeVectorNode(c, fallbackColor, resTable))
      .filter(Boolean)
      .join('')
    const tAttr = transforms.length ? ` transform="${transforms.join(' ')}"` : ''
    return `<g${tAttr}>${children}</g>`
  }

  if (tag === 'path') {
    const d = getAttr(el, 'pathData')
    if (!d) return ''

    const rawFill = getAttr(el, 'fillColor')
    const rawStroke = getAttr(el, 'strokeColor')
    const strokeWidth = getAttr(el, 'strokeWidth')
    const fillAlpha = getAttr(el, 'fillAlpha')
    const strokeAlpha = getAttr(el, 'strokeAlpha')
    const lineCap = getAttr(el, 'strokeLineCap')
    const lineJoin = getAttr(el, 'strokeLineJoin')
    const fillType = getAttr(el, 'fillType')

    const fill = rawFill
      ? androidColorToCss(rawFill, fallbackColor, resTable) ?? fallbackColor
      : rawStroke
        ? 'none'
        : fallbackColor
    const stroke = rawStroke ? androidColorToCss(rawStroke, fallbackColor, resTable) : null

    const attrs: string[] = [`d="${escapeAttr(d)}"`, `fill="${escapeAttr(fill)}"`]
    if (fillAlpha) attrs.push(`fill-opacity="${escapeAttr(fillAlpha)}"`)
    if (stroke) {
      attrs.push(`stroke="${escapeAttr(stroke)}"`)
      if (strokeWidth) attrs.push(`stroke-width="${escapeAttr(strokeWidth)}"`)
      if (strokeAlpha) attrs.push(`stroke-opacity="${escapeAttr(strokeAlpha)}"`)
      if (lineCap) attrs.push(`stroke-linecap="${escapeAttr(lineCap)}"`)
      if (lineJoin) attrs.push(`stroke-linejoin="${escapeAttr(lineJoin)}"`)
    }
    if (fillType === 'evenOdd' || fillType === '1') {
      attrs.push('fill-rule="evenodd"')
    }
    return `<path ${attrs.join(' ')} />`
  }

  return ''
}

export function buildDrawablePreview(
  xml: string,
  fallbackColor = '#ff4d00',
  resTable?: ResourceTable | null,
): DrawablePreview {
  try {
    const parser = new DOMParser()
    const doc = parser.parseFromString(xml, 'application/xml')
    const root = doc.documentElement
    if (!root || root.nodeName === 'parsererror') {
      return { kind: 'other', rootTag: 'xml', xml }
    }
    const rootTag = root.localName.toLowerCase()

    // 1. VectorDrawable -> SVG
    if (rootTag === 'vector') {
      const vw = parseNumberAttr(getAttr(root, 'viewportWidth'), 24)
      const vh = parseNumberAttr(getAttr(root, 'viewportHeight'), 24)
      const tint = androidColorToCss(getAttr(root, 'tint'), undefined, resTable) ?? fallbackColor
      const body = Array.from(root.children)
        .map((c) => serializeVectorNode(c, tint, resTable))
        .filter(Boolean)
        .join('')
      if (body) {
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${vw} ${vh}" width="100%" height="100%">${body}</svg>`
        return { kind: 'vector', rootTag, svg, xml }
      }
    }

    // 2. Shape Drawable -> Live CSS Preview
    if (rootTag === 'shape') {
      const shapeType = getAttr(root, 'shape') ?? 'rectangle'
      const style: Record<string, string> = {}

      if (shapeType === 'oval' || shapeType === '1') {
        style.borderRadius = '9999px'
      }

      for (const child of Array.from(root.children)) {
        const cTag = child.localName.toLowerCase()
        if (cTag === 'solid') {
          const c = androidColorToCss(getAttr(child, 'color'), fallbackColor, resTable)
          if (c) style.background = c
        } else if (cTag === 'gradient') {
          const start = androidColorToCss(getAttr(child, 'startColor'), fallbackColor, resTable) ?? fallbackColor
          const center = androidColorToCss(getAttr(child, 'centerColor'), undefined, resTable)
          const end = androidColorToCss(getAttr(child, 'endColor'), '#1c1917', resTable) ?? '#1c1917'
          const angle = parseNumberAttr(getAttr(child, 'angle'), 0)
          const stops = center ? `${start}, ${center}, ${end}` : `${start}, ${end}`
          style.background = `linear-gradient(${(90 - angle + 360) % 360}deg, ${stops})`
        } else if (cTag === 'corners') {
          const r = getAttr(child, 'radius')
          if (r) {
            style.borderRadius = r.replace(/dp|dip/gi, 'px')
          } else {
            const tl = (getAttr(child, 'topLeftRadius') ?? '0px').replace(/dp|dip/gi, 'px')
            const tr = (getAttr(child, 'topRightRadius') ?? '0px').replace(/dp|dip/gi, 'px')
            const br = (getAttr(child, 'bottomRightRadius') ?? '0px').replace(/dp|dip/gi, 'px')
            const bl = (getAttr(child, 'bottomLeftRadius') ?? '0px').replace(/dp|dip/gi, 'px')
            style.borderRadius = `${tl} ${tr} ${br} ${bl}`
          }
        } else if (cTag === 'stroke') {
          const w = (getAttr(child, 'width') ?? '2px').replace(/dp|dip/gi, 'px')
          const c = androidColorToCss(getAttr(child, 'color'), fallbackColor, resTable) ?? fallbackColor
          style.border = `${w} solid ${c}`
        }
      }

      if (!style.background && !style.border) {
        style.background = fallbackColor
      }
      return { kind: 'shape', rootTag, shapeStyle: style, xml }
    }

    return { kind: 'other', rootTag, xml }
  } catch {
    return { kind: 'other', rootTag: 'xml', xml }
  }
}

export function extractDrawablePreview(
  archive: ZipArchive,
  entry: ZipEntry,
  fallbackColor = '#ff4d00',
  resTable?: ResourceTable | null,
): DrawablePreview {
  const bytes = archive.extract(entry)
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const xml =
    bytes.byteLength >= 8 && view.getUint16(0, true) === 0x0003
      ? decodeAxml(bytes).xml
      : new TextDecoder('utf-8').decode(bytes)
  return buildDrawablePreview(xml, fallbackColor, resTable)
}

/**
 * Pack selected APK entries into a downloadable .zip archive offline.
 * If decompileBinaryXml is true, binary AXML files are converted to readable UTF-8 XML inside the ZIP.
 */
export function downloadEntriesAsZip(
  archive: ZipArchive,
  entries: ZipEntry[],
  zipFilename: string,
  decompileBinaryXml = false,
): number {
  const files: Record<string, Uint8Array> = {}
  const enc = new TextEncoder()
  let count = 0

  for (const entry of entries) {
    try {
      const raw = archive.extract(entry)
      if (decompileBinaryXml && entry.name.toLowerCase().endsWith('.xml') && raw.byteLength >= 8) {
        const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength)
        if (dv.getUint16(0, true) === 0x0003) {
          files[entry.name] = enc.encode(decodeAxml(raw).xml)
          count++
          continue
        }
      }
      files[entry.name] = raw
      count++
    } catch {
      // skip unreadable entry
    }
  }

  const zipped = zipSync(files, { level: 6 })
  const blob = new Blob([new Uint8Array(zipped)], { type: 'application/zip' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = zipFilename
  a.click()
  URL.revokeObjectURL(url)
  return count
}
