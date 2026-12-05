export interface SvgOptimizeOptions {
  removeComments: boolean
  removeMetadata: boolean
  precision: number
  collapseGroups: boolean
  removeDimensions: boolean
  useCurrentColor: boolean
  minifyWhitespace: boolean
}

export interface SvgMeta {
  valid: boolean
  error?: string
  width: number
  height: number
  viewBox: string
  nodeCount: number
  pathCount: number
  rawBytes: number
  optimizedBytes: number
  savedBytes: number
  savedPercent: number
}

export interface SvgOptimizeResult {
  svg: string
  safePreviewSvg: string
  meta: SvgMeta
}

const EDITOR_TAGS = new Set(['metadata', 'title', 'desc'])
const DANGEROUS_TAGS = new Set(['script', 'foreignobject'])
const EDITOR_ATTRS = new Set([
  'data-name',
  'xml:space',
  'enable-background',
  'xmlns:xlink',
  'xmlns:sketch',
  'xmlns:inkscape',
  'xmlns:sodipodi',
])

const NUMERIC_ATTRS = new Set([
  'd',
  'points',
  'viewBox',
  'x',
  'y',
  'x1',
  'y1',
  'x2',
  'y2',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
  'width',
  'height',
  'stroke-width',
  'stroke-dashoffset',
  'opacity',
  'fill-opacity',
  'stroke-opacity',
])

function byteLength(s: string): number {
  return new TextEncoder().encode(s).length
}

function roundNumbersInText(text: string, precision: number): string {
  const p = Math.max(0, Math.min(6, Math.round(precision)))
  return text.replace(/-?\d+\.\d+/g, (match) => {
    const num = Number(match)
    if (!Number.isFinite(num)) return match
    const fixed = num.toFixed(p)
    // Trim trailing zeros and dangling dot
    return fixed.replace(/\.?0+$/, '') || '0'
  })
}

function sanitizeElementTree(root: Element) {
  const toRemove: Element[] = []
  const walker = (el: Element) => {
    const tag = el.tagName.toLowerCase()
    if (DANGEROUS_TAGS.has(tag)) {
      toRemove.push(el)
      return
    }
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase()
      const val = attr.value.trim().toLowerCase()
      if (name.startsWith('on')) {
        el.removeAttribute(attr.name)
      } else if ((name === 'href' || name === 'xlink:href') && val.startsWith('javascript:')) {
        el.removeAttribute(attr.name)
      }
    }
    for (const child of Array.from(el.children)) walker(child)
  }
  walker(root)
  for (const el of toRemove) el.remove()
}

function parseDimensions(svgEl: Element): { width: number; height: number; viewBox: string } {
  let viewBox = svgEl.getAttribute('viewBox')?.trim() || ''
  const rawW = parseFloat(svgEl.getAttribute('width') || '')
  const rawH = parseFloat(svgEl.getAttribute('height') || '')

  let vbW = 0
  let vbH = 0
  if (viewBox) {
    const parts = viewBox.split(/[\s,]+/).map(Number)
    if (parts.length === 4 && parts.every((n) => Number.isFinite(n))) {
      vbW = parts[2]
      vbH = parts[3]
    }
  }

  const width = Number.isFinite(rawW) && rawW > 0 ? rawW : vbW > 0 ? vbW : 24
  const height = Number.isFinite(rawH) && rawH > 0 ? rawH : vbH > 0 ? vbH : 24
  if (!viewBox) {
    viewBox = `0 0 ${width} ${height}`
  }
  return { width, height, viewBox }
}

