<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import {
  Check,
  Clock,
  Copy,
  CopyPlus,
  Download,
  FileCode2,
  KeyRound,
  Link2,
  Save,
  Trash2,
  Upload,
  X,
} from 'lucide-vue-next'
import type { ColumnInfo, RowMutationField, SqlScalar, TableSchema } from './types'
import {
  detectBlobImageMime,
  formatBytes,
  formatHexDump,
  isBlob,
  tryFormatEpochHint,
  tryFormatJsonString,
} from './exporters'
import { useCopy } from '@/core/composables/useCopy'

const props = defineProps<{
  open: boolean
  mode: 'edit' | 'create' | 'readonly'
  tableName: string
  tableSchema?: TableSchema | null
  columns: string[]
  values: SqlScalar[]
  rowid: number | null
  busy?: boolean
}>()

const emit = defineEmits<{
  close: []
  save: [fields: RowMutationField[]]
  create: [fields: RowMutationField[]]
  duplicate: [fields: RowMutationField[]]
  delete: [rowid: number]
}>()

const { copy } = useCopy()

interface DraftField {
  column: string
  meta?: ColumnInfo
  isNull: boolean
  isBlob: boolean
  text: string
  numberHint: boolean
  blob: Uint8Array | null
  blobUrl: string | null
  blobMime: string | null
  touched: boolean
}

const drafts = ref<DraftField[]>([])
const confirmDelete = ref(false)
const activeJsonPreview = ref<Record<string, boolean>>({})

function revokeBlobUrls(list: DraftField[]) {
  for (const d of list) {
    if (d.blobUrl) URL.revokeObjectURL(d.blobUrl)
  }
}

function rebuildDrafts() {
  revokeBlobUrls(drafts.value)
  confirmDelete.value = false
  activeJsonPreview.value = {}

  const colMap = new Map<string, ColumnInfo>((props.tableSchema?.columns ?? []).map((c) => [c.name, c]))

  drafts.value = props.columns.map((colName, idx) => {
    const meta = colMap.get(colName)
    if (props.mode === 'create') {
      const isAutoPk = Boolean(meta && meta.pk > 0 && /int/i.test(meta.type))
      const hasDefault = meta?.dfltValue != null
      const defaultNull = isAutoPk || !meta?.notnull || hasDefault
      return {
        column: colName,
        meta,
        isNull: defaultNull,
        isBlob: false,
        text: '',
        numberHint: Boolean(meta && /int|real|floa|doub|num|dec/i.test(meta.type)),
        blob: null,
        blobUrl: null,
        blobMime: null,
        touched: false,
      }
    }

    const raw = props.values[idx] ?? null
    if (isBlob(raw)) {
      const mime = detectBlobImageMime(raw)
      const safeBytes = new Uint8Array(raw.byteLength)
      safeBytes.set(raw)
      const url = mime ? URL.createObjectURL(new Blob([safeBytes.buffer], { type: mime })) : null
      return {
        column: colName,
        meta,
        isNull: false,
        isBlob: true,
        text: '',
        numberHint: false,
        blob: raw,
        blobUrl: url,
        blobMime: mime,
        touched: false,
      }
    }

    return {
      column: colName,
      meta,
      isNull: raw === null,
      isBlob: false,
      text: raw === null ? '' : String(raw),
      numberHint: typeof raw === 'number' || Boolean(meta && /int|real|floa|doub|num|dec/i.test(meta.type)),
      blob: null,
      blobUrl: null,
      blobMime: null,
      touched: false,
    }
  })
}

watch(
  () => [props.open, props.mode, props.tableName, props.rowid, props.values] as const,
  ([open]) => {
    if (open) rebuildDrafts()
    else revokeBlobUrls(drafts.value)
  },
  { immediate: true },
)

onBeforeUnmount(() => revokeBlobUrls(drafts.value))

const canEdit = computed(() => props.mode === 'create' || (props.mode === 'edit' && props.rowid !== null))

