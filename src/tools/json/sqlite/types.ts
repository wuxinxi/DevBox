export type SqlScalar = number | bigint | string | Uint8Array | null

export interface DbMeta {
  filename: string
  fileBytes: number
  sqliteVersion: string
  pageSize: number
  pageCount: number
  encoding: string
  journalMode: string
  userVersion: number
  walWarning: boolean
  tableCount: number
  viewCount: number
  indexCount: number
  triggerCount: number
  dirty: boolean
}

export interface ColumnInfo {
  cid: number
  name: string
  type: string
  notnull: boolean
  dfltValue: string | null
  pk: number
  generated: boolean
}

export interface IndexInfo {
  name: string
  unique: boolean
  partial: boolean
  origin: string
  columns: string[]
  sql: string | null
}

export interface ForeignKeyInfo {
  id: number
  seq: number
  table: string
  from: string
  to: string
  onUpdate: string
  onDelete: string
}

export interface TriggerInfo {
  name: string
  tableName: string
  sql: string | null
}

export interface TableSchema {
  name: string
  type: 'table' | 'view'
  sql: string | null
  rowCount: number
  hasRowid: boolean
  columns: ColumnInfo[]
  indexes: IndexInfo[]
  foreignKeys: ForeignKeyInfo[]
  triggers: TriggerInfo[]
}

export interface StandaloneIndex {
  name: string
  tableName: string
  sql: string | null
}

export interface DbSchema {
  tables: TableSchema[]
  views: TableSchema[]
  indexes: StandaloneIndex[]
  triggers: TriggerInfo[]
}

export type FilterOperator = 'contains' | 'equals' | 'notEquals' | 'startsWith' | 'gt' | 'lt' | 'isNull' | 'notNull'

export interface FilterRule {
  col: string // '__all__' or exact column name
  op: FilterOperator
  val: string
}

export type FilterNode =
  | ({ kind: 'rule' } & FilterRule)
  | FilterGroup

export interface FilterGroup {
  kind: 'group'
  mode: 'and' | 'or'
  items: FilterNode[]
}

export interface BrowseParams {
  table: string
  page: number
  pageSize: number
  sortCol: string | null
  sortDir: 'asc' | 'desc'
  filterCol: string // '__all__' or exact column name
  filterOp: FilterOperator
  filterVal: string
  filterMode?: 'and' | 'or'
  filters?: FilterRule[]
  filterGroup?: FilterGroup
}

export interface BrowseResult {
  table: string
  columns: string[]
  hasRowid: boolean
  rowids: (string | null)[]
  rows: SqlScalar[][]
  totalRows: number
  filteredRows: number
  durationMs: number
}

export interface QueryResultSet {
  columns: string[]
  rows: SqlScalar[][]
  truncated: boolean
  totalCount: number
}

export type QueryPlanKind = 'search' | 'scan' | 'temp' | 'compound' | 'other'

export interface QueryPlanNode {
  id: number
  parent: number
  detail: string
  kind: QueryPlanKind
  tableName?: string
  tableLabel?: string
  indexName?: string
  isCoveringIndex?: boolean
  usesIndex?: boolean
}

export interface QueryPlanStatement {
  sql: string
  nodes: QueryPlanNode[]
}

export interface TableStorageStat {
  name: string
  rowCount: number
  columnCount: number
  indexCount: number
  tableBytes: number
  indexBytes: number
  allocatedBytes: number
  avgRowBytes: number
}

export interface DatabaseStorageStats {
  fileBytes: number
  pageSize: number
  pageCount: number
  freelistPages: number
  reclaimableBytes: number
  totalRows: number
  totalAllocatedBytes: number
  tableBytes: number
  indexBytes: number
  systemBytes: number
  tables: TableStorageStat[]
}

export interface ExecSqlResult {
  results: QueryResultSet[]
  rowsModified: number
  durationMs: number
  schemaChanged: boolean
}

export interface RowMutationField {
  column: string
  value: SqlScalar
}

export type WorkerRequest =
  | { id: number; type: 'openFile'; file: File }
  | { id: number; type: 'openBuffer'; buffer: ArrayBuffer; filename: string }
  | { id: number; type: 'createEmpty'; filename: string }
  | { id: number; type: 'loadSample' }
  | { id: number; type: 'refreshSchema' }
  | { id: number; type: 'browseTable'; params: BrowseParams }
  | { id: number; type: 'execSql'; sql: string; maxRows?: number }
  | { id: number; type: 'explainQuery'; sql: string }
  | { id: number; type: 'analyzeStorage' }
  | { id: number; type: 'createIndex'; sql: string }
  | { id: number; type: 'saveView'; viewName: string; query: string; replaceExisting: boolean }
  | { id: number; type: 'previewView'; query: string }
  | { id: number; type: 'dropView'; viewName: string }
  | { id: number; type: 'insertRow'; table: string; fields: RowMutationField[] }
  | { id: number; type: 'updateRow'; table: string; rowid: string; fields: RowMutationField[] }
  | { id: number; type: 'deleteRow'; table: string; rowid: string }
  | { id: number; type: 'deleteRows'; table: string; rowids: string[] }
  | { id: number; type: 'lookupForeignRow'; table: string; column: string; value: SqlScalar }
  | { id: number; type: 'exportTable'; params: Omit<BrowseParams, 'page' | 'pageSize'>; maxRows?: number; omitGenerated?: boolean }
  | { id: number; type: 'vacuum' }
  | { id: number; type: 'exportDb' }
  | { id: number; type: 'close' }

export type WorkerResponse =
  | { id: number; ok: true; type: 'progress'; stage: string }
  | { id: number; ok: true; type: 'opened'; meta: DbMeta; schema: DbSchema }
  | { id: number; ok: true; type: 'schema'; meta: DbMeta; schema: DbSchema }
  | { id: number; ok: true; type: 'browsed'; data: BrowseResult }
  | { id: number; ok: true; type: 'executed'; data: ExecSqlResult; meta?: DbMeta; schema?: DbSchema }
  | { id: number; ok: true; type: 'queryPlan'; statements: QueryPlanStatement[]; durationMs: number }
  | { id: number; ok: true; type: 'viewPreview'; data: QueryResultSet }
  | { id: number; ok: true; type: 'storageStats'; stats: DatabaseStorageStats }
  | { id: number; ok: true; type: 'mutated'; rowsModified: number; meta: DbMeta; schema: DbSchema }
  | { id: number; ok: true; type: 'foreignRow'; table: string; columns: ColumnInfo[]; rows: SqlScalar[][] }
  | { id: number; ok: true; type: 'exportedRows'; columns: string[]; rows: SqlScalar[][]; truncated: boolean }
  | { id: number; ok: true; type: 'exportedDb'; buffer: ArrayBuffer; filename: string }
  | { id: number; ok: true; type: 'closed' }
  | { id: number; ok: false; type: 'error'; error: string; meta?: DbMeta; schema?: DbSchema }
