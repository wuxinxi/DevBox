import QRCode from 'qrcode'
import jsQR from 'jsqr'

export type QrErrorLevel = 'L' | 'M' | 'Q' | 'H'
export type QrTemplateType = 'text' | 'wifi' | 'vcard' | 'contact' | 'binary'

export const QR_BYTE_CAPACITY: Record<QrErrorLevel, number> = {
  L: 2953,
  M: 2331,
  Q: 1663,
  H: 1273,
}

export interface WifiPayload {
  ssid: string
  password: string
  encryption: 'WPA' | 'WEP' | 'nopass'
  hidden: boolean
}

export interface VcardPayload {
  name: string
  org: string
  title: string
  phone: string
  email: string
  url: string
}

export interface ContactPayload {
  kind: 'mailto' | 'tel' | 'sms'
  target: string
  subject: string
  body: string
}

export interface QrRenderOptions {
  text: string
  binaryData?: Uint8Array | null
  size: number
  margin: number
  errorCorrectionLevel: QrErrorLevel
  fgColor: string
  bgColor: string
  transparentBg: boolean
  logoDataUrl: string | null
  logoRatio: number
}

export interface QrDecodePoint {
  x: number
  y: number
}

export interface QrDecodeLocation {
  topLeftCorner: QrDecodePoint
  topRightCorner: QrDecodePoint
  bottomRightCorner: QrDecodePoint
  bottomLeftCorner: QrDecodePoint
}

export type QrParsedKind = 'url' | 'wifi' | 'vcard' | 'otp' | 'email' | 'phone' | 'json' | 'binary' | 'text'

export interface QrParsedField {
  label: string
  value: string
  copyable?: boolean
  secret?: boolean
}

export interface QrParsedContent {
  kind: QrParsedKind
  label: string
  raw: string
  href?: string
  fields?: QrParsedField[]
}

export interface QrDecodeResult {
  raw: string
  binaryData: Uint8Array
  isBinary: boolean
  decodedBinaryText: string | null
  location: QrDecodeLocation
  width: number
  height: number
  parsed: QrParsedContent
}

const BINARY_TEXT_MAGIC = [0xdb, 0x80, 0x00, 0x01] as const

export function encodeBinaryText(text: string): Uint8Array {
  if (!text) return new Uint8Array(0)
  const utf8 = new TextEncoder().encode(text)
  const out = new Uint8Array(BINARY_TEXT_MAGIC.length + utf8.length)
  for (let i = 0; i < BINARY_TEXT_MAGIC.length; i++) {
    out[i] = BINARY_TEXT_MAGIC[i]
  }
  for (let i = 0; i < utf8.length; i++) {
    out[BINARY_TEXT_MAGIC.length + i] = utf8[i] ^ 0xff
  }
  return out
}

export function decodeBinaryText(bytes: Uint8Array): string | null {
  if (bytes.length <= BINARY_TEXT_MAGIC.length) return null
  for (let i = 0; i < BINARY_TEXT_MAGIC.length; i++) {
    if (bytes[i] !== BINARY_TEXT_MAGIC[i]) return null
  }
  const payload = new Uint8Array(bytes.length - BINARY_TEXT_MAGIC.length)
  for (let i = 0; i < payload.length; i++) {
    payload[i] = bytes[BINARY_TEXT_MAGIC.length + i] ^ 0xff
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(payload)
  } catch {
    return null
  }
}

export function parseHexToBytes(input: string): { bytes: Uint8Array; error?: string } {
  const cleaned = input
    .replace(/0x/gi, '')
    .replace(/[\s,:\-_]+/g, '')
  if (!cleaned) return { bytes: new Uint8Array(0) }
  if (!/^[0-9a-fA-F]+$/.test(cleaned)) {
    return { bytes: new Uint8Array(0), error: '包含非十六进制字符（仅支持 0-9、A-F 及空格/分隔符）' }
  }
  if (cleaned.length % 2 !== 0) {
    return { bytes: new Uint8Array(0), error: '十六进制字符数量需为偶数（每 2 位表示 1 字节）' }
  }
  const bytes = new Uint8Array(cleaned.length / 2)
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(cleaned.slice(i * 2, i * 2 + 2), 16)
  }
  return { bytes }
}

