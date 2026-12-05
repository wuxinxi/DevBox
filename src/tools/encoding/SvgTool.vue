<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  AlertTriangle,
  Check,
  Code2,
  Copy,
  Download,
  Eye,
  FileCode2,
  Image as ImageIcon,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-vue-next'
import ToolShell from '@/components/tool-kit/ToolShell.vue'
import ToggleSwitch from '@/components/tool-kit/ToggleSwitch.vue'
import { getTool } from '@/core/registry/tools'
import { usePersisted } from '@/core/composables/usePersisted'
import {
  SAMPLE_SVGS,
  exportSvgToPngBlob,
  optimizeSvg,
  svgToAndroidVector,
  svgToCssDataUri,
  svgToReactTsx,
  svgToVueSfc,
} from './svg/svgEngine'

const tool = getTool('svg')!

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
})

const previewBg = ref<'checker' | 'light' | 'dark'>('checker')
const previewZoom = ref<'fit' | '1x' | '2x' | '4x'>('fit')
const previewTint = ref('#ea580c')
const outputTab = ref<'svg' | 'vue' | 'react' | 'android' | 'css'>('svg')
const pngScale = ref<1 | 2 | 3 | 4>(2)
const isDragging = ref(false)
const copiedKey = ref('')
const exportError = ref('')

const fileInputRef = ref<HTMLInputElement | null>(null)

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
  if (outputTab.value === 'svg') return svg
  if (outputTab.value === 'vue') return svgToVueSfc(svg, state.componentName)
  if (outputTab.value === 'react') return svgToReactTsx(svg, state.componentName)
  if (outputTab.value === 'android') return svgToAndroidVector(svg)
  return svgToCssDataUri(svg)
})

