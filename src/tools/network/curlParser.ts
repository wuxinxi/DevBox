export interface KeyValue {
  key: string
  value: string
}

export interface ParsedCurl {
  method: string
  rawUrl: string
  baseUrl: string
  queryParams: KeyValue[]
  headers: KeyValue[]
  cookies: KeyValue[]
  body: string
  bodyPretty: string
  isJsonBody: boolean
  formFields: KeyValue[]
}

export type CodeTarget = 'fetch' | 'axios' | 'okhttp' | 'swift' | 'python' | 'go' | 'http' | 'curl'

export interface AuthInspectResult {
  scheme: 'jwt' | 'basic' | 'bearer' | 'apikey'
  label: string
  headerName: string
  rawValue: string
  username?: string
  password?: string
  jwtHeader?: Record<string, unknown>
  jwtPayload?: Record<string, unknown>
  isExpired?: boolean
  expiresAtText?: string
}

/**
 * Shell-aware tokenizer supporting single quotes, double quotes, ANSI-C $'...' quotes,
 * backslash escapes, and line continuations (\ or ^).
 */
function tokenizeShell(raw: string): string[] {
  const normalized = raw
    .replace(/\\\r?\n/g, ' ')
    .replace(/\^\r?\n/g, ' ')
    .trim()

  const tokens: string[] = []
  let cur = ''
  let inToken = false
  let i = 0

  while (i < normalized.length) {
    const ch = normalized[i]!

    if (/\s/.test(ch)) {
      if (inToken) {
        tokens.push(cur)
        cur = ''
        inToken = false
      }
      i++
      continue
    }

    inToken = true

    // ANSI-C quoting: $'...'
    if (ch === '$' && normalized[i + 1] === "'") {
      i += 2
      while (i < normalized.length && normalized[i] !== "'") {
        if (normalized[i] === '\\' && i + 1 < normalized.length) {
          const next = normalized[i + 1]!
          if (next === 'n') cur += '\n'
          else if (next === 'r') cur += '\r'
          else if (next === 't') cur += '\t'
          else cur += next
          i += 2
        } else {
          cur += normalized[i]!
          i++
        }
      }
      i++ // skip closing '
      continue
    }

    // Single quotes: literal content
    if (ch === "'") {
      i++
      while (i < normalized.length && normalized[i] !== "'") {
        cur += normalized[i]!
        i++
      }
      i++ // skip closing '
      continue
    }

    // Double quotes: allow \" \\ \$ \`
    if (ch === '"') {
      i++
      while (i < normalized.length && normalized[i] !== '"') {
        if (normalized[i] === '\\' && i + 1 < normalized.length) {
          const next = normalized[i + 1]!
          if ('"\\$`'.includes(next)) {
            cur += next
            i += 2
          } else {
            cur += normalized[i]!
            i++
          }
        } else {
          cur += normalized[i]!
          i++
        }
      }
      i++ // skip closing "
      continue
    }

    // Backslash escape outside quotes
    if (ch === '\\' && i + 1 < normalized.length) {
      cur += normalized[i + 1]!
      i += 2
      continue
    }

    cur += ch
    i++
  }

  if (inToken) tokens.push(cur)
  return tokens
}

function splitHeader(raw: string): KeyValue | null {
  const idx = raw.indexOf(':')
  if (idx <= 0) return null
  return {
    key: raw.slice(0, idx).trim(),
    value: raw.slice(idx + 1).trim(),
  }
}

