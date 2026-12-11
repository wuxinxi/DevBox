import initSqlJs from 'sql.js'
import type { Database, SqlJsStatic, SqlValue, Statement } from 'sql.js'
import wasmUrl from 'sql.js/dist/sql-wasm-browser.wasm?url'
import { gunzipSync, unzipSync } from 'fflate'
import { SAMPLE_DB_SQL } from './sampleDb'
import { quoteSqlIdent } from './exporters'
import { parseSqlNumericInput } from './values'
import { measureStorageRoots } from './storage'
import { sqlTokens, unquoteSqlName, viewQueryDefinition } from './sqlText'
import type {
  BrowseParams,
  BrowseResult,
  ColumnInfo,
  DatabaseStorageStats,
  DbMeta,
  DbSchema,
  ExecSqlResult,
  FilterGroup,
  FilterRule,
  ForeignKeyInfo,
  IndexInfo,
  QueryPlanKind,
  QueryPlanNode,
  QueryPlanStatement,
  QueryResultSet,
  RowMutationField,
  SqlScalar,
  StandaloneIndex,
  TableSchema,
  TableStorageStat,
  TriggerInfo,
  WorkerRequest,
  WorkerResponse,
} from './types'

const SQLITE_MAGIC = 'SQLite format 3\0'
const MAX_SQL_RESULT_ROWS = 2000
const MAX_EXPORT_ROWS = 50000

let sqlJsPromise: Promise<SqlJsStatic> | null = null
let activeDb: Database | null = null
let activeFilename = 'database.db'
let activeFileBytes = 0
let isDirty = false

function getSqlJs(): Promise<SqlJsStatic> {
  if (!sqlJsPromise) {
    const initFn =
      typeof initSqlJs === 'function'
        ? initSqlJs
        : (initSqlJs as unknown as { default: typeof initSqlJs }).default
    sqlJsPromise = initFn({
      locateFile: () => wasmUrl,
    })
  }
  return sqlJsPromise
}

function closeActiveDb() {
  if (activeDb) {
    try {
      activeDb.close()
    } catch {
      // ignore close errors
    }
    activeDb = null
  }
  isDirty = false
}

function ensureDb(): Database {
  if (!activeDb) {
    throw new Error('当前未加载任何 SQLite 数据库文件。')
  }
  return activeDb
}

function checkSqliteHeader(bytes: Uint8Array) {
  if (bytes.byteLength === 0) return
  if (bytes.byteLength < 100) {
    throw new Error(`文件体积过小（${bytes.byteLength} B），不是有效的 SQLite 3 数据库文件。`)
  }
  let header = ''
  for (let i = 0; i < 16; i++) {
    header += String.fromCharCode(bytes[i]!)
  }
  if (header !== SQLITE_MAGIC) {
    throw new Error(
      '文件头不匹配（缺少 "SQLite format 3" 签名）：可能是非 SQLite 文件，或已被 SQLCipher / 第三方加密。纯前端标准引擎无法打开加密库。',
    )
  }
}

function pickDbFromZip(files: Record<string, Uint8Array>): { name: string; data: Uint8Array } | null {
  const entries = Object.entries(files).filter(([, data]) => data.byteLength > 0)
  if (entries.length === 0) return null
  const dbMatch = entries.find(([name]) => /\.(db|sqlite|sqlite3|db3)$/i.test(name))
  if (dbMatch) return { name: dbMatch[0], data: dbMatch[1] }
  // Fallback: check magic header
  for (const [name, data] of entries) {
    if (data.byteLength >= 16) {
      let hdr = ''
      for (let i = 0; i < 16; i++) hdr += String.fromCharCode(data[i]!)
      if (hdr === SQLITE_MAGIC) return { name, data }
    }
  }
  return null
}

function queryScalar(db: Database, sql: string): SqlValue {
  const res = db.exec(sql)
  return res[0]?.values[0]?.[0] ?? null
}

function toSqlScalar(v: SqlScalar): SqlScalar {
  if (v === undefined || v === null) return null
  if (typeof v === 'bigint') {
    return Number.isSafeInteger(Number(v)) ? Number(v) : v
  }
  if (v instanceof Uint8Array) return v
  if (typeof v === 'number' || typeof v === 'string') return v
  return String(v)
}

// sql.js 1.17 supports BigInt reads and bindings; @types/sql.js 1.16 does not declare them.
type IntegerAwareStatement = {
  get(params: null, config: { useBigInt: true }): SqlScalar[]
  bind(values: SqlScalar[]): boolean
}

function readSqlRow(stmt: Statement): SqlScalar[] {
  return (stmt as unknown as IntegerAwareStatement).get(null, { useBigInt: true }).map(toSqlScalar)
}

function bindSqlValues(stmt: Statement, values: SqlScalar[]) {
  const integerStmt = stmt as unknown as IntegerAwareStatement
  integerStmt.bind(values)
}

function createDatabase(SQL: SqlJsStatic, bytes?: Uint8Array): Database {
  const db = new SQL.Database(bytes)
  db.exec('PRAGMA foreign_keys = ON')
  return db
}

function getColumns(db: Database, table: string): ColumnInfo[] {
  return (db.exec(`PRAGMA table_xinfo(${quoteSqlIdent(table)})`)[0]?.values ?? [])
    .filter((c) => Number(c[6]) !== 1)
    .map((c) => ({
      cid: Number(c[0]),
      name: String(c[1]),
      type: String(c[2] ?? ''),
      notnull: Number(c[3]) === 1,
      dfltValue: c[4] != null ? String(c[4]) : null,
      pk: Number(c[5]),
      generated: Number(c[6]) === 2 || Number(c[6]) === 3,
    }))
}

