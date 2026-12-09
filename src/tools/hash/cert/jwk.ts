import {
  bytesToHex,
  decodeOid,
  encodeBitString,
  encodeNull,
  encodeOctetString,
  encodeOid,
  encodeSequence,
  encodeSmallInt,
  parseAsn1,
  type Asn1Node,
} from './asn1'
import { curveNameFromOid, oidFromCurveName } from './oids'

export interface ExtendedJwk extends JsonWebKey {
  kid?: string
}

export interface PemBlock {
  label: string
  der: Uint8Array
  rawPem: string
}

export interface JwkConversionResult {
  jwk: ExtendedJwk
  publicJwk: ExtendedJwk
  kid: string
  isPrivate: boolean
  algorithm: string
  keySize: string
  spkiPem?: string
  pkcs8Pem?: string
  sourceType: string
}

export interface KeyPairMatchResult {
  matched: boolean
  leftType: string
  rightType: string
  leftKid: string
  rightKid: string
  leftAlgorithm: string
  rightAlgorithm: string
  leftFingerprint: string
  rightFingerprint: string
  reason: string
}

export function toBuf(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  return copy
}

export function bytesToBase64(bytes: Uint8Array): string {
  let bin = ''
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!)
  return btoa(bin)
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function base64ToBytes(b64: string): Uint8Array {
  const clean = b64.replace(/[\s\r\n]/g, '').replace(/-/g, '+').replace(/_/g, '/')
  const pad = clean.length % 4 === 0 ? '' : '='.repeat(4 - (clean.length % 4))
  const bin = atob(clean + pad)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

export function formatPem(der: Uint8Array, label: string): string {
  const b64 = bytesToBase64(der)
  const lines: string[] = []
  for (let i = 0; i < b64.length; i += 64) {
    lines.push(b64.slice(i, i + 64))
  }
  return `-----BEGIN ${label}-----\n${lines.join('\n')}\n-----END ${label}-----`
}

export function extractPemBlocks(text: string): PemBlock[] {
  const regex = /-----BEGIN ([A-Z0-9 ]+)-----([\s\S]*?)-----END \1-----/g
  const blocks: PemBlock[] = []
  let m: RegExpExecArray | null
  while ((m = regex.exec(text)) !== null) {
    const label = m[1]!.trim()
    const body = m[2]!.replace(/\s+/g, '')
    if (!body) continue
    try {
      blocks.push({
        label,
        der: base64ToBytes(body),
        rawPem: m[0],
      })
    } catch {
      // Ignore malformed PEM block and let caller handle
    }
  }
  return blocks
}

export function containsPrivateKeyMaterial(text: string): boolean {
  const trimmed = text.trim()
  if (!trimmed) return false
  if (/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/.test(trimmed)) return true
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    if (/"kty"\s*:/.test(trimmed) && /"d"\s*:\s*"[^"]+"/.test(trimmed)) return true
  }
  return false
}

// ---------------------------------------------------------------------------
// RFC 7638 JWK Thumbprint (kid)
// ---------------------------------------------------------------------------

export async function computeJwkThumbprint(jwk: JsonWebKey): Promise<string> {
  let canonicalObj: Record<string, string>
  if (jwk.kty === 'RSA' && jwk.e && jwk.n) {
    canonicalObj = { e: jwk.e, kty: 'RSA', n: jwk.n }
  } else if (jwk.kty === 'EC' && jwk.crv && jwk.x && jwk.y) {
    canonicalObj = { crv: jwk.crv, kty: 'EC', x: jwk.x, y: jwk.y }
  } else if (jwk.kty === 'OKP' && jwk.crv && jwk.x) {
    canonicalObj = { crv: jwk.crv, kty: 'OKP', x: jwk.x }
  } else if (jwk.kty === 'oct' && jwk.k) {
    canonicalObj = { k: jwk.k, kty: 'oct' }
  } else {
    throw new Error(`无法计算 JWK Thumbprint：缺少必要字段（kty=${jwk.kty ?? '未知'}）`)
  }
  const canonicalJson = JSON.stringify(canonicalObj)
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonicalJson))
  return bytesToBase64Url(new Uint8Array(hash))
}