function serializeXml(node: Element, pretty: boolean, depth = 0): string {
  const indent = pretty ? '  '.repeat(depth) : ''
  const nl = pretty ? '\n' : ''
  const tag = node.tagName
  const attrs = Array.from(node.attributes)
    .map((a) => `${a.name}="${a.value.replace(/"/g, '&quot;')}"`)
    .join(' ')
  const openTag = attrs ? `<${tag} ${attrs}` : `<${tag}`

  const children = Array.from(node.childNodes).filter((c) => {
    if (c.nodeType === Node.TEXT_NODE) return (c.textContent ?? '').trim().length > 0
    return c.nodeType === Node.ELEMENT_NODE || c.nodeType === Node.COMMENT_NODE
  })

  if (children.length === 0) {
    return `${indent}${openTag} />`
  }

  const hasOnlyText = children.length === 1 && children[0].nodeType === Node.TEXT_NODE
  if (hasOnlyText) {
    return `${indent}${openTag}>${(children[0].textContent ?? '').trim()}</${tag}>`
  }

  const inner = children
    .map((c) => {
      if (c.nodeType === Node.ELEMENT_NODE) return serializeXml(c as Element, pretty, depth + 1)
      if (c.nodeType === Node.COMMENT_NODE) {
        return `${pretty ? '  '.repeat(depth + 1) : ''}<!--${c.textContent ?? ''}-->`
      }
      return `${pretty ? '  '.repeat(depth + 1) : ''}${(c.textContent ?? '').trim()}`
    })
    .join(nl)

  return `${indent}${openTag}>${nl}${inner}${nl}${indent}</${tag}>`
}

export function optimizeSvg(raw: string, opts: SvgOptimizeOptions): SvgOptimizeResult {
  const rawBytes = byteLength(raw)
  const trimmed = raw.trim()
  if (!trimmed) {
    return {
      svg: '',
      safePreviewSvg: '',
      meta: {
        valid: false,
        width: 24,
        height: 24,
        viewBox: '0 0 24 24',
        nodeCount: 0,
        pathCount: 0,
        rawBytes: 0,
        optimizedBytes: 0,
        savedBytes: 0,
        savedPercent: 0,
      },
    }
  }

  const parser = new DOMParser()
  const doc = parser.parseFromString(trimmed, 'image/svg+xml')
  const parserError = doc.querySelector('parsererror')
  const svgEl = doc.documentElement

  if (parserError || !svgEl || svgEl.tagName.toLowerCase() !== 'svg') {
    return {
      svg: '',
      safePreviewSvg: '',
      meta: {
        valid: false,
        error: 'SVG 语法无效，请检查标签闭合或 XML 格式',
        width: 24,
        height: 24,
        viewBox: '0 0 24 24',
        nodeCount: 0,
        pathCount: 0,
        rawBytes,
        optimizedBytes: 0,
        savedBytes: 0,
        savedPercent: 0,
      },
    }
  }

  // Always strip dangerous scripts/handlers first
  sanitizeElementTree(svgEl)

  const dims = parseDimensions(svgEl)
  if (!svgEl.getAttribute('xmlns')) {
    svgEl.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  }
  if (!svgEl.getAttribute('viewBox')) {
    svgEl.setAttribute('viewBox', dims.viewBox)
  }

  // Remove comments if requested
  if (opts.removeComments) {
    const removeCommentsWalk = (node: Node) => {
      for (const child of Array.from(node.childNodes)) {
        if (child.nodeType === Node.COMMENT_NODE) child.parentNode?.removeChild(child)
        else removeCommentsWalk(child)
      }
    }
    removeCommentsWalk(svgEl)
  }

  // Clean elements & attributes
  const walkClean = (el: Element) => {
    for (const child of Array.from(el.children)) {
      const childTag = child.tagName.toLowerCase()
      if (opts.removeMetadata && EDITOR_TAGS.has(childTag)) {
        child.remove()
        continue
      }
      walkClean(child)
    }

    for (const attr of Array.from(el.attributes)) {
      const lower = attr.name.toLowerCase()
      if (
        opts.removeMetadata &&
        (EDITOR_ATTRS.has(lower) ||
          lower.startsWith('inkscape:') ||
          lower.startsWith('sodipodi:') ||
          lower.startsWith('sketch:') ||
          lower === 'version')
      ) {
        el.removeAttribute(attr.name)
        continue
      }

      if (NUMERIC_ATTRS.has(lower)) {
        let nextVal = roundNumbersInText(attr.value.trim(), opts.precision)
        if (lower === 'd') {
          nextVal = nextVal.replace(/\s+/g, ' ').replace(/\s*,\s*/g, ',')
        }
        el.setAttribute(attr.name, nextVal)
      }

      if (opts.useCurrentColor && (lower === 'fill' || lower === 'stroke')) {
        const v = attr.value.trim().toLowerCase()
        if (v && v !== 'none' && v !== 'transparent' && !v.startsWith('url(')) {
          el.setAttribute(attr.name, 'currentColor')
        }
      }
    }
  }
  walkClean(svgEl)

  // Collapse empty or attribute-less <g>
  if (opts.collapseGroups) {
    let changed = true
    let passes = 0
    while (changed && passes < 5) {
      changed = false
      passes++
      const groups = Array.from(svgEl.querySelectorAll('g'))
      for (const g of groups) {
        if (g.children.length === 0 && !(g.textContent ?? '').trim()) {
          g.remove()
          changed = true
        } else if (g.attributes.length === 0 && g.parentNode) {
          while (g.firstChild) g.parentNode.insertBefore(g.firstChild, g)
          g.remove()
          changed = true
        }
      }
    }
  }

  if (opts.removeDimensions) {
    svgEl.removeAttribute('width')
    svgEl.removeAttribute('height')
  }

  const outputSvg = serializeXml(svgEl, !opts.minifyWhitespace)
  const optimizedBytes = byteLength(outputSvg)
  const savedBytes = Math.max(0, rawBytes - optimizedBytes)
  const savedPercent = rawBytes > 0 ? Math.round(((rawBytes - optimizedBytes) / rawBytes) * 1000) / 10 : 0

  const allElements = svgEl.querySelectorAll('*')
  const pathCount = svgEl.querySelectorAll('path,circle,rect,line,polygon,polyline,ellipse').length

  return {
    svg: outputSvg,
    safePreviewSvg: outputSvg,
    meta: {
      valid: true,
      width: dims.width,
      height: dims.height,
      viewBox: svgEl.getAttribute('viewBox') || dims.viewBox,
      nodeCount: allElements.length + 1,
      pathCount,
      rawBytes,
      optimizedBytes,
      savedBytes,
      savedPercent,
    },
  }
}

