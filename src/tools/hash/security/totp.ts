import { requireCrypto, utf8 } from './bytes'

export type OtpAlgorithm = 'SHA1' | 'SHA256' | 'SHA512'
export interface TotpConfig { secret: string; algorithm: OtpAlgorithm; digits: 6 | 8; period: number; issuer: string; account: string }
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

export function decodeBase32(input: string): Uint8Array<ArrayBuffer> {
  const value = input.toUpperCase().replace(/[\s-]/g, '')
  const body = value.replace(/=+$/, '')
  if (!body || !/^[A-Z2-7]+={0,6}$/.test(value) || ![0, 2, 4, 5, 7].includes(body.length % 8)) throw new Error('Secret 需为有效 Base32（A–Z、2–7）')
  const padding = value.length - body.length
  if (padding && (value.length % 8 !== 0 || padding !== (8 - body.length % 8) % 8)) throw new Error('Base32 填充无效')
  const result: number[] = []
  let buffer = 0, bits = 0
  for (const char of body) {
    buffer = (buffer << 5) | alphabet.indexOf(char)
    bits += 5
    if (bits >= 8) { bits -= 8; result.push((buffer >>> bits) & 255) }
    buffer &= (1 << bits) - 1
  }
  if (buffer !== 0) throw new Error('Base32 末尾填充位必须为零')
  return new Uint8Array(result)
}
export function encodeBase32(bytes: Uint8Array): string {
  let result = '', buffer = 0, bits = 0
  for (const byte of bytes) {
    buffer = (buffer << 8) | byte; bits += 8
    while (bits >= 5) { bits -= 5; result += alphabet[(buffer >>> bits) & 31] }
    buffer &= (1 << bits) - 1
  }
  if (bits) result += alphabet[(buffer << (5 - bits)) & 31]
  return result
}
export interface TotpInspectOptions { allowIssuerMismatch?: boolean }