export function stripPrivateJwkFields(jwk: ExtendedJwk): ExtendedJwk {
  const pub: ExtendedJwk = { ...jwk }
  delete pub.d
  delete pub.p
  delete pub.q
  delete pub.dp
  delete pub.dq
  delete pub.qi
  delete pub.oth
  delete pub.key_ops
  delete pub.ext
  return pub
}

export function describeJwk(jwk: JsonWebKey): { algorithm: string; keySize: string; isPrivate: boolean } {
  const isPrivate = Boolean(jwk.d)
  if (jwk.kty === 'RSA' && jwk.n) {
    const modBytes = base64ToBytes(jwk.n)
    // Trim potential leading zero byte
    const start = modBytes[0] === 0 ? 1 : 0
    const bits = (modBytes.length - start) * 8
    return { algorithm: 'RSA', keySize: `${bits} bit`, isPrivate }
  }
  if (jwk.kty === 'EC') {
    const crv = jwk.crv ?? '未知曲线'
    return { algorithm: 'ECDSA', keySize: crv, isPrivate }
  }
  if (jwk.kty === 'OKP') {
    const crv = jwk.crv ?? 'Ed25519'
    return { algorithm: crv, keySize: crv === 'Ed25519' ? '256 bit' : crv, isPrivate }
  }
  return { algorithm: jwk.kty ?? '未知', keySize: '—', isPrivate }
}

// ---------------------------------------------------------------------------
// ASN.1 Wrapping helpers for PKCS#1 RSA & SEC1 EC -> SPKI / PKCS#8
// ---------------------------------------------------------------------------

function wrapPkcs1PublicToSpki(pkcs1Der: Uint8Array): Uint8Array {
  const algId = encodeSequence(encodeOid('1.2.840.113549.1.1.1'), encodeNull())
  return encodeSequence(algId, encodeBitString(pkcs1Der))
}

function wrapPkcs1PrivateToPkcs8(pkcs1Der: Uint8Array): Uint8Array {
  const algId = encodeSequence(encodeOid('1.2.840.113549.1.1.1'), encodeNull())
  return encodeSequence(encodeSmallInt(0), algId, encodeOctetString(pkcs1Der))
}

function wrapSec1EcPrivateToPkcs8(sec1Der: Uint8Array): Uint8Array {
  // ECPrivateKey ::= SEQUENCE { version INTEGER(1), privateKey OCTET STRING, [0] parameters OID OPTIONAL, [1] publicKey BIT STRING OPTIONAL }
  const root = parseAsn1(sec1Der, false)
  if (!root.children || root.children.length < 2) {
    throw new Error('SEC1 EC PRIVATE KEY 结构无效')
  }
  let curveOid = ''
  for (const child of root.children) {
    if (child.tagClass === 'context' && child.tagNumber === 0 && child.children?.[0]?.oid) {
      curveOid = child.children[0].oid
    }
  }
  if (!curveOid) {
    // Infer P-256 / P-384 / P-521 by private key octet length
    const privOctet = root.children[1]!
    if (privOctet.valueBytes.length <= 32) curveOid = oidFromCurveName('P-256')!
    else if (privOctet.valueBytes.length <= 48) curveOid = oidFromCurveName('P-384')!
    else curveOid = oidFromCurveName('P-521')!
  }
  const algId = encodeSequence(encodeOid('1.2.840.10045.2.1'), encodeOid(curveOid))
  return encodeSequence(encodeSmallInt(0), algId, encodeOctetString(sec1Der))
}

