import { md5Bytes } from '@/core/crypto/md5'
import {
  bytesToHex,
  decodeAsn1String,
  decodeAsn1Time,
  decodeIntegerBigInt,
  parseAsn1,
  type Asn1Node,
} from './asn1'
import {
  base64ToBytes,
  computeJwkThumbprint,
  extractPemBlocks,
  extractSpkiInfoSummary,
  formatPem,
  spkiDerToJwk,
  toBuf,
  type ExtendedJwk,
} from './jwk'
import { oidLabel, oidShortAttr } from './oids'

export interface RdnEntry {
  oid: string
  attr: string
  value: string
}

export interface SanEntry {
  type: 'DNS' | 'IP' | 'Email' | 'URI' | 'Other'
  value: string
}

export interface AiaEntry {
  method: string
  location: string
}

export interface ExtensionItem {
  oid: string
  name: string
  critical: boolean
  summary: string
  rawHex: string
}

export interface ParsedExtensions {
  basicConstraints: { isCA: boolean; pathLen?: number } | null
  keyUsage: string[]
  extKeyUsage: string[]
  san: SanEntry[]
  ski: string
  aki: string
  aia: AiaEntry[]
  crl: string[]
  items: ExtensionItem[]
}

export interface ValidityInfo {
  notBefore: Date | null
  notAfter: Date | null
  status: 'valid' | 'expiring' | 'expired' | 'not-yet-valid' | 'unknown'
  statusText: string
  daysRemaining: number | null
}

export interface Fingerprints {
  sha256: string
  sha1: string
  md5: string
}

export interface ParsedPublicKey {
  algorithm: string
  keySize: string
  spkiPem: string
  jwk: ExtendedJwk | null
  kid: string
  jwkError?: string
}

export interface ParsedCertificate {
  kind: 'certificate'
  index: number
  version: string
  serialHex: string
  serialColon: string
  signatureAlgorithm: string
  issuer: RdnEntry[]
  issuerDn: string
  subject: RdnEntry[]
  subjectDn: string
  commonName: string
  isSelfSigned: boolean
  validity: ValidityInfo
  publicKey: ParsedPublicKey
  extensions: ParsedExtensions
  fingerprints: Fingerprints
  derSize: number
  pem: string
  asn1: Asn1Node
}

export interface ParsedCsr {
  kind: 'csr'
  index: number
  version: string
  signatureAlgorithm: string
  subject: RdnEntry[]
  subjectDn: string
  commonName: string
  publicKey: ParsedPublicKey
  extensions: ParsedExtensions
  fingerprints: Fingerprints
  derSize: number
  pem: string
  asn1: Asn1Node
}

export type ParsedDocument = ParsedCertificate | ParsedCsr

export interface ChainLinkStatus {
  valid: boolean
  note: string
}

const KEY_USAGE_BITS = [
  'Digital Signature',
  'Content Commitment (Non-Repudiation)',
  'Key Encipherment',
  'Data Encipherment',
  'Key Agreement',
  'Key Cert Sign',
  'CRL Sign',
  'Encipher Only',
  'Decipher Only',
]

function parseName(nameNode: Asn1Node): { entries: RdnEntry[]; dn: string; cn: string } {
  const entries: RdnEntry[] = []
  let cn = ''
  for (const rdnSet of nameNode.children ?? []) {
    for (const atv of rdnSet.children ?? []) {
      const oidNode = atv.children?.[0]
      const valNode = atv.children?.[1]
      if (!oidNode?.oid || !valNode) continue
      const attr = oidShortAttr(oidNode.oid)
      const value = decodeAsn1String(valNode)
      entries.push({ oid: oidNode.oid, attr, value })
      if (attr === 'CN' && !cn) cn = value
    }
  }
  const dn = entries.map((e) => `${e.attr}=${e.value}`).join(', ')
  return { entries, dn, cn }
}

function parseTimeNode(node: Asn1Node | undefined): Date | null {
  if (!node || node.tagClass !== 'universal') return null
  if (node.tagNumber === 0x17) return decodeAsn1Time(node.valueBytes, false)
  if (node.tagNumber === 0x18) return decodeAsn1Time(node.valueBytes, true)
  return null
}

