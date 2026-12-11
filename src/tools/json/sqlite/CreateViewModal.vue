<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { AlertCircle, Copy, Eye, Plus, X, Trash2, Link2, Loader2, ChevronDown } from 'lucide-vue-next'
import CodeEditor from '@/components/tool-kit/CodeEditor.vue'
import SegmentedControl from '@/components/tool-kit/SegmentedControl.vue'
import { quoteSqlIdent, isBlob, formatBytes } from './exporters'
import { useCopy } from '@/core/composables/useCopy'
import { sqlTokens } from './sqlText'
import { buildViewQuery, parseViewQuery, suggestViewJoins, viewFieldAlias } from './viewBuilder'
import type { ViewDraft, ViewJoin, ViewField, ViewCondition } from './viewBuilder'
import type { QueryResultSet, TableSchema, FilterOperator, SqlScalar } from './types'

const props = withDefaults(defineProps<{
  open: boolean
  tables?: TableSchema[]
  defaultTable?: string
  existingTableAndIndexNames: string[]
  existingViewNames: string[]
  initialName?: string
  initialSelectSql?: string
  initialColumnsSql?: string
  busy?: boolean
  preview?: QueryResultSet | null
  previewBusy?: boolean
  previewError?: string
}>(), { tables: () => [] })

const emit = defineEmits<{
  close: []
  create: [payload: { viewName: string; query: string; replaceExisting: boolean }]
  preview: [query: string]
  invalidatePreview: []
}>()

const { copy } = useCopy()
const MODES = [{ value: 'visual', label: '可视化配置' }, { value: 'sql', label: '高级 SQL' }]
const FILTER_OPS: { value: FilterOperator; label: string }[] = [
  { value: 'contains', label: '包含' }, { value: 'equals', label: '等于' },
  { value: 'notEquals', label: '不等于' }, { value: 'startsWith', label: '开头为' },
  { value: 'gt', label: '大于' }, { value: 'lt', label: '小于' },
  { value: 'isNull', label: '为空' }, { value: 'notNull', label: '不为空' },
]
const AGGREGATES = [{ value: '', label: '原始值' }, { value: 'COUNT', label: '计数' }, { value: 'SUM', label: '求和' }, { value: 'AVG', label: '平均' }, { value: 'MIN', label: '最小值' }, { value: 'MAX', label: '最大值' }]
const viewName = ref('')
const selectSql = ref('')
const mode = ref<'visual' | 'sql'>('visual')
const replaceIfExists = ref(false)
const confirmVisualReset = ref(false)
const nameEdited = ref(false)

function emptyDraft(table: string): ViewDraft {
  return {
    table, fields: props.tables.find((t) => t.name === table)?.columns.map((c) => ({ source: 0, column: c.name, alias: c.name, aggregate: '' })) ?? [],
    joins: [], conditions: [], conditionMode: 'AND', sort: [], distinct: false, limit: null,
  }
}
const draft = ref<ViewDraft>(emptyDraft(''))
const availableTables = computed(() => props.tables.filter((t) => t.name.toLowerCase() !== props.initialName?.toLowerCase()))
const sources = computed(() => [{ id: 0, table: draft.value.table }, ...draft.value.joins.map((j) => ({ id: j.id, table: j.table }))])
const availableFields = computed(() => sources.value.flatMap((s) => (props.tables.find((t) => t.name === s.table)?.columns ?? []).map((c) => ({
  key: JSON.stringify([s.id, c.name]), source: s.id, column: c.name, type: c.type,
  label: `${s.table}${sources.value.filter((other) => other.table === s.table).length > 1 ? ` (t${s.id})` : ''}.${c.name}`,
}))))
const suggestions = computed(() => suggestViewJoins(sources.value, availableTables.value).filter((s) =>
  !draft.value.joins.some((j) => j.table === s.table && JSON.stringify(j.pairs) === JSON.stringify(s.pairs)),
))
const visualQuery = computed(() => buildViewQuery(draft.value))
const currentQuery = computed(() => mode.value === 'visual' ? visualQuery.value : selectSql.value.trim())
const hasAggregate = computed(() => draft.value.fields.some((f) => f.aggregate))
const sortableFields = computed(() => availableFields.value.filter((f) => !hasAggregate.value || draft.value.fields.some((selected) => !selected.aggregate && selected.source === f.source && selected.column === f.column)))
watch(sortableFields, (fields) => {
  draft.value.sort = draft.value.sort.filter((s) => fields.some((f) => f.source === s.source && f.column === s.column))
})

