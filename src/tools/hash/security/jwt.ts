import { pemToJwk, parseJwksInput, stripPrivateJwkFields, formatPem } from '../cert/jwk'
import { base64url, unbase64url, unbase64, utf8, text, requireCrypto, jsonObject } from './bytes'

export const JWT_ALGORITHMS = [
  'HS256', 'HS384', 'HS512',
  'RS256', 'RS384', 'RS512',
  'PS256', 'PS384', 'PS512',
  'ES256', 'ES384', 'ES512',
] as const
export type JwtAlgorithm = typeof JWT_ALGORITHMS[number]
export type JwtKeyFormat = 'text' | 'base64' | 'hex' | 'jwk' | 'pem'
export interface JwtKeyInput { value: string; format: JwtKeyFormat }
const hashes = { '256': 'SHA-256', '384': 'SHA-384', '512': 'SHA-512' } as const
const curves = { ES256: 'P-256', ES384: 'P-384', ES512: 'P-521' } as const
const signatureSizes = { ES256: 64, ES384: 96, ES512: 132 } as const
export const isJwtAlgorithm = (value: unknown): value is JwtAlgorithm => JWT_ALGORITHMS.includes(value as JwtAlgorithm)
const hash = (alg: JwtAlgorithm) => hashes[alg.slice(2) as keyof typeof hashes]
const isRsaAlg = (alg: JwtAlgorithm) => alg.startsWith('RS') || alg.startsWith('PS')

