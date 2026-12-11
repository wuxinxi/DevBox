<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  ChevronDown,
  Code2,
  Copy,
  KeyRound,
  Link2,
  Plus,
  Sparkles,
  Table2,
  Trash2,
  X,
} from 'lucide-vue-next'
import type { TableSchema } from './types'
import { quoteSqlIdent } from './exporters'
import { useCopy } from '@/core/composables/useCopy'

const props = defineProps<{
  open: boolean
  existingTables: TableSchema[]
  existingNames: string[]
  busy?: boolean
}>()

const emit = defineEmits<{
  close: []
  create: [payload: { tableName: string; sql: string }]
  openInConsole: [sql: string]
}>()

const { copy } = useCopy()

const SQLITE_TYPES = ['INTEGER', 'TEXT', 'REAL', 'BLOB', 'NUMERIC', 'ANY'] as const
const ON_DELETE_OPTS = ['NO ACTION', 'CASCADE', 'SET NULL', 'RESTRICT'] as const

interface DraftColumn {
  uid: number
  name: string
  type: string
  pk: boolean
  autoincrement: boolean
  notnull: boolean
  unique: boolean
  dfltValue: string
  fkEnabled: boolean
  fkTable: string
  fkColumn: string
  fkOnDelete: string
}

let uidSeq = 1
function makeCol(partial: Partial<DraftColumn> = {}): DraftColumn {
  return {
    uid: uidSeq++,
    name: '',
    type: 'TEXT',
    pk: false,
    autoincrement: false,
    notnull: false,
    unique: false,
    dfltValue: '',
    fkEnabled: false,
    fkTable: '',
    fkColumn: '',
    fkOnDelete: 'CASCADE',
    ...partial,
  }
}

const tableName = ref('new_table')
const ifNotExists = ref(true)
const withoutRowid = ref(false)
const strictMode = ref(false)
const columns = ref<DraftColumn[]>([])

function loadPreset(kind: 'basic' | 'user' | 'event') {
  if (kind === 'basic') {
    tableName.value = suggestTableName('items')
    withoutRowid.value = false
    strictMode.value = false
    columns.value = [
      makeCol({ name: 'id', type: 'INTEGER', pk: true, autoincrement: true, notnull: true }),
      makeCol({ name: 'name', type: 'TEXT', notnull: true }),
      makeCol({ name: 'created_at', type: 'INTEGER', notnull: true, dfltValue: "(CAST(strftime('%s', 'now') AS INTEGER))" }),
    ]
  } else if (kind === 'user') {
    tableName.value = suggestTableName('app_users')
    withoutRowid.value = false
    strictMode.value = false
    columns.value = [
      makeCol({ name: 'id', type: 'INTEGER', pk: true, autoincrement: true, notnull: true }),
      makeCol({ name: 'username', type: 'TEXT', notnull: true, unique: true }),
      makeCol({ name: 'email', type: 'TEXT', notnull: true }),
      makeCol({ name: 'status', type: 'TEXT', notnull: true, dfltValue: 'active' }),
      makeCol({ name: 'meta_json', type: 'TEXT', dfltValue: '{}' }),
      makeCol({ name: 'created_at', type: 'TEXT', notnull: true, dfltValue: 'CURRENT_TIMESTAMP' }),
    ]
  } else {
    tableName.value = suggestTableName('event_logs')
    withoutRowid.value = false
    strictMode.value = false
    columns.value = [
      makeCol({ name: 'id', type: 'INTEGER', pk: true, autoincrement: true, notnull: true }),
      makeCol({ name: 'event_type', type: 'TEXT', notnull: true }),
      makeCol({ name: 'level', type: 'TEXT', notnull: true, dfltValue: 'info' }),
      makeCol({ name: 'payload', type: 'TEXT' }),
      makeCol({ name: 'duration_ms', type: 'REAL', dfltValue: '0' }),
      makeCol({ name: 'occurred_at', type: 'INTEGER', notnull: true, dfltValue: "(CAST(strftime('%s', 'now') AS INTEGER))" }),
    ]
  }
}

function suggestTableName(base: string): string {
  const taken = new Set(props.existingNames.map((n) => n.toLowerCase()))
  if (!taken.has(base.toLowerCase())) return base
  let i = 2
  while (taken.has(`${base}_${i}`.toLowerCase())) i++
  return `${base}_${i}`
}