export function parseCurl(raw: string): { parsed: ParsedCurl | null; error: string } {
  const trimmed = raw.trim()
  if (!trimmed) return { parsed: null, error: '' }

  const tokens = tokenizeShell(trimmed)
  if (!tokens.length) return { parsed: null, error: '' }

  let start = 0
  if (tokens[0]!.toLowerCase() === 'curl') start = 1

  let method = ''
  let forceGet = false
  let rawUrl = ''
  const headers: KeyValue[] = []
  const dataParts: string[] = []
  const formFields: KeyValue[] = []

  const VALUE_FLAGS = new Set([
    '-X', '--request',
    '-H', '--header',
    '-d', '--data', '--data-raw', '--data-binary', '--data-ascii', '--data-urlencode',
    '-F', '--form',
    '-b', '--cookie',
    '-A', '--user-agent',
    '-e', '--referer',
    '-u', '--user',
    '--url',
    '-o', '--output', '-m', '--max-time', '--connect-timeout', '-x', '--proxy',
  ])

  for (let i = start; i < tokens.length; i++) {
    const tok = tokens[i]!

    // Support --flag=value form
    let flag = tok
    let inlineVal: string | undefined
    if (tok.startsWith('--') && tok.includes('=')) {
      const eq = tok.indexOf('=')
      flag = tok.slice(0, eq)
      inlineVal = tok.slice(eq + 1)
    }

    const nextVal = (): string => {
      if (inlineVal !== undefined) return inlineVal
      if (i + 1 < tokens.length) return tokens[++i]!
      return ''
    }

    if (flag === '-X' || flag === '--request') {
      method = nextVal().toUpperCase()
    } else if (flag === '-G' || flag === '--get') {
      forceGet = true
    } else if (flag === '-H' || flag === '--header') {
      const kv = splitHeader(nextVal())
      if (kv) headers.push(kv)
    } else if (flag === '-b' || flag === '--cookie') {
      const val = nextVal()
      if (val) headers.push({ key: 'Cookie', value: val })
    } else if (flag === '-A' || flag === '--user-agent') {
      const val = nextVal()
      if (val) headers.push({ key: 'User-Agent', value: val })
    } else if (flag === '-e' || flag === '--referer') {
      const val = nextVal()
      if (val) headers.push({ key: 'Referer', value: val })
    } else if (flag === '-u' || flag === '--user') {
      const val = nextVal()
      if (val) {
        try {
          headers.push({ key: 'Authorization', value: `Basic ${btoa(val)}` })
        } catch {
          headers.push({ key: 'Authorization', value: `Basic ${val}` })
        }
      }
    } else if (
      flag === '-d' ||
      flag === '--data' ||
      flag === '--data-raw' ||
      flag === '--data-binary' ||
      flag === '--data-ascii' ||
      flag === '--data-urlencode'
    ) {
      dataParts.push(nextVal())
    } else if (flag === '-F' || flag === '--form') {
      const pair = nextVal()
      const eq = pair.indexOf('=')
      if (eq > 0) formFields.push({ key: pair.slice(0, eq), value: pair.slice(eq + 1) })
    } else if (flag === '--url') {
      rawUrl = nextVal()
    } else if (VALUE_FLAGS.has(flag)) {
      nextVal() // consume ignored flag value
    } else if (flag.startsWith('-')) {
      // Boolean flag like --compressed, -s, -k, -L, -i, -v
      continue
    } else if (!rawUrl) {
      rawUrl = tok
    }
  }

  if (!rawUrl) {
    return { parsed: null, error: '未识别到请求 URL，请粘贴完整的 curl 命令' }
  }

  // Normalize URL & extract query params
  const normalizedUrl = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`
  let baseUrl = rawUrl
  const queryParams: KeyValue[] = []
  try {
    const u = new URL(normalizedUrl)
    baseUrl = `${u.origin}${u.pathname}`
    u.searchParams.forEach((value, key) => {
      queryParams.push({ key, value })
    })
  } catch {
    const qIdx = rawUrl.indexOf('?')
    if (qIdx >= 0) {
      baseUrl = rawUrl.slice(0, qIdx)
      new URLSearchParams(rawUrl.slice(qIdx + 1)).forEach((value, key) => {
        queryParams.push({ key, value })
      })
    }
  }

  let body = dataParts.length > 1 ? dataParts.join('&') : (dataParts[0] ?? '')
  if (forceGet && body) {
    new URLSearchParams(body).forEach((value, key) => queryParams.push({ key, value }))
    body = ''
  }

  if (!method) {
    method = forceGet ? 'GET' : body || formFields.length ? 'POST' : 'GET'
  }

  // Extract cookies from Cookie header
  const cookies: KeyValue[] = []
  for (const h of headers) {
    if (h.key.toLowerCase() === 'cookie') {
      for (const pair of h.value.split(';')) {
        const eq = pair.indexOf('=')
        if (eq > 0) {
          cookies.push({ key: pair.slice(0, eq).trim(), value: pair.slice(eq + 1).trim() })
        }
      }
    }
  }

  // Pretty-print JSON body if valid
  let bodyPretty = body
  let isJsonBody = false
  if (body.trim()) {
    try {
      const obj = JSON.parse(body)
      bodyPretty = JSON.stringify(obj, null, 2)
      isJsonBody = true
    } catch {
      // plain text / form-urlencoded body
    }
  }

  return {
    error: '',
    parsed: {
      method,
      rawUrl: normalizedUrl,
      baseUrl,
      queryParams,
      headers,
      cookies,
      body,
      bodyPretty,
      isJsonBody,
      formFields,
    },
  }
}

function escapeSingle(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")
}

function indent(text: string, spaces: number): string {
  const pad = ' '.repeat(spaces)
  return text
    .split('\n')
    .map((line, idx) => (idx === 0 ? line : pad + line))
    .join('\n')
}

export function generateRequestCode(p: ParsedCurl, target: CodeTarget): string {
  const headerObj: Record<string, string> = {}
  for (const h of p.headers) headerObj[h.key] = h.value
  const hasHeaders = p.headers.length > 0

  if (target === 'fetch') {
    const lines: string[] = []
    if (p.queryParams.length) {
      lines.push(`const params = new URLSearchParams({`)
      for (const q of p.queryParams) {
        lines.push(`  '${escapeSingle(q.key)}': '${escapeSingle(q.value)}',`)
      }
      lines.push(`})`)
      lines.push(`const url = \`${p.baseUrl}?\${params}\`\n`)
    }

    const urlExpr = p.queryParams.length ? 'url' : `'${escapeSingle(p.baseUrl)}'`
    const opts: string[] = [`  method: '${p.method}',`]
    if (hasHeaders) {
      opts.push(`  headers: ${indent(JSON.stringify(headerObj, null, 2), 2)},`)
    }
    if (p.formFields.length) {
      lines.push(`const form = new FormData()`)
      for (const f of p.formFields) {
        lines.push(`form.append('${escapeSingle(f.key)}', '${escapeSingle(f.value)}')`)
      }
      lines.push('')
      opts.push(`  body: form,`)
    } else if (p.body) {
      if (p.isJsonBody) {
        opts.push(`  body: JSON.stringify(${indent(p.bodyPretty, 2)}),`)
      } else {
        opts.push(`  body: ${JSON.stringify(p.body)},`)
      }
    }

    lines.push(`const res = await fetch(${urlExpr}, {`)
    lines.push(...opts)
    lines.push(`})`)
    lines.push(`const data = await res.json()`)
    lines.push(`console.log(data)`)
    return lines.join('\n')
  }

  if (target === 'axios') {
    const cfg: string[] = [
      `  method: '${p.method}',`,
      `  url: '${escapeSingle(p.baseUrl)}',`,
    ]
    if (p.queryParams.length) {
      const paramObj: Record<string, string> = {}
      for (const q of p.queryParams) paramObj[q.key] = q.value
      cfg.push(`  params: ${indent(JSON.stringify(paramObj, null, 2), 2)},`)
    }
    if (hasHeaders) {
      cfg.push(`  headers: ${indent(JSON.stringify(headerObj, null, 2), 2)},`)
    }
    if (p.body) {
      cfg.push(`  data: ${p.isJsonBody ? indent(p.bodyPretty, 2) : JSON.stringify(p.body)},`)
    }
    return `import axios from 'axios'\n\nconst { data } = await axios.request({\n${cfg.join('\n')}\n})\nconsole.log(data)`
  }

  if (target === 'python') {
    const lines = ['import requests', '']
    const args: string[] = [`    '${p.method}',`, `    '${escapeSingle(p.baseUrl)}',`]
    if (p.queryParams.length) {
      const paramObj: Record<string, string> = {}
      for (const q of p.queryParams) paramObj[q.key] = q.value
      lines.push(`params = ${JSON.stringify(paramObj, null, 4)}`)
      args.push('    params=params,')
    }
    if (hasHeaders) {
      lines.push(`headers = ${JSON.stringify(headerObj, null, 4)}`)
      args.push('    headers=headers,')
    }
    if (p.body) {
      if (p.isJsonBody) {
        const pyJson = p.bodyPretty
          .replace(/\btrue\b/g, 'True')
          .replace(/\bfalse\b/g, 'False')
          .replace(/\bnull\b/g, 'None')
        lines.push(`payload = ${pyJson}`)
        args.push('    json=payload,')
      } else {
        lines.push(`payload = ${JSON.stringify(p.body)}`)
        args.push('    data=payload,')
      }
    }
    if (lines.length > 2) lines.push('')
    lines.push('resp = requests.request(')
    lines.push(...args)
    lines.push(')')
    lines.push('print(resp.status_code, resp.json())')
    return lines.join('\n')
  }

  if (target === 'okhttp') {
    const contentType =
      p.headers.find((h) => h.key.toLowerCase() === 'content-type')?.value ||
      (p.isJsonBody ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8')
    const lines = [
      'import okhttp3.MediaType.Companion.toMediaType',
      'import okhttp3.OkHttpClient',
      'import okhttp3.Request',
      ...(p.body ? ['import okhttp3.RequestBody.Companion.toRequestBody'] : []),
      '',
      'val client = OkHttpClient()',
    ]
    if (p.body) {
      lines.push(`val mediaType = ${JSON.stringify(contentType)}.toMediaType()`)
      lines.push(`val body = ${JSON.stringify(p.body)}.toRequestBody(mediaType)`)
    }
    lines.push('val request = Request.Builder()')
    lines.push(`    .url(${JSON.stringify(p.rawUrl)})`)
    if (p.body) {
      lines.push(`    .method(${JSON.stringify(p.method)}, body)`)
    } else if (p.method !== 'GET') {
      lines.push(`    .method(${JSON.stringify(p.method)}, null)`)
    }
    for (const h of p.headers) {
      lines.push(`    .addHeader(${JSON.stringify(h.key)}, ${JSON.stringify(h.value)})`)
    }
    lines.push('    .build()')
    lines.push('')
    lines.push('client.newCall(request).execute().use { response ->')
    lines.push('    println("${response.code} ${response.body?.string()}")')
    lines.push('}')
    return lines.join('\n')
  }

  if (target === 'swift') {
    const lines = [
      'import Foundation',
      '',
      `guard let url = URL(string: ${JSON.stringify(p.rawUrl)}) else { fatalError("Invalid URL") }`,
      'var request = URLRequest(url: url)',
      `request.httpMethod = ${JSON.stringify(p.method)}`,
    ]
    for (const h of p.headers) {
      lines.push(`request.setValue(${JSON.stringify(h.value)}, forHTTPHeaderField: ${JSON.stringify(h.key)})`)
    }
    if (p.body) {
      lines.push(`request.httpBody = ${JSON.stringify(p.body)}.data(using: .utf8)`)
    }
    lines.push('')
    lines.push('let (data, response) = try await URLSession.shared.data(for: request)')
    lines.push('if let http = response as? HTTPURLResponse {')
    lines.push('    print(http.statusCode, String(data: data, encoding: .utf8) ?? "")')
    lines.push('}')
    return lines.join('\n')
  }

  if (target === 'http') {
    return buildHttpRaw(p)
  }

  if (target === 'curl') {
    return buildCurlCommand(p, { singleLine: false })
  }

  // Go net/http
  const lines = [
    'package main',
    '',
    'import (',
    '\t"fmt"',
    '\t"io"',
    '\t"net/http"',
    ...(p.body ? ['\t"strings"'] : []),
    ')',
    '',
    'func main() {',
  ]
  if (p.body) {
    lines.push(`\tbody := strings.NewReader(${JSON.stringify(p.body)})`)
    lines.push(`\treq, err := http.NewRequest("${p.method}", ${JSON.stringify(p.rawUrl)}, body)`)
  } else {
    lines.push(`\treq, err := http.NewRequest("${p.method}", ${JSON.stringify(p.rawUrl)}, nil)`)
  }
  lines.push('\tif err != nil {')
  lines.push('\t\tpanic(err)')
  lines.push('\t}')
  for (const h of p.headers) {
    lines.push(`\treq.Header.Set(${JSON.stringify(h.key)}, ${JSON.stringify(h.value)})`)
  }
  lines.push('\tresp, err := http.DefaultClient.Do(req)')
  lines.push('\tif err != nil {')
  lines.push('\t\tpanic(err)')
  lines.push('\t}')
  lines.push('\tdefer resp.Body.Close()')
  lines.push('\tdata, _ := io.ReadAll(resp.Body)')
  lines.push('\tfmt.Println(resp.StatusCode, string(data))')
  lines.push('}')
  return lines.join('\n')
}