function getRowidAlias(db: Database, table: string): string | null {
  const info = db.exec("SELECT type, wr FROM pragma_table_list WHERE schema = 'main' AND name = ?", [table])[0]?.values[0]
  if (!info || info[0] === 'view' || Number(info[1]) === 1) return null
  // Include hidden virtual-table columns too: any declared name can shadow an internal alias.
  const names = new Set((db.exec(`PRAGMA table_xinfo(${quoteSqlIdent(table)})`)[0]?.values ?? [])
    .map((c) => String(c[1]).toLowerCase()))
  return ['rowid', '_rowid_', 'oid'].find((alias) => !names.has(alias)) ?? null
}

function requireRowidAlias(db: Database, table: string, rowid: string): string {
  const alias = getRowidAlias(db, table)
  if (!alias) throw new Error('该表没有可安全定位的内部行标识，仅支持只读浏览。')
  if (typeof rowid !== 'string' || !/^-?\d+$/.test(rowid) || BigInt.asIntN(64, BigInt(rowid)) !== BigInt(rowid)) {
    throw new Error('无效的 SQLite 行标识。')
  }
  return alias
}

function validateWritableFields(db: Database, table: string, fields: RowMutationField[]) {
  const columns = getColumns(db, table)
  for (const field of fields) {
    const column = columns.find((c) => c.name.toLowerCase() === field.column.toLowerCase())
    if (!column || column.generated) throw new Error(`字段 ${field.column} 不可写入。`)
  }
}

function inspectDatabase(db: Database): { meta: DbMeta; schema: DbSchema } {
  const sqliteVersion = String(queryScalar(db, 'SELECT sqlite_version()') ?? '3.x')
  const pageSize = Number(queryScalar(db, 'PRAGMA page_size') ?? 4096)
  const pageCount = Number(queryScalar(db, 'PRAGMA page_count') ?? 0)
  const encoding = String(queryScalar(db, 'PRAGMA encoding') ?? 'UTF-8')
  const journalMode = String(queryScalar(db, 'PRAGMA journal_mode') ?? 'delete').toLowerCase()
  const userVersion = Number(queryScalar(db, 'PRAGMA user_version') ?? 0)

  const masterRes = db.exec(
    `SELECT type, name, tbl_name, sql FROM sqlite_master
     WHERE name NOT LIKE 'sqlite_%'
     ORDER BY CASE type WHEN 'table' THEN 1 WHEN 'view' THEN 2 WHEN 'index' THEN 3 WHEN 'trigger' THEN 4 ELSE 5 END, name COLLATE NOCASE`,
  )

  const tables: TableSchema[] = []
  const views: TableSchema[] = []
  const indexes: StandaloneIndex[] = []
  const triggers: TriggerInfo[] = []

  const masterRows = masterRes[0]?.values ?? []

  for (const row of masterRows) {
    const objType = String(row[0] ?? '')
    const name = String(row[1] ?? '')
    const tblName = String(row[2] ?? '')
    const sql = row[3] != null ? String(row[3]) : null

    if (objType === 'index') {
      indexes.push({ name, tableName: tblName, sql })
    } else if (objType === 'trigger') {
      triggers.push({ name, tableName: tblName, sql })
    }
  }

  for (const row of masterRows) {
    const objType = String(row[0] ?? '')
    const name = String(row[1] ?? '')
    const sql = row[3] != null ? String(row[3]) : null
    if (objType !== 'table' && objType !== 'view') continue

    const quoted = quoteSqlIdent(name)

    // Columns
    const columns = getColumns(db, name)

    // Row count & rowid check
    let rowCount = 0
    try {
      rowCount = Number(queryScalar(db, `SELECT COUNT(*) FROM ${quoted}`) ?? 0)
    } catch {
      rowCount = 0
    }

    const hasRowid = objType === 'table' && getRowidAlias(db, name) !== null

    // Indexes for table
    const tableIndexes: IndexInfo[] = []
    if (objType === 'table') {
      const idxListRes = db.exec(`PRAGMA index_list(${quoted})`)
      for (const idxRow of idxListRes[0]?.values ?? []) {
        const idxName = String(idxRow[1] ?? '')
        const unique = Number(idxRow[2] ?? 0) === 1
        const origin = String(idxRow[3] ?? 'c')
        const idxColsRes = db.exec(`PRAGMA index_info(${quoteSqlIdent(idxName)})`)
        const idxCols = (idxColsRes[0]?.values ?? []).map((ic) => String(ic[2] ?? ''))
        const matched = indexes.find((ix) => ix.name === idxName)
        tableIndexes.push({
          name: idxName,
          unique,
          partial: Number(idxRow[4] ?? 0) === 1,
          origin,
          columns: idxCols,
          sql: matched?.sql ?? null,
        })
      }
    }

    // Foreign keys
    const foreignKeys: ForeignKeyInfo[] = []
    if (objType === 'table') {
      const fkRes = db.exec(`PRAGMA foreign_key_list(${quoted})`)
      for (const fkRow of fkRes[0]?.values ?? []) {
        foreignKeys.push({
          id: Number(fkRow[0] ?? 0),
          seq: Number(fkRow[1] ?? 0),
          table: String(fkRow[2] ?? ''),
          from: String(fkRow[3] ?? ''),
          to: String(fkRow[4] ?? ''),
          onUpdate: String(fkRow[5] ?? ''),
          onDelete: String(fkRow[6] ?? ''),
        })
      }
    }

    const tableTriggers = triggers.filter((t) => t.tableName === name)

    const schemaItem: TableSchema = {
      name,
      type: objType,
      sql,
      rowCount,
      hasRowid,
      columns,
      indexes: tableIndexes,
      foreignKeys,
      triggers: tableTriggers,
    }

    if (objType === 'table') tables.push(schemaItem)
    else views.push(schemaItem)
  }

  const meta: DbMeta = {
    filename: activeFilename,
    fileBytes: activeFileBytes,
    sqliteVersion,
    pageSize,
    pageCount,
    encoding,
    journalMode,
    userVersion,
    walWarning: journalMode === 'wal',
    tableCount: tables.length,
    viewCount: views.length,
    indexCount: indexes.length,
    triggerCount: triggers.length,
    dirty: isDirty,
  }

  return {
    meta,
    schema: { tables, views, indexes, triggers },
  }
}

