<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue'
import {
  AlertTriangle,
  Check,
  Code2,
  Copy,
  Download,
  FileArchive,
  FileCode2,
  Image as ImageIcon,
  PanelRightOpen,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-vue-next'
import ToolShell from '@/components/tool-kit/ToolShell.vue'
import { getTool } from '@/core/registry/tools'
import { usePersisted } from '@/core/composables/usePersisted'
import { useToast } from '@/core/composables/useToast'
import {
  SAMPLE_SVGS,
  exportSvgToPngBlob,
  optimizeSvg,
  svgToAndroidVector,
  svgToCssDataUri,
  svgToReactTsx,
  svgToVueSfc,
} from './svg/svgEngine'
import {
  exportAndroidDrawableZip,
  exportIosImagesetZip,
  svgToComposeImageVector,
  svgToSwiftUiShape,
  toPascalCase,
  toSnakeCase,
} from './svg/mobileExport'

const tool = getTool('svg')!
const { toast } = useToast()

const state = usePersisted('tool:svg', {
  rawSvg: SAMPLE_SVGS[0].svg,
  removeComments: true,
  removeMetadata: true,
  precision: 2,
  collapseGroups: true,
  removeDimensions: false,
  useCurrentColor: false,
  minifyWhitespace: false,
  componentName: 'DevIcon',
  baseSize: 24,
})

const previewBg = ref<'checker' | 'light' | 'dark'>('checker')
const previewZoom = ref<'fit' | '1x' | '2x' | '4x'>('fit')
const previewTint = ref('#ea580c')
const exportPlatform = ref<'android' | 'ios' | 'web'>('android')
const outputTab = ref<'compose' | 'android' | 'swiftui' | 'svg' | 'vue' | 'react' | 'css'>('compose')
const iosPackMode = ref<'png-3x' | 'single-svg'>('png-3x')
const pngScale = ref<1 | 2 | 3 | 4>(2)
const isDragging = ref(false)
const copiedKey = ref('')
const exportError = ref('')
const busyExport = ref<'' | 'android-zip' | 'ios-zip' | 'png'>('')

const drawerOpen = ref(false)
const drawerTab = ref<'source' | 'code'>('source')

const fileInputRef = ref<HTMLInputElement | null>(null)
const sourceTextareaRef = ref<HTMLTextAreaElement | null>(null)

const baseSizes = [24, 32, 48, 64]
const tintSwatches = ['#111827', '#ea580c', '#0d9488', '#2563eb', '#e11d48', '#ffffff']

function openDrawer(tab: 'source' | 'code' = 'source', focusSource = false) {
  drawerTab.value = tab
  drawerOpen.value = true
  if (tab === 'source' && focusSource) {
    void nextTick(() => {
      sourceTextareaRef.value?.focus()
    })
  }
}

function closeDrawer() {
  drawerOpen.value = false
}

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape' && drawerOpen.value) {
    closeDrawer()
  }
}

function onGlobalPaste(e: ClipboardEvent) {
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
  if (/<svg[\s>]/i.test(text)) {
    e.preventDefault()
    state.rawSvg = text
    toast('已从剪贴板导入 SVG 源码')
  }
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown)
  window.addEventListener('paste', onGlobalPaste)
})

onUnmounted(() => {
  window.removeEventListener('keydown', onKeydown)
  window.removeEventListener('paste', onGlobalPaste)
})

function flashCopy(key: string, msg = '已复制到剪贴板') {
  copiedKey.value = key
  toast(msg)
  setTimeout(() => {
    if (copiedKey.value === key) copiedKey.value = ''
  }, 1500)
}