function shellQuote(s: string): string {
  return `'${s.replace(/'/g, "'\\''")}'`
}

export function buildFullUrl(baseUrl: string, queryParams: KeyValue[]): string {
  const valid = queryParams.filter((q) => q.key.trim())
  if (!valid.length) return baseUrl
  try {
    const u = new URL(baseUrl)
    u.search = ''
    for (const q of valid) u.searchParams.append(q.key, q.value)
    return u.toString()
  } catch {
    const qs = valid.map((q) => `${encodeURIComponent(q.key)}=${encodeURIComponent(q.value)}`).join('&')
    const cleanBase = baseUrl.split('?')[0] ?? baseUrl
    return qs ? `${cleanBase}?${qs}` : cleanBase
  }
}

export function buildCurlCommand(p: ParsedCurl, opts?: { singleLine?: boolean }): string {
  const fullUrl = buildFullUrl(p.baseUrl || p.rawUrl, p.queryParams)
  const parts: string[] = [`curl ${shellQuote(fullUrl)}`]
  if (p.method && p.method !== 'GET') {
    parts.push(`-X ${p.method}`)
  }

  // Merge cookies into Cookie header if cookies array exists and no explicit Cookie header
  const hasCookieHeader = p.headers.some((h) => h.key.toLowerCase() === 'cookie')
  for (const h of p.headers) {
    if (!h.key.trim()) continue
    parts.push(`-H ${shellQuote(`${h.key}: ${h.value}`)}`)
  }
  if (!hasCookieHeader && p.cookies.length) {
    const cookieStr = p.cookies
      .filter((c) => c.key.trim())
      .map((c) => `${c.key}=${c.value}`)
      .join('; ')
    if (cookieStr) parts.push(`-b ${shellQuote(cookieStr)}`)
  }

  if (p.formFields.length) {
    for (const f of p.formFields) {
      if (!f.key.trim()) continue
      parts.push(`-F ${shellQuote(`${f.key}=${f.value}`)}`)
    }
  } else if (p.body) {
    parts.push(`--data-raw ${shellQuote(p.body)}`)
  }

  if (opts?.singleLine) return parts.join(' ')
  return parts.join(' \\\n  ')
}

