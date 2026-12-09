import { lookupOid } from './oids'

export type Asn1TagClass = 'universal' | 'application' | 'context' | 'private'

export interface Asn1Node {
  tagClass: Asn1TagClass
  tagNumber: number
  constructed: boolean
  tagName: string
  offset: number
  headerLength: number
  contentLength: number
  totalLength: number
  rawBytes: Uint8Array
  valueBytes: Uint8Array
  children?: Asn1Node[]
  /** Nested ASN.1 parsed from OCTET STRING / BIT STRING content when applicable (UI explorer) */
  encapsulated?: Asn1Node
  decoded?: string
  oid?: string
}

const UNIVERSAL_TAG_NAMES: Record<number, string> = {
  0x01: 'BOOLEAN',
  0x02: 'INTEGER',
  0x03: 'BIT STRING',
  0x04: 'OCTET STRING',
  0x05: 'NULL',
  0x06: 'OBJECT IDENTIFIER',
  0x0a: 'ENUMERATED',
  0x0c: 'UTF8String',
  0x10: 'SEQUENCE',
  0x11: 'SET',
  0x12: 'NumericString',
  0x13: 'PrintableString',
  0x14: 'TeletexString',
  0x16: 'IA5String',
  0x17: 'UTCTime',
  0x18: 'GeneralizedTime',
  0x1a: 'VisibleString',
  0x1c: 'UniversalString',
  0x1e: 'BMPString',
}

const TAG_CLASSES: Asn1TagClass[] = ['universal', 'application', 'context', 'private']
const utf8Dec = new TextDecoder('utf-8', { fatal: false })
const latin1Dec = new TextDecoder('latin1')

export function bytesToHex(bytes: Uint8Array, sep = ''): string {
  const parts: string[] = []
  for (let i = 0; i < bytes.length; i++) {
    parts.push(bytes[i]!.toString(16).padStart(2, '0'))
  }
  return parts.join(sep)
}

export function decodeOid(bytes: Uint8Array): string {
  if (bytes.length === 0) return ''
  const first = bytes[0]!
  const parts: number[] = [Math.floor(first / 40), first % 40]
  let value = 0n
  for (let i = 1; i < bytes.length; i++) {
    const b = bytes[i]!
    value = (value << 7n) | BigInt(b & 0x7f)
    if ((b & 0x80) === 0) {
      parts.push(Number(value))
      value = 0n
    }
  }
  return parts.join('.')
}