async function copyText(text: string, key: string, msg = '已复制到剪贴板') {
  try {
    await navigator.clipboard.writeText(text)
    flashCopy(key, msg)
  } catch {
    toast('复制失败', 'error')
  }
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

const pascalName = computed(() => toPascalCase(state.componentName))
const androidFileBase = computed(() => {
  const snake = toSnakeCase(state.componentName)
  return snake.startsWith('ic_') ? snake : `ic_${snake}`
})

const result = computed(() =>
  optimizeSvg(state.rawSvg, {
    removeComments: state.removeComments,
    removeMetadata: state.removeMetadata,
    precision: state.precision,
    collapseGroups: state.collapseGroups,
    removeDimensions: state.removeDimensions,
    useCurrentColor: state.useCurrentColor,
    minifyWhitespace: state.minifyWhitespace,
  }),
)

const outputCode = computed(() => {
  if (!result.value.meta.valid) return ''
  const svg = result.value.svg
  if (outputTab.value === 'compose') return svgToComposeImageVector(svg, state.componentName, state.baseSize)
  if (outputTab.value === 'android') return svgToAndroidVector(svg)
  if (outputTab.value === 'swiftui') return svgToSwiftUiShape(svg, state.componentName)
  if (outputTab.value === 'svg') return svg
  if (outputTab.value === 'vue') return svgToVueSfc(svg, state.componentName)
  if (outputTab.value === 'react') return svgToReactTsx(svg, state.componentName)
  return svgToCssDataUri(svg)
})

const outputFilename = computed(() => {
  if (outputTab.value === 'compose') return `${pascalName.value}Icon.kt`
  if (outputTab.value === 'android') return `${androidFileBase.value}.xml`
  if (outputTab.value === 'swiftui') return `${pascalName.value}Shape.swift`
  if (outputTab.value === 'svg') return `${androidFileBase.value}.svg`
  if (outputTab.value === 'vue') return `${pascalName.value}.vue`
  if (outputTab.value === 'react') return `${pascalName.value}.tsx`
  return `${androidFileBase.value}.css`
})

const outputLineCount = computed(() => (outputCode.value ? outputCode.value.split('\n').length : 0))

const previewBoxStyle = computed(() => {
  const style: Record<string, string> = {}
  if (state.useCurrentColor) {
    style.color = previewTint.value
  }
  const m = result.value.meta
  if (previewZoom.value === 'fit') {
    style.width = '210px'
    style.height = '210px'
  } else {
    const mult = previewZoom.value === '1x' ? 1 : previewZoom.value === '2x' ? 2 : 4
    style.width = `${Math.min(340, Math.max(20, Math.round(m.width * mult)))}px`
    style.height = `${Math.min(340, Math.max(20, Math.round(m.height * mult)))}px`
  }
  return style
})

const miniPreviewStyle = computed(() => {
  const style: Record<string, string> = { width: '36px', height: '36px' }
  if (state.useCurrentColor) {
    style.color = previewTint.value
  }
  return style
})

function formatBytes(b: number): string {
  if (b < 1024) return `${b} B`
  return `${(b / 1024).toFixed(2)} KB`
}

async function handleFile(file: File) {
  const text = await file.text()
  state.rawSvg = text
  const baseName = file.name.replace(/\.svg$/i, '')
  if (baseName) state.componentName = baseName
  toast(`已载入 ${file.name}`)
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

function downloadOutputCode() {
  if (!outputCode.value) return
  const blob = new Blob([outputCode.value], { type: 'text/plain;charset=utf-8' })
  triggerDownload(blob, outputFilename.value)
}

function downloadOptimizedSvg() {
  if (!result.value.meta.valid) return
  const blob = new Blob([result.value.svg], { type: 'image/svg+xml;charset=utf-8' })
  triggerDownload(blob, `${androidFileBase.value}.svg`)
}

function downloadAndroidXmlOnly() {
  if (!result.value.meta.valid) return
  const xml = svgToAndroidVector(result.value.svg)
  const blob = new Blob([xml], { type: 'application/xml;charset=utf-8' })
  triggerDownload(blob, `${androidFileBase.value}.xml`)
}

async function downloadAndroidZip() {
  if (!result.value.meta.valid) return
  exportError.value = ''
  busyExport.value = 'android-zip'
  try {
    const blob = await exportAndroidDrawableZip(result.value.svg, state.componentName, state.baseSize)
    triggerDownload(blob, `${androidFileBase.value}-android-res.zip`)
  } catch (err) {
    exportError.value = err instanceof Error ? err.message : 'Android 资源包导出失败'
  } finally {
    busyExport.value = ''
  }
}

async function downloadIosZip() {
  if (!result.value.meta.valid) return
  exportError.value = ''
  busyExport.value = 'ios-zip'
  try {
    const blob = await exportIosImagesetZip(
      result.value.svg,
      state.componentName,
      state.baseSize,
      iosPackMode.value,
      state.useCurrentColor,
    )
    triggerDownload(blob, `${pascalName.value}.imageset.zip`)
  } catch (err) {
    exportError.value = err instanceof Error ? err.message : 'iOS imageset 导出失败'
  } finally {
    busyExport.value = ''
  }
}

async function downloadPng() {
  if (!result.value.meta.valid) return
  exportError.value = ''
  busyExport.value = 'png'
  try {
    const blob = await exportSvgToPngBlob(
      result.value.svg,
      state.baseSize,
      state.baseSize,
      pngScale.value,
    )
    triggerDownload(blob, `${androidFileBase.value}@${pngScale.value}x.png`)
  } catch (err) {
    exportError.value = err instanceof Error ? err.message : 'PNG 导出失败'
  } finally {
    busyExport.value = ''
  }
}

const optChips = [
  { key: 'removeComments', label: '去注释' },
  { key: 'removeMetadata', label: '清元数据' },
  { key: 'collapseGroups', label: '折叠 <g>' },
  { key: 'useCurrentColor', label: 'currentColor' },
  { key: 'removeDimensions', label: '去宽高' },
  { key: 'minifyWhitespace', label: '单行压缩' },
] as const

const codeTabs = [
  { id: 'compose', label: 'Compose Vector' },
  { id: 'android', label: 'Android XML' },
  { id: 'swiftui', label: 'SwiftUI Shape' },
  { id: 'svg', label: '优化 SVG' },
  { id: 'vue', label: 'Vue 3' },
  { id: 'react', label: 'React TSX' },
  { id: 'css', label: 'CSS URI' },
] as const
</script>

<template>
  <ToolShell :tool="tool">
    <div class="space-y-4">
      <!-- ==================== UNIFIED TOP BAR ==================== -->
      <section class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-surface px-4 py-2.5 shadow-card">
        <div class="flex flex-wrap items-center gap-3">
          <div class="flex items-center gap-2">
            <span class="text-[0.75rem] text-ink-3">资源名</span>
            <input
              v-model="state.componentName"
              class="w-32 rounded-lg border border-line bg-surface-2 px-2.5 py-1 font-mono text-[0.7813rem] font-medium text-ink outline-none focus:border-accent/50"
              placeholder="DevIcon"
            />
          </div>

          <div class="h-4 w-px bg-line" />

          <div class="flex items-center gap-1.5">
            <span class="text-[0.75rem] text-ink-3">基准</span>
            <div class="flex rounded-lg border border-line bg-surface-2 p-0.5 font-mono text-[0.6875rem]">
              <button
                v-for="sz in baseSizes"
                :key="sz"
                class="rounded-md px-2 py-0.5 transition-colors"
                :class="
                  state.baseSize === sz
                    ? 'bg-surface font-semibold text-ink shadow-sm'
                    : 'text-ink-3 hover:text-ink'
                "
                @click="state.baseSize = sz"
              >
                {{ sz }}
              </button>
            </div>
            <span class="font-mono text-[0.6875rem] text-ink-3">dp/pt</span>
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-1.5">
          <input
            ref="fileInputRef"
            type="file"
            accept=".svg,image/svg+xml"
            class="hidden"
            @change="onFileChange"
          />
          <button
            class="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-[0.75rem] font-medium text-white shadow-sm hover:opacity-90"
            @click="fileInputRef?.click()"
          >
            <Upload :size="13" />
            上传 .svg
          </button>
          <button
            v-for="s in SAMPLE_SVGS"
            :key="s.id"
            class="inline-flex items-center gap-1 rounded-lg border border-line bg-surface-2 px-2.5 py-1.5 text-[0.7188rem] text-ink-2 transition-colors hover:border-accent/40 hover:text-accent-ink"
            @click="state.rawSvg = s.svg"
          >
            <Sparkles v-if="s.id === 'figma'" :size="11" />
            {{ s.label }}
          </button>

          <div class="mx-0.5 h-4 w-px bg-line" />

          <button
            type="button"
            class="inline-flex items-center gap-1.5 rounded-lg border border-accent/40 bg-accent-soft px-3 py-1.5 text-[0.75rem] font-medium text-accent-ink transition-colors hover:bg-accent/15"
            @click="openDrawer('source', true)"
          >
            <PanelRightOpen :size="14" />
            源码与代码
            <span
              v-if="result.meta.valid"
              class="rounded-full bg-surface/80 px-1.5 py-0.5 font-mono text-[0.625rem] text-ink-2"
            >
              {{ formatBytes(result.meta.optimizedBytes) }}
            </span>
          </button>

          <button
            v-if="state.rawSvg"
            class="rounded-lg border border-line bg-surface-2 p-1.5 text-ink-3 hover:border-rose/40 hover:text-rose"
            title="清空"
            @click="state.rawSvg = ''"
          >
            <Trash2 :size="13" />
          </button>
        </div>
      </section>

      <!-- ==================== MAIN STAGE: LARGE PREVIEW + ASSET EXPORT ==================== -->
      <div class="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <!-- Left 7 cols: Spacious Preview Stage -->
        <section
          class="flex flex-col overflow-hidden rounded-2xl border bg-surface shadow-card transition-colors lg:col-span-7 lg:min-h-[480px]"
          :class="isDragging ? 'border-accent ring-2 ring-accent/20' : 'border-line'"
          @dragover.prevent="isDragging = true"
          @dragleave.prevent="isDragging = false"
          @drop.prevent="onDropFile"
        >
          <div class="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
            <div class="flex items-center gap-2">
              <div class="flex rounded-lg border border-line bg-surface-2 p-0.5 text-[0.6875rem]">
                <button
                  v-for="bg in [
                    { id: 'checker', label: '透明' },
                    { id: 'light', label: '纯白' },
                    { id: 'dark', label: '暗黑' },
                  ]"
                  :key="bg.id"
                  class="rounded-md px-2 py-0.5 transition-colors"
                  :class="previewBg === bg.id ? 'bg-surface font-medium text-ink shadow-sm' : 'text-ink-3 hover:text-ink'"
                  @click="previewBg = bg.id as typeof previewBg"
                >
                  {{ bg.label }}
                </button>
              </div>

              <div class="flex rounded-lg border border-line bg-surface-2 p-0.5 font-mono text-[0.6875rem]">
                <button
                  v-for="z in (['fit', '1x', '2x', '4x'] as const)"
                  :key="z"
                  class="rounded-md px-2 py-0.5 transition-colors"
                  :class="previewZoom === z ? 'bg-surface font-medium text-ink shadow-sm' : 'text-ink-3 hover:text-ink'"
                  @click="previewZoom = z"
                >
                  {{ z === 'fit' ? '适应' : z }}
                </button>
              </div>
            </div>

            <div v-if="state.useCurrentColor" class="flex items-center gap-1.5">
              <span class="text-[0.6875rem] text-ink-3">染色</span>
              <button
                v-for="c in tintSwatches"
                :key="c"
                class="h-4 w-4 rounded-full border border-black/15 transition-transform hover:scale-110"
                :class="{ 'ring-2 ring-accent ring-offset-1': previewTint === c }"
                :style="{ background: c }"
                @click="previewTint = c"
              />
              <input v-model="previewTint" type="color" class="h-4 w-4 cursor-pointer border-0 bg-transparent p-0" />
            </div>
            <span v-else-if="result.meta.valid" class="font-mono text-[0.6875rem] text-ink-3">
              viewBox="{{ result.meta.viewBox }}"
            </span>
          </div>

          <div
            class="flex min-h-[340px] flex-1 items-center justify-center p-8"
            :class="
              previewBg === 'checker'
                ? 'svg-warm-checker'
                : previewBg === 'dark'
                  ? 'bg-neutral-900'
                  : 'bg-white'
            "
          >
            <div v-if="!state.rawSvg.trim()" class="flex flex-col items-center gap-3 text-center">
              <p class="text-[0.8438rem] text-ink-3">
                拖入 .svg 文件、按 <kbd class="rounded border border-line bg-surface px-1.5 py-0.5 font-mono text-[0.7188rem] text-ink-2">⌘/Ctrl+V</kbd> 直接粘贴 SVG，或点击编辑源码
              </p>
              <button
                type="button"
                class="inline-flex items-center gap-1.5 rounded-xl border border-accent/40 bg-accent-soft px-3.5 py-2 text-[0.7813rem] font-medium text-accent-ink hover:bg-accent/15"
                @click="openDrawer('source', true)"
              >
                <Code2 :size="14" />
                打开源码侧边栏
              </button>
            </div>
            <div v-else-if="!result.meta.valid" class="max-w-xs text-center text-[0.7813rem] text-rose">
              <AlertTriangle :size="24" class="mx-auto mb-2" />
              <p>{{ result.meta.error }}</p>
              <button
                type="button"
                class="mt-3 inline-flex items-center gap-1 rounded-lg border border-rose/40 bg-rose/10 px-3 py-1.5 text-[0.75rem] font-medium text-rose hover:bg-rose/15"
                @click="openDrawer('source', true)"
              >
                去源码侧边栏修复
              </button>
            </div>
            <div
              v-else
              class="svg-preview-box flex items-center justify-center transition-all"
              :style="previewBoxStyle"
              v-html="result.safePreviewSvg"
            />
          </div>

          <div
            v-if="result.meta.valid"
            class="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-2.5 font-mono text-[0.6875rem]"
          >
            <span class="text-ink-3">
              {{ result.meta.nodeCount }} 节点 · {{ result.meta.pathCount }} 图形 · {{ Math.round(result.meta.width) }}×{{ Math.round(result.meta.height) }}
            </span>
            <div class="flex items-center gap-2">
              <span class="text-ink-3">{{ formatBytes(result.meta.rawBytes) }} →</span>
              <span class="font-semibold text-ink">{{ formatBytes(result.meta.optimizedBytes) }}</span>
              <span
                class="rounded-full px-2 py-0.5 text-[0.6875rem] font-semibold"
                :class="result.meta.savedPercent > 0 ? 'bg-accent-soft text-accent-ink' : 'bg-surface-2 text-ink-3'"
              >
                {{ result.meta.savedPercent > 0 ? `-${result.meta.savedPercent}%` : '已最简' }}
              </span>
              <button
                type="button"
                class="ml-1 inline-flex items-center gap-1 rounded-md border border-line bg-surface-2 px-2 py-0.5 text-ink-2 transition-colors hover:border-accent/40 hover:text-accent-ink"
                @click="openDrawer('source', true)"
              >
                <SlidersHorizontal :size="11" />
                清洗 / 源码
              </button>
            </div>
          </div>
        </section>

        <!-- Right 5 cols: Unified Asset Export Card -->
        <section class="flex flex-col rounded-2xl border border-line bg-surface p-4 shadow-card lg:col-span-5 lg:min-h-[480px]">
          <!-- Platform Segmented Tabs -->
          <div class="flex shrink-0 items-center justify-between gap-2 border-b border-line pb-3">
            <h3 class="flex items-center gap-1.5 font-display text-[0.875rem] font-bold text-ink">
              <Smartphone :size="15" class="text-accent" />
              资源包导出
            </h3>
            <div class="flex rounded-lg border border-line bg-surface-2 p-0.5 text-[0.7188rem]">
              <button
                v-for="p in [
                  { id: 'android', label: 'Android' },
                  { id: 'ios', label: 'iOS' },
                  { id: 'web', label: 'SVG / PNG' },
                ]"
                :key="p.id"
                class="rounded-md px-2.5 py-1 font-medium transition-colors"
                :class="
                  exportPlatform === p.id
                    ? 'bg-surface text-accent-ink shadow-sm'
                    : 'text-ink-3 hover:text-ink'
                "
                @click="exportPlatform = p.id as typeof exportPlatform"
              >
                {{ p.label }}
              </button>
            </div>
          </div>

          <!-- Android Panel -->
          <div v-if="exportPlatform === 'android'" class="mt-4 flex flex-1 flex-col gap-3">
            <div>
              <p class="text-[0.8125rem] font-semibold text-ink">Android Drawable 多密度资源包</p>
              <p class="mt-0.5 text-[0.75rem] text-ink-3">
                按 <span class="font-mono text-ink">{{ state.baseSize }}dp</span> 基准自动切出 5 套密度 PNG，并附带 VectorDrawable XML。
              </p>
            </div>

            <div class="rounded-xl border border-line bg-surface-2/70 p-3 font-mono text-[0.6875rem] leading-6 text-ink-2">
              <div class="flex items-center justify-between">
                <span>res/drawable/{{ androidFileBase }}.xml</span>
                <span class="text-ink-3">矢量 XML</span>
              </div>
              <div class="flex items-center justify-between">
                <span>res/drawable-mdpi ~ xxxhdpi/</span>
                <span class="text-ink-3">{{ state.baseSize }}px – {{ state.baseSize * 4 }}px</span>
              </div>
            </div>

            <div class="mt-auto flex items-center gap-2">
              <button
                :disabled="!result.meta.valid || busyExport === 'android-zip'"
                class="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-accent px-3.5 py-2.5 text-[0.7813rem] font-medium text-white shadow-sm hover:opacity-90 disabled:opacity-45"
                @click="downloadAndroidZip"
              >
                <FileArchive :size="14" />
                {{ busyExport === 'android-zip' ? '打包中…' : '下载 res-drawable.zip' }}
              </button>
              <button
                :disabled="!result.meta.valid"
                class="inline-flex items-center gap-1 rounded-xl border border-line bg-surface-2 px-3 py-2.5 text-[0.75rem] font-medium text-ink-2 hover:border-accent/40 hover:text-accent-ink disabled:opacity-45"
                @click="downloadAndroidXmlOnly"
              >
                <Download :size="13" />
                仅 XML
              </button>
            </div>
          </div>

          <!-- iOS Panel -->
          <div v-else-if="exportPlatform === 'ios'" class="mt-4 flex flex-1 flex-col gap-3">
            <div>
              <p class="text-[0.8125rem] font-semibold text-ink">iOS Xcode .imageset 资源包</p>
              <p class="mt-0.5 text-[0.75rem] text-ink-3">
                内含规范 <code class="font-mono">Contents.json</code>，解压后直接拖入 <code class="font-mono">Assets.xcassets</code> 即可使用。
              </p>
            </div>

            <div class="flex rounded-xl border border-line bg-surface-2 p-1 text-[0.75rem]">
              <button
                class="flex-1 rounded-lg py-1.5 font-medium transition-colors"
                :class="iosPackMode === 'png-3x' ? 'bg-surface text-ink shadow-sm' : 'text-ink-3 hover:text-ink'"
                @click="iosPackMode = 'png-3x'"
              >
                @1x / @2x / @3x PNG
              </button>
              <button
                class="flex-1 rounded-lg py-1.5 font-medium transition-colors"
                :class="iosPackMode === 'single-svg' ? 'bg-surface text-ink shadow-sm' : 'text-ink-3 hover:text-ink'"
                @click="iosPackMode = 'single-svg'"
              >
                Xcode 矢量 SVG
              </button>
            </div>

            <div class="rounded-xl border border-line bg-surface-2/70 p-3 font-mono text-[0.6875rem] leading-6 text-ink-2">
              <div class="flex items-center justify-between">
                <span>{{ pascalName }}.imageset/Contents.json</span>
                <span class="text-ink-3">{{ state.useCurrentColor ? 'Template' : 'Original' }}</span>
              </div>
              <div class="flex items-center justify-between">
                <span>
                  {{
                    iosPackMode === 'single-svg'
                      ? `${pascalName}.svg (Single Scale)`
                      : `${pascalName}.png / @2x / @3x`
                  }}
                </span>
                <span class="text-ink-3">
                  {{ iosPackMode === 'single-svg' ? '矢量保真' : `${state.baseSize}–${state.baseSize * 3}px` }}
                </span>
              </div>
            </div>

            <button
              :disabled="!result.meta.valid || busyExport === 'ios-zip'"
              class="mt-auto inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-accent px-3.5 py-2.5 text-[0.7813rem] font-medium text-white shadow-sm hover:opacity-90 disabled:opacity-45"
              @click="downloadIosZip"
            >
              <FileArchive :size="14" />
              {{ busyExport === 'ios-zip' ? '打包中…' : `下载 ${pascalName}.imageset.zip` }}
            </button>
          </div>

          <!-- Web / Single Asset Panel -->
          <div v-else class="mt-4 flex flex-1 flex-col gap-3">
            <div>
              <p class="text-[0.8125rem] font-semibold text-ink">单文件导出（SVG / 高清 PNG）</p>
              <p class="mt-0.5 text-[0.75rem] text-ink-3">
                导出清洗压缩后的矢量 SVG，或按基准尺寸导出 1x–4x 透明背景 PNG。
              </p>
            </div>

            <div class="flex items-center gap-2">
              <button
                v-for="s in ([1, 2, 3, 4] as const)"
                :key="s"
                class="flex-1 rounded-xl border py-2 font-mono text-[0.75rem] transition-colors"
                :class="
                  pngScale === s
                    ? 'border-accent/50 bg-accent-soft font-semibold text-accent-ink'
                    : 'border-line bg-surface-2 text-ink-2 hover:text-ink'
                "
                @click="pngScale = s"
              >
                {{ s }}x · {{ state.baseSize * s }}px
              </button>
            </div>

            <div class="mt-auto flex items-center gap-2">
              <button
                :disabled="!result.meta.valid || busyExport === 'png'"
                class="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-accent px-3.5 py-2.5 text-[0.7813rem] font-medium text-white shadow-sm hover:opacity-90 disabled:opacity-45"
                @click="downloadPng"
              >
                <ImageIcon :size="14" />
                导出 {{ pngScale }}x PNG
              </button>
              <button
                :disabled="!result.meta.valid"
                class="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface-2 px-3.5 py-2.5 text-[0.75rem] font-medium text-ink-2 hover:border-accent/40 hover:text-accent-ink disabled:opacity-45"
                @click="downloadOptimizedSvg"
              >
                <Download :size="13" />
                优化 .svg
              </button>
            </div>
          </div>

          <p
            v-if="exportError"
            class="mt-3 shrink-0 rounded-xl border border-rose/30 bg-rose/10 px-3 py-2 text-[0.75rem] text-rose"
          >
            {{ exportError }}
          </p>

          <!-- Quick Drawer Triggers for Source & Target Code -->
          <div class="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-3">
            <button
              type="button"
              class="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-line bg-surface-2/70 px-3 py-2 text-[0.75rem] font-medium text-ink-2 transition-colors hover:border-accent/40 hover:text-accent-ink"
              @click="openDrawer('source', true)"
            >
              <SlidersHorizontal :size="13" />
              编辑 SVG 源码
            </button>
            <button
              type="button"
              class="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-accent/35 bg-accent-soft/70 px-3 py-2 text-[0.75rem] font-medium text-accent-ink transition-colors hover:bg-accent/15"
              @click="openDrawer('code')"
            >
              <Code2 :size="13" />
              查看多端代码
            </button>
          </div>
        </section>
      </div>
    </div>

    <!-- ==================== RIGHT SLIDE-OVER DRAWER: SOURCE & MULTI-TARGET CODE ==================== -->
    <Teleport to="body">
      <Transition name="svg-drawer-fade">
        <div
          v-if="drawerOpen"
          class="fixed inset-0 z-50 flex justify-end bg-black/25 backdrop-blur-[1px]"
          @click.self="closeDrawer"
        >
          <aside class="svg-drawer-panel flex h-full w-full max-w-[540px] flex-col border-l border-line bg-surface shadow-2xl">
            <!-- Drawer Top Header -->
            <div class="flex shrink-0 items-center justify-between gap-2 border-b border-line px-5 py-3.5">
              <div class="flex items-center gap-2">
                <Code2 :size="16" class="text-accent" />
                <h2 class="font-display text-[0.9375rem] font-bold text-ink">
                  SVG 源码与多端代码
                </h2>
              </div>
              <button
                type="button"
                class="rounded-lg p-1.5 text-ink-3 transition-colors hover:bg-surface-2 hover:text-ink"
                title="关闭 (Esc)"
                @click="closeDrawer"
              >
                <X :size="17" />
              </button>
            </div>

            <!-- Compact Mini Live Preview Strip (Always visible while editing source) -->
            <div class="flex shrink-0 items-center gap-3 border-b border-line/80 bg-surface-2/40 px-5 py-2.5">
              <div
                class="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-line"
                :class="
                  previewBg === 'checker'
                    ? 'svg-warm-checker'
                    : previewBg === 'dark'
                      ? 'bg-neutral-900'
                      : 'bg-white'
                "
              >
                <AlertTriangle v-if="!result.meta.valid" :size="18" class="text-rose" />
                <div
                  v-else
                  class="svg-preview-box flex items-center justify-center"
                  :style="miniPreviewStyle"
                  v-html="result.safePreviewSvg"
                />
              </div>

              <div class="min-w-0 flex-1">
                <div class="flex items-center gap-2">
                  <span class="truncate font-mono text-[0.7813rem] font-semibold text-ink">
                    {{ state.componentName || 'DevIcon' }}
                  </span>
                  <span
                    v-if="result.meta.valid"
                    class="rounded-full px-2 py-0.5 font-mono text-[0.625rem] font-semibold"
                    :class="result.meta.savedPercent > 0 ? 'bg-accent-soft text-accent-ink' : 'bg-surface-2 text-ink-3'"
                  >
                    {{ result.meta.savedPercent > 0 ? `-${result.meta.savedPercent}%` : '已最简' }}
                  </span>
                </div>
                <p v-if="!result.meta.valid" class="mt-0.5 truncate text-[0.6875rem] text-rose">
                  {{ result.meta.error || '请输入有效的 SVG 源码' }}
                </p>
                <p v-else class="mt-0.5 truncate font-mono text-[0.6875rem] text-ink-3">
                  {{ formatBytes(result.meta.rawBytes) }} → {{ formatBytes(result.meta.optimizedBytes) }} · {{ Math.round(result.meta.width) }}×{{ Math.round(result.meta.height) }}
                </p>
              </div>

              <button
                v-if="result.meta.valid"
                type="button"
                class="inline-flex shrink-0 items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[0.6875rem] font-medium text-ink-2 transition-colors hover:border-accent/40 hover:text-accent-ink"
                @click="copyText(result.svg, 'mini-svg', '已复制优化后的 SVG')"
              >
                <Check v-if="copiedKey === 'mini-svg'" :size="12" class="text-accent" />
                <Copy v-else :size="12" />
                复制 SVG
              </button>
            </div>

            <!-- Drawer Mode Tabs (Source vs Multi-Target Code) -->
            <div class="flex shrink-0 border-b border-line px-5">
              <button
                type="button"
                class="flex-1 border-b-2 py-2.5 text-center text-[0.8125rem] font-medium transition-colors"
                :class="
                  drawerTab === 'source'
                    ? 'border-accent text-accent-ink'
                    : 'border-transparent text-ink-2 hover:text-ink'
                "
                @click="drawerTab = 'source'"
              >
                SVG 源码与清洗
              </button>
              <button
                type="button"
                class="flex-1 border-b-2 py-2.5 text-center text-[0.8125rem] font-medium transition-colors"
                :class="
                  drawerTab === 'code'
                    ? 'border-accent text-accent-ink'
                    : 'border-transparent text-ink-2 hover:text-ink'
                "
                @click="drawerTab = 'code'"
              >
                多端目标代码
              </button>
            </div>

            <!-- Single Clean Scrollable Body -->
            <div class="flex-1 overflow-y-auto px-5 py-4">
              <!-- TAB 1: SVG SOURCE & OPTIMIZATION -->
              <div v-if="drawerTab === 'source'" class="space-y-4">
                <div class="rounded-xl border border-line bg-surface-2/40 p-3">
                  <div class="mb-2.5 flex items-center justify-between gap-2">
                    <span class="flex items-center gap-1.5 text-[0.75rem] font-semibold text-ink">
                      <SlidersHorizontal :size="13" class="text-accent" />
                      清洗与优化规则
                    </span>
                    <div class="flex items-center gap-1 text-[0.6875rem]">
                      <span class="text-ink-3">坐标精度</span>
                      <button
                        v-for="p in [1, 2, 3, 4]"
                        :key="p"
                        class="rounded border px-1.5 py-0.5 font-mono text-[0.6875rem] transition-colors"
                        :class="
                          state.precision === p
                            ? 'border-accent/50 bg-accent-soft text-accent-ink'
                            : 'border-line bg-surface text-ink-3 hover:text-ink'
                        "
                        @click="state.precision = p"
                      >
                        {{ p }}位
                      </button>
                    </div>
                  </div>

                  <div class="flex flex-wrap gap-1.5">
                    <button
                      v-for="chip in optChips"
                      :key="chip.key"
                      class="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[0.7188rem] font-medium transition-colors"
                      :class="
                        state[chip.key]
                          ? 'border-accent/40 bg-accent-soft text-accent-ink'
                          : 'border-line bg-surface text-ink-3 hover:text-ink'
                      "
                      @click="state[chip.key] = !state[chip.key]"
                    >
                      <Check v-if="state[chip.key]" :size="11" />
                      {{ chip.label }}
                    </button>
                  </div>
                </div>

                <div>
                  <div class="mb-2 flex items-center justify-between">
                    <span class="font-mono text-[0.7188rem] font-medium text-ink-2">原始 SVG 源码</span>
                    <div class="flex items-center gap-1.5">
                      <button
                        v-if="state.rawSvg"
                        type="button"
                        class="inline-flex items-center gap-1 rounded-md border border-line bg-surface-2 px-2 py-0.5 text-[0.6875rem] text-ink-2 hover:text-ink"
                        @click="copyText(state.rawSvg, 'raw', '已复制原始 SVG')"
                      >
                        <Check v-if="copiedKey === 'raw'" :size="11" class="text-accent" />
                        <Copy v-else :size="11" />
                        复制原码
                      </button>
                      <button
                        v-if="state.rawSvg"
                        type="button"
                        class="inline-flex items-center gap-1 rounded-md border border-line bg-surface-2 px-2 py-0.5 text-[0.6875rem] text-ink-3 hover:border-rose/40 hover:text-rose"
                        @click="state.rawSvg = ''"
                      >
                        <Trash2 :size="11" />
                        清空
                      </button>
                    </div>
                  </div>
                  <textarea
                    ref="sourceTextareaRef"
                    v-model="state.rawSvg"
                    rows="18"
                    spellcheck="false"
                    class="w-full resize-y rounded-xl border border-line bg-surface-2 p-3 font-mono text-[0.75rem] leading-relaxed text-ink outline-none placeholder:text-ink-3 focus:border-accent/50 focus:bg-surface"
                    placeholder="粘贴 SVG 源码，顶部迷你预览区与主画布会实时同步渲染…"
                  />
                </div>
              </div>

              <!-- TAB 2: MULTI-TARGET EXPORT CODE -->
              <div v-else class="space-y-3">
                <div class="flex flex-wrap gap-1.5">
                  <button
                    v-for="tab in codeTabs"
                    :key="tab.id"
                    class="rounded-lg border px-2.5 py-1 text-[0.7188rem] font-medium transition-colors"
                    :class="
                      outputTab === tab.id
                        ? 'border-accent/40 bg-accent-soft text-accent-ink'
                        : 'border-line bg-surface-2/60 text-ink-2 hover:bg-surface-2 hover:text-ink'
                    "
                    @click="outputTab = tab.id"
                  >
                    {{ tab.label }}
                  </button>
                </div>

                <div class="overflow-hidden rounded-xl border border-line bg-surface-2">
                  <div class="flex items-center justify-between border-b border-line bg-surface/70 px-3.5 py-2 text-[0.7188rem]">
                    <div class="flex items-center gap-2 font-mono">
                      <Code2 :size="13" class="text-accent" />
                      <span class="font-semibold text-ink">{{ outputFilename }}</span>
                      <span v-if="outputLineCount" class="text-ink-3">· {{ outputLineCount }} 行</span>
                    </div>

                    <div class="flex items-center gap-1.5">
                      <button
                        :disabled="!outputCode"
                        class="inline-flex items-center gap-1 rounded-lg bg-accent px-2.5 py-1 text-[0.6875rem] font-medium text-white hover:opacity-90 disabled:opacity-40"
                        @click="copyText(outputCode, 'out', '已复制代码')"
                      >
                        <Check v-if="copiedKey === 'out'" :size="12" />
                        <Copy v-else :size="12" />
                        {{ copiedKey === 'out' ? '已复制' : '复制' }}
                      </button>
                      <button
                        :disabled="!outputCode"
                        class="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1 text-[0.6875rem] text-ink-2 hover:border-accent/40 hover:text-accent-ink disabled:opacity-40"
                        @click="downloadOutputCode"
                      >
                        <Download :size="12" />
                        下载
                      </button>
                    </div>
                  </div>

                  <pre
                    v-if="outputCode"
                    class="overflow-x-auto whitespace-pre p-3.5 font-mono text-[0.75rem] leading-relaxed text-ink"
                  >{{ outputCode }}</pre>
                  <div
                    v-else
                    class="flex h-56 flex-col items-center justify-center text-[0.7813rem] text-ink-3"
                  >
                    <FileCode2 :size="20" class="mb-1 opacity-45" />
                    输入有效 SVG 后自动生成目标代码
                  </div>
                </div>
              </div>
            </div>
          </aside>
        </div>
      </Transition>
    </Teleport>
  </ToolShell>
</template>

<style scoped>
.svg-warm-checker {
  background-color: #faf8f5;
  background-image:
    linear-gradient(45deg, #eeebe5 25%, transparent 25%),
    linear-gradient(-45deg, #eeebe5 25%, transparent 25%),
    linear-gradient(45deg, transparent 75%, #eeebe5 75%),
    linear-gradient(-45deg, transparent 75%, #eeebe5 75%);
  background-size: 16px 16px;
  background-position: 0 0, 0 8px, 8px -8px, -8px 0;
}

.svg-preview-box :deep(svg) {
  width: 100%;
  height: 100%;
  display: block;
}

.svg-drawer-fade-enter-active,
.svg-drawer-fade-leave-active {
  transition: opacity 0.18s ease;
}
.svg-drawer-fade-enter-active .svg-drawer-panel,
.svg-drawer-fade-leave-active .svg-drawer-panel {
  transition: transform 0.22s cubic-bezier(0.22, 1, 0.36, 1);
}
.svg-drawer-fade-enter-from,
.svg-drawer-fade-leave-to {
  opacity: 0;
}
.svg-drawer-fade-enter-from .svg-drawer-panel,
.svg-drawer-fade-leave-to .svg-drawer-panel {
  transform: translateX(100%);
}
</style>