const NOISE_HEADER_SET = new Set([
  'accept-language',
  'accept-encoding',
  'cache-control',
  'connection',
  'dnt',
  'origin',
  'pragma',
  'priority',
  'referer',
  'te',
  'upgrade-insecure-requests',
  'user-agent',
])

export function isNoiseHeader(name: string): boolean {
  const lower = name.trim().toLowerCase()
  return NOISE_HEADER_SET.has(lower) || lower.startsWith('sec-')
}

export function stripBrowserNoise(p: ParsedCurl): { cleaned: ParsedCurl; removedCount: number } {
  const kept = p.headers.filter((h) => !isNoiseHeader(h.key))
  return {
    cleaned: { ...p, headers: kept },
    removedCount: p.headers.length - kept.length,
  }
}

const SENSITIVE_HEADER_REGEX = /(authorization|cookie|token|api[-_]?key|secret|session|csrf|signature)/i
const SENSITIVE_QUERY_REGEX = /(token|api[-_]?key|key|secret|password|pwd|sig|signature|auth)/i

export function redactSensitive(p: ParsedCurl): { redacted: ParsedCurl; redactedCount: number } {
  let count = 0
  const headers = p.headers.map((h) => {
    if (SENSITIVE_HEADER_REGEX.test(h.key)) {
      count++
      if (h.key.toLowerCase() === 'authorization') {
        const spaceIdx = h.value.indexOf(' ')
        if (spaceIdx > 0) {
          return { ...h, value: `${h.value.slice(0, spaceIdx)} <REDACTED>` }
        }
      }
      return { ...h, value: '<REDACTED>' }
    }
    return h
  })
  const queryParams = p.queryParams.map((q) => {
    if (SENSITIVE_QUERY_REGEX.test(q.key)) {
      count++
      return { ...q, value: '<REDACTED>' }
    }
    return q
  })
  const cookies = p.cookies.map((c) => {
    count++
    return { ...c, value: '<REDACTED>' }
  })
  const rawUrl = buildFullUrl(p.baseUrl, queryParams)
  return {
    redacted: { ...p, rawUrl, headers, queryParams, cookies },
    redactedCount: count,
  }
}

