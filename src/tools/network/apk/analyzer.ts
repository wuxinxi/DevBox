import { md5Bytes } from '@/core/crypto/md5'
import { inspectApkSigningBlock, type SigningSchemeReport } from './apkSigBlock'
import { parseArsc, resolveResourceRef, type ResourceTable } from './arsc'
import { openZip, type ZipArchive, type ZipEntry } from './zipReader'

export interface ComponentItem {
  name: string
  fullName: string
  exported: 'true' | 'false' | 'unspecified'
}

export interface ActivityInfo extends ComponentItem {
  isLauncher: boolean
  launchMode: string
  schemes: string[]
}

export interface DeepLinkItem {
  uri: string
  scheme: string
  host: string
  path: string
  activity: string
}

export interface MetaDataItem {
  name: string
  value: string
}

export interface DetectedSdk {
  name: string
  category: '跨端框架' | '支付社交' | '推送统计' | '地图定位' | '广告变现' | '加固安全'
  evidence: string
}

export interface ManifestSummary {
  packageName: string
  versionName: string
  versionCode: string
  minSdk: string
  targetSdk: string
  compileSdk: string
  applicationName: string
  applicationLabel: string
  applicationIcon: string
  debuggable: boolean
  allowBackup: boolean | null
  usesCleartextTraffic: boolean | null
  permissions: string[]
  activities: ActivityInfo[]
  services: ComponentItem[]
  receivers: ComponentItem[]
  providers: ComponentItem[]
  deepLinks: DeepLinkItem[]
  metaData: MetaDataItem[]
}

export interface AuditItem {
  level: 'pass' | 'warn' | 'danger'
  title: string
  detail: string
}

export interface DexSummary {
  name: string
  version: string
  size: number
  strings: number
  types: number
  fields: number
  methods: number
  classes: number
}

export interface CertInfo {
  file: string
  md5: string
  sha1: string
  sha256: string
}

export interface SizeCategory {
  id: string
  label: string
  compressed: number
  uncompressed: number
  count: number
  color: string
}

export interface ApkReport {
  fileName: string
  fileSize: number
  totalEntries: number
  appName: string
  appIconPath: string
  manifestXml: string
  manifest: ManifestSummary
  resTable: ResourceTable | null
  signing: SigningSchemeReport
  audits: AuditItem[]
  sdks: DetectedSdk[]
  dexList: DexSummary[]
  certs: CertInfo[]
  abis: { name: string; size: number; count: number }[]
  categories: SizeCategory[]
  largestFiles: ZipEntry[]
  archive: ZipArchive
}

const utf8Dec = new TextDecoder('utf-8')
const utf16Dec = new TextDecoder('utf-16le')

const RES_STRING_POOL_TYPE = 0x0001
const RES_XML_TYPE = 0x0003
const RES_XML_START_NAMESPACE_TYPE = 0x0100
const RES_XML_END_NAMESPACE_TYPE = 0x0101
const RES_XML_START_ELEMENT_TYPE = 0x0102
const RES_XML_END_ELEMENT_TYPE = 0x0103
const RES_XML_CDATA_TYPE = 0x0104
const RES_XML_RESOURCE_MAP_TYPE = 0x0180

const UTF8_FLAG = 1 << 8

const DIM_UNITS = ['px', 'dp', 'sp', 'pt', 'in', 'mm']
const FRAC_UNITS = ['%', '%p']

// Standard android.R.attr resource IDs used by AAPT2 when attribute names are stripped from the string pool
const ANDROID_ATTR_MAP: Record<number, string> = {
  0x01010000: 'theme',
  0x01010001: 'label',
  0x01010002: 'icon',
  0x01010003: 'name',
  0x01010006: 'permission',
  0x0101000e: 'enabled',
  0x0101000f: 'debuggable',
  0x01010010: 'exported',
  0x01010011: 'process',
  0x01010012: 'taskAffinity',
  0x01010018: 'authorities',
  0x0101001d: 'launchMode',
  0x0101001e: 'screenOrientation',
  0x0101001f: 'configChanges',
  0x01010024: 'value',
  0x01010025: 'resource',
  0x01010026: 'mimeType',
  0x01010027: 'scheme',
  0x01010028: 'host',
  0x01010029: 'port',
  0x0101002a: 'path',
  0x0101002b: 'pathPrefix',
  0x0101002c: 'pathPattern',
  0x01010121: 'tint',
  0x01010155: 'height',
  0x01010159: 'width',
  0x0101019a: 'shape',
  0x0101019d: 'startColor',
  0x0101019e: 'endColor',
  0x0101019f: 'angle',
  0x010101a0: 'type',
  0x010101a1: 'centerX',
  0x010101a2: 'centerY',
  0x010101a3: 'gradientRadius',
  0x010101a5: 'color',
  0x010101a8: 'radius',
  0x010101a9: 'topLeftRadius',
  0x010101aa: 'topRightRadius',
  0x010101ab: 'bottomLeftRadius',
  0x010101ac: 'bottomRightRadius',
  0x0101020b: 'centerColor',
  0x0101020c: 'minSdkVersion',
  0x0101021b: 'versionCode',
  0x0101021c: 'versionName',
  0x01010270: 'targetSdkVersion',
  0x01010271: 'maxSdkVersion',
  0x01010280: 'allowBackup',
  0x0101031f: 'alpha',
  0x01010320: 'pivotX',
  0x01010321: 'pivotY',
  0x01010322: 'translateX',
  0x01010323: 'translateY',
  0x01010326: 'rotation',
  0x01010327: 'scaleX',
  0x01010328: 'scaleY',
  0x01010402: 'viewportWidth',
  0x01010403: 'viewportHeight',
  0x01010404: 'fillColor',
  0x01010405: 'pathData',
  0x01010406: 'strokeColor',
  0x01010407: 'strokeWidth',
  0x01010408: 'trimPathStart',
  0x01010409: 'trimPathEnd',
  0x0101040a: 'trimPathOffset',
  0x0101040b: 'strokeLineCap',
  0x0101040c: 'strokeLineJoin',
  0x0101040d: 'strokeMiterLimit',
  0x01010457: 'translateX',
  0x01010458: 'translateY',
  0x010104ca: 'fillAlpha',
  0x010104cb: 'strokeAlpha',
  0x010104ec: 'usesCleartextTraffic',
  0x0101051e: 'fillType',
  0x0101052c: 'roundIcon',
  0x01010572: 'compileSdkVersion',
  0x01010573: 'compileSdkVersionCodename',
}