watch(
  () => props.open,
  (open) => {
    if (open) {
      loadPreset('basic')
    }
  },
)

function addColumn() {
  columns.value.push(makeCol({ name: `col_${columns.value.length + 1}`, type: 'TEXT' }))
}

function removeColumn(idx: number) {
  if (columns.value.length <= 1) return
  columns.value.splice(idx, 1)
}

function moveColumn(idx: number, delta: -1 | 1) {
  const target = idx + delta
  if (target < 0 || target >= columns.value.length) return
  const list = [...columns.value]
  const [item] = list.splice(idx, 1)
  list.splice(target, 0, item!)
  columns.value = list
}

function onTogglePk(col: DraftColumn) {
  col.pk = !col.pk
  if (!col.pk) {
    col.autoincrement = false
  } else {
    col.notnull = true
    if (col.type.toUpperCase() === 'INTEGER' && pkCount.value === 1 && !withoutRowid.value) {
      col.autoincrement = true
    }
  }
}

function onTypeChange(col: DraftColumn) {
  if (col.type.toUpperCase() !== 'INTEGER') {
    col.autoincrement = false
  }
}

function onFkTableChange(col: DraftColumn) {
  const target = props.existingTables.find((t) => t.name === col.fkTable)
  const pkCol = target?.columns.find((c) => c.pk > 0) ?? target?.columns[0]
  col.fkColumn = pkCol?.name ?? ''
}

function targetColumnsFor(table: string): string[] {
  return props.existingTables.find((t) => t.name === table)?.columns.map((c) => c.name) ?? []
}

const pkCount = computed(() => columns.value.filter((c) => c.pk).length)

function formatDefaultExpr(raw: string, colType: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  const upper = trimmed.toUpperCase()
  if (upper === 'NULL' || upper === 'CURRENT_TIMESTAMP' || upper === 'CURRENT_DATE' || upper === 'CURRENT_TIME') {
    return upper
  }
  if (trimmed.startsWith('(') && trimmed.endsWith(')')) {
    return trimmed
  }
  if ((trimmed.startsWith("'") && trimmed.endsWith("'")) || (trimmed.startsWith('"') && trimmed.endsWith('"'))) {
    return trimmed
  }
  if (/^(INTEGER|INT|REAL|NUMERIC)$/i.test(colType) && /^-?\d+(\.\d+)?$/.test(trimmed)) {
    return trimmed
  }
  return `'${trimmed.replace(/'/g, "''")}'`
}

const validationError = computed<string | null>(() => {
  const name = tableName.value.trim()
  if (!name) return '请输入表名。'
  if (/^sqlite_/i.test(name)) return '表名不能以 sqlite_ 开头（SQLite 系统保留前缀）。'
  if (props.existingNames.some((n) => n.toLowerCase() === name.toLowerCase())) {
    return `表或对象 "${name}" 已存在，请更换名称。`
  }
  if (columns.value.length === 0) return '至少需要定义 1 个字段。'

  const seenCols = new Set<string>()
  for (let i = 0; i < columns.value.length; i++) {
    const c = columns.value[i]!
    const cn = c.name.trim()
    if (!cn) return `第 ${i + 1} 行的字段名不能为空。`
    const lower = cn.toLowerCase()
    if (seenCols.has(lower)) return `字段名 "${cn}" 重复。`
    seenCols.add(lower)

    if (c.fkEnabled && (!c.fkTable || !c.fkColumn)) {
      return `字段 "${cn}" 开启了外键，请选择目标表与目标字段。`
    }
    if (strictMode.value && !['INT', 'INTEGER', 'REAL', 'TEXT', 'BLOB', 'ANY'].includes(c.type.trim().toUpperCase())) {
      return `STRICT 模式下字段 "${cn}" 仅支持 INT / INTEGER / REAL / TEXT / BLOB / ANY。`
    }
  }

  if (withoutRowid.value && pkCount.value === 0) {
    return '开启 WITHOUT ROWID 时必须至少指定一个主键 (PK)。'
  }
  return null
})