function decodeBase64UrlJson(segment: string): Record<string, unknown> | null {
  try {
    const b64 = segment.replace(/-/g, '+').replace(/_/g, '/')
    const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4))
    const bin = atob(b64 + pad)
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0))
    const text = new TextDecoder('utf-8').decode(bytes)
    const parsed = JSON.parse(text)
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null
  } catch {
    return null
  }
}

export function inspectAuthHeader(headers: KeyValue[]): AuthInspectResult | null {
  const auth = headers.find((h) => h.key.toLowerCase() === 'authorization')
  if (auth) {
    const val = auth.value.trim()
    if (/^Bearer\s+/i.test(val)) {
      const token = val.replace(/^Bearer\s+/i, '').trim()
      const parts = token.split('.')
      if (parts.length === 3) {
        const jwtHeader = decodeBase64UrlJson(parts[0])
        const jwtPayload = decodeBase64UrlJson(parts[1])
        if (jwtHeader && jwtPayload) {
          let isExpired: boolean | undefined
          let expiresAtText: string | undefined
          if (typeof jwtPayload.exp === 'number') {
            const expMs = jwtPayload.exp * 1000
            isExpired = Date.now() > expMs
            expiresAtText = new Date(expMs).toLocaleString()
          }
          return {
            scheme: 'jwt',
            label: 'Bearer JWT',
            headerName: auth.key,
            rawValue: token,
            jwtHeader,
            jwtPayload,
            isExpired,
            expiresAtText,
          }
        }
      }
      return { scheme: 'bearer', label: 'Bearer Token', headerName: auth.key, rawValue: token }
    }
    if (/^Basic\s+/i.test(val)) {
      const b64 = val.replace(/^Basic\s+/i, '').trim()
      try {
        const decoded = atob(b64)
        const idx = decoded.indexOf(':')
        return {
          scheme: 'basic',
          label: 'Basic Auth',
          headerName: auth.key,
          rawValue: b64,
          username: idx >= 0 ? decoded.slice(0, idx) : decoded,
          password: idx >= 0 ? decoded.slice(idx + 1) : '',
        }
      } catch {
        return { scheme: 'basic', label: 'Basic Auth', headerName: auth.key, rawValue: b64 }
      }
    }
  }

  const apiKey = headers.find((h) => /api[-_]?key|x-auth-token|x-access-token/i.test(h.key))
  if (apiKey) {
    return {
      scheme: 'apikey',
      label: apiKey.key,
      headerName: apiKey.key,
      rawValue: apiKey.value,
    }
  }
  return null
}