// ---------------------------------------------------------------------------
// Inspect SPKI / PKCS#8 Algorithm OID to pick Web Crypto import params
// ---------------------------------------------------------------------------

interface DetectedKeyAlgo {
  kty: 'RSA' | 'EC' | 'OKP'
  curve?: string
  oid: string
}

function detectAlgorithmFromSpki(spkiDer: Uint8Array): DetectedKeyAlgo {
  const root = parseAsn1(spkiDer, false)
  const algSeq = root.children?.[0]
  const oidNode = algSeq?.children?.[0]
  if (!oidNode?.oid) throw new Error('无法从 SPKI 公钥中读取算法 OID')
  const oid = oidNode.oid
  if (oid === '1.2.840.113549.1.1.1' || oid === '1.2.840.113549.1.1.10') {
    return { kty: 'RSA', oid }
  }
  if (oid === '1.2.840.10045.2.1') {
    const curveNode = algSeq?.children?.[1]
    const curve = curveNode?.oid ? curveNameFromOid(curveNode.oid) : 'P-256'
    return { kty: 'EC', curve, oid }
  }
  if (oid === '1.3.101.112') return { kty: 'OKP', curve: 'Ed25519', oid }
  if (oid === '1.3.101.110') return { kty: 'OKP', curve: 'X25519', oid }
  throw new Error(`暂不支持该公钥算法 OID: ${oid}`)
}

function detectAlgorithmFromPkcs8(pkcs8Der: Uint8Array): DetectedKeyAlgo {
  const root = parseAsn1(pkcs8Der, false)
  const algSeq = root.children?.[1]
  const oidNode = algSeq?.children?.[0]
  if (!oidNode?.oid) throw new Error('无法从 PKCS#8 私钥中读取算法 OID')
  const oid = oidNode.oid
  if (oid === '1.2.840.113549.1.1.1' || oid === '1.2.840.113549.1.1.10') {
    return { kty: 'RSA', oid }
  }
  if (oid === '1.2.840.10045.2.1') {
    const curveNode = algSeq?.children?.[1]
    const curve = curveNode?.oid ? curveNameFromOid(curveNode.oid) : 'P-256'
    return { kty: 'EC', curve, oid }
  }
  if (oid === '1.3.101.112') return { kty: 'OKP', curve: 'Ed25519', oid }
  throw new Error(`暂不支持该私钥算法 OID: ${oid}`)
}

