<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { AlertCircle, ArrowDown, ArrowUp, ChevronDown, Copy, Plus, X, Zap } from 'lucide-vue-next'
import type { TableSchema } from './types'
import { quoteSqlIdent } from './exporters'
import { useCopy } from '@/core/composables/useCopy'

const props = defineProps<{
  open: boolean
  tables: TableSchema[]
  existingIndexNames: string[]
  existingObjectNames: string[]
  defaultTable?: string
  busy?: boolean
}>()

const emit = defineEmits<{
  close: []
  create: [payload: { tableName: string; indexName: string; sql: string }]
}>()

const { copy } = useCopy()

interface SelectedCol {
  name: string
  dir: 'ASC' | 'DESC'
}

const targetTable = ref('')
const indexName = ref('')
const indexNameEdited = ref(false)
const unique = ref(false)
const ifNotExists = ref(true)
const whereClause = ref('')
const selectedCols = ref<SelectedCol[]>([])

const activeTableSchema = computed(() => props.tables.find((t) => t.name === targetTable.value) ?? null)

function buildSuggestedName(table: string, cols: SelectedCol[]): string {
  const base = cols.length > 0 ? `idx_${table}_${cols.map((c) => c.name).join('_')}` : `idx_${table}_col`
  const sanitized = base.replace(/[^a-zA-Z0-9_]/g, '_')
  const taken = new Set([...props.existingIndexNames, ...props.existingObjectNames].map((n) => n.toLowerCase()))
  if (!taken.has(sanitized.toLowerCase())) return sanitized
  let i = 2
  while (taken.has(`${sanitized}_${i}`.toLowerCase())) i++
  return `${sanitized}_${i}`
}

watch(
  () => props.open,
  (open) => {
    if (!open) return
    const firstTbl =
      (props.defaultTable && props.tables.some((t) => t.name === props.defaultTable) ? props.defaultTable : '') ||
      props.tables[0]?.name ||
      ''
    targetTable.value = firstTbl
    unique.value = false
    ifNotExists.value = true
    whereClause.value = ''
    indexNameEdited.value = false
    const schema = props.tables.find((t) => t.name === firstTbl)
    const initialCol = schema?.columns.find((c) => c.pk === 0)?.name ?? schema?.columns[0]?.name
    selectedCols.value = initialCol ? [{ name: initialCol, dir: 'ASC' }] : []
    indexName.value = firstTbl ? buildSuggestedName(firstTbl, selectedCols.value) : 'idx_new'
  },
  { immediate: true },
)

watch([targetTable, selectedCols], () => {
  if (!indexNameEdited.value && targetTable.value) {
    indexName.value = buildSuggestedName(targetTable.value, selectedCols.value)
  }
}, { deep: true })

function onTableChange() {
  indexNameEdited.value = false
  const schema = activeTableSchema.value
  const initialCol = schema?.columns.find((c) => c.pk === 0)?.name ?? schema?.columns[0]?.name
  selectedCols.value = initialCol ? [{ name: initialCol, dir: 'ASC' }] : []
}

function isColSelected(colName: string): boolean {
  return selectedCols.value.some((c) => c.name === colName)
}

function toggleCol(colName: string) {
  if (isColSelected(colName)) {
    selectedCols.value = selectedCols.value.filter((c) => c.name !== colName)
  } else {
    selectedCols.value.push({ name: colName, dir: 'ASC' })
  }
}

function moveCol(idx: number, delta: -1 | 1) {
  const target = idx + delta
  if (target < 0 || target >= selectedCols.value.length) return
  const copyList = [...selectedCols.value]
  const [item] = copyList.splice(idx, 1)
  copyList.splice(target, 0, item!)
  selectedCols.value = copyList
}