function buildValidity(notBefore: Date | null, notAfter: Date | null): ValidityInfo {
  if (!notBefore || !notAfter) {
    return { notBefore, notAfter, status: 'unknown', statusText: '时间格式未知', daysRemaining: null }
  }
  const now = Date.now()
  const msToEnd = notAfter.getTime() - now
  const daysRemaining = Math.floor(msToEnd / 86_400_000)

  if (now < notBefore.getTime()) {
    const daysUntil = Math.ceil((notBefore.getTime() - now) / 86_400_000)
    return {
      notBefore,
      notAfter,
      status: 'not-yet-valid',
      statusText: `尚未生效（${daysUntil} 天后生效）`,
      daysRemaining,
    }
  }
  if (msToEnd <= 0) {
    const expiredDays = Math.abs(daysRemaining)
    return {
      notBefore,
      notAfter,
      status: 'expired',
      statusText: expiredDays === 0 ? '已过期（不足 1 天）' : `已过期 ${expiredDays} 天`,
      daysRemaining,
    }
  }
  if (daysRemaining <= 30) {
    return {
      notBefore,
      notAfter,
      status: 'expiring',
      statusText: `即将过期（剩余 ${daysRemaining} 天）`,
      daysRemaining,
    }
  }
  return {
    notBefore,
    notAfter,
    status: 'valid',
    statusText: `有效（剩余 ${daysRemaining} 天）`,
    daysRemaining,
  }
}

function formatIpBytes(bytes: Uint8Array): string {
  if (bytes.length === 4) {
    return `${bytes[0]}.${bytes[1]}.${bytes[2]}.${bytes[3]}`
  }
  if (bytes.length === 16) {
    const groups: string[] = []
    for (let i = 0; i < 16; i += 2) {
      groups.push(((bytes[i]! << 8) | bytes[i + 1]!).toString(16))
    }
    return groups.join(':')
  }
  return bytesToHex(bytes, ':')
}

function parseGeneralNames(seqNode: Asn1Node): SanEntry[] {
  const out: SanEntry[] = []
  const dec = new TextDecoder('latin1')
  for (const item of seqNode.children ?? []) {
    if (item.tagClass !== 'context') continue
    switch (item.tagNumber) {
      case 1:
        out.push({ type: 'Email', value: dec.decode(item.valueBytes) })
        break
      case 2:
        out.push({ type: 'DNS', value: dec.decode(item.valueBytes) })
        break
      case 6:
        out.push({ type: 'URI', value: dec.decode(item.valueBytes) })
        break
      case 7:
        out.push({ type: 'IP', value: formatIpBytes(item.valueBytes) })
        break
      default:
        out.push({ type: 'Other', value: `[${item.tagNumber}] ${bytesToHex(item.valueBytes, ':')}` })
    }
  }
  return out
}