export function parseBase64ToBytes(input: string): { bytes: Uint8Array; error?: string } {
  const cleaned = input.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/')
  if (!cleaned) return { bytes: new Uint8Array(0) }
  const padded = cleaned.length % 4 === 0 ? cleaned : cleaned + '='.repeat(4 - (cleaned.length % 4))
  try {
    const bin = atob(padded)
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    return { bytes }
  } catch {
    return { bytes: new Uint8Array(0), error: '无效的 Base64 编码字符串' }
  }
}

export function bytesToHex(bytes: Uint8Array, spaced = true): string {
  const parts: string[] = []
  for (let i = 0; i < bytes.length; i++) {
    parts.push(bytes[i].toString(16).padStart(2, '0').toUpperCase())
  }
  return parts.join(spaced ? ' ' : '')
}

export function bytesToBase64(bytes: Uint8Array): string {
  let bin = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(bin)
}

export function formatHexDump(bytes: Uint8Array, bytesPerLine = 16): string {
  const lines: string[] = []
  for (let offset = 0; offset < bytes.length; offset += bytesPerLine) {
    const slice = bytes.subarray(offset, offset + bytesPerLine)
    const addr = offset.toString(16).padStart(4, '0').toUpperCase()
    const hexParts: string[] = []
    let ascii = ''
    for (let i = 0; i < bytesPerLine; i++) {
      if (i < slice.length) {
        const b = slice[i]
        hexParts.push(b.toString(16).padStart(2, '0').toUpperCase())
        ascii += b >= 0x20 && b <= 0x7e ? String.fromCharCode(b) : '.'
      } else {
        hexParts.push('  ')
      }
    }
    const leftHex = hexParts.slice(0, 8).join(' ')
    const rightHex = hexParts.slice(8).join(' ')
    lines.push(`${addr}  ${leftHex}  ${rightHex}  |${ascii}|`)
  }
  return lines.join('\n')
}

export function isBinaryBytes(bytes: Uint8Array, decodedText: string): boolean {
  if (!bytes.length) return false
  if (!decodedText) return true
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return true
  }
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i]
    if (b === 0x00 || b === 0x7f || (b < 0x20 && b !== 0x09 && b !== 0x0a && b !== 0x0d)) {
      return true
    }
  }
  return false
}

