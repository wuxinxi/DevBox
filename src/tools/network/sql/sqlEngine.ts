import { format, type SqlLanguage, type KeywordCase } from 'sql-formatter'

export type SqlDialect = Extract<SqlLanguage, 'mysql' | 'postgresql' | 'sqlite' | 'tsql' | 'sql'>
export type SqlMode = 'format' | 'minify'

export interface SqlFormatOptions {
  mode: SqlMode
  dialect: SqlDialect
  keywordCase: KeywordCase
  indent: number
  stripComments: boolean
}

export interface SqlAnalysis {
  statements: number
  tables: string[]
  warnings: string[]
}

/**
 * Strip `-- ...` and `/* ... *\/` SQL comments while preserving string literals and quoted identifiers.
 */
export function stripSqlComments(sql: string): string {
  let out = ''
  let i = 0
  const len = sql.length

  while (i < len) {
    const ch = sql[i]!
    const next = sql[i + 1]

    // String or quoted identifier ('...', "...", `...`)
    if (ch === "'" || ch === '"' || ch === '`') {
      const quote = ch
      out += ch
      i++
      while (i < len) {
        const c = sql[i]!
        out += c
        i++
        if (c === '\\' && i < len) {
          out += sql[i]!
          i++
          continue
        }
        if (c === quote) {
          if (sql[i] === quote) {
            out += sql[i]!
            i++
            continue
          }
          break
        }
      }
      continue
    }

    // Line comment --
    if (ch === '-' && next === '-') {
      i += 2
      while (i < len && sql[i] !== '\n') i++
      continue
    }

    // Block comment /* ... */
    if (ch === '/' && next === '*') {
      i += 2
      while (i < len && !(sql[i] === '*' && sql[i + 1] === '/')) i++
      i += 2
      out += ' '
      continue
    }

    out += ch
    i++
  }

  return out
}

/**
 * Safely collapse SQL to a single line while preserving string literals & quoted identifiers.
 * When comments are kept, converts `-- line comments` into `/* block comments *\/` so trailing SQL is never commented out.
 */
export function minifySql(sql: string, stripComments = true): string {
  const source = stripComments ? stripSqlComments(sql) : sql
  let out = ''
  let i = 0
  const len = source.length
  let pendingSpace = false

  while (i < len) {
    const ch = source[i]!
    const next = source[i + 1]

    if (ch === "'" || ch === '"' || ch === '`') {
      if (pendingSpace && out.length) out += ' '
      pendingSpace = false
      const quote = ch
      out += ch
      i++
      while (i < len) {
        const c = source[i]!
        out += c
        i++
        if (c === '\\' && i < len) {
          out += source[i]!
          i++
          continue
        }
        if (c === quote) {
          if (source[i] === quote) {
            out += source[i]!
            i++
            continue
          }
          break
        }
      }
      continue
    }

    // Preserve line comment as safe /* ... */ block comment in single-line output
    if (ch === '-' && next === '-') {
      i += 2
      let comment = ''
      while (i < len && source[i] !== '\n') {
        comment += source[i]!
        i++
      }
      const safe = comment.replace(/\*\//g, '* /').trim()
      if (safe) {
        if (out.length && !out.endsWith(' ')) out += ' '
        out += `/* ${safe} */`
        pendingSpace = true
      }
      continue
    }

    // Preserve block comment /* ... */
    if (ch === '/' && next === '*') {
      if (pendingSpace && out.length) out += ' '
      pendingSpace = false
      let block = '/*'
      i += 2
      while (i < len && !(source[i] === '*' && source[i + 1] === '/')) {
        block += source[i]!
        i++
      }
      if (i < len) {
        block += '*/'
        i += 2
      }
      out += block.replace(/\s+/g, ' ')
      pendingSpace = true
      continue
    }

    if (/\s/.test(ch)) {
      pendingSpace = true
      i++
      continue
    }

    if (pendingSpace && out.length) {
      const prev = out[out.length - 1]!
      const noSpaceBefore = '),;'.includes(ch)
      const noSpaceAfter = '('.includes(prev)
      if (!noSpaceBefore && !noSpaceAfter) out += ' '
    }
    pendingSpace = false
    out += ch
    i++
  }

  return out.trim()
}

export function processSql(
  raw: string,
  opts: SqlFormatOptions,
): { output: string; error: string } {
  if (!raw.trim()) return { output: '', error: '' }

  const prepared = opts.stripComments ? stripSqlComments(raw) : raw

  if (opts.mode === 'minify') {
    return { output: minifySql(prepared, false), error: '' }
  }

  try {
    const formatted = format(prepared, {
      language: opts.dialect,
      tabWidth: opts.indent,
      keywordCase: opts.keywordCase,
      linesBetweenQueries: 2,
    })
    return { output: formatted, error: '' }
  } catch (err) {
    return {
      output: '',
      error: err instanceof Error ? err.message : String(err),
    }
  }
}

export function analyzeSql(raw: string): SqlAnalysis {
  const clean = stripSqlComments(raw).trim()
  if (!clean) return { statements: 0, tables: [], warnings: [] }

  // Split statements by semicolon outside quotes (rough safe split)
  const stmts = clean
    .split(/;(?=(?:[^'"]*['"][^'"]*['"])*[^'"]*$)/)
    .map((s) => s.trim())
    .filter(Boolean)

  const tableSet = new Set<string>()
  const tableRe = /\b(?:FROM|JOIN|INTO|UPDATE|TABLE(?:\s+IF\s+(?:NOT\s+)?EXISTS)?)\s+[`"[]?([A-Za-z_][\w$.]*)[`"\]]?/gi
  let m: RegExpExecArray | null
  while ((m = tableRe.exec(clean)) !== null) {
    const name = m[1]!
    if (!/^(?:SELECT|SET|VALUES|WHERE|ON|AS|LATERAL|UNNEST)$/i.test(name)) {
      tableSet.add(name)
    }
  }

  const warnings: string[] = []
  for (let idx = 0; idx < stmts.length; idx++) {
    const s = stmts[idx]!
    if (/^\s*(?:UPDATE|DELETE)\b/i.test(s) && !/\bWHERE\b/i.test(s)) {
      const verb = /^\s*DELETE\b/i.test(s) ? 'DELETE' : 'UPDATE'
      warnings.push(`第 ${idx + 1} 条 ${verb} 语句缺少 WHERE 条件，执行将影响整张表！`)
    }
    if (/^\s*DROP\s+(?:TABLE|DATABASE)\b/i.test(s)) {
      warnings.push(`第 ${idx + 1} 条包含高危 DROP 操作，请确认目标环境。`)
    }
  }

  return {
    statements: stmts.length,
    tables: [...tableSet].slice(0, 12),
    warnings,
  }
}