function getWebCryptoImportParams(
  algo: DetectedKeyAlgo,
  isPrivate: boolean,
): { importAlgo: AlgorithmIdentifier | RsaHashedImportParams | EcKeyImportParams; usages: KeyUsage[] } {
  if (algo.kty === 'RSA') {
    return {
      importAlgo: { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      usages: isPrivate ? ['sign'] : ['verify'],
    }
  }
  if (algo.kty === 'EC') {
    if (algo.curve !== 'P-256' && algo.curve !== 'P-384' && algo.curve !== 'P-521') {
      throw new Error(`浏览器 Web Crypto 暂不支持曲线 ${algo.curve}（支持 P-256 / P-384 / P-521）`)
    }
    return {
      importAlgo: { name: 'ECDSA', namedCurve: algo.curve },
      usages: isPrivate ? ['sign'] : ['verify'],
    }
  }
  if (algo.kty === 'OKP' && algo.curve === 'Ed25519') {
    return {
      importAlgo: { name: 'Ed25519' },
      usages: isPrivate ? ['sign'] : ['verify'],
    }
  }
  throw new Error(`暂不支持的密钥算法: ${algo.kty} ${algo.curve ?? ''}`)
}

export function extractSpkiFromCertificateDer(certDer: Uint8Array): Uint8Array {
  const root = parseAsn1(certDer, false)
  const tbs = root.children?.[0]
  if (!tbs?.children || tbs.children.length < 6) {
    throw new Error('X.509 证书结构不完整，无法提取公钥')
  }
  let idx = 0
  if (tbs.children[0]?.tagClass === 'context' && tbs.children[0].tagNumber === 0) {
    idx = 1 // Skip optional [0] version
  }
  // tbs: [version], serialNumber, signature, issuer, validity, subject, subjectPublicKeyInfo
  const spki = tbs.children[idx + 5]
  if (!spki) throw new Error('证书中未找到 SubjectPublicKeyInfo')
  return spki.rawBytes
}

export function extractSpkiFromCsrDer(csrDer: Uint8Array): Uint8Array {
  const root = parseAsn1(csrDer, false)
  const cri = root.children?.[0]
  if (!cri?.children || cri.children.length < 3) {
    throw new Error('CSR 结构不完整，无法提取公钥')
  }
  // CertificationRequestInfo: version, subject, subjectPKInfo, [0] attributes
  return cri.children[2]!.rawBytes
}

// ---------------------------------------------------------------------------
// Public API: SPKI / PKCS#8 / PEM -> JWK
// ---------------------------------------------------------------------------

export async function spkiDerToJwk(spkiDer: Uint8Array): Promise<JsonWebKey> {
  const detected = detectAlgorithmFromSpki(spkiDer)
  const { importAlgo, usages } = getWebCryptoImportParams(detected, false)
  const key = await crypto.subtle.importKey('spki', toBuf(spkiDer), importAlgo, true, usages)
  const jwk = await crypto.subtle.exportKey('jwk', key)
  delete jwk.key_ops
  delete jwk.ext
  return jwk
}

export async function pkcs8DerToJwk(pkcs8Der: Uint8Array): Promise<{ jwk: JsonWebKey; spkiDer: Uint8Array }> {
  const detected = detectAlgorithmFromPkcs8(pkcs8Der)
  const { importAlgo, usages } = getWebCryptoImportParams(detected, true)
  const privKey = await crypto.subtle.importKey('pkcs8', toBuf(pkcs8Der), importAlgo, true, usages)
  const jwk = await crypto.subtle.exportKey('jwk', privKey)
  delete jwk.key_ops
  delete jwk.ext

  // Derive public SPKI by re-importing public JWK
  const pubJwk = stripPrivateJwkFields(jwk)
  const pubParams = getWebCryptoImportParams(detected, false)
  const pubKey = await crypto.subtle.importKey('jwk', pubJwk, pubParams.importAlgo, true, pubParams.usages)
  const spkiBuf = await crypto.subtle.exportKey('spki', pubKey)
  return { jwk, spkiDer: new Uint8Array(spkiBuf) }
}

export async function pemToJwk(input: string): Promise<JwkConversionResult> {
  const blocks = extractPemBlocks(input)
  if (blocks.length === 0) {
    throw new Error('未检测到有效的 PEM 区块（需包含 -----BEGIN ...----- 与 -----END ...-----）')
  }
  const block = blocks[0]!
  const label = block.label.toUpperCase()

  if (label === 'CERTIFICATE' || label === 'TRUSTED CERTIFICATE' || label === 'X509 CERTIFICATE') {
    const spkiDer = extractSpkiFromCertificateDer(block.der)
    const jwk = await spkiDerToJwk(spkiDer)
    const kid = await computeJwkThumbprint(jwk)
    const meta = describeJwk(jwk)
    return {
      jwk: { ...jwk, kid },
      publicJwk: { ...jwk, kid },
      kid,
      isPrivate: false,
      algorithm: meta.algorithm,
      keySize: meta.keySize,
      spkiPem: formatPem(spkiDer, 'PUBLIC KEY'),
      sourceType: 'X.509 证书（提取公钥）',
    }
  }

  if (label === 'CERTIFICATE REQUEST' || label === 'NEW CERTIFICATE REQUEST') {
    const spkiDer = extractSpkiFromCsrDer(block.der)
    const jwk = await spkiDerToJwk(spkiDer)
    const kid = await computeJwkThumbprint(jwk)
    const meta = describeJwk(jwk)
    return {
      jwk: { ...jwk, kid },
      publicJwk: { ...jwk, kid },
      kid,
      isPrivate: false,
      algorithm: meta.algorithm,
      keySize: meta.keySize,
      spkiPem: formatPem(spkiDer, 'PUBLIC KEY'),
      sourceType: 'CSR 证书请求（提取公钥）',
    }
  }

  if (label === 'PUBLIC KEY') {
    const jwk = await spkiDerToJwk(block.der)
    const kid = await computeJwkThumbprint(jwk)
    const meta = describeJwk(jwk)
    return {
      jwk: { ...jwk, kid },
      publicJwk: { ...jwk, kid },
      kid,
      isPrivate: false,
      algorithm: meta.algorithm,
      keySize: meta.keySize,
      spkiPem: formatPem(block.der, 'PUBLIC KEY'),
      sourceType: 'SPKI 公钥',
    }
  }

  if (label === 'RSA PUBLIC KEY') {
    const spkiDer = wrapPkcs1PublicToSpki(block.der)
    const jwk = await spkiDerToJwk(spkiDer)
    const kid = await computeJwkThumbprint(jwk)
    const meta = describeJwk(jwk)
    return {
      jwk: { ...jwk, kid },
      publicJwk: { ...jwk, kid },
      kid,
      isPrivate: false,
      algorithm: meta.algorithm,
      keySize: meta.keySize,
      spkiPem: formatPem(spkiDer, 'PUBLIC KEY'),
      sourceType: 'PKCS#1 RSA 公钥',
    }
  }

  if (label === 'PRIVATE KEY') {
    const { jwk, spkiDer } = await pkcs8DerToJwk(block.der)
    const kid = await computeJwkThumbprint(jwk)
    const pubJwk = stripPrivateJwkFields(jwk)
    const meta = describeJwk(jwk)
    return {
      jwk: { ...jwk, kid },
      publicJwk: { ...pubJwk, kid },
      kid,
      isPrivate: true,
      algorithm: meta.algorithm,
      keySize: meta.keySize,
      spkiPem: formatPem(spkiDer, 'PUBLIC KEY'),
      pkcs8Pem: formatPem(block.der, 'PRIVATE KEY'),
      sourceType: 'PKCS#8 私钥',
    }
  }

  if (label === 'RSA PRIVATE KEY') {
    const pkcs8Der = wrapPkcs1PrivateToPkcs8(block.der)
    const { jwk, spkiDer } = await pkcs8DerToJwk(pkcs8Der)
    const kid = await computeJwkThumbprint(jwk)
    const pubJwk = stripPrivateJwkFields(jwk)
    const meta = describeJwk(jwk)
    return {
      jwk: { ...jwk, kid },
      publicJwk: { ...pubJwk, kid },
      kid,
      isPrivate: true,
      algorithm: meta.algorithm,
      keySize: meta.keySize,
      spkiPem: formatPem(spkiDer, 'PUBLIC KEY'),
      pkcs8Pem: formatPem(pkcs8Der, 'PRIVATE KEY'),
      sourceType: 'PKCS#1 RSA 私钥',
    }
  }

  if (label === 'EC PRIVATE KEY') {
    const pkcs8Der = wrapSec1EcPrivateToPkcs8(block.der)
    const { jwk, spkiDer } = await pkcs8DerToJwk(pkcs8Der)
    const kid = await computeJwkThumbprint(jwk)
    const pubJwk = stripPrivateJwkFields(jwk)
    const meta = describeJwk(jwk)
    return {
      jwk: { ...jwk, kid },
      publicJwk: { ...pubJwk, kid },
      kid,
      isPrivate: true,
      algorithm: meta.algorithm,
      keySize: meta.keySize,
      spkiPem: formatPem(spkiDer, 'PUBLIC KEY'),
      pkcs8Pem: formatPem(pkcs8Der, 'PRIVATE KEY'),
      sourceType: 'SEC1 EC 私钥',
    }
  }

  if (label === 'ENCRYPTED PRIVATE KEY') {
    throw new Error('检测到加密私钥（ENCRYPTED PRIVATE KEY），当前离线工具暂不支持带密码私钥解密')
  }

  throw new Error(`暂不支持的 PEM 类型：${label}`)
}

// ---------------------------------------------------------------------------
// Public API: JWK / JWKS -> PEM
// ---------------------------------------------------------------------------

export function parseJwksInput(input: string): { keys: ExtendedJwk[]; isJwks: boolean } {
  let obj: unknown
  try {
    obj = JSON.parse(input)
  } catch {
    throw new Error('JWK / JWKS 不是合法的 JSON 格式')
  }
  if (!obj || typeof obj !== 'object') {
    throw new Error('JWK 必须是 JSON 对象')
  }
  const rec = obj as Record<string, unknown>
  if (Array.isArray(rec.keys)) {
    const keys = rec.keys.filter((k): k is ExtendedJwk => Boolean(k && typeof k === 'object'))
    if (keys.length === 0) throw new Error('JWKS 中的 keys 数组为空')
    return { keys, isJwks: true }
  }
  if (typeof rec.kty === 'string') {
    return { keys: [rec as ExtendedJwk], isJwks: false }
  }
  throw new Error('JSON 中缺少 JWK 必填字段 kty（或 JWKS 的 keys 数组）')
}

export async function jwkToPem(jwkInput: ExtendedJwk): Promise<JwkConversionResult> {
  const cleanJwk: ExtendedJwk = { ...jwkInput }
  delete cleanJwk.key_ops
  delete cleanJwk.ext
  const isPrivate = Boolean(cleanJwk.d)

  let detected: DetectedKeyAlgo
  if (cleanJwk.kty === 'RSA') {
    detected = { kty: 'RSA', oid: '1.2.840.113549.1.1.1' }
  } else if (cleanJwk.kty === 'EC') {
    detected = { kty: 'EC', curve: cleanJwk.crv, oid: '1.2.840.10045.2.1' }
  } else if (cleanJwk.kty === 'OKP') {
    detected = { kty: 'OKP', curve: cleanJwk.crv, oid: '1.3.101.112' }
  } else {
    throw new Error(`暂不支持将 kty="${cleanJwk.kty ?? '未知'}" 转为 PEM（支持 RSA / EC / OKP Ed25519）`)
  }

  const pubJwk = stripPrivateJwkFields(cleanJwk)
  const pubParams = getWebCryptoImportParams(detected, false)
  const pubKey = await crypto.subtle.importKey('jwk', pubJwk, pubParams.importAlgo, true, pubParams.usages)
  const spkiBuf = await crypto.subtle.exportKey('spki', pubKey)
  const spkiPem = formatPem(new Uint8Array(spkiBuf), 'PUBLIC KEY')

  let pkcs8Pem: string | undefined
  if (isPrivate) {
    const privParams = getWebCryptoImportParams(detected, true)
    const privKey = await crypto.subtle.importKey('jwk', cleanJwk, privParams.importAlgo, true, privParams.usages)
    const pkcs8Buf = await crypto.subtle.exportKey('pkcs8', privKey)
    pkcs8Pem = formatPem(new Uint8Array(pkcs8Buf), 'PRIVATE KEY')
  }

  const kid = await computeJwkThumbprint(pubJwk)
  const meta = describeJwk(cleanJwk)

  return {
    jwk: { ...cleanJwk, kid: cleanJwk.kid ?? kid },
    publicJwk: { ...pubJwk, kid: pubJwk.kid ?? kid },
    kid,
    isPrivate,
    algorithm: meta.algorithm,
    keySize: meta.keySize,
    spkiPem,
    pkcs8Pem,
    sourceType: isPrivate ? 'JWK 私钥' : 'JWK 公钥',
  }
}

// ---------------------------------------------------------------------------
// Certificate / CSR / Key Pair Matching
// ---------------------------------------------------------------------------

async function extractNormalizedPublic(input: string): Promise<{
  sourceType: string
  kid: string
  algorithm: string
  keySize: string
  spkiSha256: string
}> {
  const trimmed = input.trim()
  if (!trimmed) throw new Error('请输入 PEM 或 JWK 内容')

  let res: JwkConversionResult
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    const { keys } = parseJwksInput(trimmed)
    res = await jwkToPem(keys[0]!)
  } else {
    res = await pemToJwk(trimmed)
  }

  const spkiBlock = extractPemBlocks(res.spkiPem ?? '')[0]
  const hashBuf = spkiBlock
    ? await crypto.subtle.digest('SHA-256', toBuf(spkiBlock.der))
    : await crypto.subtle.digest('SHA-256', new TextEncoder().encode(res.kid))
  const spkiSha256 = bytesToHex(new Uint8Array(hashBuf), ':').toUpperCase()

  return {
    sourceType: res.sourceType,
    kid: res.kid,
    algorithm: `${res.algorithm} (${res.keySize})`,
    keySize: res.keySize,
    spkiSha256,
  }
}