const generatedSql = computed(() => {
  const name = tableName.value.trim() || 'new_table'
  const header = `CREATE TABLE ${ifNotExists.value ? 'IF NOT EXISTS ' : ''}${quoteSqlIdent(name)} (`
  const lines: string[] = []
  const pkCols = columns.value.filter((c) => c.pk && c.name.trim())
  const singlePk = pkCols.length === 1

  for (const col of columns.value) {
    const colName = col.name.trim() || 'column'
    const parts: string[] = [quoteSqlIdent(colName), col.type.trim() || 'TEXT']

    if (singlePk && col.pk) {
      parts.push('PRIMARY KEY')
      if (col.autoincrement && col.type.trim().toUpperCase() === 'INTEGER' && !withoutRowid.value) {
        parts.push('AUTOINCREMENT')
      }
    }
    if (col.notnull && !(singlePk && col.pk && col.type.trim().toUpperCase() === 'INTEGER')) {
      parts.push('NOT NULL')
    }
    if (col.unique && !col.pk) {
      parts.push('UNIQUE')
    }
    const dflt = formatDefaultExpr(col.dfltValue, col.type)
    if (dflt) {
      parts.push(`DEFAULT ${dflt}`)
    }
    lines.push(`  ${parts.join(' ')}`)
  }

  if (pkCols.length > 1) {
    lines.push(`  PRIMARY KEY (${pkCols.map((c) => quoteSqlIdent(c.name.trim())).join(', ')})`)
  }

  for (const col of columns.value) {
    if (col.fkEnabled && col.name.trim() && col.fkTable && col.fkColumn) {
      lines.push(
        `  FOREIGN KEY (${quoteSqlIdent(col.name.trim())}) REFERENCES ${quoteSqlIdent(col.fkTable)}(${quoteSqlIdent(col.fkColumn)}) ON DELETE ${col.fkOnDelete}`,
      )
    }
  }

  const options: string[] = []
  if (withoutRowid.value) options.push('WITHOUT ROWID')
  if (strictMode.value) options.push('STRICT')
  const suffix = options.length > 0 ? ` ${options.join(', ')}` : ''

  return `${header}\n${lines.join(',\n')}\n)${suffix};`
})

function handleCreate() {
  if (validationError.value || props.busy) return
  emit('create', {
    tableName: tableName.value.trim(),
    sql: generatedSql.value,
  })
}
</script>