function coerceDraftValue(d: DraftField): SqlScalar {
  if (d.isNull) return null
  if (d.isBlob && d.blob) return d.blob
  if (d.numberHint && d.text.trim() !== '') {
    const n = Number(d.text)
    if (Number.isFinite(n) && String(n) === d.text.trim()) return n
    // Preserve integers/decimals cleanly when user typed standard numeric literal
    if (/^-?\d+(\.\d+)?$/.test(d.text.trim()) && Number.isFinite(n)) return n
  }
  return d.text
}

function buildPayload(onlyTouchedForCreate = false): RowMutationField[] {
  const list = onlyTouchedForCreate
    ? drafts.value.filter((d) => d.touched || (d.meta?.notnull && d.meta.dfltValue == null))
    : drafts.value
  return list.map((d) => ({
    column: d.column,
    value: coerceDraftValue(d),
  }))
}

function handleSave() {
  if (!canEdit.value) return
  if (props.mode === 'create') {
    emit('create', buildPayload(true))
  } else {
    emit('save', buildPayload(false))
  }
}

function handleDuplicate() {
  const colMap = new Map<string, ColumnInfo>((props.tableSchema?.columns ?? []).map((c) => [c.name, c]))
  const fields: RowMutationField[] = []
  for (const d of drafts.value) {
    const meta = colMap.get(d.column)
    // Skip single integer autoincrement PK when duplicating
    if (meta && meta.pk === 1 && /int/i.test(meta.type)) continue
    fields.push({ column: d.column, value: coerceDraftValue(d) })
  }
  emit('duplicate', fields)
}

function toggleNull(d: DraftField) {
  if (!canEdit.value) return
  d.isNull = !d.isNull
  d.touched = true
  if (!d.isNull && d.isBlob && !d.blob) {
    d.isBlob = false
  }
}

function onTextInput(d: DraftField, val: string) {
  d.text = val
  d.isNull = false
  d.isBlob = false
  d.touched = true
}

function formatJsonField(d: DraftField) {
  const formatted = tryFormatJsonString(d.text)
  if (formatted) {
    d.text = formatted
    d.touched = true
  }
}

async function onUploadBlob(d: DraftField, ev: Event) {
  const input = ev.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  const buf = new Uint8Array(await file.arrayBuffer())
  if (d.blobUrl) URL.revokeObjectURL(d.blobUrl)
  const mime = detectBlobImageMime(buf)
  const safeBytes = new Uint8Array(buf.byteLength)
  safeBytes.set(buf)
  d.blob = buf
  d.blobMime = mime
  d.blobUrl = mime ? URL.createObjectURL(new Blob([safeBytes.buffer], { type: mime })) : null
  d.isBlob = true
  d.isNull = false
  d.touched = true
}

function downloadBlob(d: DraftField) {
  if (!d.blob) return
  const copyBytes = new Uint8Array(d.blob.byteLength)
  copyBytes.set(d.blob)
  const blob = new Blob([copyBytes.buffer], { type: d.blobMime || 'application/octet-stream' })
  const url = URL.createObjectURL(blob)
  const ext = d.blobMime ? d.blobMime.split('/')[1] : 'bin'
  const a = document.createElement('a')
  a.href = url
  a.download = `${props.tableName}-${d.column}.${ext}`
  a.click()
  URL.revokeObjectURL(url)
}

