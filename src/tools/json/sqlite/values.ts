/** Parses numeric editor input without rounding SQLite's signed 64-bit integers. */
export function parseSqlNumericInput(text: string): number | bigint | string {
  const trimmed = text.trim()
  if (/^[+-]?\d+$/.test(trimmed)) {
    const integer = BigInt(trimmed)
    const number = Number(integer)
    return Number.isSafeInteger(number) ? number : integer
  }
  const number = Number(trimmed)
  if (trimmed && Number.isFinite(number) && (String(number) === trimmed || /^-?\d+(\.\d+)?$/.test(trimmed))) {
    // Let SQLite apply affinity when a decimal literal cannot safely round-trip through Number.
    if (Number.isInteger(number) && !Number.isSafeInteger(number)) return text
    return number
  }
  return text
}

/** Encodes large integers as decimal strings so JSON consumers retain every digit. */
export function stringifySqlJson(value: unknown): string {
  return JSON.stringify(value, (_key, item) => typeof item === 'bigint' ? String(item) : item, 2)
}

/** Formats defaults consistently for CREATE TABLE and ALTER TABLE column definitions. */
export function formatSqlDefault(raw: string, columnType: string): string {
  const text = raw.trim()
  if (!text) return ''
  const upper = text.toUpperCase()
  if (['NULL', 'CURRENT_TIMESTAMP', 'CURRENT_DATE', 'CURRENT_TIME'].includes(upper)) return upper
  if (text.startsWith('(') && text.endsWith(')')) return text
  if ((text.startsWith("'") && text.endsWith("'")) || (text.startsWith('"') && text.endsWith('"'))) return text
  if (/^(INTEGER|INT|REAL|NUMERIC)$/i.test(columnType) && /^-?\d+(\.\d+)?$/.test(text)) return text
  return `'${text.replace(/'/g, "''")}'`
}