<template>
  <Teleport to="body">
    <Transition name="fade-in">
      <div
        v-if="open"
        class="fixed inset-0 z-50 flex justify-end bg-black/30 backdrop-blur-[1.5px]"
        @click.self="emit('close')"
      >
        <aside
          class="flex h-full w-full max-w-[620px] flex-col border-l border-line bg-surface shadow-2xl"
          role="dialog"
          aria-label="可视化新建数据表"
        >
          <!-- Header -->
          <div class="flex shrink-0 items-center justify-between gap-3 border-b border-line px-5 py-3.5">
            <div class="flex items-center gap-2.5">
              <div class="flex h-9 w-9 items-center justify-center rounded-xl border border-accent/25 bg-accent-soft text-accent-ink">
                <Table2 :size="17" />
              </div>
              <div>
                <h2 class="font-display text-[1rem] font-semibold text-ink">可视化新建数据表</h2>
                <p class="text-[0.75rem] text-ink-3">配置字段、主键、默认值与外键，自动生成标准 SQLite DDL</p>
              </div>
            </div>
            <button
              type="button"
              class="rounded-lg p-1.5 text-ink-3 transition-colors hover:bg-surface-2 hover:text-ink"
              title="关闭"
              @click="emit('close')"
            >
              <X :size="17" />
            </button>
          </div>

          <!-- Body -->
          <div class="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
            <!-- Quick Presets & Table Name -->
            <div class="space-y-3 rounded-xl border border-line bg-bg/50 p-3.5">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <span class="font-mono text-[0.7188rem] font-semibold uppercase tracking-wider text-ink-2">表基础信息</span>
                <div class="flex flex-wrap items-center gap-1.5">
                  <span class="flex items-center gap-1 text-[0.6875rem] text-ink-3">
                    <Sparkles :size="11" class="text-amber" />
                    模板：
                  </span>
                  <button
                    type="button"
                    class="rounded-md border border-line bg-surface px-2 py-0.5 text-[0.6875rem] text-ink-2 hover:border-accent/40 hover:text-ink"
                    @click="loadPreset('basic')"
                  >
                    基础主键表
                  </button>
                  <button
                    type="button"
                    class="rounded-md border border-line bg-surface px-2 py-0.5 text-[0.6875rem] text-ink-2 hover:border-accent/40 hover:text-ink"
                    @click="loadPreset('user')"
                  >
                    用户配置表
                  </button>
                  <button
                    type="button"
                    class="rounded-md border border-line bg-surface px-2 py-0.5 text-[0.6875rem] text-ink-2 hover:border-accent/40 hover:text-ink"
                    @click="loadPreset('event')"
                  >
                    日志事件表
                  </button>
                </div>
              </div>

              <div class="flex flex-wrap items-center gap-3">
                <div class="min-w-[200px] flex-1">
                  <label class="mb-1 block text-[0.7188rem] font-medium text-ink-2">表名 (Table Name)</label>
                  <input
                    v-model="tableName"
                    type="text"
                    placeholder="例如：user_profiles"
                    class="w-full rounded-lg border border-line bg-surface px-3 py-1.5 font-mono text-[0.8125rem] text-ink focus:border-accent focus:outline-none"
                  />
                </div>

                <div class="flex flex-wrap items-center gap-3 pt-4 text-[0.75rem] text-ink-2">
                  <label class="inline-flex cursor-pointer items-center gap-1.5">
                    <input v-model="ifNotExists" type="checkbox" class="accent-accent" />
                    <span class="font-mono text-[0.7188rem]">IF NOT EXISTS</span>
                  </label>
                  <label
                    class="inline-flex cursor-pointer items-center gap-1.5"
                    title="SQLite 3.37+ 强类型表校验模式"
                  >
                    <input v-model="strictMode" type="checkbox" class="accent-accent" />
                    <span class="font-mono text-[0.7188rem]">STRICT</span>
                  </label>
                  <label
                    class="inline-flex cursor-pointer items-center gap-1.5"
                    title="不使用隐式 rowid 聚簇索引（需定义主键）"
                  >
                    <input v-model="withoutRowid" type="checkbox" class="accent-accent" />
                    <span class="font-mono text-[0.7188rem]">WITHOUT ROWID</span>
                  </label>
                </div>
              </div>
            </div>

            <!-- Columns Builder -->
            <div class="space-y-2.5">
              <div class="flex items-center justify-between">
                <span class="font-mono text-[0.7188rem] font-semibold uppercase tracking-wider text-ink-2">
                  字段列表 ({{ columns.length }})
                </span>
                <button
                  type="button"
                  class="inline-flex items-center gap-1 rounded-lg border border-teal/35 bg-teal-soft px-2.5 py-1 text-[0.75rem] font-semibold text-teal transition-colors hover:brightness-95"
                  @click="addColumn"
                >
                  <Plus :size="13" />
                  添加字段
                </button>
              </div>

              <div class="space-y-2">
                <div
                  v-for="(col, idx) in columns"
                  :key="col.uid"
                  class="rounded-xl border border-line bg-bg/45 p-3 transition-colors focus-within:border-accent/45"
                >
                  <div class="flex flex-wrap items-center gap-2">
                    <span class="w-5 text-center font-mono text-[0.6875rem] text-ink-3">{{ idx + 1 }}</span>

                    <input
                      v-model="col.name"
                      type="text"
                      placeholder="字段名"
                      class="min-w-[120px] flex-1 rounded-lg border border-line bg-surface px-2.5 py-1 font-mono text-[0.7813rem] text-ink focus:border-accent focus:outline-none"
                    />

                    <div class="relative inline-flex items-center">
                      <select
                        v-model="col.type"
                        class="cursor-pointer appearance-none rounded-lg border border-line bg-surface py-1 pl-2.5 pr-7 font-mono text-[0.75rem] text-blue focus:border-accent focus:outline-none"
                        @change="onTypeChange(col)"
                      >
                        <option v-for="t in SQLITE_TYPES" :key="t" :value="t">{{ t }}</option>
                      </select>
                      <ChevronDown :size="12" class="pointer-events-none absolute right-2 text-ink-3" />
                    </div>

                    <input
                      v-model="col.dfltValue"
                      type="text"
                      placeholder="默认值 (可选)"
                      class="w-32 rounded-lg border border-line bg-surface px-2.5 py-1 font-mono text-[0.75rem] text-ink placeholder:text-ink-3 focus:border-accent focus:outline-none"
                      title="支持数字、文本、NULL、CURRENT_TIMESTAMP 或 (表达式)"
                    />

                    <div class="flex items-center gap-0.5">
                      <button
                        type="button"
                        class="rounded p-1 text-ink-3 hover:bg-surface hover:text-ink disabled:opacity-30"
                        :disabled="idx === 0"
                        title="上移"
                        @click="moveColumn(idx, -1)"
                      >
                        <ArrowUp :size="13" />
                      </button>
                      <button
                        type="button"
                        class="rounded p-1 text-ink-3 hover:bg-surface hover:text-ink disabled:opacity-30"
                        :disabled="idx === columns.length - 1"
                        title="下移"
                        @click="moveColumn(idx, 1)"
                      >
                        <ArrowDown :size="13" />
                      </button>
                      <button
                        type="button"
                        class="rounded p-1 text-ink-3 hover:bg-danger-soft hover:text-danger disabled:opacity-30"
                        :disabled="columns.length <= 1"
                        title="删除字段"
                        @click="removeColumn(idx)"
                      >
                        <Trash2 :size="13" />
                      </button>
                    </div>
                  </div>

                  <!-- Constraint Pills & Optional FK -->
                  <div class="mt-2 flex flex-wrap items-center justify-between gap-2 pl-7">
                    <div class="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        class="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[0.6563rem] transition-colors"
                        :class="
                          col.pk
                            ? 'border-amber/40 bg-amber-soft font-semibold text-amber'
                            : 'border-line bg-surface text-ink-3 hover:text-ink'
                        "
                        @click="onTogglePk(col)"
                      >
                        <KeyRound :size="10" />
                        PK
                      </button>

                      <button
                        v-if="col.pk && pkCount === 1 && col.type.toUpperCase() === 'INTEGER' && !withoutRowid"
                        type="button"
                        class="rounded-md border px-2 py-0.5 font-mono text-[0.6563rem] transition-colors"
                        :class="
                          col.autoincrement
                            ? 'border-teal/40 bg-teal-soft font-semibold text-teal'
                            : 'border-line bg-surface text-ink-3 hover:text-ink'
                        "
                        @click="col.autoincrement = !col.autoincrement"
                      >
                        AUTOINCREMENT
                      </button>

                      <button
                        type="button"
                        class="rounded-md border px-2 py-0.5 font-mono text-[0.6563rem] transition-colors"
                        :class="
                          col.notnull
                            ? 'border-rose/40 bg-rose-soft font-semibold text-rose'
                            : 'border-line bg-surface text-ink-3 hover:text-ink'
                        "
                        @click="col.notnull = !col.notnull"
                      >
                        NOT NULL
                      </button>

                      <button
                        v-if="!col.pk"
                        type="button"
                        class="rounded-md border px-2 py-0.5 font-mono text-[0.6563rem] transition-colors"
                        :class="
                          col.unique
                            ? 'border-violet/40 bg-violet-soft font-semibold text-violet'
                            : 'border-line bg-surface text-ink-3 hover:text-ink'
                        "
                        @click="col.unique = !col.unique"
                      >
                        UNIQUE
                      </button>

                      <button
                        v-if="existingTables.length > 0"
                        type="button"
                        class="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[0.6563rem] transition-colors"
                        :class="
                          col.fkEnabled
                            ? 'border-blue/40 bg-blue-soft font-semibold text-blue'
                            : 'border-line bg-surface text-ink-3 hover:text-ink'
                        "
                        @click="col.fkEnabled = !col.fkEnabled"
                      >
                        <Link2 :size="10" />
                        外键 FK
                      </button>
                    </div>
                  </div>

                  <!-- Foreign Key Picker -->
                  <div
                    v-if="col.fkEnabled && existingTables.length > 0"
                    class="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-blue/25 bg-blue-soft/30 px-2.5 py-2 pl-7 text-[0.7188rem]"
                  >
                    <span class="font-mono text-blue">REFERENCES</span>
                    <div class="relative inline-flex items-center">
                      <select
                        v-model="col.fkTable"
                        class="cursor-pointer appearance-none rounded-md border border-line bg-surface py-1 pl-2 pr-6 font-mono text-[0.7188rem] text-ink"
                        @change="onFkTableChange(col)"
                      >
                        <option value="" disabled>选择目标表</option>
                        <option v-for="t in existingTables" :key="t.name" :value="t.name">{{ t.name }}</option>
                      </select>
                      <ChevronDown :size="11" class="pointer-events-none absolute right-1.5 text-ink-3" />
                    </div>

                    <div class="relative inline-flex items-center">
                      <select
                        v-model="col.fkColumn"
                        class="cursor-pointer appearance-none rounded-md border border-line bg-surface py-1 pl-2 pr-6 font-mono text-[0.7188rem] text-ink"
                      >
                        <option value="" disabled>目标列</option>
                        <option v-for="cName in targetColumnsFor(col.fkTable)" :key="cName" :value="cName">
                          {{ cName }}
                        </option>
                      </select>
                      <ChevronDown :size="11" class="pointer-events-none absolute right-1.5 text-ink-3" />
                    </div>

                    <span class="font-mono text-ink-3">ON DELETE</span>
                    <div class="relative inline-flex items-center">
                      <select
                        v-model="col.fkOnDelete"
                        class="cursor-pointer appearance-none rounded-md border border-line bg-surface py-1 pl-2 pr-6 font-mono text-[0.7188rem] text-ink"
                      >
                        <option v-for="act in ON_DELETE_OPTS" :key="act" :value="act">{{ act }}</option>
                      </select>
                      <ChevronDown :size="11" class="pointer-events-none absolute right-1.5 text-ink-3" />
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <!-- Live DDL Preview -->
            <div class="overflow-hidden rounded-xl border border-line bg-surface">
              <div class="flex items-center justify-between border-b border-line bg-surface-2/50 px-3.5 py-2">
                <span class="font-mono text-[0.7188rem] font-semibold text-ink-2">实时 DDL 预览</span>
                <div class="flex items-center gap-1.5">
                  <button
                    type="button"
                    class="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-2 py-0.5 text-[0.6875rem] text-ink-2 hover:border-accent/40 hover:text-ink"
                    @click="emit('openInConsole', generatedSql)"
                  >
                    <Code2 :size="11" />
                    放入控制台
                  </button>
                  <button
                    type="button"
                    class="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-2 py-0.5 text-[0.6875rem] text-ink-2 hover:border-accent/40 hover:text-ink"
                    @click="copy(generatedSql, '已复制建表 DDL')"
                  >
                    <Copy :size="11" />
                    复制
                  </button>
                </div>
              </div>
              <pre class="max-h-44 overflow-auto p-3 font-mono text-[0.75rem] leading-relaxed text-ink">{{ generatedSql }}</pre>
            </div>

            <!-- Validation Warning -->
            <div
              v-if="validationError"
              class="flex items-center gap-2 rounded-xl border border-danger/30 bg-danger-soft px-3.5 py-2.5 text-[0.7813rem] text-danger"
            >
              <AlertCircle :size="15" class="shrink-0" />
              <span>{{ validationError }}</span>
            </div>
          </div>

          <!-- Footer -->
          <div class="flex shrink-0 items-center justify-between gap-3 border-t border-line bg-surface px-5 py-3.5">
            <span class="text-[0.75rem] text-ink-3">建表后在浏览器内存生效，记得导出 `.db` 保存</span>
            <div class="flex items-center gap-2">
              <button
                type="button"
                class="rounded-lg border border-line bg-surface px-3.5 py-1.5 text-[0.7813rem] font-medium text-ink-2 hover:bg-surface-2 hover:text-ink"
                @click="emit('close')"
              >
                取消
              </button>
              <button
                type="button"
                class="inline-flex items-center gap-1.5 rounded-lg bg-accent-fill px-4 py-1.5 text-[0.7813rem] font-semibold text-white shadow-sm transition-all hover:brightness-110 disabled:opacity-45"
                :disabled="Boolean(validationError) || busy"
                @click="handleCreate"
              >
                <Plus :size="14" />
                立即建表
              </button>
            </div>
          </div>
        </aside>
      </div>
    </Transition>
  </Teleport>
</template>
