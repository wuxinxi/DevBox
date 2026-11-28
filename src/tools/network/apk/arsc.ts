export interface ArscEntry {
  id: number
  typeName: string
  keyName: string
  valueType: number
  stringValue?: string
  colorHex?: string
  refId?: number
  priority: number
}

export interface ArscStringItem {
  id: string
  name: string
  value: string
}

export interface ArscColorItem {
  id: string
  name: string
  hex: string
}

export interface ResourceTable {
  byId: Map<number, ArscEntry>
  strings: ArscStringItem[]
  colors: ArscColorItem[]
  totalEntries: number
}

const utf8Dec = new TextDecoder('utf-8')
const utf16Dec = new TextDecoder('utf-16le')

const RES_STRING_POOL_TYPE = 0x0001
const RES_TABLE_TYPE = 0x0002
const RES_TABLE_PACKAGE_TYPE = 0x0200
const RES_TABLE_TYPE_TYPE = 0x0201
const UTF8_FLAG = 1 << 8

function readUtf8Len(bytes: Uint8Array, pos: number): [number, number] {
  const b0 = bytes[pos]!
  if ((b0 & 0x80) === 0) return [b0, pos + 1]
  return [((b0 & 0x7f) << 8) | bytes[pos + 1]!, pos + 2]
}

function readUtf16Len(view: DataView, pos: number): [number, number] {
  const u0 = view.getUint16(pos, true)
  if ((u0 & 0x8000) === 0) return [u0, pos + 2]
  return [((u0 & 0x7fff) << 16) | view.getUint16(pos + 2, true), pos + 4]
}

function parseStringPool(bytes: Uint8Array, view: DataView, chunkStart: number): string[] {
  const headerSize = view.getUint16(chunkStart + 2, true)
  const stringCount = view.getUint32(chunkStart + 8, true)
  const flags = view.getUint32(chunkStart + 16, true)
  const stringsStart = view.getUint32(chunkStart + 20, true)
  const isUtf8 = (flags & UTF8_FLAG) !== 0
  const offsetsBase = chunkStart + headerSize
  const dataBase = chunkStart + stringsStart

  const result: string[] = new Array(stringCount)
  for (let i = 0; i < stringCount; i++) {
    const relOff = view.getUint32(offsetsBase + i * 4, true)
    const pos = dataBase + relOff
    if (pos >= bytes.length) {
      result[i] = ''
      continue
    }
    if (isUtf8) {
      const [, p1] = readUtf8Len(bytes, pos)
      const [byteLen, p2] = readUtf8Len(bytes, p1)
      result[i] = utf8Dec.decode(bytes.subarray(p2, Math.min(bytes.length, p2 + byteLen)))
    } else {
      const [charLen, p1] = readUtf16Len(view, pos)
      result[i] = utf16Dec.decode(bytes.subarray(p1, Math.min(bytes.length, p1 + charLen * 2)))
    }
  }
  return result
}

function formatColorHex(valType: number, data: number): string {
  const u = data >>> 0
  const a = (u >>> 24) & 0xff
  const hex8 = u.toString(16).padStart(8, '0').toUpperCase()
  if (valType === 0x1d || valType === 0x1f || a === 0xff) {
    return `#${hex8.slice(2)}`
  }
  return `#${hex8}`
}

/**
 * Score a ResTable_config so default/Chinese/high-DPI entries win over random locales.
 */
function scoreConfig(bytes: Uint8Array, view: DataView, configStart: number, configSize: number): number {
  if (configSize < 16) return 10
  const lang0 = bytes[configStart + 8] ?? 0
  const lang1 = bytes[configStart + 9] ?? 0
  const density = configSize >= 18 ? view.getUint16(configStart + 16, true) : 0
  const isDefaultLang = lang0 === 0 && lang1 === 0
  const isZh = lang0 === 0x7a && lang1 === 0x68 // 'zh'
  let score = 0
  if (isDefaultLang) score += 100
  else if (isZh) score += 120
  // Prefer higher density (xxhdpi/xxxhdpi) for sharper app icons
  if (density > 0 && density < 65534) score += Math.min(50, Math.floor(density / 16))
  return score
}

export function parseArsc(bytes: Uint8Array): ResourceTable {
  const byId = new Map<number, ArscEntry>()
  const empty: ResourceTable = { byId, strings: [], colors: [], totalEntries: 0 }
  if (bytes.byteLength < 12) return empty

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (view.getUint16(0, true) !== RES_TABLE_TYPE) return empty

  const totalLen = Math.min(bytes.byteLength, view.getUint32(4, true))
  let ptr = view.getUint16(2, true)
  let globalStrings: string[] = []

  while (ptr + 8 <= totalLen) {
    const chunkType = view.getUint16(ptr, true)
    const headerSize = view.getUint16(ptr + 2, true)
    const chunkSize = view.getUint32(ptr + 4, true)
    if (chunkSize < 8 || ptr + chunkSize > totalLen) break

    if (chunkType === RES_STRING_POOL_TYPE) {
      globalStrings = parseStringPool(bytes, view, ptr)
    } else if (chunkType === RES_TABLE_PACKAGE_TYPE) {
      parsePackage(bytes, view, ptr, headerSize, chunkSize, globalStrings, byId)
    }
    ptr += chunkSize
  }

  const strings: ArscStringItem[] = []
  const colors: ArscColorItem[] = []

  for (const entry of byId.values()) {
    const idHex = `0x${(entry.id >>> 0).toString(16).padStart(8, '0')}`
    if (entry.typeName === 'string' && entry.stringValue !== undefined) {
      strings.push({ id: idHex, name: entry.keyName, value: entry.stringValue })
    } else if (entry.typeName === 'color' && entry.colorHex !== undefined) {
      colors.push({ id: idHex, name: entry.keyName, hex: entry.colorHex })
    }
  }

  strings.sort((a, b) => a.name.localeCompare(b.name))
  colors.sort((a, b) => a.name.localeCompare(b.name))

  return { byId, strings, colors, totalEntries: byId.size }
}

