export interface CidrInfo {
  ip: string
  ipInt: number
  prefix: number
  cidr: string
  network: string
  networkInt: number
  broadcast: string
  broadcastInt: number
  mask: string
  maskInt: number
  wildcard: string
  firstHost: string
  lastHost: string
  totalCount: number
  usableCount: number
  ipClass: string
  scope: { label: string; kind: 'private' | 'public' | 'special' }
  hex: string
  binaryOctets: { bits: { bit: '0' | '1'; isNetwork: boolean; index: number }[] }[]
}

export interface SubnetItem {
  cidr: string
  network: string
  broadcast: string
  range: string
  usable: number
}

export function ipToInt(ip: string): number | null {
  const parts = ip.trim().split('.')
  if (parts.length !== 4) return null
  let num = 0
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null
    const n = Number(p)
    if (n < 0 || n > 255) return null
    num = (num * 256 + n) >>> 0
  }
  return num >>> 0
}

export function intToIp(n: number): string {
  const u = n >>> 0
  return `${(u >>> 24) & 255}.${(u >>> 16) & 255}.${(u >>> 8) & 255}.${u & 255}`
}

export function prefixToMaskInt(prefix: number): number {
  if (prefix <= 0) return 0
  if (prefix >= 32) return 0xffffffff >>> 0
  return (~0 << (32 - prefix)) >>> 0
}

export function maskIntToPrefix(maskInt: number): number | null {
  const u = maskInt >>> 0
  // Valid contiguous netmask has all 1s followed by all 0s
  const inv = (~u) >>> 0
  if ((inv & (inv + 1)) !== 0) return null
  let count = 0
  let v = u
  while (v !== 0) {
    count += v & 1
    v >>>= 1
  }
  return count
}

function classifyIp(ipInt: number): { ipClass: string; scope: CidrInfo['scope'] } {
  const a = (ipInt >>> 24) & 255
  const b = (ipInt >>> 16) & 255

  let ipClass = 'A 类'
  if (a >= 240) ipClass = 'E 类 (保留)'
  else if (a >= 224) ipClass = 'D 类 (组播)'
  else if (a >= 192) ipClass = 'C 类'
  else if (a >= 128) ipClass = 'B 类'

  if (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) {
    return { ipClass, scope: { label: '私网 (RFC 1918)', kind: 'private' } }
  }
  if (a === 127) {
    return { ipClass, scope: { label: '回环地址 (Loopback)', kind: 'special' } }
  }
  if (a === 169 && b === 254) {
    return { ipClass, scope: { label: '链路本地 (Link-Local)', kind: 'special' } }
  }
  if (a === 100 && b >= 64 && b <= 127) {
    return { ipClass, scope: { label: '运营商内网 (CGNAT)', kind: 'private' } }
  }
  if (a === 0 || a >= 224) {
    return { ipClass, scope: { label: '特殊/保留地址', kind: 'special' } }
  }
  return { ipClass, scope: { label: '公网地址', kind: 'public' } }
}

/**
 * Parse "192.168.1.10/24", "192.168.1.10 255.255.255.0", or bare "192.168.1.10" (using fallbackPrefix).
 */