function sanitizeXmlName(name: string, fallback: string): string {
  const clean = name.replace(/[^A-Za-z0-9_.-]/g, '')
  if (!clean || /^[^A-Za-z_]/.test(clean)) return fallback
  return clean
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function readUtf8Length(bytes: Uint8Array, pos: number): [number, number] {
  const b0 = bytes[pos]!
  if ((b0 & 0x80) === 0) return [b0, pos + 1]
  return [((b0 & 0x7f) << 8) | bytes[pos + 1]!, pos + 2]
}

function readUtf16Length(view: DataView, pos: number): [number, number] {
  const u0 = view.getUint16(pos, true)
  if ((u0 & 0x8000) === 0) return [u0, pos + 2]
  return [((u0 & 0x7fff) << 16) | view.getUint16(pos + 2, true), pos + 4]
}

function parseStringPool(bytes: Uint8Array, view: DataView, chunkStart: number): string[] {
  const stringCount = view.getUint32(chunkStart + 8, true)
  const flags = view.getUint32(chunkStart + 16, true)
  const stringsStart = view.getUint32(chunkStart + 20, true)
  const isUtf8 = (flags & UTF8_FLAG) !== 0
  const offsetsBase = chunkStart + 28
  const dataBase = chunkStart + stringsStart

  const result: string[] = new Array(stringCount)
  for (let i = 0; i < stringCount; i++) {
    const relOff = view.getUint32(offsetsBase + i * 4, true)
    const pos = dataBase + relOff
    if (isUtf8) {
      const [, p1] = readUtf8Length(bytes, pos) // char len
      const [byteLen, p2] = readUtf8Length(bytes, p1)
      result[i] = utf8Dec.decode(bytes.subarray(p2, p2 + byteLen))
    } else {
      const [charLen, p1] = readUtf16Length(view, pos)
      result[i] = utf16Dec.decode(bytes.subarray(p1, p1 + charLen * 2))
    }
  }
  return result
}

function complexToFloat(complex: number): number {
  const mantissa = (complex & 0xffffff00) / 256
  const radix = (complex >> 4) & 0x3
  const shifts = [0, 7, 15, 23]
  return mantissa / 2 ** shifts[radix]!
}

function formatTypedValue(type: number, data: number, strings: string[]): string {
  switch (type) {
    case 0x00:
      return ''
    case 0x01: // TYPE_REFERENCE
      return data === 0 ? '@null' : `@0x${(data >>> 0).toString(16).padStart(8, '0')}`
    case 0x02: // TYPE_ATTRIBUTE
      return `?0x${(data >>> 0).toString(16).padStart(8, '0')}`
    case 0x03: // TYPE_STRING
      return strings[data] ?? ''
    case 0x04: {
      // TYPE_FLOAT
      const buf = new ArrayBuffer(4)
      const dv = new DataView(buf)
      dv.setUint32(0, data, true)
      return Number(dv.getFloat32(0, true).toFixed(4)).toString()
    }
    case 0x05: {
      // TYPE_DIMENSION
      const unit = DIM_UNITS[data & 0xf] ?? ''
      return `${Number(complexToFloat(data).toFixed(2))}${unit}`
    }
    case 0x06: {
      // TYPE_FRACTION
      const unit = FRAC_UNITS[data & 0xf] ?? '%'
      return `${Number((complexToFloat(data) * 100).toFixed(2))}${unit}`
    }
    case 0x10: // TYPE_INT_DEC
      return String(data | 0)
    case 0x11: // TYPE_INT_HEX
      return `0x${(data >>> 0).toString(16)}`
    case 0x12: // TYPE_INT_BOOLEAN
      return data !== 0 ? 'true' : 'false'
    case 0x1c: // ARGB8
    case 0x1d: // RGB8
    case 0x1e: // ARGB4
    case 0x1f: // RGB4
      return `#${(data >>> 0).toString(16).padStart(8, '0').toUpperCase()}`
    default:
      return `0x${(data >>> 0).toString(16)}`
  }
}

const LAUNCH_MODES: Record<string, string> = {
  '0': 'standard',
  '1': 'singleTop',
  '2': 'singleTask',
  '3': 'singleInstance',
  '4': 'singleInstancePerTask',
}

function resolveClassName(raw: string, pkg: string): string {
  if (!raw) return ''
  if (raw.startsWith('.')) return pkg ? `${pkg}${raw}` : raw
  if (!raw.includes('.') && pkg) return `${pkg}.${raw}`
  return raw
}

export function decodeAxml(bytes: Uint8Array): { xml: string; summary: ManifestSummary } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const summary: ManifestSummary = {
    packageName: '',
    versionName: '',
    versionCode: '',
    minSdk: '',
    targetSdk: '',
    compileSdk: '',
    applicationName: '',
    applicationLabel: '',
    applicationIcon: '',
    debuggable: false,
    allowBackup: null,
    usesCleartextTraffic: null,
    permissions: [],
    activities: [],
    services: [],
    receivers: [],
    providers: [],
    deepLinks: [],
    metaData: [],
  }

  if (bytes.byteLength < 8 || view.getUint16(0, true) !== RES_XML_TYPE) {
    // Fallback if manifest is already plain text XML
    const plain = utf8Dec.decode(bytes)
    return { xml: plain, summary }
  }

  let strings: string[] = []
  let resIds: number[] = []
  const nsMap = new Map<string, string>() // uri -> prefix
  const pendingNs: [string, string][] = []
  const lines: string[] = ['<?xml version="1.0" encoding="utf-8"?>']
  let depth = 0

  // Context trackers for nested manifest tags
  let currentActivity: ActivityInfo | null = null
  let inIntentFilter = false
  let filterHasMain = false
  let filterHasLauncher = false
  let filterSchemes: string[] = []
  let filterHosts: string[] = []
  let filterPaths: string[] = []
  const tagStack: string[] = []

  let ptr = view.getUint16(2, true) // headerSize of RES_XML_TYPE (usually 8)
  const totalLen = Math.min(bytes.byteLength, view.getUint32(4, true))

  while (ptr + 8 <= totalLen) {
    const chunkType = view.getUint16(ptr, true)
    const headerSize = view.getUint16(ptr + 2, true)
    const chunkSize = view.getUint32(ptr + 4, true)
    if (chunkSize < 8 || ptr + chunkSize > totalLen) break

    if (chunkType === RES_STRING_POOL_TYPE) {
      strings = parseStringPool(bytes, view, ptr)
    } else if (chunkType === RES_XML_RESOURCE_MAP_TYPE) {
      const count = Math.floor((chunkSize - headerSize) / 4)
      resIds = new Array(count)
      for (let i = 0; i < count; i++) {
        resIds[i] = view.getUint32(ptr + headerSize + i * 4, true)
      }
    } else if (chunkType === RES_XML_START_NAMESPACE_TYPE) {
      const ext = ptr + headerSize
      const prefixIdx = view.getInt32(ext, true)
      const uriIdx = view.getInt32(ext + 4, true)
      const rawPrefix = prefixIdx >= 0 ? (strings[prefixIdx] ?? '') : ''
      const uri = uriIdx >= 0 ? (strings[uriIdx] ?? '') : ''
      if (uri) {
        const prefix =
          rawPrefix || (uri === 'http://schemas.android.com/apk/res/android' ? 'android' : `ns${nsMap.size}`)
        nsMap.set(uri, prefix)
        pendingNs.push([prefix, uri])
      }
    } else if (chunkType === RES_XML_END_NAMESPACE_TYPE) {
      // Namespace closed
    } else if (chunkType === RES_XML_START_ELEMENT_TYPE) {
      const ext = ptr + headerSize
      const nsIdx = view.getInt32(ext, true)
      const nameIdx = view.getInt32(ext + 4, true)
      const attrStart = view.getUint16(ext + 8, true)
      const attrSize = view.getUint16(ext + 10, true) || 20
      const attrCount = view.getUint16(ext + 12, true)

      const elemNs = nsIdx >= 0 ? nsMap.get(strings[nsIdx] ?? '') : ''
      const tagName = sanitizeXmlName(strings[nameIdx] ?? '', 'item')
      const fullTag = elemNs ? `${elemNs}:${tagName}` : tagName

      const attrPairs: string[] = []
      const emittedAttrNames = new Set<string>()
      if (pendingNs.length) {
        for (const [pfx, uri] of pendingNs) {
          const nsAttr = pfx ? `xmlns:${sanitizeXmlName(pfx, 'ns')}` : 'xmlns'
          if (!emittedAttrNames.has(nsAttr)) {
            emittedAttrNames.add(nsAttr)
            attrPairs.push(`${nsAttr}="${escapeXml(uri)}"`)
          }
        }
        pendingNs.length = 0
      }

      const attrsMap: Record<string, string> = {}
      const attrsBase = ext + attrStart
      for (let i = 0; i < attrCount; i++) {
        const aOff = attrsBase + i * attrSize
        if (aOff + 20 > ptr + chunkSize) break
        const aNsIdx = view.getInt32(aOff, true)
        const aNameIdx = view.getInt32(aOff + 4, true)
        const aRawIdx = view.getInt32(aOff + 8, true)
        const valType = view.getUint8(aOff + 15)
        const valData = view.getInt32(aOff + 16, true)

        const rawAttrName = aNameIdx >= 0 ? (strings[aNameIdx] ?? '') : ''
        const mappedResId = aNameIdx >= 0 && aNameIdx < resIds.length ? resIds[aNameIdx] : undefined
        const resolvedName =
          rawAttrName ||
          (mappedResId !== undefined ? ANDROID_ATTR_MAP[mappedResId] : undefined) ||
          (mappedResId !== undefined ? `attr_${(mappedResId >>> 0).toString(16)}` : `attr_${i}`)
        const aName = sanitizeXmlName(resolvedName, `attr_${i}`)

        const aNsUri = aNsIdx >= 0 ? (strings[aNsIdx] ?? '') : ''
        let aNs = aNsUri ? (nsMap.get(aNsUri) ?? '') : ''
        if (!aNs && aNsUri === 'http://schemas.android.com/apk/res/android') {
          aNs = 'android'
          if (!emittedAttrNames.has('xmlns:android')) {
            emittedAttrNames.add('xmlns:android')
            attrPairs.push('xmlns:android="http://schemas.android.com/apk/res/android"')
          }
        }
        const fullAttr = aNs ? `${aNs}:${aName}` : aName
        const value = aRawIdx >= 0 ? (strings[aRawIdx] ?? '') : formatTypedValue(valType, valData, strings)

        attrsMap[aName] = value
        if (!emittedAttrNames.has(fullAttr)) {
          emittedAttrNames.add(fullAttr)
          attrPairs.push(`${fullAttr}="${escapeXml(value)}"`)
        }
      }

      // Extract structured metadata
      const parentTag = tagStack[tagStack.length - 1] ?? ''
      tagStack.push(tagName)

      if (tagName === 'manifest') {
        summary.packageName = attrsMap.package ?? ''
        summary.versionName = attrsMap.versionName ?? ''
        summary.versionCode = attrsMap.versionCode ?? ''
        summary.compileSdk = attrsMap.compileSdkVersion ?? ''
      } else if (tagName === 'uses-sdk') {
        summary.minSdk = attrsMap.minSdkVersion ?? ''
        summary.targetSdk = attrsMap.targetSdkVersion ?? ''
      } else if (tagName === 'uses-permission' || tagName === 'uses-permission-sdk-23') {
        if (attrsMap.name && !summary.permissions.includes(attrsMap.name)) {
          summary.permissions.push(attrsMap.name)
        }
      } else if (tagName === 'application') {
        summary.applicationName = resolveClassName(attrsMap.name ?? '', summary.packageName)
        summary.applicationLabel = attrsMap.label ?? ''
        summary.applicationIcon = attrsMap.icon || attrsMap.roundIcon || ''
        summary.debuggable = attrsMap.debuggable === 'true'
        if (attrsMap.allowBackup === 'true') summary.allowBackup = true
        else if (attrsMap.allowBackup === 'false') summary.allowBackup = false
        if (attrsMap.usesCleartextTraffic === 'true') summary.usesCleartextTraffic = true
        else if (attrsMap.usesCleartextTraffic === 'false') summary.usesCleartextTraffic = false
      } else if (tagName === 'activity' || tagName === 'activity-alias') {
        if (attrsMap.name) {
          const item: ActivityInfo = {
            name: attrsMap.name,
            fullName: resolveClassName(attrsMap.name, summary.packageName),
            exported: attrsMap.exported === 'true' ? 'true' : attrsMap.exported === 'false' ? 'false' : 'unspecified',
            isLauncher: false,
            launchMode: LAUNCH_MODES[attrsMap.launchMode ?? ''] ?? (attrsMap.launchMode || ''),
            schemes: [],
          }
          summary.activities.push(item)
          currentActivity = item
        }
      } else if (tagName === 'intent-filter' && currentActivity) {
        inIntentFilter = true
        filterHasMain = false
        filterHasLauncher = false
        filterSchemes = []
        filterHosts = []
        filterPaths = []
      } else if (inIntentFilter && tagName === 'action') {
        if (attrsMap.name === 'android.intent.action.MAIN') filterHasMain = true
      } else if (inIntentFilter && tagName === 'category') {
        if (attrsMap.name === 'android.intent.category.LAUNCHER') filterHasLauncher = true
      } else if (inIntentFilter && tagName === 'data') {
        if (attrsMap.scheme && !filterSchemes.includes(attrsMap.scheme)) filterSchemes.push(attrsMap.scheme)
        if (attrsMap.host && !filterHosts.includes(attrsMap.host)) {
          filterHosts.push(attrsMap.port ? `${attrsMap.host}:${attrsMap.port}` : attrsMap.host)
        }
        const p = attrsMap.path || attrsMap.pathPrefix || attrsMap.pathPattern
        if (p && !filterPaths.includes(p)) filterPaths.push(p)
      } else if (tagName === 'meta-data' && parentTag === 'application' && attrsMap.name) {
        const val = attrsMap.value ?? attrsMap.resource ?? ''
        summary.metaData.push({ name: attrsMap.name, value: val })
      } else if (tagName === 'service' && attrsMap.name) {
        summary.services.push({
          name: attrsMap.name,
          fullName: resolveClassName(attrsMap.name, summary.packageName),
          exported: attrsMap.exported === 'true' ? 'true' : attrsMap.exported === 'false' ? 'false' : 'unspecified',
        })
      } else if (tagName === 'receiver' && attrsMap.name) {
        summary.receivers.push({
          name: attrsMap.name,
          fullName: resolveClassName(attrsMap.name, summary.packageName),
          exported: attrsMap.exported === 'true' ? 'true' : attrsMap.exported === 'false' ? 'false' : 'unspecified',
        })
      } else if (tagName === 'provider' && attrsMap.name) {
        summary.providers.push({
          name: attrsMap.name,
          fullName: resolveClassName(attrsMap.name, summary.packageName),
          exported: attrsMap.exported === 'true' ? 'true' : attrsMap.exported === 'false' ? 'false' : 'unspecified',
        })
      }

      const pad = '  '.repeat(depth)
      if (attrPairs.length <= 2) {
        lines.push(`${pad}<${fullTag}${attrPairs.length ? ' ' + attrPairs.join(' ') : ''}>`)
      } else {
        lines.push(`${pad}<${fullTag}`)
        for (const pair of attrPairs) {
          lines.push(`${pad}  ${pair}`)
        }
        lines[lines.length - 1] += '>'
      }
      depth++
    } else if (chunkType === RES_XML_END_ELEMENT_TYPE) {
      depth = Math.max(0, depth - 1)
      const ext = ptr + headerSize
      const nsIdx = view.getInt32(ext, true)
      const nameIdx = view.getInt32(ext + 4, true)
      const elemNs = nsIdx >= 0 ? nsMap.get(strings[nsIdx] ?? '') : ''
      const tagName = sanitizeXmlName(strings[nameIdx] ?? '', 'item')
      const fullTag = elemNs ? `${elemNs}:${tagName}` : tagName
      lines.push(`${'  '.repeat(depth)}</${fullTag}>`)

      tagStack.pop()
      if (tagName === 'intent-filter' && inIntentFilter && currentActivity) {
        if (filterHasMain && filterHasLauncher) {
          currentActivity.isLauncher = true
        }
        if (filterSchemes.length) {
          const hosts = filterHosts.length ? filterHosts : ['']
          const paths = filterPaths.length ? filterPaths : ['']
          for (const sc of filterSchemes) {
            for (const ho of hosts) {
              for (const pa of paths) {
                const uri = `${sc}://${ho}${pa}`
                if (!currentActivity.schemes.includes(uri)) {
                  currentActivity.schemes.push(uri)
                }
                if (!summary.deepLinks.some((d) => d.uri === uri && d.activity === currentActivity!.fullName)) {
                  summary.deepLinks.push({
                    uri,
                    scheme: sc,
                    host: ho,
                    path: pa,
                    activity: currentActivity.fullName,
                  })
                }
              }
            }
          }
        }
        inIntentFilter = false
      } else if (tagName === 'activity' || tagName === 'activity-alias') {
        currentActivity = null
      }
    } else if (chunkType === RES_XML_CDATA_TYPE) {
      const ext = ptr + headerSize
      const dataIdx = view.getInt32(ext, true)
      const text = strings[dataIdx] ?? ''
      if (text.trim()) lines.push(`${'  '.repeat(depth)}${escapeXml(text)}`)
    }

    ptr += chunkSize
  }

  return { xml: lines.join('\n'), summary }
}

