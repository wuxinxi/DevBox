import type { FilterOperator, TableSchema } from './types'
import { quoteSqlIdent, sqlLiteral } from './exporters'
import { sqlTokens, unquoteSqlName } from './sqlText'

export interface ViewField {
  source: number
  column: string
  alias: string
  aggregate: '' | 'COUNT' | 'SUM' | 'AVG' | 'MIN' | 'MAX'
}

export interface ViewJoin {
  id: number
  table: string
  type: 'LEFT' | 'INNER'
  pairs: { source: number; column: string; target: string }[]
}

export interface ViewCondition {
  source: number
  column: string
  op: FilterOperator
  value: string
  valueType: 'text' | 'number'
}

export interface ViewDraft {
  table: string
  fields: ViewField[]
  joins: ViewJoin[]
  conditions: ViewCondition[]
  conditionMode: 'AND' | 'OR'
  sort: { source: number; column: string; direction: 'ASC' | 'DESC' }[]
  distinct: boolean
  limit: number | null
}

function reference(source: number, column: string): string {
  return `${quoteSqlIdent(`t${source}`)}.${quoteSqlIdent(column)}`
}

/** Creates collision-free output names when joined tables contain the same column names. */
export function viewFieldAlias(column: string, table: string, fields: ViewField[]): string {
  const used = new Set(fields.map((f) => f.alias.toLowerCase()))
  const base = used.has(column.toLowerCase()) ? `${table}_${column}` : column
  let candidate = base
  let suffix = 2
  while (used.has(candidate.toLowerCase())) candidate = `${base}_${suffix++}`
  return candidate
}

/** Builds a single SELECT from selected schema fields; values and identifiers are escaped separately. */
export function buildViewQuery(draft: ViewDraft): string {
  const fields = draft.fields.map((f) => {
    const ref = f.column === '*' ? '*' : reference(f.source, f.column)
    return `  ${f.aggregate ? `${f.aggregate}(${ref})` : ref} AS ${quoteSqlIdent(f.alias)}`
  })
  const lines = [`SELECT${draft.distinct ? ' DISTINCT' : ''}\n${fields.join(',\n')}`, `FROM ${quoteSqlIdent(draft.table)} AS "t0"`]
  for (const join of draft.joins) {
    lines.push(`${join.type} JOIN ${quoteSqlIdent(join.table)} AS ${quoteSqlIdent(`t${join.id}`)}\n  ON ${join.pairs.map((p) => `${reference(p.source, p.column)} = ${reference(join.id, p.target)}`).join(' AND ')}`)
  }
  if (draft.conditions.length) {
    lines.push(`WHERE ${draft.conditions.map((c) => {
      const ref = reference(c.source, c.column)
      if (c.op === 'isNull') return `${ref} IS NULL`
      if (c.op === 'notNull') return `${ref} IS NOT NULL`
      if (c.op === 'contains' || c.op === 'startsWith') {
        const escaped = c.value.replace(/[\\%_]/g, (m) => `\\${m}`)
        return `${ref} LIKE ${sqlLiteral(`${c.op === 'contains' ? '%' : ''}${escaped}%`)} ESCAPE '\\'`
      }
      const numeric = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(c.value.trim())
      const literal = c.valueType === 'number' && numeric ? c.value.trim() : sqlLiteral(c.value)
      const operator = { equals: '=', notEquals: '<>', gt: '>', lt: '<' }[c.op]
      return `${ref} ${operator} ${literal}`
    }).join(`\n  ${draft.conditionMode} `)}`)
  }
  if (draft.fields.some((f) => f.aggregate)) {
    const group = draft.fields.filter((f) => !f.aggregate).map((f) => reference(f.source, f.column))
    if (group.length) lines.push(`GROUP BY ${[...new Set(group)].join(', ')}`)
  }
  if (draft.sort.length) lines.push(`ORDER BY ${draft.sort.map((s) => `${reference(s.source, s.column)} ${s.direction}`).join(', ')}`)
  if (draft.limit !== null) lines.push(`LIMIT ${draft.limit}`)
  return lines.join('\n')
}