const HTTP_METHOD_RE = /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS|TRACE|CONNECT)\s+(\S+)(?:\s+HTTP\/[\d.]+)?$/i

export function buildHttpRaw(p: ParsedCurl): string {
  const fullUrl = buildFullUrl(p.baseUrl || p.rawUrl, p.queryParams)
  let pathAndQuery = '/'
  let host = ''
  try {
    const u = new URL(fullUrl)
    pathAndQuery = `${u.pathname || '/'}${u.search}`
    host = u.host
  } catch {
    pathAndQuery = fullUrl || '/'
  }

  const lines = [`${p.method || 'GET'} ${pathAndQuery} HTTP/1.1`]
  if (host && !p.headers.some((h) => h.key.toLowerCase() === 'host')) {
    lines.push(`Host: ${host}`)
  }
  const hasCookieHeader = p.headers.some((h) => h.key.toLowerCase() === 'cookie')
  for (const h of p.headers) {
    if (!h.key.trim()) continue
    lines.push(`${h.key}: ${h.value}`)
  }
  if (!hasCookieHeader && p.cookies.length) {
    const cookieStr = p.cookies
      .filter((c) => c.key.trim())
      .map((c) => `${c.key}=${c.value}`)
      .join('; ')
    if (cookieStr) lines.push(`Cookie: ${cookieStr}`)
  }

  if (p.formFields.length) {
    const encoded = p.formFields
      .filter((f) => f.key.trim())
      .map((f) => `${encodeURIComponent(f.key)}=${encodeURIComponent(f.value)}`)
      .join('&')
    if (encoded) {
      lines.push('')
      lines.push(encoded)
    }
  } else if (p.body) {
    lines.push('')
    lines.push(p.isJsonBody ? p.bodyPretty : p.body)
  }

  return lines.join('\n')
}