function copyWholeRowJson() {
  const obj: Record<string, unknown> = {}
  for (const d of drafts.value) {
    if (d.isNull) obj[d.column] = null
    else if (d.isBlob && d.blob) obj[d.column] = `[BLOB ${d.blob.byteLength} bytes]`
    else {
      const val = coerceDraftValue(d)
      if (typeof val === 'string') {
        const trimmed = val.trim()
        if ((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
          try {
            obj[d.column] = JSON.parse(trimmed)
            continue
          } catch {
            // keep string
          }
        }
      }
      obj[d.column] = val
    }
  }
  copy(JSON.stringify(obj, null, 2), '已复制整行 JSON')
}

function fkTarget(colName: string): string | null {
  const fk = props.tableSchema?.foreignKeys.find((f) => f.from === colName)
  return fk ? `${fk.table}.${fk.to}` : null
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
          class="flex h-full w-full max-w-[520px] flex-col border-l border-line bg-surface shadow-2xl"
          role="dialog"
          :aria-label="mode === 'create' ? '新增数据行' : '行详情与编辑'"
        >
          <!-- Top Bar -->
          <div class="flex shrink-0 items-center justify-between gap-3 border-b border-line px-5 py-3.5">
            <div class="min-w-0 flex-1">
              <div class="flex items-center gap-2">
                <h2 class="truncate font-display text-[1rem] font-semibold text-ink">
                  {{ mode === 'create' ? `新增行 · ${tableName}` : mode === 'readonly' ? '结果行详情' : `行详情 · ${tableName}` }}
                </h2>
                <span
                  v-if="rowid !== null && mode !== 'create'"
                  class="rounded-md bg-surface-2 px-2 py-0.5 font-mono text-[0.6875rem] text-ink-2"
                >
                  rowid #{{ rowid }}
                </span>
              </div>
              <p class="mt-0.5 text-[0.75rem] text-ink-3">
                {{
                  mode === 'create'
                    ? '未修改的带默认值或可空字段将自动沿用数据库默认规则'
                    : canEdit
                      ? '支持字段编辑、JSON 格式化、BLOB 预览/替换与安全保存'
                      : '只读结果集视图（支持 JSON/时间戳/二进制预览与复制）'
                }}
              </p>
            </div>
            <div class="flex shrink-0 items-center gap-1">
              <button
                type="button"
                class="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[0.75rem] text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink"
                title="复制整行 JSON"
                @click="copyWholeRowJson"
              >
                <Copy :size="14" />
                <span>JSON</span>
              </button>
              <button
                type="button"
                class="rounded-lg p-1.5 text-ink-3 transition-colors hover:bg-surface-2 hover:text-ink"
                title="关闭 (Esc)"
                @click="emit('close')"
              >
                <X :size="17" />
              </button>
            </div>
          </div>

          <!-- Fields List -->
          <div class="min-h-0 flex-1 space-y-3.5 overflow-y-auto px-5 py-4">
            <div
              v-for="d in drafts"
              :key="d.column"
              class="rounded-xl border border-line bg-bg/50 p-3 transition-colors focus-within:border-accent/50"
            >
              <!-- Field Header -->
              <div class="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div class="flex min-w-0 items-center gap-1.5">
                  <span class="truncate font-mono text-[0.8125rem] font-semibold text-ink">{{ d.column }}</span>
                  <span v-if="d.meta?.pk" class="inline-flex items-center gap-0.5 rounded bg-amber-soft px-1.5 py-0.5 font-mono text-[0.625rem] font-semibold text-amber">
                    <KeyRound :size="10" />
                    PK
                  </span>
                  <span
                    v-if="fkTarget(d.column)"
                    class="inline-flex items-center gap-0.5 rounded bg-blue-soft px-1.5 py-0.5 font-mono text-[0.625rem] text-blue"
                    :title="`外键指向 ${fkTarget(d.column)}`"
                  >
                    <Link2 :size="10" />
                    {{ fkTarget(d.column) }}
                  </span>
                  <span v-if="d.meta?.type" class="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[0.625rem] text-ink-3">
                    {{ d.meta.type }}
                  </span>
                  <span v-if="d.meta?.notnull" class="font-mono text-[0.625rem] text-rose">NOT NULL</span>
                </div>

                <div class="flex items-center gap-1.5">
                  <button
                    v-if="!d.isNull && !d.isBlob && tryFormatJsonString(d.text)"
                    type="button"
                    class="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-1.5 py-0.5 font-mono text-[0.625rem] text-teal hover:border-teal/40"
                    title="格式化 JSON"
                    @click="canEdit ? formatJsonField(d) : (activeJsonPreview[d.column] = !activeJsonPreview[d.column])"
                  >
                    <FileCode2 :size="11" />
                    JSON
                  </button>

                  <label
                    v-if="canEdit"
                    class="inline-flex cursor-pointer items-center gap-1 rounded-md border border-line bg-surface px-1.5 py-0.5 font-mono text-[0.625rem] text-ink-2 transition-colors hover:border-accent/40 hover:text-accent-ink"
                    title="上传文件作为 BLOB"
                  >
                    <Upload :size="11" />
                    BLOB
                    <input type="file" class="hidden" @change="onUploadBlob(d, $event)" />
                  </label>

                  <button
                    v-if="canEdit"
                    type="button"
                    class="rounded-md border px-1.5 py-0.5 font-mono text-[0.625rem] transition-colors"
                    :class="
                      d.isNull
                        ? 'border-violet/40 bg-violet-soft font-semibold text-violet'
                        : 'border-line bg-surface text-ink-3 hover:text-ink'
                    "
                    @click="toggleNull(d)"
                  >
                    NULL
                  </button>

                  <button
                    v-if="!d.isNull && !d.isBlob && d.text"
                    type="button"
                    class="rounded-md p-1 text-ink-3 transition-colors hover:bg-surface-2 hover:text-ink"
                    title="复制字段值"
                    @click="copy(d.text, `已复制 ${d.column}`)"
                  >
                    <Copy :size="12" />
                  </button>
                </div>
              </div>

              <!-- Field Value Body -->
              <div
                v-if="d.isNull"
                class="flex items-center justify-between rounded-lg border border-dashed border-line-2 bg-surface/60 px-3 py-2 font-mono text-[0.75rem] italic text-ink-3"
              >
                <span>
                  {{
                    mode === 'create' && d.meta?.pk && /int/i.test(d.meta.type)
                      ? 'NULL（将自动自增分配）'
                      : mode === 'create' && d.meta?.dfltValue != null
                        ? `默认 (${d.meta.dfltValue})`
                        : 'NULL'
                  }}
                </span>
                <button
                  v-if="canEdit"
                  type="button"
                  class="text-[0.6875rem] not-italic text-accent-ink hover:underline"
                  @click="toggleNull(d)"
                >
                  改为输入值
                </button>
              </div>

              <!-- BLOB viewer -->
              <div v-else-if="d.isBlob && d.blob" class="space-y-2.5">
                <div class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface px-3 py-2">
                  <div class="flex items-center gap-2 font-mono text-[0.75rem] text-ink-2">
                    <span class="rounded bg-blue-soft px-1.5 py-0.5 text-[0.6875rem] font-semibold text-blue">BLOB</span>
                    <span>{{ formatBytes(d.blob.byteLength) }}</span>
                    <span v-if="d.blobMime" class="text-teal">· {{ d.blobMime }}</span>
                  </div>
                  <button
                    type="button"
                    class="inline-flex items-center gap-1 rounded-md border border-line bg-surface-2 px-2 py-1 text-[0.6875rem] font-medium text-ink transition-colors hover:border-accent/40 hover:text-accent-ink"
                    @click="downloadBlob(d)"
                  >
                    <Download :size="12" />
                    下载二进制
                  </button>
                </div>

                <div
                  v-if="d.blobUrl"
                  class="flex items-center justify-center rounded-lg border border-line bg-surface-2/50 p-4"
                >
                  <img
                    :src="d.blobUrl"
                    :alt="d.column"
                    class="min-h-16 min-w-16 max-h-40 rounded border border-line/60 bg-surface object-contain"
                    style="image-rendering: pixelated"
                  />
                </div>

                <pre class="max-h-44 overflow-auto rounded-lg border border-line bg-surface p-2.5 font-mono text-[0.6875rem] leading-relaxed text-ink-2">{{ formatHexDump(d.blob, 1024, 8) }}</pre>
              </div>

              <!-- Text / Number / JSON editor -->
              <div v-else class="space-y-1.5">
                <textarea
                  :value="d.text"
                  :readonly="!canEdit"
                  :rows="d.text.includes('\n') || d.text.length > 90 ? 4 : 1"
                  class="w-full resize-y rounded-lg border border-line bg-surface px-3 py-2 font-mono text-[0.8125rem] leading-relaxed text-ink transition-colors focus:border-accent focus:outline-none read-only:bg-surface/70"
                  :placeholder="canEdit ? '输入字段值…' : ''"
                  @input="onTextInput(d, ($event.target as HTMLTextAreaElement).value)"
                />

                <!-- Timestamp human hint -->
                <div
                  v-if="d.numberHint && d.text.trim() && tryFormatEpochHint(Number(d.text.trim()))"
                  class="flex items-center gap-1.5 px-1 font-mono text-[0.6875rem] text-teal"
                >
                  <Clock :size="11" />
                  <span>时间戳解读：{{ tryFormatEpochHint(Number(d.text.trim())) }}</span>
                </div>

                <!-- Read-only pretty JSON toggle -->
                <pre
                  v-if="!canEdit && activeJsonPreview[d.column] && tryFormatJsonString(d.text)"
                  class="max-h-56 overflow-auto rounded-lg border border-teal/25 bg-teal-soft/30 p-2.5 font-mono text-[0.75rem] leading-relaxed text-ink"
                >{{ tryFormatJsonString(d.text) }}</pre>
              </div>
            </div>
          </div>

          <!-- Footer Actions -->
          <div class="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-line bg-surface px-5 py-3.5">
            <div v-if="mode === 'edit' && rowid !== null" class="flex items-center gap-2">
              <button
                v-if="!confirmDelete"
                type="button"
                class="inline-flex items-center gap-1.5 rounded-lg border border-danger/30 bg-danger-soft px-3 py-1.5 text-[0.7813rem] font-medium text-danger transition-colors hover:bg-danger/15"
                :disabled="busy"
                @click="confirmDelete = true"
              >
                <Trash2 :size="14" />
                删除行
              </button>
              <button
                v-else
                type="button"
                class="inline-flex items-center gap-1.5 rounded-lg bg-danger px-3 py-1.5 text-[0.7813rem] font-semibold text-white transition-opacity hover:opacity-90"
                :disabled="busy"
                @click="emit('delete', rowid)"
              >
                <Check :size="14" />
                确认删除 #{{ rowid }}
              </button>

              <button
                type="button"
                class="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface-2 px-3 py-1.5 text-[0.7813rem] font-medium text-ink-2 transition-colors hover:border-accent/40 hover:text-ink"
                :disabled="busy"
                title="以当前字段复制并插入新行"
                @click="handleDuplicate"
              >
                <CopyPlus :size="14" />
                克隆新行
              </button>
            </div>
            <div v-else />

            <div class="flex items-center gap-2">
              <button
                type="button"
                class="rounded-lg border border-line bg-surface px-3.5 py-1.5 text-[0.7813rem] font-medium text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink"
                @click="emit('close')"
              >
                {{ canEdit ? '取消' : '关闭' }}
              </button>
              <button
                v-if="canEdit"
                type="button"
                class="inline-flex items-center gap-1.5 rounded-lg bg-accent-fill px-4 py-1.5 text-[0.7813rem] font-semibold text-white shadow-sm transition-all hover:brightness-110 disabled:opacity-50"
                :disabled="busy"
                @click="handleSave"
              >
                <Save :size="14" />
                {{ mode === 'create' ? '确认插入' : '保存修改' }}
              </button>
            </div>
          </div>
        </aside>
      </div>
    </Transition>
  </Teleport>
</template>