function parseExtensionsSequence(extSeq: Asn1Node | undefined): ParsedExtensions {
  const result: ParsedExtensions = {
    basicConstraints: null,
    keyUsage: [],
    extKeyUsage: [],
    san: [],
    ski: '',
    aki: '',
    aia: [],
    crl: [],
    items: [],
  }
  if (!extSeq?.children) return result

  for (const extNode of extSeq.children) {
    const children = extNode.children ?? []
    const oidNode = children[0]
    if (!oidNode?.oid) continue
    const oid = oidNode.oid
    let critical = false
    let valueOctet: Asn1Node | undefined

    if (children.length === 3 && children[1]?.tagClass === 'universal' && children[1].tagNumber === 0x01) {
      critical = children[1].valueBytes[0] !== 0
      valueOctet = children[2]
    } else {
      valueOctet = children[1]
    }
    if (!valueOctet) continue

    const rawBytes = valueOctet.valueBytes
    let summary = `${rawBytes.length} bytes`

    try {
      switch (oid) {
        case '2.5.29.19': {
          // BasicConstraints ::= SEQUENCE { cA BOOLEAN DEFAULT FALSE, pathLenConstraint INTEGER OPTIONAL }
          const bc = parseAsn1(rawBytes, false)
          let isCA = false
          let pathLen: number | undefined
          for (const c of bc.children ?? []) {
            if (c.tagClass === 'universal' && c.tagNumber === 0x01) isCA = c.valueBytes[0] !== 0
            if (c.tagClass === 'universal' && c.tagNumber === 0x02) pathLen = Number(decodeIntegerBigInt(c.valueBytes))
          }
          result.basicConstraints = { isCA, pathLen }
          summary = isCA
            ? `CA: TRUE${pathLen !== undefined ? `, pathlen: ${pathLen}` : ''}`
            : 'CA: FALSE (终端实体证书)'
          break
        }
        case '2.5.29.15': {
          // KeyUsage ::= BIT STRING
          const ku = parseAsn1(rawBytes, false)
          const unused = ku.valueBytes[0] ?? 0
          const data = ku.valueBytes.subarray(1)
          const totalBits = Math.max(0, data.length * 8 - unused)
          const usages: string[] = []
          for (let bit = 0; bit < Math.min(totalBits, KEY_USAGE_BITS.length); bit++) {
            const byteIdx = Math.floor(bit / 8)
            const bitMask = 0x80 >> (bit % 8)
            if ((data[byteIdx]! & bitMask) !== 0) {
              usages.push(KEY_USAGE_BITS[bit]!)
            }
          }
          result.keyUsage = usages
          summary = usages.join(', ') || '无'
          break
        }
        case '2.5.29.37': {
          // ExtKeyUsageSyntax ::= SEQUENCE OF KeyPurposeId
          const eku = parseAsn1(rawBytes, false)
          const purposes = (eku.children ?? [])
            .filter((c) => Boolean(c.oid))
            .map((c) => oidLabel(c.oid!))
          result.extKeyUsage = purposes
          summary = purposes.join(', ') || '无'
          break
        }
        case '2.5.29.17': {
          // SubjectAltName ::= GeneralNames
          const sanSeq = parseAsn1(rawBytes, false)
          result.san = parseGeneralNames(sanSeq)
          summary = result.san.map((s) => `${s.type}:${s.value}`).join(', ') || '无'
          break
        }
        case '2.5.29.14': {
          // SubjectKeyIdentifier ::= OCTET STRING
          const skiNode = parseAsn1(rawBytes, false)
          result.ski = bytesToHex(skiNode.valueBytes, ':').toUpperCase()
          summary = result.ski
          break
        }
        case '2.5.29.35': {
          // AuthorityKeyIdentifier ::= SEQUENCE { [0] keyIdentifier OCTET STRING OPTIONAL, ... }
          const akiSeq = parseAsn1(rawBytes, false)
          const keyId = akiSeq.children?.find((c) => c.tagClass === 'context' && c.tagNumber === 0)
          if (keyId) {
            result.aki = bytesToHex(keyId.valueBytes, ':').toUpperCase()
            summary = `keyid:${result.aki}`
          }
          break
        }
        case '1.3.6.1.5.5.7.1.1': {
          // AuthorityInfoAccessSyntax ::= SEQUENCE OF AccessDescription
          const aiaSeq = parseAsn1(rawBytes, false)
          const dec = new TextDecoder('latin1')
          for (const ad of aiaSeq.children ?? []) {
            const methodOid = ad.children?.[0]?.oid
            const loc = ad.children?.[1]
            if (methodOid && loc) {
              result.aia.push({
                method: oidLabel(methodOid),
                location: dec.decode(loc.valueBytes),
              })
            }
          }
          summary = result.aia.map((a) => `${a.method}: ${a.location}`).join(' | ') || summary
          break
        }
        case '2.5.29.31': {
          // CRLDistributionPoints
          const crlSeq = parseAsn1(rawBytes, false)
          const dec = new TextDecoder('latin1')
          const urls: string[] = []
          const walk = (n: Asn1Node) => {
            if (n.tagClass === 'context' && n.tagNumber === 6 && !n.constructed) {
              urls.push(dec.decode(n.valueBytes))
            }
            for (const ch of n.children ?? []) walk(ch)
          }
          walk(crlSeq)
          result.crl = urls
          summary = urls.join(', ') || summary
          break
        }
      }
    } catch {
      // Fall back to byte summary if extension has non-standard encoding
    }

    result.items.push({
      oid,
      name: oidLabel(oid),
      critical,
      summary,
      rawHex: bytesToHex(rawBytes, ':').toUpperCase(),
    })
  }

  return result
}

async function computeFingerprints(der: Uint8Array): Promise<Fingerprints> {
  const [sha256Buf, sha1Buf] = await Promise.all([
    crypto.subtle.digest('SHA-256', toBuf(der)),
    crypto.subtle.digest('SHA-1', toBuf(der)),
  ])
  const md5Hex = md5Bytes(der).toUpperCase()
  const md5Colon = md5Hex.match(/.{2}/g)?.join(':') ?? md5Hex
  return {
    sha256: bytesToHex(new Uint8Array(sha256Buf), ':').toUpperCase(),
    sha1: bytesToHex(new Uint8Array(sha1Buf), ':').toUpperCase(),
    md5: md5Colon,
  }
}

