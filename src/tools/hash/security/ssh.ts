import { md5Bytes } from '@/core/crypto/md5'
import { formatPem, pemToJwk } from '../cert/jwk'
import { base64, unbase64, unbase64url, concat, utf8, text, requireCrypto, jsonObject } from './bytes'

export type SshAlgorithm = 'Ed25519' | 'RSA'
const u32 = (value: number) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, value); return b }
const field = (bytes: Uint8Array) => concat(u32(bytes.length), bytes)
const string = (value: string) => field(utf8.encode(value))
function mpint(value: string): Uint8Array<ArrayBuffer> {
  let bytes = unbase64url(value)
  while (bytes.length && bytes[0] === 0) bytes = bytes.slice(1)
  return field(bytes[0]! & 128 ? concat(new Uint8Array([0]), bytes) : bytes)
}
const ECDSA_CURVES = {
  'P-256': { type: 'ecdsa-sha2-nistp256', curve: 'nistp256', coordBytes: 32, bits: 256 },
  'P-384': { type: 'ecdsa-sha2-nistp384', curve: 'nistp384', coordBytes: 48, bits: 384 },
  'P-521': { type: 'ecdsa-sha2-nistp521', curve: 'nistp521', coordBytes: 66, bits: 521 },
} as const
function padCoord(bytes: Uint8Array, len: number): Uint8Array<ArrayBuffer> {
  if (bytes.length === len) return concat(bytes)
  if (bytes.length > len) return concat(bytes.subarray(bytes.length - len))
  const out = new Uint8Array(len)
  out.set(bytes, len - bytes.length)
  return out
}
export function sshPublicBlob(jwk: JsonWebKey): Uint8Array<ArrayBuffer> {
  if (jwk.kty === 'OKP' && jwk.crv === 'Ed25519' && jwk.x) return concat(string('ssh-ed25519'), field(unbase64url(jwk.x)))
  if (jwk.kty === 'RSA' && jwk.e && jwk.n) return concat(string('ssh-rsa'), mpint(jwk.e), mpint(jwk.n))
  if (jwk.kty === 'EC' && jwk.crv && jwk.x && jwk.y && jwk.crv in ECDSA_CURVES) {
    const meta = ECDSA_CURVES[jwk.crv as keyof typeof ECDSA_CURVES]
    const x = padCoord(unbase64url(jwk.x), meta.coordBytes)
    const y = padCoord(unbase64url(jwk.y), meta.coordBytes)
    return concat(string(meta.type), string(meta.curve), field(concat(new Uint8Array([4]), x, y)))
  }
  throw new Error('仅支持 Ed25519 / RSA / ECDSA(P-256/384/521) 公钥')
}
/** OpenSSH openssh-key-v1 with cipher/kdf=none; Ed25519 stores seed || public, not PKCS#8. */
function openSshPrivate(jwk: JsonWebKey, publicBlob: Uint8Array, comment: string): string {
  const check = crypto.getRandomValues(new Uint8Array(4))
  let material: Uint8Array
  if (jwk.kty === 'OKP' && jwk.d && jwk.x) {
    material = concat(string('ssh-ed25519'), field(unbase64url(jwk.x)), field(concat(unbase64url(jwk.d), unbase64url(jwk.x))))
  } else if (jwk.kty === 'RSA' && jwk.n && jwk.e && jwk.d && jwk.qi && jwk.p && jwk.q) {
    material = concat(string('ssh-rsa'), ...[jwk.n, jwk.e, jwk.d, jwk.qi, jwk.p, jwk.q].map(mpint))
  } else throw new Error('私钥字段不完整')
  const inner = concat(check, check, material, string(comment))
  const padding = Uint8Array.from({ length: 8 - inner.length % 8 }, (_, i) => i + 1)
  const bytes = concat(utf8.encode('openssh-key-v1\0'), string('none'), string('none'), string(''), u32(1), field(publicBlob), field(concat(inner, padding)))
  return formatPem(bytes, 'OPENSSH PRIVATE KEY') + '\n'
}
export async function generateSshKey(algorithm: SshAlgorithm, bits = 3072, comment = 'devbox-local') {
  if (!['Ed25519', 'RSA'].includes(algorithm)) throw new Error('不支持的密钥算法')
  if (!Number.isInteger(bits) || ![2048, 3072, 4096].includes(bits)) throw new Error('RSA 位数需为 2048 / 3072 / 4096')
  if (comment.length > 256 || /[\r\n\0]/.test(comment)) throw new Error('注释最多 256 字符，且不可包含换行或 NUL')
  const params = algorithm === 'Ed25519' ? { name: 'Ed25519' } : { name: 'RSASSA-PKCS1-v1_5', modulusLength: bits, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }
  const pair = await requireCrypto().generateKey(params, true, ['sign', 'verify']) as CryptoKeyPair
  const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey)
  const blob = sshPublicBlob(jwk)
  const publicKey = `${algorithm === 'Ed25519' ? 'ssh-ed25519' : 'ssh-rsa'} ${base64(blob)}${comment ? ` ${comment}` : ''}`
  return {
    algorithm, publicKey, privateKey: openSshPrivate(jwk, blob, comment),
    pkcs8: formatPem(new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey)), 'PRIVATE KEY'),
    fingerprint: await fingerprintSsh(publicKey),
  }
}
function readPublic(blob: Uint8Array) {
  let offset = 0
  function take() {
    if (offset + 4 > blob.length) throw new Error('SSH 公钥已截断')
    const length = new DataView(blob.buffer, blob.byteOffset + offset, 4).getUint32(0)
    offset += 4
    if (length > blob.length - offset) throw new Error('SSH 字段长度越界')
    const bytes = blob.slice(offset, offset + length)
    offset += length
    return bytes
  }
  const type = text.decode(take())
  let bits: number
  if (type === 'ssh-ed25519') {
    if (take().length !== 32) throw new Error('Ed25519 公钥必须为 32 字节')
    bits = 256
  } else if (type === 'ssh-rsa') {
    const exponent = take(), modulus = take()
    const positive = (bytes: Uint8Array) => bytes.length > 0 && !(bytes[0]! & 128) && !(bytes.length > 1 && bytes[0] === 0 && !(bytes[1]! & 128)) && bytes.some((b) => b !== 0)
    if (!positive(exponent) || !positive(modulus) || !(exponent[exponent.length - 1]! & 1) || !(modulus[modulus.length - 1]! & 1)) throw new Error('RSA mpint 编码 / 参数无效')
    const n = modulus[0] === 0 ? modulus.subarray(1) : modulus
    bits = (n.length - 1) * 8 + (32 - Math.clz32(n[0]!))
  } else if (type === 'ecdsa-sha2-nistp256' || type === 'ecdsa-sha2-nistp384' || type === 'ecdsa-sha2-nistp521') {
    const curve = text.decode(take())
    const point = take()
    const expected = Object.values(ECDSA_CURVES).find((c) => c.type === type)!
    if (curve !== expected.curve || point.length !== 1 + expected.coordBytes * 2 || point[0] !== 4) {
      throw new Error('ECDSA 公钥曲线或坐标长度无效')
    }
    bits = expected.bits
  } else throw new Error('仅支持 ssh-ed25519 / ssh-rsa / ecdsa-sha2-nistp256/384/521 公钥，暂不支持 SSH 证书')
  if (offset !== blob.length) throw new Error('SSH 公钥包含多余数据')
  return { type, bits }
}
function extractOpenSshPublicBlob(pem: string): Uint8Array<ArrayBuffer> {
  const match = /-----BEGIN OPENSSH PRIVATE KEY-----([\s\S]*?)-----END OPENSSH PRIVATE KEY-----/.exec(pem)
  if (!match) throw new Error('未检测到有效的 OPENSSH PRIVATE KEY')
  const raw = unbase64(match[1]!)
  const magic = utf8.encode('openssh-key-v1\0')
  if (raw.length < magic.length + 16 || raw.subarray(0, magic.length).some((b, i) => b !== magic[i])) {
    throw new Error('OPENSSH PRIVATE KEY 格式头部无效')
  }
  let offset = magic.length
  const take = () => {
    if (offset + 4 > raw.length) throw new Error('OPENSSH PRIVATE KEY 已截断')
    const len = new DataView(raw.buffer, raw.byteOffset + offset, 4).getUint32(0)
    offset += 4
    if (len > raw.length - offset) throw new Error('OPENSSH PRIVATE KEY 字段越界')
    const slice = raw.slice(offset, offset + len)
    offset += len
    return slice
  }
  take() // ciphername
  take() // kdfname
  take() // kdfoptions
  if (offset + 4 > raw.length) throw new Error('OPENSSH PRIVATE KEY 缺少密钥数量')
  const keyCount = new DataView(raw.buffer, raw.byteOffset + offset, 4).getUint32(0)
  offset += 4
  if (keyCount < 1) throw new Error('OPENSSH PRIVATE KEY 不包含公钥')
  return take()
}
function parseOpenSshKeyLine(value: string): { declared: string; blob: Uint8Array<ArrayBuffer> } {
  const direct = /^(ssh-ed25519|ssh-rsa|ecdsa-sha2-nistp(?:256|384|521))\s+([A-Za-z0-9+/]+={0,2})(?:[ \t]+[^\r\n]*)?$/.exec(value)
  if (direct) return { declared: direct[1]!, blob: unbase64(direct[2]!) }
  // Support authorized_keys lines carrying leading options (e.g. no-pty,command="..." ssh-ed25519 AAAA... comment)
  if (!/^(ssh-|ecdsa-|sk-)/.test(value)) {
    const withOptions = /(?:^|[ \t])(ssh-ed25519|ssh-rsa|ecdsa-sha2-nistp(?:256|384|521))[ \t]+([A-Za-z0-9+/]+={0,2})(?:[ \t]+[^\r\n]*)?$/.exec(value)
    if (withOptions) return { declared: withOptions[1]!, blob: unbase64(withOptions[2]!) }
  }
  throw new Error('请粘贴一行 OpenSSH 公钥、OPENSSH PRIVATE KEY，或 PEM / JWK 公钥')
}
export async function fingerprintSsh(input: string) {
  const value = input.trim()
  if (value.length > 128 * 1024) throw new Error('公钥输入过大')
  let blob: Uint8Array<ArrayBuffer>, declared = ''
  if (/^-----BEGIN OPENSSH PRIVATE KEY-----/.test(value)) blob = extractOpenSshPublicBlob(value)
  else if (value.startsWith('-----BEGIN')) blob = sshPublicBlob((await pemToJwk(value)).publicJwk)
  else if (value.startsWith('{')) blob = sshPublicBlob(jsonObject(value, 'JWK') as JsonWebKey)
  else {
    const parsedLine = parseOpenSshKeyLine(value)
    declared = parsedLine.declared
    blob = parsedLine.blob
  }
  const { type, bits } = readPublic(blob)
  if (declared && type !== declared) throw new Error('公钥前缀与内部算法不一致')
  const digest = new Uint8Array(await requireCrypto().digest('SHA-256', blob))
  return { type, bits, sha256: `SHA256:${base64(digest).replace(/=+$/, '')}`, md5: `MD5:${md5Bytes(blob).match(/../g)!.join(':')}`, publicKey: `${type} ${base64(blob)}` }
}
export function matchesSshFingerprint(actual: { sha256: string; md5: string }, expected: string): boolean {
  const value = expected.trim()
  if (!value) return false
  if (/^SHA256:/i.test(value)) return actual.sha256.slice(7) === value.slice(7).replace(/=+$/, '')
  if (/^MD5:/i.test(value)) return actual.md5.toLowerCase() === value.toLowerCase()
  const actualSha = actual.sha256.slice(7)
  if (/^[A-Za-z0-9+/]{43}=?$/.test(value)) return actualSha === value.replace(/=+$/, '')
  const actualMd5Hex = actual.md5.slice(4).toLowerCase()
  if (/^(?:[0-9a-f]{2}:){15}[0-9a-f]{2}$/i.test(value)) return actualMd5Hex === value.toLowerCase()
  if (/^[0-9a-f]{32}$/i.test(value)) return actualMd5Hex.replace(/:/g, '') === value.toLowerCase()
  return false
}
