<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Boxes,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  Download,
  FileCode2,
  FileText,
  Flame,
  FolderOpen,
  GitBranch,
  GitCompare,
  Layers,
  Search,
  ShieldAlert,
  Sparkles,
  Trash2,
  Upload,
  Wrench,
  X,
  Zap,
} from 'lucide-vue-next'
import ToolShell from '@/components/tool-kit/ToolShell.vue'
import SegmentedControl from '@/components/tool-kit/SegmentedControl.vue'
import { getTool } from '@/core/registry/tools'
import {
  analyzeComposeReports,
  detectReportKind,
  diffComposeReports,
  exportMarkdownReport,
  extractBaseTypeName,
  inferModuleName,
  type ClassRole,
  type ComposeParam,
  type ModuleReportBucket,
  type RiskSeverity,
} from './compose/parser'
import {
  KOTLIN_RECOMPOSITION_TRACKER_SNIPPET,
  SAMPLE_RUNTIME_LOG,
  analyzeRuntimeRecomposition,
  type RuntimePriority,
} from './compose/runtimeTracker'
import {
  GRADLE_KOTLIN19_SNIPPET,
  GRADLE_KOTLIN2_SNIPPET,
  GRADLE_ROOT_MULTIMODULE_SNIPPET,
  SAMPLE_AFTER_CLASSES,
  SAMPLE_AFTER_COMPOSABLES,
  SAMPLE_BEFORE_CLASSES,
  SAMPLE_BEFORE_COMPOSABLES,
  SAMPLE_BEFORE_CSV,
} from './compose/samples'

const tool = getTool('compose-stability')!

// Primary report inputs (multi-module buckets + fallback raw paste)
const moduleBuckets = ref<ModuleReportBucket[]>([])
const composablesText = ref('')
const classesText = ref('')
const composablesCsvText = ref('')
const moduleJsonText = ref('')
const loadedFiles = ref<string[]>([])

// Runtime log input
const runtimeLogText = ref('')
const showTrackerSnippet = ref(false)

// After (comparison) report inputs for Diff tab
const afterModuleBuckets = ref<ModuleReportBucket[]>([])
const afterComposablesText = ref('')
const afterClassesText = ref('')
const afterLoadedFiles = ref<string[]>([])

// UI state
const activeTab = ref<'overview' | 'composables' | 'classes' | 'runtime' | 'diff'>('overview')
const isDragging = ref(false)
const isDraggingAfter = ref(false)
const showPastePanel = ref(false)
const showGradleHelp = ref(false)
const showConfigPanel = ref(false)
const gradleTab = ref<'root' | 'k2' | 'k19'>('root')
const copiedKey = ref('')

// Filters
const selectedModule = ref<string>('all')
const composableFilter = ref<'all' | 'p0' | 'high-risk' | 'skippable' | 'dynamic' | 'runtime'>('high-risk')
const composableQuery = ref('')
const classFilter = ref<'all' | 'unstable' | 'root-cause' | 'victim' | 'unreferenced' | 'runtime' | 'stable'>('unstable')
const classQuery = ref('')
const highlightedClass = ref('')

// Navigation back-stack for cross-link jumps (Composable <-> Class <-> Module)
interface NavSnapshot {
  tab: typeof activeTab.value
  selectedModule: string
  composableFilter: typeof composableFilter.value
  composableQuery: string
  classFilter: typeof classFilter.value
  classQuery: string
  highlightedClass: string
  label: string
}
const navHistory = ref<NavSnapshot[]>([])

function pushNavHistory() {
  const tabLabels: Record<typeof activeTab.value, string> = {
    overview: '健康总览',
    composables: 'Composable 靶点',
    classes: '类稳定性溯源',
    runtime: '运行时热点',
    diff: '优化对比',
  }
  const detail =
    activeTab.value === 'classes' && classQuery.value
      ? ` · ${classQuery.value}`
      : activeTab.value === 'composables' && composableQuery.value
        ? ` · ${composableQuery.value}`
        : ''
  navHistory.value.push({
    tab: activeTab.value,
    selectedModule: selectedModule.value,
    composableFilter: composableFilter.value,
    composableQuery: composableQuery.value,
    classFilter: classFilter.value,
    classQuery: classQuery.value,
    highlightedClass: highlightedClass.value,
    label: `${tabLabels[activeTab.value]}${detail}`,
  })
  if (navHistory.value.length > 20) navHistory.value.shift()
}

function goBackNav() {
  const prev = navHistory.value.pop()
  if (!prev) return
  activeTab.value = prev.tab
  selectedModule.value = prev.selectedModule
  composableFilter.value = prev.composableFilter
  composableQuery.value = prev.composableQuery
  classFilter.value = prev.classFilter
  classQuery.value = prev.classQuery
  highlightedClass.value = prev.highlightedClass
  composablePage.value = 1
  classPage.value = 1
}

// Compact accordion & pagination state for large multi-module reports (1000+ items)
const PAGE_SIZE = 40
const composablePage = ref(1)
const classPage = ref(1)
const expandedComposables = ref<Record<string, boolean>>({})
const expandedClasses = ref<Record<string, boolean>>({})

function toggleComposableExpand(uid: string) {
  expandedComposables.value = {
    ...expandedComposables.value,
    [uid]: !expandedComposables.value[uid],
  }
}

function toggleClassExpand(key: string) {
  expandedClasses.value = {
    ...expandedClasses.value,
    [key]: !expandedClasses.value[key],
  }
}

function splitShortName(fullName: string): { shortName: string; pkgPath: string } {
  const idx = fullName.lastIndexOf('.')
  if (idx < 0) return { shortName: fullName, pkgPath: '' }
  return { shortName: fullName.slice(idx + 1), pkgPath: fullName.slice(0, idx) }
}

const isDemoLoaded = ref(false)
const importError = ref('')

const fileInputRef = ref<HTMLInputElement | null>(null)
const dirInputRef = ref<HTMLInputElement | null>(null)
const afterFileInputRef = ref<HTMLInputElement | null>(null)
const afterDirInputRef = ref<HTMLInputElement | null>(null)

function flashCopy(key: string) {
  copiedKey.value = key
  setTimeout(() => {
    if (copiedKey.value === key) copiedKey.value = ''
  }, 1500)
}

async function copyText(text: string, key: string) {
  try {
    await navigator.clipboard.writeText(text)
    flashCopy(key)
  } catch {
    // ignore
  }
}

