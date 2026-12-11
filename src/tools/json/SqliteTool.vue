<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Code2,
  Columns3,
  Copy,
  Database,
  Download,
  Eraser,
  Eye,
  FilePlus2,
  FileSpreadsheet,
  FolderOpen,
  GitBranch,
  History,
  KeyRound,
  Layers,
  Link2,
  Loader2,
  Maximize2,
  Minimize2,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Table2,
  Trash2,
  Upload,
  Wand2,
  X,
  Zap,
} from 'lucide-vue-next'
import { format as formatSqlText } from 'sql-formatter'
import ToolShell from '@/components/tool-kit/ToolShell.vue'
import SegmentedControl from '@/components/tool-kit/SegmentedControl.vue'
import CodeEditor from '@/components/tool-kit/CodeEditor.vue'
import RowInspectorDrawer from './sqlite/RowInspectorDrawer.vue'
import CreateTableDrawer from './sqlite/CreateTableDrawer.vue'
import CreateIndexModal from './sqlite/CreateIndexModal.vue'
import CreateViewModal from './sqlite/CreateViewModal.vue'
import FkPeekModal from './sqlite/FkPeekModal.vue'
import FilterGroupBuilder from './sqlite/FilterGroupBuilder.vue'
import QueryPlanTree from './sqlite/QueryPlanTree.vue'
import StorageOverviewPanel from './sqlite/StorageOverviewPanel.vue'
import SchemaErView from './sqlite/SchemaErView.vue'
import {
  detectBlobImageMime,
  formatBytes,
  formatExportPayload,
  isBlob,
  quoteSqlIdent,
  tryFormatJsonString,
  type ExportFormat,
} from './sqlite/exporters'
import type {
  BrowseParams,
  BrowseResult,
  ColumnInfo,
  DatabaseStorageStats,
  DbMeta,
  DbSchema,
  ExecSqlResult,
  FilterGroup,
  FilterOperator,
  ForeignKeyInfo,
  QueryPlanStatement,
  QueryResultSet,
  RowMutationField,
  SqlScalar,
  TableSchema,
  WorkerRequest,
  WorkerResponse,
} from './sqlite/types'
import { getTool } from '@/core/registry/tools'
import { useCopy } from '@/core/composables/useCopy'
import { usePersisted } from '@/core/composables/usePersisted'
import { useToast } from '@/core/composables/useToast'
import { parseSqlNumericInput } from './sqlite/values'
import { viewQueryDefinition } from './sqlite/sqlText'
import {
  buildAddColumnSql,
  buildBatchDeleteSql,
  buildBrowseSelectSql,
  buildRenameTableSql,
} from './sqlite/querySql'

const tool = getTool('sqlite')!
const { copy } = useCopy()
const { toast } = useToast()

const prefs = usePersisted('tool:sqlite:v1', {
  tab: 'browse' as 'browse' | 'sql' | 'schema' | 'er',
  pageSize: 100,
  sidebarOpen: true,
  sqlHistory: [] as string[],
})

const WORK_TABS = [
  { value: 'browse', label: '数据浏览' },
  { value: 'sql', label: 'SQL 控制台' },
  { value: 'schema', label: '结构与 DDL' },
  { value: 'er', label: 'ER 关系图' },
]

const FILTER_OPS: { value: FilterOperator; label: string }[] = [
  { value: 'contains', label: '包含' },
  { value: 'equals', label: '等于' },
  { value: 'notEquals', label: '不等于' },
  { value: 'startsWith', label: '开头为' },
  { value: 'gt', label: '大于' },
  { value: 'lt', label: '小于' },
  { value: 'isNull', label: 'IS NULL' },
  { value: 'notNull', label: 'NOT NULL' },
]

const PAGE_SIZE_OPTS = [50, 100, 200, 500]

// ---------------- Worker Bridge ----------------
let worker: Worker | null = null
let nextReqId = 1
const pendingReqs = new Map<
  number,
  {
    resolve: (res: WorkerResponse) => void
    reject: (err: Error) => void
    onProgress?: (stage: string) => void
  }
>()

function ensureWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL('./sqlite/sqliteWorker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (ev: MessageEvent<WorkerResponse>) => {
      const msg = ev.data
      const entry = pendingReqs.get(msg.id)
      if (!entry) return
      if (msg.ok && msg.type === 'progress') {
        entry.onProgress?.(msg.stage)
        return
      }
      pendingReqs.delete(msg.id)
      if (msg.ok) entry.resolve(msg)
      else {
        if (msg.meta && msg.schema) applySqlDatabaseState(msg.meta, msg.schema)
        entry.reject(new Error(msg.error))
      }
    }
    worker.onerror = (ev) => {
      const err = new Error(ev.message || 'SQLite Worker 运行异常')
      for (const [, p] of pendingReqs) p.reject(err)
      pendingReqs.clear()
    }
  }
  return worker
}

type DistributiveOmit<T, K extends keyof T> = T extends unknown ? Omit<T, K> : never

type WorkerSuccessType = Extract<WorkerResponse, { ok: true }>['type']

function callWorker<T extends WorkerSuccessType>(
  req: DistributiveOmit<WorkerRequest, 'id'>,
  onProgress?: (stage: string) => void,
): Promise<Extract<WorkerResponse, { ok: true; type: T }>> {
  const id = nextReqId++
  const w = ensureWorker()
  return new Promise((resolve, reject) => {
    pendingReqs.set(id, {
      resolve: (res) => resolve(res as Extract<WorkerResponse, { ok: true; type: T }>),
      reject,
      onProgress,
    })
    w.postMessage({ ...req, id } as WorkerRequest)
  })
}

onBeforeUnmount(() => {
  if (worker) {
    worker.terminate()
    worker = null
  }
  pendingReqs.clear()
})

// ---------------- State ----------------
const fileInputRef = ref<HTMLInputElement | null>(null)
const isDragging = ref(false)
const loading = ref(false)
const loadingStage = ref('')
const loadError = ref('')
const walDismissed = ref(false)
const isFullscreen = ref(false)

const dbMeta = ref<DbMeta | null>(null)
const dbSchema = ref<DbSchema | null>(null)

// Schema sidebar
const schemaQuery = ref('')
const expandedTables = ref<Record<string, boolean>>({})
const showSections = ref({ tables: true, views: true, indexes: false, triggers: false })

// Active selection & browse state
const activeTable = ref('')
const browsePage = ref(1)
const sortCol = ref<string | null>(null)
const sortDir = ref<'asc' | 'desc'>('asc')
function createDefaultFilterGroup(): FilterGroup {
  return { kind: 'group', mode: 'and', items: [{ kind: 'rule', col: '__all__', op: 'contains', val: '' }] }
}

function cloneFilterGroup(group: FilterGroup): FilterGroup {
  return {
    kind: 'group',
    mode: group.mode,
    items: group.items.map((item) => (item.kind === 'group' ? cloneFilterGroup(item) : { ...item })),
  }
}

function groupHasActiveFilter(group: FilterGroup): boolean {
  return group.items.some((item) =>
    item.kind === 'group'
      ? groupHasActiveFilter(item)
      : item.val.trim() !== '' || item.op === 'isNull' || item.op === 'notNull',
  )
}

const filterGroup = ref<FilterGroup>(createDefaultFilterGroup())
const appliedFilterGroup = ref<FilterGroup>(createDefaultFilterGroup())
const browsing = ref(false)
const browseData = ref<BrowseResult | null>(null)

// Grid enhancements: column visibility, batch selection, inline edit, FK peek
const hiddenColsByTable = ref<Record<string, string[]>>({})
const selectedRowIndices = ref<number[]>([])
const confirmBatchDelete = ref(false)
const batchDeleting = ref(false)
const inlineEditInputRef = ref<HTMLInputElement | null>(null)
function setInlineInputRef(el: unknown) {
  inlineEditInputRef.value = el instanceof HTMLInputElement ? el : null
}
const inlineEdit = ref<{
  rowIdx: number
  colIdx: number
  column: string
  rowid: string
  value: string
  isNull: boolean
  numberHint: boolean
  saving: boolean
} | null>(null)

const fkPeek = ref<{
  open: boolean
  loading: boolean
  error: string
  sourceLabel: string
  targetTable: string
  targetColumn: string
  lookupValue: SqlScalar
  columns: ColumnInfo[]
  rows: SqlScalar[][]
}>({
  open: false,
  loading: false,
  error: '',
  sourceLabel: '',
  targetTable: '',
  targetColumn: '',
  lookupValue: null,
  columns: [],
  rows: [],
})

// Menus
const showExportMenu = ref(false)
const showColsMenu = ref(false)
const showSqlCopyMenu = ref(false)
const showSqlExportMenu = ref(false)
const showTemplatesMenu = ref(false)
const showHistoryMenu = ref(false)

// SQL Console
const sqlText = ref('SELECT name, type, sql FROM sqlite_master WHERE name NOT LIKE \'sqlite_%\';')
const sqlRunning = ref(false)
const sqlAnalyzing = ref(false)
const sqlError = ref('')
const sqlResult = ref<ExecSqlResult | null>(null)
const activeResultIdx = ref(0)
const sqlPanelMode = ref<'result' | 'plan'>('result')
const sqlPlan = ref<{ statements: QueryPlanStatement[]; durationMs: number } | null>(null)

// Drawer (Row Inspector / Editor & Create Table / Index / View & Storage)
const drawerOpen = ref(false)
const drawerMode = ref<'edit' | 'create' | 'readonly'>('edit')
const drawerTable = ref('')
const drawerColumns = ref<string[]>([])
const drawerValues = ref<SqlScalar[]>([])
const drawerRowid = ref<string | null>(null)
const mutating = ref(false)

const createTableOpen = ref(false)
const createIndexOpen = ref(false)
const createIndexDefaultTable = ref('')
const createViewOpen = ref(false)
const viewPreview = ref<QueryResultSet | null>(null)
const viewPreviewBusy = ref(false)
const viewPreviewError = ref('')
let viewPreviewRequestId = 0
const editViewInitial = ref<{ name: string; sql: string; columnsSql?: string } | null>(null)
const schemaActionBusy = ref(false)
const addColOpen = ref(false)
const newCol = ref({ name: '', type: 'TEXT', notnull: false, dfltValue: '' })
const renamingTable = ref(false)
const renameTarget = ref('')
const confirmDropTable = ref(false)
const confirmTruncateTable = ref(false)
const confirmDropIndex = ref<string | null>(null)
const confirmDropView = ref(false)

const schemaSubTab = ref<'table' | 'storage'>('table')
const storageStats = ref<DatabaseStorageStats | null>(null)
const storageLoading = ref(false)
const storageError = ref('')
let storageRequestId = 0
let databaseGeneration = 0

const SCHEMA_SUB_TABS = [
  { value: 'table', label: '表 / 视图结构' },
  { value: 'storage', label: '空间分布与体检' },
]

// ---------------- Computed ----------------
const allObjects = computed<TableSchema[]>(() => {
  if (!dbSchema.value) return []
  return [...dbSchema.value.tables, ...dbSchema.value.views]
})

const existingObjectNames = computed<string[]>(() => {
  if (!dbSchema.value) return []
  return [
    ...dbSchema.value.tables.map((t) => t.name),
    ...dbSchema.value.views.map((v) => v.name),
    ...dbSchema.value.indexes.map((i) => i.name),
  ]
})

const existingIndexNames = computed<string[]>(() => {
  if (!dbSchema.value) return []
  const names = new Set<string>()
  dbSchema.value.indexes.forEach((i) => names.add(i.name))
  dbSchema.value.tables.forEach((t) => t.indexes.forEach((i) => names.add(i.name)))
  return [...names]
})

const existingViewNames = computed<string[]>(() => (dbSchema.value?.views ?? []).map((v) => v.name))

const existingTableAndIndexNames = computed<string[]>(() => {
  if (!dbSchema.value) return []
  return [...dbSchema.value.tables.map((t) => t.name), ...existingIndexNames.value]
})

const activeTableMeta = computed<TableSchema | null>(() => {
  return allObjects.value.find((t) => t.name === activeTable.value) ?? null
})

const filteredTables = computed(() => {
  const list = dbSchema.value?.tables ?? []
  const q = schemaQuery.value.trim().toLowerCase()
  if (!q) return list
  return list.filter((t) => t.name.toLowerCase().includes(q) || t.columns.some((c) => c.name.toLowerCase().includes(q)))
})

const filteredViews = computed(() => {
  const list = dbSchema.value?.views ?? []
  const q = schemaQuery.value.trim().toLowerCase()
  if (!q) return list
  return list.filter((v) => v.name.toLowerCase().includes(q))
})

const filteredIndexes = computed(() => {
  const list = dbSchema.value?.indexes ?? []
  const q = schemaQuery.value.trim().toLowerCase()
  if (!q) return list
  return list.filter((i) => i.name.toLowerCase().includes(q) || i.tableName.toLowerCase().includes(q))
})

const filteredTriggers = computed(() => {
  const list = dbSchema.value?.triggers ?? []
  const q = schemaQuery.value.trim().toLowerCase()
  if (!q) return list
  return list.filter((t) => t.name.toLowerCase().includes(q) || t.tableName.toLowerCase().includes(q))
})

const totalPages = computed(() => {
  const count = browseData.value?.filteredRows ?? 0
  return Math.max(1, Math.ceil(count / prefs.pageSize))
})

const hasActiveFilter = computed(
  () =>
    groupHasActiveFilter(appliedFilterGroup.value) ||
    filterGroup.value.items.length > 1 ||
    filterGroup.value.items.some((it) => it.kind === 'group'),
)

const visibleColumnIndices = computed<number[]>(() => {
  const cols = browseData.value?.columns ?? []
  const hidden = new Set(hiddenColsByTable.value[activeTable.value] ?? [])
  const indices: number[] = []
  cols.forEach((c, idx) => {
    if (!hidden.has(c)) indices.push(idx)
  })
  return indices.length > 0 ? indices : cols.map((_, idx) => idx)
})

const browseVisibleColumnNames = computed<string[]>(() => {
  const cols = browseData.value?.columns ?? activeTableMeta.value?.columns.map((c) => c.name) ?? []
  return visibleColumnIndices.value.map((idx) => cols[idx]).filter((c): c is string => Boolean(c))
})

const allPageSelected = computed(() => {
  const total = browseData.value?.rows.length ?? 0
  return total > 0 && selectedRowIndices.value.length === total
})

const selectedRowids = computed<string[]>(() => {
  if (!browseData.value) return []
  return selectedRowIndices.value
    .map((idx) => browseData.value?.rowids[idx] ?? null)
    .filter((id): id is string => id !== null)
})

const activeSqlResultSet = computed(() => {
  return sqlResult.value?.results[activeResultIdx.value] ?? null
})

const sqlTemplates = computed(() => {
  const tbl = activeTable.value ? quoteSqlIdent(activeTable.value) : '"table_name"'
  const firstCol = activeTableMeta.value?.columns[0]?.name
    ? quoteSqlIdent(activeTableMeta.value.columns[0].name)
    : '"id"'
  return [
    { label: '查询前 100 行', sql: `SELECT * FROM ${tbl} LIMIT 100;` },
    { label: '按字段分组统计', sql: `SELECT ${firstCol}, COUNT(*) AS cnt\nFROM ${tbl}\nGROUP BY ${firstCol}\nORDER BY cnt DESC\nLIMIT 50;` },
    { label: '执行计划分析 (EXPLAIN)', sql: `EXPLAIN QUERY PLAN\nSELECT * FROM ${tbl} LIMIT 50;` },
    { label: '查看表结构 PRAGMA', sql: `PRAGMA table_info(${tbl});\nPRAGMA index_list(${tbl});\nPRAGMA foreign_key_list(${tbl});` },
    {
      label: '新建表模板 (CREATE TABLE)',
      sql: `CREATE TABLE IF NOT EXISTS notes (\n  id INTEGER PRIMARY KEY AUTOINCREMENT,\n  title TEXT NOT NULL,\n  tags_json TEXT DEFAULT '[]',\n  created_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s', 'now') AS INTEGER))\n);\n\nINSERT INTO notes (title, tags_json) VALUES ('第一条笔记', '["sqlite","wasm"]');\nSELECT * FROM notes;`,
    },
  ]
})

// ---------------- Actions: Open / Create / Close ----------------
function pickDefaultTable(schema: DbSchema) {
  const first = schema.tables[0]?.name ?? schema.views[0]?.name ?? ''
  activeTable.value = first
  resetFilterAndSort()
  if (first) {
    sqlText.value = `SELECT *\nFROM ${quoteSqlIdent(first)}\nLIMIT 100;`
    void loadBrowseData()
  } else {
    browseData.value = null
    prefs.tab = 'sql'
    sqlText.value = `-- 当前为空白数据库，可直接执行 CREATE TABLE 建表并写入数据\nCREATE TABLE demo (\n  id INTEGER PRIMARY KEY AUTOINCREMENT,\n  name TEXT NOT NULL,\n  created_at INTEGER DEFAULT (CAST(strftime('%s', 'now') AS INTEGER))\n);\n\nINSERT INTO demo (name) VALUES ('Hello DevBox SQLite');\nSELECT * FROM demo;`
  }
}