async function buildPublicKeyInfo(spkiNode: Asn1Node): Promise<ParsedPublicKey> {
  const summary = extractSpkiInfoSummary(spkiNode)
  const spkiPem = formatPem(spkiNode.rawBytes, 'PUBLIC KEY')
  try {
    const jwk = await spkiDerToJwk(spkiNode.rawBytes)
    const kid = await computeJwkThumbprint(jwk)
    return {
      algorithm: summary.algorithm,
      keySize: summary.detail,
      spkiPem,
      jwk: { ...jwk, kid },
      kid,
    }
  } catch (err) {
    return {
      algorithm: summary.algorithm,
      keySize: summary.detail,
      spkiPem,
      jwk: null,
      kid: '',
      jwkError: err instanceof Error ? err.message : '浏览器暂不支持导出该算法的 JWK',
    }
  }
}

export async function parseX509Certificate(der: Uint8Array, index = 0): Promise<ParsedCertificate> {
  const asn1 = parseAsn1(der, true)
  const tbs = asn1.children?.[0]
  const sigAlgNode = asn1.children?.[1]
  if (!tbs?.children || tbs.children.length < 6) {
    throw new Error('无效的 X.509 证书结构（TBSCertificate 节点不完整）')
  }

  let cursor = 0
  let versionNum = 1
  if (tbs.children[0]?.tagClass === 'context' && tbs.children[0].tagNumber === 0) {
    const vInt = tbs.children[0].children?.[0]
    if (vInt) versionNum = Number(decodeIntegerBigInt(vInt.valueBytes)) + 1
    cursor = 1
  }

  const serialNode = tbs.children[cursor++]!
  const tbsSigAlgNode = tbs.children[cursor++]!
  const issuerNode = tbs.children[cursor++]!
  const validityNode = tbs.children[cursor++]!
  const subjectNode = tbs.children[cursor++]!
  const spkiNode = tbs.children[cursor++]!

  // Locate optional [3] extensions
  let extSeqNode: Asn1Node | undefined
  for (let i = cursor; i < tbs.children.length; i++) {
    const n = tbs.children[i]!
    if (n.tagClass === 'context' && n.tagNumber === 3) {
      extSeqNode = n.children?.[0]
    }
  }

  const sigOid = sigAlgNode?.children?.[0]?.oid ?? tbsSigAlgNode?.children?.[0]?.oid ?? ''
  const issuer = parseName(issuerNode)
  const subject = parseName(subjectNode)
  const notBefore = parseTimeNode(validityNode.children?.[0])
  const notAfter = parseTimeNode(validityNode.children?.[1])
  const validity = buildValidity(notBefore, notAfter)

  const [publicKey, fingerprints] = await Promise.all([
    buildPublicKeyInfo(spkiNode),
    computeFingerprints(der),
  ])

  const serialBytes = serialNode.valueBytes[0] === 0 && serialNode.valueBytes.length > 1
    ? serialNode.valueBytes.subarray(1)
    : serialNode.valueBytes

  return {
    kind: 'certificate',
    index,
    version: `v${versionNum}`,
    serialHex: bytesToHex(serialBytes).toUpperCase(),
    serialColon: bytesToHex(serialBytes, ':').toUpperCase(),
    signatureAlgorithm: sigOid ? oidLabel(sigOid) : '未知',
    issuer: issuer.entries,
    issuerDn: issuer.dn || '（空）',
    subject: subject.entries,
    subjectDn: subject.dn || '（空）',
    commonName: subject.cn || subject.dn || `证书 #${index + 1}`,
    isSelfSigned: issuer.dn !== '' && issuer.dn === subject.dn,
    validity,
    publicKey,
    extensions: parseExtensionsSequence(extSeqNode),
    fingerprints,
    derSize: der.byteLength,
    pem: formatPem(der, 'CERTIFICATE'),
    asn1,
  }
}