function toCamelCaseAttr(attr: string): string {
  if (attr === 'class') return 'className'
  if (attr === 'for') return 'htmlFor'
  if (attr.startsWith('data-') || attr.startsWith('aria-')) return attr
  return attr.replace(/[-:]([a-z])/g, (_, c: string) => c.toUpperCase())
}

function sanitizeComponentName(name: string): string {
  const cleaned = name
    .replace(/[^a-zA-Z0-9_]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join('')
  return cleaned || 'CustomIcon'
}

export function svgToVueSfc(svg: string, componentName = 'CustomIcon'): string {
  if (!svg.trim()) return ''
  const name = sanitizeComponentName(componentName)
  const formatted = svg
    .replace(/<svg\b/, '<svg :width="size" :height="size" :style="{ color }"')
    .split('\n')
    .map((line) => `  ${line}`)
    .join('\n')

  return `<script setup lang="ts">
defineOptions({ name: '${name}' })

withDefaults(
  defineProps<{
    size?: number | string
    color?: string
  }>(),
  {
    size: 24,
    color: 'currentColor',
  },
)
</script>

<template>
${formatted}
</template>
`
}

export function svgToReactTsx(svg: string, componentName = 'CustomIcon'): string {
  if (!svg.trim()) return ''
  const name = sanitizeComponentName(componentName)
  const parser = new DOMParser()
  const doc = parser.parseFromString(svg, 'image/svg+xml')
  const svgEl = doc.documentElement
  if (!svgEl || svgEl.tagName.toLowerCase() !== 'svg') return ''

  const serializeJsx = (el: Element, depth = 2): string => {
    const indent = '  '.repeat(depth)
    const tag = el.tagName
    const attrs = Array.from(el.attributes).map((a) => {
      const jsxName = toCamelCaseAttr(a.name)
      if (jsxName === 'style') {
        const pairs = a.value
          .split(';')
          .map((s) => s.trim())
          .filter(Boolean)
          .map((pair) => {
            const [k, ...rest] = pair.split(':')
            if (!k || !rest.length) return ''
            return `${toCamelCaseAttr(k.trim())}: '${rest.join(':').trim()}'`
          })
          .filter(Boolean)
        return `style={{ ${pairs.join(', ')} }}`
      }
      return `${jsxName}="${a.value.replace(/"/g, '&quot;')}"`
    })

    if (depth === 2) attrs.push('{...props}')

    const openTag = attrs.length ? `<${tag} ${attrs.join(' ')}` : `<${tag}`
    const children = Array.from(el.children)
    if (!children.length) return `${indent}${openTag} />`
    const inner = children.map((c) => serializeJsx(c, depth + 1)).join('\n')
    return `${indent}${openTag}>\n${inner}\n${indent}</${tag}>`
  }

  return `import type { SVGProps } from 'react'

export function ${name}(props: SVGProps<SVGSVGElement>) {
  return (
${serializeJsx(svgEl, 2)}
  )
}
`
}

function normalizeAndroidColor(raw: string | null): string | null {
  if (!raw) return null
  const v = raw.trim()
  if (!v || v === 'none' || v === 'transparent' || v.startsWith('url(')) return null
  if (v.toLowerCase() === 'currentcolor') return '#FF000000'
  if (/^#[0-9a-fA-F]{3}$/.test(v)) {
    return `#FF${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}`.toUpperCase()
  }
  if (/^#[0-9a-fA-F]{6}$/.test(v)) return `#FF${v.slice(1)}`.toUpperCase()
  if (/^#[0-9a-fA-F]{8}$/.test(v)) {
    // CSS #RRGGBBAA -> Android #AARRGGBB
    return `#${v.slice(7, 9)}${v.slice(1, 7)}`.toUpperCase()
  }
  const named: Record<string, string> = {
    black: '#FF000000',
    white: '#FFFFFFFF',
    red: '#FFFF0000',
    green: '#FF008000',
    blue: '#FF0000FF',
    gray: '#FF808080',
    grey: '#FF808080',
  }
  return named[v.toLowerCase()] ?? '#FF000000'
}

function shapeToPathData(el: Element): string | null {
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
    return `M${cx - r},${cy}a${r},${r} 0 1,0 ${r * 2},0a${r},${r} 0 1,0 -${r * 2},0`
  }
  if (tag === 'ellipse') {
    const cx = num('cx')
    const cy = num('cy')
    const rx = num('rx')
    const ry = num('ry')
    if (rx <= 0 || ry <= 0) return null
    return `M${cx - rx},${cy}a${rx},${ry} 0 1,0 ${rx * 2},0a${rx},${ry} 0 1,0 -${rx * 2},0`
  }
  if (tag === 'rect') {
    const x = num('x')
    const y = num('y')
    const w = num('width')
    const h = num('height')
    const rx = Math.min(num('rx', num('ry')), w / 2)
    const ry = Math.min(num('ry', rx), h / 2)
    if (w <= 0 || h <= 0) return null
    if (rx <= 0 && ry <= 0) return `M${x},${y}h${w}v${h}h-${w}z`
    return `M${x + rx},${y}h${w - 2 * rx}a${rx},${ry} 0 0 1 ${rx},${ry}v${h - 2 * ry}a${rx},${ry} 0 0 1 -${rx},${ry}h-${w - 2 * rx}a${rx},${ry} 0 0 1 -${rx},-${ry}v-${h - 2 * ry}a${rx},${ry} 0 0 1 ${rx},-${ry}z`
  }
  if (tag === 'line') {
    return `M${num('x1')},${num('y1')}L${num('x2')},${num('y2')}`
  }
  if (tag === 'polygon' || tag === 'polyline') {
    const pts = (el.getAttribute('points') || '')
      .trim()
      .split(/[\s,]+/)
      .map(Number)
      .filter((n) => Number.isFinite(n))
    if (pts.length < 4) return null
    const cmds = [`M${pts[0]},${pts[1]}`]
    for (let i = 2; i + 1 < pts.length; i += 2) {
      cmds.push(`L${pts[i]},${pts[i + 1]}`)
    }
    if (tag === 'polygon') cmds.push('Z')
    return cmds.join('')
  }
  return null
}

export function svgToAndroidVector(svg: string): string {
  if (!svg.trim()) return ''
  const parser = new DOMParser()
  const doc = parser.parseFromString(svg, 'image/svg+xml')
  const svgEl = doc.documentElement
  if (!svgEl || svgEl.tagName.toLowerCase() !== 'svg') return ''

  const dims = parseDimensions(svgEl)
  const vbParts = dims.viewBox.split(/[\s,]+/).map(Number)
  const vpW = vbParts.length === 4 && Number.isFinite(vbParts[2]) ? vbParts[2] : dims.width
  const vpH = vbParts.length === 4 && Number.isFinite(vbParts[3]) ? vbParts[3] : dims.height

  const rootFill = svgEl.getAttribute('fill')
  const rootStroke = svgEl.getAttribute('stroke')
  const rootStrokeW = svgEl.getAttribute('stroke-width')
  const rootCap = svgEl.getAttribute('stroke-linecap')
  const rootJoin = svgEl.getAttribute('stroke-linejoin')

  const pathNodes: string[] = []
  const elements = svgEl.querySelectorAll('path,circle,ellipse,rect,line,polygon,polyline')

  for (const el of Array.from(elements)) {
    const d = shapeToPathData(el)
    if (!d) continue

    const fillRaw = el.getAttribute('fill') ?? rootFill
    const strokeRaw = el.getAttribute('stroke') ?? rootStroke
    const fillColor = fillRaw === 'none' ? null : normalizeAndroidColor(fillRaw ?? (strokeRaw ? null : '#FF000000'))
    const strokeColor = normalizeAndroidColor(strokeRaw)
    const strokeWidth = el.getAttribute('stroke-width') ?? rootStrokeW
    const strokeCap = el.getAttribute('stroke-linecap') ?? rootCap
    const strokeJoin = el.getAttribute('stroke-linejoin') ?? rootJoin
    const fillRule = el.getAttribute('fill-rule')
    const fillAlpha = el.getAttribute('fill-opacity') ?? el.getAttribute('opacity')

    const attrs: string[] = [`android:pathData="${d}"`]
    if (fillColor) attrs.push(`android:fillColor="${fillColor}"`)
    if (fillAlpha && Number(fillAlpha) < 1) attrs.push(`android:fillAlpha="${fillAlpha}"`)
    if (fillRule === 'evenodd') attrs.push(`android:fillType="evenOdd"`)
    if (strokeColor) {
      attrs.push(`android:strokeColor="${strokeColor}"`)
      attrs.push(`android:strokeWidth="${strokeWidth || '1'}"`)
      if (strokeCap && ['butt', 'round', 'square'].includes(strokeCap)) {
        attrs.push(`android:strokeLineCap="${strokeCap}"`)
      }
      if (strokeJoin && ['miter', 'round', 'bevel'].includes(strokeJoin)) {
        attrs.push(`android:strokeLineJoin="${strokeJoin}"`)
      }
    }

    pathNodes.push(`    <path\n        ${attrs.join('\n        ')} />`)
  }

  return `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="${Math.round(dims.width)}dp"
    android:height="${Math.round(dims.height)}dp"
    android:viewportWidth="${vpW}"
    android:viewportHeight="${vpH}">
${pathNodes.join('\n')}
</vector>
`
}

export function svgToCssDataUri(svg: string): string {
  if (!svg.trim()) return ''
  const compact = svg.replace(/\r?\n/g, '').replace(/\s{2,}/g, ' ').trim()
  const encoded = compact
    .replace(/"/g, "'")
    .replace(/%/g, '%25')
    .replace(/#/g, '%23')
    .replace(/\{/g, '%7B')
    .replace(/\}/g, '%7D')
    .replace(/</g, '%3C')
    .replace(/>/g, '%3E')
  return `background-image: url("data:image/svg+xml,${encoded}");`
}

export function exportSvgToPngBlob(
  svg: string,
  width: number,
  height: number,
  scale = 2,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const svgBlob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' })
    const url = URL.createObjectURL(svgBlob)
    const img = new Image()
    img.onload = () => {
      const w = Math.max(1, Math.round(width * scale))
      const h = Math.max(1, Math.round(height * scale))
      const canvas = document.createElement('canvas')
      canvas.width = w
      canvas.height = h
      const ctx = canvas.getContext('2d')
      if (!ctx) {
        URL.revokeObjectURL(url)
        reject(new Error('Canvas 初始化失败'))
        return
      }
      ctx.clearRect(0, 0, w, h)
      ctx.drawImage(img, 0, 0, w, h)
      URL.revokeObjectURL(url)
      canvas.toBlob((blob) => {
        if (blob) resolve(blob)
        else reject(new Error('PNG 导出失败'))
      }, 'image/png')
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('SVG 渲染到图片失败'))
    }
    img.src = url
  })
}