function resetFilterAndSort() {
  browsePage.value = 1
  sortCol.value = null
  sortDir.value = 'asc'
  filterGroup.value = createDefaultFilterGroup()
  appliedFilterGroup.value = createDefaultFilterGroup()
  selectedRowIndices.value = []
  confirmBatchDelete.value = false
  inlineEdit.value = null
}

async function openLocalFile(file: File) {
  databaseGeneration++
  loading.value = true
  loadError.value = ''
  loadingStage.value = '正在读取数据库文件…'
  walDismissed.value = false
  try {
    const res = await callWorker<'opened'>({ type: 'openFile', file }, (s) => (loadingStage.value = s))
    dbMeta.value = res.meta
    dbSchema.value = res.schema
    expandedTables.value = {}
    sqlResult.value = null
    sqlPlan.value = null
    sqlPanelMode.value = 'result'
    sqlError.value = ''
    storageStats.value = null
    pickDefaultTable(res.schema)
    toast(`已打开 ${res.meta.filename}`)
  } catch (err) {
    loadError.value = err instanceof Error ? err.message : String(err)
  } finally {
    loading.value = false
    loadingStage.value = ''
  }
}

async function loadSampleDb() {
  databaseGeneration++
  loading.value = true
  loadError.value = ''
  loadingStage.value = '正在构建内置示例数据库…'
  walDismissed.value = false
  try {
    const res = await callWorker<'opened'>({ type: 'loadSample' }, (s) => (loadingStage.value = s))
    dbMeta.value = res.meta
    dbSchema.value = res.schema
    expandedTables.value = {}
    sqlResult.value = null
    sqlError.value = ''
    prefs.tab = 'browse'
    sqlPlan.value = null
    storageStats.value = null
    sqlPanelMode.value = 'result'
    pickDefaultTable(res.schema)
    toast('已加载内置多表示例库')
  } catch (err) {
    loadError.value = err instanceof Error ? err.message : String(err)
  } finally {
    loading.value = false
    loadingStage.value = ''
  }
}

async function createNewEmptyDb() {
  databaseGeneration++
  loading.value = true
  loadError.value = ''
  loadingStage.value = '正在创建空白 SQLite 数据库…'
  walDismissed.value = false
  try {
    const res = await callWorker<'opened'>({ type: 'createEmpty', filename: 'scratch.db' }, (s) => (loadingStage.value = s))
    dbMeta.value = res.meta
    dbSchema.value = res.schema
    expandedTables.value = {}
    sqlResult.value = null
    sqlPlan.value = null
    sqlPanelMode.value = 'result'
    sqlError.value = ''
    storageStats.value = null
    pickDefaultTable(res.schema)
    toast('已新建空白数据库，可在 SQL 控制台建表')
  } catch (err) {
    loadError.value = err instanceof Error ? err.message : String(err)
  } finally {
    loading.value = false
    loadingStage.value = ''
  }
}

async function closeDatabase() {
  databaseGeneration++
  storageRequestId++
  isFullscreen.value = false
  createTableOpen.value = false
  createIndexOpen.value = false
  createViewOpen.value = false
  fkPeek.value.open = false
  inlineEdit.value = null
  selectedRowIndices.value = []
  hiddenColsByTable.value = {}
  sqlPlan.value = null
  sqlPanelMode.value = 'result'
  storageStats.value = null
  try {
    await callWorker<'closed'>({ type: 'close' })
  } catch {
    // ignore
  }
  dbMeta.value = null
  dbSchema.value = null
  activeTable.value = ''
  browseData.value = null
  sqlResult.value = null
  sqlError.value = ''
  loadError.value = ''
  drawerOpen.value = false
}

function triggerFilePick() {
  fileInputRef.value?.click()
}

function onFileChange(ev: Event) {
  const input = ev.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (file) void openLocalFile(file)
}

function onDropFile(ev: DragEvent) {
  isDragging.value = false
  const file = ev.dataTransfer?.files?.[0]
  if (file) void openLocalFile(file)
}

// ---------------- Actions: Browse Table ----------------
async function loadBrowseData() {
  if (!dbMeta.value || !activeTable.value) return
  browsing.value = true
  selectedRowIndices.value = []
  confirmBatchDelete.value = false
  inlineEdit.value = null
  try {
    const params: BrowseParams = {
      table: activeTable.value,
      page: browsePage.value,
      pageSize: prefs.pageSize,
      sortCol: sortCol.value,
      sortDir: sortDir.value,
      filterCol: '__all__',
      filterOp: 'contains',
      filterVal: '',
      filterGroup: cloneFilterGroup(appliedFilterGroup.value),
    }
    const res = await callWorker<'browsed'>({ type: 'browseTable', params })
    browseData.value = res.data
  } catch (err) {
    toast(err instanceof Error ? err.message : '读取表数据失败', 'error')
  } finally {
    browsing.value = false
  }
}

function selectObject(name: string, targetTab?: 'browse' | 'schema') {
  if (activeTable.value !== name) {
    activeTable.value = name
    resetFilterAndSort()
  }
  addColOpen.value = false
  renamingTable.value = false
  confirmDropTable.value = false
  confirmTruncateTable.value = false
  confirmDropIndex.value = null
  confirmDropView.value = false
  if (targetTab) {
    prefs.tab = targetTab
    if (targetTab === 'schema') schemaSubTab.value = 'table'
  } else if (prefs.tab === 'er') {
    prefs.tab = 'browse'
  }
  void loadBrowseData()
}

function toggleSort(col: string) {
  if (sortCol.value !== col) {
    sortCol.value = col
    sortDir.value = 'asc'
  } else if (sortDir.value === 'asc') {
    sortDir.value = 'desc'
  } else {
    sortCol.value = null
    sortDir.value = 'asc'
  }
  browsePage.value = 1
  void loadBrowseData()
}

function applyFilter() {
  appliedFilterGroup.value = cloneFilterGroup(filterGroup.value)
  browsePage.value = 1
  void loadBrowseData()
}

function clearFilter() {
  filterGroup.value = createDefaultFilterGroup()
  appliedFilterGroup.value = createDefaultFilterGroup()
  browsePage.value = 1
  void loadBrowseData()
}

// ---------------- Actions: Column Visibility, Batch & Inline Edit, FK Peek ----------------
function isColumnHidden(colName: string): boolean {
  return (hiddenColsByTable.value[activeTable.value] ?? []).includes(colName)
}

function toggleColumnVisibility(colName: string) {
  const tbl = activeTable.value
  const current = hiddenColsByTable.value[tbl] ?? []
  const totalCols = browseData.value?.columns.length ?? 0
  if (current.includes(colName)) {
    hiddenColsByTable.value[tbl] = current.filter((c) => c !== colName)
  } else {
    if (totalCols - current.length <= 1) {
      toast('至少保留 1 个可见列', 'error')
      return
    }
    hiddenColsByTable.value[tbl] = [...current, colName]
  }
}

function resetHiddenColumns() {
  hiddenColsByTable.value[activeTable.value] = []
}

function toggleRowSelection(rIdx: number) {
  confirmBatchDelete.value = false
  if (selectedRowIndices.value.includes(rIdx)) {
    selectedRowIndices.value = selectedRowIndices.value.filter((i) => i !== rIdx)
  } else {
    selectedRowIndices.value = [...selectedRowIndices.value, rIdx]
  }
}

function toggleSelectAllPage() {
  confirmBatchDelete.value = false
  const total = browseData.value?.rows.length ?? 0
  if (total === 0) return
  if (allPageSelected.value) {
    selectedRowIndices.value = []
  } else {
    selectedRowIndices.value = Array.from({ length: total }, (_, i) => i)
  }
}

function exportSelectedRows(fmt: ExportFormat) {
  if (!browseData.value || selectedRowIndices.value.length === 0) return
  const colMetaMap = new Map((activeTableMeta.value?.columns ?? []).map((c) => [c.name, c]))
  const colIndices = browseData.value.columns
    .map((name, idx) => ({ name, idx }))
    .filter(({ name }) => !(fmt === 'sql' && colMetaMap.get(name)?.generated))

  const cols = colIndices.map((c) => c.name)
  const sortedIndices = [...selectedRowIndices.value].sort((a, b) => a - b)
  const rows = sortedIndices.map((rIdx) => {
    const row = browseData.value!.rows[rIdx] ?? []
    return colIndices.map(({ idx }) => row[idx] ?? null)
  })
  const payload = formatExportPayload(fmt, activeTable.value, cols, rows)
  if (fmt === 'markdown') {
    copy(payload.content, `已复制选中的 ${rows.length} 行 Markdown 表格`)
    return
  }
  downloadTextFile(`${activeTable.value}-selected.${payload.ext}`, payload.content, payload.mime)
  toast(`已导出选中的 ${rows.length} 行 (${fmt.toUpperCase()})`)
}

function currentBrowseQuerySql(withPagination: boolean): string {
  if (!activeTable.value) return ''
  const allCols = browseData.value?.columns ?? activeTableMeta.value?.columns.map((c) => c.name) ?? []
  return buildBrowseSelectSql({
    table: activeTable.value,
    allColumns: allCols,
    visibleColumns: browseVisibleColumnNames.value,
    filterCol: '__all__',
    filterOp: 'contains',
    filterVal: '',
    filterGroup: appliedFilterGroup.value,
    sortCol: sortCol.value,
    sortDir: sortDir.value,
    limit: withPagination ? prefs.pageSize : null,
    offset: withPagination ? (browsePage.value - 1) * prefs.pageSize : null,
  })
}

function copyBrowseSql(withPagination: boolean) {
  const sql = currentBrowseQuerySql(withPagination)
  if (!sql) return
  copy(sql, withPagination ? '已复制当前分页查询 SQL' : '已复制全量查询 SQL')
  showSqlCopyMenu.value = false
}

function openBrowseSqlInConsole() {
  const sql = currentBrowseQuerySql(true)
  if (!sql) return
  sqlText.value = sql
  showSqlCopyMenu.value = false
  prefs.tab = 'sql'
}

function copySelectedRowsSql(kind: 'insert' | 'delete') {
  if (!browseData.value || selectedRowIndices.value.length === 0) return
  const sortedIndices = [...selectedRowIndices.value].sort((a, b) => a - b)
  if (kind === 'insert') {
    const colMetaMap = new Map((activeTableMeta.value?.columns ?? []).map((c) => [c.name, c]))
    const colIndices = browseData.value.columns
      .map((name, idx) => ({ name, idx }))
      .filter(({ name }) => !colMetaMap.get(name)?.generated)
    const cols = colIndices.map((c) => c.name)
    const rows = sortedIndices.map((rIdx) => {
      const row = browseData.value!.rows[rIdx] ?? []
      return colIndices.map(({ idx }) => row[idx] ?? null)
    })
    const payload = formatExportPayload('sql', activeTable.value, cols, rows)
    copy(payload.content, `已复制选中 ${rows.length} 行的 INSERT SQL`)
    return
  }

  const rows = sortedIndices.map((rIdx) => browseData.value!.rows[rIdx] ?? [])
  const rowids = sortedIndices.map((rIdx) => browseData.value!.rowids[rIdx] ?? null)
  const sql = buildBatchDeleteSql(activeTable.value, activeTableMeta.value, browseData.value.columns, rows, rowids)
  if (sql) copy(sql, `已复制选中 ${rows.length} 行的 DELETE SQL`)
}

async function handleBatchDelete() {
  if (selectedRowids.value.length === 0 || !activeTable.value) return
  batchDeleting.value = true
  try {
    const res = await callWorker<'mutated'>({
      type: 'deleteRows',
      table: activeTable.value,
      rowids: selectedRowids.value,
    })
    dbMeta.value = res.meta
    dbSchema.value = res.schema
    confirmBatchDelete.value = false
    selectedRowIndices.value = []
    toast(`已批量删除 ${res.rowsModified} 行`)
    await loadBrowseData()
  } catch (err) {
    toast(err instanceof Error ? err.message : '批量删除失败', 'error')
  } finally {
    batchDeleting.value = false
  }
}

function getColMeta(colName: string): ColumnInfo | undefined {
  return activeTableMeta.value?.columns.find((c) => c.name === colName)
}

function getFkForColumn(colName: string): ForeignKeyInfo | undefined {
  return activeTableMeta.value?.foreignKeys.find((f) => f.from === colName)
}

function canInlineEditCell(rowIdx: number, colIdx: number): boolean {
  if (!browseData.value || activeTableMeta.value?.type !== 'table') return false
  if (!browseData.value.hasRowid || browseData.value.rowids[rowIdx] == null) return false
  const colName = browseData.value.columns[colIdx]
  if (!colName) return false
  const meta = getColMeta(colName)
  if (meta?.generated) return false
  const val = browseData.value.rows[rowIdx]?.[colIdx] ?? null
  if (isBlob(val)) return false
  return true
}

function startInlineEdit(rowIdx: number, colIdx: number) {
  if (!browseData.value) return
  if (!canInlineEditCell(rowIdx, colIdx)) {
    openRowInspector(rowIdx)
    return
  }
  const column = browseData.value.columns[colIdx]!
  const rowid = browseData.value.rowids[rowIdx]!
  const val = browseData.value.rows[rowIdx]?.[colIdx] ?? null
  const meta = getColMeta(column)
  inlineEdit.value = {
    rowIdx,
    colIdx,
    column,
    rowid,
    value: val === null ? '' : String(val),
    isNull: val === null,
    numberHint:
      typeof val === 'number' ||
      typeof val === 'bigint' ||
      Boolean(meta && /int|real|floa|doub|num|dec/i.test(meta.type)),
    saving: false,
  }
  void nextTick(() => {
    inlineEditInputRef.value?.focus()
    inlineEditInputRef.value?.select()
  })
}

function cancelInlineEdit() {
  inlineEdit.value = null
}

async function commitInlineEdit() {
  const edit = inlineEdit.value
  if (!edit || edit.saving) return
  edit.saving = true
  const nextVal: SqlScalar = edit.isNull
    ? null
    : edit.numberHint && edit.value.trim() !== ''
      ? parseSqlNumericInput(edit.value)
      : edit.value

  try {
    const res = await callWorker<'mutated'>({
      type: 'updateRow',
      table: activeTable.value,
      rowid: edit.rowid,
      fields: [{ column: edit.column, value: nextVal }],
    })
    dbMeta.value = res.meta
    dbSchema.value = res.schema
    inlineEdit.value = null
    toast(`已更新 ${edit.column}`)
    await loadBrowseData()
  } catch (err) {
    edit.saving = false
    toast(err instanceof Error ? err.message : '保存失败', 'error')
  }
}

async function openFkPeek(fk: ForeignKeyInfo, colName: string, val: SqlScalar) {
  if (val === null || isBlob(val)) return
  fkPeek.value = {
    open: true,
    loading: true,
    error: '',
    sourceLabel: `${activeTable.value}.${colName}`,
    targetTable: fk.table,
    targetColumn: fk.to,
    lookupValue: val,
    columns: [],
    rows: [],
  }
  try {
    const res = await callWorker<'foreignRow'>({
      type: 'lookupForeignRow',
      table: fk.table,
      column: fk.to,
      value: val,
    })
    fkPeek.value.columns = res.columns
    fkPeek.value.rows = res.rows
  } catch (err) {
    fkPeek.value.error = err instanceof Error ? err.message : '读取关联记录失败'
  } finally {
    fkPeek.value.loading = false
  }
}

function jumpToFkTarget(payload: { table: string; column: string; value: string }) {
  fkPeek.value.open = false
  activeTable.value = payload.table
  sortCol.value = null
  sortDir.value = 'asc'
  browsePage.value = 1
  const nextGroup: FilterGroup = {
    kind: 'group',
    mode: 'and',
    items: [{ kind: 'rule', col: payload.column, op: 'equals', val: payload.value }],
  }
  filterGroup.value = cloneFilterGroup(nextGroup)
  appliedFilterGroup.value = cloneFilterGroup(nextGroup)
  prefs.tab = 'browse'
  void loadBrowseData()
}

function goPage(p: number) {
  const clamped = Math.max(1, Math.min(totalPages.value, p))
  if (clamped === browsePage.value) return
  browsePage.value = clamped
  void loadBrowseData()
}

watch(
  () => prefs.pageSize,
  () => {
    browsePage.value = 1
    if (activeTable.value) void loadBrowseData()
  },
)

