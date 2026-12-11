interface SqlToken {
  text: string
  start: number
  end: number
  quoted: boolean
  depth: number
}

/** Reads SQL tokens while keeping literals, quoted identifiers and comments out of keyword matching. */
export function sqlTokens(sql: string): SqlToken[] {
  const tokens: SqlToken[] = []
  let i = 0
  let depth = 0
  while (i < sql.length) {
    if (/\s/.test(sql[i]!)) { i++; continue }
    if (sql.startsWith('--', i)) {
      while (i < sql.length && sql[i] !== '\n') i++
      continue
    }
    if (sql.startsWith('/*', i)) {
      const end = sql.indexOf('*/', i + 2)
      i = end < 0 ? sql.length : end + 2
      continue
    }
    const start = i
    const ch = sql[i++]!
    const quoted = ['\'', '"', '`', '['].includes(ch)
    if (quoted) {
      const closing = ch === '[' ? ']' : ch
      while (i < sql.length) {
        if (sql[i++] === closing) {
          if (ch !== '[' && sql[i] === closing) { i++; continue }
          break
        }
      }
    } else if (/[\w$\u0080-\uffff]/.test(ch)) {
      while (i < sql.length && /[\w$\u0080-\uffff]/.test(sql[i]!)) i++
    }
    if (ch === ')') depth--
    tokens.push({ text: sql.slice(start, i), start, end: i, quoted, depth })
    if (ch === '(') depth++
  }
  return tokens
}

/** Extracts a view's query, preserving any explicit column list for safe editing. */
export function viewQueryDefinition(ddl: string): { query: string; columnsSql: string } {
  const tokens = sqlTokens(ddl)
  const as = tokens.findIndex((t) => !t.quoted && t.depth === 0 && t.text.toUpperCase() === 'AS')
  if (as < 0) throw new Error('无法解析视图定义。')
  const columnsStart = tokens.findIndex((t, i) => i < as && t.depth === 0 && t.text === '(')
  const columnsEnd = columnsStart < 0 ? -1 : tokens.findIndex((t, i) => i > columnsStart && i < as && t.depth === 0 && t.text === ')')
  return {
    query: ddl.slice(tokens[as]!.end).trim().replace(/;\s*$/, ''),
    columnsSql: columnsEnd < 0 ? '' : ddl.slice(tokens[columnsStart]!.start, tokens[columnsEnd]!.end),
  }
}

/** Decodes a quoted SQL identifier for matching plan labels against schema names. */
export function unquoteSqlName(text: string): string {
  const first = text[0]
  if (first === '[' && text.endsWith(']')) return text.slice(1, -1)
  if ((first === '"' || first === '`' || first === "'") && text.endsWith(first)) {
    return text.slice(1, -1).split(first + first).join(first)
  }
  return text
}