const validationError = computed<string | null>(() => {
  if (!targetTable.value) return '请选择目标表。'
  const idx = indexName.value.trim()
  if (!idx) return '请输入索引名称。'
  if (/^sqlite_/i.test(idx)) return '索引名不能以 sqlite_ 开头。'
  if ([...props.existingIndexNames, ...props.existingObjectNames].some((n) => n.toLowerCase() === idx.toLowerCase())) {
    return `对象 "${idx}" 已存在，请更换名称。`
  }
  if (selectedCols.value.length === 0) return '至少选择 1 个索引列。'
  return null
})

const generatedSql = computed(() => {
  const tbl = targetTable.value || 'table_name'
  const idx = indexName.value.trim() || 'idx_name'
  const cols =
    selectedCols.value.length > 0
      ? selectedCols.value.map((c) => `${quoteSqlIdent(c.name)} ${c.dir}`).join(', ')
      : '"id" ASC'
  const uniqueSql = unique.value ? 'UNIQUE ' : ''
  const existsSql = ifNotExists.value ? 'IF NOT EXISTS ' : ''
  const where = whereClause.value.trim()
  const whereSql = where ? `\nWHERE ${where.replace(/^WHERE\s+/i, '')}` : ''
  return `CREATE ${uniqueSql}INDEX ${existsSql}${quoteSqlIdent(idx)}\nON ${quoteSqlIdent(tbl)} (${cols})${whereSql};`
})

function handleCreate() {
  if (validationError.value || props.busy) return
  emit('create', {
    tableName: targetTable.value,
    indexName: indexName.value.trim(),
    sql: generatedSql.value,
  })
}
</script>