function downloadTextFile(content: string, filename: string, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

const hasReport = computed(
  () =>
    moduleBuckets.value.length > 0 ||
    !!(
      composablesText.value.trim() ||
      classesText.value.trim() ||
      composablesCsvText.value.trim() ||
      moduleJsonText.value.trim()
    ),
)

const analysis = computed(() =>
  moduleBuckets.value.length > 0
    ? analyzeComposeReports({ modules: moduleBuckets.value })
    : analyzeComposeReports({
        composablesText: composablesText.value,
        classesText: classesText.value,
        composablesCsvText: composablesCsvText.value,
        moduleJsonText: moduleJsonText.value,
      }),
)

const runtimeAnalysis = computed(() =>
  analyzeRuntimeRecomposition(runtimeLogText.value, analysis.value.composables),
)

const hasAfterReport = computed(
  () =>
    afterModuleBuckets.value.length > 0 ||
    !!(afterComposablesText.value.trim() || afterClassesText.value.trim()),
)

const afterAnalysis = computed(() =>
  afterModuleBuckets.value.length > 0
    ? analyzeComposeReports({ modules: afterModuleBuckets.value })
    : analyzeComposeReports({
        composablesText: afterComposablesText.value,
        classesText: afterClassesText.value,
      }),
)

const diffResult = computed(() =>
  hasReport.value && hasAfterReport.value
    ? diffComposeReports(analysis.value, afterAnalysis.value)
    : null,
)

const classNameSet = computed(() => {
  const set = new Set<string>()
  for (const c of analysis.value.classes) {
    set.add(c.name)
    set.add(extractBaseTypeName(c.name))
  }
  return set
})

const filteredComposables = computed(() => {
  const q = composableQuery.value.trim().toLowerCase()
  return analysis.value.composables.filter((fn) => {
    if (selectedModule.value !== 'all' && fn.moduleName !== selectedModule.value) return false
    if (composableFilter.value === 'p0' && fn.severity !== 'P0') return false
    if (composableFilter.value === 'high-risk' && !fn.isHighRisk && !fn.isStrongSkippingUnstable) return false
    if (composableFilter.value === 'skippable' && !fn.skippable) return false
    if (composableFilter.value === 'dynamic' && fn.dynamicDefaults.length === 0) return false
    if (composableFilter.value === 'runtime' && fn.runtimeParams.length === 0) return false
    if (!q) return true
    if (fn.name.toLowerCase().includes(q)) return true
    if (fn.packageName?.toLowerCase().includes(q)) return true
    return fn.params.some(
      (p) => p.name.toLowerCase().includes(q) || p.type.toLowerCase().includes(q),
    )
  })
})

const filteredClasses = computed(() => {
  const q = classQuery.value.trim().toLowerCase()
  const list = analysis.value.classes.filter((cls) => {
    if (selectedModule.value !== 'all' && cls.moduleName !== selectedModule.value) return false
    if (classFilter.value === 'root-cause' && cls.role !== 'root-cause' && cls.role !== 'both') {
      return false
    }
    if (classFilter.value === 'victim' && cls.role !== 'victim') return false
    if (classFilter.value === 'unreferenced' && cls.role !== 'unreferenced') return false
    if (
      (classFilter.value === 'unstable' || classFilter.value === 'runtime' || classFilter.value === 'stable') &&
      cls.stability !== classFilter.value
    ) {
      return false
    }
    if (!q) return true
    if (cls.name.toLowerCase().includes(q)) return true
    return cls.fields.some(
      (f) => f.name.toLowerCase().includes(q) || f.type.toLowerCase().includes(q),
    )
  })
  // Put exact highlighted class match at the very top so cross-link jumps land right on it
  if (highlightedClass.value) {
    const target = highlightedClass.value
    return [...list].sort((a, b) => {
      const aExact = extractBaseTypeName(a.name) === target ? 0 : 1
      const bExact = extractBaseTypeName(b.name) === target ? 0 : 1
      return aExact - bExact
    })
  }
  return list
})

const composableTotalPages = computed(() =>
  Math.max(1, Math.ceil(filteredComposables.value.length / PAGE_SIZE)),
)
const pagedComposables = computed(() => {
  const page = Math.min(composablePage.value, composableTotalPages.value)
  const start = (page - 1) * PAGE_SIZE
  return filteredComposables.value.slice(start, start + PAGE_SIZE)
})

const classTotalPages = computed(() =>
  Math.max(1, Math.ceil(filteredClasses.value.length / PAGE_SIZE)),
)
const pagedClasses = computed(() => {
  const page = Math.min(classPage.value, classTotalPages.value)
  const start = (page - 1) * PAGE_SIZE
  return filteredClasses.value.slice(start, start + PAGE_SIZE)
})

function expandAllCurrentComposables(open: boolean) {
  const next = { ...expandedComposables.value }
  for (const fn of pagedComposables.value) next[fn.uid] = open
  expandedComposables.value = next
}

function expandAllCurrentClasses(open: boolean) {
  const next = { ...expandedClasses.value }
  for (const cls of pagedClasses.value) next[`${cls.moduleName}::${cls.name}`] = open
  expandedClasses.value = next
}

const healthColor = computed(() => {
  const s = analysis.value.stats.healthScore
  if (s >= 85) return 'text-teal'
  if (s >= 60) return 'text-amber'
  return 'text-rose'
})

interface FileWithPath {
  file: File
  relPath: string
}

function readEntryFiles(entry: FileSystemEntry): Promise<FileWithPath[]> {
  if (entry.isFile) {
    return new Promise((resolve) => {
      ;(entry as FileSystemFileEntry).file(
        (file) => resolve([{ file, relPath: entry.fullPath || file.name }]),
        () => resolve([]),
      )
    })
  }
  if (entry.isDirectory) {
    const dirReader = (entry as FileSystemDirectoryEntry).createReader()
    return new Promise((resolve) => {
      const allEntries: FileSystemEntry[] = []
      const readBatch = () => {
        dirReader.readEntries(
          async (entries) => {
            if (entries.length === 0) {
              const nested = await Promise.all(allEntries.map((e) => readEntryFiles(e)))
              resolve(nested.flat())
            } else {
              allEntries.push(...entries)
              readBatch()
            }
          },
          () => resolve([]),
        )
      }
      readBatch()
    })
  }
  return Promise.resolve([])
}

async function extractFilesFromDrop(dt: DataTransfer | null): Promise<FileWithPath[]> {
  if (!dt) return []
  const items = Array.from(dt.items ?? [])
  const entries = items
    .map((item) => item.webkitGetAsEntry?.())
    .filter((entry): entry is FileSystemEntry => entry != null)
  if (entries.length > 0) {
    const nested = await Promise.all(entries.map((entry) => readEntryFiles(entry)))
    return nested.flat()
  }
  return Array.from(dt.files ?? []).map((file) => ({
    file,
    relPath: (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name,
  }))
}

async function ingestFiles(files: FileList | FileWithPath[], target: 'before' | 'after') {
  importError.value = ''
  const rawList: FileWithPath[] =
    files instanceof FileList
      ? Array.from(files).map((file) => ({
          file,
          relPath: (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name,
        }))
      : files

  const list = rawList.filter((item) => /\.(txt|csv|json)$/i.test(item.file.name))
  const bucketMap = new Map<string, ModuleReportBucket>()
  const matchedNames: string[] = []

  const getBucket = (modName: string): ModuleReportBucket => {
    let b = bucketMap.get(modName)
    if (!b) {
      b = { moduleName: modName, composablesText: '', classesText: '' }
      bucketMap.set(modName, b)
    }
    return b
  }

  for (const { file, relPath } of list) {
    let content = ''
    try {
      content = await file.text()
    } catch {
      continue
    }
    const kind = detectReportKind(file.name, content)
    if (kind === 'unknown') continue

    const modName = inferModuleName(relPath)
    const bucket = getBucket(modName)
    if (kind === 'composables') {
      bucket.composablesText = bucket.composablesText
        ? `${bucket.composablesText}\n${content}`
        : content
    } else if (kind === 'composables-csv') {
      bucket.composablesCsvText = bucket.composablesCsvText
        ? `${bucket.composablesCsvText}\n${content}`
        : content
    } else if (kind === 'classes') {
      bucket.classesText = bucket.classesText ? `${bucket.classesText}\n${content}` : content
    } else if (kind === 'module') {
      bucket.moduleJsonText = content
    }
    matchedNames.push(file.name)
  }

  if (!matchedNames.length) {
    importError.value =
      '未在上传内容中识别到有效的 Compose Compiler 报告文件（支持 *-composables.txt、*-classes.txt、*-composables.csv、*-module.json）'
    return
  }

  const nextBuckets = Array.from(bucketMap.values())

  if (target === 'before') {
    isDemoLoaded.value = false
    selectedModule.value = 'all'
    moduleBuckets.value = nextBuckets
    composablesText.value = ''
    classesText.value = ''
    composablesCsvText.value = ''
    moduleJsonText.value = ''
    loadedFiles.value = Array.from(new Set(matchedNames))
    showPastePanel.value = false
    if (activeTab.value === 'runtime') activeTab.value = 'overview'
  } else {
    afterModuleBuckets.value = nextBuckets
    afterComposablesText.value = ''
    afterClassesText.value = ''
    afterLoadedFiles.value = Array.from(new Set(matchedNames))
  }
}

function onPrimaryFileChange(e: Event) {
  const input = e.target as HTMLInputElement
  if (input.files?.length) void ingestFiles(input.files, 'before')
  input.value = ''
}

function onAfterFileChange(e: Event) {
  const input = e.target as HTMLInputElement
  if (input.files?.length) void ingestFiles(input.files, 'after')
  input.value = ''
}

async function onDropPrimary(e: DragEvent) {
  isDragging.value = false
  const files = await extractFilesFromDrop(e.dataTransfer)
  if (files.length) void ingestFiles(files, 'before')
  else importError.value = '未读取到任何文件，请尝试点击「选择报告目录」或「选择文件」'
}

async function onDropAfter(e: DragEvent) {
  isDraggingAfter.value = false
  const files = await extractFilesFromDrop(e.dataTransfer)
  if (files.length) void ingestFiles(files, 'after')
}

function loadDemoReport() {
  importError.value = ''
  selectedModule.value = 'all'
  moduleBuckets.value = [
    {
      moduleName: 'feature_home',
      composablesText: SAMPLE_BEFORE_COMPOSABLES,
      classesText: SAMPLE_BEFORE_CLASSES,
      composablesCsvText: SAMPLE_BEFORE_CSV,
    },
  ]
  composablesText.value = ''
  classesText.value = ''
  composablesCsvText.value = ''
  moduleJsonText.value = ''
  loadedFiles.value = [
    'feature_home-composables.txt (示例)',
    'feature_home-classes.txt (示例)',
    'feature_home-composables.csv (示例)',
  ]
  isDemoLoaded.value = true
  showPastePanel.value = false
  activeTab.value = 'overview'
}

function loadDemoAfterReport() {
  if (!hasReport.value) loadDemoReport()
  afterModuleBuckets.value = [
    {
      moduleName: 'feature_home',
      composablesText: SAMPLE_AFTER_COMPOSABLES,
      classesText: SAMPLE_AFTER_CLASSES,
    },
  ]
  afterLoadedFiles.value = ['feature_home_opt-composables.txt (示例)', 'feature_home_opt-classes.txt (示例)']
  activeTab.value = 'diff'
}

function loadDemoRuntimeLog() {
  if (!hasReport.value) loadDemoReport()
  runtimeLogText.value = SAMPLE_RUNTIME_LOG
  activeTab.value = 'runtime'
}

function clearAll() {
  moduleBuckets.value = []
  composablesText.value = ''
  classesText.value = ''
  composablesCsvText.value = ''
  moduleJsonText.value = ''
  loadedFiles.value = []
  afterModuleBuckets.value = []
  afterComposablesText.value = ''
  afterClassesText.value = ''
  afterLoadedFiles.value = []
  selectedModule.value = 'all'
  highlightedClass.value = ''
  navHistory.value = []
  showConfigPanel.value = false
}

function severityBadge(sev: RiskSeverity | RuntimePriority): { text: string; cls: string } {
  if (sev === 'P0') return { text: 'P0 严重', cls: 'border-rose/40 bg-rose/15 text-rose' }
  if (sev === 'P1') return { text: 'P1 警告', cls: 'border-amber/40 bg-amber/15 text-amber' }
  if (sev === 'P2') return { text: 'P2 提示', cls: 'border-line bg-surface-2 text-ink-3' }
  return { text: '正常', cls: 'border-teal/30 bg-teal-soft text-teal' }
}

function exportMd() {
  const md = exportMarkdownReport(analysis.value, diffResult.value)
  downloadTextFile(md, 'compose-stability-report.md', 'text/markdown;charset=utf-8')
}

function copyMd() {
  const md = exportMarkdownReport(analysis.value, diffResult.value)
  void copyText(md, 'md-report')
}

function jumpToClass(typeName: string) {
  const simple = extractBaseTypeName(typeName)
  pushNavHistory()
  classFilter.value = 'all'
  classQuery.value = simple
  classPage.value = 1
  highlightedClass.value = simple
  // Auto-expand matched target class cleanly
  const next: Record<string, boolean> = {}
  for (const cls of analysis.value.classes) {
    if (extractBaseTypeName(cls.name) === simple) {
      next[`${cls.moduleName}::${cls.name}`] = true
    }
  }
  expandedClasses.value = next
  activeTab.value = 'classes'
}

function jumpToComposable(name: string) {
  pushNavHistory()
  composableFilter.value = 'all'
  composableQuery.value = name
  composablePage.value = 1
  const next: Record<string, boolean> = {}
  for (const fn of analysis.value.composables) {
    if (fn.name === name) next[fn.uid] = true
  }
  expandedComposables.value = next
  activeTab.value = 'composables'
}

function paramBadgeClass(stability: ComposeParam['stability']): string {
  if (stability === 'unstable') return 'border-rose/35 bg-rose/10 text-rose'
  if (stability === 'runtime') return 'border-amber/35 bg-amber/10 text-amber'
  if (stability === 'unused') return 'border-line bg-surface text-ink-3'
  return 'border-teal/30 bg-teal-soft text-teal'
}

function classBadgeClass(stability: 'stable' | 'unstable' | 'runtime'): string {
  if (stability === 'unstable') return 'border-rose/35 bg-rose/10 text-rose'
  if (stability === 'runtime') return 'border-amber/35 bg-amber/10 text-amber'
  return 'border-teal/30 bg-teal-soft text-teal'
}

function roleLabel(role: ClassRole | 'external'): { text: string; cls: string } {
  if (role === 'root-cause') return { text: '根因类', cls: 'border-rose/35 bg-rose/10 text-rose' }
  if (role === 'both') return { text: '根因 + 连坐', cls: 'border-rose/35 bg-rose/10 text-rose' }
  if (role === 'victim') return { text: '连坐类（无需直接改）', cls: 'border-amber/35 bg-amber/10 text-amber' }
  if (role === 'unreferenced') return { text: '未参与重组 · 可忽略', cls: 'border-line bg-surface-2 text-ink-3' }
  if (role === 'external') return { text: '集合 / 外部类型', cls: 'border-amber/35 bg-amber/10 text-amber' }
  if (role === 'external-runtime') return { text: '泛型 / 运行时', cls: 'border-amber/35 bg-amber/10 text-amber' }
  return { text: '稳定类', cls: 'border-teal/30 bg-teal-soft text-teal' }
}

const activeGradleSnippet = computed(() => {
  if (gradleTab.value === 'root') return GRADLE_ROOT_MULTIMODULE_SNIPPET
  if (gradleTab.value === 'k2') return GRADLE_KOTLIN2_SNIPPET
  return GRADLE_KOTLIN19_SNIPPET
})
</script>

<template>
  <ToolShell :tool="tool">
    <!-- Top Action Bar -->
    <div class="mb-4 flex flex-wrap items-center justify-between gap-2.5">
      <div class="flex flex-wrap items-center gap-2">
        <input
          ref="fileInputRef"
          type="file"
          multiple
          accept=".txt,.json,.csv"
          class="hidden"
          @change="onPrimaryFileChange"
        />
        <input
          ref="dirInputRef"
          type="file"
          webkitdirectory
          multiple
          class="hidden"
          @change="onPrimaryFileChange"
        />
        <button
          class="inline-flex items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-[0.7813rem] font-medium text-white shadow-sm hover:opacity-90"
          @click="dirInputRef?.click()"
        >
          <FolderOpen :size="14" />
          选择报告目录
        </button>
        <button
          class="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface px-3 py-2 text-[0.7813rem] font-medium text-ink-2 transition-colors hover:border-accent/40 hover:text-accent-ink"
          @click="fileInputRef?.click()"
        >
          <Upload :size="13" />
          选择文件
        </button>
        <button
          class="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface px-3 py-2 text-[0.7813rem] font-medium text-ink-2 transition-colors hover:border-accent/40 hover:text-accent-ink"
          @click="loadDemoReport"
        >
          <Sparkles :size="13" />
          加载示例报告
        </button>
        <button
          class="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface px-3 py-2 text-[0.7813rem] font-medium text-ink-2 transition-colors hover:border-accent/40 hover:text-accent-ink"
          :class="{ 'border-accent/40 bg-accent-soft text-accent-ink': showPastePanel }"
          @click="showPastePanel = !showPastePanel"
        >
          <FileText :size="13" />
          粘贴文本
        </button>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <button
          v-if="hasReport"
          class="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface px-3 py-2 text-[0.75rem] text-ink-2 transition-colors hover:border-accent/40 hover:text-accent-ink"
          :class="{ 'border-accent/40 bg-accent-soft text-accent-ink': showConfigPanel }"
          @click="showConfigPanel = !showConfigPanel"
        >
          <FileCode2 :size="13" />
          稳定白名单 (.conf)
        </button>
        <button
          v-if="hasReport"
          class="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface px-3 py-2 text-[0.75rem] text-ink-2 transition-colors hover:border-accent/40 hover:text-accent-ink"
          @click="copyMd"
        >
          <Check v-if="copiedKey === 'md-report'" :size="13" class="text-teal" />
          <Copy v-else :size="13" />
          {{ copiedKey === 'md-report' ? '已复制 MD' : '复制报告' }}
        </button>
        <button
          v-if="hasReport"
          class="inline-flex items-center gap-1 rounded-xl border border-line bg-surface px-2.5 py-2 text-[0.75rem] text-ink-2 transition-colors hover:border-accent/40 hover:text-accent-ink"
          title="下载 Markdown 体检报告"
          @click="exportMd"
        >
          <Download :size="13" />
        </button>
        <button
          class="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface px-3 py-2 text-[0.75rem] text-ink-2 transition-colors hover:border-accent/40 hover:text-accent-ink"
          @click="showGradleHelp = !showGradleHelp"
        >
          <Code2 :size="13" />
          如何生成报告
          <ChevronUp v-if="showGradleHelp" :size="13" />
          <ChevronDown v-else :size="13" />
        </button>
        <button
          v-if="hasReport"
          class="inline-flex items-center gap-1 rounded-xl border border-line bg-surface px-2.5 py-2 text-[0.75rem] text-ink-3 hover:border-rose/40 hover:text-rose"
          title="清空当前报告"
          @click="clearAll"
        >
          <Trash2 :size="13" />
        </button>
      </div>
    </div>

    <!-- Import Error Banner -->
    <div
      v-if="importError"
      class="mb-4 flex items-center justify-between gap-2 rounded-xl border border-rose/35 bg-rose/10 px-3.5 py-2.5 text-[0.7813rem] text-rose"
    >
      <span class="flex items-center gap-2">
        <AlertTriangle :size="15" class="shrink-0" />
        {{ importError }}
      </span>
      <button class="shrink-0 p-0.5 hover:opacity-75" @click="importError = ''">
        <X :size="14" />
      </button>
    </div>

    <!-- Auto-generated compose_compiler_config.conf Panel -->
    <section
      v-if="showConfigPanel && hasReport"
      class="mb-4 rounded-2xl border border-accent/30 bg-surface p-4 shadow-card"
    >
      <div class="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 class="font-display text-[0.8438rem] font-bold text-ink">
            自动生成的 compose_compiler_config.conf
          </h3>
          <p class="text-[0.7188rem] text-ink-3">
            已自动剔除可变集合与 ViewModel，仅提取外部不可变候选类，放至项目根目录后在 Gradle 中引用即可。
          </p>
        </div>
        <div class="flex items-center gap-2">
          <button
            class="inline-flex items-center gap-1 rounded-lg border border-line bg-surface-2 px-2.5 py-1 text-[0.7188rem] text-ink-2 hover:border-accent/40 hover:text-accent-ink"
            @click="copyText(analysis.stabilityConfigSnippet, 'conf')"
          >
            <Check v-if="copiedKey === 'conf'" :size="12" class="text-teal" />
            <Copy v-else :size="12" />
            {{ copiedKey === 'conf' ? '已复制' : '复制配置' }}
          </button>
          <button
            class="inline-flex items-center gap-1 rounded-lg bg-accent px-2.5 py-1 text-[0.7188rem] font-medium text-white hover:opacity-90"
            @click="downloadTextFile(analysis.stabilityConfigSnippet, 'compose_compiler_config.conf')"
          >
            <Download :size="12" />
            下载 .conf
          </button>
        </div>
      </div>
      <pre class="overflow-x-auto rounded-xl border border-line bg-surface-2 p-3 font-mono text-[0.75rem] leading-relaxed text-ink">{{ analysis.stabilityConfigSnippet }}</pre>
    </section>

    <!-- Collapsible Gradle Configuration Guide -->
    <section
      v-if="showGradleHelp"
      class="mb-4 rounded-2xl border border-line bg-surface p-4 shadow-card"
    >
      <div class="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <div class="flex flex-wrap items-center gap-2">
          <button
            class="rounded-lg border px-2.5 py-1 text-[0.75rem] font-medium transition-colors"
            :class="
              gradleTab === 'root'
                ? 'border-accent/40 bg-accent-soft text-accent-ink'
                : 'border-line bg-surface-2 text-ink-2'
            "
            @click="gradleTab = 'root'"
          >
            全项目多模块 (Root Gradle · 推荐)
          </button>
          <button
            class="rounded-lg border px-2.5 py-1 text-[0.75rem] font-medium transition-colors"
            :class="
              gradleTab === 'k2'
                ? 'border-accent/40 bg-accent-soft text-accent-ink'
                : 'border-line bg-surface-2 text-ink-2'
            "
            @click="gradleTab = 'k2'"
          >
            单模块 (Kotlin 2.0+)
          </button>
          <button
            class="rounded-lg border px-2.5 py-1 text-[0.75rem] font-medium transition-colors"
            :class="
              gradleTab === 'k19'
                ? 'border-accent/40 bg-accent-soft text-accent-ink'
                : 'border-line bg-surface-2 text-ink-2'
            "
            @click="gradleTab = 'k19'"
          >
            Kotlin 1.9 及更早
          </button>
        </div>
        <button
          class="inline-flex items-center gap-1 rounded-lg border border-line bg-surface-2 px-2.5 py-1 text-[0.7188rem] text-ink-2 hover:border-accent/40 hover:text-accent-ink"
          @click="copyText(activeGradleSnippet, 'gradle')"
        >
          <Check v-if="copiedKey === 'gradle'" :size="12" class="text-teal" />
          <Copy v-else :size="12" />
          {{ copiedKey === 'gradle' ? '已复制配置' : '复制配置' }}
        </button>
      </div>
      <pre class="overflow-x-auto rounded-xl border border-line bg-surface-2 p-3 font-mono text-[0.75rem] leading-relaxed text-ink">{{ activeGradleSnippet }}</pre>
    </section>

    <!-- Collapsible Direct Paste Panel -->
    <section
      v-if="showPastePanel"
      class="mb-4 grid grid-cols-1 gap-3 rounded-2xl border border-line bg-surface p-4 shadow-card lg:grid-cols-2"
    >
      <div>
        <div class="mb-1.5 flex items-center justify-between">
          <label class="font-mono text-[0.7188rem] font-medium text-ink-2">*-composables.txt 内容</label>
          <button
            v-if="composablesText"
            class="text-[0.6875rem] text-ink-3 hover:text-rose"
            @click="composablesText = ''"
          >
            清空
          </button>
        </div>
        <textarea
          v-model="composablesText"
          rows="6"
          class="w-full resize-y rounded-xl border border-line bg-surface-2 p-2.5 font-mono text-[0.75rem] text-ink outline-none focus:border-accent/50"
          placeholder="粘贴 *-composables.txt 内容…"
        />
      </div>
      <div>
        <div class="mb-1.5 flex items-center justify-between">
          <label class="font-mono text-[0.7188rem] font-medium text-ink-2">*-classes.txt 内容</label>
          <button
            v-if="classesText"
            class="text-[0.6875rem] text-ink-3 hover:text-rose"
            @click="classesText = ''"
          >
            清空
          </button>
        </div>
        <textarea
          v-model="classesText"
          rows="6"
          class="w-full resize-y rounded-xl border border-line bg-surface-2 p-2.5 font-mono text-[0.75rem] text-ink outline-none focus:border-accent/50"
          placeholder="粘贴 *-classes.txt 内容…"
        />
      </div>
    </section>

    <!-- Empty Dropzone -->
    <section
      v-if="!hasReport && activeTab !== 'runtime'"
      class="flex min-h-[340px] cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed p-8 text-center transition-colors"
      :class="
        isDragging
          ? 'border-accent bg-accent-soft/50'
          : 'border-line-2 bg-surface hover:border-accent/50'
      "
      @click="fileInputRef?.click()"
      @dragover.prevent="isDragging = true"
      @dragleave.prevent="isDragging = false"
      @drop.prevent="onDropPrimary"
    >
      <span class="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-teal-soft text-teal">
        <Layers :size="26" />
      </span>
      <h2 class="font-display text-[1.0625rem] font-bold text-ink">
        直接拖入整个 compose_compiler 文件夹或报告文件
      </h2>
      <p class="mt-2 max-w-xl text-[0.8125rem] leading-relaxed text-ink-2">
        支持直接拖入多模块根目录（自动按子模块分组解析 <code class="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[0.7188rem]">*-composables.txt</code>、
        <code class="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[0.7188rem]">*-classes.txt</code>、
        <code class="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[0.7188rem]">*-composables.csv</code> 与
        <code class="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[0.7188rem]">*-module.json</code>）。
        100% 浏览器本地解析，代码结构不外泄。
      </p>
      <div class="mt-5 flex flex-wrap items-center justify-center gap-2.5" @click.stop>
        <button
          class="inline-flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-[0.8125rem] font-medium text-white shadow-sm hover:opacity-90"
          @click="dirInputRef?.click()"
        >
          <FolderOpen :size="14" />
          选择报告目录
        </button>
        <button
          class="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface-2 px-4 py-2 text-[0.8125rem] font-medium text-ink-2 hover:border-accent/40 hover:text-accent-ink"
          @click="loadDemoReport"
        >
          <Sparkles :size="14" />
          加载示例报告
        </button>
        <button
          class="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface-2 px-4 py-2 text-[0.8125rem] font-medium text-ink-2 hover:border-accent/40 hover:text-accent-ink"
          @click="activeTab = 'runtime'"
        >
          <Flame :size="14" class="text-rose" />
          分析运行时重组日志
        </button>
        <button
          class="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface-2 px-4 py-2 text-[0.8125rem] font-medium text-ink-2 hover:border-accent/40 hover:text-accent-ink"
          @click="showPastePanel = true"
        >
          <FileText :size="14" />
          直接粘贴报告文本
        </button>
      </div>
    </section>

    <!-- Loaded Analysis Workspace -->
    <template v-else>
      <div
        class="mb-4 flex flex-wrap items-center justify-between gap-3"
        @dragover.prevent="isDragging = true"
        @dragleave.prevent="isDragging = false"
        @drop.prevent="onDropPrimary"
      >
        <SegmentedControl
          v-model="activeTab"
          :options="[
            { value: 'overview', label: '健康总览' },
            { value: 'composables', label: `Composable 靶点 (${analysis.stats.totalComposables})` },
            { value: 'classes', label: `类稳定性溯源 (${analysis.stats.totalClasses})` },
            { value: 'runtime', label: runtimeAnalysis.hotspots.length ? `运行时热点 (${runtimeAnalysis.hotspots.length})` : '运行时热点' },
            { value: 'diff', label: '优化对比 (Diff)' },
          ]"
        />

        <div v-if="loadedFiles.length" class="flex flex-wrap items-center gap-1.5">
          <span
            v-if="analysis.moduleSummaries.length > 1"
            class="rounded-full border border-accent/30 bg-accent-soft px-2.5 py-0.5 font-mono text-[0.6875rem] font-medium text-accent-ink"
          >
            {{ analysis.moduleSummaries.length }} 个模块
          </span>
          <span
            v-for="f in loadedFiles.slice(0, 4)"
            :key="f"
            class="rounded-full border border-line bg-surface px-2.5 py-0.5 font-mono text-[0.6875rem] text-ink-3"
          >
            {{ f }}
          </span>
          <span
            v-if="loadedFiles.length > 4"
            class="rounded-full border border-line bg-surface px-2 py-0.5 font-mono text-[0.6875rem] text-ink-3"
          >
            +{{ loadedFiles.length - 4 }} 文件
          </span>
        </div>
      </div>

      <!-- Back-navigation bar when user jumped via cross-link -->
      <div
        v-if="navHistory.length"
        class="mb-3 flex items-center justify-between gap-2 rounded-xl border border-accent/25 bg-accent-soft/50 px-3 py-2 text-[0.75rem]"
      >
        <button
          class="inline-flex items-center gap-1.5 font-medium text-accent-ink hover:underline"
          @click="goBackNav"
        >
          <ArrowLeft :size="14" />
          返回：{{ navHistory[navHistory.length - 1].label }}
        </button>
        <button
          class="text-[0.6875rem] text-ink-3 hover:text-ink"
          @click="navHistory = []; highlightedClass = ''"
        >
          清除跳转记录
        </button>
      </div>

      <!-- ==================== TAB 1: OVERVIEW ==================== -->
      <div v-if="activeTab === 'overview'" class="space-y-4">
        <!-- 4 KPI Cards -->
        <div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div class="rounded-2xl border border-line bg-surface p-4 shadow-card">
            <div class="flex items-center justify-between text-[0.75rem] text-ink-3">
              <span>稳定性健康评分</span>
              <Activity :size="14" :class="healthColor" />
            </div>
            <div class="mt-2 flex items-baseline gap-1.5">
              <span class="font-display text-3xl font-bold" :class="healthColor">
                {{ analysis.stats.healthScore }}
              </span>
              <span class="font-mono text-[0.75rem] text-ink-3">/ 100</span>
            </div>
            <p class="mt-1 text-[0.6875rem] text-ink-3">综合 Skippable 率与类稳定度</p>
          </div>

          <div class="rounded-2xl border border-line bg-surface p-4 shadow-card">
            <div class="flex items-center justify-between text-[0.75rem] text-ink-3">
              <span>Skippable 跳过率</span>
              <CheckCircle2 :size="14" class="text-teal" />
            </div>
            <div class="mt-2 flex items-baseline gap-1.5">
              <span class="font-display text-3xl font-bold text-ink">
                {{ analysis.stats.skippableRate }}%
              </span>
            </div>
            <p class="mt-1 font-mono text-[0.6875rem] text-ink-3">
              {{ analysis.stats.skippableCount }} / {{ analysis.stats.restartableCount }} restartable
            </p>
          </div>

          <button
            class="rounded-2xl border border-line bg-surface p-4 text-left shadow-card transition-colors hover:border-rose/40"
            @click="composableFilter = 'high-risk'; activeTab = 'composables'"
          >
            <div class="flex items-center justify-between text-[0.75rem] text-ink-3">
              <span>{{ analysis.stats.highRiskCount > 0 ? '高危不可跳过' : '含 Unstable 参数' }}</span>
              <ShieldAlert :size="14" class="text-rose" />
            </div>
            <div class="mt-2 flex items-baseline gap-1.5">
              <span
                class="font-display text-3xl font-bold"
                :class="
                  analysis.stats.highRiskCount + analysis.stats.strongSkippingUnstableCount > 0
                    ? 'text-rose'
                    : 'text-teal'
                "
              >
                {{ analysis.stats.highRiskCount + analysis.stats.strongSkippingUnstableCount }}
              </span>
              <span class="font-mono text-[0.7188rem] text-ink-3">个 Composable</span>
            </div>
            <p class="mt-1 flex items-center gap-1 text-[0.6875rem] text-accent-ink">
              {{
                analysis.stats.highRiskCount === 0 && analysis.stats.strongSkippingUnstableCount > 0
                  ? 'Strong Skipping 下按 === 比较'
                  : '点击立即排查'
              }}
              <ArrowRight :size="11" />
            </p>
          </button>

          <button
            class="rounded-2xl border border-line bg-surface p-4 text-left shadow-card transition-colors hover:border-amber/40"
            @click="classFilter = 'root-cause'; activeTab = 'classes'"
          >
            <div class="flex items-center justify-between text-[0.75rem] text-ink-3">
              <span>根因类 / 连坐类</span>
              <Boxes :size="14" class="text-amber" />
            </div>
            <div class="mt-2 flex items-baseline gap-1.5 font-display text-3xl font-bold">
              <span class="text-rose">{{ analysis.stats.rootCauseClassCount }}</span>
              <span class="text-[1.125rem] font-normal text-ink-3">/</span>
              <span class="text-amber">{{ analysis.stats.victimClassCount }}</span>
            </div>
            <p class="mt-1 text-[0.6875rem] text-ink-3">优先修根因类，连坐类自动恢复</p>
          </button>
        </div>

        <!-- Deep Diagnostics Strip: Strong Skipping + Hidden Traps -->
        <div class="grid grid-cols-1 gap-3 md:grid-cols-3">
          <div class="rounded-2xl border border-line bg-surface p-4 shadow-card">
            <div class="flex items-center justify-between text-[0.75rem] font-medium text-ink-2">
              <span class="flex items-center gap-1.5"><Zap :size="13" class="text-amber" /> Strong Skipping 评估</span>
              <span class="font-mono text-[0.6875rem] text-ink-3">Kotlin 2.0.20+</span>
            </div>
            <div class="mt-2.5 flex items-center gap-3 font-mono text-[0.7813rem]">
              <span class="rounded-lg bg-teal-soft px-2 py-1 text-teal">
                可缓解 {{ analysis.stats.strongSkippingHelpedCount }} 个
              </span>
              <span class="rounded-lg bg-rose/10 px-2 py-1 text-rose">
                仍需改代码 {{ analysis.stats.strongSkippingStillRiskyCount }} 个
              </span>
            </div>
            <p class="mt-2 text-[0.7188rem] leading-relaxed text-ink-3">
              含可变集合或 var 属性的对象每次易生成新引用，开启 Strong Skipping 仍会触发重组。
            </p>
          </div>

          <button
            class="rounded-2xl border border-line bg-surface p-4 text-left shadow-card transition-colors hover:border-amber/40"
            @click="composableFilter = 'dynamic'; activeTab = 'composables'"
          >
            <div class="flex items-center justify-between text-[0.75rem] font-medium text-ink-2">
              <span class="flex items-center gap-1.5"><AlertTriangle :size="13" class="text-amber" /> @dynamic 动态默认值</span>
              <span class="font-mono text-[0.6875rem] text-accent-ink">查看 →</span>
            </div>
            <div class="mt-2 font-display text-2xl font-bold" :class="analysis.stats.dynamicDefaultCount ? 'text-amber' : 'text-teal'">
              {{ analysis.stats.dynamicDefaultCount }} <span class="text-[0.75rem] font-normal text-ink-3">个函数</span>
            </div>
            <p class="mt-1.5 text-[0.7188rem] leading-relaxed text-ink-3">
              默认参数标记为 <code class="font-mono">@dynamic</code> 时会在每次重组重新求值，隐藏开销大。
            </p>
          </button>

          <div class="rounded-2xl border border-line bg-surface p-4 shadow-card">
            <div class="flex items-center justify-between text-[0.75rem] font-medium text-ink-2">
              <span class="flex items-center gap-1.5"><Layers :size="13" class="text-accent" /> 结构复杂度体检</span>
              <span class="font-mono text-[0.6875rem] text-ink-3">{{ analysis.stats.hasCsvMetrics ? '含 CSV 指标' : '可拖入 .csv' }}</span>
            </div>
            <div class="mt-2.5 flex flex-wrap items-center gap-2 font-mono text-[0.75rem]">
              <span class="rounded-lg border border-line bg-surface-2 px-2 py-1 text-ink-2">
                超多参数(&gt;8)：<strong>{{ analysis.stats.paramBloatCount }}</strong>
              </span>
              <span class="rounded-lg border border-line bg-surface-2 px-2 py-1 text-ink-2">
                大 Group(≥20)：<strong>{{ analysis.stats.largeGroupCount }}</strong>
              </span>
            </div>
            <p class="mt-2 text-[0.7188rem] leading-relaxed text-ink-3">
              超大 Composable 或过多参数会增大 $changed 位掩码与 SlotTable 开销，建议拆分。
            </p>
          </div>
        </div>

        <!-- Distribution + Root Cause ROI Ranking -->
        <div class="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <section class="rounded-2xl border border-line bg-surface p-5 shadow-card lg:col-span-5">
            <h3 class="mb-4 font-display text-[0.875rem] font-bold">模块稳定性分布</h3>

            <div class="space-y-4">
              <div>
                <div class="mb-1.5 flex items-center justify-between text-[0.75rem]">
                  <span class="text-ink-2">Composable 可跳过占比</span>
                  <span class="font-mono font-semibold text-ink">{{ analysis.stats.skippableRate }}%</span>
                </div>
                <div class="flex h-3 overflow-hidden rounded-full bg-surface-2">
                  <div
                    class="bg-teal transition-all"
                    :style="{ width: `${analysis.stats.skippableRate}%` }"
                  />
                  <div
                    class="bg-rose/80 transition-all"
                    :style="{ width: `${Math.max(0, 100 - analysis.stats.skippableRate)}%` }"
                  />
                </div>
                <div class="mt-1.5 flex items-center justify-between font-mono text-[0.6875rem] text-ink-3">
                  <span class="text-teal">● 可跳过 {{ analysis.stats.skippableCount }}</span>
                  <span class="text-rose">● 不可跳过 {{ analysis.stats.highRiskCount }}</span>
                </div>
              </div>

              <div v-if="analysis.stats.totalClasses > 0">
                <div class="mb-1.5 flex items-center justify-between text-[0.75rem]">
                  <span class="text-ink-2">Class 稳定性构成</span>
                  <span class="font-mono text-ink-3">{{ analysis.stats.totalClasses }} 个类</span>
                </div>
                <div class="flex h-3 overflow-hidden rounded-full bg-surface-2">
                  <div
                    class="bg-teal"
                    :style="{ width: `${(analysis.stats.stableClasses / analysis.stats.totalClasses) * 100}%` }"
                  />
                  <div
                    class="bg-amber"
                    :style="{ width: `${(analysis.stats.runtimeClasses / analysis.stats.totalClasses) * 100}%` }"
                  />
                  <div
                    class="bg-rose/80"
                    :style="{ width: `${(analysis.stats.unstableClasses / analysis.stats.totalClasses) * 100}%` }"
                  />
                </div>
                <div class="mt-1.5 flex flex-wrap items-center gap-3 font-mono text-[0.6875rem] text-ink-3">
                  <span class="text-teal">● Stable {{ analysis.stats.stableClasses }}</span>
                  <span class="text-amber">● Runtime {{ analysis.stats.runtimeClasses }}</span>
                  <span class="text-rose">● Unstable {{ analysis.stats.unstableClasses }}</span>
                </div>
              </div>
            </div>
          </section>

          <!-- Root Cause ROI Ranking -->
          <section class="rounded-2xl border border-line bg-surface p-5 shadow-card lg:col-span-7">
            <div class="mb-3 flex items-center justify-between gap-2">
              <h3 class="flex items-center gap-1.5 font-display text-[0.875rem] font-bold">
                <GitBranch :size="15" class="text-accent" />
                优先修复清单（按传递影响面 ROI 排序）
              </h3>
              <span class="font-mono text-[0.6875rem] text-ink-3">先修谁最划算</span>
            </div>

            <div v-if="!analysis.rootCauseRanking.length" class="py-8 text-center text-[0.8125rem] text-teal">
              <CheckCircle2 :size="24" class="mx-auto mb-1.5" />
              未发现拖累重组的根因类型，表现优秀！
            </div>

            <div v-else class="space-y-2">
              <div
                v-for="(item, idx) in analysis.rootCauseRanking"
                :key="item.name"
                class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface-2/70 px-3.5 py-2.5"
              >
                <div class="min-w-0 flex-1">
                  <div class="flex flex-wrap items-center gap-2">
                    <span class="font-mono text-[0.6875rem] font-bold text-ink-3">#{{ idx + 1 }}</span>
                    <span class="truncate font-mono text-[0.8125rem] font-semibold text-ink">{{ item.name }}</span>
                    <span
                      class="rounded-full border px-1.5 py-0.5 font-mono text-[0.6875rem] font-medium"
                      :class="roleLabel(item.role).cls"
                    >
                      {{ roleLabel(item.role).text }}
                    </span>
                  </div>
                  <p class="mt-0.5 text-[0.7188rem] text-ink-2">{{ item.directReason }}</p>
                  <p class="mt-0.5 font-mono text-[0.6875rem] text-ink-3">
                    连锁解锁 {{ item.impactedComposableCount }} 个 Composable
                    <span v-if="item.impactedClassCount > 0"> · {{ item.impactedClassCount }} 个上层类</span>
                  </p>
                </div>
                <div class="flex shrink-0 items-center gap-1.5">
                  <button
                    v-if="item.inClassesReport"
                    class="rounded-lg border border-line bg-surface px-2.5 py-1 text-[0.7188rem] text-accent-ink hover:border-accent/40"
                    @click="jumpToClass(item.name)"
                  >
                    看类字段
                  </button>
                  <button
                    class="rounded-lg border border-line bg-surface px-2.5 py-1 text-[0.7188rem] text-ink-2 hover:border-accent/40 hover:text-ink"
                    @click="composableFilter = 'high-risk'; composableQuery = item.name; activeTab = 'composables'"
                  >
                    筛函数
                  </button>
                </div>
              </div>
            </div>
          </section>
        </div>

        <!-- Multi-Module Health Breakdown -->
        <section
          v-if="analysis.moduleSummaries.length > 0"
          class="rounded-2xl border border-line bg-surface p-5 shadow-card"
        >
          <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 class="flex items-center gap-1.5 font-display text-[0.875rem] font-bold">
              <Layers :size="15" class="text-teal" />
              多模块健康度排行（按风险从高到低）
            </h3>
            <span class="font-mono text-[0.6875rem] text-ink-3">
              P0 严重 {{ analysis.stats.p0Count }} · P1 警告 {{ analysis.stats.p1Count }} · P2 提示 {{ analysis.stats.p2Count }}
            </span>
          </div>
          <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            <button
              v-for="mod in analysis.moduleSummaries"
              :key="mod.moduleName"
              class="rounded-xl border border-line bg-surface-2/60 p-3.5 text-left transition-colors hover:border-accent/40"
              @click="selectedModule = mod.moduleName; composableFilter = mod.p0Count ? 'p0' : 'high-risk'; activeTab = 'composables'"
            >
              <div class="flex items-center justify-between gap-2">
                <span class="truncate font-mono text-[0.8125rem] font-bold text-ink">{{ mod.moduleName }}</span>
                <span
                  class="rounded-full px-2 py-0.5 font-mono text-[0.6875rem] font-semibold"
                  :class="
                    mod.healthScore >= 85
                      ? 'bg-teal-soft text-teal'
                      : mod.healthScore >= 60
                        ? 'bg-amber/15 text-amber'
                        : 'bg-rose/15 text-rose'
                  "
                >
                  {{ mod.healthScore }} 分
                </span>
              </div>
              <div class="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-surface">
                <div
                  class="h-full rounded-full"
                  :class="mod.healthScore >= 85 ? 'bg-teal' : mod.healthScore >= 60 ? 'bg-amber' : 'bg-rose'"
                  :style="{ width: `${mod.healthScore}%` }"
                />
              </div>
              <div class="mt-2 flex flex-wrap items-center gap-2 font-mono text-[0.6875rem] text-ink-3">
                <span>Skip {{ mod.skippableRate }}%</span>
                <span v-if="mod.p0Count" class="text-rose">P0×{{ mod.p0Count }}</span>
                <span v-if="mod.p1Count" class="text-amber">P1×{{ mod.p1Count }}</span>
                <span class="ml-auto">{{ mod.totalComposables }} 函数</span>
              </div>
            </button>
          </div>
        </section>
      </div>

      <!-- ==================== TAB 2: COMPOSABLES ==================== -->
      <div v-else-if="activeTab === 'composables'" class="space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-surface p-3.5 shadow-card">
          <div class="flex flex-wrap items-center gap-1.5">
            <button
              v-for="f in [
                { id: 'p0', label: `P0 严重 (${analysis.stats.p0Count})` },
                { id: 'high-risk', label: `含 Unstable (${analysis.stats.highRiskCount + analysis.stats.strongSkippingUnstableCount})` },
                { id: 'dynamic', label: `@dynamic (${analysis.stats.dynamicDefaultCount})` },
                { id: 'all', label: `全部 (${analysis.stats.totalComposables})` },
                { id: 'skippable', label: `可跳过 (${analysis.stats.skippableCount})` },
                { id: 'runtime', label: '含 Runtime' },
              ]"
              :key="f.id"
              class="rounded-lg border px-2.5 py-1 text-[0.75rem] font-medium transition-colors"
              :class="
                composableFilter === f.id
                  ? 'border-accent/40 bg-accent-soft text-accent-ink'
                  : 'border-line bg-surface-2 text-ink-2 hover:text-ink'
              "
              @click="composableFilter = f.id as typeof composableFilter"
            >
              {{ f.label }}
            </button>

            <select
              v-if="analysis.moduleSummaries.length > 1"
              v-model="selectedModule"
              class="rounded-lg border border-line bg-surface-2 px-2.5 py-1 font-mono text-[0.75rem] text-ink outline-none"
            >
              <option value="all">全部模块 ({{ analysis.moduleSummaries.length }})</option>
              <option v-for="m in analysis.moduleSummaries" :key="m.moduleName" :value="m.moduleName">
                {{ m.moduleName }} ({{ m.totalComposables }})
              </option>
            </select>
          </div>

          <div class="relative w-full sm:w-64">
            <Search :size="14" class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-3" />
            <input
              v-model="composableQuery"
              class="w-full rounded-lg border border-line bg-surface-2 py-1.5 pl-8 pr-7 text-[0.7813rem] text-ink outline-none focus:border-accent/50"
              placeholder="搜函数名、包名或参数类型…"
            />
            <button
              v-if="composableQuery"
              class="absolute right-2 top-1/2 -translate-y-1/2 text-ink-3 hover:text-ink"
              @click="composableQuery = ''"
            >
              <X :size="13" />
            </button>
          </div>
        </div>

        <div v-if="!filteredComposables.length" class="rounded-2xl border border-dashed border-line bg-surface py-12 text-center text-[0.8125rem] text-ink-3">
          当前筛选条件下没有匹配的 Composable 函数
        </div>

        <div v-else class="space-y-2">
          <!-- Compact Toolbar & Pagination Header -->
          <div class="flex flex-wrap items-center justify-between gap-2 px-1 text-[0.7188rem] text-ink-3">
            <span class="font-mono">
              显示第 {{ (Math.min(composablePage, composableTotalPages) - 1) * PAGE_SIZE + 1 }}–{{
                Math.min(Math.min(composablePage, composableTotalPages) * PAGE_SIZE, filteredComposables.length)
              }}
              / 共 {{ filteredComposables.length }} 项（点击单行展开参数与建议）
            </span>
            <div class="flex items-center gap-2">
              <button class="hover:text-accent-ink" @click="expandAllCurrentComposables(true)">展开本页</button>
              <span>·</span>
              <button class="hover:text-accent-ink" @click="expandAllCurrentComposables(false)">收起本页</button>
            </div>
          </div>

          <article
            v-for="fn in pagedComposables"
            :key="fn.uid"
            class="overflow-hidden rounded-xl border bg-surface shadow-card transition-colors"
            :class="fn.severity === 'P0' ? 'border-rose/35' : fn.isHighRisk ? 'border-amber/35' : 'border-line'"
          >
            <!-- Compact Clickable Row Header -->
            <button
              type="button"
              class="flex w-full flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-left transition-colors hover:bg-surface-2/60"
              @click="toggleComposableExpand(fn.uid)"
            >
              <div class="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                <ChevronUp v-if="expandedComposables[fn.uid]" :size="14" class="shrink-0 text-ink-3" />
                <ChevronDown v-else :size="14" class="shrink-0 text-ink-3" />
                <span
                  v-if="fn.severity !== 'OK'"
                  class="shrink-0 rounded-md border px-1.5 py-0.5 font-mono text-[0.6875rem] font-bold"
                  :class="severityBadge(fn.severity).cls"
                >
                  {{ severityBadge(fn.severity).text }}
                </span>
                <span class="font-mono text-[0.8125rem] font-bold text-ink">
                  {{ splitShortName(fn.name).shortName }}
                </span>
                <span
                  v-if="splitShortName(fn.name).pkgPath || fn.packageName"
                  class="hidden max-w-[260px] truncate font-mono text-[0.6875rem] text-ink-3 xl:inline"
                  :title="splitShortName(fn.name).pkgPath || fn.packageName"
                >
                  {{ splitShortName(fn.name).pkgPath || fn.packageName }}
                </span>
                <span
                  v-if="analysis.moduleSummaries.length > 1"
                  class="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[0.6875rem] text-ink-3"
                >
                  :{{ fn.moduleName }}
                </span>
                <span
                  v-if="fn.isHighRisk"
                  class="rounded-full border border-rose/35 bg-rose/10 px-1.5 py-0.5 font-mono text-[0.6875rem] font-semibold text-rose"
                >
                  不可跳过
                </span>
                <span
                  v-else-if="fn.skippable"
                  class="rounded-full border border-teal/30 bg-teal-soft px-1.5 py-0.5 font-mono text-[0.6875rem] font-medium text-teal"
                >
                  skippable
                </span>
                <span
                  v-if="fn.isHighRisk && fn.strongSkippingVerdict === 'still-risky'"
                  class="rounded-full border border-rose/30 bg-rose/5 px-1.5 py-0.5 font-mono text-[0.6875rem] text-rose"
                  title="含可变集合或 var 属性，开启 Strong Skipping 后仍易因引用变化触发重组"
                >
                  Strong Skipping 仍易重组
                </span>
                <span
                  v-else-if="fn.isHighRisk && fn.strongSkippingVerdict === 'likely-helped'"
                  class="rounded-full border border-teal/30 bg-teal-soft/60 px-1.5 py-0.5 font-mono text-[0.6875rem] text-teal"
                  title="若传入对象引用稳定，开启 Strong Skipping 后可通过实例比较跳过"
                >
                  Strong Skipping 可缓解
                </span>
                <span
                  v-if="fn.dynamicDefaults.length"
                  class="rounded-full border border-amber/35 bg-amber/10 px-1.5 py-0.5 font-mono text-[0.6875rem] font-medium text-amber"
                >
                  @dynamic ×{{ fn.dynamicDefaults.length }}
                </span>
              </div>

              <div class="flex shrink-0 items-center gap-2 font-mono text-[0.6875rem] text-ink-3">
                <span
                  v-if="fn.csvMetrics"
                  class="rounded border px-1.5 py-0.5 text-[0.6875rem]"
                  :class="
                    fn.csvMetrics.groups >= 20
                      ? 'border-amber/35 bg-amber/10 text-amber'
                      : 'border-line bg-surface-2 text-ink-3'
                  "
                >
                  {{ fn.csvMetrics.groups }}g · {{ fn.csvMetrics.calls }}c
                </span>
                <span>{{ fn.params.length }} 参数</span>
              </div>
            </button>

            <!-- Collapsible Detail Body -->
            <div v-if="expandedComposables[fn.uid]" class="border-t border-line/70 px-4 pb-3.5 pt-3">
              <p
                v-if="splitShortName(fn.name).pkgPath || fn.packageName"
                class="mb-2 break-all font-mono text-[0.6875rem] text-ink-3"
              >
                {{ fn.packageName ? `${fn.packageName}.${splitShortName(fn.name).shortName}` : fn.name }}
              </p>

            <!-- Parameter List -->
            <div v-if="fn.params.length" class="mt-3 space-y-1.5">
              <div
                v-for="p in fn.params"
                :key="`${fn.name}-${p.name}`"
                class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface-2/60 px-3 py-1.5 font-mono text-[0.75rem]"
              >
                <div class="flex flex-wrap items-center gap-2">
                  <span
                    class="rounded border px-1.5 py-0.5 text-[0.6875rem] font-semibold"
                    :class="paramBadgeClass(p.stability)"
                  >
                    {{ p.stability }}
                  </span>
                  <span class="font-medium text-ink">{{ p.name }}:</span>
                  <button
                    v-if="classNameSet.has(p.baseTypeName)"
                    class="underline decoration-dotted underline-offset-2 hover:text-accent-ink"
                    :class="p.stability === 'unstable' ? 'text-rose' : 'text-ink-2'"
                    title="点击跳转到类稳定性溯源"
                    @click="jumpToClass(p.baseTypeName)"
                  >
                    {{ p.type }}
                  </button>
                  <span v-else :class="p.stability === 'unstable' ? 'text-rose' : 'text-ink-2'">
                    {{ p.type }}
                  </span>
                </div>

                <div class="flex items-center gap-2">
                  <span
                    v-if="p.defaultExpr"
                    class="rounded px-1.5 py-0.5 text-[0.6875rem]"
                    :class="
                      p.defaultKind === 'dynamic'
                        ? 'bg-amber/15 font-medium text-amber'
                        : 'text-ink-3'
                    "
                  >
                    = {{ p.defaultExpr }}
                  </span>
                  <button
                    v-if="classNameSet.has(p.baseTypeName) && p.stability !== 'stable'"
                    class="inline-flex items-center gap-0.5 rounded bg-surface px-1.5 py-0.5 text-[0.6875rem] text-accent-ink hover:underline"
                    @click="jumpToClass(p.baseTypeName)"
                  >
                    溯源类 <ArrowRight :size="10" />
                  </button>
                </div>
              </div>
            </div>

            <!-- Transitive Stability Propagation Chains -->
            <div
              v-if="fn.rootCauseChains.length"
              class="mt-3 rounded-xl border border-rose/20 bg-rose/5 p-3"
            >
              <div class="mb-1.5 flex items-center gap-1.5 text-[0.7188rem] font-semibold text-rose">
                <GitBranch :size="12" /> 不稳定性传递链（直达根因）
              </div>
              <div class="space-y-1.5">
                <div
                  v-for="(chain, ci) in fn.rootCauseChains"
                  :key="ci"
                  class="flex flex-wrap items-center gap-1 font-mono text-[0.7188rem]"
                >
                  <template v-for="(node, ni) in chain" :key="`${ci}-${ni}`">
                    <button
                      v-if="classNameSet.has(node)"
                      class="rounded border border-rose/25 bg-surface px-1.5 py-0.5 text-rose hover:border-accent/50 hover:text-accent-ink"
                      @click="jumpToClass(node)"
                    >
                      {{ node }}
                    </button>
                    <span
                      v-else
                      class="rounded px-1.5 py-0.5"
                      :class="
                        ni === chain.length - 1
                          ? 'bg-rose/15 font-semibold text-rose'
                          : 'bg-surface text-ink-2'
                      "
                    >
                      {{ node }}
                    </span>
                    <ArrowRight v-if="ni < chain.length - 1" :size="11" class="text-ink-3" />
                  </template>
                </div>
              </div>
            </div>

            <!-- Actionable Suggestions -->
            <div
              v-if="fn.suggestions.length"
              class="mt-3 rounded-xl border border-amber/25 bg-amber/5 p-3"
            >
              <div class="mb-1.5 flex items-center gap-1.5 text-[0.7188rem] font-semibold text-amber">
                <Wrench :size="12" /> 优化建议
              </div>
              <ul class="space-y-1 text-[0.75rem] leading-relaxed text-ink-2">
                <li v-for="(tip, idx) in fn.suggestions" :key="idx">• {{ tip }}</li>
              </ul>
            </div>
            </div>
          </article>

          <!-- Pagination Footer -->
          <div
            v-if="composableTotalPages > 1"
            class="flex items-center justify-center gap-3 pt-2 font-mono text-[0.75rem]"
          >
            <button
              :disabled="composablePage <= 1"
              class="rounded-lg border border-line bg-surface px-3 py-1.5 text-ink-2 hover:border-accent/40 hover:text-accent-ink disabled:opacity-40"
              @click="composablePage = Math.max(1, composablePage - 1)"
            >
              上一页
            </button>
            <span class="text-ink-3">
              {{ Math.min(composablePage, composableTotalPages) }} / {{ composableTotalPages }} 页
            </span>
            <button
              :disabled="composablePage >= composableTotalPages"
              class="rounded-lg border border-line bg-surface px-3 py-1.5 text-ink-2 hover:border-accent/40 hover:text-accent-ink disabled:opacity-40"
              @click="composablePage = Math.min(composableTotalPages, composablePage + 1)"
            >
              下一页
            </button>
          </div>
        </div>
      </div>

      <!-- ==================== TAB 3: CLASSES ==================== -->
      <div v-else-if="activeTab === 'classes'" class="space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-surface p-3.5 shadow-card">
          <div class="flex flex-wrap gap-1.5">
            <button
              v-for="f in [
                { id: 'root-cause', label: `根因类 (${analysis.stats.rootCauseClassCount})` },
                { id: 'victim', label: `连坐类 (${analysis.stats.victimClassCount})` },
                { id: 'unreferenced', label: `未参与重组 (${analysis.stats.unreferencedClassCount})` },
                { id: 'unstable', label: `全部 Unstable (${analysis.stats.unstableClasses})` },
                { id: 'runtime', label: `Runtime (${analysis.stats.runtimeClasses})` },
                { id: 'stable', label: `Stable (${analysis.stats.stableClasses})` },
                { id: 'all', label: `全部 (${analysis.stats.totalClasses})` },
              ]"
              :key="f.id"
              class="rounded-lg border px-2.5 py-1 text-[0.75rem] font-medium transition-colors"
              :class="
                classFilter === f.id
                  ? 'border-accent/40 bg-accent-soft text-accent-ink'
                  : 'border-line bg-surface-2 text-ink-2 hover:text-ink'
              "
              @click="classFilter = f.id as typeof classFilter"
            >
              {{ f.label }}
            </button>
          </div>

          <div class="relative w-full sm:w-64">
            <Search :size="14" class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-3" />
            <input
              v-model="classQuery"
              class="w-full rounded-lg border border-line bg-surface-2 py-1.5 pl-8 pr-7 text-[0.7813rem] text-ink outline-none focus:border-accent/50"
              placeholder="搜类名或字段名…"
            />
            <button
              v-if="classQuery"
              class="absolute right-2 top-1/2 -translate-y-1/2 text-ink-3 hover:text-ink"
              @click="classQuery = ''; highlightedClass = ''"
            >
              <X :size="13" />
            </button>
          </div>
        </div>

        <div v-if="!filteredClasses.length" class="rounded-2xl border border-dashed border-line bg-surface py-12 text-center text-[0.8125rem] text-ink-3">
          {{ analysis.classes.length ? '当前筛选条件下没有匹配的类' : '尚未导入 *-classes.txt 报告文件' }}
        </div>

        <div v-else class="space-y-2">
          <!-- Compact Toolbar -->
          <div class="flex flex-wrap items-center justify-between gap-2 px-1 text-[0.7188rem] text-ink-3">
            <span class="font-mono">
              显示第 {{ (Math.min(classPage, classTotalPages) - 1) * PAGE_SIZE + 1 }}–{{
                Math.min(Math.min(classPage, classTotalPages) * PAGE_SIZE, filteredClasses.length)
              }}
              / 共 {{ filteredClasses.length }} 个类（点击单行展开字段与建议）
            </span>
            <div class="flex items-center gap-2">
              <button class="hover:text-accent-ink" @click="expandAllCurrentClasses(true)">展开本页</button>
              <span>·</span>
              <button class="hover:text-accent-ink" @click="expandAllCurrentClasses(false)">收起本页</button>
            </div>
          </div>

          <article
            v-for="cls in pagedClasses"
            :key="`${cls.moduleName}::${cls.name}`"
            class="overflow-hidden rounded-xl border bg-surface shadow-card transition-all"
            :class="
              highlightedClass && extractBaseTypeName(cls.name) === highlightedClass
                ? 'border-accent ring-2 ring-accent/20'
                : cls.role === 'unreferenced'
                  ? 'border-line opacity-80'
                  : cls.stability === 'unstable'
                    ? 'border-rose/30'
                    : 'border-line'
            "
          >
            <button
              type="button"
              class="flex w-full flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-left transition-colors hover:bg-surface-2/60"
              @click="toggleClassExpand(`${cls.moduleName}::${cls.name}`)"
            >
              <div class="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                <ChevronUp v-if="expandedClasses[`${cls.moduleName}::${cls.name}`]" :size="14" class="shrink-0 text-ink-3" />
                <ChevronDown v-else :size="14" class="shrink-0 text-ink-3" />
                <span class="font-mono text-[0.8125rem] font-bold text-ink">
                  {{ splitShortName(cls.name).shortName }}
                </span>
                <span
                  v-if="splitShortName(cls.name).pkgPath"
                  class="hidden max-w-[260px] truncate font-mono text-[0.6875rem] text-ink-3 xl:inline"
                  :title="splitShortName(cls.name).pkgPath"
                >
                  {{ splitShortName(cls.name).pkgPath }}
                </span>
                <span
                  v-if="analysis.moduleSummaries.length > 1"
                  class="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[0.6875rem] text-ink-3"
                >
                  :{{ cls.moduleName }}
                </span>
                <span
                  class="rounded-full border px-1.5 py-0.5 font-mono text-[0.6875rem] font-semibold"
                  :class="classBadgeClass(cls.stability)"
                >
                  {{ cls.stability }}
                </span>
                <span
                  v-if="cls.stability !== 'stable'"
                  class="rounded-full border px-1.5 py-0.5 font-mono text-[0.6875rem] font-medium"
                  :class="roleLabel(cls.role).cls"
                >
                  {{ roleLabel(cls.role).text }}
                </span>
              </div>
              <span class="shrink-0 font-mono text-[0.6875rem] text-ink-3">{{ cls.fields.length }} 字段</span>
            </button>

            <div
              v-if="expandedClasses[`${cls.moduleName}::${cls.name}`]"
              class="border-t border-line/70 px-4 pb-3.5 pt-3"
            >
              <p v-if="splitShortName(cls.name).pkgPath" class="mb-2 break-all font-mono text-[0.6875rem] text-ink-3">
                {{ cls.name }}
                <span v-if="cls.runtimeStability" class="ml-2 text-ink-3">· runtime = {{ cls.runtimeStability }}</span>
              </p>

            <!-- Downstream dependencies (for Victim / Both classes) -->
            <div v-if="cls.dependsOnUnstableClasses.length" class="mt-2.5 flex flex-wrap items-center gap-1.5">
              <span class="text-[0.7188rem] text-amber">被以下不稳定子类拖累：</span>
              <button
                v-for="dep in cls.dependsOnUnstableClasses"
                :key="dep"
                class="rounded-md border border-amber/35 bg-amber/10 px-2 py-0.5 font-mono text-[0.6875rem] text-amber hover:opacity-85"
                @click="jumpToClass(dep)"
              >
                {{ dep }} →
              </button>
            </div>

            <!-- Transitive Upstream Impact -->
            <div
              v-if="cls.transitiveImpactedComposables.length || cls.transitiveImpactedClasses.length"
              class="mt-2 flex flex-wrap items-center gap-1.5"
            >
              <span class="text-[0.7188rem] text-rose">
                连锁影响（{{ cls.transitiveImpactedComposables.length }} 函数
                <template v-if="cls.transitiveImpactedClasses.length"> · {{ cls.transitiveImpactedClasses.length }} 上层类</template>）：
              </span>
              <button
                v-for="parentCls in cls.transitiveImpactedClasses"
                :key="`p-${parentCls}`"
                class="rounded-md border border-amber/25 bg-amber/5 px-2 py-0.5 font-mono text-[0.6875rem] text-amber hover:bg-amber/10"
                @click="jumpToClass(parentCls)"
              >
                class {{ parentCls }}
              </button>
              <button
                v-for="fnName in cls.transitiveImpactedComposables"
                :key="fnName"
                class="rounded-md border border-rose/25 bg-rose/5 px-2 py-0.5 font-mono text-[0.6875rem] text-rose hover:bg-rose/10"
                @click="jumpToComposable(fnName)"
              >
                {{ fnName }}()
              </button>
            </div>

            <!-- Class Fields -->
            <div v-if="cls.fields.length" class="mt-3 space-y-1.5">
              <div
                v-for="f in cls.fields"
                :key="`${cls.name}-${f.name}`"
                class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface-2/60 px-3 py-1.5 font-mono text-[0.75rem]"
              >
                <div class="flex flex-wrap items-center gap-2">
                  <span
                    class="rounded border px-1.5 py-0.5 text-[0.6875rem] font-semibold"
                    :class="classBadgeClass(f.stability)"
                  >
                    {{ f.stability }}
                  </span>
                  <span
                    class="rounded px-1.5 py-0.5 text-[0.6875rem] font-semibold"
                    :class="
                      f.mutability === 'var'
                        ? 'bg-amber/15 text-amber'
                        : 'bg-surface text-ink-3'
                    "
                  >
                    {{ f.mutability }}
                  </span>
                  <span class="font-medium text-ink">{{ f.name }}:</span>
                  <button
                    v-if="classNameSet.has(f.baseTypeName) && f.baseTypeName !== cls.name"
                    class="underline decoration-dotted underline-offset-2 hover:text-accent-ink"
                    :class="f.stability === 'unstable' ? 'text-rose' : 'text-ink-2'"
                    @click="jumpToClass(f.baseTypeName)"
                  >
                    {{ f.type }}
                  </button>
                  <span v-else :class="f.stability === 'unstable' ? 'text-rose' : 'text-ink-2'">{{ f.type }}</span>
                </div>
                <span v-if="f.mutability === 'var'" class="text-[0.6875rem] text-amber">
                  可变属性会破坏类稳定性
                </span>
              </div>
            </div>

            <!-- Suggestions -->
            <div
              v-if="cls.suggestions.length"
              class="mt-3 rounded-xl border border-amber/25 bg-amber/5 p-3"
            >
              <div class="mb-1.5 flex items-center gap-1.5 text-[0.7188rem] font-semibold text-amber">
                <Wrench :size="12" /> 修复建议
              </div>
              <ul class="space-y-1 text-[0.75rem] leading-relaxed text-ink-2">
                <li v-for="(tip, idx) in cls.suggestions" :key="idx">• {{ tip }}</li>
              </ul>
            </div>
            </div>
          </article>

          <!-- Pagination Footer -->
          <div
            v-if="classTotalPages > 1"
            class="flex items-center justify-center gap-3 pt-2 font-mono text-[0.75rem]"
          >
            <button
              :disabled="classPage <= 1"
              class="rounded-lg border border-line bg-surface px-3 py-1.5 text-ink-2 hover:border-accent/40 hover:text-accent-ink disabled:opacity-40"
              @click="classPage = Math.max(1, classPage - 1)"
            >
              上一页
            </button>
            <span class="text-ink-3">
              {{ Math.min(classPage, classTotalPages) }} / {{ classTotalPages }} 页
            </span>
            <button
              :disabled="classPage >= classTotalPages"
              class="rounded-lg border border-line bg-surface px-3 py-1.5 text-ink-2 hover:border-accent/40 hover:text-accent-ink disabled:opacity-40"
              @click="classPage = Math.min(classTotalPages, classPage + 1)"
            >
              下一页
            </button>
          </div>
        </div>
      </div>

      <!-- ==================== TAB 4: RUNTIME HOTSPOTS ==================== -->
      <div v-else-if="activeTab === 'runtime'" class="space-y-4">
        <section class="rounded-2xl border border-line bg-surface p-5 shadow-card">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 class="flex items-center gap-1.5 font-display text-[0.875rem] font-bold">
                <Flame :size="15" class="text-rose" />
                运行时重组热点 × 静态稳定性联合诊断
              </h3>
              <p class="mt-0.5 text-[0.75rem] text-ink-3">
                粘贴 Logcat 中的 <code class="font-mono">[ComposeTrack]</code>、Rebugger 或 <code class="font-mono">Recomposing</code> 日志，自动计算每秒重组风暴并与静态报告交叉定级（P0 / P1 / P2）。
              </p>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <button
                class="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface-2 px-3 py-1.5 text-[0.75rem] text-ink-2 hover:border-accent/40 hover:text-accent-ink"
                @click="showTrackerSnippet = !showTrackerSnippet"
              >
                <Code2 :size="13" />
                {{ showTrackerSnippet ? '收起埋点代码' : '获取 Debug 埋点代码' }}
              </button>
              <button
                class="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface-2 px-3 py-1.5 text-[0.75rem] text-ink-2 hover:border-accent/40 hover:text-accent-ink"
                @click="loadDemoRuntimeLog"
              >
                <Sparkles :size="13" />
                加载示例日志
              </button>
              <button
                v-if="runtimeLogText"
                class="rounded-xl border border-line bg-surface-2 px-2.5 py-1.5 text-[0.75rem] text-ink-3 hover:text-rose"
                @click="runtimeLogText = ''"
              >
                清空
              </button>
            </div>
          </div>

          <!-- Debug Kotlin Tracker Snippet -->
          <div
            v-if="showTrackerSnippet"
            class="mt-3 rounded-xl border border-accent/30 bg-surface-2/60 p-3.5"
          >
            <div class="mb-2 flex items-center justify-between">
              <span class="font-mono text-[0.7188rem] font-semibold text-ink">
                TrackRecomposition.kt（零依赖 Debug 轻量重组埋点）
              </span>
              <button
                class="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1 text-[0.7188rem] text-ink-2 hover:border-accent/40 hover:text-accent-ink"
                @click="copyText(KOTLIN_RECOMPOSITION_TRACKER_SNIPPET, 'tracker-kt')"
              >
                <Check v-if="copiedKey === 'tracker-kt'" :size="12" class="text-teal" />
                <Copy v-else :size="12" />
                {{ copiedKey === 'tracker-kt' ? '已复制 Kotlin 代码' : '复制代码' }}
              </button>
            </div>
            <pre class="max-h-60 overflow-auto rounded-lg border border-line bg-surface p-3 font-mono text-[0.7188rem] leading-relaxed text-ink">{{ KOTLIN_RECOMPOSITION_TRACKER_SNIPPET }}</pre>
          </div>

          <textarea
            v-model="runtimeLogText"
            rows="6"
            class="mt-3 w-full resize-y rounded-xl border border-line bg-surface-2 p-3 font-mono text-[0.75rem] leading-relaxed text-ink outline-none placeholder:text-ink-3 focus:border-accent/50"
            placeholder="直接粘贴 Logcat 日志，例如：&#10;12-04 20:14:01.045 14201 14201 D ComposeTrack: [ComposeTrack] tag=ProductGridCard count=2 deltaMs=33 changed=[product(引用变但值相等)]&#10;或 Rebugger: TopSearchBar recomposed because query changed"
          />
        </section>

        <!-- Runtime Summary KPIs -->
        <template v-if="runtimeAnalysis.hotspots.length">
          <div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div class="rounded-2xl border border-line bg-surface p-4 shadow-card">
              <div class="text-[0.75rem] text-ink-3">P0 致命热点</div>
              <div class="mt-1.5 font-display text-2xl font-bold text-rose">
                {{ runtimeAnalysis.p0Count }}
              </div>
              <p class="mt-0.5 text-[0.6875rem] text-ink-3">高频重组 + 不可跳过</p>
            </div>
            <div class="rounded-2xl border border-line bg-surface p-4 shadow-card">
              <div class="text-[0.75rem] text-ink-3">P1 状态粒度 / 风险</div>
              <div class="mt-1.5 font-display text-2xl font-bold text-amber">
                {{ runtimeAnalysis.p1Count }}
              </div>
              <p class="mt-0.5 text-[0.6875rem] text-ink-3">可跳过但入参高频变化</p>
            </div>
            <div class="rounded-2xl border border-line bg-surface p-4 shadow-card">
              <div class="text-[0.75rem] text-ink-3">重组风暴组件</div>
              <div class="mt-1.5 font-display text-2xl font-bold text-ink">
                {{ runtimeAnalysis.stormCount }}
              </div>
              <p class="mt-0.5 text-[0.6875rem] text-ink-3">峰值 ≥10次/秒 或高密触发</p>
            </div>
            <div class="rounded-2xl border border-line bg-surface p-4 shadow-card">
              <div class="text-[0.75rem] text-ink-3">解析日志事件</div>
              <div class="mt-1.5 font-display text-2xl font-bold text-ink">
                {{ runtimeAnalysis.totalEvents }}
              </div>
              <p class="mt-0.5 text-[0.6875rem] text-ink-3">涉及 {{ runtimeAnalysis.uniqueComposables }} 个组件</p>
            </div>
          </div>

          <!-- Hotspot Diagnosis Cards -->
          <div class="space-y-3">
            <article
              v-for="h in runtimeAnalysis.hotspots"
              :key="h.tag"
              class="rounded-2xl border bg-surface p-4 shadow-card"
              :class="h.priority === 'P0' ? 'border-rose/40' : h.priority === 'P1' ? 'border-amber/35' : 'border-line'"
            >
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="flex flex-wrap items-center gap-2">
                  <span
                    class="rounded-md border px-1.5 py-0.5 font-mono text-[0.6875rem] font-bold"
                    :class="severityBadge(h.priority).cls"
                  >
                    {{ severityBadge(h.priority).text }}
                  </span>
                  <h4 class="font-mono text-[0.875rem] font-bold text-ink">{{ h.tag }}</h4>
                  <span
                    v-if="h.isStorm"
                    class="rounded-full border border-rose/35 bg-rose/10 px-2 py-0.5 font-mono text-[0.6875rem] font-semibold text-rose"
                  >
                    重组风暴 · {{ h.peakRatePerSec }} 次/秒
                  </span>
                  <span
                    v-if="h.matchedStatic?.isHighRisk"
                    class="rounded-full border border-rose/35 bg-rose/10 px-2 py-0.5 font-mono text-[0.6875rem] text-rose"
                  >
                    静态：不可跳过
                  </span>
                  <span
                    v-else-if="h.matchedStatic?.skippable"
                    class="rounded-full border border-teal/30 bg-teal-soft px-2 py-0.5 font-mono text-[0.6875rem] text-teal"
                  >
                    静态：可跳过
                  </span>
                  <span
                    v-else
                    class="rounded-full border border-line bg-surface-2 px-2 py-0.5 font-mono text-[0.6875rem] text-ink-3"
                  >
                    未匹配静态报告
                  </span>
                </div>

                <div class="flex items-center gap-2 font-mono text-[0.7188rem] text-ink-3">
                  <span>共 {{ h.effectiveCount }} 次</span>
                  <span v-if="h.avgIntervalMs !== null">· 间隔 {{ h.avgIntervalMs }}ms</span>
                  <button
                    v-if="h.matchedStatic"
                    class="rounded-lg border border-line bg-surface-2 px-2 py-0.5 text-[0.6875rem] text-accent-ink hover:border-accent/40"
                    @click="jumpToComposable(h.matchedStatic.name)"
                  >
                    看静态靶点 →
                  </button>
                </div>
              </div>

              <!-- Top Changed Reasons -->
              <div v-if="h.topReasons.length" class="mt-2.5 flex flex-wrap items-center gap-1.5">
                <span class="text-[0.7188rem] text-ink-3">触发变化字段：</span>
                <span
                  v-for="r in h.topReasons"
                  :key="r.reason"
                  class="rounded-md border px-2 py-0.5 font-mono text-[0.6875rem]"
                  :class="
                    r.reason.includes('引用变但值相等')
                      ? 'border-rose/35 bg-rose/10 font-semibold text-rose'
                      : 'border-line bg-surface-2 text-ink-2'
                  "
                >
                  {{ r.reason }} ×{{ r.count }}
                </span>
              </div>

              <!-- Diagnosis & Prescription -->
              <div class="mt-3 rounded-xl border border-line bg-surface-2/60 p-3 text-[0.75rem] leading-relaxed">
                <p class="font-medium text-ink">{{ h.diagnosis }}</p>
                <p class="mt-1 text-ink-2">
                  <strong class="text-amber">修复处方：</strong>{{ h.prescription }}
                </p>
              </div>
            </article>
          </div>
        </template>
      </div>

      <!-- ==================== TAB 5: DIFF ==================== -->
      <div v-else class="space-y-4">
        <section class="rounded-2xl border border-line bg-surface p-5 shadow-card">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 class="flex items-center gap-1.5 font-display text-[0.875rem] font-bold">
                <GitCompare :size="15" class="text-accent" />
                导入「优化后」报告进行对比
              </h3>
              <p class="mt-0.5 text-[0.75rem] text-ink-3">
                以当前加载的报告作为基线（Before），拖入优化后的新报告（After）查看 Skippable 提升与回归项。
              </p>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <input
                ref="afterFileInputRef"
                type="file"
                multiple
                accept=".txt,.json,.csv"
                class="hidden"
                @change="onAfterFileChange"
              />
              <input
                ref="afterDirInputRef"
                type="file"
                webkitdirectory
                multiple
                class="hidden"
                @change="onAfterFileChange"
              />
              <button
                class="inline-flex items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-[0.7813rem] font-medium text-white hover:opacity-90"
                @click="afterDirInputRef?.click()"
              >
                <FolderOpen :size="13" />
                选择优化后目录
              </button>
              <button
                class="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface-2 px-3 py-2 text-[0.7813rem] text-ink-2 hover:border-accent/40 hover:text-accent-ink"
                @click="afterFileInputRef?.click()"
              >
                <Upload :size="13" />
                选择文件
              </button>
              <button
                class="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface-2 px-3 py-2 text-[0.7813rem] text-ink-2 hover:border-accent/40 hover:text-accent-ink"
                @click="loadDemoAfterReport"
              >
                <Sparkles :size="13" />
                加载优化后示例
              </button>
            </div>
          </div>

          <div
            v-if="!hasAfterReport"
            class="mt-4 flex min-h-[160px] cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed p-6 text-center transition-colors"
            :class="
              isDraggingAfter
                ? 'border-accent bg-accent-soft/50'
                : 'border-line-2 bg-surface-2/50 hover:border-accent/50'
            "
            @click="afterFileInputRef?.click()"
            @dragover.prevent="isDraggingAfter = true"
            @dragleave.prevent="isDraggingAfter = false"
            @drop.prevent="onDropAfter"
          >
            <GitCompare :size="24" class="mb-2 text-ink-3 opacity-50" />
            <p class="text-[0.8125rem] text-ink-2">将优化后的 *-composables.txt / *-classes.txt 拖到这里</p>
          </div>
        </section>

        <template v-if="diffResult">
          <div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div class="rounded-2xl border border-line bg-surface p-4 shadow-card">
              <div class="text-[0.75rem] text-ink-3">Skippable 跳过率变化</div>
              <div class="mt-2 flex items-baseline gap-2 font-mono">
                <span class="text-[0.9375rem] text-ink-3">{{ diffResult.beforeSkippableRate }}%</span>
                <ArrowRight :size="14" class="text-ink-3" />
                <span class="font-display text-2xl font-bold text-ink">{{ diffResult.afterSkippableRate }}%</span>
                <span
                  class="rounded-full px-2 py-0.5 text-[0.6875rem] font-semibold"
                  :class="
                    diffResult.rateDelta >= 0
                      ? 'bg-teal-soft text-teal'
                      : 'bg-rose/10 text-rose'
                  "
                >
                  {{ diffResult.rateDelta >= 0 ? `+${diffResult.rateDelta}%` : `${diffResult.rateDelta}%` }}
                </span>
              </div>
            </div>

            <div class="rounded-2xl border border-line bg-surface p-4 shadow-card">
              <div class="text-[0.75rem] text-ink-3">高危不可跳过数量</div>
              <div class="mt-2 flex items-baseline gap-2 font-mono">
                <span class="text-[0.9375rem] text-ink-3">{{ diffResult.beforeHighRisk }}</span>
                <ArrowRight :size="14" class="text-ink-3" />
                <span class="font-display text-2xl font-bold text-teal">{{ diffResult.afterHighRisk }}</span>
              </div>
            </div>

            <div class="rounded-2xl border border-line bg-surface p-4 shadow-card">
              <div class="text-[0.75rem] text-ink-3">修复成果</div>
              <div class="mt-2 flex items-baseline gap-3 font-mono text-[0.8125rem]">
                <span class="text-teal">+{{ diffResult.newlySkippable.length }} 函数可跳过</span>
                <span class="text-teal">+{{ diffResult.fixedClasses.length }} 类变稳定</span>
              </div>
            </div>
          </div>

          <div class="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <section class="rounded-2xl border border-teal/30 bg-surface p-4 shadow-card">
              <h4 class="mb-3 flex items-center gap-1.5 font-display text-[0.8438rem] font-bold text-teal">
                <CheckCircle2 :size="15" />
                新变为 Skippable 的 Composable ({{ diffResult.newlySkippable.length }})
              </h4>
              <div v-if="!diffResult.newlySkippable.length" class="py-4 text-[0.7813rem] text-ink-3">无变化</div>
              <ul v-else class="space-y-1.5">
                <li
                  v-for="fn in diffResult.newlySkippable"
                  :key="fn.name"
                  class="rounded-lg border border-teal/20 bg-teal-soft/40 px-3 py-2 font-mono text-[0.7813rem] text-ink"
                >
                  {{ fn.name }}
                </li>
              </ul>
            </section>

            <div class="space-y-4">
              <section class="rounded-2xl border border-teal/30 bg-surface p-4 shadow-card">
                <h4 class="mb-3 flex items-center gap-1.5 font-display text-[0.8438rem] font-bold text-teal">
                  <Boxes :size="15" />
                  已修复为 Stable 的类 ({{ diffResult.fixedClasses.length }})
                </h4>
                <div v-if="!diffResult.fixedClasses.length" class="py-4 text-[0.7813rem] text-ink-3">无变化</div>
                <ul v-else class="space-y-1.5">
                  <li
                    v-for="cls in diffResult.fixedClasses"
                    :key="cls.name"
                    class="rounded-lg border border-teal/20 bg-teal-soft/40 px-3 py-2 font-mono text-[0.7813rem] text-ink"
                  >
                    {{ cls.name }}
                  </li>
                </ul>
              </section>

              <section
                v-if="diffResult.regressedComposables.length || diffResult.newlyUnstableClasses.length"
                class="rounded-2xl border border-rose/35 bg-surface p-4 shadow-card"
              >
                <h4 class="mb-3 flex items-center gap-1.5 font-display text-[0.8438rem] font-bold text-rose">
                  <AlertTriangle :size="15" />
                  稳定性退化预警
                </h4>
                <ul class="space-y-1.5 font-mono text-[0.7813rem] text-rose">
                  <li v-for="fn in diffResult.regressedComposables" :key="fn.name">
                    • Composable 退化：{{ fn.name }}
                  </li>
                  <li v-for="cls in diffResult.newlyUnstableClasses" :key="cls.name">
                    • 新增 Unstable 类：{{ cls.name }}
                  </li>
                </ul>
              </section>
            </div>
          </div>
        </template>
      </div>
    </template>
  </ToolShell>
</template>