export function decodeJwt(token: string) {
  const normalized = token.trim().replace(/^Bearer\s+/i, '').trim()
  const parts = normalized.split('.')
  if (parts.length !== 3 || !parts[0] || !parts[1]) throw new Error('JWT 需包含 header.payload.signature 三段')
  const header = jsonObject(text.decode(unbase64url(parts[0])), 'Header')
  const payload = jsonObject(text.decode(unbase64url(parts[1])), 'Payload')
  const signature = unbase64url(parts[2]!)
  return { header, payload, signature, signingInput: utf8.encode(`${parts[0]}.${parts[1]}`) }
}
function checkHeader(header: Record<string, unknown>, expected: JwtAlgorithm) {
  if (!isJwtAlgorithm(expected) || header.alg !== expected) throw new Error('Token 算法与选定算法不一致，或算法不受支持；不接受 alg=none')
  if (header.crit !== undefined || (header.b64 !== undefined && header.b64 !== true)) throw new Error('暂不支持 crit / 非 Base64URL Payload 扩展')
}
function selectJwkFromInput(raw: string, alg: JwtAlgorithm, headerKid?: unknown): JsonWebKey {
  const { keys, isJwks } = parseJwksInput(raw)
  if (!isJwks) return keys[0]!
  if (typeof headerKid === 'string' && headerKid) {
    const matched = keys.find((k) => k.kid === headerKid)
    if (!matched) throw new Error(`JWKS 中未找到 kid="${headerKid}" 对应的密钥`)
    return matched
  }
  if (keys.length === 1) return keys[0]!
  const expectedKty = alg.startsWith('HS') ? 'oct' : isRsaAlg(alg) ? 'RSA' : 'EC'
  const byAlgOrKty = keys.filter((k) => (!k.alg || k.alg === alg) && k.kty === expectedKty && (!k.use || k.use === 'sig'))
  if (byAlgOrKty.length === 1) return byAlgOrKty[0]!
  throw new Error('JWKS 包含多个密钥：请确保 Token Header 携带 kid，或仅粘贴单个 JWK')
}
async function importJwtKey(input: JwtKeyInput, alg: JwtAlgorithm, usage: 'sign' | 'verify', headerKid?: unknown) {
  const subtle = requireCrypto()
  if (!input.value) throw new Error('请输入 Secret / PEM / JWK')
  let jwk: JsonWebKey | undefined
  if (input.format === 'jwk') {
    jwk = selectJwkFromInput(input.value, alg, headerKid)
    if (jwk.alg && jwk.alg !== alg) throw new Error('JWK 的 alg 与选定算法不一致')
    if (jwk.use && jwk.use !== 'sig') throw new Error('JWK use 必须为 sig')
    if (jwk.key_ops && (!Array.isArray(jwk.key_ops) || !jwk.key_ops.includes(usage))) throw new Error(`JWK key_ops 不允许 ${usage}`)
  } else if (input.format === 'pem') {
    if (alg.startsWith('HS')) throw new Error('HMAC 仅接受共享 Secret / oct JWK，不能使用非对称公钥作为 Secret')
    jwk = (await pemToJwk(input.value)).jwk
    delete jwk.alg
  }
  if (alg.startsWith('HS')) {
    if (jwk && (jwk.kty !== 'oct' || !jwk.k)) throw new Error('HMAC 需要 oct 类型的 JWK')
    if (!jwk && /-----BEGIN |^\s*\{/.test(input.value)) throw new Error('请使用共享 Secret，不可将 PEM / JWK 当作文本 Secret')
    let secret: Uint8Array<ArrayBuffer>
    if (jwk) secret = unbase64url(jwk.k!)
    else if (input.format === 'base64') secret = unbase64(input.value)
    else if (input.format === 'hex') {
      const clean = input.value.replace(/\s/g, '')
      if (!/^(?:[0-9a-fA-F]{2})+$/.test(clean)) throw new Error('Hex Secret 需为完整的十六进制字节')
      secret = Uint8Array.from(clean.match(/../g)!, (b) => parseInt(b, 16))
    } else secret = utf8.encode(input.value)
    if (!secret.length) throw new Error('Secret 不可为空')
    const weak = secret.length * 8 < Number(alg.slice(2))
    if (weak && usage === 'sign') throw new Error(`${alg} 签发至少需要 ${Number(alg.slice(2)) / 8} 字节的 Secret，可点击生成测试密钥`)
    return { key: await subtle.importKey('raw', secret, { name: 'HMAC', hash: hash(alg) }, false, [usage]), weak }
  }
  if (!jwk) throw new Error('RS / PS / ES 算法需选择 PEM 或 JWK 密钥格式')
  if (isRsaAlg(alg) && jwk.kty !== 'RSA') throw new Error(`${alg.slice(0, 2)} 算法需要 RSA 密钥`)
  if (alg.startsWith('ES') && (jwk.kty !== 'EC' || jwk.crv !== curves[alg as keyof typeof curves])) throw new Error(`${alg} 需要 ${curves[alg as keyof typeof curves]} EC 密钥`)
  if (usage === 'sign' && !jwk.d) throw new Error('签发 Token 需要私钥')
  const material = usage === 'verify' ? stripPrivateJwkFields(jwk) : { ...jwk }
  delete material.alg
  const params = alg.startsWith('RS')
    ? { name: 'RSASSA-PKCS1-v1_5', hash: hash(alg) }
    : alg.startsWith('PS')
      ? { name: 'RSA-PSS', hash: hash(alg) }
      : { name: 'ECDSA', namedCurve: curves[alg as keyof typeof curves] }
  const key = await subtle.importKey('jwk', material, params, false, [usage])
  if (isRsaAlg(alg) && (key.algorithm as RsaKeyAlgorithm).modulusLength < 2048) throw new Error('RSA 密钥至少需要 2048 位')
  return { key, weak: false }
}
const signingParams = (alg: JwtAlgorithm) => {
  if (alg.startsWith('ES')) return { name: 'ECDSA', hash: hash(alg) }
  if (alg.startsWith('PS')) return { name: 'RSA-PSS', saltLength: Number(alg.slice(2)) / 8 }
  return { name: alg.startsWith('HS') ? 'HMAC' : 'RSASSA-PKCS1-v1_5' }
}

/** Verify the selected algorithm using only the supplied local key; token key URLs are never fetched. */
export async function verifyJwt(token: string, alg: JwtAlgorithm, input: JwtKeyInput) {
  const decoded = decodeJwt(token)
  checkHeader(decoded.header, alg)
  const { key, weak } = await importJwtKey(input, alg, 'verify', decoded.header.kid)
  if (alg.startsWith('ES') && decoded.signature.length !== signatureSizes[alg as keyof typeof signatureSizes]) return { valid: false, weak }
  const valid = await requireCrypto().verify(signingParams(alg), key, decoded.signature, decoded.signingInput)
  return { valid, weak }
}
export async function signJwt(headerJson: string, payloadJson: string, alg: JwtAlgorithm, input: JwtKeyInput): Promise<string> {
  const header = jsonObject(headerJson, 'Header')
  jsonObject(payloadJson, 'Payload')
  checkHeader(header, alg)
  const { key } = await importJwtKey(input, alg, 'sign', header.kid)
  // Preserve the supplied JSON bytes, including integers beyond JavaScript's safe numeric range.
  const body = `${base64url(utf8.encode(headerJson))}.${base64url(utf8.encode(payloadJson))}`
  const signature = await requireCrypto().sign(signingParams(alg), key, utf8.encode(body))
  return `${body}.${base64url(new Uint8Array(signature))}`
}
export function validateJwtClaims(payload: Record<string, unknown>, { now = Date.now() / 1000, tolerance = 0, issuer = '', audience = '' } = {}): string[] {
  if (!Number.isFinite(now) || !Number.isFinite(tolerance) || tolerance < 0) throw new Error('校验时间 / 容差无效')
  const errors: string[] = []
  for (const field of ['exp', 'nbf', 'iat']) if (payload[field] !== undefined && (typeof payload[field] !== 'number' || !Number.isFinite(payload[field]))) errors.push(`${field} 需为 NumericDate 数字`)
  if (typeof payload.exp === 'number' && now - tolerance >= payload.exp) errors.push('Token 已过期')
  if (typeof payload.nbf === 'number' && now + tolerance < payload.nbf) errors.push('Token 尚未生效')
  if (issuer && payload.iss !== issuer) errors.push('issuer (iss) 不匹配')
  if (audience && payload.aud !== audience && !(Array.isArray(payload.aud) && payload.aud.includes(audience))) errors.push('audience (aud) 不匹配')
  return errors
}
export async function generateJwtKey(alg: JwtAlgorithm) {
  if (alg.startsWith('HS')) {
    const value = base64url(crypto.getRandomValues(new Uint8Array(Number(alg.slice(2)) / 8)))
    return { privateKey: value, publicKey: '', format: 'text' as JwtKeyFormat }
  }
  const params = isRsaAlg(alg)
    ? { name: alg.startsWith('PS') ? 'RSA-PSS' : 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: hash(alg) }
    : { name: 'ECDSA', namedCurve: curves[alg as keyof typeof curves] }
  const pair = await requireCrypto().generateKey(params, true, ['sign', 'verify']) as CryptoKeyPair
  const [priv, pub] = await Promise.all([crypto.subtle.exportKey('pkcs8', pair.privateKey), crypto.subtle.exportKey('spki', pair.publicKey)])
  return { privateKey: formatPem(new Uint8Array(priv), 'PRIVATE KEY'), publicKey: formatPem(new Uint8Array(pub), 'PUBLIC KEY'), format: 'pem' as JwtKeyFormat }
}