<template>
  <Teleport to="body">
    <Transition name="fade-in">
      <div
        v-if="open"
        class="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4 backdrop-blur-[1.5px]"
        @click.self="emit('close')"
      >
        <div
          class="flex max-h-[86vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl"
          role="dialog"
          aria-label="可视化新建索引"
        >
          <!-- Header -->
          <div class="flex shrink-0 items-center justify-between gap-3 border-b border-line bg-surface-2/50 px-5 py-3.5">
            <div class="flex items-center gap-2.5">
              <span class="flex h-8 w-8 items-center justify-center rounded-xl bg-teal-soft text-teal">
                <Zap :size="16" />
              </span>
              <div>
                <h3 class="font-display text-[0.9375rem] font-semibold text-ink">可视化新建索引</h3>
                <p class="text-[0.7188rem] text-ink-3">支持复合索引顺序调整、升降序、UNIQUE 与部分索引 WHERE 条件</p>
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
            <div class="grid gap-3 sm:grid-cols-2">
              <div>
                <label class="mb-1 block text-[0.7188rem] font-medium text-ink-2">目标数据表</label>
                <div class="relative inline-flex w-full items-center">
                  <select
                    v-model="targetTable"
                    class="sqlite-select w-full"
                    @change="onTableChange"
                  >
                    <option v-for="t in tables" :key="t.name" :value="t.name">{{ t.name }}</option>
                  </select>
                  <ChevronDown :size="14" aria-hidden="true" class="sqlite-select-chevron" />
                </div>
              </div>

              <div>
                <label class="mb-1 block text-[0.7188rem] font-medium text-ink-2">索引名称</label>
                <input
                  v-model="indexName"
                  type="text"
                  class="w-full rounded-lg border border-line bg-surface px-3 py-1.5 font-mono text-[0.8125rem] text-ink focus:border-accent focus:outline-none"
                  @input="indexNameEdited = true"
                />
              </div>
            </div>

            <div class="flex flex-wrap items-center gap-4 text-[0.75rem] text-ink-2">
              <label class="inline-flex cursor-pointer items-center gap-1.5">
                <input v-model="unique" type="checkbox" class="accent-accent" />
                <span class="font-mono">UNIQUE (唯一索引)</span>
              </label>
              <label class="inline-flex cursor-pointer items-center gap-1.5">
                <input v-model="ifNotExists" type="checkbox" class="accent-accent" />
                <span class="font-mono">IF NOT EXISTS</span>
              </label>
            </div>

            <!-- Column Picker -->
            <div class="space-y-2">
              <p class="text-[0.75rem] font-medium text-ink-2">选择索引列（点击勾选，可调整复合索引顺序与方向）</p>
              <div class="flex flex-wrap gap-1.5">
                <button
                  v-for="col in activeTableSchema?.columns ?? []"
                  :key="col.name"
                  type="button"
                  class="rounded-lg border px-2.5 py-1 font-mono text-[0.75rem] transition-colors"
                  :class="
                    isColSelected(col.name)
                      ? 'border-teal/45 bg-teal-soft font-semibold text-teal'
                      : 'border-line bg-surface-2/60 text-ink-2 hover:border-accent/40 hover:text-ink'
                  "
                  @click="toggleCol(col.name)"
                >
                  {{ col.name }}
                  <span class="ml-1 text-[0.625rem] opacity-70">{{ col.type || 'ANY' }}</span>
                </button>
              </div>

              <div v-if="selectedCols.length > 0" class="space-y-1.5 rounded-xl border border-line bg-bg/50 p-2.5">
                <div
                  v-for="(col, idx) in selectedCols"
                  :key="col.name"
                  class="flex items-center justify-between gap-2 rounded-lg border border-line bg-surface px-3 py-1.5"
                >
                  <div class="flex items-center gap-2 font-mono text-[0.7813rem]">
                    <span class="text-ink-3">#{{ idx + 1 }}</span>
                    <span class="font-semibold text-ink">{{ col.name }}</span>
                  </div>
                  <div class="flex items-center gap-1.5">
                    <button
                      type="button"
                      class="rounded-md border border-line bg-surface-2 px-2 py-0.5 font-mono text-[0.6875rem] font-semibold text-accent-ink"
                      @click="col.dir = col.dir === 'ASC' ? 'DESC' : 'ASC'"
                    >
                      {{ col.dir }}
                    </button>
                    <button
                      type="button"
                      class="rounded p-1 text-ink-3 hover:text-ink disabled:opacity-30"
                      :disabled="idx === 0"
                      @click="moveCol(idx, -1)"
                    >
                      <ArrowUp :size="12" />
                    </button>
                    <button
                      type="button"
                      class="rounded p-1 text-ink-3 hover:text-ink disabled:opacity-30"
                      :disabled="idx === selectedCols.length - 1"
                      @click="moveCol(idx, 1)"
                    >
                      <ArrowDown :size="12" />
                    </button>
                    <button
                      type="button"
                      class="rounded p-1 text-ink-3 hover:text-danger"
                      @click="toggleCol(col.name)"
                    >
                      <X :size="12" />
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <!-- Partial Index WHERE -->
            <div>
              <label class="mb-1 block text-[0.7188rem] font-medium text-ink-2">
                部分索引条件 WHERE（可选，例如：<code class="font-mono">status = 'paid'</code>）
              </label>
              <input
                v-model="whereClause"
                type="text"
                placeholder="留空则创建全表索引…"
                class="w-full rounded-lg border border-line bg-surface px-3 py-1.5 font-mono text-[0.7813rem] text-ink placeholder:text-ink-3 focus:border-accent focus:outline-none"
              />
            </div>

            <!-- Live SQL Preview -->
            <div class="overflow-hidden rounded-xl border border-line bg-bg/50">
              <div class="flex items-center justify-between border-b border-line bg-surface-2/40 px-3 py-1.5">
                <span class="font-mono text-[0.6875rem] font-semibold text-ink-2">DDL 预览</span>
                <button
                  type="button"
                  class="inline-flex items-center gap-1 text-[0.6875rem] text-ink-2 hover:text-ink"
                  @click="copy(generatedSql, '已复制建索引 SQL')"
                >
                  <Copy :size="11" />
                  复制
                </button>
              </div>
              <pre class="overflow-x-auto p-3 font-mono text-[0.75rem] leading-relaxed text-ink">{{ generatedSql }}</pre>
            </div>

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
              立即创建索引
            </button>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>