export async function matchCertAndKey(leftInput: string, rightInput: string): Promise<KeyPairMatchResult> {
  const [left, right] = await Promise.all([
    extractNormalizedPublic(leftInput),
    extractNormalizedPublic(rightInput),
  ])
  const matched = left.kid === right.kid && left.spkiSha256 === right.spkiSha256
  return {
    matched,
    leftType: left.sourceType,
    rightType: right.sourceType,
    leftKid: left.kid,
    rightKid: right.kid,
    leftAlgorithm: left.algorithm,
    rightAlgorithm: right.algorithm,
    leftFingerprint: left.spkiSha256,
    rightFingerprint: right.spkiSha256,
    reason: matched
      ? '两者公钥指纹（SPKI SHA-256 与 RFC 7638 Thumbprint）完全一致，配对成功！'
      : '两者公钥指纹不一致，证书/公钥与私钥不匹配。',
  }
}

export function extractSpkiInfoSummary(spkiNode: Asn1Node): { algorithm: string; detail: string } {
  const algSeq = spkiNode.children?.[0]
  const oidNode = algSeq?.children?.[0]
  const oid = oidNode?.oid ?? ''
  const bitStr = spkiNode.children?.[1]

  if (oid === '1.2.840.113549.1.1.1') {
    // Parse RSA modulus bits from BIT STRING
    let bits = ''
    if (bitStr && bitStr.valueBytes.length > 2) {
      try {
        const rsaSeq = parseAsn1(bitStr.valueBytes.subarray(1), false)
        const modNode = rsaSeq.children?.[0]
        if (modNode) {
          const start = modNode.valueBytes[0] === 0 ? 1 : 0
          bits = `${(modNode.valueBytes.length - start) * 8} bit`
        }
      } catch {
        // fallback
      }
    }
    return { algorithm: 'RSA', detail: bits || 'RSA' }
  }
  if (oid === '1.2.840.10045.2.1') {
    const curveOid = algSeq?.children?.[1]?.oid ?? ''
    const curve = curveOid ? curveNameFromOid(curveOid) : '未知曲线'
    return { algorithm: 'ECDSA', detail: curve }
  }
  if (oid === '1.3.101.112') return { algorithm: 'Ed25519', detail: '256 bit' }
  if (oid === '1.3.101.110') return { algorithm: 'X25519', detail: '256 bit' }
  if (oid) return { algorithm: decodeOid(oidNode!.valueBytes), detail: '—' }
  return { algorithm: '未知', detail: '—' }
}