function suggestedName(table: string): string {
  const taken = new Set([...props.existingTableAndIndexNames, ...props.existingViewNames].map((n) => n.toLowerCase()))
  const base = `v_${table || 'summary'}`
  let name = base
  let suffix = 2
  while (taken.has(name.toLowerCase())) name = `${base}_${suffix++}`
  return name
}

watch(() => props.open, (open) => {
  if (!open) return
  const initialTable = availableTables.value.find((t) => t.name === props.defaultTable)?.name || availableTables.value[0]?.name || ''
  draft.value = emptyDraft(initialTable)
  nameEdited.value = false
  confirmVisualReset.value = false
  replaceIfExists.value = Boolean(props.initialName)
  viewName.value = props.initialName || suggestedName(initialTable)
  selectSql.value = props.initialSelectSql || ''
  const restored = props.initialSelectSql ? parseViewQuery(props.initialSelectSql, availableTables.value) : null
  // Explicit output column lists can hide aliases; keep these definitions verbatim in SQL mode.
  if (restored && !props.initialColumnsSql) {
    draft.value = restored
    mode.value = 'visual'
  } else mode.value = props.initialName || props.initialSelectSql ? 'sql' : 'visual'
}, { immediate: true })

watch(currentQuery, () => emit('invalidatePreview'))

function selectMainTable(table: string) {
  draft.value = emptyDraft(table)
  if (!nameEdited.value && !props.initialName) viewName.value = suggestedName(table)
}

function columnsFor(source: number) {
  return props.tables.find((t) => t.name === sources.value.find((s) => s.id === source)?.table)?.columns ?? []
}

function fieldFor(source: number, column: string) {
  return draft.value.fields.find((f) => f.source === source && f.column === column)
}

function toggleField(source: number, column: string) {
  const existing = fieldFor(source, column)
  if (existing) draft.value.fields = draft.value.fields.filter((f) => f !== existing)
  else {
    const table = sources.value.find((s) => s.id === source)?.table || ''
    draft.value.fields.push({ source, column, alias: viewFieldAlias(column, table, draft.value.fields), aggregate: '' })
  }
}

function selectAllFields(source: number, all: boolean) {
  draft.value.fields = draft.value.fields.filter((f) => f.source !== source || f.column === '*')
  if (all) for (const col of columnsFor(source)) toggleField(source, col.name)
}

function addJoin(suggestion?: Omit<ViewJoin, 'id'>) {
  const id = Math.max(0, ...draft.value.joins.map((j) => j.id)) + 1
  const table = suggestion?.table || availableTables.value.find((t) => t.name !== draft.value.table)?.name || draft.value.table
  draft.value.joins.push({ id, table, type: suggestion?.type || 'LEFT', pairs: suggestion?.pairs.map((p) => ({ ...p })) || [{ source: 0, column: '', target: '' }] })
  selectAllFields(id, true)
}

function changeJoinTable(join: ViewJoin, table: string) {
  // Later joins may depend on this source; remove that dependent tail before changing its schema.
  removeJoin(join.id)
  const before = sources.value
  const suggestion = suggestViewJoins(before, availableTables.value).find((s) => s.table === table)
  addJoin(suggestion || { table, type: 'LEFT', pairs: [{ source: 0, column: '', target: '' }] })
}

function removeJoin(id: number) {
  const removed = new Set(draft.value.joins.filter((j) => j.id >= id).map((j) => j.id))
  draft.value.joins = draft.value.joins.filter((j) => !removed.has(j.id))
  draft.value.fields = draft.value.fields.filter((f) => !removed.has(f.source))
  draft.value.conditions = draft.value.conditions.filter((f) => !removed.has(f.source))
  draft.value.sort = draft.value.sort.filter((f) => !removed.has(f.source))
}

function setReference(target: { source: number; column: string }, key: string) {
  const field = availableFields.value.find((f) => f.key === key)
  if (field) Object.assign(target, { source: field.source, column: field.column })
}

function addCondition() {
  const field = availableFields.value[0]
  if (field) draft.value.conditions.push({ source: field.source, column: field.column, op: 'equals', value: '', valueType: /INT|REAL|NUM|DEC|FLOAT|DOUBLE/i.test(field.type) ? 'number' : 'text' })
}