// ---------------- Actions: Row Drawer & Mutations ----------------
function openRowInspector(rowIdx: number) {
  if (!browseData.value) return
  const meta = activeTableMeta.value
  const rowid = browseData.value.rowids[rowIdx] ?? null
  drawerMode.value = meta?.type === 'table' && browseData.value.hasRowid && rowid !== null ? 'edit' : 'readonly'
  drawerTable.value = browseData.value.table
  drawerColumns.value = browseData.value.columns
  drawerValues.value = browseData.value.rows[rowIdx] ?? []
  drawerRowid.value = rowid
  drawerOpen.value = true
}

function openCreateRow() {
  const meta = activeTableMeta.value
  if (!meta || meta.type !== 'table') return
  drawerMode.value = 'create'
  drawerTable.value = meta.name
  drawerColumns.value = meta.columns.filter((c) => !c.generated).map((c) => c.name)
  drawerValues.value = []
  drawerRowid.value = null
  drawerOpen.value = true
}

function openResultRowReadonly(columns: string[], row: SqlScalar[]) {
  drawerMode.value = 'readonly'
  drawerTable.value = 'SQL 查询结果'
  drawerColumns.value = columns
  drawerValues.value = row
  drawerRowid.value = null
  drawerOpen.value = true
}

async function handleCreateRow(fields: RowMutationField[]) {
  mutating.value = true
  try {
    const res = await callWorker<'mutated'>({
      type: 'insertRow',
      table: drawerTable.value,
      fields,
    })
    dbMeta.value = res.meta
    dbSchema.value = res.schema
    drawerOpen.value = false
    toast('已插入新数据行')
    await loadBrowseData()
  } catch (err) {
    toast(err instanceof Error ? err.message : '插入失败', 'error')
  } finally {
    mutating.value = false
  }
}

async function handleSaveRow(fields: RowMutationField[]) {
  if (drawerRowid.value === null) return
  mutating.value = true
  try {
    const res = await callWorker<'mutated'>({
      type: 'updateRow',
      table: drawerTable.value,
      rowid: drawerRowid.value,
      fields,
    })
    dbMeta.value = res.meta
    dbSchema.value = res.schema
    drawerOpen.value = false
    toast('已更新行数据（内存副本已同步）')
    await loadBrowseData()
  } catch (err) {
    toast(err instanceof Error ? err.message : '更新失败', 'error')
  } finally {
    mutating.value = false
  }
}

async function handleDeleteRow(rowid: string) {
  mutating.value = true
  try {
    const res = await callWorker<'mutated'>({
      type: 'deleteRow',
      table: drawerTable.value,
      rowid,
    })
    dbMeta.value = res.meta
    dbSchema.value = res.schema
    drawerOpen.value = false
    toast(`已删除行 #${rowid}`)
    await loadBrowseData()
  } catch (err) {
    toast(err instanceof Error ? err.message : '删除失败', 'error')
  } finally {
    mutating.value = false
  }
}

// ---------------- Actions: SQL Console ----------------
function pushSqlHistory(sql: string) {
  const trimmed = sql.trim()
  if (!trimmed) return
  const next = [trimmed, ...prefs.sqlHistory.filter((s) => s !== trimmed)].slice(0, 30)
  prefs.sqlHistory = next
}

function removeSqlHistoryItem(idx: number) {
  prefs.sqlHistory = prefs.sqlHistory.filter((_, i) => i !== idx)
}

function clearSqlHistory() {
  if (prefs.sqlHistory.length === 0) return
  prefs.sqlHistory = []
  toast('已清空 SQL 查询历史')
}

async function runSql() {
  if (sqlRunning.value || sqlAnalyzing.value || loading.value) return
  const q = sqlText.value.trim()
  if (!q) return
  sqlRunning.value = true
  sqlError.value = ''
  sqlPanelMode.value = 'result'
  try {
    const res = await callWorker<'executed'>({ type: 'execSql', sql: q })
    sqlResult.value = res.data
    activeResultIdx.value = 0
    pushSqlHistory(q)
    if (res.meta && res.schema) {
      applySqlDatabaseState(res.meta, res.schema)
    }
    if (res.data.results.length === 0) {
      toast(`SQL 执行成功 · 影响 ${res.data.rowsModified} 行 (${res.data.durationMs} ms)`)
    }
  } catch (err) {
    sqlError.value = err instanceof Error ? err.message : String(err)
  } finally {
    sqlRunning.value = false
  }
}

async function analyzeSqlPlan() {
  const q = sqlText.value.trim()
  if (!q || sqlAnalyzing.value || sqlRunning.value || loading.value) return
  const generation = databaseGeneration
  sqlAnalyzing.value = true
  sqlError.value = ''
  sqlPlan.value = null
  try {
    const res = await callWorker<'queryPlan'>({ type: 'explainQuery', sql: q })
    if (generation !== databaseGeneration || q !== sqlText.value.trim()) return
    sqlPlan.value = { statements: res.statements, durationMs: res.durationMs }
    sqlPanelMode.value = 'plan'
  } catch (err) {
    sqlError.value = err instanceof Error ? err.message : String(err)
  } finally {
    sqlAnalyzing.value = false
  }
}

function applySqlDatabaseState(meta: DbMeta, schema: DbSchema) {
  dbMeta.value = meta
  dbSchema.value = schema
  const objects = [...schema.tables, ...schema.views]
  if (!objects.some((t) => t.name === activeTable.value)) {
    activeTable.value = objects[0]?.name ?? ''
    resetFilterAndSort()
  }
  if (activeTable.value) void loadBrowseData()
  else browseData.value = null
}

function beautifySql() {
  if (!sqlText.value.trim()) return
  try {
    sqlText.value = formatSqlText(sqlText.value, {
      language: 'sqlite',
      keywordCase: 'upper',
      tabWidth: 2,
    })
    toast('已格式化 SQL')
  } catch {
    toast('SQL 语法无法自动格式化，请检查括号或引号', 'error')
  }
}

function openSqlForTable(tableName: string) {
  sqlText.value = `SELECT *\nFROM ${quoteSqlIdent(tableName)}\nLIMIT 100;`
  prefs.tab = 'sql'
  void runSql()
}

// ---------------- Actions: Export & Vacuum ----------------
function downloadTextFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

async function exportActiveTable(fmt: ExportFormat) {
  showExportMenu.value = false
  if (!activeTable.value) return
  try {
    const res = await callWorker<'exportedRows'>({
      type: 'exportTable',
      omitGenerated: fmt === 'sql',
      params: {
        table: activeTable.value,
        sortCol: sortCol.value,
        sortDir: sortDir.value,
        filterCol: '__all__',
        filterOp: 'contains',
        filterVal: '',
        filterGroup: cloneFilterGroup(appliedFilterGroup.value),
      },
    })
    const payload = formatExportPayload(fmt, activeTable.value, res.columns, res.rows)
    downloadTextFile(`${activeTable.value}.${payload.ext}`, payload.content, payload.mime)
    toast(
      res.truncated
        ? `已导出前 ${res.rows.length} 行（${fmt.toUpperCase()}）`
        : `已导出 ${res.rows.length} 行（${fmt.toUpperCase()}）`,
    )
  } catch (err) {
    toast(err instanceof Error ? err.message : '导出失败', 'error')
  }
}

function exportSqlResult(fmt: ExportFormat) {
  showSqlExportMenu.value = false
  const rs = activeSqlResultSet.value
  if (!rs) return
  const payload = formatExportPayload(fmt, activeTable.value || 'query_result', rs.columns, rs.rows)
  if (fmt === 'markdown') {
    copy(payload.content, '已复制 Markdown 表格到剪贴板')
    return
  }
  downloadTextFile(`query-result.${payload.ext}`, payload.content, payload.mime)
  toast(`已导出查询结果 (${fmt.toUpperCase()})`)
}

async function runVacuum() {
  try {
    const res = await callWorker<'schema'>({ type: 'vacuum' })
    dbMeta.value = res.meta
    dbSchema.value = res.schema
    toast(`VACUUM 整理完成，当前库体积 ${formatBytes(res.meta.fileBytes)}`)
  } catch (err) {
    toast(err instanceof Error ? err.message : 'VACUUM 执行失败', 'error')
  }
}