/** Suggests complete foreign-key joins in either direction, including composite and implicit primary keys. */
export function suggestViewJoins(sources: { id: number; table: string }[], tables: TableSchema[]): Omit<ViewJoin, 'id'>[] {
  const suggestions: Omit<ViewJoin, 'id'>[] = []
  for (const source of sources) {
    const current = tables.find((t) => t.name === source.table)
    if (!current) continue
    for (const candidate of tables) {
      for (const [owner, target, reverse] of [[current, candidate, false], [candidate, current, true]] as const) {
        const groups = new Map<number, typeof owner.foreignKeys>()
        for (const fk of owner.foreignKeys.filter((f) => f.table.toLowerCase() === target.name.toLowerCase())) {
          groups.set(fk.id, [...(groups.get(fk.id) ?? []), fk])
        }
        for (const group of groups.values()) {
          const keys = target.columns.filter((c) => c.pk > 0).sort((a, b) => a.pk - b.pk)
          const pairs = group.sort((a, b) => a.seq - b.seq).map((fk) => {
            const from = owner.columns.find((c) => c.name.toLowerCase() === fk.from.toLowerCase())?.name || ''
            const to = fk.to ? target.columns.find((c) => c.name.toLowerCase() === fk.to.toLowerCase())?.name || '' : keys[fk.seq]?.name || ''
            return { source: source.id, column: reverse ? to : from, target: reverse ? from : to }
          })
          if (pairs.every((p) => p.column && p.target)) suggestions.push({ table: candidate.name, type: 'LEFT', pairs })
        }
      }
    }
  }
  return suggestions.filter((s, i) => suggestions.findIndex((other) => JSON.stringify(other) === JSON.stringify(s)) === i)
}

/**
 * Restores queries produced by the visual builder and simple single-table SELECT views.
 * Unsupported expressions return null so opening an existing view never rewrites its SQL.
 */