function buildRuleClause(
  rule: FilterRule,
  allColumns: string[],
  validColumns: Set<string>,
): { sql: string; bindings: SqlScalar[] } {
  const val = rule.val
  const op = rule.op
  const targetCols =
    rule.col === '__all__' ? allColumns : validColumns.has(rule.col) ? [rule.col] : []
  if (targetCols.length === 0) return { sql: '', bindings: [] }

  if (op === 'isNull') {
    const clauses = targetCols.map((c) => `${quoteSqlIdent(c)} IS NULL`)
    const joiner = rule.col === '__all__' ? ' OR ' : ' AND '
    return { sql: clauses.length > 1 ? `(${clauses.join(joiner)})` : clauses[0]!, bindings: [] }
  }
  if (op === 'notNull') {
    const clauses = targetCols.map((c) => `${quoteSqlIdent(c)} IS NOT NULL`)
    const joiner = rule.col === '__all__' ? ' AND ' : ' OR '
    return { sql: clauses.length > 1 ? `(${clauses.join(joiner)})` : clauses[0]!, bindings: [] }
  }

  if (val.trim() === '') return { sql: '', bindings: [] }

  const bindings: SqlScalar[] = []
  const clauses: string[] = []
  const numericVal = parseSqlNumericInput(val)
  const useNum = typeof numericVal === 'number' || typeof numericVal === 'bigint'

  for (const c of targetCols) {
    const qCol = quoteSqlIdent(c)
    switch (op) {
      case 'contains':
        clauses.push(`CAST(${qCol} AS TEXT) LIKE ? ESCAPE '\\'`)
        bindings.push(`%${val.replace(/[\\%_]/g, (m) => `\\${m}`)}%`)
        break
      case 'startsWith':
        clauses.push(`CAST(${qCol} AS TEXT) LIKE ? ESCAPE '\\'`)
        bindings.push(`${val.replace(/[\\%_]/g, (m) => `\\${m}`)}%`)
        break
      case 'equals':
        clauses.push(`CAST(${qCol} AS TEXT) = ?`)
        bindings.push(val)
        break
      case 'notEquals':
        clauses.push(`(${qCol} IS NULL OR CAST(${qCol} AS TEXT) != ?)`)
        bindings.push(val)
        break
      case 'gt':
        clauses.push(`${qCol} > ?`)
        bindings.push(useNum ? numericVal : val)
        break
      case 'lt':
        clauses.push(`${qCol} < ?`)
        bindings.push(useNum ? numericVal : val)
        break
    }
  }

  if (clauses.length === 0) return { sql: '', bindings: [] }
  const joiner = op === 'notEquals' ? ' AND ' : ' OR '
  return {
    sql: clauses.length > 1 ? `(${clauses.join(joiner)})` : clauses[0]!,
    bindings,
  }
}

function buildGroupClause(
  group: FilterGroup,
  allColumns: string[],
  validColumns: Set<string>,
): { sql: string; bindings: SqlScalar[] } {
  const parts: string[] = []
  const bindings: SqlScalar[] = []

  for (const item of group.items) {
    const built =
      item.kind === 'group'
        ? buildGroupClause(item, allColumns, validColumns)
        : buildRuleClause(item, allColumns, validColumns)
    if (built.sql) {
      parts.push(built.sql)
      bindings.push(...built.bindings)
    }
  }

  if (parts.length === 0) return { sql: '', bindings: [] }
  if (parts.length === 1) return { sql: parts[0]!, bindings }
  const joiner = group.mode === 'or' ? ' OR ' : ' AND '
  return {
    sql: `(${parts.join(joiner)})`,
    bindings,
  }
}

function buildWhereClause(
  params: Pick<BrowseParams, 'filterCol' | 'filterOp' | 'filterVal' | 'filterMode' | 'filters' | 'filterGroup'>,
  allColumns: string[],
): { whereSql: string; bindings: SqlScalar[] } {
  const validColumns = new Set(allColumns)
  if (params.filterGroup) {
    const built = buildGroupClause(params.filterGroup, allColumns, validColumns)
    return {
      whereSql: built.sql ? `WHERE ${built.sql}` : '',
      bindings: built.bindings,
    }
  }

  const rules: FilterRule[] =
    params.filters && params.filters.length > 0
      ? params.filters
      : [{ col: params.filterCol, op: params.filterOp, val: params.filterVal }]

  const parts: string[] = []
  const bindings: SqlScalar[] = []
  for (const rule of rules) {
    const built = buildRuleClause(rule, allColumns, validColumns)
    if (built.sql) {
      parts.push(built.sql)
      bindings.push(...built.bindings)
    }
  }

  if (parts.length === 0) return { whereSql: '', bindings: [] }
  const joiner = params.filterMode === 'or' ? ' OR ' : ' AND '
  return {
    whereSql: `WHERE ${parts.join(joiner)}`,
    bindings,
  }
}