async function exportDatabaseFile() {
  try {
    const res = await callWorker<'exportedDb'>({ type: 'exportDb' })
    const blob = new Blob([res.buffer], { type: 'application/x-sqlite3' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    const base = res.filename.replace(/\.(db|sqlite|sqlite3|db3)$/i, '')
    a.download = dbMeta.value?.dirty ? `${base}-edited.db` : res.filename
    a.click()
    URL.revokeObjectURL(url)
    toast(`已导出 SQLite 文件 (${formatBytes(res.buffer.byteLength)})`)
  } catch (err) {
    toast(err instanceof Error ? err.message : '导出数据库失败', 'error')
  }
}

// ---------------- Helpers ----------------
function toggleExpandTable(name: string) {
  expandedTables.value[name] = !expandedTables.value[name]
}

function isFkColumn(t: TableSchema, colName: string): boolean {
  return t.foreignKeys.some((f) => f.from === colName)
}

function cellPreviewText(v: SqlScalar): string {
  if (v === null) return 'NULL'
  if (v instanceof Uint8Array) return `[BLOB ${formatBytes(v.byteLength)}]`
  return String(v)
}

function isJsonCell(v: SqlScalar): boolean {
  return typeof v === 'string' && tryFormatJsonString(v) !== null
}

function closeAllMenus() {
  showExportMenu.value = false
  showColsMenu.value = false
  showSqlCopyMenu.value = false
  showSqlExportMenu.value = false
  showTemplatesMenu.value = false
  showHistoryMenu.value = false
}

watch(isFullscreen, (v) => {
  if (typeof document !== 'undefined') {
    document.body.style.overflow = v ? 'hidden' : ''
  }
})

function onGlobalKeydown(ev: KeyboardEvent) {
  if (ev.key === 'Escape') {
    closeAllMenus()
    if (inlineEdit.value) {
      cancelInlineEdit()
      return
    }
    if (fkPeek.value.open) {
      fkPeek.value.open = false
      return
    }
    if (drawerOpen.value) {
      drawerOpen.value = false
      return
    }
    if (createTableOpen.value) {
      createTableOpen.value = false
      return
    }
    if (createIndexOpen.value) {
      createIndexOpen.value = false
      return
    }
    if (createViewOpen.value) {
      createViewOpen.value = false
      return
    }
    if (isFullscreen.value) isFullscreen.value = false
  }
}

// ---------------- Actions: Create Table & Schema Management ----------------
async function handleCreateTable(payload: { tableName: string; sql: string }) {
  schemaActionBusy.value = true
  try {
    const res = await callWorker<'executed'>({ type: 'execSql', sql: payload.sql })
    if (res.meta && res.schema) {
      dbMeta.value = res.meta
      dbSchema.value = res.schema
    }
    createTableOpen.value = false
    activeTable.value = payload.tableName
    resetFilterAndSort()
    if (prefs.tab === 'er') prefs.tab = 'browse'
    await loadBrowseData()
    toast(`已创建数据表 ${payload.tableName}`)
  } catch (err) {
    toast(err instanceof Error ? err.message : '建表失败', 'error')
  } finally {
    schemaActionBusy.value = false
  }
}

// ---------------- Actions: Index, View & Storage Diagnostics ----------------
function openCreateIndexForTable(tableName?: string) {
  const tables = dbSchema.value?.tables ?? []
  createIndexDefaultTable.value = tables.find((t) => t.name === tableName || (!tableName && t.name === activeTable.value))?.name || tables[0]?.name || ''
  if (!createIndexDefaultTable.value) return
  createIndexOpen.value = true
}

async function handleCreateIndex(payload: { tableName: string; indexName: string; sql: string }) {
  if (schemaActionBusy.value) return
  schemaActionBusy.value = true
  try {
    const res = await callWorker<'schema'>({ type: 'createIndex', sql: payload.sql })
    if (res.meta && res.schema) {
      applySqlDatabaseState(res.meta, res.schema)
    }
    createIndexOpen.value = false
    if (prefs.tab === 'sql' && sqlText.value.trim()) await analyzeSqlPlan()
    toast(`已创建索引 ${payload.indexName}`)
  } catch (err) {
    toast(err instanceof Error ? err.message : '创建索引失败', 'error')
  } finally {
    schemaActionBusy.value = false
  }
}

async function handleDropIndex(indexName: string) {
  schemaActionBusy.value = true
  try {
    const res = await callWorker<'executed'>({
      type: 'execSql',
      sql: `DROP INDEX IF EXISTS ${quoteSqlIdent(indexName)};`,
    })
    if (res.meta && res.schema) {
      applySqlDatabaseState(res.meta, res.schema)
    }
    confirmDropIndex.value = null
    toast(`已删除索引 ${indexName}`)
  } catch (err) {
    toast(err instanceof Error ? err.message : '删除索引失败', 'error')
  } finally {
    schemaActionBusy.value = false
  }
}

function openCreateView(existingView?: TableSchema) {
  invalidateViewPreview()
  if (existingView && existingView.type === 'view') {
    const definition = viewQueryDefinition(existingView.sql ?? '')
    editViewInitial.value = {
      name: existingView.name,
      sql: definition.query,
      columnsSql: definition.columnsSql,
    }
  } else {
    editViewInitial.value = null
  }
  createViewOpen.value = true
}

function invalidateViewPreview() {
  viewPreviewRequestId++
  viewPreview.value = null
  viewPreviewError.value = ''
  viewPreviewBusy.value = false
}

async function previewViewQuery(query: string) {
  const requestId = ++viewPreviewRequestId
  viewPreviewBusy.value = true
  viewPreviewError.value = ''
  viewPreview.value = null
  try {
    const res = await callWorker<'viewPreview'>({ type: 'previewView', query })
    if (requestId === viewPreviewRequestId) viewPreview.value = res.data
  } catch (err) {
    if (requestId === viewPreviewRequestId) viewPreviewError.value = err instanceof Error ? err.message : '视图预览失败'
  } finally {
    if (requestId === viewPreviewRequestId) viewPreviewBusy.value = false
  }
}

watch(createViewOpen, (open) => { if (!open) invalidateViewPreview() })

async function handleCreateView(payload: { viewName: string; query: string; replaceExisting: boolean }) {
  if (schemaActionBusy.value) return
  schemaActionBusy.value = true
  try {
    const res = await callWorker<'schema'>({ type: 'saveView', ...payload })
    if (res.meta && res.schema) {
      dbMeta.value = res.meta
      dbSchema.value = res.schema
    }
    createViewOpen.value = false
    activeTable.value = payload.viewName
    resetFilterAndSort()
    if (prefs.tab === 'sql' || prefs.tab === 'er') prefs.tab = 'browse'
    await loadBrowseData()
    toast(`已保存视图 ${payload.viewName}`)
  } catch (err) {
    toast(err instanceof Error ? err.message : '创建视图失败', 'error')
  } finally {
    schemaActionBusy.value = false
  }
}

async function handleDropView(viewName: string) {
  if (schemaActionBusy.value) return
  schemaActionBusy.value = true
  try {
    const res = await callWorker<'schema'>({ type: 'dropView', viewName })
    confirmDropView.value = false
    if (res.meta && res.schema) {
      applySqlDatabaseState(res.meta, res.schema)
    }
    toast(`已删除视图 ${viewName}`)
  } catch (err) {
    toast(err instanceof Error ? err.message : '删除视图失败', 'error')
  } finally {
    schemaActionBusy.value = false
  }
}

async function loadStorageStats() {
  if (!dbMeta.value) return
  const requestId = ++storageRequestId
  const generation = databaseGeneration
  storageLoading.value = true
  storageError.value = ''
  try {
    const res = await callWorker<'storageStats'>({ type: 'analyzeStorage' })
    if (generation !== databaseGeneration || requestId !== storageRequestId) return
    storageStats.value = res.stats
    dbMeta.value = { ...dbMeta.value!, fileBytes: res.stats.fileBytes, pageCount: res.stats.pageCount }
  } catch (err) {
    if (generation === databaseGeneration && requestId === storageRequestId) {
      storageError.value = err instanceof Error ? err.message : '空间统计失败'
    }
  } finally {
    if (requestId === storageRequestId) storageLoading.value = false
  }
}

async function runVacuumAndRefreshStorage() {
  await runVacuum()
  await loadStorageStats()
}

watch(
  () => [prefs.tab, schemaSubTab.value, dbSchema.value] as const,
  ([tab, sub]) => {
    if (tab === 'schema' && sub === 'storage' && dbMeta.value) {
      void loadStorageStats()
    }
  },
)

function openCreateSqlInConsole(sql: string) {
  createTableOpen.value = false
  sqlText.value = sql
  prefs.tab = 'sql'
}

watch(dbSchema, () => {
  storageRequestId++
  storageLoading.value = false
  storageStats.value = null
  storageError.value = ''
  sqlPlan.value = null
  sqlPanelMode.value = 'result'
}, { flush: 'sync' })

watch(sqlText, () => {
  sqlPlan.value = null
  sqlPanelMode.value = 'result'
})

function currentAddColumnSql(): string {
  const tbl = activeTableMeta.value
  if (!tbl || tbl.type !== 'table') return ''
  return buildAddColumnSql(tbl.name, {
    name: newCol.value.name,
    type: newCol.value.type,
    notnull: newCol.value.notnull,
    dfltValue: newCol.value.dfltValue.trim() || null,
  })
}

function copyAddColumnSql() {
  const sql = currentAddColumnSql()
  if (!sql) return
  copy(sql, '已复制新增列 SQL')
}

function copyRenameTableSql() {
  const tbl = activeTableMeta.value
  if (!tbl) return
  const sql = buildRenameTableSql(tbl.name, renameTarget.value)
  if (!sql) return
  copy(sql, '已复制重命名表 SQL')
}

async function handleAddColumn() {
  const tbl = activeTableMeta.value
  const colName = newCol.value.name.trim()
  if (!tbl || tbl.type !== 'table' || !colName) return
  if (newCol.value.notnull && !newCol.value.dfltValue.trim()) {
    toast('SQLite 新增 NOT NULL 列时必须填写默认值', 'error')
    return
  }

  const sql = currentAddColumnSql()
  schemaActionBusy.value = true
  try {
    const res = await callWorker<'executed'>({ type: 'execSql', sql })
    if (res.meta && res.schema) {
      dbMeta.value = res.meta
      dbSchema.value = res.schema
    }
    addColOpen.value = false
    newCol.value = { name: '', type: 'TEXT', notnull: false, dfltValue: '' }
    await loadBrowseData()
    toast(`已为 ${tbl.name} 添加字段 ${colName}`)
  } catch (err) {
    toast(err instanceof Error ? err.message : '新增列失败', 'error')
  } finally {
    schemaActionBusy.value = false
  }
}

function startRenameTable() {
  if (!activeTableMeta.value) return
  renameTarget.value = activeTableMeta.value.name
  renamingTable.value = true
  confirmDropTable.value = false
  confirmTruncateTable.value = false
}

async function handleRenameTable() {
  const tbl = activeTableMeta.value
  const nextName = renameTarget.value.trim()
  if (!tbl || !nextName || nextName === tbl.name) {
    renamingTable.value = false
    return
  }
  schemaActionBusy.value = true
  try {
    const sql = buildRenameTableSql(tbl.name, nextName)
    const res = await callWorker<'executed'>({ type: 'execSql', sql })
    if (res.meta && res.schema) {
      dbMeta.value = res.meta
      dbSchema.value = res.schema
    }
    activeTable.value = nextName
    renamingTable.value = false
    await loadBrowseData()
    toast(`表已重命名为 ${nextName}`)
  } catch (err) {
    toast(err instanceof Error ? err.message : '重命名失败', 'error')
  } finally {
    schemaActionBusy.value = false
  }
}

async function handleTruncateTable() {
  const tbl = activeTableMeta.value
  if (!tbl || tbl.type !== 'table') return
  schemaActionBusy.value = true
  try {
    const res = await callWorker<'executed'>({ type: 'execSql', sql: `DELETE FROM ${quoteSqlIdent(tbl.name)};` })
    if (res.meta && res.schema) {
      dbMeta.value = res.meta
      dbSchema.value = res.schema
    }
    confirmTruncateTable.value = false
    browsePage.value = 1
    await loadBrowseData()
    toast(`已清空表 ${tbl.name} 的全部数据`)
  } catch (err) {
    toast(err instanceof Error ? err.message : '清空失败', 'error')
  } finally {
    schemaActionBusy.value = false
  }
}

async function handleDropTable() {
  const tbl = activeTableMeta.value
  if (!tbl || tbl.type !== 'table') return
  schemaActionBusy.value = true
  try {
    const res = await callWorker<'executed'>({ type: 'execSql', sql: `DROP TABLE ${quoteSqlIdent(tbl.name)};` })
    confirmDropTable.value = false
    if (res.meta && res.schema) {
      dbMeta.value = res.meta
      dbSchema.value = res.schema
      const next = res.schema.tables[0]?.name ?? res.schema.views[0]?.name ?? ''
      activeTable.value = next
      resetFilterAndSort()
      if (next) await loadBrowseData()
      else browseData.value = null
    }
    toast(`已删除表 ${tbl.name}`)
  } catch (err) {
    toast(err instanceof Error ? err.message : '删除表失败', 'error')
  } finally {
    schemaActionBusy.value = false
  }
}

onMounted(() => {
  window.addEventListener('keydown', onGlobalKeydown)
  window.addEventListener('click', closeAllMenus)
})

onBeforeUnmount(() => {
  if (typeof document !== 'undefined') {
    document.body.style.overflow = ''
  }
  window.removeEventListener('keydown', onGlobalKeydown)
  window.removeEventListener('click', closeAllMenus)
})
</script>

<template>
  <ToolShell :tool="tool">
    <input
      ref="fileInputRef"
      type="file"
      accept=".db,.sqlite,.sqlite3,.db3,.gz,.zip"
      class="hidden"
      @change="onFileChange"
    />

    <!-- ==================== EMPTY / WELCOME STATE ==================== -->
    <div v-if="!dbMeta" class="space-y-6">
      <!-- Drag & Drop Hero Zone -->
      <div
        class="relative overflow-hidden rounded-2xl border-2 border-dashed p-8 text-center transition-all sm:p-12"
        :class="
          isDragging
            ? 'border-accent bg-accent-soft/45 scale-[1.005]'
            : 'border-line-2 bg-surface hover:border-accent/45'
        "
        @dragover.prevent="isDragging = true"
        @dragleave.prevent="isDragging = false"
        @drop.prevent="onDropFile"
      >
        <div
          class="pointer-events-none absolute -top-24 left-1/2 h-48 w-96 -translate-x-1/2 rounded-full opacity-50 blur-3xl"
          style="background: radial-gradient(circle, var(--glow-a), transparent 70%)"
        />

        <div class="relative mx-auto max-w-2xl">
          <div class="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-violet/25 bg-violet-soft text-violet shadow-sm">
            <Loader2 v-if="loading" :size="26" class="animate-spin" />
            <Database v-else :size="26" />
          </div>

          <h2 class="font-display text-lg font-bold tracking-tight text-ink sm:text-xl">
            {{ loading ? loadingStage || '正在加载 SQLite WASM 引擎…' : '拖入本地 SQLite 数据库文件，即刻离线浏览与查询' }}
          </h2>
          <p class="mt-2 text-[0.8438rem] leading-relaxed text-ink-2">
            支持 <code class="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[0.75rem]">.db</code> /
            <code class="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[0.75rem]">.sqlite</code> /
            <code class="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[0.75rem]">.sqlite3</code> 及
            <code class="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[0.75rem]">.gz / .zip</code> 压缩包。
            基于 WebAssembly 与 Web Worker 在浏览器内存沙盒运行，敏感数据零上传。
          </p>

          <!-- Error Banner -->
          <div
            v-if="loadError"
            class="mx-auto mt-4 flex max-w-xl items-start gap-2.5 rounded-xl border border-danger/30 bg-danger-soft px-4 py-3 text-left text-[0.8125rem] text-danger"
          >
            <AlertTriangle :size="16" class="mt-0.5 shrink-0" />
            <span>{{ loadError }}</span>
          </div>

          <!-- Primary Action Buttons -->
          <div class="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              class="inline-flex items-center gap-2 rounded-xl bg-accent-fill px-5 py-2.5 text-[0.875rem] font-semibold text-white shadow-sm transition-all hover:brightness-110 disabled:opacity-50"
              :disabled="loading"
              @click="triggerFilePick"
            >
              <Upload :size="16" />
              选择本地数据库文件
            </button>

            <button
              type="button"
              class="inline-flex items-center gap-2 rounded-xl border border-line bg-surface-2 px-4 py-2.5 text-[0.8438rem] font-medium text-ink transition-all hover:border-accent/40 hover:text-accent-ink disabled:opacity-50"
              :disabled="loading"
              @click="loadSampleDb"
            >
              <Sparkles :size="15" class="text-amber" />
              加载内置示例库
            </button>

            <button
              type="button"
              class="inline-flex items-center gap-2 rounded-xl border border-line bg-surface px-4 py-2.5 text-[0.8438rem] font-medium text-ink-2 transition-all hover:border-accent/40 hover:text-ink disabled:opacity-50"
              :disabled="loading"
              @click="createNewEmptyDb"
            >
              <FilePlus2 :size="15" />
              新建空白库
            </button>
          </div>
        </div>
      </div>

      <!-- 4 Feature Highlights (also rich semantic content for SEO) -->
      <div class="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        <div class="rounded-xl border border-line bg-surface p-4 shadow-card">
          <div class="mb-2 inline-flex h-8 w-8 items-center justify-center rounded-lg bg-teal-soft text-teal">
            <ShieldCheck :size="16" />
          </div>
          <h3 class="font-display text-[0.875rem] font-semibold text-ink">100% 本地 WASM 离线</h3>
          <p class="mt-1 text-[0.7813rem] leading-relaxed text-ink-2">
            Android Room、Electron、客户端导出的业务库全程驻留本地内存，不经过任何后端服务器。
          </p>
        </div>

        <div class="rounded-xl border border-line bg-surface p-4 shadow-card">
          <div class="mb-2 inline-flex h-8 w-8 items-center justify-center rounded-lg bg-blue-soft text-blue">
            <Table2 :size="16" />
          </div>
          <h3 class="font-display text-[0.875rem] font-semibold text-ink">浏览、筛选与增删改</h3>
          <p class="mt-1 text-[0.7813rem] leading-relaxed text-ink-2">
            支持大表分页排序、多条件过滤、JSON/时间戳/BLOB 图片自动解读，以及行级编辑与导出修改后的 `.db`。
          </p>
        </div>

        <div class="rounded-xl border border-line bg-surface p-4 shadow-card">
          <div class="mb-2 inline-flex h-8 w-8 items-center justify-center rounded-lg bg-violet-soft text-violet">
            <Code2 :size="16" />
          </div>
          <h3 class="font-display text-[0.875rem] font-semibold text-ink">SQL 控制台与格式化</h3>
          <p class="mt-1 text-[0.7813rem] leading-relaxed text-ink-2">
            内置 SQLite 语法高亮、`⌘/Ctrl+Enter` 运行多语句、执行计划 `EXPLAIN` 模板与本地查询历史。
          </p>
        </div>

        <div class="rounded-xl border border-line bg-surface p-4 shadow-card">
          <div class="mb-2 inline-flex h-8 w-8 items-center justify-center rounded-lg bg-amber-soft text-amber">
            <Layers :size="16" />
          </div>
          <h3 class="font-display text-[0.875rem] font-semibold text-ink">ER 关系图与多格式导出</h3>
          <p class="mt-1 text-[0.7813rem] leading-relaxed text-ink-2">
            自动梳理外键拓扑生成可拖拽 ER 图，一键导出表数据为 CSV、JSON、SQL INSERT 或 Markdown 表格。
          </p>
        </div>
      </div>

      <!-- Concise Developer Tips -->
      <section class="rounded-xl border border-line bg-surface/70 px-5 py-4 text-[0.7813rem] leading-relaxed text-ink-2">
        <p class="font-display text-[0.8125rem] font-semibold text-ink">使用提示与常见问题</p>
        <ul class="mt-2 grid gap-1.5 sm:grid-cols-2">
          <li>• <strong>Android Room / WAL 模式</strong>：若原库启用了 WAL，建议先在设备上执行 checkpoint 或将主库合并后再导出查看，避免最新写入停留在 <code class="font-mono">-wal</code> 文件。</li>
          <li>• <strong>加密数据库说明</strong>：SQLCipher 或自定义加密的 <code class="font-mono">.db</code> 缺少标准 <code class="font-mono">SQLite format 3</code> 文件头，需先解密后再分析。</li>
        </ul>
      </section>
    </div>

    <!-- ==================== ACTIVE DATABASE WORKBENCH ==================== -->
    <Teleport v-else to="body" :disabled="!isFullscreen">
      <div
        :class="
          isFullscreen
            ? 'fixed inset-0 z-50 flex h-dvh w-screen flex-col gap-3 bg-bg p-3 sm:p-4'
            : 'flex flex-col gap-3.5 lg:h-[calc(100dvh-13.5rem)] lg:min-h-[580px]'
        "
      >
      <!-- Top Status & Action Bar -->
      <div class="shrink-0 rounded-xl border border-line bg-surface p-3.5 shadow-card">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <!-- File & Meta Badges -->
          <div class="flex min-w-0 flex-wrap items-center gap-2">
            <div class="flex items-center gap-2 rounded-lg border border-violet/25 bg-violet-soft/60 px-2.5 py-1">
              <Database :size="14" class="shrink-0 text-violet" />
              <span class="max-w-[200px] truncate font-mono text-[0.8125rem] font-semibold text-ink">
                {{ dbMeta.filename }}
              </span>
              <span class="font-mono text-[0.7188rem] text-ink-3">{{ formatBytes(dbMeta.fileBytes) }}</span>
            </div>

            <span
              v-if="dbMeta.dirty"
              class="inline-flex items-center gap-1 rounded-full border border-amber/35 bg-amber-soft px-2.5 py-0.5 font-mono text-[0.6875rem] font-medium text-amber"
            >
              <span class="h-1.5 w-1.5 rounded-full bg-amber" />
              内存有修改（未导出）
            </span>

            <span class="rounded-md bg-surface-2 px-2 py-0.5 font-mono text-[0.6875rem] text-ink-2">
              SQLite {{ dbMeta.sqliteVersion }}
            </span>
            <span class="rounded-md bg-surface-2 px-2 py-0.5 font-mono text-[0.6875rem] text-ink-2">
              {{ dbMeta.tableCount }} 表 · {{ dbMeta.viewCount }} 视图 · {{ dbMeta.indexCount }} 索引
            </span>
            <span
              v-if="dbMeta.userVersion > 0"
              class="rounded-md bg-teal-soft px-2 py-0.5 font-mono text-[0.6875rem] text-teal"
              title="PRAGMA user_version（Android Room / 迁移版本号）"
            >
              user_version {{ dbMeta.userVersion }}
            </span>
            <span class="hidden rounded-md bg-surface-2 px-2 py-0.5 font-mono text-[0.6875rem] text-ink-3 sm:inline">
              {{ dbMeta.encoding }} · {{ dbMeta.journalMode.toUpperCase() }}
            </span>
          </div>

          <!-- Top Action Buttons -->
          <div class="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              class="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface-2 px-2.5 py-1.5 text-[0.75rem] font-medium text-ink-2 transition-colors hover:border-accent/40 hover:text-ink"
              @click="triggerFilePick"
            >
              <FolderOpen :size="13" />
              换个文件
            </button>
            <button
              type="button"
              class="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[0.75rem] text-ink-2 transition-colors hover:border-accent/40 hover:text-ink"
              title="执行 VACUUM 整理数据库碎片"
              @click="runVacuum"
            >
              <Zap :size="13" />
              VACUUM
            </button>
            <button
              type="button"
              class="inline-flex items-center gap-1.5 rounded-lg bg-accent-fill px-3 py-1.5 text-[0.75rem] font-semibold text-white shadow-sm transition-all hover:brightness-110"
              @click="exportDatabaseFile"
            >
              <Download :size="13" />
              导出 .db
            </button>
            <button
              type="button"
              class="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[0.75rem] text-ink-2 transition-colors hover:border-accent/40 hover:text-ink"
              :title="isFullscreen ? '退出沉浸全屏 (Esc)' : '沉浸全屏工作台'"
              @click="isFullscreen = !isFullscreen"
            >
              <Minimize2 v-if="isFullscreen" :size="14" />
              <Maximize2 v-else :size="14" />
              <span class="hidden sm:inline">{{ isFullscreen ? '退出全屏' : '全屏' }}</span>
            </button>
            <button
              type="button"
              class="rounded-lg border border-line bg-surface p-1.5 text-ink-3 transition-colors hover:border-danger/40 hover:text-danger"
              title="关闭当前数据库"
              @click="closeDatabase"
            >
              <Trash2 :size="14" />
            </button>
          </div>
        </div>

        <!-- WAL Mode Gentle Notice -->
        <div
          v-if="dbMeta.walWarning && !walDismissed"
          class="mt-2.5 flex items-center justify-between gap-3 rounded-lg border border-amber/30 bg-amber-soft/60 px-3 py-2 text-[0.75rem] text-ink-2"
        >
          <div class="flex items-center gap-2">
            <AlertTriangle :size="14" class="shrink-0 text-amber" />
            <span>
              检测到该库 <code class="font-mono">journal_mode=wal</code>：若刚从 Android Room 或运行中服务拷贝，未合并的近期写入可能仍在 <code class="font-mono">-wal</code> 伴生文件中。
            </span>
          </div>
          <button
            type="button"
            class="shrink-0 text-[0.6875rem] font-medium text-ink-3 hover:text-ink"
            @click="walDismissed = true"
          >
            知道了
          </button>
        </div>
      </div>

      <!-- Main Split Layout -->
      <div
        class="flex min-h-0 flex-1 flex-col gap-4 lg:grid"
        :class="prefs.sidebarOpen ? 'lg:grid-cols-[260px_minmax(0,1fr)]' : 'lg:grid-cols-1'"
      >
        <!-- Left Schema Explorer -->
        <aside
          v-if="prefs.sidebarOpen"
          class="flex max-h-[320px] flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-card lg:h-full lg:max-h-none lg:min-h-0"
        >
          <div class="flex items-center justify-between border-b border-line px-3 py-2.5">
            <span class="font-mono text-[0.7188rem] font-semibold uppercase tracking-wider text-ink-2">Schema 对象</span>
            <div class="flex items-center gap-1">
              <button
                type="button"
                class="inline-flex items-center gap-1 rounded-md border border-accent/30 bg-accent-soft px-2 py-0.5 text-[0.6875rem] font-semibold text-accent-ink transition-colors hover:border-accent hover:bg-accent hover:text-white"
                title="可视化新建数据表"
                @click="createTableOpen = true"
              >
                <Plus :size="12" />
                新建表
              </button>
              <button
                type="button"
                class="rounded-md p-1 text-ink-3 transition-colors hover:bg-surface-2 hover:text-ink"
                title="收起对象树"
                @click="prefs.sidebarOpen = false"
              >
                <PanelLeftClose :size="14" />
              </button>
            </div>
          </div>

          <!-- Search Objects -->
          <div class="border-b border-line p-2.5">
            <div class="relative">
              <Search :size="13" class="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-3" />
              <input
                v-model="schemaQuery"
                type="text"
                placeholder="筛选表名或字段…"
                class="w-full rounded-lg border border-line bg-bg/60 py-1.5 pl-8 pr-2.5 text-[0.7813rem] text-ink placeholder:text-ink-3 focus:border-accent focus:outline-none"
              />
            </div>
          </div>

          <!-- Object Tree -->
          <div class="min-h-0 flex-1 space-y-2 overflow-y-auto p-2">
            <!-- Tables -->
            <div>
              <button
                type="button"
                class="flex w-full items-center justify-between rounded-md px-2 py-1 text-left font-mono text-[0.6875rem] font-semibold uppercase tracking-wider text-ink-3 hover:text-ink"
                @click="showSections.tables = !showSections.tables"
              >
                <span>Tables ({{ filteredTables.length }})</span>
                <ChevronDown :size="13" class="transition-transform" :class="{ '-rotate-90': !showSections.tables }" />
              </button>

              <div v-if="showSections.tables" class="mt-1 space-y-0.5">
                <p v-if="filteredTables.length === 0" class="px-2 py-1.5 text-[0.75rem] text-ink-3">暂无数据表</p>
                <div v-for="t in filteredTables" :key="t.name">
                  <div
                    class="group flex items-center gap-1 rounded-lg px-1.5 py-1.5 transition-colors"
                    :class="
                      activeTable === t.name
                        ? 'bg-accent-soft text-accent-ink'
                        : 'text-ink-2 hover:bg-surface-2 hover:text-ink'
                    "
                  >
                    <button
                      type="button"
                      class="rounded p-0.5 text-ink-3 hover:text-ink"
                      title="展开字段"
                      @click.stop="toggleExpandTable(t.name)"
                    >
                      <ChevronRight
                        :size="13"
                        class="transition-transform"
                        :class="{ 'rotate-90': expandedTables[t.name] }"
                      />
                    </button>
                    <button
                      type="button"
                      class="flex min-w-0 flex-1 items-center justify-between gap-2 text-left"
                      @click="selectObject(t.name)"
                    >
                      <span class="truncate font-mono text-[0.7813rem] font-medium">{{ t.name }}</span>
                      <span
                        class="shrink-0 rounded px-1.5 py-0.5 font-mono text-[0.625rem]"
                        :class="activeTable === t.name ? 'bg-surface/80 text-accent-ink' : 'bg-surface-2 text-ink-3'"
                      >
                        {{ t.rowCount }}
                      </span>
                    </button>
                  </div>

                  <!-- Columns Subtree -->
                  <div v-if="expandedTables[t.name]" class="ml-5 space-y-0.5 border-l border-line pl-2.5 py-1">
                    <div
                      v-for="col in t.columns"
                      :key="col.name"
                      class="flex items-center justify-between gap-1.5 py-0.5 font-mono text-[0.6875rem]"
                    >
                      <span class="flex min-w-0 items-center gap-1 truncate text-ink-2">
                        <KeyRound v-if="col.pk > 0" :size="10" class="shrink-0 text-amber" />
                        <Link2 v-else-if="isFkColumn(t, col.name)" :size="10" class="shrink-0 text-blue" />
                        <span class="truncate">{{ col.name }}</span>
                      </span>
                      <span class="shrink-0 text-[0.625rem] text-ink-3">{{ col.type || 'ANY' }}</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <!-- Views -->
            <div>
              <div class="flex items-center justify-between px-2 py-1">
                <button
                  type="button"
                  class="flex flex-1 items-center gap-1.5 text-left font-mono text-[0.6875rem] font-semibold uppercase tracking-wider text-ink-3 hover:text-ink"
                  @click="showSections.views = !showSections.views"
                >
                  <span>Views ({{ filteredViews.length }})</span>
                  <ChevronDown :size="13" class="transition-transform" :class="{ '-rotate-90': !showSections.views }" />
                </button>
                <button
                  type="button"
                  class="rounded p-0.5 text-ink-3 transition-colors hover:bg-teal-soft hover:text-teal"
                  title="新建视图"
                  @click.stop="openCreateView()"
                >
                  <Plus :size="12" />
                </button>
              </div>
              <div v-if="showSections.views" class="mt-1 space-y-0.5">
                <p v-if="filteredViews.length === 0" class="px-2 py-1 text-[0.7188rem] text-ink-3">暂无视图</p>
                <button
                  v-for="v in filteredViews"
                  :key="v.name"
                  type="button"
                  class="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors"
                  :class="
                    activeTable === v.name
                      ? 'bg-accent-soft text-accent-ink'
                      : 'text-ink-2 hover:bg-surface-2 hover:text-ink'
                  "
                  @click="selectObject(v.name)"
                >
                  <span class="flex min-w-0 items-center gap-1.5 truncate font-mono text-[0.7813rem]">
                    <Eye :size="12" class="shrink-0 text-teal" />
                    <span class="truncate">{{ v.name }}</span>
                  </span>
                  <span class="shrink-0 rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[0.625rem] text-ink-3">
                    {{ v.rowCount }}
                  </span>
                </button>
              </div>
            </div>

            <!-- Indexes -->
            <div v-if="(dbSchema?.tables.length ?? 0) > 0 || (dbSchema?.indexes.length ?? 0) > 0">
              <div class="flex items-center justify-between px-2 py-1">
                <button
                  type="button"
                  class="flex flex-1 items-center gap-1.5 text-left font-mono text-[0.6875rem] font-semibold uppercase tracking-wider text-ink-3 hover:text-ink"
                  @click="showSections.indexes = !showSections.indexes"
                >
                  <span>Indexes ({{ filteredIndexes.length }})</span>
                  <ChevronDown :size="13" class="transition-transform" :class="{ '-rotate-90': !showSections.indexes }" />
                </button>
                <button
                  v-if="(dbSchema?.tables.length ?? 0) > 0"
                  type="button"
                  class="rounded p-0.5 text-ink-3 transition-colors hover:bg-teal-soft hover:text-teal"
                  title="新建索引"
                  @click.stop="openCreateIndexForTable()"
                >
                  <Plus :size="12" />
                </button>
              </div>
              <div v-if="showSections.indexes" class="mt-1 space-y-0.5">
                <p v-if="filteredIndexes.length === 0" class="px-2 py-1 text-[0.7188rem] text-ink-3">暂无显式索引</p>
                <button
                  v-for="ix in filteredIndexes"
                  :key="ix.name"
                  type="button"
                  class="flex w-full flex-col rounded-lg px-2.5 py-1.5 text-left text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink"
                  @click="selectObject(ix.tableName, 'schema')"
                >
                  <span class="truncate font-mono text-[0.75rem]">{{ ix.name }}</span>
                  <span class="font-mono text-[0.625rem] text-ink-3">on {{ ix.tableName }}</span>
                </button>
              </div>
            </div>

            <!-- Triggers -->
            <div v-if="(dbSchema?.triggers.length ?? 0) > 0">
              <button
                type="button"
                class="flex w-full items-center justify-between rounded-md px-2 py-1 text-left font-mono text-[0.6875rem] font-semibold uppercase tracking-wider text-ink-3 hover:text-ink"
                @click="showSections.triggers = !showSections.triggers"
              >
                <span>Triggers ({{ filteredTriggers.length }})</span>
                <ChevronDown :size="13" class="transition-transform" :class="{ '-rotate-90': !showSections.triggers }" />
              </button>
              <div v-if="showSections.triggers" class="mt-1 space-y-0.5">
                <button
                  v-for="tr in filteredTriggers"
                  :key="tr.name"
                  type="button"
                  class="flex w-full flex-col rounded-lg px-2.5 py-1.5 text-left text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink"
                  @click="selectObject(tr.tableName, 'schema')"
                >
                  <span class="truncate font-mono text-[0.75rem]">{{ tr.name }}</span>
                  <span class="font-mono text-[0.625rem] text-ink-3">on {{ tr.tableName }}</span>
                </button>
              </div>
            </div>
          </div>
        </aside>

        <!-- Right Main Workbench -->
        <div class="flex min-h-0 min-w-0 flex-1 flex-col gap-3">
          <!-- Workspace Header Row -->
          <div class="flex shrink-0 flex-wrap items-center justify-between gap-3">
            <div class="flex items-center gap-2">
              <button
                v-if="!prefs.sidebarOpen"
                type="button"
                class="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[0.75rem] text-ink-2 transition-colors hover:border-accent/40 hover:text-ink"
                title="展开 Schema 对象树"
                @click="prefs.sidebarOpen = true"
              >
                <PanelLeftOpen :size="14" />
                <span class="hidden sm:inline">Schema</span>
              </button>
              <SegmentedControl v-model="prefs.tab" :options="WORK_TABS" />
            </div>

            <div v-if="activeTable" class="flex items-center gap-2 text-[0.75rem] text-ink-2">
              <span class="hidden sm:inline">当前对象：</span>
              <code class="rounded-md border border-line bg-surface px-2 py-0.5 font-mono text-[0.7813rem] font-semibold text-ink">
                {{ activeTable }}
              </code>
              <button
                type="button"
                class="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-2 py-0.5 text-[0.7188rem] text-ink-2 transition-colors hover:border-accent/40 hover:text-accent-ink"
                title="在 SQL 控制台查询该表"
                @click="openSqlForTable(activeTable)"
              >
                <Code2 :size="12" />
                SQL
              </button>
            </div>
          </div>

          <!-- ==================== TAB 1: DATA BROWSE ==================== -->
          <div v-if="prefs.tab === 'browse'" class="flex min-h-0 flex-1 flex-col gap-3">
            <div v-if="!activeTable" class="flex min-h-[320px] flex-1 flex-col items-center justify-center rounded-xl border border-line bg-surface px-6 py-14 text-center lg:min-h-0">
              <p class="text-[0.875rem] text-ink-2">当前数据库暂无表或视图，可以通过可视化向导或 SQL 控制台创建第一张表。</p>
              <div class="mt-4 flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  class="inline-flex items-center gap-1.5 rounded-lg bg-accent-fill px-4 py-1.5 text-[0.8125rem] font-semibold text-white shadow-sm hover:brightness-110"
                  @click="createTableOpen = true"
                >
                  <Plus :size="14" />
                  可视化新建表
                </button>
                <button
                  type="button"
                  class="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface-2 px-4 py-1.5 text-[0.8125rem] font-medium text-ink hover:border-accent/40"
                  @click="prefs.tab = 'sql'"
                >
                  <Code2 :size="14" />
                  打开 SQL 控制台
                </button>
              </div>
            </div>

            <template v-else>
              <!-- Multi-Condition Nested Filter Bar (Full Width) -->
              <div class="shrink-0 rounded-xl border border-line bg-surface p-2.5 shadow-card">
                <form class="w-full" @submit.prevent="applyFilter">
                  <FilterGroupBuilder
                    :group="filterGroup"
                    :columns="activeTableMeta?.columns ?? []"
                    :filter-ops="FILTER_OPS"
                    :has-active-filter="hasActiveFilter"
                    @apply="applyFilter"
                    @reset="clearFilter"
                  />
                </form>
              </div>

              <!-- Data Grid -->
              <div class="flex min-h-[260px] flex-1 flex-col rounded-xl border border-line bg-surface shadow-card lg:min-h-[190px]">
                <!-- Grid Action Top Bar -->
                <div class="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-t-xl border-b border-line bg-surface-2/35 px-3 py-1.5">
                  <div class="flex items-center gap-2 font-mono text-[0.7188rem] text-ink-2">
                    <span>{{ activeTableMeta?.type === 'view' ? '视图' : '数据表' }}</span>
                    <span class="font-semibold text-ink">{{ activeTable }}</span>
                    <span v-if="hasActiveFilter" class="rounded bg-accent-soft px-1.5 py-0.5 text-[0.6563rem] text-accent-ink">
                      已筛选
                    </span>
                  </div>

                  <div class="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      class="rounded-lg border border-line bg-surface p-1.5 text-ink-2 transition-colors hover:border-accent/40 hover:text-ink"
                      title="刷新当前页"
                      @click="loadBrowseData"
                    >
                      <RefreshCw :size="13" :class="{ 'animate-spin': browsing }" />
                    </button>

                    <!-- Column Visibility Popover -->
                    <div class="relative" @click.stop>
                      <button
                        type="button"
                        class="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1 text-[0.7188rem] text-ink-2 transition-colors hover:border-accent/40 hover:text-ink"
                        title="控制显示的列"
                        @click="showColsMenu = !showColsMenu; showExportMenu = false; showSqlCopyMenu = false"
                      >
                        <Columns3 :size="13" />
                        <span class="font-mono">
                          列 {{ visibleColumnIndices.length }}/{{ browseData?.columns.length ?? 0 }}
                        </span>
                      </button>
                      <div
                        v-if="showColsMenu"
                        class="absolute right-0 z-30 mt-1.5 w-56 overflow-hidden rounded-xl border border-line bg-surface shadow-lift"
                      >
                        <div class="flex items-center justify-between border-b border-line bg-surface-2/40 px-3 py-2">
                          <span class="font-mono text-[0.6875rem] font-semibold text-ink-2">显示列</span>
                          <button
                            type="button"
                            class="text-[0.6875rem] text-accent-ink hover:underline"
                            @click="resetHiddenColumns"
                          >
                            全选
                          </button>
                        </div>
                        <div class="max-h-60 space-y-0.5 overflow-y-auto p-1.5">
                          <label
                            v-for="col in browseData?.columns ?? []"
                            :key="col"
                            class="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1 text-[0.75rem] text-ink hover:bg-surface-2"
                          >
                            <input
                              type="checkbox"
                              :checked="!isColumnHidden(col)"
                              class="accent-accent"
                              @change="toggleColumnVisibility(col)"
                            />
                            <span class="truncate font-mono">{{ col }}</span>
                          </label>
                        </div>
                      </div>
                    </div>

                    <button
                      v-if="activeTableMeta?.type === 'table' && activeTableMeta.hasRowid"
                      type="button"
                      class="inline-flex items-center gap-1 rounded-lg border border-teal/35 bg-teal-soft px-2.5 py-1 text-[0.7188rem] font-semibold text-teal transition-colors hover:brightness-95"
                      @click="openCreateRow"
                    >
                      <Plus :size="13" />
                      新增行
                    </button>

                    <!-- Copy Current Browse SQL Popover -->
                    <div class="relative" @click.stop>
                      <button
                        type="button"
                        class="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1 text-[0.7188rem] font-medium text-ink-2 transition-colors hover:border-accent/40 hover:text-ink"
                        title="复制当前数据浏览对应的 SELECT SQL"
                        @click="showSqlCopyMenu = !showSqlCopyMenu; showColsMenu = false; showExportMenu = false"
                      >
                        <Code2 :size="13" />
                        复制 SQL
                        <ChevronDown :size="12" />
                      </button>
                      <div
                        v-if="showSqlCopyMenu"
                        class="absolute right-0 z-30 mt-1.5 w-80 overflow-hidden rounded-xl border border-line bg-surface p-2.5 shadow-lift"
                      >
                        <p class="mb-1.5 font-mono text-[0.6875rem] font-semibold text-ink-2">当前浏览 SQL 预览</p>
                        <pre class="mb-2 max-h-36 overflow-auto whitespace-pre-wrap break-all rounded-lg border border-line bg-surface-2/60 p-2 font-mono text-[0.6875rem] leading-relaxed text-ink">{{ currentBrowseQuerySql(true) }}</pre>
                        <div class="space-y-1">
                          <button
                            type="button"
                            class="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[0.75rem] text-ink hover:bg-surface-2"
                            @click="copyBrowseSql(true)"
                          >
                            <span>复制当前分页 SQL（含 LIMIT）</span>
                            <Copy :size="12" class="text-ink-3" />
                          </button>
                          <button
                            type="button"
                            class="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[0.75rem] text-ink hover:bg-surface-2"
                            @click="copyBrowseSql(false)"
                          >
                            <span>复制全量查询 SQL（无 LIMIT）</span>
                            <Copy :size="12" class="text-ink-3" />
                          </button>
                          <button
                            type="button"
                            class="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[0.75rem] text-accent-ink hover:bg-accent-soft/60"
                            @click="openBrowseSqlInConsole()"
                          >
                            <span>在 SQL 控制台打开调试</span>
                            <Play :size="12" />
                          </button>
                        </div>
                      </div>
                    </div>

                    <!-- Export Table Dropdown -->
                    <div class="relative" @click.stop>
                      <button
                        type="button"
                        class="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1 text-[0.7188rem] font-medium text-ink-2 transition-colors hover:border-accent/40 hover:text-ink"
                        @click="showExportMenu = !showExportMenu; showColsMenu = false; showSqlCopyMenu = false"
                      >
                        <FileSpreadsheet :size="13" />
                        导出
                        <ChevronDown :size="12" />
                      </button>
                      <div
                        v-if="showExportMenu"
                        class="absolute right-0 z-30 mt-1.5 w-44 rounded-xl border border-line bg-surface p-1.5 shadow-lift"
                      >
                        <button
                          type="button"
                          class="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[0.7813rem] text-ink hover:bg-surface-2"
                          @click="exportActiveTable('csv')"
                        >
                          <span>导出 CSV (UTF-8)</span>
                        </button>
                        <button
                          type="button"
                          class="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[0.7813rem] text-ink hover:bg-surface-2"
                          @click="exportActiveTable('json')"
                        >
                          <span>导出 JSON</span>
                        </button>
                        <button
                          type="button"
                          class="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[0.7813rem] text-ink hover:bg-surface-2"
                          @click="exportActiveTable('sql')"
                        >
                          <span>导出 SQL INSERT</span>
                        </button>
                        <button
                          type="button"
                          class="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[0.7813rem] text-ink hover:bg-surface-2"
                          @click="exportActiveTable('markdown')"
                        >
                          <span>导出 Markdown</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
                <!-- Batch Selection Action Bar -->
                <div
                  v-if="selectedRowIndices.length > 0"
                  class="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-accent/25 bg-accent-soft/45 px-3.5 py-2"
                >
                  <div class="flex items-center gap-2 font-mono text-[0.75rem] font-semibold text-accent-ink">
                    <span>已选中 {{ selectedRowIndices.length }} 行</span>
                  </div>
                  <div class="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      class="rounded-md border border-line bg-surface px-2 py-1 text-[0.7188rem] text-ink hover:border-accent/40"
                      @click="exportSelectedRows('csv')"
                    >
                      导出 CSV
                    </button>
                    <button
                      type="button"
                      class="rounded-md border border-line bg-surface px-2 py-1 text-[0.7188rem] text-ink hover:border-accent/40"
                      @click="exportSelectedRows('json')"
                    >
                      导出 JSON
                    </button>
                    <button
                      type="button"
                      class="rounded-md border border-line bg-surface px-2 py-1 text-[0.7188rem] text-ink hover:border-accent/40"
                      @click="exportSelectedRows('sql')"
                    >
                      导出 SQL
                    </button>
                    <button
                      type="button"
                      class="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-2 py-1 text-[0.7188rem] text-ink hover:border-accent/40"
                      title="复制选中行 INSERT 语句到剪贴板"
                      @click="copySelectedRowsSql('insert')"
                    >
                      <Copy :size="11" />
                      复制 INSERT
                    </button>
                    <button
                      v-if="activeTableMeta?.type === 'table' && selectedRowids.length > 0"
                      type="button"
                      class="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-2 py-1 text-[0.7188rem] text-ink hover:border-accent/40"
                      title="复制选中行 DELETE 语句到剪贴板"
                      @click="copySelectedRowsSql('delete')"
                    >
                      <Copy :size="11" />
                      复制 DELETE
                    </button>
                    <button
                      type="button"
                      class="rounded-md border border-line bg-surface px-2 py-1 text-[0.7188rem] text-ink hover:border-accent/40"
                      @click="exportSelectedRows('markdown')"
                    >
                      复制 MD
                    </button>

                    <template v-if="activeTableMeta?.type === 'table' && selectedRowids.length > 0">
                      <button
                        v-if="!confirmBatchDelete"
                        type="button"
                        class="inline-flex items-center gap-1 rounded-md border border-danger/35 bg-danger-soft px-2.5 py-1 text-[0.7188rem] font-medium text-danger hover:bg-danger/15"
                        @click="confirmBatchDelete = true"
                      >
                        <Trash2 :size="12" />
                        批量删除
                      </button>
                      <button
                        v-else
                        type="button"
                        class="inline-flex items-center gap-1 rounded-md bg-danger px-2.5 py-1 text-[0.7188rem] font-semibold text-white"
                        :disabled="batchDeleting"
                        @click="handleBatchDelete"
                      >
                        <Check :size="12" />
                        确认删除 {{ selectedRowids.length }} 行？
                      </button>
                    </template>

                    <button
                      type="button"
                      class="rounded-md px-2 py-1 text-[0.7188rem] text-ink-3 hover:text-ink"
                      @click="selectedRowIndices = []; confirmBatchDelete = false"
                    >
                      取消
                    </button>
                  </div>
                </div>

                <div class="min-h-0 flex-1 overflow-auto">
                  <table class="w-full border-collapse text-left">
                    <thead class="sticky top-0 z-10 border-b border-line bg-surface-2/95 backdrop-blur-xs">
                      <tr>
                        <th class="w-20 border-r border-line/60 px-2.5 py-2 text-center font-mono text-[0.6875rem] font-medium text-ink-3">
                          <div class="flex items-center justify-center gap-2">
                            <input
                              v-if="(browseData?.rows.length ?? 0) > 0"
                              type="checkbox"
                              :checked="allPageSelected"
                              class="cursor-pointer accent-accent"
                              title="全选/取消本页"
                              @change="toggleSelectAllPage"
                            />
                            <span>#</span>
                          </div>
                        </th>
                        <th
                          v-for="cIdx in visibleColumnIndices"
                          :key="browseData?.columns[cIdx]"
                          class="cursor-pointer select-none whitespace-nowrap border-r border-line/60 px-3 py-2 font-mono text-[0.75rem] font-semibold text-ink transition-colors hover:bg-surface"
                          @click="toggleSort(browseData!.columns[cIdx]!)"
                        >
                          <div class="flex items-center justify-between gap-2">
                            <span class="flex items-center gap-1">
                              <span>{{ browseData!.columns[cIdx] }}</span>
                              <Link2
                                v-if="getFkForColumn(browseData!.columns[cIdx]!)"
                                :size="11"
                                class="text-blue/80"
                                :title="`外键 → ${getFkForColumn(browseData!.columns[cIdx]!)?.table}`"
                              />
                            </span>
                            <ArrowUp v-if="sortCol === browseData!.columns[cIdx] && sortDir === 'asc'" :size="12" class="text-accent" />
                            <ArrowDown v-else-if="sortCol === browseData!.columns[cIdx] && sortDir === 'desc'" :size="12" class="text-accent" />
                            <ArrowUpDown v-else :size="11" class="text-ink-3/60" />
                          </div>
                        </th>
                      </tr>
                    </thead>

                    <tbody class="divide-y divide-line/60">
                      <tr v-if="!browseData || browseData.rows.length === 0">
                        <td
                          :colspan="visibleColumnIndices.length + 1"
                          class="px-4 py-12 text-center text-[0.8438rem] text-ink-3"
                        >
                          {{ browsing ? '正在查询…' : '当前条件下暂无数据行' }}
                        </td>
                      </tr>
                      <tr
                        v-for="(row, rIdx) in browseData?.rows ?? []"
                        :key="rIdx"
                        class="group transition-colors"
                        :class="selectedRowIndices.includes(rIdx) ? 'bg-accent-soft/30' : 'hover:bg-accent-soft/25'"
                      >
                        <td
                          class="cursor-pointer border-r border-line/40 px-2.5 py-2 text-center font-mono text-[0.6875rem] text-ink-3 hover:text-accent-ink"
                          title="点击打开行详情抽屉"
                          @click="openRowInspector(rIdx)"
                        >
                          <div class="flex items-center justify-center gap-1.5">
                            <input
                              type="checkbox"
                              :checked="selectedRowIndices.includes(rIdx)"
                              class="cursor-pointer accent-accent"
                              @click.stop="toggleRowSelection(rIdx)"
                            />
                            <span class="min-w-4">{{ (browsePage - 1) * prefs.pageSize + rIdx + 1 }}</span>
                            <Eye :size="11" class="opacity-0 transition-opacity group-hover:opacity-80" />
                          </div>
                        </td>
                        <td
                          v-for="cIdx in visibleColumnIndices"
                          :key="cIdx"
                          class="max-w-[280px] border-r border-line/40 px-3 py-2 font-mono text-[0.7813rem]"
                          :class="canInlineEditCell(rIdx, cIdx) ? 'cursor-text' : 'cursor-pointer'"
                          :title="canInlineEditCell(rIdx, cIdx) ? '双击原地编辑，或点击行首查看详情' : '双击打开行详情抽屉'"
                          @dblclick="startInlineEdit(rIdx, cIdx)"
                        >
                          <!-- Inline Cell Editor -->
                          <div
                            v-if="inlineEdit && inlineEdit.rowIdx === rIdx && inlineEdit.colIdx === cIdx"
                            class="flex items-center gap-1"
                            @click.stop
                          >
                            <input
                              :ref="setInlineInputRef"
                              v-model="inlineEdit.value"
                              type="text"
                              :disabled="inlineEdit.isNull || inlineEdit.saving"
                              class="min-w-[80px] flex-1 rounded border border-accent bg-surface px-1.5 py-0.5 font-mono text-[0.75rem] text-ink focus:outline-none disabled:opacity-50"
                              :placeholder="inlineEdit.isNull ? 'NULL' : ''"
                              @keydown.enter.prevent="commitInlineEdit"
                              @keydown.esc.prevent.stop="cancelInlineEdit"
                            />
                            <button
                              type="button"
                              class="rounded border px-1 py-0.5 text-[0.625rem]"
                              :class="
                                inlineEdit.isNull
                                  ? 'border-violet/40 bg-violet-soft font-semibold text-violet'
                                  : 'border-line bg-surface-2 text-ink-3 hover:text-ink'
                              "
                              title="切换 NULL"
                              @click="inlineEdit.isNull = !inlineEdit.isNull"
                            >
                              NULL
                            </button>
                            <button
                              type="button"
                              class="rounded bg-accent-fill p-1 text-white hover:brightness-110 disabled:opacity-50"
                              title="保存 (Enter)"
                              :disabled="inlineEdit.saving"
                              @click="commitInlineEdit"
                            >
                              <Check :size="11" />
                            </button>
                            <button
                              type="button"
                              class="rounded p-1 text-ink-3 hover:bg-surface-2 hover:text-ink"
                              title="取消 (Esc)"
                              @click="cancelInlineEdit"
                            >
                              <X :size="11" />
                            </button>
                          </div>

                          <!-- Standard Cell Display + Optional FK Peek -->
                          <div v-else class="flex items-center justify-between gap-1.5">
                            <div class="min-w-0 flex-1">
                              <span v-if="row[cIdx] === null" class="italic text-ink-3/80">NULL</span>
                              <span
                                v-else-if="isBlob(row[cIdx]!)"
                                class="inline-flex items-center gap-1 rounded bg-blue-soft px-1.5 py-0.5 text-[0.6875rem] text-blue"
                              >
                                {{ detectBlobImageMime(row[cIdx] as Uint8Array) ? 'IMG BLOB' : 'BLOB' }} · {{ formatBytes((row[cIdx] as Uint8Array).byteLength) }}
                              </span>
                              <span v-else-if="typeof row[cIdx] === 'number' || typeof row[cIdx] === 'bigint'" class="text-violet">
                                {{ String(row[cIdx]) }}
                              </span>
                              <span v-else class="flex items-center gap-1.5">
                                <span
                                  v-if="isJsonCell(row[cIdx]!)"
                                  class="shrink-0 rounded bg-teal-soft px-1 py-0.5 text-[0.625rem] font-semibold text-teal"
                                >
                                  JSON
                                </span>
                                <span class="truncate text-ink">{{ cellPreviewText(row[cIdx]!) }}</span>
                              </span>
                            </div>

                            <button
                              v-if="
                                browseData?.columns[cIdx] &&
                                getFkForColumn(browseData.columns[cIdx]!) &&
                                row[cIdx] !== null &&
                                !isBlob(row[cIdx]!)
                              "
                              type="button"
                              class="shrink-0 rounded p-0.5 text-blue/80 transition-colors hover:bg-blue-soft hover:text-blue"
                              :title="`穿透预览 ${getFkForColumn(browseData.columns[cIdx]!)?.table}.${getFkForColumn(browseData.columns[cIdx]!)?.to}`"
                              @click.stop="openFkPeek(getFkForColumn(browseData.columns[cIdx]!)!, browseData.columns[cIdx]!, row[cIdx]!)"
                            >
                              <Link2 :size="12" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                <!-- Pagination Footer -->
                <div class="flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-b-xl border-t border-line bg-surface-2/40 px-3.5 py-2 text-[0.75rem] text-ink-2">
                  <div class="flex flex-wrap items-center gap-2 font-mono">
                    <span>
                      共 <strong class="text-ink">{{ browseData?.filteredRows ?? 0 }}</strong> 条
                      <template v-if="browseData && browseData.filteredRows !== browseData.totalRows">
                        （总计 {{ browseData.totalRows }} 条）
                      </template>
                    </span>
                    <span v-if="browseData" class="text-ink-3">· {{ browseData.durationMs }} ms</span>
                    <span class="hidden text-ink-3 sm:inline">· 双击单元格直改 · 点击行首打开详情抽屉</span>
                  </div>

                  <div class="flex items-center gap-2">
                    <div class="relative inline-flex items-center">
                      <select
                        v-model.number="prefs.pageSize"
                        class="sqlite-select"
                      >
                        <option v-for="sz in PAGE_SIZE_OPTS" :key="sz" :value="sz">{{ sz }} / 页</option>
                      </select>
                      <ChevronDown :size="14" aria-hidden="true" class="sqlite-select-chevron" />
                    </div>

                    <div class="flex items-center gap-1">
                      <button
                        type="button"
                        class="rounded-md border border-line bg-surface p-1 text-ink-2 disabled:opacity-40"
                        :disabled="browsePage <= 1"
                        @click="goPage(1)"
                      >
                        <ChevronsLeft :size="14" />
                      </button>
                      <button
                        type="button"
                        class="rounded-md border border-line bg-surface p-1 text-ink-2 disabled:opacity-40"
                        :disabled="browsePage <= 1"
                        @click="goPage(browsePage - 1)"
                      >
                        <ChevronLeft :size="14" />
                      </button>
                      <span class="px-2 font-mono text-[0.75rem] text-ink">
                        {{ browsePage }} / {{ totalPages }}
                      </span>
                      <button
                        type="button"
                        class="rounded-md border border-line bg-surface p-1 text-ink-2 disabled:opacity-40"
                        :disabled="browsePage >= totalPages"
                        @click="goPage(browsePage + 1)"
                      >
                        <ChevronRight :size="14" />
                      </button>
                      <button
                        type="button"
                        class="rounded-md border border-line bg-surface p-1 text-ink-2 disabled:opacity-40"
                        :disabled="browsePage >= totalPages"
                        @click="goPage(totalPages)"
                      >
                        <ChevronsRight :size="14" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </template>
          </div>

          <!-- ==================== TAB 2: SQL CONSOLE ==================== -->
          <div v-else-if="prefs.tab === 'sql'" class="flex min-h-0 flex-1 flex-col gap-3">
            <div class="shrink-0 rounded-xl border border-line bg-surface shadow-card">
              <!-- SQL Toolbar -->
              <div class="flex flex-wrap items-center justify-between gap-2 rounded-t-xl border-b border-line bg-surface-2/50 px-3.5 py-2.5">
                <div class="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    class="inline-flex items-center gap-1.5 rounded-lg bg-accent-fill px-3.5 py-1.5 text-[0.7813rem] font-semibold text-white shadow-sm transition-all hover:brightness-110 disabled:opacity-50"
                    :disabled="sqlRunning || sqlAnalyzing || loading || !sqlText.trim()"
                    @click="runSql"
                  >
                    <Loader2 v-if="sqlRunning" :size="14" class="animate-spin" />
                    <Play v-else :size="14" />
                    执行 SQL
                    <span class="hidden rounded bg-black/20 px-1.5 py-0.5 font-mono text-[0.625rem] sm:inline">⌘/Ctrl+↵</span>
                  </button>

                  <button
                    type="button"
                    class="inline-flex items-center gap-1 rounded-lg border border-blue/35 bg-blue-soft px-2.5 py-1.5 text-[0.75rem] font-medium text-blue transition-colors hover:brightness-95 disabled:opacity-50"
                    :disabled="sqlAnalyzing || sqlRunning || loading || !sqlText.trim()"
                    title="可视化分析 EXPLAIN QUERY PLAN 执行计划树（只读不改库）"
                    @click="analyzeSqlPlan"
                  >
                    <Loader2 v-if="sqlAnalyzing" :size="13" class="animate-spin" />
                    <GitBranch v-else :size="13" />
                    分析计划
                  </button>

                  <button
                    type="button"
                    class="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[0.75rem] text-ink-2 transition-colors hover:border-accent/40 hover:text-ink"
                    @click="beautifySql"
                  >
                    <Wand2 :size="13" />
                    格式化
                  </button>

                  <!-- Templates -->
                  <div class="relative" @click.stop>
                    <button
                      type="button"
                      class="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[0.75rem] text-ink-2 transition-colors hover:border-accent/40 hover:text-ink"
                      @click="showTemplatesMenu = !showTemplatesMenu; showHistoryMenu = false"
                    >
                      <Sparkles :size="13" class="text-amber" />
                      常用模板
                      <ChevronDown :size="12" />
                    </button>
                    <div
                      v-if="showTemplatesMenu"
                      class="absolute left-0 z-30 mt-1.5 w-60 rounded-xl border border-line bg-surface p-1.5 shadow-lift"
                    >
                      <button
                        v-for="tpl in sqlTemplates"
                        :key="tpl.label"
                        type="button"
                        class="block w-full rounded-lg px-2.5 py-1.5 text-left text-[0.7813rem] text-ink hover:bg-surface-2"
                        @click="sqlText = tpl.sql; showTemplatesMenu = false"
                      >
                        {{ tpl.label }}
                      </button>
                    </div>
                  </div>

                  <!-- History -->
                  <div class="relative" @click.stop>
                    <button
                      type="button"
                      class="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[0.75rem] text-ink-2 transition-colors hover:border-accent/40 hover:text-ink"
                      @click="showHistoryMenu = !showHistoryMenu; showTemplatesMenu = false"
                    >
                      <History :size="13" />
                      历史 ({{ prefs.sqlHistory.length }})
                    </button>
                    <div
                      v-if="showHistoryMenu"
                      class="absolute left-0 z-30 mt-1.5 w-80 overflow-hidden rounded-xl border border-line bg-surface shadow-lift sm:w-96"
                    >
                      <div class="flex items-center justify-between border-b border-line bg-surface-2/40 px-3 py-2">
                        <span class="font-mono text-[0.6875rem] font-semibold text-ink-2">
                          最近执行 ({{ prefs.sqlHistory.length }})
                        </span>
                        <button
                          v-if="prefs.sqlHistory.length > 0"
                          type="button"
                          class="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[0.6875rem] text-danger transition-colors hover:bg-danger-soft"
                          @click="clearSqlHistory"
                        >
                          <Trash2 :size="11" />
                          一键清空
                        </button>
                      </div>

                      <div class="max-h-72 overflow-y-auto p-1.5">
                        <p v-if="prefs.sqlHistory.length === 0" class="px-2.5 py-5 text-center text-[0.75rem] text-ink-3">
                          暂无查询历史
                        </p>
                        <div
                          v-for="(item, idx) in prefs.sqlHistory"
                          :key="`${idx}-${item.slice(0, 24)}`"
                          class="group flex items-center gap-1 rounded-lg px-1.5 py-0.5 transition-colors hover:bg-surface-2"
                        >
                          <button
                            type="button"
                            class="min-w-0 flex-1 truncate px-1.5 py-1 text-left font-mono text-[0.7188rem] text-ink-2 group-hover:text-ink"
                            :title="item"
                            @click="sqlText = item; showHistoryMenu = false"
                          >
                            {{ item }}
                          </button>
                          <button
                            type="button"
                            class="shrink-0 rounded-md p-1 text-ink-3 opacity-70 transition-colors hover:bg-danger-soft hover:text-danger group-hover:opacity-100"
                            title="删除此条历史"
                            @click.stop="removeSqlHistoryItem(idx)"
                          >
                            <X :size="12" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  class="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[0.75rem] text-ink-3 hover:bg-surface hover:text-ink"
                  @click="sqlText = ''"
                >
                  <Eraser :size="13" />
                  清空
                </button>
              </div>

              <!-- CodeMirror SQL Editor -->
              <div
                class="h-[200px] w-full overflow-hidden rounded-b-xl"
                @keydown.meta.enter.prevent="runSql"
                @keydown.ctrl.enter.prevent="runSql"
              >
                <CodeEditor
                  v-model="sqlText"
                  lang="sql"
                  line-numbers
                  fold
                  placeholder="输入 SQLite SQL 语句，按 Cmd/Ctrl + Enter 执行…"
                />
              </div>
            </div>

            <!-- SQL Error -->
            <div
              v-if="sqlError"
              class="flex shrink-0 items-start gap-2.5 rounded-xl border border-danger/30 bg-danger-soft px-4 py-3 text-[0.8125rem] text-danger"
            >
              <AlertTriangle :size="16" class="mt-0.5 shrink-0" />
              <pre class="whitespace-pre-wrap font-mono text-[0.7813rem]">{{ sqlError }}</pre>
            </div>

            <!-- SQL Results & Query Plan (always occupy remaining height so layout never jumps) -->
            <div class="flex min-h-[240px] flex-1 flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-card lg:min-h-0">
              <!-- Mode Switch Header when both or either exists -->
              <div
                v-if="sqlResult && sqlPlan"
                class="flex shrink-0 items-center justify-between border-b border-line bg-surface-2/60 px-3.5 py-1.5"
              >
                <div class="flex items-center gap-1.5">
                  <button
                    type="button"
                    class="rounded-md px-2.5 py-1 text-[0.7188rem] font-medium transition-colors"
                    :class="sqlPanelMode === 'result' ? 'bg-surface font-semibold text-ink shadow-xs' : 'text-ink-3 hover:text-ink'"
                    @click="sqlPanelMode = 'result'"
                  >
                    查询结果
                  </button>
                  <button
                    type="button"
                    class="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[0.7188rem] font-medium transition-colors"
                    :class="sqlPanelMode === 'plan' ? 'bg-surface font-semibold text-blue shadow-xs' : 'text-ink-3 hover:text-ink'"
                    @click="sqlPanelMode = 'plan'"
                  >
                    <GitBranch :size="12" />
                    执行计划树
                  </button>
                </div>
              </div>

              <QueryPlanTree
                v-if="sqlPanelMode === 'plan' && sqlPlan"
                :statements="sqlPlan.statements"
                :duration-ms="sqlPlan.durationMs"
                @suggest-index="openCreateIndexForTable"
              />

              <div
                v-else-if="!sqlResult"
                class="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 px-6 py-10 text-center"
              >
                <Code2 :size="24" class="text-ink-3/70" />
                <p class="text-[0.8438rem] font-medium text-ink-2">SQL 查询结果与执行计划面板</p>
                <p class="text-[0.75rem] text-ink-3">
                  点击上方「执行 SQL」或按 <code class="rounded bg-surface-2 px-1.5 py-0.5 font-mono">⌘/Ctrl + Enter</code> 运行，或点「分析计划」可视化诊断全表扫描与索引命中
                </p>
              </div>

              <template v-else>
              <div class="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-line bg-surface-2/40 px-3.5 py-2">
                <div class="flex flex-wrap items-center gap-2">
                  <span class="font-mono text-[0.75rem] text-teal">
                    执行完成 · {{ sqlResult.durationMs }} ms
                  </span>
                  <span v-if="activeSqlResultSet" class="rounded bg-surface px-2 py-0.5 font-mono text-[0.6875rem] text-ink-2">
                    返回 {{ activeSqlResultSet.rows.length }} 行
                  </span>
                  <span v-if="sqlResult.rowsModified > 0" class="rounded bg-amber-soft px-2 py-0.5 font-mono text-[0.6875rem] text-amber">
                    影响 {{ sqlResult.rowsModified }} 行
                  </span>

                  <!-- Multi Result Set Tabs -->
                  <div v-if="sqlResult.results.length > 1" class="flex items-center gap-1">
                    <button
                      v-for="(rs, idx) in sqlResult.results"
                      :key="idx"
                      type="button"
                      class="rounded-md px-2 py-0.5 font-mono text-[0.6875rem] transition-colors"
                      :class="
                        activeResultIdx === idx
                          ? 'bg-accent-fill font-semibold text-white'
                          : 'bg-surface text-ink-2 hover:text-ink'
                      "
                      @click="activeResultIdx = idx"
                    >
                      结果 #{{ idx + 1 }} ({{ rs.rows.length }})
                    </button>
                  </div>
                </div>

                <!-- Export SQL Result -->
                <div v-if="activeSqlResultSet" class="relative flex items-center gap-2" @click.stop>
                  <span v-if="activeSqlResultSet.truncated" class="font-mono text-[0.6875rem] text-amber">
                    已截断展示前 {{ activeSqlResultSet.rows.length }} / {{ activeSqlResultSet.totalCount }} 行
                  </span>
                  <button
                    type="button"
                    class="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1 text-[0.7188rem] text-ink-2 hover:border-accent/40 hover:text-ink"
                    @click="showSqlExportMenu = !showSqlExportMenu"
                  >
                    <Download :size="12" />
                    导出结果
                    <ChevronDown :size="11" />
                  </button>
                  <div
                    v-if="showSqlExportMenu"
                    class="absolute right-0 top-full z-30 mt-1.5 w-40 rounded-xl border border-line bg-surface p-1.5 shadow-lift"
                  >
                    <button
                      type="button"
                      class="block w-full rounded-lg px-2.5 py-1.5 text-left text-[0.75rem] text-ink hover:bg-surface-2"
                      @click="exportSqlResult('csv')"
                    >
                      导出 CSV
                    </button>
                    <button
                      type="button"
                      class="block w-full rounded-lg px-2.5 py-1.5 text-left text-[0.75rem] text-ink hover:bg-surface-2"
                      @click="exportSqlResult('json')"
                    >
                      导出 JSON
                    </button>
                    <button
                      type="button"
                      class="block w-full rounded-lg px-2.5 py-1.5 text-left text-[0.75rem] text-ink hover:bg-surface-2"
                      @click="exportSqlResult('sql')"
                    >
                      导出 SQL INSERT
                    </button>
                    <button
                      type="button"
                      class="block w-full rounded-lg px-2.5 py-1.5 text-left text-[0.75rem] text-ink hover:bg-surface-2"
                      @click="exportSqlResult('markdown')"
                    >
                      复制 Markdown
                    </button>
                  </div>
                </div>
              </div>

              <div v-if="!activeSqlResultSet" class="flex min-h-0 flex-1 items-center justify-center px-4 py-10 text-center text-[0.8125rem] text-ink-3">
                该语句无返回结果集（DDL / DML 已成功提交到内存数据库，点击顶部「导出 .db」可保存到本地）。
              </div>

              <div v-else class="min-h-0 flex-1 overflow-auto">
                <table class="w-full border-collapse text-left">
                  <thead class="sticky top-0 z-10 border-b border-line bg-surface-2/95">
                    <tr>
                      <th class="w-12 border-r border-line/60 px-3 py-2 text-center font-mono text-[0.6875rem] text-ink-3">#</th>
                      <th
                        v-for="col in activeSqlResultSet.columns"
                        :key="col"
                        class="whitespace-nowrap border-r border-line/60 px-3 py-2 font-mono text-[0.75rem] font-semibold text-ink"
                      >
                        {{ col }}
                      </th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-line/60">
                    <tr v-if="activeSqlResultSet.rows.length === 0">
                      <td :colspan="activeSqlResultSet.columns.length + 1" class="px-4 py-8 text-center text-[0.8125rem] text-ink-3">
                        查询返回 0 行
                      </td>
                    </tr>
                    <tr
                      v-for="(row, rIdx) in activeSqlResultSet.rows"
                      :key="rIdx"
                      class="cursor-pointer transition-colors hover:bg-accent-soft/35"
                      @click="openResultRowReadonly(activeSqlResultSet.columns, row)"
                    >
                      <td class="border-r border-line/40 px-3 py-1.5 text-center font-mono text-[0.6875rem] text-ink-3">
                        {{ rIdx + 1 }}
                      </td>
                      <td
                        v-for="(val, cIdx) in row"
                        :key="cIdx"
                        class="max-w-[280px] border-r border-line/40 px-3 py-1.5 font-mono text-[0.7813rem]"
                      >
                        <span v-if="val === null" class="italic text-ink-3/80">NULL</span>
                        <span
                          v-else-if="isBlob(val)"
                          class="inline-flex items-center gap-1 rounded bg-blue-soft px-1.5 py-0.5 text-[0.6875rem] text-blue"
                        >
                          BLOB · {{ formatBytes(val.byteLength) }}
                        </span>
                        <span v-else-if="typeof val === 'number' || typeof val === 'bigint'" class="text-violet">{{ String(val) }}</span>
                        <span v-else class="block truncate text-ink">{{ cellPreviewText(val) }}</span>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
              </template>
            </div>
          </div>

          <!-- ==================== TAB 3: SCHEMA & DDL ==================== -->
          <div v-else-if="prefs.tab === 'schema'" class="min-h-0 flex-1 space-y-4 overflow-y-auto pr-0.5">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <SegmentedControl v-model="schemaSubTab" :options="SCHEMA_SUB_TABS" />
              <div class="flex items-center gap-1.5">
                <button
                  v-if="(dbSchema?.tables.length ?? 0) > 0"
                  type="button"
                  class="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1 text-[0.7188rem] text-ink-2 hover:border-accent/40 hover:text-ink"
                  @click="openCreateIndexForTable(activeTable)"
                >
                  <Plus :size="12" />
                  新建索引
                </button>
                <button
                  type="button"
                  class="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1 text-[0.7188rem] text-ink-2 hover:border-accent/40 hover:text-ink"
                  @click="openCreateView()"
                >
                  <Plus :size="12" />
                  新建视图
                </button>
              </div>
            </div>

            <StorageOverviewPanel
              v-if="schemaSubTab === 'storage'"
              :stats="storageStats"
              :loading="storageLoading"
              :error="storageError"
              @refresh="loadStorageStats"
              @vacuum="runVacuumAndRefreshStorage"
              @select-table="(name) => selectObject(name, 'browse')"
            />

            <template v-else>
            <div v-if="!activeTableMeta" class="rounded-xl border border-line bg-surface px-6 py-14 text-center text-[0.875rem] text-ink-3">
              请从左侧选择一张表或视图以查看字段定义、索引、外键与建表 DDL。
            </div>

            <template v-else>
              <!-- Columns Table + Table / View Management -->
              <div class="overflow-hidden rounded-xl border border-line bg-surface shadow-card">
                <div class="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface-2/50 px-4 py-2.5">
                  <div class="flex flex-wrap items-center gap-2.5">
                    <span class="font-display text-[0.875rem] font-semibold text-ink">
                      {{ activeTableMeta.type === 'view' ? '视图字段' : '字段定义' }} · {{ activeTableMeta.name }}
                    </span>
                    <span class="font-mono text-[0.7188rem] text-ink-3">
                      {{ activeTableMeta.columns.length }} 列 · {{ activeTableMeta.rowCount }} 行
                      <template v-if="activeTableMeta.type === 'table' && !activeTableMeta.hasRowid"> · 无可用内部行标识（行编辑只读）</template>
                    </span>
                  </div>

                  <div v-if="activeTableMeta.type === 'view'" class="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      class="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1 text-[0.7188rem] text-ink-2 transition-colors hover:border-accent/40 hover:text-ink"
                      @click="openCreateView(activeTableMeta)"
                    >
                      <Pencil :size="12" />
                      编辑视图 SQL
                    </button>
                    <button
                      v-if="!confirmDropView"
                      type="button"
                      class="inline-flex items-center gap-1 rounded-lg border border-danger/30 bg-danger-soft px-2.5 py-1 text-[0.7188rem] font-medium text-danger transition-colors hover:bg-danger/15"
                      @click="confirmDropView = true"
                    >
                      <Trash2 :size="12" />
                      删除视图
                    </button>
                    <button
                      v-else
                      type="button"
                      class="inline-flex items-center gap-1 rounded-lg bg-danger px-2.5 py-1 text-[0.7188rem] font-semibold text-white"
                      :disabled="schemaActionBusy"
                      @click="handleDropView(activeTableMeta.name)"
                    >
                      确认删除视图？
                    </button>
                  </div>

                  <div v-else-if="activeTableMeta.type === 'table'" class="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      class="inline-flex items-center gap-1 rounded-lg border border-teal/35 bg-teal-soft px-2.5 py-1 text-[0.7188rem] font-semibold text-teal transition-colors hover:brightness-95"
                      @click="addColOpen = !addColOpen; renamingTable = false"
                    >
                      <Plus :size="12" />
                      新增列
                    </button>
                    <button
                      type="button"
                      class="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1 text-[0.7188rem] text-ink-2 transition-colors hover:border-accent/40 hover:text-ink"
                      @click="startRenameTable"
                    >
                      <Pencil :size="12" />
                      重命名
                    </button>

                    <button
                      v-if="!confirmTruncateTable"
                      type="button"
                      class="rounded-lg border border-line bg-surface px-2.5 py-1 text-[0.7188rem] text-ink-2 transition-colors hover:border-amber/40 hover:text-amber"
                      @click="confirmTruncateTable = true; confirmDropTable = false"
                    >
                      清空数据
                    </button>
                    <button
                      v-else
                      type="button"
                      class="rounded-lg bg-amber px-2.5 py-1 text-[0.7188rem] font-semibold text-white"
                      :disabled="schemaActionBusy"
                      @click="handleTruncateTable"
                    >
                      确认清空 {{ activeTableMeta.rowCount }} 行？
                    </button>

                    <button
                      v-if="!confirmDropTable"
                      type="button"
                      class="inline-flex items-center gap-1 rounded-lg border border-danger/30 bg-danger-soft px-2.5 py-1 text-[0.7188rem] font-medium text-danger transition-colors hover:bg-danger/15"
                      @click="confirmDropTable = true; confirmTruncateTable = false"
                    >
                      <Trash2 :size="12" />
                      删除表
                    </button>
                    <button
                      v-else
                      type="button"
                      class="inline-flex items-center gap-1 rounded-lg bg-danger px-2.5 py-1 text-[0.7188rem] font-semibold text-white"
                      :disabled="schemaActionBusy"
                      @click="handleDropTable"
                    >
                      确认删除表？
                    </button>
                  </div>
                </div>

                <!-- Inline Rename Table Bar -->
                <form
                  v-if="renamingTable"
                  class="flex flex-wrap items-center gap-2 border-b border-line bg-surface-2/30 px-4 py-2.5"
                  @submit.prevent="handleRenameTable"
                >
                  <span class="text-[0.75rem] font-medium text-ink-2">新表名：</span>
                  <input
                    v-model="renameTarget"
                    type="text"
                    class="min-w-[180px] rounded-lg border border-line bg-surface px-2.5 py-1 font-mono text-[0.7813rem] text-ink focus:border-accent focus:outline-none"
                  />
                  <button
                    type="submit"
                    class="rounded-lg bg-accent-fill px-3 py-1 text-[0.75rem] font-semibold text-white"
                    :disabled="schemaActionBusy"
                  >
                    确认重命名
                  </button>
                  <button
                    type="button"
                    class="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1 text-[0.75rem] text-ink-2 hover:border-accent/40 hover:text-ink"
                    :disabled="!renameTarget.trim()"
                    @click="copyRenameTableSql"
                  >
                    <Copy :size="12" />
                    复制 SQL
                  </button>
                  <button
                    type="button"
                    class="rounded-lg px-2 py-1 text-[0.75rem] text-ink-3 hover:text-ink"
                    @click="renamingTable = false"
                  >
                    取消
                  </button>
                </form>

                <!-- Inline Add Column Bar (ALTER TABLE ADD COLUMN) -->
                <form
                  v-if="addColOpen"
                  class="flex flex-wrap items-center gap-2 border-b border-line bg-teal-soft/20 px-4 py-2.5"
                  @submit.prevent="handleAddColumn"
                >
                  <input
                    v-model="newCol.name"
                    type="text"
                    placeholder="新字段名"
                    class="min-w-[130px] rounded-lg border border-line bg-surface px-2.5 py-1 font-mono text-[0.7813rem] text-ink focus:border-accent focus:outline-none"
                  />
                  <div class="relative inline-flex items-center">
                    <select
                      v-model="newCol.type"
                      class="sqlite-select"
                    >
                      <option value="TEXT">TEXT</option>
                      <option value="INTEGER">INTEGER</option>
                      <option value="REAL">REAL</option>
                      <option value="BLOB">BLOB</option>
                      <option value="NUMERIC">NUMERIC</option>
                    </select>
                    <ChevronDown :size="14" aria-hidden="true" class="sqlite-select-chevron" />
                  </div>
                  <input
                    v-model="newCol.dfltValue"
                    type="text"
                    placeholder="默认值 (NOT NULL 时必填)"
                    class="min-w-[160px] flex-1 rounded-lg border border-line bg-surface px-2.5 py-1 font-mono text-[0.75rem] text-ink placeholder:text-ink-3 focus:border-accent focus:outline-none sm:max-w-[220px]"
                  />
                  <label class="inline-flex cursor-pointer items-center gap-1 font-mono text-[0.7188rem] text-ink-2">
                    <input v-model="newCol.notnull" type="checkbox" class="accent-accent" />
                    NOT NULL
                  </label>
                  <button
                    type="submit"
                    class="rounded-lg bg-teal px-3 py-1 text-[0.75rem] font-semibold text-white"
                    :disabled="schemaActionBusy || !newCol.name.trim()"
                  >
                    添加列
                  </button>
                  <button
                    type="button"
                    class="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1 text-[0.75rem] text-ink-2 hover:border-accent/40 hover:text-ink disabled:opacity-45"
                    :disabled="!newCol.name.trim()"
                    @click="copyAddColumnSql"
                  >
                    <Copy :size="12" />
                    复制 SQL
                  </button>
                  <button
                    type="button"
                    class="rounded-lg px-2 py-1 text-[0.75rem] text-ink-3 hover:text-ink"
                    @click="addColOpen = false"
                  >
                    取消
                  </button>
                </form>
                <div class="overflow-x-auto">
                  <table class="w-full border-collapse text-left">
                    <thead class="border-b border-line bg-surface-2/40 font-mono text-[0.7188rem] text-ink-2">
                      <tr>
                        <th class="px-4 py-2">#</th>
                        <th class="px-4 py-2">列名</th>
                        <th class="px-4 py-2">类型</th>
                        <th class="px-4 py-2">非空</th>
                        <th class="px-4 py-2">默认值</th>
                        <th class="px-4 py-2">约束</th>
                      </tr>
                    </thead>
                    <tbody class="divide-y divide-line/60 font-mono text-[0.7813rem]">
                      <tr v-for="col in activeTableMeta.columns" :key="col.name" class="hover:bg-surface-2/40">
                        <td class="px-4 py-2 text-ink-3">{{ col.cid }}</td>
                        <td class="px-4 py-2 font-semibold text-ink">{{ col.name }}</td>
                        <td class="px-4 py-2 text-blue">{{ col.type || 'ANY' }}</td>
                        <td class="px-4 py-2">
                          <span v-if="col.notnull" class="rounded bg-rose-soft px-1.5 py-0.5 text-[0.6563rem] text-rose">NOT NULL</span>
                          <span v-else class="text-ink-3">NULLABLE</span>
                        </td>
                        <td class="px-4 py-2 text-ink-2">{{ col.dfltValue ?? '—' }}</td>
                        <td class="px-4 py-2">
                          <span v-if="col.pk > 0" class="mr-1 rounded bg-amber-soft px-1.5 py-0.5 text-[0.6563rem] font-semibold text-amber">
                            PK #{{ col.pk }}
                          </span>
                          <span v-if="isFkColumn(activeTableMeta, col.name)" class="rounded bg-blue-soft px-1.5 py-0.5 text-[0.6563rem] text-blue">
                            FK
                          </span>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>

              <!-- Indexes & Foreign Keys -->
              <div class="grid gap-4 lg:grid-cols-2">
                <div class="overflow-hidden rounded-xl border border-line bg-surface shadow-card">
                  <div class="flex items-center justify-between border-b border-line bg-surface-2/50 px-4 py-2.5">
                    <span class="font-display text-[0.875rem] font-semibold text-ink">
                      索引 ({{ activeTableMeta.indexes.length }})
                    </span>
                    <button
                      v-if="activeTableMeta.type === 'table'"
                      type="button"
                      class="inline-flex items-center gap-1 rounded-md border border-teal/35 bg-teal-soft px-2 py-0.5 text-[0.6875rem] font-semibold text-teal hover:brightness-95"
                      @click="openCreateIndexForTable(activeTableMeta.name)"
                    >
                      <Plus :size="11" />
                      新建索引
                    </button>
                  </div>
                  <div v-if="activeTableMeta.indexes.length === 0" class="px-4 py-6 text-[0.7813rem] text-ink-3">无索引</div>
                  <div v-else class="divide-y divide-line/60">
                    <div v-for="ix in activeTableMeta.indexes" :key="ix.name" class="flex items-center justify-between gap-2 px-4 py-2.5">
                      <div class="min-w-0">
                        <p class="truncate font-mono text-[0.7813rem] font-medium text-ink">{{ ix.name }}</p>
                        <p class="font-mono text-[0.6875rem] text-ink-3">列：{{ ix.columns.join(', ') }}</p>
                      </div>
                      <div class="flex shrink-0 items-center gap-1.5">
                        <span
                          class="rounded px-2 py-0.5 font-mono text-[0.6563rem]"
                          :class="ix.unique ? 'bg-teal-soft text-teal' : 'bg-surface-2 text-ink-3'"
                        >
                          {{ ix.unique ? 'UNIQUE' : 'INDEX' }}
                        </span>
                        <template v-if="ix.origin === 'c'">
                          <button
                            v-if="confirmDropIndex !== ix.name"
                            type="button"
                            class="rounded p-1 text-ink-3 transition-colors hover:bg-danger-soft hover:text-danger"
                            title="删除索引"
                            @click="confirmDropIndex = ix.name"
                          >
                            <Trash2 :size="12" />
                          </button>
                          <button
                            v-else
                            type="button"
                            class="rounded bg-danger px-2 py-0.5 text-[0.6875rem] font-semibold text-white"
                            :disabled="schemaActionBusy"
                            @click="handleDropIndex(ix.name)"
                          >
                            确认删除？
                          </button>
                        </template>
                      </div>
                    </div>
                  </div>
                </div>

                <div class="overflow-hidden rounded-xl border border-line bg-surface shadow-card">
                  <div class="border-b border-line bg-surface-2/50 px-4 py-2.5 font-display text-[0.875rem] font-semibold text-ink">
                    外键关系 ({{ activeTableMeta.foreignKeys.length }})
                  </div>
                  <div v-if="activeTableMeta.foreignKeys.length === 0" class="px-4 py-6 text-[0.7813rem] text-ink-3">无外键约束</div>
                  <div v-else class="divide-y divide-line/60">
                    <div
                      v-for="(fk, idx) in activeTableMeta.foreignKeys"
                      :key="idx"
                      class="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5"
                    >
                      <div class="font-mono text-[0.7813rem]">
                        <span class="font-semibold text-ink">{{ fk.from }}</span>
                        <span class="mx-1.5 text-ink-3">→</span>
                        <button
                          type="button"
                          class="text-accent-ink hover:underline"
                          @click="selectObject(fk.table, 'browse')"
                        >
                          {{ fk.table }}.{{ fk.to }}
                        </button>
                      </div>
                      <span class="font-mono text-[0.6875rem] text-ink-3">
                        ON DELETE {{ fk.onDelete || 'NO ACTION' }}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              <!-- DDL Code -->
              <div class="overflow-hidden rounded-xl border border-line bg-surface shadow-card">
                <div class="flex items-center justify-between border-b border-line bg-surface-2/50 px-4 py-2.5">
                  <span class="font-display text-[0.875rem] font-semibold text-ink">DDL 定义语句</span>
                  <button
                    v-if="activeTableMeta.sql"
                    type="button"
                    class="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1 text-[0.75rem] text-ink-2 hover:border-accent/40 hover:text-ink"
                    @click="copy(activeTableMeta.sql, '已复制 DDL 语句')"
                  >
                    <Copy :size="13" />
                    复制 DDL
                  </button>
                </div>
                <pre class="overflow-x-auto p-4 font-mono text-[0.8125rem] leading-relaxed text-ink">{{
                  [
                    activeTableMeta.sql ? `${activeTableMeta.sql};` : '-- 无可用 DDL',
                    ...activeTableMeta.indexes.filter((i) => i.sql).map((i) => `${i.sql};`),
                    ...activeTableMeta.triggers.filter((t) => t.sql).map((t) => `${t.sql};`),
                  ].join('\n\n')
                }}</pre>
              </div>
            </template>
            </template>
          </div>

          <!-- ==================== TAB 4: ER DIAGRAM ==================== -->
          <div v-else-if="prefs.tab === 'er'" class="flex min-h-0 flex-1 flex-col">
            <SchemaErView
              :tables="dbSchema?.tables ?? []"
              :active-table="activeTable"
              @select-table="(name) => selectObject(name, 'browse')"
            />
          </div>
        </div>
      </div>
      </div>
    </Teleport>

    <!-- Row Inspector & Editor Drawer -->
    <RowInspectorDrawer
      :open="drawerOpen"
      :mode="drawerMode"
      :table-name="drawerTable"
      :table-schema="activeTableMeta"
      :columns="drawerColumns"
      :values="drawerValues"
      :rowid="drawerRowid"
      :busy="mutating"
      @close="drawerOpen = false"
      @save="handleSaveRow"
      @create="handleCreateRow"
      @duplicate="handleCreateRow"
      @delete="handleDeleteRow"
    />
    <!-- Create Table Visual Designer Drawer -->
    <CreateTableDrawer
      :open="createTableOpen"
      :existing-tables="dbSchema?.tables ?? []"
      :existing-names="existingObjectNames"
      :busy="schemaActionBusy"
      @close="createTableOpen = false"
      @create="handleCreateTable"
      @open-in-console="openCreateSqlInConsole"
    />

    <!-- Foreign Key Record Peek Modal -->
    <FkPeekModal
      :open="fkPeek.open"
      :loading="fkPeek.loading"
      :error="fkPeek.error"
      :source-label="fkPeek.sourceLabel"
      :target-table="fkPeek.targetTable"
      :target-column="fkPeek.targetColumn"
      :lookup-value="fkPeek.lookupValue"
      :columns="fkPeek.columns"
      :rows="fkPeek.rows"
      @close="fkPeek.open = false"
      @jump-to-target="jumpToFkTarget"
    />

    <!-- Create Index Visual Modal -->
    <CreateIndexModal
      :open="createIndexOpen"
      :tables="dbSchema?.tables ?? []"
      :existing-index-names="existingIndexNames"
      :existing-object-names="existingObjectNames"
      :default-table="createIndexDefaultTable"
      :busy="schemaActionBusy"
      @close="createIndexOpen = false"
      @create="handleCreateIndex"
    />

    <!-- Create / Edit View Visual Modal -->
    <CreateViewModal
      :open="createViewOpen"
      :tables="allObjects"
      :default-table="activeTable"
      :existing-table-and-index-names="existingTableAndIndexNames"
      :existing-view-names="existingViewNames"
      :initial-name="editViewInitial?.name"
      :initial-select-sql="editViewInitial?.sql"
      :initial-columns-sql="editViewInitial?.columnsSql"
      :busy="schemaActionBusy"
      :preview="viewPreview"
      :preview-busy="viewPreviewBusy"
      :preview-error="viewPreviewError"
      @preview="previewViewQuery"
      @invalidate-preview="invalidateViewPreview"
      @close="createViewOpen = false"
      @create="handleCreateView"
    />
  </ToolShell>
</template>
