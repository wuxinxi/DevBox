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

export type CodeTarget = 'fetch' | 'axios' | 'python' | 'go'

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