function browseTable(db: Database, params: BrowseParams): BrowseResult {
  const t0 = performance.now()
  const qTable = quoteSqlIdent(params.table)

  const columns = getColumns(db, params.table).map((c) => c.name)
  const rowidAlias = getRowidAlias(db, params.table)
  const hasRowid = rowidAlias !== null

  const totalRows = Number(queryScalar(db, `SELECT COUNT(*) FROM ${qTable}`) ?? 0)
  const { whereSql, bindings } = buildWhereClause(params, columns)

  const countStmt = db.prepare(`SELECT COUNT(*) AS cnt FROM ${qTable} ${whereSql}`)
  bindSqlValues(countStmt, bindings)
  let filteredRows = totalRows
  if (countStmt.step()) {
    filteredRows = Number(countStmt.get()[0] ?? 0)
  }
  countStmt.free()

  let orderSql = ''
  if (params.sortCol && columns.includes(params.sortCol)) {
    const dir = params.sortDir === 'desc' ? 'DESC' : 'ASC'
    orderSql = `ORDER BY ${quoteSqlIdent(params.sortCol)} ${dir}`
  }

  const offset = Math.max(0, (params.page - 1) * params.pageSize)
  const columnList = columns.map(quoteSqlIdent).join(', ')
  const selectCols = rowidAlias ? `CAST(${rowidAlias} AS TEXT), ${columnList}` : columnList
  const dataSql = `SELECT ${selectCols} FROM ${qTable} ${whereSql} ${orderSql} LIMIT ? OFFSET ?`
  const dataStmt = db.prepare(dataSql)
  bindSqlValues(dataStmt, [...bindings, params.pageSize, offset])

  const rows: SqlScalar[][] = []
  const rowids: (string | null)[] = []
  while (dataStmt.step()) {
    const raw = readSqlRow(dataStmt)
    if (hasRowid) {
      rowids.push(raw[0] != null ? String(raw[0]) : null)
      rows.push(raw.slice(1))
    } else {
      rowids.push(null)
      rows.push(raw)
    }
  }
  dataStmt.free()

  return {
    table: params.table,
    columns,
    hasRowid,
    rowids,
    rows,
    totalRows,
    filteredRows,
    durationMs: Math.round((performance.now() - t0) * 100) / 100,
  }
}

function exportTableRows(
  db: Database,
  params: Omit<BrowseParams, 'page' | 'pageSize'>,
  maxRows = MAX_EXPORT_ROWS,
  omitGenerated = false,
): { columns: string[]; rows: SqlScalar[][]; truncated: boolean } {
  const qTable = quoteSqlIdent(params.table)
  const allColumns = getColumns(db, params.table)
  const columns = allColumns.filter((c) => !omitGenerated || !c.generated).map((c) => c.name)
  const { whereSql, bindings } = buildWhereClause(params, allColumns.map((c) => c.name))

  let orderSql = ''
  if (params.sortCol && allColumns.some((c) => c.name === params.sortCol)) {
    const dir = params.sortDir === 'desc' ? 'DESC' : 'ASC'
    orderSql = `ORDER BY ${quoteSqlIdent(params.sortCol)} ${dir}`
  }

  const stmt = db.prepare(`SELECT ${columns.map(quoteSqlIdent).join(', ')} FROM ${qTable} ${whereSql} ${orderSql} LIMIT ?`)
  bindSqlValues(stmt, [...bindings, maxRows + 1])

  const rows: SqlScalar[][] = []
  let truncated = false
  while (stmt.step()) {
    if (rows.length >= maxRows) {
      truncated = true
      break
    }
    rows.push(readSqlRow(stmt))
  }
  stmt.free()

  return { columns, rows, truncated }
}

function mightAlterSchemaOrData(sql: string): { schema: boolean; write: boolean } {
  const upper = sql.toUpperCase()
  const schema = /\b(CREATE|ALTER|DROP|ATTACH|DETACH|VACUUM|REINDEX|PRAGMA\s+USER_VERSION)\b/.test(upper)
  const write = schema || /\b(INSERT|UPDATE|DELETE|REPLACE)\b/.test(upper)
  return { schema, write }
}

function databaseRevision(db: Database): string {
  return [
    queryScalar(db, 'SELECT total_changes()'),
    queryScalar(db, 'PRAGMA schema_version'),
    queryScalar(db, 'PRAGMA user_version'),
  ].join(':')
}

function splitSqlStatements(sql: string): string[] {
  const statements: string[] = []
  let start = 0
  for (const token of sqlTokens(sql)) {
    if (token.quoted || token.text !== ';') continue
    const chunk = sql.slice(start, token.start).trim()
    if (chunk) statements.push(chunk)
    start = token.end
  }
  const tail = sql.slice(start).trim()
  if (tail) statements.push(tail)
  return statements
}

function stripLeadingComments(sql: string): string {
  const first = sqlTokens(sql)[0]
  return first ? sql.slice(first.start) : ''
}

function planTableAliases(db: Database, sql: string): Map<string, string> {
  const tables = (db.exec("SELECT name FROM sqlite_schema WHERE type = 'table'")[0]?.values ?? []).map((r) => String(r[0]))
  const aliases = new Map(tables.map((name) => [name.toLowerCase(), name]))
  const tokens = sqlTokens(sql)
  const reserved = new Set(['WHERE', 'ON', 'USING', 'JOIN', 'LEFT', 'RIGHT', 'INNER', 'CROSS', 'FULL', 'OUTER', 'GROUP', 'ORDER', 'LIMIT', 'UNION', 'INDEXED', 'NOT', 'SET', 'RETURNING'])
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]!
    if (token.quoted || !/^(FROM|JOIN|UPDATE|INTO)$/i.test(token.text)) continue
    let tableIndex = i + 1
    if (tokens[tableIndex + 1]?.text === '.') tableIndex += 2
    const name = unquoteSqlName(tokens[tableIndex]?.text ?? '')
    const real = tables.find((t) => t.toLowerCase() === name.toLowerCase())
    if (!real) continue
    let aliasIndex = tableIndex + 1
    if (!tokens[aliasIndex]?.quoted && tokens[aliasIndex]?.text.toUpperCase() === 'AS') aliasIndex++
    const alias = tokens[aliasIndex]
    if (alias && (alias.quoted || (/^[\w\u0080-\uffff]+$/.test(alias.text) && !reserved.has(alias.text.toUpperCase())))) {
      aliases.set(unquoteSqlName(alias.text).toLowerCase(), real)
    }
  }
  return aliases
}