export async function parseCsr(der: Uint8Array, index = 0): Promise<ParsedCsr> {
  const asn1 = parseAsn1(der, true)
  const cri = asn1.children?.[0]
  const sigAlgNode = asn1.children?.[1]
  if (!cri?.children || cri.children.length < 3) {
    throw new Error('无效的 PKCS#10 CSR 结构（CertificationRequestInfo 节点不完整）')
  }

  const versionInt = Number(decodeIntegerBigInt(cri.children[0]!.valueBytes))
  const subject = parseName(cri.children[1]!)
  const spkiNode = cri.children[2]!

  // Extract extensionRequest (1.2.840.113549.1.9.14) from [0] attributes
  let extSeqNode: Asn1Node | undefined
  const attrsNode = cri.children.find((c) => c.tagClass === 'context' && c.tagNumber === 0)
  for (const attr of attrsNode?.children ?? []) {
    const attrOid = attr.children?.[0]?.oid
    if (attrOid === '1.2.840.113549.1.9.14') {
      const attrValSet = attr.children?.[1]
      extSeqNode = attrValSet?.children?.[0]
    }
  }

  const sigOid = sigAlgNode?.children?.[0]?.oid ?? ''
  const [publicKey, fingerprints] = await Promise.all([
    buildPublicKeyInfo(spkiNode),
    computeFingerprints(der),
  ])

  return {
    kind: 'csr',
    index,
    version: `v${versionInt + 1}`,
    signatureAlgorithm: sigOid ? oidLabel(sigOid) : '未知',
    subject: subject.entries,
    subjectDn: subject.dn || '（空）',
    commonName: subject.cn || subject.dn || `CSR #${index + 1}`,
    publicKey,
    extensions: parseExtensionsSequence(extSeqNode),
    fingerprints,
    derSize: der.byteLength,
    pem: formatPem(der, 'CERTIFICATE REQUEST'),
    asn1,
  }
}

export async function parseDocumentsFromText(input: string): Promise<ParsedDocument[]> {
  const trimmed = input.trim()
  if (!trimmed) return []

  const blocks = extractPemBlocks(trimmed)
  if (blocks.length > 0) {
    const docs: ParsedDocument[] = []
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i]!
      const label = b.label.toUpperCase()
      if (label.includes('CERTIFICATE REQUEST')) {
        docs.push(await parseCsr(b.der, i))
      } else if (label.includes('CERTIFICATE')) {
        docs.push(await parseX509Certificate(b.der, i))
      }
    }
    if (docs.length > 0) return docs
    throw new Error(
      `检测到 PEM 类型「${blocks[0]!.label}」，它不是 X.509 证书或 CSR；如需解析密钥，请切换到「PEM ↔ JWK 互转」标签页。`,
    )
  }

  // Try raw Base64 DER fallback
  const compact = trimmed.replace(/\s+/g, '')
  if (/^[A-Za-z0-9+/=_-]{40,}$/.test(compact)) {
    const der = base64ToBytes(compact)
    return [await parseDerAuto(der)]
  }

  throw new Error('未识别到 X.509 证书或 CSR（请粘贴 PEM 文本、Base64 DER 或拖入 .crt / .cer / .pem / .der / .csr 文件）')
}

export async function parseDerAuto(der: Uint8Array): Promise<ParsedDocument> {
  // Try X.509 certificate first, fall back to CSR
  try {
    return await parseX509Certificate(der, 0)
  } catch {
    return await parseCsr(der, 0)
  }
}

export function analyzeCertificateChain(docs: ParsedDocument[]): ChainLinkStatus[] {
  const links: ChainLinkStatus[] = []
  for (let i = 0; i < docs.length - 1; i++) {
    const child = docs[i]
    const parent = docs[i + 1]
    if (child?.kind !== 'certificate' || parent?.kind !== 'certificate') {
      links.push({ valid: false, note: '非证书节点' })
      continue
    }
    const dnMatch = child.issuerDn === parent.subjectDn
    const akiSkiMatch =
      !child.extensions.aki || !parent.extensions.ski || child.extensions.aki === parent.extensions.ski
    if (dnMatch && akiSkiMatch) {
      links.push({ valid: true, note: 'Issuer DN 与 AKI/SKI 链式匹配' })
    } else if (dnMatch) {
      links.push({ valid: false, note: 'Issuer DN 一致，但 AKI 与上级 SKI 不匹配' })
    } else {
      links.push({ valid: false, note: '上下级 Issuer / Subject 不连续' })
    }
  }
  return links
}