const previewBoxStyle = computed(() => {
  const style: Record<string, string> = {}
  if (state.useCurrentColor) {
    style.color = previewTint.value
  }
  const m = result.value.meta
  if (previewZoom.value === 'fit') {
    style.width = '180px'
    style.height = '180px'
  } else {
    const mult = previewZoom.value === '1x' ? 1 : previewZoom.value === '2x' ? 2 : 4
    style.width = `${Math.min(360, Math.max(16, Math.round(m.width * mult)))}px`
    style.height = `${Math.min(360, Math.max(16, Math.round(m.height * mult)))}px`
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

function downloadOutput() {
  if (!outputCode.value) return
  const extMap = {
    svg: { ext: 'svg', mime: 'image/svg+xml;charset=utf-8' },
    vue: { ext: 'vue', mime: 'text/plain;charset=utf-8' },
    react: { ext: 'tsx', mime: 'text/plain;charset=utf-8' },
    android: { ext: 'xml', mime: 'application/xml;charset=utf-8' },
    css: { ext: 'css', mime: 'text/css;charset=utf-8' },
  } as const
  const cfg = extMap[outputTab.value]
  const base = (state.componentName || 'icon').replace(/[^a-zA-Z0-9_-]/g, '') || 'icon'
  const filename = outputTab.value === 'android' ? `ic_${base.toLowerCase()}.xml` : `${base}.${cfg.ext}`
  const blob = new Blob([outputCode.value], { type: cfg.mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

async function downloadPng() {
  if (!result.value.meta.valid) return
  exportError.value = ''
  try {
    const blob = await exportSvgToPngBlob(
      result.value.svg,
      result.value.meta.width,
      result.value.meta.height,
      pngScale.value,
    )
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    const base = (state.componentName || 'icon').replace(/[^a-zA-Z0-9_-]/g, '') || 'icon'
    a.download = `${base}@${pngScale.value}x.png`
    a.click()
    URL.revokeObjectURL(url)
  } catch (err) {
    exportError.value = err instanceof Error ? err.message : 'PNG 导出失败'
  }
}
</script>

<template>
  <ToolShell :tool="tool">
    <div class="grid grid-cols-1 gap-5 lg:grid-cols-12">
      <!-- ==================== LEFT: INPUT & OPTIMIZE OPTIONS ==================== -->
      <div class="space-y-4 lg:col-span-6">
        <section
          class="rounded-2xl border bg-surface p-4 shadow-card transition-colors"
          :class="isDragging ? 'border-accent bg-accent-soft/30' : 'border-line'"
          @dragover.prevent="isDragging = true"
          @dragleave.prevent="isDragging = false"
          @drop.prevent="onDropFile"
        >
          <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap items-center gap-1.5">
              <input
                ref="fileInputRef"
                type="file"
                accept=".svg,image/svg+xml"
                class="hidden"
                @change="onFileChange"
              />
              <button
                class="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-[12px] font-medium text-white hover:opacity-90"
                @click="fileInputRef?.click()"
              >
                <Upload :size="13" />
                上传 .svg
              </button>
              <button
                v-for="s in SAMPLE_SVGS"
                :key="s.id"
                class="inline-flex items-center gap-1 rounded-lg border border-line bg-surface-2 px-2.5 py-1.5 text-[11.5px] text-ink-2 hover:border-accent/40 hover:text-accent-ink"
                @click="state.rawSvg = s.svg"
              >
                <Sparkles v-if="s.id === 'figma'" :size="11" />
                {{ s.label }}
              </button>
            </div>
            <button
              v-if="state.rawSvg"
              class="inline-flex items-center gap-1 text-[11.5px] text-ink-3 hover:text-rose"
              @click="state.rawSvg = ''"
            >
              <Trash2 :size="12" /> 清空
            </button>
          </div>

          <textarea
            v-model="state.rawSvg"
            rows="11"
            spellcheck="false"
            class="w-full resize-y rounded-xl border border-line bg-surface-2 p-3 font-mono text-[12px] leading-relaxed text-ink outline-none placeholder:text-ink-3 focus:border-accent/50"
            placeholder="粘贴 SVG 源码，或直接将 .svg 文件拖到这里…"
          />

          <div class="mt-2 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-ink-3">
            <span>原始体积 {{ formatBytes(result.meta.rawBytes) }}</span>
            <span v-if="result.meta.valid">
              viewBox="{{ result.meta.viewBox }}" · {{ result.meta.nodeCount }} 节点 / {{ result.meta.pathCount }} 图形
            </span>
          </div>
        </section>

        <!-- Optimize Options -->
        <section class="rounded-2xl border border-line bg-surface p-4 shadow-card">
          <div class="mb-3 flex items-center justify-between">
            <h3 class="flex items-center gap-1.5 font-display text-[13.5px] font-bold text-ink">
              <SlidersHorizontal :size="14" class="text-accent" />
              压缩与清洗选项
            </h3>
            <div class="flex items-center gap-1.5 text-[11.5px]">
              <span class="text-ink-3">小数精度</span>
              <button
                v-for="p in [1, 2, 3, 4]"
                :key="p"
                class="rounded-md border px-2 py-0.5 font-mono text-[11px] transition-colors"
                :class="
                  state.precision === p
                    ? 'border-accent/50 bg-accent-soft text-accent-ink'
                    : 'border-line bg-surface-2 text-ink-2 hover:text-ink'
                "
                @click="state.precision = p"
              >
                {{ p }}位
              </button>
            </div>
          </div>

          <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <ToggleSwitch v-model="state.removeComments" label="移除注释与 XML 声明" />
            <ToggleSwitch v-model="state.removeMetadata" label="清理 Figma/Sketch 元数据" />
            <ToggleSwitch v-model="state.collapseGroups" label="折叠空/无属性 <g>" />
            <ToggleSwitch v-model="state.useCurrentColor" label="颜色转为 currentColor" />
            <ToggleSwitch v-model="state.removeDimensions" label="移除固定宽高（仅留 viewBox）" />
            <ToggleSwitch v-model="state.minifyWhitespace" label="单行极限压缩" />
          </div>
        </section>
      </div>

      <!-- ==================== RIGHT: PREVIEW & MULTI-TARGET CODE ==================== -->
      <div class="space-y-4 lg:col-span-6">
        <!-- Live Preview Canvas -->
        <section class="rounded-2xl border border-line bg-surface p-4 shadow-card">
          <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 class="flex items-center gap-1.5 font-display text-[13.5px] font-bold text-ink">
              <Eye :size="14" class="text-teal" />
              实时预览
            </h3>

            <div class="flex flex-wrap items-center gap-2">
              <div class="flex rounded-lg border border-line bg-surface-2 p-0.5 text-[11px]">
                <button
                  v-for="bg in [
                    { id: 'checker', label: '透明' },
                    { id: 'light', label: '纯白' },
                    { id: 'dark', label: '暗黑' },
                  ]"
                  :key="bg.id"
                  class="rounded-md px-2 py-0.5 transition-colors"
                  :class="previewBg === bg.id ? 'bg-surface font-medium text-ink shadow-sm' : 'text-ink-3'"
                  @click="previewBg = bg.id as typeof previewBg"
                >
                  {{ bg.label }}
                </button>
              </div>

              <div class="flex rounded-lg border border-line bg-surface-2 p-0.5 font-mono text-[11px]">
                <button
                  v-for="z in (['fit', '1x', '2x', '4x'] as const)"
                  :key="z"
                  class="rounded-md px-2 py-0.5 transition-colors"
                  :class="previewZoom === z ? 'bg-surface font-medium text-ink shadow-sm' : 'text-ink-3'"
                  @click="previewZoom = z"
                >
                  {{ z === 'fit' ? '适应' : z }}
                </button>
              </div>

              <label
                v-if="state.useCurrentColor"
                class="flex items-center gap-1 rounded-lg border border-line bg-surface-2 px-2 py-0.5 text-[11px]"
                title="预览 currentColor 染色效果"
              >
                <input v-model="previewTint" type="color" class="h-4 w-4 cursor-pointer border-0 bg-transparent p-0" />
                <span class="font-mono text-ink-3">染色</span>
              </label>
            </div>
          </div>

          <div
            class="flex min-h-[220px] items-center justify-center overflow-auto rounded-xl border border-line p-5"
            :class="
              previewBg === 'checker'
                ? 'svg-checkerboard'
                : previewBg === 'dark'
                  ? 'bg-slate-900'
                  : 'bg-white'
            "
          >
            <div v-if="!state.rawSvg.trim()" class="text-center text-[13px] text-ink-3">
              粘贴或拖入 SVG 源码即可实时预览
            </div>
            <div v-else-if="!result.meta.valid" class="max-w-xs text-center text-[12.5px] text-rose">
              <AlertTriangle :size="22" class="mx-auto mb-1.5" />
              {{ result.meta.error }}
            </div>
            <div
              v-else
              class="svg-preview-box flex items-center justify-center"
              :style="previewBoxStyle"
              v-html="result.safePreviewSvg"
            />
          </div>

          <!-- Compression Stats & Quick PNG Export -->
          <div
            v-if="result.meta.valid"
            class="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface-2/70 px-3.5 py-2.5"
          >
            <div class="flex flex-wrap items-center gap-2 font-mono text-[12px]">
              <span class="text-ink-3">{{ formatBytes(result.meta.rawBytes) }}</span>
              <span class="text-ink-3">→</span>
              <span class="font-bold text-ink">{{ formatBytes(result.meta.optimizedBytes) }}</span>
              <span
                class="rounded-full px-2 py-0.5 text-[11px] font-semibold"
                :class="
                  result.meta.savedPercent > 0
                    ? 'bg-teal-soft text-teal'
                    : 'bg-surface text-ink-3'
                "
              >
                {{ result.meta.savedPercent > 0 ? `-${result.meta.savedPercent}%` : '0%' }}
              </span>
            </div>

            <div class="flex items-center gap-1.5">
              <select
                v-model.number="pngScale"
                class="rounded-lg border border-line bg-surface px-2 py-1 font-mono text-[11.5px] text-ink outline-none"
              >
                <option :value="1">1x PNG</option>
                <option :value="2">2x PNG</option>
                <option :value="3">3x PNG</option>
                <option :value="4">4x PNG</option>
              </select>
              <button
                class="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1 text-[11.5px] font-medium text-ink-2 hover:border-accent/40 hover:text-accent-ink"
                @click="downloadPng"
              >
                <ImageIcon :size="12" />
                导出 PNG
              </button>
            </div>
          </div>
          <p v-if="exportError" class="mt-2 text-[12px] text-rose">{{ exportError }}</p>
        </section>

        <!-- Multi-Target Code Converter -->
        <section class="rounded-2xl border border-line bg-surface p-4 shadow-card">
          <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap gap-1.5">
              <button
                v-for="tab in [
                  { id: 'svg', label: '优化 SVG' },
                  { id: 'vue', label: 'Vue 3' },
                  { id: 'react', label: 'React TSX' },
                  { id: 'android', label: 'Android XML' },
                  { id: 'css', label: 'CSS URI' },
                ]"
                :key="tab.id"
                class="rounded-lg border px-2.5 py-1 text-[12px] font-medium transition-colors"
                :class="
                  outputTab === tab.id
                    ? 'border-accent/40 bg-accent-soft text-accent-ink'
                    : 'border-line bg-surface-2 text-ink-2 hover:text-ink'
                "
                @click="outputTab = tab.id as typeof outputTab"
              >
                {{ tab.label }}
              </button>
            </div>

            <div class="flex items-center gap-1.5">
              <button
                :disabled="!outputCode"
                class="inline-flex items-center gap-1 rounded-lg bg-accent px-2.5 py-1 text-[11.5px] font-medium text-white hover:opacity-90 disabled:opacity-45"
                @click="copyText(outputCode, 'out')"
              >
                <Check v-if="copiedKey === 'out'" :size="12" />
                <Copy v-else :size="12" />
                {{ copiedKey === 'out' ? '已复制' : '复制' }}
              </button>
              <button
                :disabled="!outputCode"
                class="inline-flex items-center gap-1 rounded-lg border border-line bg-surface-2 px-2.5 py-1 text-[11.5px] text-ink-2 hover:border-accent/40 hover:text-accent-ink disabled:opacity-45"
                @click="downloadOutput"
              >
                <Download :size="12" />
                下载
              </button>
            </div>
          </div>

          <div
            v-if="outputTab === 'vue' || outputTab === 'react'"
            class="mb-2.5 flex items-center gap-2 text-[12px]"
          >
            <Code2 :size="13" class="text-ink-3" />
            <span class="text-ink-2">组件名</span>
            <input
              v-model="state.componentName"
              class="w-44 rounded-lg border border-line bg-surface-2 px-2.5 py-1 font-mono text-[12px] text-ink outline-none focus:border-accent/50"
              placeholder="DevIcon"
            />
          </div>

          <pre
            v-if="outputCode"
            class="max-h-72 overflow-auto whitespace-pre-wrap break-all rounded-xl border border-line bg-surface-2 p-3 font-mono text-[11.5px] leading-relaxed text-ink"
          >{{ outputCode }}</pre>
          <div
            v-else
            class="flex h-36 flex-col items-center justify-center rounded-xl border border-dashed border-line bg-surface-2/40 text-[12.5px] text-ink-3"
          >
            <FileCode2 :size="20" class="mb-1 opacity-40" />
            输入有效 SVG 后自动生成目标代码
          </div>
        </section>
      </div>
    </div>
  </ToolShell>
</template>

<style scoped>
.svg-checkerboard {
  background-color: #f8fafc;
  background-image:
    linear-gradient(45deg, #e2e8f0 25%, transparent 25%),
    linear-gradient(-45deg, #e2e8f0 25%, transparent 25%),
    linear-gradient(45deg, transparent 75%, #e2e8f0 75%),
    linear-gradient(-45deg, transparent 75%, #e2e8f0 75%);
  background-size: 16px 16px;
  background-position: 0 0, 0 8px, 8px -8px, -8px 0;
}

.svg-preview-box :deep(svg) {
  width: 100%;
  height: 100%;
  display: block;
}
</style>