function classifyPlanDetail(detail: string, aliases: Map<string, string>): Omit<QueryPlanNode, 'id' | 'parent' | 'detail'> {
  const upper = detail.toUpperCase()
  let kind: QueryPlanKind = 'other'
  if (upper.includes('USE TEMP B-TREE')) kind = 'temp'
  else if (upper.startsWith('SEARCH ')) kind = 'search'
  else if (upper.startsWith('SCAN ')) kind = 'scan'
  else if (/COMPOUND|CO-ROUTINE|COROUTINE|MERGE|MULTI-INDEX|MATERIALIZE|SUBQUERY/.test(upper)) kind = 'compound'

  const label = detail.match(/^(?:SCAN|SEARCH)\s+(?:TABLE\s+)?(.+?)(?:\s+USING\b|\s+VIRTUAL TABLE\b|$)/i)?.[1]
  const tableLabel = label ? unquoteSqlName(label.trim()) : undefined
  const tableName = tableLabel ? aliases.get(tableLabel.toLowerCase()) : undefined
  const index = detail.match(/USING\s+(COVERING\s+)?INDEX\s+(.+?)(?:\s+\(|$)/i)
  const isCoveringIndex = /USING\s+(?:AUTOMATIC\s+(?:PARTIAL\s+)?)?COVERING\s+INDEX/i.test(detail)
  const primary = /USING\s+(?:INTEGER\s+)?PRIMARY\s+KEY/i.test(detail)
  const automatic = /USING\s+AUTOMATIC\b/i.test(detail)
  const usesIndex = Boolean(index || primary || automatic || /VIRTUAL TABLE INDEX/i.test(detail))
  const indexName = index?.[2] ? unquoteSqlName(index[2]) : primary ? 'PRIMARY KEY' : automatic ? '自动索引' : undefined
  return { kind, tableLabel, tableName, indexName, isCoveringIndex, usesIndex }
}

function explainQueryPlan(db: Database, rawSql: string): { statements: QueryPlanStatement[]; durationMs: number } {
  const t0 = performance.now()
  const rawChunks = splitSqlStatements(rawSql)
    .map(stripLeadingComments)
    .filter((s) => s.length > 0)

  if (rawChunks.length === 0) {
    throw new Error('请输入需要分析执行计划的 SQL 语句。')
  }

  const statements: QueryPlanStatement[] = []
  for (const chunk of rawChunks) {
    const tokens = sqlTokens(chunk)
    let first = 0
    if (!tokens[0]?.quoted && tokens[0]?.text.toUpperCase() === 'EXPLAIN') {
      first = 1
      if (tokens[1]?.text.toUpperCase() === 'QUERY' && tokens[2]?.text.toUpperCase() === 'PLAN') first = 3
    }
    const token = tokens[first]
    const clean = token ? chunk.slice(token.start).trim() : ''
    if (!clean) continue
    // Some PRAGMAs change connection settings during preparation, even under EXPLAIN.
    if (token?.quoted || !/^(SELECT|WITH|VALUES|INSERT|UPDATE|DELETE|REPLACE)$/i.test(token?.text ?? '')) {
      throw new Error('执行计划仅支持 SELECT / WITH / VALUES 或 INSERT / UPDATE / DELETE / REPLACE，请移除 PRAGMA 和 DDL 语句。')
    }
    const res = db.exec(`EXPLAIN QUERY PLAN ${clean}`)
    const aliases = planTableAliases(db, clean)
    const nodes: QueryPlanNode[] = (res[0]?.values ?? []).map((row) => {
      const detail = String(row[3] ?? '')
      return {
        id: Number(row[0] ?? 0),
        parent: Number(row[1] ?? 0),
        detail,
        ...classifyPlanDetail(detail, aliases),
      }
    })
    statements.push({ sql: clean, nodes })
  }

  if (statements.length === 0) {
    throw new Error('未找到可分析的 SQL 语句。')
  }

  return {
    statements,
    durationMs: Math.round((performance.now() - t0) * 100) / 100,
  }
}

function analyzeDatabaseStorage(db: Database): DatabaseStorageStats {
  const pageSize = Number(queryScalar(db, 'PRAGMA page_size') ?? 4096)
  const freelistPages = Number(queryScalar(db, 'PRAGMA freelist_count') ?? 0)
  const bytes = db.export()
  activeFileBytes = bytes.byteLength
  const objects = (db.exec(
    "SELECT name, tbl_name, type, rootpage FROM sqlite_schema WHERE type IN ('table', 'index')",
  )[0]?.values ?? []).map((r) => ({ name: String(r[0]), table: String(r[1]), type: String(r[2]), rootPage: Number(r[3]) }))
  const sizes = measureStorageRoots(bytes, [{ name: 'sqlite_schema', rootPage: 1 }, ...objects])
  const tables: TableStorageStat[] = []
  for (const object of objects) {
    if (object.type !== 'table' || object.name.toLowerCase().startsWith('sqlite_')) continue
    const rowCount = Number(queryScalar(db, `SELECT COUNT(*) FROM ${quoteSqlIdent(object.name)}`) ?? 0)
    const tableBytes = sizes.get(object.name) ?? 0
    const indexBytes = objects.filter((o) => o.type === 'index' && o.table === object.name)
      .reduce((sum, index) => sum + (sizes.get(index.name) ?? 0), 0)
    tables.push({
      name: object.name, rowCount,
      columnCount: getColumns(db, object.name).length,
      indexCount: (db.exec(`PRAGMA index_list(${quoteSqlIdent(object.name)})`)[0]?.values ?? []).length,
      tableBytes, indexBytes, allocatedBytes: tableBytes + indexBytes,
      avgRowBytes: rowCount > 0 ? Math.round(tableBytes / rowCount) : 0,
    })
  }
  tables.sort((a, b) => b.allocatedBytes - a.allocatedBytes || a.name.localeCompare(b.name))
  const tableBytes = tables.reduce((sum, t) => sum + t.tableBytes, 0)
  const indexBytes = tables.reduce((sum, t) => sum + t.indexBytes, 0)
  const totalAllocatedBytes = tableBytes + indexBytes
  const reclaimableBytes = freelistPages * pageSize
  return {
    fileBytes: bytes.byteLength, pageSize, pageCount: bytes.byteLength / pageSize, freelistPages, reclaimableBytes,
    totalRows: tables.reduce((sum, t) => sum + t.rowCount, 0),
    totalAllocatedBytes, tableBytes, indexBytes,
    systemBytes: Math.max(0, bytes.byteLength - totalAllocatedBytes - reclaimableBytes), tables,
  }
}

function withSchemaSavepoint(db: Database, action: () => void) {
  db.exec('SAVEPOINT devbox_schema_edit')
  try {
    action()
    // Resolve views before committing so a malformed replacement preserves the old definition.
    inspectDatabase(db)
    db.exec('RELEASE devbox_schema_edit')
  } catch (err) {
    db.exec('ROLLBACK TO devbox_schema_edit; RELEASE devbox_schema_edit')
    throw err
  }
}

function runSingleDdl(db: Database, sql: string, kind: 'INDEX' | 'VIEW') {
  const tokens = sqlTokens(sql)
  if (tokens.some((t, i) => !t.quoted && t.text === ';' && i < tokens.length - 1)) {
    throw new Error('仅允许单条对象定义语句。')
  }
  let count = 0
  for (const stmt of db.iterateStatements(sql)) {
    const normalized = stripLeadingComments(stmt.getSQL())
    if (++count > 1 || !new RegExp(`^CREATE\\s+(?:UNIQUE\\s+)?${kind}\\b`, 'i').test(normalized)) {
      throw new Error('仅允许单条对象定义语句。')
    }
    stmt.step()
  }
  if (count !== 1) throw new Error('请输入对象定义语句。')
}

function saveView(db: Database, viewName: string, query: string, replaceExisting: boolean) {
  if (!viewName.trim() || /^sqlite_/i.test(viewName)) throw new Error('请输入有效的视图名称。')
  const first = sqlTokens(query)[0]
  if (!first || first.quoted || !/^(SELECT|WITH|VALUES)$/i.test(first.text)) {
    throw new Error('视图定义必须为 SELECT / WITH / VALUES 查询。')
  }
  const existing = db.exec('SELECT type, sql FROM sqlite_schema WHERE name = ? COLLATE NOCASE', [viewName])[0]?.values[0]
  if (existing && (existing[0] !== 'view' || !replaceExisting)) throw new Error(`对象 ${viewName} 已存在。`)
  const columnsSql = existing ? viewQueryDefinition(String(existing[1])).columnsSql : ''
  const triggers = db.exec("SELECT sql FROM sqlite_schema WHERE type = 'trigger' AND tbl_name = ? COLLATE NOCASE", [viewName])[0]?.values ?? []
  withSchemaSavepoint(db, () => {
    if (existing) db.exec(`DROP VIEW ${quoteSqlIdent(viewName)}`)
    runSingleDdl(db, `CREATE VIEW ${quoteSqlIdent(viewName)}${columnsSql} AS ${query}`, 'VIEW')
    db.exec(`SELECT * FROM ${quoteSqlIdent(viewName)} LIMIT 0`)
    for (const trigger of triggers) if (trigger[0]) db.exec(String(trigger[0]))
  })
}

function executeSql(db: Database, sql: string, maxRows: number): QueryResultSet[] {
  const results: QueryResultSet[] = []
  // Step all statements, but retain only the display limit and read integers before Number rounding.
  for (const stmt of db.iterateStatements(sql)) {
    const columns = stmt.getColumnNames()
    const rows: SqlScalar[][] = []
    let totalCount = 0
    while (stmt.step()) {
      if (rows.length < maxRows) rows.push(readSqlRow(stmt))
      totalCount++
    }
    if (columns.length) results.push({ columns, rows, truncated: totalCount > maxRows, totalCount })
  }
  return results
}

function respond(res: WorkerResponse, transfer?: Transferable[]) {
  if (transfer && transfer.length > 0) {
    self.postMessage(res, { transfer })
  } else {
    self.postMessage(res)
  }
}

self.onmessage = async (ev: MessageEvent<WorkerRequest>) => {
  const msg = ev.data
  try {
    switch (msg.type) {
      case 'openFile': {
        respond({ id: msg.id, ok: true, type: 'progress', stage: '正在初始化 SQLite WASM 引擎…' })
        const SQL = await getSqlJs()

        const lower = msg.file.name.toLowerCase()
        let resolvedName = msg.file.name
        let bytes: Uint8Array = new Uint8Array(await msg.file.arrayBuffer())

        if (lower.endsWith('.gz')) {
          respond({ id: msg.id, ok: true, type: 'progress', stage: '正在解压 .gz 数据库文件…' })
          bytes = gunzipSync(bytes)
          resolvedName = resolvedName.replace(/\.gz$/i, '')
        } else if (lower.endsWith('.zip')) {
          respond({ id: msg.id, ok: true, type: 'progress', stage: '正在从 .zip 中定位数据库…' })
          const picked = pickDbFromZip(unzipSync(bytes))
          if (!picked) {
            throw new Error('压缩包内未找到有效的 .db / .sqlite 数据库文件。')
          }
          bytes = picked.data
          resolvedName = picked.name
        }

        checkSqliteHeader(bytes)
        respond({ id: msg.id, ok: true, type: 'progress', stage: '正在解析库结构与元数据…' })

        closeActiveDb()
        activeDb = createDatabase(SQL, bytes)
        activeFilename = resolvedName
        activeFileBytes = bytes.byteLength
        isDirty = false

        const { meta, schema } = inspectDatabase(activeDb)
        respond({ id: msg.id, ok: true, type: 'opened', meta, schema })
        break
      }

      case 'openBuffer': {
        respond({ id: msg.id, ok: true, type: 'progress', stage: '正在初始化 SQLite WASM 引擎…' })
        const SQL = await getSqlJs()
        const bytes = new Uint8Array(msg.buffer)
        checkSqliteHeader(bytes)

        closeActiveDb()
        activeDb = createDatabase(SQL, bytes)
        activeFilename = msg.filename
        activeFileBytes = bytes.byteLength
        isDirty = false

        const { meta, schema } = inspectDatabase(activeDb)
        respond({ id: msg.id, ok: true, type: 'opened', meta, schema })
        break
      }

      case 'createEmpty': {
        respond({ id: msg.id, ok: true, type: 'progress', stage: '正在初始化空白 SQLite 数据库…' })
        const SQL = await getSqlJs()
        closeActiveDb()
        activeDb = createDatabase(SQL)
        activeFilename = msg.filename || 'new-database.db'
        activeFileBytes = 0
        isDirty = true

        const { meta, schema } = inspectDatabase(activeDb)
        respond({ id: msg.id, ok: true, type: 'opened', meta, schema })
        break
      }

      case 'loadSample': {
        respond({ id: msg.id, ok: true, type: 'progress', stage: '正在构建演示业务数据库…' })
        const SQL = await getSqlJs()
        closeActiveDb()
        activeDb = createDatabase(SQL)
        activeDb.exec(SAMPLE_DB_SQL)
        activeFilename = 'devbox-sample.db'
        activeFileBytes = activeDb.export().byteLength
        isDirty = false

        const { meta, schema } = inspectDatabase(activeDb)
        respond({ id: msg.id, ok: true, type: 'opened', meta, schema })
        break
      }

      case 'refreshSchema': {
        const db = ensureDb()
        const { meta, schema } = inspectDatabase(db)
        respond({ id: msg.id, ok: true, type: 'schema', meta, schema })
        break
      }

      case 'browseTable': {
        const db = ensureDb()
        const data = browseTable(db, msg.params)
        respond({ id: msg.id, ok: true, type: 'browsed', data })
        break
      }

      case 'execSql': {
        const db = ensureDb()
        const maxRows = msg.maxRows ?? MAX_SQL_RESULT_ROWS
        const t0 = performance.now()
        const before = databaseRevision(db)
        let results: QueryResultSet[]
        try {
          results = executeSql(db, msg.sql, maxRows)
        } catch (err) {
          // Earlier statements may have committed even though a later statement failed.
          isDirty ||= databaseRevision(db) !== before
          const { meta, schema } = inspectDatabase(db)
          respond({
            id: msg.id, ok: false, type: 'error',
            error: err instanceof Error ? err.message : String(err), meta, schema,
          })
          break
        }
        const durationMs = Math.round((performance.now() - t0) * 100) / 100

        const flags = mightAlterSchemaOrData(msg.sql)
        const changed = databaseRevision(db) !== before
        const rowsModified = flags.write ? db.getRowsModified() : 0
        if (flags.write || changed) {
          isDirty = true
        }

        const data: ExecSqlResult = {
          results,
          rowsModified,
          durationMs,
          schemaChanged: flags.schema || flags.write || changed,
        }

        if (data.schemaChanged) {
          const { meta, schema } = inspectDatabase(db)
          respond({ id: msg.id, ok: true, type: 'executed', data, meta, schema })
        } else {
          respond({ id: msg.id, ok: true, type: 'executed', data })
        }
        break
      }

      case 'explainQuery': {
        const db = ensureDb()
        const { statements, durationMs } = explainQueryPlan(db, msg.sql)
        respond({ id: msg.id, ok: true, type: 'queryPlan', statements, durationMs })
        break
      }

      case 'analyzeStorage': {
        const db = ensureDb()
        const stats = analyzeDatabaseStorage(db)
        respond({ id: msg.id, ok: true, type: 'storageStats', stats })
        break
      }

      case 'createIndex': {
        const db = ensureDb()
        withSchemaSavepoint(db, () => runSingleDdl(db, msg.sql, 'INDEX'))
        isDirty = true
        const { meta, schema } = inspectDatabase(db)
        respond({ id: msg.id, ok: true, type: 'schema', meta, schema })
        break
      }

      case 'saveView': {
        const db = ensureDb()
        saveView(db, msg.viewName, msg.query, msg.replaceExisting)
        isDirty = true
        const { meta, schema } = inspectDatabase(db)
        respond({ id: msg.id, ok: true, type: 'schema', meta, schema })
        break
      }

      case 'previewView': {
        const db = ensureDb()
        const tokens = sqlTokens(msg.query)
        const last = tokens[tokens.length - 1]
        const query = last?.text === ';' && !last.quoted ? msg.query.slice(0, last.start) : msg.query
        if (sqlTokens(query).some((t) => !t.quoted && t.text === ';')) throw new Error('仅支持预览一条查询。')
        const stmt = db.prepare(`SELECT * FROM (\n${query}\n) LIMIT 11`)
        try {
          const columns = stmt.getColumnNames()
          const rows: SqlScalar[][] = []
          while (stmt.step()) rows.push(readSqlRow(stmt))
          respond({ id: msg.id, ok: true, type: 'viewPreview', data: { columns, rows: rows.slice(0, 10), truncated: rows.length > 10, totalCount: rows.length } })
        } finally {
          stmt.free()
        }
        break
      }

      case 'dropView': {
        const db = ensureDb()
        // Roll back if another view would become invalid after the deletion.
        withSchemaSavepoint(db, () => db.exec(`DROP VIEW ${quoteSqlIdent(msg.viewName)}`))
        isDirty = true
        const { meta, schema } = inspectDatabase(db)
        respond({ id: msg.id, ok: true, type: 'schema', meta, schema })
        break
      }

      case 'insertRow': {
        const db = ensureDb()
        validateWritableFields(db, msg.table, msg.fields)
        const qTable = quoteSqlIdent(msg.table)
        if (msg.fields.length === 0) {
          db.exec(`INSERT INTO ${qTable} DEFAULT VALUES`)
        } else {
          const cols = msg.fields.map((f) => quoteSqlIdent(f.column)).join(', ')
          const placeholders = msg.fields.map(() => '?').join(', ')
          const stmt = db.prepare(`INSERT INTO ${qTable} (${cols}) VALUES (${placeholders})`)
          try {
            bindSqlValues(stmt, msg.fields.map((f) => f.value))
            stmt.step()
          } finally {
            stmt.free()
          }
        }
        isDirty = true
        const rowsModified = db.getRowsModified()
        const { meta, schema } = inspectDatabase(db)
        respond({ id: msg.id, ok: true, type: 'mutated', rowsModified, meta, schema })
        break
      }

      case 'updateRow': {
        const db = ensureDb()
        if (msg.fields.length === 0) {
          throw new Error('没有可更新的字段。')
        }
        validateWritableFields(db, msg.table, msg.fields)
        const rowidAlias = requireRowidAlias(db, msg.table, msg.rowid)
        const qTable = quoteSqlIdent(msg.table)
        const setSql = msg.fields.map((f) => `${quoteSqlIdent(f.column)} = ?`).join(', ')
        const stmt = db.prepare(`UPDATE ${qTable} SET ${setSql} WHERE ${rowidAlias} = ?`)
        try {
          bindSqlValues(stmt, [...msg.fields.map((f) => f.value), msg.rowid])
          stmt.step()
        } finally {
          stmt.free()
        }
        isDirty = true
        const rowsModified = db.getRowsModified()
        const { meta, schema } = inspectDatabase(db)
        respond({ id: msg.id, ok: true, type: 'mutated', rowsModified, meta, schema })
        break
      }

      case 'deleteRow': {
        const db = ensureDb()
        const rowidAlias = requireRowidAlias(db, msg.table, msg.rowid)
        const qTable = quoteSqlIdent(msg.table)
        const stmt = db.prepare(`DELETE FROM ${qTable} WHERE ${rowidAlias} = ?`)
        try {
          stmt.bind([msg.rowid])
          stmt.step()
        } finally {
          stmt.free()
        }
        isDirty = true
        const rowsModified = db.getRowsModified()
        const { meta, schema } = inspectDatabase(db)
        respond({ id: msg.id, ok: true, type: 'mutated', rowsModified, meta, schema })
        break
      }

      case 'deleteRows': {
        const db = ensureDb()
        if (msg.rowids.length === 0) {
          throw new Error('未选择任何可删除的行。')
        }
        const rowidAlias = requireRowidAlias(db, msg.table, msg.rowids[0]!)
        const qTable = quoteSqlIdent(msg.table)
        let totalDeleted = 0
        db.exec('BEGIN IMMEDIATE')
        try {
          const stmt = db.prepare(`DELETE FROM ${qTable} WHERE ${rowidAlias} = ?`)
          try {
            for (const rid of msg.rowids) {
              if (!/^-?\d+$/.test(rid.trim())) {
                throw new Error('当前表缺少可用行标识，无法安全定位并删除该行。')
              }
              stmt.reset()
              stmt.bind([rid])
              stmt.step()
              totalDeleted += db.getRowsModified()
            }
          } finally {
            stmt.free()
          }
          db.exec('COMMIT')
        } catch (err) {
          try {
            db.exec('ROLLBACK')
          } catch {
            // ignore rollback errors
          }
          throw err
        }
        isDirty = true
        const { meta, schema } = inspectDatabase(db)
        respond({ id: msg.id, ok: true, type: 'mutated', rowsModified: totalDeleted, meta, schema })
        break
      }

      case 'lookupForeignRow': {
        const db = ensureDb()
        const tableExists = db.exec(
          "SELECT 1 FROM sqlite_master WHERE type IN ('table', 'view') AND name = ?",
          [msg.table],
        )[0]?.values.length
        if (!tableExists) {
          throw new Error(`关联目标对象 "${msg.table}" 不存在。`)
        }
        const columns = getColumns(db, msg.table)
        if (!columns.some((c) => c.name === msg.column)) {
          throw new Error(`目标表 "${msg.table}" 中不存在列 "${msg.column}"。`)
        }
        const qTable = quoteSqlIdent(msg.table)
        const qCol = quoteSqlIdent(msg.column)
        const colSql = columns.map((c) => quoteSqlIdent(c.name)).join(', ')
        const stmt = db.prepare(`SELECT ${colSql} FROM ${qTable} WHERE ${qCol} = ? LIMIT 5`)
        const rows: SqlScalar[][] = []
        try {
          bindSqlValues(stmt, [msg.value])
          while (stmt.step()) {
            rows.push(readSqlRow(stmt))
          }
        } finally {
          stmt.free()
        }
        respond({ id: msg.id, ok: true, type: 'foreignRow', table: msg.table, columns, rows })
        break
      }

      case 'exportTable': {
        const db = ensureDb()
        const res = exportTableRows(db, msg.params, msg.maxRows ?? MAX_EXPORT_ROWS, msg.omitGenerated)
        respond({ id: msg.id, ok: true, type: 'exportedRows', ...res })
        break
      }

      case 'vacuum': {
        const db = ensureDb()
        db.exec('VACUUM')
        isDirty = true
        activeFileBytes = db.export().byteLength
        const { meta, schema } = inspectDatabase(db)
        respond({ id: msg.id, ok: true, type: 'schema', meta, schema })
        break
      }

      case 'exportDb': {
        const db = ensureDb()
        const exported = db.export()
        activeFileBytes = exported.byteLength
        const copy = new Uint8Array(exported.byteLength)
        copy.set(exported)
        const buffer = copy.buffer
        respond({ id: msg.id, ok: true, type: 'exportedDb', buffer, filename: activeFilename }, [buffer])
        break
      }

      case 'close': {
        closeActiveDb()
        activeFileBytes = 0
        respond({ id: msg.id, ok: true, type: 'closed' })
        break
      }
    }
  } catch (err) {
    respond({
      id: msg.id,
      ok: false,
      type: 'error',
      error: err instanceof Error ? err.message : String(err),
    })
  }
}
