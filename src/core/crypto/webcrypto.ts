export type HmacAlgo = 'SHA-256' | 'SHA-384' | 'SHA-512'
export type OutputEncoding = 'base64' | 'hex'

const enc = new TextEncoder()
const dec = new TextDecoder()

function bytesToBase64(bytes: Uint8Array): string {
  let bin = ''
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!)
  return btoa(bin)
}

function base64ToBytes(b64: string): Uint8Array {
  const clean = b64.trim().replace(/-/g, '+').replace(/_/g, '/')
  const pad = clean.length % 4 === 0 ? '' : '='.repeat(4 - (clean.length % 4))
  const bin = atob(clean + pad)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

function bytesToHex(bytes: Uint8Array): string {
  let out = ''
  for (let i = 0; i < bytes.length; i++) out += bytes[i]!.toString(16).padStart(2, '0')
  return out
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim().replace(/^0x/i, '').replace(/\s+/g, '')
  if (clean.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(clean)) {
    throw new Error('Hex 格式无效（长度需为偶数且仅含 0-9 / a-f）')
  }
  const out = new Uint8Array(clean.length / 2)
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16)
  }
  return out
}

async function deriveAesKey(passphrase: string, salt: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  const keyMaterial = await crypto.subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: 100_000, hash: 'SHA-256' },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

/**
 * Encrypt plaintext with AES-256-GCM using PBKDF2-SHA256 derived key.
 * Wire format: [version: 1B (0x01)][salt: 16B][iv: 12B][ciphertext + 16B auth tag]
 */
export async function aesGcmEncrypt(
  plaintext: string,
  passphrase: string,
  encoding: OutputEncoding = 'base64',
  aad = '',
): Promise<string> {
  if (!passphrase) throw new Error('请输入密钥 / 口令')
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await deriveAesKey(passphrase, salt)

  const params: AesGcmParams = { name: 'AES-GCM', iv }
  if (aad) params.additionalData = enc.encode(aad)

  const cipherBuf = await crypto.subtle.encrypt(params, key, enc.encode(plaintext))
  const cipherBytes = new Uint8Array(cipherBuf)

  const packed = new Uint8Array(1 + 16 + 12 + cipherBytes.length)
  packed[0] = 0x01
  packed.set(salt, 1)
  packed.set(iv, 17)
  packed.set(cipherBytes, 29)

  return encoding === 'hex' ? bytesToHex(packed) : bytesToBase64(packed)
}

export async function aesGcmDecrypt(
  payload: string,
  passphrase: string,
  encoding: OutputEncoding = 'base64',
  aad = '',
): Promise<string> {
  if (!passphrase) throw new Error('请输入密钥 / 口令')
  const raw = payload.trim()
  if (!raw) return ''

  let packed: Uint8Array
  try {
    packed = encoding === 'hex' ? hexToBytes(raw) : base64ToBytes(raw)
  } catch (e) {
    throw new Error(e instanceof Error ? e.message : '密文解码失败，请检查编码格式（Base64 / Hex）')
  }

  if (packed.length < 1 + 16 + 12 + 16 || packed[0] !== 0x01) {
    throw new Error('密文格式无效或版本不匹配')
  }

  const salt = new Uint8Array(packed.slice(1, 17))
  const iv = new Uint8Array(packed.slice(17, 29))
  const cipherBytes = packed.slice(29)

  const key = await deriveAesKey(passphrase, salt)
  const params: AesGcmParams = { name: 'AES-GCM', iv }
  if (aad) params.additionalData = enc.encode(aad)

  try {
    const plainBuf = await crypto.subtle.decrypt(params, key, cipherBytes)
    return dec.decode(plainBuf)
  } catch {
    throw new Error('解密失败：口令错误、AAD 不匹配，或密文已被篡改')
  }
}

export interface HmacResult {
  hex: string
  hexUpper: string
  base64: string
  base64Url: string
}

export async function computeHmac(message: string, secret: string, algo: HmacAlgo): Promise<HmacResult> {
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: algo },
    false,
    ['sign'],
  )
  const sigBuf = await crypto.subtle.sign('HMAC', key, enc.encode(message))
  const bytes = new Uint8Array(sigBuf)
  const hex = bytesToHex(bytes)
  const base64 = bytesToBase64(bytes)
  const base64Url = base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  return { hex, hexUpper: hex.toUpperCase(), base64, base64Url }
}

export function verifyHmacMatch(computed: HmacResult, expectedRaw: string): boolean {
  const clean = expectedRaw.trim().replace(/^sha(256|384|512)=/i, '').trim()
  if (!clean) return false
  const candidates = [computed.hex, computed.hexUpper, computed.base64, computed.base64Url]
  return candidates.some((c) => {
    if (c.length !== clean.length) return false
    let diff = 0
    for (let i = 0; i < c.length; i++) diff |= c.charCodeAt(i) ^ clean.charCodeAt(i)
    return diff === 0
  })
}

export function generateRandomSecret(bytes = 24): string {
  const arr = crypto.getRandomValues(new Uint8Array(bytes))
  return bytesToBase64(arr).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