function parsePackage(
  bytes: Uint8Array,
  view: DataView,
  pkgStart: number,
  pkgHeaderSize: number,
  pkgSize: number,
  globalStrings: string[],
  byId: Map<number, ArscEntry>,
) {
  const pkgId = view.getUint32(pkgStart + 8, true) & 0xff
  const typeStringsOff = view.getUint32(pkgStart + 268, true)
  const keyStringsOff = view.getUint32(pkgStart + 276, true)

  const typeStrings =
    typeStringsOff > 0 && pkgStart + typeStringsOff + 28 <= pkgStart + pkgSize
      ? parseStringPool(bytes, view, pkgStart + typeStringsOff)
      : []
  const keyStrings =
    keyStringsOff > 0 && pkgStart + keyStringsOff + 28 <= pkgStart + pkgSize
      ? parseStringPool(bytes, view, pkgStart + keyStringsOff)
      : []

  const pkgEnd = pkgStart + pkgSize
  let ptr = pkgStart + pkgHeaderSize

  while (ptr + 8 <= pkgEnd) {
    const chunkType = view.getUint16(ptr, true)
    const headerSize = view.getUint16(ptr + 2, true)
    const chunkSize = view.getUint32(ptr + 4, true)
    if (chunkSize < 8 || ptr + chunkSize > pkgEnd) break

    if (chunkType === RES_TABLE_TYPE_TYPE && headerSize >= 20) {
      const typeId = view.getUint8(ptr + 8)
      const flags = view.getUint8(ptr + 9)
      const isSparse = (flags & 0x01) !== 0
      const entryCount = view.getUint32(ptr + 12, true)
      const entriesStart = view.getUint32(ptr + 16, true)
      const configSize = headerSize >= 24 ? view.getUint32(ptr + 20, true) : 0
      const priority = scoreConfig(bytes, view, ptr + 20, configSize)
      const typeName = typeStrings[typeId - 1] ?? `type_${typeId}`

      const offsetsBase = ptr + headerSize
      const dataBase = ptr + entriesStart
      const chunkEnd = ptr + chunkSize

      for (let i = 0; i < entryCount; i++) {
        let entryId = i
        let entryOff: number
        if (isSparse) {
          if (offsetsBase + i * 4 + 4 > chunkEnd) break
          entryId = view.getUint16(offsetsBase + i * 4, true)
          entryOff = view.getUint16(offsetsBase + i * 4 + 2, true) * 4
        } else {
          if (offsetsBase + i * 4 + 4 > chunkEnd) break
          const rawOff = view.getUint32(offsetsBase + i * 4, true)
          if (rawOff === 0xffffffff) continue
          entryOff = rawOff
        }

        const ePos = dataBase + entryOff
        if (ePos + 16 > chunkEnd) continue

        const entrySize = view.getUint16(ePos, true)
        const entryFlags = view.getUint16(ePos + 2, true)
        const keyIdx = view.getUint32(ePos + 4, true)
        const isComplex = (entryFlags & 0x0001) !== 0
        if (isComplex) continue

        const valPos = ePos + entrySize
        if (valPos + 8 > chunkEnd) continue
        const valType = view.getUint8(valPos + 3)
        const valData = view.getUint32(valPos + 4, true)

        const fullId = ((pkgId << 24) | (typeId << 16) | (entryId & 0xffff)) >>> 0
        const existing = byId.get(fullId)

        // Prefer image files over adaptive XML when resolving mipmap/drawable icons
        let adjustedPriority = priority
        let stringValue: string | undefined
        let colorHex: string | undefined
        let refId: number | undefined

        if (valType === 0x03) {
          stringValue = globalStrings[valData] ?? ''
          if (/\.(png|webp|jpe?g)$/i.test(stringValue)) adjustedPriority += 40
        } else if (valType >= 0x1c && valType <= 0x1f) {
          colorHex = formatColorHex(valType, valData)
        } else if (valType === 0x01) {
          refId = valData >>> 0
        } else {
          continue
        }

        if (existing && existing.priority > adjustedPriority) continue

        byId.set(fullId, {
          id: fullId,
          typeName,
          keyName: keyStrings[keyIdx] ?? `res_${entryId}`,
          valueType: valType,
          stringValue,
          colorHex,
          refId,
          priority: adjustedPriority,
        })
      }
    }

    ptr += chunkSize
  }
}

export function parseResId(ref: string | null | undefined): number | null {
  if (!ref) return null
  const m = ref.trim().match(/^@0x([0-9a-fA-F]{8})$/)
  return m ? parseInt(m[1]!, 16) >>> 0 : null
}

/**
 * Resolve a @0x7fXXXXXX resource reference (following up to 4 hops) to its concrete string or color.
 */
export function resolveResourceRef(
  table: ResourceTable | null,
  ref: string | null | undefined,
): { text?: string; color?: string; name?: string } | null {
  if (!table || !ref) return null
  let id = parseResId(ref)
  if (id === null) return null

  for (let hop = 0; hop < 4; hop++) {
    const entry = table.byId.get(id)
    if (!entry) return null
    if (entry.colorHex) return { color: entry.colorHex, name: `@${entry.typeName}/${entry.keyName}` }
    if (entry.stringValue !== undefined) return { text: entry.stringValue, name: `@${entry.typeName}/${entry.keyName}` }
    if (entry.refId !== undefined && entry.refId !== id) {
      id = entry.refId
      continue
    }
    return { name: `@${entry.typeName}/${entry.keyName}` }
  }
  return null
}
