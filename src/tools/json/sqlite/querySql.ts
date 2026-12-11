import { quoteSqlIdent, sqlLiteral } from './exporters'
import type { BrowseParams, ColumnInfo, FilterGroup, FilterRule, RowMutationField, SqlScalar, TableSchema } from './types'
import { formatSqlDefault, parseSqlNumericInput } from './values'

type FilterWhereInput = Pick<
  BrowseParams,
  'filterCol' | 'filterOp' | 'filterVal' | 'filterMode' | 'filters' | 'filterGroup'
>

export type SqlParamEmitter = (val: SqlScalar) => string

function buildRuleClauseWith(
  rule: FilterRule,
  allColumns: string[],
  validColumns: Set<string>,
  emitParam: SqlParamEmitter,
): string {
  const val = rule.val
  const op = rule.op
  const targetCols =
    rule.col === '__all__' ? allColumns : validColumns.has(rule.col) ? [rule.col] : []
  if (targetCols.length === 0) return ''

  if (op === 'isNull') {
    const clauses = targetCols.map((c) => `${quoteSqlIdent(c)} IS NULL`)
    const joiner = rule.col === '__all__' ? ' OR ' : ' AND '
    return clauses.length > 1 ? `(${clauses.join(joiner)})` : clauses[0]!
  }
  if (op === 'notNull') {
    const clauses = targetCols.map((c) => `${quoteSqlIdent(c)} IS NOT NULL`)
    const joiner = rule.col === '__all__' ? ' AND ' : ' OR '
    return clauses.length > 1 ? `(${clauses.join(joiner)})` : clauses[0]!
  }

  if (val.trim() === '') return ''

  const clauses: string[] = []
  const numericVal = parseSqlNumericInput(val)
  const useNum = typeof numericVal === 'number' || typeof numericVal === 'bigint'

  for (const c of targetCols) {
    const qCol = quoteSqlIdent(c)
    switch (op) {
      case 'contains':
        clauses.push(`CAST(${qCol} AS TEXT) LIKE ${emitParam(`%${val.replace(/[\\%_]/g, (m) => `\\${m}`)}%`)} ESCAPE '\\'`)
        break
      case 'startsWith':
        clauses.push(`CAST(${qCol} AS TEXT) LIKE ${emitParam(`${val.replace(/[\\%_]/g, (m) => `\\${m}`)}%`)} ESCAPE '\\'`)
        break
      case 'equals':
        clauses.push(`CAST(${qCol} AS TEXT) = ${emitParam(val)}`)
        break
      case 'notEquals':
        clauses.push(`(${qCol} IS NULL OR CAST(${qCol} AS TEXT) != ${emitParam(val)})`)
        break
      case 'gt':
        clauses.push(`${qCol} > ${emitParam(useNum ? numericVal : val)}`)
        break
      case 'lt':
        clauses.push(`${qCol} < ${emitParam(useNum ? numericVal : val)}`)
        break
    }
  }

  if (clauses.length === 0) return ''
  const joiner = op === 'notEquals' ? ' AND ' : ' OR '
  return clauses.length > 1 ? `(${clauses.join(joiner)})` : clauses[0]!
}

function buildGroupClauseWith(
  group: FilterGroup,
  allColumns: string[],
  validColumns: Set<string>,
  emitParam: SqlParamEmitter,
): string {
  const parts: string[] = []
  for (const item of group.items) {
    const built =
      item.kind === 'group'
        ? buildGroupClauseWith(item, allColumns, validColumns, emitParam)
        : buildRuleClauseWith(item, allColumns, validColumns, emitParam)
    if (built) parts.push(built)
  }

  if (parts.length === 0) return ''
  if (parts.length === 1) return parts[0]!
  const joiner = group.mode === 'or' ? ' OR ' : ' AND '
  return `(${parts.join(joiner)})`
}