/**
 * Parse the 112-byte DEX header to extract version, method/class/string counts.
 */
function parseDexHeader(name: string, bytes: Uint8Array, totalSize: number): DexSummary | null {
  if (bytes.byteLength < 104) return null
  // Magic: "dex\n035\0"
  if (bytes[0] !== 0x64 || bytes[1] !== 0x65 || bytes[2] !== 0x78 || bytes[3] !== 0x0a) return null
  const version = utf8Dec.decode(bytes.subarray(4, 7))
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  return {
    name,
    version,
    size: totalSize,
    strings: view.getUint32(56, true),
    types: view.getUint32(64, true),
    fields: view.getUint32(80, true),
    methods: view.getUint32(88, true),
    classes: view.getUint32(96, true),
  }
}

/**
 * Minimal ASN.1 DER TLV walker to locate the embedded X.509 certificate inside a PKCS#7 SignedData (.RSA/.DSA/.EC) block.
 */
function readDerElement(bytes: Uint8Array, offset: number): { tag: number; contentStart: number; end: number } | null {
  if (offset + 2 > bytes.length) return null
  const tag = bytes[offset]!
  const lenByte = bytes[offset + 1]!
  let contentStart = offset + 2
  let length = lenByte
  if ((lenByte & 0x80) !== 0) {
    const numOctets = lenByte & 0x7f
    if (numOctets === 0 || numOctets > 4 || contentStart + numOctets > bytes.length) return null
    length = 0
    for (let i = 0; i < numOctets; i++) {
      length = (length << 8) | bytes[contentStart + i]!
    }
    contentStart += numOctets
  }
  const end = contentStart + length
  if (end > bytes.length) return null
  return { tag, contentStart, end }
}

