import type { SqlScalar } from './types'
import { stringifySqlJson } from './values'

export type ExportFormat = 'csv' | 'json' | 'sql' | 'markdown'

export function isBlob(val: SqlScalar): val is Uint8Array {
  return val instanceof Uint8Array
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

export function bytesToHex(bytes: Uint8Array, maxBytes = bytes.byteLength): string {
  const len = Math.min(bytes.byteLength, maxBytes)
  const parts: string[] = []
  for (let i = 0; i < len; i++) {
    parts.push(bytes[i]!.toString(16).padStart(2, '0'))
  }
  return parts.join('')
}

export function formatHexDump(bytes: Uint8Array, maxBytes = 2048, bytesPerLine = 16): string {
  const limit = Math.min(bytes.byteLength, maxBytes)
  const lines: string[] = []
  for (let offset = 0; offset < limit; offset += bytesPerLine) {
    const addr = offset.toString(16).padStart(8, '0')
    const hexParts: string[] = []
    let ascii = ''
    for (let i = 0; i < bytesPerLine; i++) {
      if (offset + i < limit) {
        const b = bytes[offset + i]!
        hexParts.push(b.toString(16).padStart(2, '0'))
        ascii += b >= 32 && b <= 126 ? String.fromCharCode(b) : '.'
      } else {
        hexParts.push('  ')
        ascii += ' '
      }
      if (bytesPerLine >= 16 && i === 7) hexParts.push('')
    }
    lines.push(`${addr}  ${hexParts.join(' ')}  |${ascii}|`)
  }
  if (bytes.byteLength > maxBytes) {
    lines.push(`...（已截取前 ${formatBytes(maxBytes)}，共 ${formatBytes(bytes.byteLength)}）`)
  }
  return lines.join('\n')
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(binary)
}

export function detectBlobImageMime(bytes: Uint8Array): string | null {
  if (bytes.byteLength < 4) return null
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png'
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) return 'image/gif'
  if (
    bytes.byteLength >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp'
  }
  return null
}

export function tryFormatJsonString(val: SqlScalar): string | null {
  if (typeof val !== 'string') return null
  const t = val.trim()
  if ((t.startsWith('{') && t.endsWith('}')) || (t.startsWith('[') && t.endsWith(']'))) {
    try {
      const parsed = JSON.parse(t)
      return JSON.stringify(parsed, null, 2)
    } catch {
      return null
    }
  }
  return null
}

export function tryFormatEpochHint(val: SqlScalar): string | null {
  if (typeof val !== 'number' || !Number.isFinite(val) || !Number.isInteger(val)) return null
  // 10-digit seconds (2001-2099) or 13-digit milliseconds
  if (val >= 1_000_000_000 && val <= 4_102_444_800) {
    return new Date(val * 1000).toLocaleString()
  }
  if (val >= 1_000_000_000_000 && val <= 4_102_444_800_000) {
    return new Date(val).toLocaleString()
  }
  return null
}

export function quoteSqlIdent(ident: string): string {
  return `"${ident.replace(/"/g, '""')}"`
}

export function sqlLiteral(val: SqlScalar): string {
  if (val === null) return 'NULL'
  if (typeof val === 'bigint') return String(val)
  if (typeof val === 'number') return Number.isFinite(val) ? String(val) : 'NULL'
  if (val instanceof Uint8Array) return `X'${bytesToHex(val)}'`
  return `'${val.replace(/'/g, "''")}'`
}

function csvCell(val: SqlScalar): string {
  if (val === null) return ''
  const str = val instanceof Uint8Array ? `0x${bytesToHex(val)}` : String(val)
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`
  }
  return str
}

export function exportRowsToCsv(columns: string[], rows: SqlScalar[][]): string {
  const header = columns.map((c) => csvCell(c)).join(',')
  const body = rows.map((r) => r.map((v) => csvCell(v)).join(','))
  return '\uFEFF' + [header, ...body].join('\r\n')
}

export function exportRowsToJson(columns: string[], rows: SqlScalar[][]): string {
  const list = rows.map((row) => {
    const obj: Record<string, unknown> = {}
    columns.forEach((col, idx) => {
      const v = row[idx] ?? null
      obj[col] = v instanceof Uint8Array ? { type: 'blob', bytes: v.byteLength, base64: bytesToBase64(v) } : v
    })
    return obj
  })
  return stringifySqlJson(list)
}

export function exportRowsToSqlInsert(tableName: string, columns: string[], rows: SqlScalar[][]): string {
  const table = quoteSqlIdent(tableName || 'exported_table')
  const cols = columns.map((c) => quoteSqlIdent(c)).join(', ')
  return rows.map((row) => `INSERT INTO ${table} (${cols}) VALUES (${row.map((v) => sqlLiteral(v)).join(', ')});`).join('\n')
}

export function exportRowsToMarkdown(columns: string[], rows: SqlScalar[][]): string {
  const esc = (v: SqlScalar) => {
    if (v === null) return '*NULL*'
    if (v instanceof Uint8Array) return `[BLOB ${v.byteLength}B]`
    return String(v).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ')
  }
  const head = `| ${columns.map((c) => esc(c)).join(' | ')} |`
  const sep = `| ${columns.map(() => '---').join(' | ')} |`
  const body = rows.map((r) => `| ${r.map((v) => esc(v)).join(' | ')} |`)
  return [head, sep, ...body].join('\n')
}

export function formatExportPayload(
  format: ExportFormat,
  tableName: string,
  columns: string[],
  rows: SqlScalar[][],
): { content: string; ext: string; mime: string } {
  switch (format) {
    case 'csv':
      return { content: exportRowsToCsv(columns, rows), ext: 'csv', mime: 'text/csv;charset=utf-8' }
    case 'json':
      return { content: exportRowsToJson(columns, rows), ext: 'json', mime: 'application/json;charset=utf-8' }
    case 'sql':
      return { content: exportRowsToSqlInsert(tableName, columns, rows), ext: 'sql', mime: 'application/sql;charset=utf-8' }
    case 'markdown':
      return { content: exportRowsToMarkdown(columns, rows), ext: 'md', mime: 'text/markdown;charset=utf-8' }
  }
}