function escapeWifi(str: string): string {
  return str.replace(/([\\;,:"])/g, '\\$1')
}

function unescapeWifi(str: string): string {
  return str.replace(/\\([\\;,:"])/g, '$1')
}

export function buildWifiString(p: WifiPayload): string {
  const ssid = p.ssid.trim()
  if (!ssid) return ''
  const parts = [`T:${p.encryption}`, `S:${escapeWifi(ssid)}`]
  if (p.encryption !== 'nopass' && p.password) {
    parts.push(`P:${escapeWifi(p.password)}`)
  }
  if (p.hidden) {
    parts.push('H:true')
  }
  return `WIFI:${parts.join(';')};;`
}

export function buildVcardString(p: VcardPayload): string {
  const lines = ['BEGIN:VCARD', 'VERSION:3.0']
  if (p.name.trim()) {
    lines.push(`FN:${p.name.trim()}`)
    lines.push(`N:${p.name.trim()};;;;`)
  }
  if (p.org.trim()) lines.push(`ORG:${p.org.trim()}`)
  if (p.title.trim()) lines.push(`TITLE:${p.title.trim()}`)
  if (p.phone.trim()) lines.push(`TEL;TYPE=CELL:${p.phone.trim()}`)
  if (p.email.trim()) lines.push(`EMAIL:${p.email.trim()}`)
  if (p.url.trim()) lines.push(`URL:${p.url.trim()}`)
  lines.push('END:VCARD')
  return lines.length > 3 ? lines.join('\n') : ''
}

export function buildContactString(p: ContactPayload): string {
  const target = p.target.trim()
  if (!target) return ''
  if (p.kind === 'tel') return `tel:${target}`
  if (p.kind === 'sms') {
    return p.body.trim() ? `smsto:${target}:${p.body.trim()}` : `smsto:${target}`
  }
  const params = new URLSearchParams()
  if (p.subject.trim()) params.set('subject', p.subject.trim())
  if (p.body.trim()) params.set('body', p.body.trim())
  const qs = params.toString()
  return qs ? `mailto:${target}?${qs}` : `mailto:${target}`
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('图片加载失败'))
    img.src = src
  })
}

function traceRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.arcTo(x + w, y, x + w, y + h, radius)
  ctx.arcTo(x + w, y + h, x, y + h, radius)
  ctx.arcTo(x, y + h, x, y, radius)
  ctx.arcTo(x, y, x + w, y, radius)
  ctx.closePath()
}

function buildQrInput(opts: QrRenderOptions): string | QRCode.QRCodeSegment[] | null {
  if (opts.binaryData && opts.binaryData.length > 0) {
    return [{ data: new Uint8ClampedArray(opts.binaryData), mode: 'byte' }]
  }
  if (opts.text) return opts.text
  return null
}

export async function renderQrToCanvas(
  canvas: HTMLCanvasElement,
  opts: QrRenderOptions,
): Promise<void> {
  const input = buildQrInput(opts)
  if (!input) {
    const ctx = canvas.getContext('2d')
    canvas.width = opts.size
    canvas.height = opts.size
    canvas.style.width = ''
    canvas.style.height = ''
    ctx?.clearRect(0, 0, opts.size, opts.size)
    return
  }

  await QRCode.toCanvas(canvas, input, {
    width: opts.size,
    margin: opts.margin,
    errorCorrectionLevel: opts.errorCorrectionLevel,
    color: {
      dark: opts.fgColor,
      light: opts.transparentBg ? '#00000000' : opts.bgColor,
    },
  })
  // qrcode.toCanvas 会写入内联 style.width/height（如 512px），清除以避免在响应式容器中出现纵横比拉伸
  canvas.style.width = ''
  canvas.style.height = ''

  if (opts.logoDataUrl) {
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const img = await loadImage(opts.logoDataUrl)
    const ratio = Math.min(0.24, Math.max(0.12, opts.logoRatio))
    const boxSize = Math.round(canvas.width * ratio)
    const pad = Math.max(4, Math.round(boxSize * 0.12))
    const total = boxSize + pad * 2
    const x = Math.round((canvas.width - total) / 2)
    const y = Math.round((canvas.height - total) / 2)
    const radius = Math.round(total * 0.18)

    ctx.save()
    traceRoundedRect(ctx, x, y, total, total, radius)
    ctx.fillStyle = opts.transparentBg ? '#ffffff' : opts.bgColor
    ctx.fill()
    ctx.lineWidth = Math.max(1, Math.round(canvas.width * 0.004))
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.08)'
    ctx.stroke()

    const innerRadius = Math.max(2, Math.round(boxSize * 0.14))
    traceRoundedRect(ctx, x + pad, y + pad, boxSize, boxSize, innerRadius)
    ctx.clip()

    // Cover-fit image inside square logo box
    const scale = Math.max(boxSize / img.naturalWidth, boxSize / img.naturalHeight)
    const drawW = img.naturalWidth * scale
    const drawH = img.naturalHeight * scale
    const drawX = x + pad + (boxSize - drawW) / 2
    const drawY = y + pad + (boxSize - drawH) / 2
    ctx.drawImage(img, drawX, drawY, drawW, drawH)
    ctx.restore()
  }
}

export async function generateQrSvg(opts: QrRenderOptions): Promise<string> {
  const input = buildQrInput(opts)
  if (!input) return ''
  let svg = await QRCode.toString(input, {
    type: 'svg',
    width: opts.size,
    margin: opts.margin,
    errorCorrectionLevel: opts.errorCorrectionLevel,
    color: {
      dark: opts.fgColor,
      light: opts.transparentBg ? '#00000000' : opts.bgColor,
    },
  })

  if (opts.logoDataUrl) {
    const viewBoxMatch = svg.match(/viewBox="0 0 (\d+(?:\.\d+)?) (\d+(?:\.\d+)?)"/)
    const vbSize = viewBoxMatch ? Number(viewBoxMatch[1]) : opts.size
    const ratio = Math.min(0.24, Math.max(0.12, opts.logoRatio))
    const boxSize = vbSize * ratio
    const pad = boxSize * 0.12
    const total = boxSize + pad * 2
    const x = (vbSize - total) / 2
    const y = (vbSize - total) / 2
    const rx = total * 0.18
    const innerRx = boxSize * 0.14
    const bgFill = opts.transparentBg ? '#ffffff' : opts.bgColor
    const logoOverlay = [
      `<defs><clipPath id="qr-logo-clip"><rect x="${(x + pad).toFixed(2)}" y="${(y + pad).toFixed(2)}" width="${boxSize.toFixed(2)}" height="${boxSize.toFixed(2)}" rx="${innerRx.toFixed(2)}" /></clipPath></defs>`,
      `<rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${total.toFixed(2)}" height="${total.toFixed(2)}" rx="${rx.toFixed(2)}" fill="${bgFill}" stroke="rgba(0,0,0,0.08)" stroke-width="${(vbSize * 0.004).toFixed(2)}" />`,
      `<image href="${opts.logoDataUrl}" x="${(x + pad).toFixed(2)}" y="${(y + pad).toFixed(2)}" width="${boxSize.toFixed(2)}" height="${boxSize.toFixed(2)}" preserveAspectRatio="xMidYMid slice" clip-path="url(#qr-logo-clip)" />`,
    ].join('')
    svg = svg.replace('</svg>', `${logoOverlay}</svg>`)
  }

  return svg
}

export function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob)
      else reject(new Error('导出 PNG 失败'))
    }, 'image/png')
  })
}