export function inspectTotpInput(
  input: string,
  defaults: Partial<TotpConfig> = {},
  options: TotpInspectOptions = {},
): { config: TotpConfig; warnings: string[] } {
  const warnings: string[] = []
  let config: TotpConfig = { algorithm: 'SHA1', digits: 6, period: 30, issuer: '', account: '', ...defaults, secret: input.trim() }
  if (/^otpauth:/i.test(input.trim())) {
    const url = new URL(input.trim())
    if (url.protocol !== 'otpauth:' || url.hostname !== 'totp' || url.port || url.username || url.password || url.hash) throw new Error('仅支持 otpauth://totp，HOTP 计数口令不适用于此工具')
    for (const field of ['secret', 'algorithm', 'digits', 'period', 'issuer']) if (url.searchParams.getAll(field).length > 1) throw new Error(`otpauth 参数 ${field} 重复`)
    const label = decodeURIComponent(url.pathname.replace(/^\//, ''))
    const split = label.indexOf(':')
    const labelIssuer = split >= 0 ? label.slice(0, split) : ''
    const rawIssuerParam = url.searchParams.get('issuer')
    const issuerParam = rawIssuerParam ?? ''
    if (labelIssuer && rawIssuerParam !== null && issuerParam && issuerParam !== labelIssuer) {
      if (!options.allowIssuerMismatch) throw new Error('标签签发方与 issuer 参数不一致')
      warnings.push(`标签签发方（${labelIssuer}）与 issuer 参数（${issuerParam}）不一致，已按 issuer 参数解析`)
    }
    const issuer = issuerParam || labelIssuer
    config = {
      secret: url.searchParams.get('secret') ?? '',
      algorithm: (url.searchParams.get('algorithm') ?? 'SHA1').toUpperCase() as OtpAlgorithm,
      digits: Number(url.searchParams.get('digits') ?? 6) as 6 | 8,
      period: Number(url.searchParams.get('period') ?? 30),
      issuer,
      account: split >= 0 ? label.slice(split + 1) : label,
    }
  }
  if (!['SHA1', 'SHA256', 'SHA512'].includes(config.algorithm)) throw new Error('仅支持 SHA1 / SHA256 / SHA512')
  if (![6, 8].includes(config.digits)) throw new Error('口令位数仅支持 6 或 8')
  if (!Number.isSafeInteger(config.period) || config.period < 1 || config.period > 3600) throw new Error('刷新周期需为 1–3600 秒的整数')
  if (config.issuer.includes(':') || config.account.includes(':')) {
    if (!options.allowIssuerMismatch) throw new Error('签发方与账号标签不能包含冒号')
    warnings.push('签发方或账号标签包含冒号，若导出二维码部分验证器可能将其拆分为多段标签')
  }
  config.secret = encodeBase32(decodeBase32(config.secret))
  return { config, warnings }
}

export function parseTotpInput(input: string, defaults: Partial<TotpConfig> = {}): TotpConfig {
  return inspectTotpInput(input, defaults, { allowIssuerMismatch: false }).config
}
export function buildTotpUri(config: TotpConfig): string {
  const normalized = parseTotpInput(config.secret, config)
  const label = normalized.issuer ? `${encodeURIComponent(normalized.issuer)}:${encodeURIComponent(normalized.account)}` : encodeURIComponent(normalized.account || 'DevBox')
  const params: Record<string, string> = {
    secret: normalized.secret,
    algorithm: normalized.algorithm,
    digits: String(normalized.digits),
    period: String(normalized.period),
  }
  if (normalized.issuer) params.issuer = normalized.issuer
  const query = new URLSearchParams(params)
  return `otpauth://totp/${label}?${query}`
}
/** RFC 4226 dynamic truncation over an unsigned 64-bit moving factor. */
export async function hotp(secret: string, counter: bigint, algorithm: OtpAlgorithm = 'SHA1', digits: 6 | 8 = 6): Promise<string> {
  if (counter < 0n || counter > 0xffffffffffffffffn) throw new Error('OTP 计数器越界')
  const { config } = inspectTotpInput(secret, { algorithm, digits }, { allowIssuerMismatch: true })
  const bytes = new Uint8Array(8)
  new DataView(bytes.buffer).setBigUint64(0, counter)
  const key = await requireCrypto().importKey('raw', decodeBase32(config.secret), { name: 'HMAC', hash: algorithm.replace('SHA', 'SHA-') }, false, ['sign'])
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, bytes))
  const offset = mac[mac.length - 1]! & 15
  const code = ((mac[offset]! & 127) * 0x1000000 + (mac[offset + 1]! << 16) + (mac[offset + 2]! << 8) + mac[offset + 3]!) % 10 ** digits
  return String(code).padStart(digits, '0')
}
export async function totpAt(config: TotpConfig, seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0 || !Number.isSafeInteger(Math.floor(seconds))) throw new Error('时间必须是非负的 Unix 秒数')
  const { config: normalized } = inspectTotpInput(config.secret, config, { allowIssuerMismatch: true })
  return hotp(normalized.secret, BigInt(Math.floor(seconds / normalized.period)), normalized.algorithm, normalized.digits)
}
export async function verifyTotp(config: TotpConfig, code: string, seconds: number, window = 1): Promise<number | null> {
  if (!Number.isInteger(window) || window < 0 || window > 2) throw new Error('时间窗口仅支持前后 0–2 个周期')
  const { config: normalized } = inspectTotpInput(config.secret, config, { allowIssuerMismatch: true })
  if (!new RegExp(`^\\d{${normalized.digits}}$`).test(code)) return null
  for (const offset of [0, ...Array.from({ length: window }, (_, i) => [-(i + 1), i + 1]).flat()]) {
    const time = seconds + offset * normalized.period
    if (time >= 0 && await totpAt(normalized, time) === code) return offset
  }
  return null
}
export const generateTotpSecret = (): string => encodeBase32(crypto.getRandomValues(new Uint8Array(20)))
export const TOTP_SAMPLE = encodeBase32(utf8.encode('12345678901234567890'))
