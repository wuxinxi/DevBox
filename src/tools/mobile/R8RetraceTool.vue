<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  Check,
  Copy,
  FileSearch,
  Layers,
  Loader2,
  Pencil,
  Search,
  Shield,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-vue-next'
import ToolShell from '@/components/tool-kit/ToolShell.vue'
import SegmentedControl from '@/components/tool-kit/SegmentedControl.vue'
import { getTool } from '@/core/registry/tools'
import { usePersisted } from '@/core/composables/usePersisted'
import { useToast } from '@/core/composables/useToast'
import type { ParsedClassDetail, RetraceResult, SearchMappingResult } from './retrace/retraceEngine'
import type { LoadedMappingMeta } from './retrace/retraceWorker'
import { SAMPLE_OBFUSCATED_STACK, SAMPLE_R8_MAPPING } from './retrace/sampleData'

const tool = getTool('r8-retrace')!
const { toast } = useToast()

const prefs = usePersisted('tool:r8-retrace:v2', {
  tab: 'retrace' as 'retrace' | 'explore',
  businessPackage: '',
  showParams: false,
  onlyBusiness: false,
  searchMode: 'all' as 'all' | 'obf' | 'orig',
})

const MODE_TABS = [
  { value: 'retrace', label: '崩溃堆栈反解' },
  { value: 'explore', label: '映射表双向检索' },
]

const SEARCH_MODES = [
  { value: 'all', label: '双向' },
  { value: 'obf', label: '混淆名 → 原名' },
  { value: 'orig', label: '原名 → 混淆名' },
]

const fileInputRef = ref<HTMLInputElement | null>(null)
const isDragging = ref(false)
const loadingMapping = ref(false)
const loadingStage = ref('')
const mappingMeta = ref<LoadedMappingMeta | null>(null)
const mappingError = ref('')

const rawStack = ref('')
const retraceResult = ref<RetraceResult | null>(null)
const editingSource = ref(false)
const activeLineIdx = ref<number | null>(null)

const searchQuery = ref('')
const searchResults = ref<SearchMappingResult[]>([])
const selectedObf = ref('')
const selectedDetail = ref<ParsedClassDetail | null>(null)
const copied = ref('')

let worker: Worker | null = null
let reqSeq = 1
const pending = new Map<number, { resolve: (val: unknown) => void; reject: (err: Error) => void }>()
let retraceTimer: number | null = null
let searchTimer: number | null = null