function buildDecodeResult(
  data: string,
  binaryArray: number[],
  location: QrDecodeLocation,
  width: number,
  height: number,
): QrDecodeResult {
  const binaryData = new Uint8Array(binaryArray)
  const decodedBinaryText = decodeBinaryText(binaryData)
  const isBinary = decodedBinaryText !== null || isBinaryBytes(binaryData, data)
  const parsed: QrParsedContent =
    decodedBinaryText !== null
      ? {
          kind: 'binary',
          label: '二进制文本 (Byte)',
          raw: decodedBinaryText,
        }
      : isBinary
        ? {
            kind: 'binary',
            label: '原始二进制 (Byte)',
            raw: data,
          }
        : parseQrContent(data)
  return {
    raw: decodedBinaryText ?? data,
    binaryData,
    isBinary,
    decodedBinaryText,
    location,
    width,
    height,
    parsed,
  }
}

export function decodeFrameData(imageData: ImageData): QrDecodeResult | null {
  const code = jsQR(imageData.data, imageData.width, imageData.height, {
    inversionAttempts: 'attemptBoth',
  })
  if (!code) return null
  return buildDecodeResult(
    code.data,
    code.binaryData,
    {
      topLeftCorner: code.location.topLeftCorner,
      topRightCorner: code.location.topRightCorner,
      bottomRightCorner: code.location.bottomRightCorner,
      bottomLeftCorner: code.location.bottomLeftCorner,
    },
    imageData.width,
    imageData.height,
  )
}