function changeConditionField(condition: ViewCondition, key: string) {
  setReference(condition, key)
  const field = availableFields.value.find((f) => f.key === key)
  condition.valueType = /INT|REAL|NUM|DEC|FLOAT|DOUBLE/i.test(field?.type || '') ? 'number' : 'text'
}

function addSort() {
  const field = sortableFields.value[0]
  if (field) draft.value.sort.push({ source: field.source, column: field.column, direction: 'ASC' })
}

function toggleCount() {
  const count = draft.value.fields.find((f) => f.column === '*')
  if (count) draft.value.fields = draft.value.fields.filter((f) => f !== count)
  else draft.value.fields.push({ source: 0, column: '*', alias: viewFieldAlias('记录数', '', draft.value.fields), aggregate: 'COUNT' })
}

function changeAggregate(field: ViewField, aggregate: ViewField['aggregate']) {
  field.aggregate = aggregate
  const other = draft.value.fields.filter((f) => f !== field)
  field.alias = viewFieldAlias(aggregate ? `${aggregate.toLowerCase()}_${field.column}` : field.column, sources.value.find((s) => s.id === field.source)?.table || '', other)
}

function switchMode(next: string) {
  if (next === mode.value) return
  if (next === 'sql') {
    selectSql.value = visualQuery.value
    mode.value = 'sql'
  } else {
    if (props.initialColumnsSql) { confirmVisualReset.value = true; return }
    const restored = parseViewQuery(selectSql.value, availableTables.value)
    if (restored) { draft.value = restored; mode.value = 'visual'; confirmVisualReset.value = false }
    else confirmVisualReset.value = true
  }
}

function resetToVisual() {
  if (props.initialColumnsSql) return
  selectMainTable(availableTables.value.find((t) => t.name === props.defaultTable)?.name || availableTables.value[0]?.name || '')
  mode.value = 'visual'
  confirmVisualReset.value = false
}

const validationError = computed<string | null>(() => {
  const name = viewName.value.trim()
  if (!name) return '请输入视图名称。'
  if (/^sqlite_/i.test(name)) return '视图名不能以 sqlite_ 开头。'
  if (props.existingTableAndIndexNames.some((n) => n.toLowerCase() === name.toLowerCase())) return `表或索引 "${name}" 已存在同名对象。`
  if (!replaceIfExists.value && props.existingViewNames.some((n) => n.toLowerCase() === name.toLowerCase())) return `视图 "${name}" 已存在，请更换名称或勾选“同名重建”。`
  if (mode.value === 'visual') {
    if (!draft.value.table) return '请先选择数据表。'
    if (!draft.value.fields.length) return '请至少选择一个输出字段或统计项。'
    const names = new Set<string>()
    for (const field of draft.value.fields) {
      if (!field.alias.trim()) return '请为输出字段填写名称。'
      if (names.has(field.alias.trim().toLowerCase())) return `输出名称 "${field.alias}" 重复，请修改字段名称。`
      names.add(field.alias.trim().toLowerCase())
    }
    if (draft.value.joins.some((j) => !j.pairs.length || j.pairs.some((p) => !p.column || !p.target))) return '请通过下拉框补全关联字段。'
    for (const condition of draft.value.conditions) {
      if (condition.op === 'isNull' || condition.op === 'notNull') continue
      if (!condition.value.trim()) return '请填写筛选值；筛选空值可选择“为空 / 不为空”。'
      if (condition.valueType === 'number' && !['contains', 'startsWith'].includes(condition.op) && !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(condition.value.trim())) return '数字筛选值格式不正确。'
    }
    if (draft.value.limit !== null && (!Number.isSafeInteger(draft.value.limit) || draft.value.limit < 1)) return '行数上限必须是正整数，也可以选择不限制。'
  }
  const first = sqlTokens(currentQuery.value)[0]
  if (!first || first.quoted || !/^(SELECT|WITH|VALUES)$/i.test(first.text)) return '视图查询必须以 SELECT / WITH / VALUES 开头。'
  return null
})

const generatedSql = computed(() => {
  const name = quoteSqlIdent(viewName.value.trim() || 'v_custom')
  const body = currentQuery.value.trim().replace(/;\s*$/, '') || 'SELECT 1'
  const create = `CREATE VIEW ${name}${props.initialColumnsSql || ''} AS\n${body};`
  return replaceIfExists.value ? `DROP VIEW IF EXISTS ${name};\n${create}` : create
})