function buildWhereClauseWith(
  params: FilterWhereInput,
  allColumns: string[],
  emitParam: SqlParamEmitter,
): string {
  const validColumns = new Set(allColumns)
  if (params.filterGroup) {
    const built = buildGroupClauseWith(params.filterGroup, allColumns, validColumns, emitParam)
    return built ? `WHERE ${built}` : ''
  }

  const rules: FilterRule[] =
    params.filters && params.filters.length > 0
      ? params.filters
      : [{ col: params.filterCol, op: params.filterOp, val: params.filterVal }]

  const parts: string[] = []
  for (const rule of rules) {
    const built = buildRuleClauseWith(rule, allColumns, validColumns, emitParam)
    if (built) parts.push(built)
  }

  if (parts.length === 0) return ''
  const joiner = params.filterMode === 'or' ? ' OR ' : ' AND '
  return `WHERE ${parts.join(joiner)}`
}

/** Builds a parameterized SQLite WHERE clause + bindings for Worker queries. */
export function buildWhereClause(
  params: FilterWhereInput,
  allColumns: string[],
): { whereSql: string; bindings: SqlScalar[] } {
  const bindings: SqlScalar[] = []
  const whereSql = buildWhereClauseWith(params, allColumns, (val) => {
    bindings.push(val)
    return '?'
  })
  return { whereSql, bindings }
}

/** Builds a standalone WHERE clause with escaped SQL literals for copy/debug export. */
export function buildReadableWhereClause(params: FilterWhereInput, allColumns: string[]): string {
  return buildWhereClauseWith(params, allColumns, sqlLiteral)
}

export interface BrowseSelectSqlOptions extends FilterWhereInput {
  table: string
  allColumns: string[]
  visibleColumns?: string[]
  sortCol?: string | null
  sortDir?: 'asc' | 'desc'
  limit?: number | null
  offset?: number | null
}

/** Builds an executable SELECT query matching the current visual browse state. */
export function buildBrowseSelectSql(options: BrowseSelectSqlOptions): string {
  const qTable = quoteSqlIdent(options.table)
  const visible = (options.visibleColumns ?? []).filter((c) => options.allColumns.includes(c))
  const selectExpr =
    visible.length > 0 && visible.length < options.allColumns.length
      ? visible.map(quoteSqlIdent).join(', ')
      : '*'

  const whereSql = buildReadableWhereClause(options, options.allColumns)
  const lines = [`SELECT ${selectExpr}`, `FROM ${qTable}`]
  if (whereSql) lines.push(whereSql)

  if (options.sortCol && options.allColumns.includes(options.sortCol)) {
    const dir = options.sortDir === 'desc' ? 'DESC' : 'ASC'
    lines.push(`ORDER BY ${quoteSqlIdent(options.sortCol)} ${dir}`)
  }

  if (options.limit != null && Number.isInteger(options.limit) && options.limit > 0) {
    const off = options.offset != null && Number.isInteger(options.offset) && options.offset > 0 ? options.offset : 0
    lines.push(off > 0 ? `LIMIT ${options.limit} OFFSET ${off}` : `LIMIT ${options.limit}`)
  }

  return `${lines.join('\n')};`
}

function rowidLiteral(rowid: string): string {
  return /^-?\d+$/.test(rowid.trim()) ? rowid.trim() : sqlLiteral(rowid)
}

/** Builds a single-row WHERE condition using explicit PK columns when present, or rowid otherwise. */
export function buildRowWhereCondition(
  tableSchema: TableSchema | null | undefined,
  columns: string[],
  values: SqlScalar[],
  rowid: string | null,
): string {
  const pkCols = (tableSchema?.columns ?? [])
    .filter((c) => c.pk > 0)
    .sort((a, b) => a.pk - b.pk)

  if (pkCols.length > 0) {
    const parts: string[] = []
    let complete = true
    for (const pk of pkCols) {
      const idx = columns.indexOf(pk.name)
      if (idx < 0) {
        complete = false
        break
      }
      const val = values[idx] ?? null
      parts.push(val === null ? `${quoteSqlIdent(pk.name)} IS NULL` : `${quoteSqlIdent(pk.name)} = ${sqlLiteral(val)}`)
    }
    if (complete && parts.length > 0) {
      return parts.join(' AND ')
    }
  }

  if (rowid !== null) {
    return `rowid = ${rowidLiteral(rowid)}`
  }

  // Fallback for views/tables without rowid when no PK metadata is matched
  const fallbackParts: string[] = []
  columns.forEach((col, idx) => {
    const val = values[idx] ?? null
    if (val instanceof Uint8Array) return
    fallbackParts.push(val === null ? `${quoteSqlIdent(col)} IS NULL` : `${quoteSqlIdent(col)} = ${sqlLiteral(val)}`)
  })
  return fallbackParts.join(' AND ') || '1 = 0'
}