function extractFirstX509FromPkcs7(bytes: Uint8Array): Uint8Array | null {
  // ContentInfo ::= SEQUENCE { contentType OID, content [0] EXPLICIT SignedData }
  const outer = readDerElement(bytes, 0)
  if (!outer || outer.tag !== 0x30) return null
  const oid = readDerElement(bytes, outer.contentStart)
  if (!oid) return null
  const explicit0 = readDerElement(bytes, oid.end)
  if (!explicit0 || explicit0.tag !== 0xa0) return null
  const signedData = readDerElement(bytes, explicit0.contentStart)
  if (!signedData || signedData.tag !== 0x30) return null

  // Inside SignedData: version, digestAlgorithms, encapContentInfo, [0] IMPLICIT certificates
  let ptr = signedData.contentStart
  while (ptr < signedData.end) {
    const el = readDerElement(bytes, ptr)
    if (!el) break
    if (el.tag === 0xa0) {
      const certEl = readDerElement(bytes, el.contentStart)
      if (certEl && certEl.tag === 0x30) {
        return bytes.subarray(el.contentStart, certEl.end)
      }
    }
    ptr = el.end
  }
  return null
}

function formatFingerprint(bytes: Uint8Array): string {
  return [...bytes].map((b) => b.toString(16).padStart(2, '0').toUpperCase()).join(':')
}