function handleCreate() {
  if (validationError.value || props.busy) return
  emit('create', { viewName: viewName.value.trim(), query: currentQuery.value, replaceExisting: replaceIfExists.value })
}

function previewText(value: SqlScalar): string {
  return value === null ? 'NULL' : isBlob(value) ? `[BLOB ${formatBytes(value.byteLength)}]` : String(value)
}
</script>

<template>
  <Teleport to="body">
    <Transition name="fade-in">
      <div
        v-if="open"
        class="fixed inset-0 z-[60] flex items-center justify-center bg-black/35 p-4 backdrop-blur-[1.5px]"
        @click.self="emit('close')"
      >
        <div
          class="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl"
          role="dialog"
          aria-label="可视化新建或编辑视图"
        >
          <!-- Header -->
          <div class="flex shrink-0 items-center justify-between gap-3 border-b border-line bg-surface-2/50 px-5 py-3.5">
            <div class="flex items-center gap-2.5">
              <span class="flex h-8 w-8 items-center justify-center rounded-xl bg-teal-soft text-teal">
                <Eye :size="16" />
              </span>
              <div>
                <h3 class="font-display text-[0.9375rem] font-semibold text-ink">
                  {{ initialName ? `编辑视图 · ${initialName}` : '新建 SQLite 视图 (VIEW)' }}
                </h3>
                <p class="text-[0.7188rem] text-ink-3">选择表和字段即可创建视图，外键关联与 SQL 自动生成</p>
              </div>
            </div>
            <button
              type="button"
              class="rounded-lg p-1.5 text-ink-3 transition-colors hover:bg-surface-2 hover:text-ink"
              @click="emit('close')"
            >
              <X :size="16" />
            </button>
          </div>

          <!-- Body -->
          <div class="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
            <div class="flex flex-wrap items-end gap-3">
              <div class="min-w-[200px] flex-1">
                <label class="mb-1 block text-[0.7188rem] font-medium text-ink-2">视图名称</label>
                <input
                  v-model="viewName"
                  @input="nameEdited = true"
                  :readonly="Boolean(initialName)"
                  type="text"
                  class="w-full rounded-lg border border-line bg-surface px-3 py-1.5 font-mono text-[0.8125rem] text-ink focus:border-accent focus:outline-none"
                />
              </div>

              <label class="inline-flex cursor-pointer items-center gap-1.5 pb-1.5 text-[0.75rem] text-ink-2">
                <input v-model="replaceIfExists" :disabled="Boolean(initialName)" type="checkbox" class="accent-accent" />
                <span>重建同名视图（失败时保留原定义）</span>
              </label>
            </div>

            <div class="flex flex-wrap items-center justify-between gap-2">
              <SegmentedControl :model-value="mode" :options="MODES" @update:model-value="switchMode" />
              <span class="text-[0.7188rem] text-ink-3">{{ mode === 'visual' ? '按配置自动生成查询，无需填写 SQL' : '保留完整 SQL，支持复杂查询' }}</span>
            </div>

            <div v-if="confirmVisualReset" class="flex flex-wrap items-center gap-2 rounded-lg border border-amber/30 bg-amber-soft p-3 text-[0.75rem] text-ink-2">
              <span class="flex-1">当前查询包含可视化暂不支持的表达式，继续使用高级 SQL 可保留原定义。</span>
              <button type="button" class="rounded border border-line bg-surface px-2 py-1" @click="confirmVisualReset = false">保留 SQL</button>
              <button v-if="!initialColumnsSql" type="button" class="rounded bg-accent-fill px-2 py-1 text-white" @click="resetToVisual">从选表重新配置</button>
            </div>

            <template v-if="mode === 'visual'">
              <div class="grid gap-3 sm:grid-cols-[1fr_auto]">
                <label class="space-y-1 text-[0.75rem] font-medium text-ink-2">
                  <span>主数据表</span>
                  <span class="relative inline-flex min-w-0 max-w-full items-center w-full"><select :value="draft.table" aria-label="主数据表" class="sqlite-select w-full" @change="selectMainTable(($event.target as HTMLSelectElement).value)">
                    <option v-if="!availableTables.length" value="">暂无可用表，请先建表</option>
                    <option v-for="table in availableTables" :key="table.name" :value="table.name">{{ table.name }} · {{ table.columns.length }} 列{{ table.type === 'view' ? '（视图）' : '' }}</option>
                  </select><ChevronDown :size="14" aria-hidden="true" class="sqlite-select-chevron" /></span>
                </label>
                <label class="inline-flex items-center gap-2 self-end pb-2 text-[0.75rem] text-ink-2"><input v-model="draft.distinct" type="checkbox" class="accent-accent" />去除重复结果</label>
              </div>

              <section v-if="draft.table" class="space-y-2 rounded-xl border border-line bg-bg/40 p-3">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <h4 class="flex items-center gap-1.5 text-[0.8125rem] font-semibold text-ink"><Link2 :size="14" />关联其他表（可选）</h4>
                  <button type="button" class="inline-flex items-center gap-1 rounded border border-line bg-surface px-2 py-1 text-[0.7188rem] text-ink-2" @click="addJoin()"><Plus :size="12" />手动选择关联</button>
                </div>
                <div v-if="suggestions.length" class="flex flex-wrap gap-1.5">
                  <button v-for="(suggestion, idx) in suggestions" :key="idx" type="button" class="rounded-lg border border-teal/30 bg-teal-soft px-2.5 py-1.5 text-left text-[0.7188rem] text-teal hover:brightness-95" :title="suggestion.pairs.map(p => `${sources.find(s => s.id === p.source)?.table}.${p.column} → ${suggestion.table}.${p.target}`).join('；')" @click="addJoin(suggestion)">
                    <Plus :size="11" class="mr-1 inline" />{{ sources.find(s => s.id === suggestion.pairs[0]?.source)?.table }} → {{ suggestion.table }} · 按外键关联{{ suggestion.pairs.length > 1 ? `（${suggestion.pairs.length} 列）` : '' }}
                  </button>
                </div>
                <p v-else-if="!draft.joins.length" class="text-[0.7188rem] text-ink-3">未发现已声明的外键，可通过下拉框选择两侧关联字段。</p>
                <div v-for="join in draft.joins" :key="join.id" class="space-y-2 rounded-lg border border-line bg-surface p-2.5">
                  <div class="flex flex-wrap items-center gap-2">
                    <span class="relative inline-flex min-w-0 max-w-full items-center"><select v-model="join.type" :aria-label="`关联方式 t${join.id}`" class="sqlite-select w-full">
                      <option value="LEFT">保留主表全部记录</option><option value="INNER">仅保留匹配记录</option>
                    </select><ChevronDown :size="14" aria-hidden="true" class="sqlite-select-chevron" /></span>
                    <span class="relative inline-flex min-w-0 max-w-full items-center flex-1"><select :value="join.table" :aria-label="`关联表 t${join.id}`" class="sqlite-select w-full" @change="changeJoinTable(join, ($event.target as HTMLSelectElement).value)">
                      <option v-for="table in availableTables" :key="table.name" :value="table.name">{{ table.name }}</option>
                    </select><ChevronDown :size="14" aria-hidden="true" class="sqlite-select-chevron" /></span>
                    <button type="button" :aria-label="`移除关联表 ${join.table}`" class="rounded p-1 text-ink-3 hover:text-danger" title="同时移除后续关联及相关字段" @click="removeJoin(join.id)"><Trash2 :size="14" /></button>
                  </div>
                  <div v-for="(pair, idx) in join.pairs" :key="idx" class="flex flex-wrap items-center gap-2">
                    <span class="relative inline-flex min-w-0 max-w-full items-center flex-1"><select :value="JSON.stringify([pair.source, pair.column])" :aria-label="`左侧关联字段 ${join.id}-${idx}`" class="sqlite-select w-full" @change="setReference(pair, ($event.target as HTMLSelectElement).value)">
                      <option :value="JSON.stringify([pair.source, ''])">选择已有表字段…</option>
                      <option v-for="field in availableFields.filter(f => f.source < join.id)" :key="field.key" :value="field.key">{{ field.label }}</option>
                    </select><ChevronDown :size="14" aria-hidden="true" class="sqlite-select-chevron" /></span>
                    <span class="text-ink-3">=</span>
                    <span class="relative inline-flex min-w-0 max-w-full items-center flex-1"><select v-model="pair.target" :aria-label="`右侧关联字段 ${join.id}-${idx}`" class="sqlite-select w-full">
                      <option value="">选择关联表字段…</option>
                      <option v-for="column in columnsFor(join.id)" :key="column.name" :value="column.name">{{ join.table }}.{{ column.name }}</option>
                    </select><ChevronDown :size="14" aria-hidden="true" class="sqlite-select-chevron" /></span>
                    <button type="button" :disabled="join.pairs.length === 1" aria-label="移除关联条件" class="p-1 text-ink-3 hover:text-danger disabled:opacity-30" @click="join.pairs.splice(idx, 1)"><X :size="12" /></button>
                  </div>
                  <button type="button" class="text-[0.6875rem] text-accent-ink hover:underline" @click="join.pairs.push({ source: 0, column: '', target: '' })">+ 添加匹配字段</button>
                </div>
              </section>

              <section v-if="draft.table" class="space-y-2">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <h4 class="text-[0.8125rem] font-semibold text-ink">输出字段 · 已选 {{ draft.fields.length }} 项</h4>
                  <button type="button" class="rounded border px-2 py-1 text-[0.7188rem]" :class="draft.fields.some(f => f.column === '*') ? 'border-teal/30 bg-teal-soft text-teal' : 'border-line bg-surface text-ink-2'" @click="toggleCount">{{ draft.fields.some(f => f.column === '*') ? '✓' : '+' }} 统计记录数</button>
                </div>
                <p v-if="hasAggregate" class="rounded-lg bg-blue-soft px-3 py-2 text-[0.7188rem] text-blue">已启用汇总：按未设置统计方式的字段分组，统计其余字段。</p>
                <div v-for="source in sources" :key="source.id" class="overflow-hidden rounded-xl border border-line">
                  <div class="flex items-center justify-between gap-2 bg-surface-2/50 px-3 py-2">
                    <span class="font-mono text-[0.75rem] font-semibold text-ink">{{ source.table }}{{ sources.filter(s => s.table === source.table).length > 1 ? ` (t${source.id})` : '' }}</span>
                    <div class="flex gap-3 text-[0.6875rem] text-accent-ink"><button type="button" @click="selectAllFields(source.id, true)">全选</button><button type="button" @click="selectAllFields(source.id, false)">清空</button></div>
                  </div>
                  <div class="grid max-h-40 gap-1.5 overflow-y-auto p-2.5 sm:grid-cols-2 lg:grid-cols-3">
                    <label v-for="column in columnsFor(source.id)" :key="column.name" class="flex min-w-0 cursor-pointer items-center gap-2 rounded-lg border px-2 py-1.5 text-[0.75rem]" :class="fieldFor(source.id, column.name) ? 'border-accent/30 bg-accent-soft/30 text-ink' : 'border-line text-ink-2'">
                      <input type="checkbox" :checked="Boolean(fieldFor(source.id, column.name))" :aria-label="`${source.table}.${column.name}`" class="accent-accent" @change="toggleField(source.id, column.name)" />
                      <span class="truncate font-mono">{{ column.name }}</span><span class="ml-auto text-[0.625rem] text-ink-3">{{ column.type || 'ANY' }}</span>
                    </label>
                  </div>
                </div>
                <details class="rounded-xl border border-line bg-bg/30">
                  <summary class="cursor-pointer px-3 py-2 text-[0.75rem] font-medium text-ink-2">字段命名与统计方式（可选）</summary>
                  <div class="max-h-52 space-y-1.5 overflow-y-auto px-3 pb-3">
                    <div v-for="field in draft.fields" :key="`${field.source}:${field.column}`" class="flex flex-wrap items-center gap-2">
                      <span class="min-w-24 flex-1 truncate font-mono text-[0.7188rem] text-ink-2">{{ field.column === '*' ? '全部记录' : `${sources.find(s => s.id === field.source)?.table}.${field.column}` }}</span>
                      <span v-if="field.column !== '*'" class="relative inline-flex min-w-0 max-w-full items-center"><select :value="field.aggregate" :aria-label="`统计方式 ${field.column}`" class="sqlite-select w-full" @change="changeAggregate(field, ($event.target as HTMLSelectElement).value as ViewField['aggregate'])"><option v-for="aggregate in AGGREGATES" :key="aggregate.value" :value="aggregate.value">{{ aggregate.label }}</option></select><ChevronDown :size="14" aria-hidden="true" class="sqlite-select-chevron" /></span>
                      <input v-model="field.alias" :aria-label="`输出名称 ${field.column}`" class="w-36 rounded border border-line bg-surface px-2 py-1 font-mono text-[0.7188rem] text-ink" />
                    </div>
                  </div>
                </details>
              </section>

              <section v-if="draft.table" class="space-y-2 rounded-xl border border-line bg-bg/30 p-3">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <h4 class="text-[0.8125rem] font-semibold text-ink">筛选与排序（可选）</h4>
                  <div class="flex gap-2"><button type="button" class="rounded border border-line bg-surface px-2 py-1 text-[0.7188rem] text-ink-2" @click="addCondition">+ 筛选条件</button><button type="button" class="rounded border border-line bg-surface px-2 py-1 text-[0.7188rem] text-ink-2" @click="addSort">+ 排序字段</button></div>
                </div>
                <span v-if="draft.conditions.length > 1" class="relative inline-flex min-w-0 max-w-full items-center"><select v-model="draft.conditionMode" aria-label="筛选条件组合" class="sqlite-select w-full"><option value="AND">满足全部条件</option><option value="OR">满足任一条件</option></select><ChevronDown :size="14" aria-hidden="true" class="sqlite-select-chevron" /></span>
                <div v-for="(condition, idx) in draft.conditions" :key="idx" class="flex flex-wrap items-center gap-2">
                  <span class="relative inline-flex min-w-0 max-w-full items-center flex-1"><select :value="JSON.stringify([condition.source, condition.column])" :aria-label="`筛选字段 ${idx + 1}`" class="sqlite-select w-full" @change="changeConditionField(condition, ($event.target as HTMLSelectElement).value)"><option v-for="field in availableFields" :key="field.key" :value="field.key">{{ field.label }}</option></select><ChevronDown :size="14" aria-hidden="true" class="sqlite-select-chevron" /></span>
                  <span class="relative inline-flex min-w-0 max-w-full items-center"><select v-model="condition.op" :aria-label="`筛选方式 ${idx + 1}`" class="sqlite-select w-full"><option v-for="op in FILTER_OPS" :key="op.value" :value="op.value">{{ op.label }}</option></select><ChevronDown :size="14" aria-hidden="true" class="sqlite-select-chevron" /></span>
                  <template v-if="condition.op !== 'isNull' && condition.op !== 'notNull'">
                    <input v-model="condition.value" :aria-label="`筛选值 ${idx + 1}`" placeholder="填写值" class="min-w-20 flex-1 rounded border border-line bg-surface px-2 py-1 font-mono text-[0.7188rem] text-ink" />
                    <span v-if="condition.op !== 'contains' && condition.op !== 'startsWith'" class="relative inline-flex min-w-0 max-w-full items-center"><select v-model="condition.valueType" :aria-label="`筛选值类型 ${idx + 1}`" class="sqlite-select w-full"><option value="text">文本</option><option value="number">数字</option></select><ChevronDown :size="14" aria-hidden="true" class="sqlite-select-chevron" /></span>
                  </template>
                  <button type="button" aria-label="移除筛选条件" class="p-1 text-ink-3 hover:text-danger" @click="draft.conditions.splice(idx, 1)"><X :size="13" /></button>
                </div>
                <div v-for="(sort, idx) in draft.sort" :key="idx" class="flex items-center gap-2">
                  <span class="relative inline-flex min-w-0 max-w-full items-center flex-1"><select :value="JSON.stringify([sort.source, sort.column])" :aria-label="`排序字段 ${idx + 1}`" class="sqlite-select w-full" @change="setReference(sort, ($event.target as HTMLSelectElement).value)"><option v-for="field in sortableFields" :key="field.key" :value="field.key">{{ field.label }}</option></select><ChevronDown :size="14" aria-hidden="true" class="sqlite-select-chevron" /></span>
                  <span class="relative inline-flex min-w-0 max-w-full items-center"><select v-model="sort.direction" :aria-label="`排序方向 ${idx + 1}`" class="sqlite-select w-full"><option value="ASC">升序</option><option value="DESC">降序</option></select><ChevronDown :size="14" aria-hidden="true" class="sqlite-select-chevron" /></span>
                  <button type="button" aria-label="移除排序字段" class="p-1 text-ink-3 hover:text-danger" @click="draft.sort.splice(idx, 1)"><X :size="13" /></button>
                </div>
                <label class="flex items-center gap-2 text-[0.7188rem] text-ink-2">行数上限<span class="relative inline-flex min-w-0 max-w-full items-center"><select v-model="draft.limit" aria-label="视图行数上限" class="sqlite-select w-full"><option :value="null">不限制（全部匹配记录）</option><option :value="100">100 行</option><option :value="1000">1000 行</option><option :value="10000">10000 行</option><option v-if="draft.limit && ![100, 1000, 10000].includes(draft.limit)" :value="draft.limit">{{ draft.limit }} 行</option></select><ChevronDown :size="14" aria-hidden="true" class="sqlite-select-chevron" /></span></label>
              </section>
            </template>

            <div v-else>
              <label class="mb-1.5 block text-[0.7188rem] font-medium text-ink-2">视图查询定义 (SELECT / WITH)</label>
              <div class="h-44 overflow-hidden rounded-xl border border-line bg-bg/50"><CodeEditor v-model="selectSql" lang="sql" line-numbers fold /></div>
            </div>

            <section class="overflow-hidden rounded-xl border border-line bg-bg/30">
              <div class="flex items-center justify-between gap-2 border-b border-line bg-surface-2/40 px-3 py-2">
                <span class="text-[0.75rem] font-medium text-ink-2">结果预览{{ preview ? ` · ${preview.rows.length} 行` : '' }}</span>
                <button type="button" class="inline-flex items-center gap-1 rounded-lg border border-blue/30 bg-blue-soft px-2.5 py-1 text-[0.7188rem] text-blue disabled:opacity-40" :disabled="Boolean(validationError) || previewBusy || busy" @click="emit('preview', currentQuery)"><Loader2 v-if="previewBusy" :size="12" class="animate-spin" /><Eye v-else :size="12" />预览前 10 行</button>
              </div>
              <p v-if="previewError" class="px-3 py-2 text-[0.75rem] text-danger">{{ previewError }}</p>
              <div v-else-if="preview" class="max-h-44 overflow-auto">
                <table class="w-full border-collapse whitespace-nowrap text-left font-mono text-[0.7188rem]"><thead class="border-b border-line bg-surface-2/40 text-ink-2"><tr><th v-for="(column, idx) in preview.columns" :key="idx" class="px-3 py-2">{{ column }}</th></tr></thead><tbody class="divide-y divide-line text-ink"><tr v-for="(row, idx) in preview.rows" :key="idx"><td v-for="(value, col) in row" :key="col" class="max-w-48 truncate px-3 py-1.5">{{ previewText(value) }}</td></tr><tr v-if="!preview.rows.length"><td :colspan="preview.columns.length" class="px-3 py-4 text-center text-ink-3">没有匹配的记录，仍可创建视图。</td></tr></tbody></table>
              </div>
              <p v-else class="px-3 py-3 text-[0.7188rem] text-ink-3">先预览字段和数据，确认后再创建；预览不会修改数据库。</p>
            </section>

            <!-- Live DDL Preview -->
            <details class="overflow-hidden rounded-xl border border-line bg-bg/50">
              <summary class="flex cursor-pointer items-center justify-between border-b border-line bg-surface-2/40 px-3 py-1.5">
                <span class="font-mono text-[0.6875rem] font-semibold text-ink-2">自动生成的 SQL（可展开查看）</span>
                <button
                  type="button"
                  class="inline-flex items-center gap-1 text-[0.6875rem] text-ink-2 hover:text-ink"
                  @click.stop.prevent="copy(generatedSql, '已复制建视图 SQL')"
                >
                  <Copy :size="11" />
                  复制
                </button>
              </summary>
              <pre class="max-h-32 overflow-auto p-3 font-mono text-[0.75rem] leading-relaxed text-ink">{{ generatedSql }}</pre>
            </details>

            <div
              v-if="validationError"
              class="flex items-center gap-2 rounded-xl border border-danger/30 bg-danger-soft px-3.5 py-2 text-[0.7813rem] text-danger"
            >
              <AlertCircle :size="14" class="shrink-0" />
              <span>{{ validationError }}</span>
            </div>
          </div>

          <!-- Footer -->
          <div class="flex shrink-0 items-center justify-end gap-2 border-t border-line bg-surface px-5 py-3">
            <button
              type="button"
              class="rounded-lg border border-line bg-surface px-3.5 py-1.5 text-[0.7813rem] text-ink-2 hover:bg-surface-2 hover:text-ink"
              @click="emit('close')"
            >
              取消
            </button>
            <button
              type="button"
              class="inline-flex items-center gap-1.5 rounded-lg bg-accent-fill px-4 py-1.5 text-[0.7813rem] font-semibold text-white shadow-sm hover:brightness-110 disabled:opacity-45"
              :disabled="Boolean(validationError) || busy"
              @click="handleCreate"
            >
              <Plus :size="14" />
              {{ initialName ? '保存重建视图' : '立即创建视图' }}
            </button>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>