function initWorker() {
  worker = new Worker(new URL('./retrace/retraceWorker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = (ev: MessageEvent) => {
    const data = ev.data as { id?: number; type?: string; stage?: string; error?: string; [k: string]: unknown }
    if (data.type === 'progress') {
      loadingStage.value = data.stage ?? '正在处理…'
      return
    }
    if (data.id && pending.has(data.id)) {
      const p = pending.get(data.id)!
      pending.delete(data.id)
      if (data.type === 'error') {
        p.reject(new Error(data.error || 'Worker 执行失败'))
      } else {
        p.resolve(data)
      }
    }
  }
  worker.onerror = (err) => {
    mappingError.value = err.message || '解析 Worker 异常终止'
    loadingMapping.value = false
  }
}

function callWorker<T>(payload: Record<string, unknown>): Promise<T> {
  if (!worker) initWorker()
  const id = reqSeq++
  return new Promise<T>((resolve, reject) => {
    pending.set(id, {
      resolve: (v) => resolve(v as T),
      reject,
    })
    worker!.postMessage({ id, ...payload })
  })
}

function formatBytes(b: number): string {
  if (b < 1024) return `${b} B`
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`
  return `${(b / (1024 * 1024)).toFixed(2)} MB`
}

async function handleFile(file: File) {
  mappingError.value = ''
  loadingMapping.value = true
  loadingStage.value = `正在加载 ${file.name} (${formatBytes(file.size)})…`
  try {
    const res = await callWorker<{ meta: LoadedMappingMeta }>({ type: 'loadFile', file })
    mappingMeta.value = res.meta
    if (res.meta.suggestedPackages.length > 0) {
      prefs.businessPackage = res.meta.suggestedPackages[0]!
    }
    toast(`已索引 ${res.meta.classCount.toLocaleString()} 个类（耗时 ${res.meta.indexTimeMs} ms）`)
    if (rawStack.value.trim()) {
      void runRetrace()
    }
    void runSearch()
  } catch (err) {
    mappingError.value = err instanceof Error ? err.message : '加载映射文件失败'
    toast(mappingError.value, 'error')
  } finally {
    loadingMapping.value = false
    loadingStage.value = ''
  }
}

function onFileChange(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  if (file) void handleFile(file)
  input.value = ''
}

function onDropFile(e: DragEvent) {
  isDragging.value = false
  const file = e.dataTransfer?.files?.[0]
  if (file) void handleFile(file)
}

async function loadSample() {
  mappingError.value = ''
  loadingMapping.value = true
  loadingStage.value = '正在加载 R8 示例映射…'
  try {
    const res = await callWorker<{ meta: LoadedMappingMeta }>({
      type: 'loadText',
      text: SAMPLE_R8_MAPPING,
      filename: 'sample-r8-mapping.txt',
    })
    mappingMeta.value = res.meta
    rawStack.value = SAMPLE_OBFUSCATED_STACK
    editingSource.value = false
    prefs.businessPackage = 'com.example.shop'
    await runRetrace()
    await runSearch()
    toast('已加载 R8 示例（含跨类内联栈帧与 SourceFile 还原）')
  } finally {
    loadingMapping.value = false
    loadingStage.value = ''
  }
}

async function clearMapping() {
  await callWorker({ type: 'clear' })
  mappingMeta.value = null
  mappingError.value = ''
  searchResults.value = []
  selectedObf.value = ''
  selectedDetail.value = null
  if (rawStack.value.trim()) {
    void runRetrace()
  } else {
    retraceResult.value = null
  }
  toast('已释放映射表内存')
}

async function runRetrace() {
  if (!rawStack.value.trim()) {
    retraceResult.value = null
    return
  }
  try {
    const res = await callWorker<{ result: RetraceResult }>({
      type: 'retrace',
      stack: rawStack.value,
      options: {
        businessPackage: prefs.businessPackage,
        showParams: prefs.showParams,
      },
    })
    retraceResult.value = res.result
  } catch (err) {
    toast(err instanceof Error ? err.message : '反解失败', 'error')
  }
}

async function runSearch() {
  if (!mappingMeta.value) {
    searchResults.value = []
    selectedDetail.value = null
    return
  }
  const res = await callWorker<{ items: SearchMappingResult[] }>({
    type: 'search',
    query: searchQuery.value,
    mode: prefs.searchMode,
    limit: 60,
  })
  searchResults.value = res.items
  if (res.items.length > 0 && !res.items.some((x) => x.obf === selectedObf.value)) {
    void inspectClass(res.items[0]!.obf)
  } else if (res.items.length === 0) {
    selectedObf.value = ''
    selectedDetail.value = null
  }
}

async function inspectClass(obf: string) {
  selectedObf.value = obf
  const res = await callWorker<{ detail: ParsedClassDetail | null }>({
    type: 'inspectClass',
    obf,
  })
  selectedDetail.value = res.detail
}

watch(
  [rawStack, () => prefs.businessPackage, () => prefs.showParams],
  () => {
    if (retraceTimer) clearTimeout(retraceTimer)
    retraceTimer = window.setTimeout(() => {
      void runRetrace()
    }, 120)
  },
)

watch([searchQuery, () => prefs.searchMode], () => {
  if (searchTimer) clearTimeout(searchTimer)
  searchTimer = window.setTimeout(() => {
    void runSearch()
  }, 150)
})

const visibleLines = computed(() => {
  const lines = (retraceResult.value?.lines ?? []).map((line, origIndex) => ({ line, origIndex }))
  if (!prefs.onlyBusiness || !prefs.businessPackage.trim()) return lines
  return lines.filter(({ line }) => {
    if (line.kind === 'exception') return true
    if (line.kind === 'raw') {
      return /^(Caused by:|Suppressed:|java\.|kotlin\.|android\.|[a-zA-Z0-9_$.]+Exception)/.test(line.raw.trim())
    }
    return Boolean(line.frames?.some((f) => f.isBusiness))
  })
})

function onGlobalPaste(e: ClipboardEvent) {
  if (prefs.tab !== 'retrace') return
  const active = document.activeElement
  if (
    active &&
    (active.tagName === 'INPUT' ||
      active.tagName === 'TEXTAREA' ||
      (active as HTMLElement).isContentEditable)
  ) {
    return
  }
  const text = e.clipboardData?.getData('text/plain')?.trim() ?? ''
  if (text && (text.includes('at ') || text.includes('Exception') || text.includes('Caused by:'))) {
    e.preventDefault()
    rawStack.value = text
    editingSource.value = false
    activeLineIdx.value = null
    toast('已从剪贴板导入堆栈并自动反解')
  }
}

function onSourcePaste() {
  // Automatically switch to aligned split view right after pasting into the source box
  window.setTimeout(() => {
    if (rawStack.value.trim()) {
      editingSource.value = false
      activeLineIdx.value = null
    }
  }, 50)
}

async function copyText(text: string, key: string, label = '已复制') {
  if (!text) return
  try {
    await navigator.clipboard.writeText(text)
    copied.value = key
    toast(label)
    setTimeout(() => {
      if (copied.value === key) copied.value = ''
    }, 1200)
  } catch {
    toast('复制失败', 'error')
  }
}

onMounted(() => {
  initWorker()
  window.addEventListener('paste', onGlobalPaste)
})

onBeforeUnmount(() => {
  window.removeEventListener('paste', onGlobalPaste)
  if (retraceTimer) clearTimeout(retraceTimer)
  if (searchTimer) clearTimeout(searchTimer)
  worker?.terminate()
  worker = null
})
</script>

<template>
  <ToolShell :tool="tool">
    <div class="space-y-4">
      <!-- Top Mapping File Bar (50MB+ Worker Dropzone) -->
      <section
        class="rounded-xl border bg-surface p-3.5 shadow-card transition-colors"
        :class="isDragging ? 'border-accent ring-2 ring-accent/20' : 'border-line'"
        @dragover.prevent="isDragging = true"
        @dragleave.prevent="isDragging = false"
        @drop.prevent="onDropFile"
      >
        <input
          ref="fileInputRef"
          type="file"
          accept=".txt,.map,.gz,.zip"
          class="hidden"
          @change="onFileChange"
        />

        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex min-w-0 flex-1 items-center gap-3">
            <div
              class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border"
              :class="
                mappingMeta
                  ? 'border-teal/30 bg-teal-soft text-teal'
                  : 'border-line bg-surface-2 text-ink-3'
              "
            >
              <Loader2 v-if="loadingMapping" :size="18" class="animate-spin text-accent" />
              <FileSearch v-else :size="18" />
            </div>

            <div class="min-w-0 flex-1">
              <div v-if="loadingMapping" class="text-[0.8125rem] font-medium text-accent-ink">
                {{ loadingStage }}
              </div>
              <template v-else-if="mappingMeta">
                <div class="flex flex-wrap items-center gap-2">
                  <span class="truncate font-mono text-[0.8125rem] font-semibold text-ink">
                    {{ mappingMeta.filename }}
                  </span>
                  <span class="rounded-full border border-teal/30 bg-teal-soft px-2 py-0.5 font-mono text-[0.6875rem] font-medium text-teal">
                    {{ formatBytes(mappingMeta.fileBytes) }}
                  </span>
                  <span class="rounded-full border border-line bg-surface-2 px-2 py-0.5 font-mono text-[0.6875rem] text-ink-2">
                    {{ mappingMeta.classCount.toLocaleString() }} 个类 · 索引 {{ mappingMeta.indexTimeMs }} ms
                  </span>
                  <span
                    v-if="mappingMeta.compiler"
                    class="rounded-full border border-violet/30 bg-violet-soft px-2 py-0.5 font-mono text-[0.6875rem] text-violet"
                  >
                    {{ mappingMeta.compiler }} {{ mappingMeta.compilerVersion || '' }}
                  </span>
                </div>
                <p class="mt-0.5 flex items-center gap-1 font-mono text-[0.6875rem] text-ink-3">
                  <Shield :size="11" class="text-teal" />
                  Web Worker 惰性偏移索引 · 文件仅存本地内存不上传
                </p>
              </template>
              <template v-else>
                <div class="text-[0.8125rem] font-semibold text-ink">
                  拖入 <code class="font-mono text-accent-ink">mapping.txt</code> / <code class="font-mono">.gz</code> / <code class="font-mono">.zip</code>（专为 50MB–150MB 大文件优化）
                </div>
                <p class="mt-0.5 font-mono text-[0.6875rem] text-ink-3">
                  后台 Worker 建立类偏移索引、按需切片反解，文件 100% 不出浏览器
                </p>
              </template>
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <button
              type="button"
              :disabled="loadingMapping"
              class="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3.5 py-2 text-[0.75rem] font-semibold text-white shadow-xs hover:opacity-90 disabled:opacity-50"
              @click="fileInputRef?.click()"
            >
              <Upload :size="13" />
              {{ mappingMeta ? '更换 mapping' : '选择 mapping 文件' }}
            </button>
            <button
              type="button"
              :disabled="loadingMapping"
              class="inline-flex items-center gap-1 rounded-lg border border-line bg-surface-2 px-3 py-2 text-[0.75rem] font-medium text-ink-2 transition-colors hover:border-accent/40 hover:text-accent-ink disabled:opacity-50"
              @click="loadSample"
            >
              <Sparkles :size="13" />
              R8 示例
            </button>
            <button
              v-if="mappingMeta"
              type="button"
              class="rounded-lg border border-line bg-surface-2 p-2 text-ink-3 hover:border-danger/40 hover:text-danger"
              title="清空并释放内存"
              @click="clearMapping"
            >
              <Trash2 :size="14" />
            </button>
          </div>
        </div>

        <p
          v-if="mappingError"
          class="mt-2.5 rounded-lg border border-danger/30 bg-danger-soft px-3 py-1.5 font-mono text-[0.75rem] text-danger"
        >
          {{ mappingError }}
        </p>
      </section>

      <!-- Mode Switcher & Business Package Highlight -->
      <div class="flex flex-wrap items-center justify-between gap-2.5">
        <SegmentedControl v-model="prefs.tab" :options="MODE_TABS" />

        <div v-if="prefs.tab === 'retrace'" class="flex flex-wrap items-center gap-2">
          <div class="flex items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 py-1">
            <span class="font-mono text-[0.6875rem] text-ink-3">业务包名</span>
            <input
              v-model="prefs.businessPackage"
              spellcheck="false"
              placeholder="自动识别或手动输入（可选）"
              class="w-40 bg-transparent font-mono text-[0.75rem] text-ink outline-none placeholder:text-ink-3"
            />
            <button
              v-if="prefs.businessPackage"
              type="button"
              class="rounded p-0.5 text-ink-3 hover:text-ink"
              title="清空包名高亮"
              @click="prefs.businessPackage = ''"
            >
              <X :size="12" />
            </button>
          </div>
          <div
            v-if="mappingMeta && mappingMeta.suggestedPackages.length > 1"
            class="flex flex-wrap items-center gap-1"
          >
            <button
              v-for="pkg in mappingMeta.suggestedPackages"
              :key="pkg"
              type="button"
              class="rounded-md border px-2 py-1 font-mono text-[0.6875rem] transition-colors"
              :class="
                prefs.businessPackage === pkg
                  ? 'border-accent/40 bg-accent-soft text-accent-ink'
                  : 'border-line bg-surface-2/60 text-ink-3 hover:text-ink'
              "
              @click="prefs.businessPackage = pkg"
            >
              {{ pkg }}
            </button>
          </div>
          <label class="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[0.7188rem] text-ink-2">
            <input v-model="prefs.onlyBusiness" type="checkbox" class="accent-accent" />
            仅看业务帧
          </label>
          <label class="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[0.7188rem] text-ink-2">
            <input v-model="prefs.showParams" type="checkbox" class="accent-accent" />
            显示参数
          </label>
        </div>
      </div>

      <!-- ================================================================== -->
      <!-- TAB 1: PIXEL-ALIGNED SIDE-BY-SIDE CRASH STACK TRACE RETRACE        -->
      <!-- ================================================================== -->
      <section v-if="prefs.tab === 'retrace'" class="overflow-hidden rounded-xl border border-line bg-surface shadow-card">
        <!-- Unified Toolbar -->
        <div class="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface-2/40 px-4 py-2.5">
          <div class="flex flex-wrap items-center gap-2 font-mono text-[0.7188rem]">
            <span class="font-display text-[0.8438rem] font-semibold text-ink">
              {{ !rawStack.trim() || editingSource ? '粘贴混淆崩溃堆栈' : '逐行对齐反解视图' }}
            </span>
            <template v-if="retraceResult && !editingSource">
              <span class="rounded-full bg-teal-soft px-2 py-0.5 text-teal">
                还原 {{ retraceResult.stats.resolvedFrames }}/{{ retraceResult.stats.totalFrames }} 帧
              </span>
              <span
                v-if="retraceResult.stats.inlinedExpanded > 0"
                class="rounded-full bg-violet-soft px-2 py-0.5 text-violet"
              >
                展开 {{ retraceResult.stats.inlinedExpanded }} 个 R8 内联帧
              </span>
              <span class="text-ink-3">{{ retraceResult.stats.elapsedMs }} ms</span>
            </template>
          </div>

          <div class="flex flex-wrap items-center gap-1.5">
            <button
              v-if="rawStack.trim()"
              type="button"
              class="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1 text-[0.7188rem] font-medium text-ink-2 hover:border-accent/40 hover:text-accent-ink"
              @click="editingSource = !editingSource"
            >
              <Pencil :size="12" />
              {{ editingSource ? '完成并查看对照' : '编辑原文' }}
            </button>
            <button
              v-if="rawStack.trim()"
              type="button"
              class="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1 text-[0.7188rem] text-ink-3 hover:border-danger/40 hover:text-danger"
              @click="rawStack = ''; editingSource = false; activeLineIdx = null"
            >
              <Trash2 :size="12" />
              清空
            </button>
            <button
              v-if="retraceResult && retraceResult.stats.businessFrames > 0"
              type="button"
              class="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1 text-[0.7188rem] font-medium text-ink-2 hover:border-accent/40 hover:text-accent-ink"
              @click="copyText(retraceResult.businessOnlyText, 'biz', '已复制业务帧堆栈')"
            >
              <Check v-if="copied === 'biz'" :size="12" class="text-teal" />
              <Copy v-else :size="12" />
              仅复制业务帧
            </button>
            <button
              type="button"
              :disabled="!retraceResult?.retracedText"
              class="inline-flex items-center gap-1 rounded-lg bg-accent px-3 py-1 text-[0.7188rem] font-medium text-white hover:opacity-90 disabled:opacity-40"
              @click="copyText(retraceResult?.retracedText ?? '', 'all', '已复制完整还原堆栈')"
            >
              <Check v-if="copied === 'all'" :size="12" />
              <Copy v-else :size="12" />
              复制完整堆栈
            </button>
          </div>
        </div>

        <!-- Source Input Mode (shown when empty or editing) -->
        <div v-if="!rawStack.trim() || editingSource" class="p-4">
          <textarea
            v-model="rawStack"
            rows="16"
            spellcheck="false"
            class="w-full resize-y rounded-xl border border-line bg-surface-2 p-3.5 font-mono text-[0.75rem] leading-relaxed text-ink outline-none placeholder:text-ink-3 focus:border-accent/50 focus:bg-surface"
            placeholder="粘贴来自 Logcat / Bugly / Crashlytics / ANR traces 的混淆堆栈（粘贴后自动切入左右逐行对齐对照视图），例如：&#10;a.b.a: Order error&#10;    at a.b.c.a(SourceFile:14)"
            @paste="onSourcePaste"
          />
          <div class="mt-2.5 flex items-center justify-between text-[0.7188rem] text-ink-3">
            <span>提示：对照视图下也可以直接按 ⌘/Ctrl + V 粘贴新堆栈</span>
            <button
              v-if="rawStack.trim()"
              type="button"
              class="rounded-lg bg-accent px-3.5 py-1.5 font-medium text-white hover:opacity-90"
              @click="editingSource = false"
            >
              进入逐行对齐视图 →
            </button>
          </div>
        </div>

        <!-- Pixel-Perfect Row-Aligned Split View -->
        <div v-else>
          <!-- Column Headers -->
          <div class="hidden grid-cols-12 border-b border-line bg-surface-2/55 font-mono text-[0.6875rem] font-semibold text-ink-3 lg:grid">
            <div class="col-span-5 border-r border-line px-3 py-1.5">混淆原文（点击任意行同步高亮）</div>
            <div class="col-span-7 px-3 py-1.5">反解还原结果（与左侧 1:1 水平对齐）</div>
          </div>

          <div class="divide-y divide-line/50 font-mono text-[0.75rem] leading-relaxed">
            <div
              v-for="({ line, origIndex }) in visibleLines"
              :key="origIndex"
              class="grid cursor-pointer grid-cols-1 transition-colors lg:grid-cols-12"
              :class="
                activeLineIdx === origIndex
                  ? 'bg-accent-soft/75 ring-1 ring-inset ring-accent/50'
                  : line.kind === 'exception'
                    ? 'bg-danger-soft/35 hover:bg-danger-soft/55'
                    : line.kind === 'frame' && line.frames?.some((f) => f.isBusiness)
                      ? 'bg-accent-soft/25 hover:bg-accent-soft/45'
                      : 'hover:bg-surface-2/50'
              "
              @click="activeLineIdx = activeLineIdx === origIndex ? null : origIndex"
            >
              <!-- Left 5 cols: Exact Original Obfuscated Line -->
              <div class="flex items-baseline gap-2 border-line/60 px-3 py-1.5 lg:col-span-5 lg:border-r">
                <span class="w-6 shrink-0 select-none text-right text-[0.625rem] text-ink-3">
                  {{ origIndex + 1 }}
                </span>
                <span
                  class="min-w-0 flex-1 break-all"
                  :class="activeLineIdx === origIndex ? 'font-semibold text-ink' : 'text-ink-2'"
                >
                  {{ line.raw || ' ' }}
                </span>
              </div>

              <!-- Right 7 cols: Exact Corresponding Retraced Result (Pixel-Aligned!) -->
              <div class="px-3 py-1.5 lg:col-span-7">
                <!-- Restored Exception -->
                <div v-if="line.kind === 'exception'" class="break-all">
                  <span class="text-ink-3">{{ line.prefix }}</span>
                  <span class="font-semibold text-danger">{{ line.origException }}</span>
                  <span class="text-ink">{{ line.exceptionMsg }}</span>
                </div>

                <!-- Stack Frame(s) including expanded R8 INLINE frames -->
                <div v-else-if="line.kind === 'frame' && line.frames" class="space-y-1">
                  <div
                    v-for="(f, fi) in line.frames"
                    :key="`${origIndex}-${fi}`"
                    class="flex flex-wrap items-baseline gap-x-1.5 rounded px-1.5 py-0.5"
                    :class="
                      f.isBusiness
                        ? 'border-l-2 border-accent pl-2 text-ink'
                        : line.matched
                          ? 'text-ink-2'
                          : 'text-ink-3'
                    "
                  >
                    <span class="select-none text-ink-3">{{ fi === 0 ? 'at' : '↳ at' }}</span>
                    <span
                      v-if="f.isInlined"
                      class="rounded bg-violet-soft px-1 py-0.2 text-[0.625rem] font-semibold text-violet"
                    >
                      INLINE
                    </span>
                    <span
                      v-if="f.isAmbiguous"
                      class="rounded bg-amber-soft px-1 py-0.2 text-[0.625rem] font-semibold text-amber"
                    >
                      多候选
                    </span>
                    <span class="break-all font-medium" :class="f.isBusiness || activeLineIdx === origIndex ? 'font-semibold text-ink' : ''">
                      {{ f.origClass }}.<span :class="f.isBusiness || activeLineIdx === origIndex ? 'text-accent-ink' : 'text-ink'">{{ f.origMethod }}</span>
                    </span>
                    <span v-if="prefs.showParams && f.params" class="text-[0.6875rem] text-ink-3">
                      ({{ f.params }})
                    </span>
                    <span class="text-ink-3">
                      (<span :class="line.matched ? 'font-medium text-teal' : ''">{{ f.sourceFile }}</span><span v-if="f.line !== undefined" class="font-semibold text-ink">:{{ f.line }}</span>)
                    </span>
                  </div>
                </div>

                <!-- Raw / Context Line -->
                <div
                  v-else
                  class="break-all"
                  :class="line.raw.trim().startsWith('Caused by:') ? 'font-semibold text-danger' : 'text-ink-3'"
                >
                  {{ line.raw || ' ' }}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- ================================================================== -->
      <!-- TAB 2: BIDIRECTIONAL MAPPING EXPLORER                              -->
      <!-- ================================================================== -->
      <div v-else class="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <!-- Left 5 cols: Class Search List -->
        <section class="flex flex-col rounded-xl border border-line bg-surface p-4 shadow-card lg:col-span-5">
          <div class="mb-3 space-y-2">
            <div class="relative">
              <Search :size="14" class="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-3" />
              <input
                v-model="searchQuery"
                spellcheck="false"
                placeholder="输入混淆名（如 a.b.c）或原类名（如 OrderRepository）…"
                class="w-full rounded-lg border border-line bg-surface-2 py-2 pr-3 pl-9 font-mono text-[0.7813rem] text-ink outline-none focus:border-accent/50 focus:bg-surface"
              />
            </div>
            <div class="flex items-center justify-between gap-2">
              <div class="flex gap-1">
                <button
                  v-for="m in SEARCH_MODES"
                  :key="m.value"
                  type="button"
                  class="rounded-md border px-2 py-0.5 text-[0.6875rem] font-medium transition-colors"
                  :class="
                    prefs.searchMode === m.value
                      ? 'border-accent/40 bg-accent-soft text-accent-ink'
                      : 'border-line bg-surface-2 text-ink-2 hover:text-ink'
                  "
                  @click="prefs.searchMode = m.value as typeof prefs.searchMode"
                >
                  {{ m.label }}
                </button>
              </div>
              <span class="font-mono text-[0.6875rem] text-ink-3">
                显示前 {{ searchResults.length }} 项
              </span>
            </div>
          </div>

          <div
            v-if="!mappingMeta"
            class="flex min-h-[260px] items-center justify-center text-center font-mono text-[0.75rem] text-ink-3"
          >
            请先加载 mapping.txt 或点击右上角「R8 示例」
          </div>
          <div
            v-else-if="searchResults.length === 0"
            class="flex min-h-[200px] items-center justify-center font-mono text-[0.75rem] text-ink-3"
          >
            未找到匹配的类映射
          </div>
          <div v-else class="space-y-1.5">
            <button
              v-for="item in searchResults"
              :key="item.obf"
              type="button"
              class="flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left transition-colors"
              :class="
                selectedObf === item.obf
                  ? 'border-accent bg-accent-soft/60 text-accent-ink'
                  : 'border-line/70 bg-surface-2/35 text-ink hover:border-line-2 hover:bg-surface-2'
              "
              @click="inspectClass(item.obf)"
            >
              <div class="min-w-0 flex-1">
                <div class="truncate font-mono text-[0.75rem] font-semibold text-ink">{{ item.orig }}</div>
                <div class="mt-0.5 truncate font-mono text-[0.6875rem] text-ink-3">→ {{ item.obf }}</div>
              </div>
              <span
                v-if="item.orig === item.obf"
                class="shrink-0 rounded bg-teal-soft px-1.5 py-0.5 font-mono text-[0.625rem] text-teal"
              >
                KEPT
              </span>
            </button>
          </div>
        </section>

        <!-- Right 7 cols: Lazily Parsed Class Detail -->
        <section class="flex flex-col rounded-xl border border-line bg-surface p-4 shadow-card lg:col-span-7">
          <div
            v-if="!selectedDetail"
            class="flex min-h-[300px] flex-col items-center justify-center gap-2 text-center font-mono text-[0.7813rem] text-ink-3"
          >
            <Layers :size="22" class="opacity-40" />
            点击左侧任意类，即时惰性解析其全部方法、行号范围与字段映射
          </div>

          <div v-else class="space-y-4">
            <!-- Class Header -->
            <div class="flex flex-wrap items-start justify-between gap-2 border-b border-line pb-3">
              <div class="min-w-0">
                <div class="break-all font-mono text-[0.875rem] font-bold text-ink">{{ selectedDetail.orig }}</div>
                <div class="mt-1 flex flex-wrap items-center gap-2 font-mono text-[0.7188rem] text-ink-3">
                  <span>混淆名：<strong class="text-accent-ink">{{ selectedDetail.obf }}</strong></span>
                  <span v-if="selectedDetail.sourceFile">· 源文件：<strong class="text-teal">{{ selectedDetail.sourceFile }}</strong></span>
                  <span>· {{ selectedDetail.methods.length }} 方法 / {{ selectedDetail.fields.length }} 字段</span>
                </div>
              </div>
              <button
                type="button"
                class="inline-flex shrink-0 items-center gap-1 rounded-lg border border-line bg-surface-2 px-2.5 py-1 font-mono text-[0.7188rem] text-ink-2 hover:border-accent/40 hover:text-accent-ink"
                @click="copyText(selectedDetail.orig, 'cls-orig', '已复制原类名')"
              >
                <Check v-if="copied === 'cls-orig'" :size="12" class="text-teal" />
                <Copy v-else :size="12" />
                复制原类名
              </button>
            </div>

            <!-- Methods -->
            <div v-if="selectedDetail.methods.length > 0">
              <h3 class="mb-2 font-display text-[0.8125rem] font-semibold text-ink">
                方法映射（{{ selectedDetail.methods.length }}）
              </h3>
              <div class="space-y-1.5">
                <div
                  v-for="(m, mi) in selectedDetail.methods"
                  :key="mi"
                  class="rounded-lg border border-line/70 bg-surface-2/40 px-3 py-2 font-mono text-[0.7188rem]"
                >
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <div class="flex flex-wrap items-center gap-1.5">
                      <span class="rounded bg-accent-soft px-1.5 py-0.5 font-semibold text-accent-ink">
                        {{ m.obfName }}
                      </span>
                      <span v-if="m.obfStart !== undefined" class="text-ink-3">
                        [{{ m.obfStart }}:{{ m.obfEnd }}]
                      </span>
                      <span v-if="m.origClass" class="rounded bg-violet-soft px-1.5 py-0.5 text-[0.625rem] text-violet">
                        跨类内联
                      </span>
                    </div>
                    <span v-if="m.origStart !== undefined" class="text-teal">
                      源码行 {{ m.origStart }}{{ m.origEnd && m.origEnd !== m.origStart ? `–${m.origEnd}` : '' }}
                    </span>
                  </div>
                  <div class="mt-1 break-all text-ink">
                    <span class="text-ink-3">{{ m.returnType }}</span>
                    {{ ' ' }}
                    <span v-if="m.origClass" class="text-violet">{{ m.origClass }}.</span><strong>{{ m.origName }}</strong>({{ m.params }})
                  </div>
                </div>
              </div>
            </div>

            <!-- Fields -->
            <div v-if="selectedDetail.fields.length > 0">
              <h3 class="mb-2 font-display text-[0.8125rem] font-semibold text-ink">
                字段映射（{{ selectedDetail.fields.length }}）
              </h3>
              <div class="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                <div
                  v-for="(f, fi) in selectedDetail.fields"
                  :key="fi"
                  class="flex items-center justify-between gap-2 rounded-lg border border-line/70 bg-surface-2/40 px-3 py-1.5 font-mono text-[0.7188rem]"
                >
                  <span class="truncate text-ink">
                    <span class="text-ink-3">{{ f.type.split('.').pop() }}</span> {{ f.origName }}
                  </span>
                  <span class="shrink-0 rounded bg-surface px-1.5 py-0.5 font-semibold text-accent-ink">
                    → {{ f.obfName }}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  </ToolShell>
</template>