export function decodeImageElement(img: HTMLImageElement): QrDecodeResult | null {
  const natW = img.naturalWidth
  const natH = img.naturalHeight
  if (!natW || !natH) return null

  const maxDim = Math.max(natW, natH)
  const targetDims = [Math.min(maxDim, 1600), 960, 560].filter(
    (d, i, arr) => d > 0 && d <= maxDim && arr.indexOf(d) === i,
  )
  if (!targetDims.length) targetDims.push(maxDim)

  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null

  for (const dim of targetDims) {
    const scale = dim / maxDim
    const w = Math.max(1, Math.round(natW * scale))
    const h = Math.max(1, Math.round(natH * scale))
    canvas.width = w
    canvas.height = h
    ctx.clearRect(0, 0, w, h)
    ctx.drawImage(img, 0, 0, w, h)
    const data = ctx.getImageData(0, 0, w, h)
    const found = jsQR(data.data, w, h, { inversionAttempts: 'attemptBoth' })
    if (found) {
      const invScale = 1 / scale
      const mapPt = (pt: QrDecodePoint): QrDecodePoint => ({
        x: pt.x * invScale,
        y: pt.y * invScale,
      })
      return buildDecodeResult(
        found.data,
        found.binaryData,
        {
          topLeftCorner: mapPt(found.location.topLeftCorner),
          topRightCorner: mapPt(found.location.topRightCorner),
          bottomRightCorner: mapPt(found.location.bottomRightCorner),
          bottomLeftCorner: mapPt(found.location.bottomLeftCorner),
        },
        natW,
        natH,
      )
    }
  }
  return null
}

export async function decodeImageBlob(
  blob: Blob,
): Promise<{ result: QrDecodeResult | null; image: HTMLImageElement; objectUrl: string }> {
  const objectUrl = URL.createObjectURL(blob)
  try {
    const image = await loadImage(objectUrl)
    const result = decodeImageElement(image)
    return { result, image, objectUrl }
  } catch (err) {
    URL.revokeObjectURL(objectUrl)
    throw err
  }
}

export function drawDecodeOverlay(
  canvas: HTMLCanvasElement,
  img: HTMLImageElement,
  location: QrDecodeLocation | null,
) {
  const maxW = 720
  const scale = Math.min(1, maxW / img.naturalWidth)
  const w = Math.max(1, Math.round(img.naturalWidth * scale))
  const h = Math.max(1, Math.round(img.naturalHeight * scale))
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.clearRect(0, 0, w, h)
  ctx.drawImage(img, 0, 0, w, h)

  if (!location) return
  const pts = [
    location.topLeftCorner,
    location.topRightCorner,
    location.bottomRightCorner,
    location.bottomLeftCorner,
  ].map((p) => ({ x: p.x * scale, y: p.y * scale }))

  ctx.save()
  ctx.beginPath()
  ctx.moveTo(pts[0].x, pts[0].y)
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y)
  ctx.closePath()
  ctx.fillStyle = 'rgba(16, 185, 129, 0.16)'
  ctx.fill()
  ctx.lineWidth = Math.max(2.5, Math.round(w * 0.006))
  ctx.strokeStyle = '#10b981'
  ctx.stroke()

  for (const pt of pts) {
    ctx.beginPath()
    ctx.arc(pt.x, pt.y, Math.max(4, w * 0.009), 0, Math.PI * 2)
    ctx.fillStyle = '#10b981'
    ctx.fill()
    ctx.lineWidth = 2
    ctx.strokeStyle = '#ffffff'
    ctx.stroke()
  }
  ctx.restore()
}