function inferSchemeFromHost(host: string): 'http' | 'https' {
  const lower = host.trim().toLowerCase()
  if (
    lower.startsWith('localhost') ||
    lower.startsWith('127.') ||
    lower.startsWith('0.0.0.0') ||
    lower.startsWith('192.168.') ||
    lower.startsWith('10.') ||
    lower.endsWith(':80')
  ) {
    return 'http'
  }
  return 'https'
}

export function parseHttpRaw(raw: string): { parsed: ParsedCurl | null; error?: string } {
  const normalized = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  const allLines = normalized.split('\n')

  // Skip leading blank lines and .http comments (# or //)
  let startIdx = 0
  while (startIdx < allLines.length) {
    const trimmed = allLines[startIdx]!.trim()
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('//')) {
      startIdx++
    } else {
      break
    }
  }

  if (startIdx >= allLines.length) {
    return { parsed: null }
  }

  const reqLine = allLines[startIdx]!.trim()
  const match = reqLine.match(HTTP_METHOD_RE)
  if (!match) {
    return {
      parsed: null,
      error: '无法识别 HTTP 请求行，格式示例：POST /api/v1/orders HTTP/1.1 或 GET https://example.com/api',
    }
  }

  const method = match[1]!.toUpperCase()
  const target = match[2]!.trim()

  // Split headers and body at first empty line
  const headers: KeyValue[] = []
  const cookies: KeyValue[] = []
  let hostHeader = ''
  let bodyStartIdx = allLines.length

  for (let i = startIdx + 1; i < allLines.length; i++) {
    const line = allLines[i]!
    if (line.trim() === '') {
      bodyStartIdx = i + 1
      break
    }
    const colonIdx = line.indexOf(':')
    if (colonIdx <= 0) continue
    const key = line.slice(0, colonIdx).trim()
    const value = line.slice(colonIdx + 1).trim()
    const lower = key.toLowerCase()

    if (lower === 'host') {
      hostHeader = value
      continue
    }
    if (lower === 'content-length') {
      continue
    }
    if (lower === 'cookie') {
      for (const pair of value.split(';')) {
        const eq = pair.indexOf('=')
        if (eq > 0) {
          cookies.push({ key: pair.slice(0, eq).trim(), value: pair.slice(eq + 1).trim() })
        }
      }
    }
    headers.push({ key, value })
  }

  let rawUrl = target
  if (!/^https?:\/\//i.test(rawUrl)) {
    if (hostHeader) {
      const scheme = inferSchemeFromHost(hostHeader)
      const pathPart = rawUrl.startsWith('/') ? rawUrl : `/${rawUrl}`
      rawUrl = `${scheme}://${hostHeader}${pathPart}`
    } else if (/^[a-z0-9.-]+(?::\d+)?(?:\/|$)/i.test(rawUrl)) {
      const scheme = inferSchemeFromHost(rawUrl.split('/')[0] || '')
      rawUrl = `${scheme}://${rawUrl}`
    } else {
      return {
        parsed: null,
        error: '相对路径缺少 Host 请求头，请补充 Host: example.com 或使用完整 URL',
      }
    }
  }

  let baseUrl = rawUrl
  const queryParams: KeyValue[] = []
  try {
    const u = new URL(rawUrl)
    baseUrl = `${u.origin}${u.pathname}`
    u.searchParams.forEach((v, k) => queryParams.push({ key: k, value: v }))
  } catch {
    const qIdx = rawUrl.indexOf('?')
    if (qIdx >= 0) {
      baseUrl = rawUrl.slice(0, qIdx)
      const qs = new URLSearchParams(rawUrl.slice(qIdx + 1))
      qs.forEach((v, k) => queryParams.push({ key: k, value: v }))
    }
  }

  const body = bodyStartIdx < allLines.length ? allLines.slice(bodyStartIdx).join('\n').trimEnd() : ''
  let bodyPretty = body
  let isJsonBody = false
  if (body.trim()) {
    try {
      bodyPretty = JSON.stringify(JSON.parse(body), null, 2)
      isJsonBody = true
    } catch {
      // plain text
    }
  }

  return {
    parsed: {
      method,
      rawUrl,
      baseUrl,
      queryParams,
      headers,
      cookies,
      body,
      bodyPretty,
      isJsonBody,
      formFields: [],
    },
  }
}

export function detectInputFormat(raw: string): 'curl' | 'http' | 'unknown' {
  const lines = raw.replace(/\r\n/g, '\n').split('\n')
  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('//')) continue
    if (/^curl(?:\.exe)?(?:\s|$)/i.test(trimmed)) return 'curl'
    if (HTTP_METHOD_RE.test(trimmed)) return 'http'
    return 'unknown'
  }
  return 'unknown'
}

export function parseRequestInput(
  raw: string,
): { parsed: ParsedCurl | null; format?: 'curl' | 'http'; error?: string } {
  const fmt = detectInputFormat(raw)
  if (fmt === 'http') {
    const res = parseHttpRaw(raw)
    return { ...res, format: 'http' }
  }
  const res = parseCurl(raw)
  return { ...res, format: fmt === 'curl' ? 'curl' : undefined }
}