export function buildInsertRowSql(tableName: string, fields: RowMutationField[]): string {
  const qTable = quoteSqlIdent(tableName)
  if (fields.length === 0) {
    return `INSERT INTO ${qTable} DEFAULT VALUES;`
  }
  const cols = fields.map((f) => quoteSqlIdent(f.column)).join(', ')
  const vals = fields.map((f) => sqlLiteral(f.value)).join(', ')
  return `INSERT INTO ${qTable} (${cols}) VALUES (${vals});`
}

export function buildUpdateRowSql(
  tableName: string,
  fields: RowMutationField[],
  whereCondition: string,
): string {
  if (fields.length === 0) return ''
  const qTable = quoteSqlIdent(tableName)
  const assignments = fields.map((f) => `${quoteSqlIdent(f.column)} = ${sqlLiteral(f.value)}`).join(', ')
  return `UPDATE ${qTable}\nSET ${assignments}\nWHERE ${whereCondition};`
}

export function buildDeleteRowSql(tableName: string, whereCondition: string): string {
  return `DELETE FROM ${quoteSqlIdent(tableName)}\nWHERE ${whereCondition};`
}

export function buildBatchDeleteSql(
  tableName: string,
  tableSchema: TableSchema | null | undefined,
  columns: string[],
  rows: SqlScalar[][],
  rowids: (string | null)[],
): string {
  if (rows.length === 0) return ''
  const qTable = quoteSqlIdent(tableName)
  const pkCols = (tableSchema?.columns ?? [])
    .filter((c) => c.pk > 0)
    .sort((a, b) => a.pk - b.pk)

  if (pkCols.length === 1) {
    const pkName = pkCols[0]!.name
    const pkIdx = columns.indexOf(pkName)
    if (pkIdx >= 0) {
      const vals = rows.map((r) => r[pkIdx] ?? null)
      if (vals.every((v) => v !== null)) {
        return `DELETE FROM ${qTable}\nWHERE ${quoteSqlIdent(pkName)} IN (${vals.map(sqlLiteral).join(', ')});`
      }
    }
  }

  if (pkCols.length === 0 && rowids.every((id): id is string => id !== null)) {
    return `DELETE FROM ${qTable}\nWHERE rowid IN (${rowids.map(rowidLiteral).join(', ')});`
  }

  return rows
    .map((row, idx) => buildDeleteRowSql(tableName, buildRowWhereCondition(tableSchema, columns, row, rowids[idx] ?? null)))
    .join('\n')
}

export function buildAddColumnSql(
  tableName: string,
  col: Pick<ColumnInfo, 'name' | 'type' | 'notnull' | 'dfltValue'>,
): string {
  const name = col.name.trim()
  if (!name) return ''
  const parts = [quoteSqlIdent(name), col.type || 'TEXT']
  if (col.notnull) parts.push('NOT NULL')
  const dflt = formatSqlDefault(col.dfltValue ?? '', col.type || 'TEXT')
  if (dflt) parts.push(`DEFAULT ${dflt}`)
  return `ALTER TABLE ${quoteSqlIdent(tableName)} ADD COLUMN ${parts.join(' ')};`
}

export function buildRenameTableSql(oldName: string, newName: string): string {
  const next = newName.trim()
  if (!oldName || !next) return ''
  return `ALTER TABLE ${quoteSqlIdent(oldName)} RENAME TO ${quoteSqlIdent(next)};`
}
