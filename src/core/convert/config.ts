import { dump as yamlDump, load as yamlLoad } from 'js-yaml'

export type ConfigFormat = 'json' | 'yaml' | 'env'

export interface ConvertOptions {
  indent: number
  sortKeys: boolean
  envExportPrefix: boolean
  envNestedDoubleUnderscore: boolean
}

function sortDeep(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortDeep)
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const k of Object.keys(value as Record<string, unknown>).sort()) {
      out[k] = sortDeep((value as Record<string, unknown>)[k])
    }
    return out
  }
  return value
}

function unquoteEnvValue(raw: string): string {
  const s = raw.trim()
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) {
    return s
      .slice(1, -1)
      .replace(/\\n/g, '\n')
      .replace(/\\r/g, '\r')
      .replace(/\\t/g, '\t')
      .replace(/\\"/g, '"')
      .replace(/\\\\/g, '\\')
  }
  if (s.length >= 2 && s.startsWith("'") && s.endsWith("'")) {
    return s.slice(1, -1)
  }
  // Strip inline comment starting with whitespace + #
  return s.replace(/\s+#.*$/, '').trim()
}

function coerceScalar(v: string): unknown {
  if (v === 'true') return true
  if (v === 'false') return false
  if (v === 'null') return null
  if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(v) && v.length <= 15) {
    return Number(v)
  }
  return v
}

function setNested(target: Record<string, unknown>, path: string[], value: unknown) {
  let cur = target
  for (let i = 0; i < path.length - 1; i++) {
    const seg = path[i]!
    const next = cur[seg]
    if (!next || typeof next !== 'object' || Array.isArray(next)) {
      cur[seg] = {}
    }
    cur = cur[seg] as Record<string, unknown>
  }
  cur[path[path.length - 1]!] = value
}

export function parseEnv(raw: string, unflattenDoubleUnderscore = true): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  const lines = raw.split(/\r?\n/)

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!.trim()
    if (!line || line.startsWith('#')) continue
    const cleaned = line.replace(/^export\s+/, '')
    const eq = cleaned.indexOf('=')
    if (eq <= 0) {
      throw new Error(`第 ${i + 1} 行缺少 "="：${line}`)
    }
    const key = cleaned.slice(0, eq).trim()
    const val = coerceScalar(unquoteEnvValue(cleaned.slice(eq + 1)))

    if (unflattenDoubleUnderscore && key.includes('__')) {
      const segments = key
        .split('__')
        .filter(Boolean)
        .map((s) => s.toLowerCase())
      if (segments.length > 1) {
        setNested(out, segments, val)
        continue
      }
    }
    out[key] = val
  }
  return out
}

function toEnvKeySegment(seg: string): string {
  return seg
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toUpperCase()
}

function formatEnvValue(val: unknown): string {
  if (val === null || val === undefined) return ''
  const s = typeof val === 'string' ? val : String(val)
  if (s === '') return '""'
  if (/[\s#"'`\\$\n\r]/.test(s)) {
    const escaped = s
      .replace(/\\/g, '\\\\')
      .replace(/"/g, '\\"')
      .replace(/\n/g, '\\n')
      .replace(/\r/g, '\\r')
    return `"${escaped}"`
  }
  return s
}

function flattenToEnvEntries(
  value: unknown,
  prefix: string[],
  sep: string,
  entries: [string, string][],
): void {
  if (value === null || value === undefined || typeof value !== 'object') {
    const key = prefix.map(toEnvKeySegment).filter(Boolean).join(sep) || 'VALUE'
    entries.push([key, formatEnvValue(value)])
    return
  }

  if (Array.isArray(value)) {
    if (value.every((item) => item === null || typeof item !== 'object')) {
      const key = prefix.map(toEnvKeySegment).filter(Boolean).join(sep) || 'LIST'
      entries.push([key, formatEnvValue(value.map((x) => (x ?? '')).join(','))])
    } else {
      value.forEach((item, idx) => flattenToEnvEntries(item, [...prefix, String(idx)], sep, entries))
    }
    return
  }

  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    flattenToEnvEntries(v, [...prefix, k], sep, entries)
  }
}

export function convertConfig(
  raw: string,
  from: ConfigFormat,
  to: ConfigFormat,
  opts: ConvertOptions,
): { output: string; error: string; keyCount: number } {
  if (!raw.trim()) return { output: '', error: '', keyCount: 0 }

  let data: unknown
  try {
    if (from === 'json') {
      data = JSON.parse(raw)
    } else if (from === 'yaml') {
      data = yamlLoad(raw)
      if (data === undefined) return { output: '', error: '', keyCount: 0 }
    } else {
      data = parseEnv(raw, opts.envNestedDoubleUnderscore)
    }
  } catch (err) {
    return {
      output: '',
      error: err instanceof Error ? err.message : String(err),
      keyCount: 0,
    }
  }

  const normalized = opts.sortKeys ? sortDeep(data) : data
  const keyCount =
    normalized && typeof normalized === 'object'
      ? Object.keys(normalized as Record<string, unknown>).length
      : 1

  try {
    if (to === 'json') {
      return {
        output: JSON.stringify(normalized, null, opts.indent),
        error: '',
        keyCount,
      }
    }
    if (to === 'yaml') {
      const out = yamlDump(normalized, {
        indent: opts.indent,
        sortKeys: opts.sortKeys,
        noRefs: true,
        lineWidth: 120,
      })
      return { output: out.trimEnd(), error: '', keyCount }
    }
    const entries: [string, string][] = []
    const sep = opts.envNestedDoubleUnderscore ? '__' : '_'
    flattenToEnvEntries(normalized, [], sep, entries)
    const pfx = opts.envExportPrefix ? 'export ' : ''
    const out = entries.map(([k, v]) => `${pfx}${k}=${v}`).join('\n')
    return { output: out, error: '', keyCount: entries.length }
  } catch (err) {
    return {
      output: '',
      error: err instanceof Error ? err.message : String(err),
      keyCount: 0,
    }
  }
}