export const SAMPLE_SVGS: Array<{ id: string; label: string; svg: string }> = [
  {
    id: 'figma',
    label: 'Figma 冗余示例',
    svg: `<?xml version="1.0" encoding="UTF-8"?>
<!-- Generated by Figma Export 2026 -->
<svg width="64" height="64" viewBox="0 0 64.0000 64.0000" fill="none" version="1.1" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">
  <title>DevBox Rocket Icon</title>
  <desc>Created with Sketch / Figma with redundant metadata and precision</desc>
  <metadata>
    <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"></rdf:RDF>
  </metadata>
  <g data-name="EmptyLayer"></g>
  <g>
    <rect x="4.0000" y="4.0000" width="56.0000" height="56.0000" rx="16.0000" fill="#FFF7ED" stroke="#FB923C" stroke-width="2.5000" />
    <path d="M32.0001 16.2500C38.6274 16.2500 44.0000 21.6226 44.0000 28.2500C44.0000 35.1250 37.5000 42.0000 32.0000 47.7500C26.5000 42.0000 20.0000 35.1250 20.0000 28.2500C20.0000 21.6226 25.3726 16.2500 32.0001 16.2500Z" fill="#EA580C" />
    <circle cx="32.0000" cy="28.0000" r="4.5000" fill="#FFFFFF" />
  </g>
</svg>`,
  },
  {
    id: 'line',
    label: '线性图标',
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#1f2937" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
  <path d="M12 2L2 7l10 5 10-5-10-5z" />
  <path d="M2 17l10 5 10-5" />
  <path d="M2 12l10 5 10-5" />
</svg>`,
  },
  {
    id: 'badge',
    label: '多色盾牌',
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 48 48" fill="none">
  <path d="M24 4L8 10V22C8 32.5 14.8 41.8 24 44C33.2 41.8 40 32.5 40 22V10L24 4Z" fill="#CCFBF1" stroke="#0D9488" stroke-width="2.5" stroke-linejoin="round" />
  <path d="M17 24L22 29L32 18" stroke="#0F766E" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />
</svg>`,
  },
]