export function parseCidrInput(raw: string, fallbackPrefix = 24): { info: CidrInfo | null; error: string } {
  const s = raw.trim()
  if (!s) return { info: null, error: '' }

  let ipPart = s
  let prefix = fallbackPrefix

  if (s.includes('/')) {
    const [left, right, ...rest] = s.split('/')
    if (rest.length > 0 || !left || !right) {
      return { info: null, error: 'CIDR 格式应为 IP/前缀，例如 192.168.1.10/24' }
    }
    ipPart = left.trim()
    const rightTrim = right.trim()
    if (rightTrim.includes('.')) {
      const mInt = ipToInt(rightTrim)
      if (mInt === null) return { info: null, error: '子网掩码格式无效' }
      const p = maskIntToPrefix(mInt)
      if (p === null) return { info: null, error: '子网掩码必须是连续的 1 和 0' }
      prefix = p
    } else {
      if (!/^\d{1,2}$/.test(rightTrim)) return { info: null, error: '前缀长度应为 0–32 的整数' }
      prefix = Number(rightTrim)
      if (prefix < 0 || prefix > 32) return { info: null, error: '前缀长度必须在 0 到 32 之间' }
    }
  } else if (/\s+/.test(s)) {
    const [left, right, ...rest] = s.split(/\s+/)
    if (rest.length > 0 || !left || !right) {
      return { info: null, error: '格式应为 IP 掩码，例如 192.168.1.10 255.255.255.0' }
    }
    ipPart = left
    const mInt = ipToInt(right)
    if (mInt === null) return { info: null, error: '子网掩码格式无效' }
    const p = maskIntToPrefix(mInt)
    if (p === null) return { info: null, error: '子网掩码必须是连续的 1 和 0' }
    prefix = p
  }

  const ipInt = ipToInt(ipPart)
  if (ipInt === null) {
    return { info: null, error: 'IPv4 地址格式无效（每段应为 0–255）' }
  }

  const maskInt = prefixToMaskInt(prefix)
  const wildcardInt = (~maskInt) >>> 0
  const networkInt = (ipInt & maskInt) >>> 0
  const broadcastInt = (networkInt | wildcardInt) >>> 0
  const totalCount = 2 ** (32 - prefix)

  let usableCount: number
  let firstHostInt: number
  let lastHostInt: number

  if (prefix === 32) {
    usableCount = 1
    firstHostInt = networkInt
    lastHostInt = networkInt
  } else if (prefix === 31) {
    // RFC 3021 point-to-point link
    usableCount = 2
    firstHostInt = networkInt
    lastHostInt = broadcastInt
  } else {
    usableCount = Math.max(0, totalCount - 2)
    firstHostInt = (networkInt + 1) >>> 0
    lastHostInt = (broadcastInt - 1) >>> 0
  }

  const binStr = ipInt.toString(2).padStart(32, '0')
  const binaryOctets = [0, 1, 2, 3].map((oct) => ({
    bits: Array.from({ length: 8 }, (_, i) => {
      const index = oct * 8 + i
      return {
        bit: binStr[index] as '0' | '1',
        isNetwork: index < prefix,
        index,
      }
    }),
  }))

  const { ipClass, scope } = classifyIp(ipInt)
  const network = intToIp(networkInt)

  return {
    error: '',
    info: {
      ip: intToIp(ipInt),
      ipInt,
      prefix,
      cidr: `${network}/${prefix}`,
      network,
      networkInt,
      broadcast: intToIp(broadcastInt),
      broadcastInt,
      mask: intToIp(maskInt),
      maskInt,
      wildcard: intToIp(wildcardInt),
      firstHost: intToIp(firstHostInt),
      lastHost: intToIp(lastHostInt),
      totalCount,
      usableCount,
      ipClass,
      scope,
      hex: '0x' + ipInt.toString(16).padStart(8, '0').toUpperCase(),
      binaryOctets,
    },
  }
}

export function splitSubnet(
  info: CidrInfo,
  targetPrefix: number,
  maxItems = 64,
): { total: number; items: SubnetItem[]; truncated: boolean } {
  if (targetPrefix <= info.prefix || targetPrefix > 32) {
    return { total: 0, items: [], truncated: false }
  }
  const diff = targetPrefix - info.prefix
  const total = 2 ** diff
  const step = 2 ** (32 - targetPrefix)
  const count = Math.min(total, maxItems)
  const items: SubnetItem[] = []

  for (let i = 0; i < count; i++) {
    const net = (info.networkInt + i * step) >>> 0
    const bc = (net + step - 1) >>> 0
    const netIp = intToIp(net)
    const bcIp = intToIp(bc)
    const usable = targetPrefix === 32 ? 1 : targetPrefix === 31 ? 2 : Math.max(0, step - 2)
    const range =
      targetPrefix === 32
        ? netIp
        : targetPrefix === 31
          ? `${netIp} – ${bcIp}`
          : `${intToIp((net + 1) >>> 0)} – ${intToIp((bc - 1) >>> 0)}`
    items.push({
      cidr: `${netIp}/${targetPrefix}`,
      network: netIp,
      broadcast: bcIp,
      range,
      usable,
    })
  }
  return { total, items, truncated: total > maxItems }
}

export function checkIpMembership(
  rawList: string,
  info: CidrInfo,
): { raw: string; valid: boolean; inside: boolean }[] {
  const tokens = rawList
    .split(/[\n,;，\s]+/)
    .map((t) => t.trim())
    .filter(Boolean)
  return tokens.map((raw) => {
    const intVal = ipToInt(raw)
    if (intVal === null) return { raw, valid: false, inside: false }
    const inside = ((intVal & info.maskInt) >>> 0) === info.networkInt
    return { raw, valid: true, inside }
  })
}
