export interface ParsedValue {
  negative: boolean
  int: bigint
  frac: string
}

export function digitValue(ch: string): number {
  const v = parseInt(ch, 36)
  return Number.isNaN(v) ? -1 : v
}

export function parseValue(raw: string, base: number): ParsedValue {
  let s = raw.trim().replace(/[_\s']/g, '')
  let negative = false
  if (s.startsWith('-')) {
    negative = true
    s = s.slice(1)
  } else if (s.startsWith('+')) {
    s = s.slice(1)
  }
  const low = s.toLowerCase()
  if (base === 2 && low.startsWith('0b')) s = s.slice(2)
  else if (base === 8 && low.startsWith('0o')) s = s.slice(2)
  else if (base === 16 && low.startsWith('0x')) s = s.slice(2)
  const dot = s.indexOf('.')
  if (dot >= 0 && s.indexOf('.', dot + 1) >= 0) throw new Error('小数点只能出现一次')
  const intPart = dot >= 0 ? s.slice(0, dot) : s
  const fracPart = dot >= 0 ? s.slice(dot + 1) : ''
  if (!intPart && !fracPart) throw new Error('请输入数值')
  const bad = new Set<string>()
  for (const ch of (intPart + fracPart).toLowerCase()) {
    const v = digitValue(ch)
    if (v < 0 || v >= base) bad.add(ch)
  }
  if (bad.size) throw new Error(`「${[...bad].join(' ')}」不是 ${base} 进制的合法字符`)
  let n = 0n
  for (const ch of intPart.toLowerCase()) n = n * BigInt(base) + BigInt(digitValue(ch))
  return { negative, int: n, frac: fracPart.toLowerCase().slice(0, 64) }
}

export function toBaseDigits(int: bigint, base: number): string {
  if (int === 0n) return '0'
  const digits = '0123456789abcdefghijklmnopqrstuvwxyz'
  let out = ''
  let n = int
  while (n > 0n) {
    out = digits[Number(n % BigInt(base))] + out
    n /= BigInt(base)
  }
  return out
}

export function fracToBase(
  frac: string,
  srcBase: number,
  dstBase: number,
  precision: number,
): { digits: string; exact: boolean } {
  if (!frac) return { digits: '', exact: true }
  let n = 0n
  for (const ch of frac) n = n * BigInt(srcBase) + BigInt(digitValue(ch))
  const den = BigInt(srcBase) ** BigInt(frac.length)
  const digits = '0123456789abcdefghijklmnopqrstuvwxyz'
  let out = ''
  for (let i = 0; i < precision; i++) {
    n *= BigInt(dstBase)
    out += digits[Number(n / den)]
    n %= den
    if (n === 0n) return { digits: out, exact: true }
  }
  return { digits: out, exact: false }
}