export function parseViewQuery(query: string, tables: TableSchema[]): ViewDraft | null {
  const tokens = sqlTokens(query).filter((t) => t.text !== ';' || t.quoted)
  let i = 0
  const peek = () => tokens[i]
  const is = (text: string) => !peek()?.quoted && peek()?.text.toUpperCase() === text
  const take = (text: string) => { if (!is(text)) throw new Error('unsupported'); i++ }
  const ident = () => {
    const token = tokens[i++]
    if (!token || token.text.startsWith("'") || (!token.quoted && !/^[\w\u0080-\uffff]+$/.test(token.text))) throw new Error('unsupported')
    return unquoteSqlName(token.text)
  }
  const ref = () => {
    const first = ident()
    if (!is('.')) return { source: 0, column: first }
    take('.')
    if (!/^t\d+$/.test(first)) throw new Error('unsupported')
    return { source: Number(first.slice(1)), column: ident() }
  }
  try {
    take('SELECT')
    const distinct = is('DISTINCT')
    if (distinct) i++
    const fields: ViewField[] = []
    const star = is('*')
    if (star) i++
    else {
      do {
        let aggregate: ViewField['aggregate'] = ''
        if (!peek()?.quoted && /^(COUNT|SUM|AVG|MIN|MAX)$/i.test(peek()?.text ?? '')) {
          aggregate = ident().toUpperCase() as ViewField['aggregate']
          take('(')
        }
        const field = is('*') ? (i++, { source: 0, column: '*' }) : ref()
        if (aggregate) take(')')
        let alias = field.column
        if (is('AS')) { i++; alias = ident() }
        fields.push({ ...field, aggregate, alias })
        if (!is(',')) break
        i++
      } while (true)
    }
    take('FROM')
    const table = ident()
    if (!tables.some((t) => t.name === table)) return null
    if (is('AS')) { i++; if (ident() !== 't0') return null }
    if (star) for (const c of tables.find((t) => t.name === table)!.columns) fields.push({ source: 0, column: c.name, alias: c.name, aggregate: '' })
    const draft: ViewDraft = { table, fields, joins: [], conditions: [], conditionMode: 'AND', sort: [], distinct, limit: null }
    while (is('LEFT') || is('INNER')) {
      const type = ident().toUpperCase() as ViewJoin['type']
      take('JOIN')
      const target = ident()
      take('AS')
      const alias = ident()
      if (!/^t\d+$/.test(alias)) return null
      const id = Number(alias.slice(1))
      take('ON')
      const pairs: ViewJoin['pairs'] = []
      do {
        const left = ref(); take('='); const right = ref()
        if (right.source !== id) return null
        pairs.push({ source: left.source, column: left.column, target: right.column })
        if (!is('AND')) break
        i++
      } while (true)
      draft.joins.push({ id, table: target, type, pairs })
    }
    if (is('WHERE')) {
      i++
      let mode: ViewDraft['conditionMode'] | null = null
      do {
        const field = ref()
        let op: FilterOperator
        let value = ''
        let valueType: ViewCondition['valueType'] = 'text'
        if (is('IS')) {
          i++; const not = is('NOT'); if (not) i++; take('NULL'); op = not ? 'notNull' : 'isNull'
        } else {
          const operator = tokens[i++]?.text.toUpperCase()
          const operators: Record<string, FilterOperator> = { '=': 'equals', '>': 'gt', '<': 'lt', 'LIKE': 'contains' }
          if (operator === '<' && is('>')) { i++; op = 'notEquals' }
          else if (operator && operators[operator]) op = operators[operator]!
          else return null
          const start = i
          if (is('-') || is('+')) i++
          const literal = tokens[i++]
          if (!literal) return null
          if (literal.text.startsWith("'")) value = unquoteSqlName(literal.text)
          else {
            if (is('.')) { i++; if (!tokens[i++]) return null }
            value = query.slice(tokens[start]!.start, tokens[i - 1]!.end)
            if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value)) return null
            valueType = 'number'
          }
          if (operator === 'LIKE') {
            take('ESCAPE'); if (unquoteSqlName(tokens[i++]?.text || '') !== '\\') return null
            if (!value.endsWith('%')) return null
            op = value.startsWith('%') ? 'contains' : 'startsWith'
            value = value.slice(op === 'contains' ? 1 : 0, -1).replace(/\\([\\%_])/g, '$1')
          }
        }
        draft.conditions.push({ ...field, op, value, valueType })
        if (!is('AND') && !is('OR')) break
        const nextMode = ident().toUpperCase() as ViewDraft['conditionMode']
        if (mode && mode !== nextMode) return null
        mode = nextMode; draft.conditionMode = nextMode
      } while (true)
    }
    if (is('GROUP')) {
      i++; take('BY')
      const group = []
      do { group.push(ref()); if (!is(',')) break; i++ } while (true)
      const expected = draft.fields.filter((f) => !f.aggregate).map(({ source, column }) => ({ source, column }))
      if (!draft.fields.some((f) => f.aggregate) || JSON.stringify(group) !== JSON.stringify(expected)) return null
    } else if (draft.fields.some((f) => f.aggregate) && draft.fields.some((f) => !f.aggregate)) return null
    if (is('ORDER')) {
      i++; take('BY')
      do {
        const field = ref()
        const direction = is('DESC') ? 'DESC' : 'ASC'
        if (is('ASC') || is('DESC')) i++
        draft.sort.push({ ...field, direction })
        if (!is(',')) break
        i++
      } while (true)
    }
    if (is('LIMIT')) { i++; draft.limit = Number(ident()); if (!Number.isSafeInteger(draft.limit) || draft.limit < 1) return null }
    if (i !== tokens.length) return null
    const sources = [{ id: 0, table }, ...draft.joins.map((j) => ({ id: j.id, table: j.table }))]
    if (new Set(sources.map((s) => s.id)).size !== sources.length) return null
    const validRef = (field: { source: number; column: string }) => tables.find((t) => t.name === sources.find((s) => s.id === field.source)?.table)?.columns.some((c) => c.name === field.column)
    if (draft.fields.some((f) => f.column !== '*' && !validRef(f)) || draft.conditions.some((c) => !validRef(c)) || draft.sort.some((s) => !validRef(s))) return null
    if (draft.joins.some((j) => j.pairs.some((p) => p.source >= j.id || !validRef(p) || !validRef({ source: j.id, column: p.target })))) return null
    return draft
  } catch { return null }
}