export function decodeAsn1Time(bytes: Uint8Array, isGeneralized: boolean): Date | null {
  const str = latin1Dec.decode(bytes).trim()
  if (!isGeneralized) {
    // UTCTime: YYMMDDHHMM[SS]Z
    const m = /^(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?Z$/.exec(str)
    if (!m) return null
    const yy = parseInt(m[1]!, 10)
    const year = yy >= 50 ? 1900 + yy : 2000 + yy
    return new Date(
      Date.UTC(
        year,
        parseInt(m[2]!, 10) - 1,
        parseInt(m[3]!, 10),
        parseInt(m[4]!, 10),
        parseInt(m[5]!, 10),
        m[6] ? parseInt(m[6], 10) : 0,
      ),
    )
  }
  // GeneralizedTime: YYYYMMDDHHMM[SS][.fff]Z
  const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?(?:\.\d+)?Z$/.exec(str)
  if (!m) return null
  return new Date(
    Date.UTC(
      parseInt(m[1]!, 10),
      parseInt(m[2]!, 10) - 1,
      parseInt(m[3]!, 10),
      parseInt(m[4]!, 10),
      parseInt(m[5]!, 10),
      m[6] ? parseInt(m[6], 10) : 0,
    ),
  )
}

export function decodeAsn1String(node: Asn1Node): string {
  if (node.tagClass === 'universal' && node.tagNumber === 0x1e) {
    // BMPString (UTF-16BE)
    const chars: string[] = []
    for (let i = 0; i + 1 < node.valueBytes.length; i += 2) {
      chars.push(String.fromCharCode((node.valueBytes[i]! << 8) | node.valueBytes[i + 1]!))
    }
    return chars.join('')
  }
  if (node.tagClass === 'universal' && (node.tagNumber === 0x0c || node.tagNumber === 0x13 || node.tagNumber === 0x16)) {
    return utf8Dec.decode(node.valueBytes)
  }
  return utf8Dec.decode(node.valueBytes)
}

export function decodeIntegerBigInt(bytes: Uint8Array): bigint {
  if (bytes.length === 0) return 0n
  let val = 0n
  for (let i = 0; i < bytes.length; i++) {
    val = (val << 8n) | BigInt(bytes[i]!)
  }
  if (bytes[0]! & 0x80) {
    val -= 1n << BigInt(bytes.length * 8)
  }
  return val
}

function tryParseEncapsulated(bytes: Uint8Array, depth: number): Asn1Node | undefined {
  if (depth > 8 || bytes.length < 2) return undefined
  const firstTag = bytes[0]!
  // Only peek into common constructed tags (SEQUENCE / SET) or OCTET/OID/BIT STRING
  if (firstTag !== 0x30 && firstTag !== 0x31 && firstTag !== 0x04 && firstTag !== 0x03) return undefined
  try {
    const inner = parseAsn1At(bytes, 0, depth + 1, false)
    if (inner.totalLength === bytes.length) return inner
  } catch {
    return undefined
  }
  return undefined
}

function parseAsn1At(
  bytes: Uint8Array,
  offset: number,
  depth: number,
  allowEncapsulated: boolean,
): Asn1Node {
  if (depth > 32) throw new Error('ASN.1 嵌套层级过深')
  if (offset >= bytes.length) throw new Error(`ASN.1 数据在偏移 ${offset} 处意外结束`)

  const start = offset
  const firstByte = bytes[offset++]!
  const tagClass = TAG_CLASSES[(firstByte >> 6) & 0x03]!
  const constructed = (firstByte & 0x20) !== 0
  let tagNumber = firstByte & 0x1f

  if (tagNumber === 0x1f) {
    // High-tag-number form
    tagNumber = 0
    let guard = 0
    while (offset < bytes.length) {
      const b = bytes[offset++]!
      tagNumber = (tagNumber << 7) | (b & 0x7f)
      if ((b & 0x80) === 0) break
      if (++guard > 5) throw new Error('ASN.1 长标签编码无效')
    }
  }

  if (offset >= bytes.length) throw new Error('ASN.1 缺少长度字节')
  const lenByte = bytes[offset++]!
  let contentLength = 0

  if (lenByte === 0x80) {
    throw new Error('暂不支持 BER 不定长编码（仅支持标准 DER 定长编码）')
  } else if ((lenByte & 0x80) === 0) {
    contentLength = lenByte
  } else {
    const numBytes = lenByte & 0x7f
    if (numBytes > 4 || offset + numBytes > bytes.length) {
      throw new Error('ASN.1 长度字段越界')
    }
    for (let i = 0; i < numBytes; i++) {
      contentLength = (contentLength << 8) | bytes[offset++]!
    }
  }

  const headerLength = offset - start
  const end = offset + contentLength
  if (end > bytes.length) {
    throw new Error(`ASN.1 内容长度越界（需要 ${contentLength} 字节，剩余 ${bytes.length - offset} 字节）`)
  }

  const rawBytes = bytes.subarray(start, end)
  const valueBytes = bytes.subarray(offset, end)

  const tagName =
    tagClass === 'universal'
      ? (UNIVERSAL_TAG_NAMES[tagNumber] ?? `UNIVERSAL(${tagNumber})`)
      : tagClass === 'context'
        ? `[${tagNumber}]`
        : `${tagClass.toUpperCase()}[${tagNumber}]`

  const node: Asn1Node = {
    tagClass,
    tagNumber,
    constructed,
    tagName,
    offset: start,
    headerLength,
    contentLength,
    totalLength: end - start,
    rawBytes,
    valueBytes,
  }

  if (constructed) {
    const children: Asn1Node[] = []
    let pos = offset
    while (pos < end) {
      const child = parseAsn1At(bytes, pos, depth + 1, allowEncapsulated)
      children.push(child)
      pos += child.totalLength
    }
    node.children = children
  } else if (tagClass === 'universal') {
    switch (tagNumber) {
      case 0x01:
        node.decoded = valueBytes[0] === 0 ? 'false' : 'true'
        break
      case 0x02:
      case 0x0a: {
        if (valueBytes.length <= 6) {
          node.decoded = `${decodeIntegerBigInt(valueBytes).toString(10)} (0x${bytesToHex(valueBytes)})`
        } else {
          const preview = bytesToHex(valueBytes.subarray(0, 16), ':')
          node.decoded = `${valueBytes.length * 8} bits (${preview}${valueBytes.length > 16 ? ':…' : ''})`
        }
        break
      }
      case 0x03: {
        const unused = valueBytes[0] ?? 0
        const bitCount = Math.max(0, (valueBytes.length - 1) * 8 - unused)
        node.decoded = `${bitCount} bits`
        if (allowEncapsulated && unused === 0 && valueBytes.length > 2) {
          node.encapsulated = tryParseEncapsulated(valueBytes.subarray(1), depth)
        }
        break
      }
      case 0x04: {
        node.decoded = `${valueBytes.length} bytes (${bytesToHex(valueBytes.subarray(0, 16), ':')}${valueBytes.length > 16 ? ':…' : ''})`
        if (allowEncapsulated && valueBytes.length > 2) {
          node.encapsulated = tryParseEncapsulated(valueBytes, depth)
        }
        break
      }
      case 0x05:
        node.decoded = 'NULL'
        break
      case 0x06: {
        const oid = decodeOid(valueBytes)
        node.oid = oid
        const entry = lookupOid(oid)
        node.decoded = entry ? `${oid} (${entry.name})` : oid
        break
      }
      case 0x0c:
      case 0x12:
      case 0x13:
      case 0x14:
      case 0x16:
      case 0x1a:
      case 0x1e:
        node.decoded = decodeAsn1String(node)
        break
      case 0x17:
      case 0x18: {
        const dt = decodeAsn1Time(valueBytes, tagNumber === 0x18)
        node.decoded = dt ? dt.toISOString() : latin1Dec.decode(valueBytes)
        break
      }
    }
  } else {
    // Context-specific primitive (e.g. SAN DNS/IP or AKI keyIdentifier)
    const printable = valueBytes.every((b) => b >= 0x20 && b <= 0x7e)
    node.decoded = printable && valueBytes.length > 0 ? latin1Dec.decode(valueBytes) : bytesToHex(valueBytes, ':')
  }

  return node
}

export function parseAsn1(bytes: Uint8Array, allowEncapsulated = true): Asn1Node {
  return parseAsn1At(bytes, 0, 0, allowEncapsulated)
}

// ---------------------------------------------------------------------------
// Minimal DER Encoder helpers (used for PKCS#1 / SEC1 <-> SPKI / PKCS#8)
// ---------------------------------------------------------------------------

export function concatBytes(...chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, c) => sum + c.length, 0)
  const out = new Uint8Array(total)
  let off = 0
  for (const c of chunks) {
    out.set(c, off)
    off += c.length
  }
  return out
}