export function parseQrContent(raw: string): QrParsedContent {
  const trimmed = raw.trim()

  // Wi-Fi QR
  if (/^WIFI:/i.test(trimmed)) {
    const body = trimmed.slice(5)
    const fields: QrParsedField[] = []
    const getTag = (tag: string): string => {
      const m = body.match(new RegExp(`(?:^|(?<!\\\\);)${tag}:((?:\\\\.|[^;])*)`, 'i'))
      return m ? unescapeWifi(m[1]) : ''
    }
    const ssid = getTag('S')
    const pwd = getTag('P')
    const enc = getTag('T') || 'nopass'
    const hidden = getTag('H')
    if (ssid) fields.push({ label: '网络名称 (SSID)', value: ssid, copyable: true })
    if (pwd) fields.push({ label: '密码', value: pwd, copyable: true, secret: true })
    fields.push({ label: '加密方式', value: enc === 'nopass' ? '开放网络 (无密码)' : enc })
    if (hidden) fields.push({ label: '隐藏网络', value: hidden === 'true' ? '是' : '否' })
    return { kind: 'wifi', label: 'Wi-Fi 配网', raw, fields }
  }

  // OTP / 2FA URI
  if (/^otpauth:\/\//i.test(trimmed)) {
    try {
      const u = new URL(trimmed)
      const label = decodeURIComponent(u.pathname.replace(/^\/+/, ''))
      const fields: QrParsedField[] = [
        { label: '类型', value: u.hostname.toUpperCase() },
        { label: '账号标签', value: label, copyable: true },
      ]
      const issuer = u.searchParams.get('issuer')
      const secret = u.searchParams.get('secret')
      const digits = u.searchParams.get('digits')
      const period = u.searchParams.get('period')
      if (issuer) fields.push({ label: '签发方', value: issuer, copyable: true })
      if (secret) fields.push({ label: '密钥 (Secret)', value: secret, copyable: true, secret: true })
      if (digits) fields.push({ label: '位数', value: digits })
      if (period) fields.push({ label: '刷新周期', value: `${period}s` })
      return { kind: 'otp', label: '2FA / OTP 令牌', raw, fields }
    } catch {
      // fall through
    }
  }

  // vCard
  if (/^BEGIN:VCARD/i.test(trimmed)) {
    const fields: QrParsedField[] = []
    const lines = trimmed.split(/\r?\n/)
    const pick = (prefix: string) => {
      const line = lines.find((l) => new RegExp(`^${prefix}(?:;[^:]*)?:`, 'i').test(l))
      return line ? line.slice(line.indexOf(':') + 1).trim() : ''
    }
    const fn = pick('FN')
    const org = pick('ORG')
    const title = pick('TITLE')
    const tel = pick('TEL')
    const email = pick('EMAIL')
    const url = pick('URL')
    if (fn) fields.push({ label: '姓名', value: fn, copyable: true })
    if (org) fields.push({ label: '公司 / 组织', value: org, copyable: true })
    if (title) fields.push({ label: '职位', value: title })
    if (tel) fields.push({ label: '电话', value: tel, copyable: true })
    if (email) fields.push({ label: '邮箱', value: email, copyable: true })
    if (url) fields.push({ label: '网址', value: url, copyable: true })
    return { kind: 'vcard', label: '电子名片 vCard', raw, fields }
  }

  // URL
  if (/^https?:\/\/\S+$/i.test(trimmed)) {
    try {
      const u = new URL(trimmed)
      const fields: QrParsedField[] = [
        { label: '域名', value: u.host, copyable: true },
        { label: '路径', value: u.pathname + (u.search || ''), copyable: true },
      ]
      return { kind: 'url', label: '网页链接', raw, href: trimmed, fields }
    } catch {
      // fall through
    }
  }

  // Email
  if (/^mailto:/i.test(trimmed)) {
    const addr = trimmed.slice(7).split('?')[0]
    return {
      kind: 'email',
      label: '电子邮箱',
      raw,
      href: trimmed,
      fields: [{ label: '收件人', value: addr, copyable: true }],
    }
  }

  // Phone
  if (/^tel:/i.test(trimmed)) {
    const phone = trimmed.slice(4)
    return {
      kind: 'phone',
      label: '电话号码',
      raw,
      href: trimmed,
      fields: [{ label: '号码', value: phone, copyable: true }],
    }
  }

  // JSON
  if (
    (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
    (trimmed.startsWith('[') && trimmed.endsWith(']'))
  ) {
    try {
      JSON.parse(trimmed)
      return { kind: 'json', label: 'JSON 数据', raw }
    } catch {
      // not valid JSON
    }
  }

  return { kind: 'text', label: '纯文本', raw }
}