async function computeCertInfo(fileName: string, pkcs7Bytes: Uint8Array): Promise<CertInfo> {
  const certBytes = extractFirstX509FromPkcs7(pkcs7Bytes) ?? pkcs7Bytes
  const copy = new Uint8Array(certBytes)
  const [sha1Buf, sha256Buf] = await Promise.all([
    crypto.subtle.digest('SHA-1', copy),
    crypto.subtle.digest('SHA-256', copy),
  ])
  const md5Raw = md5Bytes(copy).toUpperCase()
  const md5Colon = md5Raw.match(/.{2}/g)?.join(':') ?? md5Raw

  return {
    file: fileName,
    md5: md5Colon,
    sha1: formatFingerprint(new Uint8Array(sha1Buf)),
    sha256: formatFingerprint(new Uint8Array(sha256Buf)),
  }
}

function detectSdks(entries: ZipEntry[], manifest: ManifestSummary): DetectedSdk[] {
  const fileNames = entries.map((e) => e.name)
  const componentNames = [
    manifest.applicationName,
    ...manifest.activities.map((a) => a.fullName),
    ...manifest.services.map((s) => s.fullName),
    ...manifest.receivers.map((r) => r.fullName),
    ...manifest.providers.map((p) => p.fullName),
    ...manifest.metaData.map((m) => m.name),
  ].filter(Boolean)

  const matchFile = (re: RegExp) => fileNames.find((f) => re.test(f))
  const matchComp = (re: RegExp) => componentNames.find((c) => re.test(c))

  const rules: {
    name: string
    category: DetectedSdk['category']
    check: () => string | undefined
  }[] = [
    // Cross-platform frameworks
    { name: 'Flutter', category: '跨端框架', check: () => matchFile(/(?:libflutter\.so|flutter_assets\/)/i) },
    { name: 'React Native', category: '跨端框架', check: () => matchFile(/(?:libreactnative|index\.android\.bundle)/i) },
    { name: 'UniApp / DCloud', category: '跨端框架', check: () => matchFile(/apps\/__UNI__/i) || matchComp(/io\.dcloud\./i) },
    { name: 'Unity 3D', category: '跨端框架', check: () => matchFile(/libunity\.so/i) },
    { name: 'Kotlin', category: '跨端框架', check: () => matchFile(/^kotlin\//i) },
    { name: 'Cordova / Capacitor', category: '跨端框架', check: () => matchFile(/assets\/(?:www|public)\/cordova/i) || matchComp(/com\.getcapacitor\./i) },

    // Payment & Social
    { name: '微信 SDK', category: '支付社交', check: () => matchComp(/(?:com\.tencent\.mm|WXEntryActivity|WXPayEntryActivity)/i) },
    { name: '支付宝 SDK', category: '支付社交', check: () => matchComp(/com\.alipay\.sdk\./i) },
    { name: 'QQ 互联', category: '支付社交', check: () => matchComp(/com\.tencent\.tauth\./i) },
    { name: '微博 SDK', category: '支付社交', check: () => matchComp(/com\.sina\.weibo\.sdk/i) },

    // Push & Analytics
    { name: 'Firebase', category: '推送统计', check: () => matchComp(/com\.google\.firebase\./i) },
    { name: '友盟 (Umeng)', category: '推送统计', check: () => matchComp(/(?:com\.umeng\.|UMENG_APPKEY)/i) },
    { name: 'Bugly 崩溃统计', category: '推送统计', check: () => matchFile(/libBugly\.so/i) || matchComp(/com\.tencent\.bugly/i) },
    { name: '极光推送 (JPush)', category: '推送统计', check: () => matchComp(/(?:cn\.jpush\.|cn\.jiguang\.)/i) },
    { name: '个推 (GeTui)', category: '推送统计', check: () => matchComp(/com\.igexin\./i) },
    { name: '华为 HMS Push', category: '推送统计', check: () => matchComp(/com\.huawei\.hms\./i) },
    { name: '小米推送 (MiPush)', category: '推送统计', check: () => matchComp(/com\.xiaomi\.mipush/i) },
    { name: '神策数据', category: '推送统计', check: () => matchComp(/com\.sensorsdata\./i) },

    // Maps & Location
    { name: '高德地图 / 定位', category: '地图定位', check: () => matchComp(/(?:com\.amap\.api|com\.autonavi\.)/i) },
    { name: '百度地图 / 定位', category: '地图定位', check: () => matchComp(/com\.baidu\.(?:location|mapapi)/i) },
    { name: '腾讯地图 / 定位', category: '地图定位', check: () => matchComp(/com\.tencent\.map\./i) },

    // Ads
    { name: '穿山甲广告 (CSJ)', category: '广告变现', check: () => matchComp(/com\.bytedance\.sdk\.openadsdk/i) },
    { name: '腾讯优量汇 (GDT)', category: '广告变现', check: () => matchComp(/com\.qq\.e\.ads/i) },
    { name: 'Google AdMob', category: '广告变现', check: () => matchComp(/com\.google\.android\.gms\.ads/i) },

    // Hardening / Packers
    { name: '360 加固', category: '加固安全', check: () => matchFile(/libjiagu.*\.so/i) },
    { name: '腾讯乐固', category: '加固安全', check: () => matchFile(/libshella.*\.so|libtup\.so/i) },
    { name: '梆梆加固', category: '加固安全', check: () => matchFile(/libSecShell\.so|libsecexe\.so/i) },
    { name: '爱加密', category: '加固安全', check: () => matchFile(/libexec(?:main)?\.so/i) },
  ]

  const found: DetectedSdk[] = []
  for (const r of rules) {
    const evidence = r.check()
    if (evidence) found.push({ name: r.name, category: r.category, evidence })
  }
  return found
}

export async function analyzeApkFile(file: File): Promise<ApkReport> {
  const buffer = await file.arrayBuffer()
  const archive = openZip(buffer)

  // 1. Decode AndroidManifest.xml
  const manifestEntry = archive.byName.get('AndroidManifest.xml')
  let manifestXml = ''
  let manifest: ManifestSummary = {
    packageName: '',
    versionName: '',
    versionCode: '',
    minSdk: '',
    targetSdk: '',
    compileSdk: '',
    applicationName: '',
    applicationLabel: '',
    applicationIcon: '',
    debuggable: false,
    allowBackup: null,
    usesCleartextTraffic: null,
    permissions: [],
    activities: [],
    services: [],
    receivers: [],
    providers: [],
    deepLinks: [],
    metaData: [],
  }
  if (manifestEntry) {
    const manifestBytes = archive.extract(manifestEntry)
    const decoded = decodeAxml(manifestBytes)
    manifestXml = decoded.xml
    manifest = decoded.summary
  }

  // 2. Categorize sizes, ABIs, DEX files, and Cert files
  const catMap = new Map<string, SizeCategory>([
    ['dex', { id: 'dex', label: 'DEX 字节码', compressed: 0, uncompressed: 0, count: 0, color: 'var(--accent)' }],
    ['lib', { id: 'lib', label: 'Native 库 (.so)', compressed: 0, uncompressed: 0, count: 0, color: 'var(--blue)' }],
    ['res', { id: 'res', label: '资源 (res / arsc)', compressed: 0, uncompressed: 0, count: 0, color: 'var(--teal)' }],
    ['assets', { id: 'assets', label: 'Assets 资产', compressed: 0, uncompressed: 0, count: 0, color: 'var(--violet)' }],
    ['meta', { id: 'meta', label: '清单与签名', compressed: 0, uncompressed: 0, count: 0, color: 'var(--amber)' }],
    ['other', { id: 'other', label: '其他文件', compressed: 0, uncompressed: 0, count: 0, color: 'var(--ink-3)' }],
  ])

  const abiMap = new Map<string, { name: string; size: number; count: number }>()
  const dexEntries: ZipEntry[] = []
  const certEntries: ZipEntry[] = []
  const fileEntries: ZipEntry[] = []

  for (const e of archive.entries) {
    if (e.isDir) continue
    fileEntries.push(e)

    let catKey = 'other'
    if (/^classes\d*\.dex$/i.test(e.name)) {
      catKey = 'dex'
      dexEntries.push(e)
    } else if (e.name.startsWith('lib/')) {
      catKey = 'lib'
      const abi = e.name.split('/')[1]
      if (abi) {
        const cur = abiMap.get(abi) ?? { name: abi, size: 0, count: 0 }
        cur.size += e.compressedSize
        cur.count++
        abiMap.set(abi, cur)
      }
    } else if (e.name.startsWith('res/') || e.name === 'resources.arsc') {
      catKey = 'res'
    } else if (e.name.startsWith('assets/')) {
      catKey = 'assets'
    } else if (e.name.startsWith('META-INF/') || e.name === 'AndroidManifest.xml') {
      catKey = 'meta'
      if (/^META-INF\/[^/]+\.(RSA|DSA|EC)$/i.test(e.name)) {
        certEntries.push(e)
      }
    }

    const cat = catMap.get(catKey)!
    cat.compressed += e.compressedSize
    cat.uncompressed += e.uncompressedSize
    cat.count++
  }

  // 3. Parse DEX headers
  dexEntries.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
  const dexList: DexSummary[] = []
  for (const de of dexEntries) {
    try {
      const bytes = archive.extract(de)
      const d = parseDexHeader(de.name, bytes, de.uncompressedSize)
      if (d) dexList.push(d)
    } catch {
      // skip unreadable dex
    }
  }

  // 4. Parse Signing Certificates (V1 META-INF + V2/V3 APK Signing Block)
  const certs: CertInfo[] = []
  for (const ce of certEntries) {
    try {
      const bytes = archive.extract(ce)
      certs.push(await computeCertInfo(ce.name, bytes))
    } catch {
      // skip unreadable cert
    }
  }
  const signing = await inspectApkSigningBlock(buffer, archive.cdOffset, certs.length > 0)

  // 5. Parse resources.arsc for real App Name, Launcher Icon, Strings & Colors
  let resTable: ResourceTable | null = null
  const arscEntry = archive.byName.get('resources.arsc')
  if (arscEntry) {
    try {
      resTable = parseArsc(archive.extract(arscEntry))
    } catch {
      resTable = null
    }
  }

  let appName = manifest.applicationLabel
  if (appName.startsWith('@0x')) {
    appName = resolveResourceRef(resTable, appName)?.text || ''
  }

  let appIconPath = ''
  if (manifest.applicationIcon) {
    const resolvedIcon = manifest.applicationIcon.startsWith('@0x')
      ? resolveResourceRef(resTable, manifest.applicationIcon)?.text || ''
      : manifest.applicationIcon
    if (resolvedIcon && archive.byName.has(resolvedIcon)) {
      appIconPath = resolvedIcon
    }
  }
  // Fallback: look for ic_launcher png/webp if adaptive XML or unresolved
  if (!appIconPath || appIconPath.endsWith('.xml')) {
    const fallbackIcon = fileEntries
      .filter((e) => /(?:ic_launcher|app_icon)[^/]*\.(png|webp)$/i.test(e.name))
      .sort((a, b) => b.uncompressedSize - a.uncompressedSize)[0]
    if (fallbackIcon) appIconPath = fallbackIcon.name
  }

  const largestFiles = [...fileEntries]
    .sort((a, b) => b.compressedSize - a.compressedSize)
    .slice(0, 25)

  const categories = [...catMap.values()].filter((c) => c.count > 0).sort((a, b) => b.compressed - a.compressed)
  const abis = [...abiMap.values()].sort((a, b) => b.size - a.size)
  const sdks = detectSdks(fileEntries, manifest)

  // 6. Automated Release Audit Checklist
  const audits: AuditItem[] = []
  if (manifest.debuggable) {
    audits.push({ level: 'danger', title: '开启了 debuggable=true', detail: '生产发版包必须关闭 android:debuggable，否则可被任意附加调试。' })
  } else {
    audits.push({ level: 'pass', title: 'Release 构建模式', detail: 'android:debuggable 未开启，符合生产发版要求。' })
  }

  if (signing.v2 || signing.v3) {
    const schemes = [signing.v1 && 'V1', signing.v2 && 'V2', signing.v3 && 'V3'].filter(Boolean).join(' + ')
    audits.push({ level: 'pass', title: `已启用现代签名 (${schemes})`, detail: '满足 Android 11+ 安装签名要求。' })
  } else if (signing.v1) {
    audits.push({ level: 'warn', title: '仅使用 V1 (JAR) 签名', detail: 'targetSdk ≥ 30 在 Android 11+ 上要求至少启用 V2 签名。' })
  } else {
    audits.push({ level: 'danger', title: '未检测到有效签名', detail: '该 APK 似乎未签名，无法直接安装到真机。' })
  }

  if (manifest.usesCleartextTraffic === true) {
    audits.push({ level: 'warn', title: '允许明文 HTTP 流量', detail: 'usesCleartextTraffic=true，生产环境建议统一强制 HTTPS。' })
  }
  if (manifest.allowBackup === true) {
    audits.push({ level: 'warn', title: '允许 adb backup 备份', detail: 'allowBackup=true，涉及登录态或敏感本地数据时建议关闭。' })
  }

  const targetNum = Number(manifest.targetSdk)
  if (Number.isFinite(targetNum) && targetNum > 0) {
    if (targetNum < 33) {
      audits.push({ level: 'warn', title: `targetSdk = ${targetNum} 偏低`, detail: '主流应用商店（Google Play / 国内厂商）普遍要求 targetSdk ≥ 33/34。' })
    } else {
      audits.push({ level: 'pass', title: `targetSdk = ${targetNum} 符合主流规范`, detail: '满足近期应用市场目标 API 要求。' })
    }
  }

  const simAbis = abis.filter((a) => /^x86/i.test(a.name))
  if (simAbis.length) {
    const simBytes = simAbis.reduce((acc, a) => acc + a.size, 0)
    audits.push({
      level: 'warn',
      title: `包含模拟器 ABI (${simAbis.map((a) => a.name).join(', ')})`,
      detail: `占用约 ${(simBytes / (1024 * 1024)).toFixed(2)} MB，生产包仅保留 arm64-v8a / armeabi-v7a 可显著瘦身。`,
    })
  }

  const nearLimitDex = dexList.filter((d) => d.methods > 62000)
  if (nearLimitDex.length) {
    audits.push({
      level: 'warn',
      title: `${nearLimitDex.length} 个 DEX 接近 65535 方法上限`,
      detail: `${nearLimitDex.map((d) => `${d.name}(${d.methods})`).join('、')}，建议检查代码裁剪与 R8 配置。`,
    })
  }

  return {
    fileName: file.name,
    fileSize: file.size,
    totalEntries: fileEntries.length,
    appName,
    appIconPath,
    manifestXml,
    manifest,
    resTable,
    signing,
    audits,
    sdks,
    dexList,
    certs,
    abis,
    categories,
    largestFiles,
    archive,
  }
}