export function encodeDerLength(len: number): Uint8Array {
  if (len < 0x80) return new Uint8Array([len])
  const bytes: number[] = []
  let n = len
  while (n > 0) {
    bytes.unshift(n & 0xff)
    n >>= 8
  }
  return new Uint8Array([0x80 | bytes.length, ...bytes])
}

export function encodeDerTag(tag: number, content: Uint8Array): Uint8Array {
  return concatBytes(new Uint8Array([tag]), encodeDerLength(content.length), content)
}

export function encodeSequence(...items: Uint8Array[]): Uint8Array {
  return encodeDerTag(0x30, concatBytes(...items))
}

export function encodeInteger(bytes: Uint8Array): Uint8Array {
  // Trim leading zeros while keeping positive sign bit clear
  let start = 0
  while (start < bytes.length - 1 && bytes[start] === 0) start++
  const trimmed = bytes.subarray(start)
  const needsZero = trimmed.length === 0 || (trimmed[0]! & 0x80) !== 0
  return encodeDerTag(0x02, needsZero ? concatBytes(new Uint8Array([0]), trimmed) : trimmed)
}

export function encodeSmallInt(n: number): Uint8Array {
  return encodeDerTag(0x02, new Uint8Array([n]))
}

export function encodeOctetString(bytes: Uint8Array): Uint8Array {
  return encodeDerTag(0x04, bytes)
}

export function encodeBitString(bytes: Uint8Array): Uint8Array {
  return encodeDerTag(0x03, concatBytes(new Uint8Array([0]), bytes))
}

export function encodeNull(): Uint8Array {
  return new Uint8Array([0x05, 0x00])
}

export function encodeOid(oid: string): Uint8Array {
  const parts = oid.split('.').map((p) => parseInt(p, 10))
  if (parts.length < 2) throw new Error(`无效 OID: ${oid}`)
  const out: number[] = [parts[0]! * 40 + parts[1]!]
  for (let i = 2; i < parts.length; i++) {
    let v = parts[i]!
    const stack: number[] = [v & 0x7f]
    v >>= 7
    while (v > 0) {
      stack.unshift(0x80 | (v & 0x7f))
      v >>= 7
    }
    out.push(...stack)
  }
  return encodeDerTag(0x06, new Uint8Array(out))
}
