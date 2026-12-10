<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FlipHorizontal2,
  FlipVertical2,
  Loader2,
  RotateCcw,
  RotateCw,
  Search,
  Sparkles,
  Star,
  X,
} from 'lucide-vue-next'
import ToolShell from '@/components/tool-kit/ToolShell.vue'
import {
  buildStyledSvg,
  fetchIconsBatch,
  ICON_SETS,
  isLightHexColor,
  isStrokeBasedGlyph,
  searchIconify,
  type IconGlyphData,
  type IconSetId,
} from './icon/iconifyClient'
import {
  exportSvgToPngBlob,
  svgToAndroidVector,
  svgToCssDataUri,
  svgToReactTsx,
  svgToVueSfc,
} from '@/tools/encoding/svg/svgEngine'
import {
  exportAndroidDrawableZip,
  exportIosImagesetZip,
  svgToComposeImageVector,
  svgToSwiftUiShape,
  toPascalCase,
} from '@/tools/encoding/svg/mobileExport'
import { getTool } from '@/core/registry/tools'
import { usePersisted } from '@/core/composables/usePersisted'
import { useToast } from '@/core/composables/useToast'

const tool = getTool('icon-hub')!
const { toast } = useToast()

const PAGE_SIZE = 60

const prefs = usePersisted('tool:icon-hub:v2', {
  setId: 'all' as IconSetId,
  onlyFavs: false,
  favorites: ['material-symbols:remove-done', 'lucide:sparkles', 'lucide:copy'] as string[],
  size: 24,
  color: 'currentColor',
  strokeWidth: 2,
  previewBg: 'checker' as 'checker' | 'light' | 'dark',
  exportTab: 'web' as 'web' | 'android' | 'ios',
  webFormat: 'svg' as 'svg' | 'vue' | 'react' | 'datauri',
  androidFormat: 'compose' as 'compose' | 'xml',
  pngMode: '2x' as '1x' | '2x' | '3x' | 'custom',
  pngCustomPx: 128,
})

const query = ref('')
const translatedHint = ref('')
const allIconIds = ref<string[]>([])
const currentPage = ref(1)
const totalMatches = ref(0)
const glyphs = ref<Map<string, IconGlyphData>>(new Map())
const loading = ref(false)
const searchError = ref('')

const drawerOpen = ref(false)
const selectedId = ref('')
const rotateDeg = ref<0 | 90 | 180 | 270>(0)
const flipH = ref(false)
const flipV = ref(false)
const copied = ref('')
const exportingZip = ref(false)

const COLOR_PRESETS = [
  { val: 'currentColor', label: '继承文字色 (currentColor)' },
  { val: '#18181b', label: '#18181b' },
  { val: '#ffffff', label: '#ffffff' },
  { val: '#ff4d00', label: '#ff4d00' },
  { val: '#2563eb', label: '#2563eb' },
  { val: '#0f766e', label: '#0f766e' },
  { val: '#7c3aed', label: '#7c3aed' },
  { val: '#e11d48', label: '#e11d48' },
]

const totalPages = computed(() => Math.max(1, Math.ceil(allIconIds.value.length / PAGE_SIZE)))

const pageIconIds = computed(() => {
  const start = (currentPage.value - 1) * PAGE_SIZE
  return allIconIds.value.slice(start, start + PAGE_SIZE)
})

let searchAbort: AbortController | null = null
let debounceTimer: number | null = null

async function loadPageGlyphs(ids: string[], signal?: AbortSignal) {
  if (ids.length === 0) return
  const fetched = await fetchIconsBatch(ids, signal)
  glyphs.value = new Map([...glyphs.value, ...fetched])
}

async function runSearch() {
  searchAbort?.abort()
  searchAbort = new AbortController()
  const signal = searchAbort.signal
  loading.value = true
  searchError.value = ''
  translatedHint.value = ''

  try {
    let ids: string[]
    if (prefs.onlyFavs) {
      ids = [...prefs.favorites]
      totalMatches.value = ids.length
    } else {
      const res = await searchIconify(query.value, prefs.setId, 300, signal)
      ids = res.icons
      totalMatches.value = res.total
      if (res.translatedFrom) {
        translatedHint.value = `已将「${res.translatedFrom}」映射为英文关键词检索`
      }
    }
    allIconIds.value = ids
    currentPage.value = 1
    await loadPageGlyphs(ids.slice(0, PAGE_SIZE), signal)
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') return
    searchError.value = err instanceof Error ? err.message : '加载图标失败，请检查网络连接'
  } finally {
    loading.value = false
  }
}

async function goToPage(page: number) {
  const next = Math.min(totalPages.value, Math.max(1, page))
  if (next === currentPage.value) return
  currentPage.value = next
  loading.value = true
  try {
    await loadPageGlyphs(pageIconIds.value)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  } finally {
    loading.value = false
  }
}

function openInspector(id: string) {
  selectedId.value = id
  drawerOpen.value = true
  if (!glyphs.value.has(id)) {
    void loadPageGlyphs([id])
  }
}

function onKeydown(e: KeyboardEvent) {
  if (drawerOpen.value && e.key === 'Escape') {
    drawerOpen.value = false
  }
}

watch(query, () => {
  if (prefs.onlyFavs && query.value.trim()) prefs.onlyFavs = false
  if (debounceTimer) window.clearTimeout(debounceTimer)
  debounceTimer = window.setTimeout(() => void runSearch(), 240)
})

watch([() => prefs.setId, () => prefs.onlyFavs], () => {
  void runSearch()
})

onMounted(() => {
  window.addEventListener('keydown', onKeydown)
  void runSearch()
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  searchAbort?.abort()
  if (debounceTimer) window.clearTimeout(debounceTimer)
})

const selectedGlyph = computed(() => glyphs.value.get(selectedId.value) ?? null)
const canAdjustStroke = computed(() => (selectedGlyph.value ? isStrokeBasedGlyph(selectedGlyph.value) : false))

const styledSvg = computed(() => {
  if (!selectedGlyph.value) return ''
  return buildStyledSvg(selectedGlyph.value, {
    size: prefs.size,
    color: prefs.color,
    strokeWidth: canAdjustStroke.value ? prefs.strokeWidth : undefined,
    rotate: rotateDeg.value,
    flipH: flipH.value,
    flipV: flipV.value,
  })
})

const exportableSvg = computed(() => {
  if (!selectedGlyph.value) return ''
  const concreteColor = prefs.color === 'currentColor' ? '#18181b' : prefs.color
  return buildStyledSvg(selectedGlyph.value, {
    size: prefs.size,
    color: concreteColor,
    strokeWidth: canAdjustStroke.value ? prefs.strokeWidth : undefined,
    rotate: rotateDeg.value,
    flipH: flipH.value,
    flipV: flipV.value,
  })
})

const componentName = computed(() => {
  const raw = selectedGlyph.value?.name ?? 'DevIcon'
  return toPascalCase(raw) || 'DevIcon'
})

const previewBgClass = computed(() => {
  if (prefs.previewBg === 'dark') return 'bg-[#141417] text-white'
  if (prefs.previewBg === 'light') return 'bg-white text-[#18181b]'
  return isLightHexColor(prefs.color)
    ? 'bg-[repeating-conic-gradient(#27272a_0%_25%,#18181b_0%_50%)] bg-[length:14px_14px] text-white'
    : 'bg-[repeating-conic-gradient(#e4e4e7_0%_25%,#ffffff_0%_50%)] bg-[length:14px_14px] text-[#18181b]'
})

const activeCodeSnippet = computed(() => {
  if (!styledSvg.value) return ''
  if (prefs.exportTab === 'web') {
    if (prefs.webFormat === 'svg') return styledSvg.value
    if (prefs.webFormat === 'vue') return svgToVueSfc(styledSvg.value, componentName.value)
    if (prefs.webFormat === 'react') return svgToReactTsx(styledSvg.value, componentName.value)
    return svgToCssDataUri(exportableSvg.value)
  }
  if (prefs.exportTab === 'android') {
    if (prefs.androidFormat === 'compose') {
      return svgToComposeImageVector(exportableSvg.value, componentName.value, prefs.size)
    }
    return svgToAndroidVector(exportableSvg.value)
  }
  return svgToSwiftUiShape(exportableSvg.value, componentName.value)
})

function isFavorite(id: string): boolean {
  return prefs.favorites.includes(id)
}

function toggleFavorite(id: string) {
  const idx = prefs.favorites.indexOf(id)
  if (idx >= 0) {
    prefs.favorites.splice(idx, 1)
    toast('已取消收藏图标')
  } else {
    prefs.favorites.unshift(id)
    toast('已收藏图标')
  }
}

function stepSize(delta: number) {
  prefs.size = Math.min(256, Math.max(12, prefs.size + delta))
}

function resetStyle() {
  prefs.size = 24
  prefs.color = 'currentColor'
  prefs.strokeWidth = 2
  rotateDeg.value = 0
  flipH.value = false
  flipV.value = false
}

function rotateNext() {
  rotateDeg.value = (((rotateDeg.value + 90) % 360) as 0 | 90 | 180 | 270)
}

function gridSvg(id: string): string {
  const g = glyphs.value.get(id)
  if (!g) return ''
  return `<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 ${g.width} ${g.height}">${g.body}</svg>`
}

function shortName(id: string): string {
  const i = id.indexOf(':')
  return i >= 0 ? id.slice(i + 1) : id
}

function setPrefix(id: string): string {
  const i = id.indexOf(':')
  return i >= 0 ? id.slice(0, i) : ''
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function downloadSvgFile() {
  if (!styledSvg.value) return
  const blob = new Blob([styledSvg.value], { type: 'image/svg+xml;charset=utf-8' })
  downloadBlob(blob, `${shortName(selectedId.value)}_${prefs.size}px.svg`)
  toast('已下载 SVG 文件')
}

const pngExportPx = computed(() => {
  const base = Math.max(12, Math.min(512, Math.round(Number(prefs.size) || 24)))
  if (prefs.pngMode === '1x') return base
  if (prefs.pngMode === '2x') return base * 2
  if (prefs.pngMode === '3x') return base * 3
  return Math.max(16, Math.min(2048, Math.round(Number(prefs.pngCustomPx) || 128)))
})

async function downloadPngFile() {
  if (!exportableSvg.value) return
  const px = pngExportPx.value
  try {
    const blob = await exportSvgToPngBlob(exportableSvg.value, px, px, 1)
    const suffix = prefs.pngMode === 'custom' ? `${px}px` : `${prefs.size}px@${prefs.pngMode}`
    downloadBlob(blob, `${shortName(selectedId.value)}_${suffix}.png`)
    toast(`已导出 ${px}×${px} PNG`)
  } catch {
    toast('PNG 导出失败', 'error')
  }
}

async function downloadAndroidZip() {
  if (!exportableSvg.value) return
  exportingZip.value = true
  try {
    const blob = await exportAndroidDrawableZip(exportableSvg.value, shortName(selectedId.value), prefs.size)
    downloadBlob(blob, `android_${shortName(selectedId.value)}_drawable.zip`)
    toast('已导出 Android Drawable 资源包')
  } catch {
    toast('Android 资源包导出失败', 'error')
  } finally {
    exportingZip.value = false
  }
}

async function downloadIosZip() {
  if (!exportableSvg.value) return
  exportingZip.value = true
  try {
    const blob = await exportIosImagesetZip(exportableSvg.value, shortName(selectedId.value), prefs.size, 'png-3x', false)
    downloadBlob(blob, `${componentName.value}.imageset.zip`)
    toast('已导出 Xcode .imageset 资源包')
  } catch {
    toast('iOS 资源包导出失败', 'error')
  } finally {
    exportingZip.value = false
  }
}

async function copyText(text: string, key: string, label = '已复制') {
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
</script>

<template>
  <ToolShell :tool="tool">
    <!-- Top Search & Icon Set Filters -->
    <section class="mb-4 rounded-xl border border-line bg-surface p-3.5 shadow-card">
      <div class="flex flex-wrap items-center gap-2.5">
        <div class="relative min-w-[240px] flex-1">
          <Search :size="15" class="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-3" />
          <input
            v-model="query"
            type="text"
            placeholder="搜索图标：支持中文或英文（如 设置 / 搜索 / copy / arrow / remove_done…）"
            class="w-full rounded-lg border border-line bg-surface-2 py-2 pr-9 pl-9 text-[0.8125rem] text-ink outline-none transition-colors placeholder:text-ink-3 focus:border-accent/50 focus:bg-surface"
          />
          <button
            v-if="query"
            type="button"
            class="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-0.5 text-ink-3 hover:text-ink"
            @click="query = ''"
          >
            <X :size="14" />
          </button>
        </div>

        <span v-if="translatedHint" class="inline-flex items-center gap-1 rounded-full border border-accent/25 bg-accent-soft px-2.5 py-1 font-mono text-[0.6875rem] text-accent-ink">
          <Sparkles :size="11" />
          {{ translatedHint }}
        </span>
      </div>

      <!-- Icon Set Chips -->
      <div class="mt-2.5 flex flex-wrap items-center gap-1.5">
        <button
          v-for="s in ICON_SETS"
          :key="s.id"
          type="button"
          class="rounded-lg border px-2.5 py-1 text-[0.75rem] font-medium transition-colors"
          :class="
            !prefs.onlyFavs && prefs.setId === s.id
              ? 'border-accent/40 bg-accent-soft text-accent-ink'
              : 'border-line bg-surface-2/60 text-ink-2 hover:text-ink'
          "
          @click="prefs.onlyFavs = false; prefs.setId = s.id"
        >
          {{ s.label }}
        </button>

        <button
          type="button"
          class="ml-auto inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[0.75rem] font-medium transition-colors"
          :class="
            prefs.onlyFavs
              ? 'border-amber/40 bg-amber-soft text-amber'
              : 'border-line bg-surface-2/60 text-ink-2 hover:text-ink'
          "
          @click="prefs.onlyFavs = !prefs.onlyFavs"
        >
          <Star :size="12" :fill="prefs.onlyFavs ? 'currentColor' : 'none'" />
          我的收藏 ({{ prefs.favorites.length }})
        </button>
      </div>
    </section>

    <!-- Full-Width Clean Paginated Icon Grid (Single Page Scroll!) -->
    <section class="overflow-hidden rounded-xl border border-line bg-surface shadow-card">
      <div class="flex flex-wrap items-center justify-between gap-2 border-b border-line/80 bg-surface-2/35 px-4 py-2.5 font-mono text-[0.7188rem] text-ink-3">
        <span>
          {{
            prefs.onlyFavs
              ? `已收藏图标（${totalMatches}）`
              : query.trim()
                ? `检索到 ${totalMatches.toLocaleString()} 个匹配图标 · 第 ${currentPage} / ${totalPages} 页`
                : `共 ${totalMatches.toLocaleString()} 个图标 · 第 ${currentPage} / ${totalPages} 页`
          }}
        </span>
        <span v-if="loading" class="inline-flex items-center gap-1 text-accent-ink">
          <Loader2 :size="12" class="animate-spin" />
          加载中…
        </span>
        <span v-else>点击任意图标打开右侧导出抽屉</span>
      </div>

      <div class="p-4">
        <div v-if="searchError" class="rounded-lg border border-danger/30 bg-danger-soft/60 p-3 font-mono text-[0.75rem] text-danger">
          {{ searchError }}
        </div>

        <div
          v-else-if="!loading && pageIconIds.length === 0"
          class="flex min-h-[260px] flex-col items-center justify-center text-center font-mono text-[0.7813rem] text-ink-3"
        >
          未找到匹配图标，换个英文关键词或切换「全部图标库」试试
        </div>

        <div v-else class="grid grid-cols-3 gap-2.5 sm:grid-cols-5 md:grid-cols-6 lg:grid-cols-8 xl:grid-cols-10">
          <button
            v-for="id in pageIconIds"
            :key="id"
            type="button"
            class="group relative flex flex-col items-center justify-center gap-1.5 rounded-xl border p-3 text-center transition-all hover:-translate-y-0.5"
            :class="
              drawerOpen && selectedId === id
                ? 'border-accent bg-accent-soft/60 text-accent-ink ring-1 ring-accent/25'
                : 'border-line/70 bg-surface-2/25 text-ink hover:border-line-2 hover:bg-surface-2/70'
            "
            :title="id"
            @click="openInspector(id)"
          >
            <Star
              v-if="isFavorite(id)"
              :size="11"
              fill="currentColor"
              class="absolute top-1.5 right-1.5 text-amber"
            />
            <div class="flex h-8 w-8 items-center justify-center" v-html="gridSvg(id)" />
            <span class="w-full truncate font-mono text-[0.6875rem] text-ink-2">
              {{ shortName(id) }}
            </span>
            <span class="font-mono text-[0.625rem] text-ink-3 opacity-75">
              {{ setPrefix(id) }}
            </span>
          </button>
        </div>

        <!-- Clean Pagination Bar -->
        <div
          v-if="totalPages > 1"
          class="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4 font-mono text-[0.75rem]"
        >
          <span class="text-ink-3">
            每页 {{ PAGE_SIZE }} 个 · 共 {{ allIconIds.length.toLocaleString() }} 个可浏览
          </span>

          <div class="flex items-center gap-2">
            <button
              type="button"
              :disabled="currentPage <= 1 || loading"
              class="inline-flex items-center gap-1 rounded-lg border border-line bg-surface-2 px-3 py-1.5 text-ink-2 transition-colors hover:border-accent/40 hover:text-accent-ink disabled:cursor-not-allowed disabled:opacity-40"
              @click="goToPage(currentPage - 1)"
            >
              <ChevronLeft :size="14" />
              上一页
            </button>

            <span class="px-2 text-ink-2">
              <strong class="text-ink">{{ currentPage }}</strong> / {{ totalPages }}
            </span>

            <button
              type="button"
              :disabled="currentPage >= totalPages || loading"
              class="inline-flex items-center gap-1 rounded-lg border border-line bg-surface-2 px-3 py-1.5 text-ink-2 transition-colors hover:border-accent/40 hover:text-accent-ink disabled:cursor-not-allowed disabled:opacity-40"
              @click="goToPage(currentPage + 1)"
            >
              下一页
              <ChevronRight :size="14" />
            </button>
          </div>
        </div>
      </div>
    </section>

    <!-- Right Slide-Over Inspector Drawer (Google Fonts Icons style) -->
    <Teleport to="body">
      <Transition name="fade-in">
        <div
          v-if="drawerOpen && selectedGlyph"
          class="fixed inset-0 z-50 flex justify-end bg-black/25 backdrop-blur-[1.5px]"
          @click.self="drawerOpen = false"
        >
          <aside
            class="flex h-full w-full max-w-[420px] flex-col border-l border-line bg-surface shadow-2xl"
            role="dialog"
            aria-label="图标预览与导出"
          >
            <!-- Drawer Top Bar -->
            <div class="flex shrink-0 items-center justify-between border-b border-line px-5 py-3.5">
              <div class="min-w-0 flex-1">
                <h2 class="truncate font-display text-[1rem] font-semibold text-ink">{{ selectedGlyph.name }}</h2>
                <p class="font-mono text-[0.6875rem] text-ink-3">{{ selectedGlyph.id }}</p>
              </div>
              <div class="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  class="rounded-lg p-1.5 transition-colors hover:bg-surface-2"
                  :class="isFavorite(selectedGlyph.id) ? 'text-amber' : 'text-ink-3 hover:text-amber'"
                  title="收藏图标"
                  @click="toggleFavorite(selectedGlyph.id)"
                >
                  <Star :size="16" :fill="isFavorite(selectedGlyph.id) ? 'currentColor' : 'none'" />
                </button>
                <button
                  type="button"
                  class="rounded-lg p-1.5 text-ink-3 transition-colors hover:bg-surface-2 hover:text-ink"
                  title="重置尺寸与颜色"
                  @click="resetStyle"
                >
                  <RotateCcw :size="15" />
                </button>
                <button
                  type="button"
                  class="rounded-lg p-1.5 text-ink-3 transition-colors hover:bg-surface-2 hover:text-ink"
                  title="关闭 (Esc)"
                  @click="drawerOpen = false"
                >
                  <X :size="17" />
                </button>
              </div>
            </div>

            <!-- Single Clean Scrollable Drawer Body -->
            <div class="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-5">
              <!-- Preview Box + Size & Color Controls -->
              <div class="flex items-start gap-4">
                <!-- Preview Tile -->
                <div class="flex flex-col items-center gap-1.5">
                  <div
                    class="relative flex h-32 w-32 shrink-0 items-center justify-center rounded-2xl border border-line transition-colors"
                    :class="previewBgClass"
                  >
                    <div class="flex items-center justify-center" v-html="styledSvg" />
                    <button
                      type="button"
                      class="absolute right-2 bottom-2 rounded-lg border border-line/80 bg-surface/90 p-1.5 text-ink-2 shadow-xs transition-colors hover:text-accent-ink"
                      title="复制 SVG 代码"
                      @click="copyText(styledSvg, 'quick-svg', '已复制 SVG 代码')"
                    >
                      <Check v-if="copied === 'quick-svg'" :size="13" class="text-teal" />
                      <Copy v-else :size="13" />
                    </button>
                  </div>
                  <div class="flex items-center gap-1">
                    <button
                      v-for="bg in [
                        { v: 'checker', l: '透明' },
                        { v: 'light', l: '浅底' },
                        { v: 'dark', l: '深底' },
                      ]"
                      :key="bg.v"
                      type="button"
                      class="rounded border px-1.5 py-0.5 font-mono text-[0.625rem] transition-colors"
                      :class="
                        prefs.previewBg === bg.v
                          ? 'border-accent/40 bg-accent-soft text-accent-ink'
                          : 'border-line bg-surface-2/50 text-ink-3 hover:text-ink'
                      "
                      @click="prefs.previewBg = bg.v as typeof prefs.previewBg"
                    >
                      {{ bg.l }}
                    </button>
                  </div>
                </div>

                <!-- Right Side: Size + Color + Transform -->
                <div class="flex min-w-0 flex-1 flex-col gap-3">
                  <div>
                    <label class="mb-1 block font-mono text-[0.6875rem] text-ink-3">Size (px)</label>
                    <div class="flex items-center justify-between rounded-full border border-line bg-surface-2/50 px-2 py-1">
                      <button
                        type="button"
                        class="flex h-6 w-6 items-center justify-center rounded-full font-mono text-[0.875rem] text-ink-2 hover:bg-surface hover:text-ink"
                        @click="stepSize(-4)"
                      >
                        −
                      </button>
                      <input
                        v-model.number="prefs.size"
                        type="number"
                        min="12"
                        max="256"
                        class="w-12 bg-transparent text-center font-mono text-[0.8125rem] font-semibold text-ink outline-none"
                      />
                      <button
                        type="button"
                        class="flex h-6 w-6 items-center justify-center rounded-full font-mono text-[0.875rem] text-ink-2 hover:bg-surface hover:text-ink"
                        @click="stepSize(4)"
                      >
                        +
                      </button>
                    </div>
                  </div>

                  <div>
                    <label class="mb-1 block font-mono text-[0.6875rem] text-ink-3">Color</label>
                    <input
                      v-model="prefs.color"
                      type="text"
                      spellcheck="false"
                      class="w-full rounded-full border border-line bg-surface-2/50 px-3 py-1.5 font-mono text-[0.75rem] text-ink outline-none focus:border-accent/50 focus:bg-surface"
                    />
                    <div class="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <button
                        v-for="c in COLOR_PRESETS"
                        :key="c.val"
                        type="button"
                        class="h-4.5 w-4.5 rounded-full border transition-transform hover:scale-110"
                        :class="prefs.color === c.val ? 'border-accent ring-2 ring-accent/35' : 'border-line-2'"
                        :style="{
                          background:
                            c.val === 'currentColor'
                              ? 'linear-gradient(135deg, #18181b 50%, #ffffff 50%)'
                              : c.val,
                        }"
                        :title="c.label"
                        @click="prefs.color = c.val"
                      />
                    </div>
                  </div>
                </div>
              </div>

              <!-- Optional Stroke & Transform Row -->
              <div class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line/80 bg-surface-2/35 px-3 py-2">
                <div v-if="canAdjustStroke" class="flex flex-1 items-center gap-2">
                  <span class="font-mono text-[0.6875rem] text-ink-3">线宽</span>
                  <input
                    v-model.number="prefs.strokeWidth"
                    type="range"
                    min="1"
                    max="3"
                    step="0.25"
                    class="h-1.5 flex-1 accent-accent"
                  />
                  <span class="w-7 text-right font-mono text-[0.6875rem] text-ink-2">{{ prefs.strokeWidth }}</span>
                </div>
                <span v-else class="font-mono text-[0.6875rem] text-ink-3">导出始终保持透明背景</span>

                <div class="flex items-center gap-1">
                  <button
                    type="button"
                    class="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-2 py-1 font-mono text-[0.6875rem] text-ink-2 hover:text-ink"
                    @click="rotateNext"
                  >
                    <RotateCw :size="11" />
                    {{ rotateDeg }}°
                  </button>
                  <button
                    type="button"
                    class="rounded-md border p-1 transition-colors"
                    :class="flipH ? 'border-accent bg-accent-soft text-accent-ink' : 'border-line bg-surface text-ink-2 hover:text-ink'"
                    title="水平翻转"
                    @click="flipH = !flipH"
                  >
                    <FlipHorizontal2 :size="12" />
                  </button>
                  <button
                    type="button"
                    class="rounded-md border p-1 transition-colors"
                    :class="flipV ? 'border-accent bg-accent-soft text-accent-ink' : 'border-line bg-surface text-ink-2 hover:text-ink'"
                    title="垂直翻转"
                    @click="flipV = !flipV"
                  >
                    <FlipVertical2 :size="12" />
                  </button>
                </div>
              </div>

              <!-- Primary Pill Download Buttons (matching Google Fonts Icons!) -->
              <div class="space-y-2">
                <div class="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    class="inline-flex items-center justify-center gap-1.5 rounded-full bg-accent px-4 py-2.5 text-[0.8125rem] font-semibold text-white shadow-xs transition-opacity hover:opacity-90"
                    @click="downloadSvgFile"
                  >
                    <Download :size="14" />
                    下载 SVG
                  </button>
                  <button
                    type="button"
                    class="inline-flex items-center justify-center gap-1.5 rounded-full bg-accent px-4 py-2.5 text-[0.8125rem] font-semibold text-white shadow-xs transition-opacity hover:opacity-90"
                    @click="downloadPngFile"
                  >
                    <Download :size="14" />
                    PNG ({{ pngExportPx }}px)
                  </button>
                </div>

                <!-- PNG Scale / Custom Pixel Selector -->
                <div class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line/80 bg-surface-2/35 px-3 py-1.5">
                  <span class="font-mono text-[0.6875rem] text-ink-3">PNG 规格</span>
                  <div class="flex flex-wrap items-center gap-1">
                    <button
                      v-for="m in [
                        { v: '1x', l: '1x' },
                        { v: '2x', l: '2x' },
                        { v: '3x', l: '3x' },
                        { v: 'custom', l: '自定义' },
                      ]"
                      :key="m.v"
                      type="button"
                      class="rounded-md border px-2 py-0.5 font-mono text-[0.6875rem] transition-colors"
                      :class="
                        prefs.pngMode === m.v
                          ? 'border-accent/40 bg-accent-soft text-accent-ink'
                          : 'border-line bg-surface text-ink-2 hover:text-ink'
                      "
                      @click="prefs.pngMode = m.v as typeof prefs.pngMode"
                    >
                      {{ m.l }}
                    </button>
                    <div
                      v-if="prefs.pngMode === 'custom'"
                      class="ml-1 inline-flex items-center gap-1 rounded-md border border-accent/40 bg-surface px-1.5 py-0.5"
                    >
                      <input
                        v-model.number="prefs.pngCustomPx"
                        type="number"
                        min="16"
                        max="2048"
                        step="16"
                        class="w-12 bg-transparent text-center font-mono text-[0.6875rem] font-semibold text-ink outline-none"
                      />
                      <span class="font-mono text-[0.625rem] text-ink-3">px</span>
                    </div>
                  </div>
                </div>
              </div>

              <!-- Underline Platform Tabs (Web / Android / Apple) -->
              <div>
                <div class="flex border-b border-line">
                  <button
                    v-for="tab in [
                      { v: 'web', l: 'Web' },
                      { v: 'android', l: 'Android' },
                      { v: 'ios', l: 'Apple' },
                    ]"
                    :key="tab.v"
                    type="button"
                    class="flex-1 border-b-2 py-2 text-center text-[0.8125rem] font-medium transition-colors"
                    :class="
                      prefs.exportTab === tab.v
                        ? 'border-accent text-accent-ink'
                        : 'border-transparent text-ink-2 hover:text-ink'
                    "
                    @click="prefs.exportTab = tab.v as typeof prefs.exportTab"
                  >
                    {{ tab.l }}
                  </button>
                </div>

                <!-- Sub-options & ZIP Exports -->
                <div class="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <div v-if="prefs.exportTab === 'web'" class="flex flex-wrap items-center gap-1.5">
                    <button
                      v-for="f in [
                        { v: 'svg', l: 'SVG' },
                        { v: 'vue', l: 'Vue' },
                        { v: 'react', l: 'React' },
                        { v: 'datauri', l: 'Data URI' },
                      ]"
                      :key="f.v"
                      type="button"
                      class="rounded-md border px-2 py-0.5 font-mono text-[0.6875rem] transition-colors"
                      :class="
                        prefs.webFormat === f.v
                          ? 'border-accent/40 bg-accent-soft text-accent-ink'
                          : 'border-line bg-surface-2/50 text-ink-2 hover:text-ink'
                      "
                      @click="prefs.webFormat = f.v as typeof prefs.webFormat"
                    >
                      {{ f.l }}
                    </button>
                  </div>

                  <div v-else-if="prefs.exportTab === 'android'" class="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      class="rounded-md border px-2 py-0.5 font-mono text-[0.6875rem]"
                      :class="prefs.androidFormat === 'compose' ? 'border-accent/40 bg-accent-soft text-accent-ink' : 'border-line bg-surface-2/50 text-ink-2'"
                      @click="prefs.androidFormat = 'compose'"
                    >
                      Compose
                    </button>
                    <button
                      type="button"
                      class="rounded-md border px-2 py-0.5 font-mono text-[0.6875rem]"
                      :class="prefs.androidFormat === 'xml' ? 'border-accent/40 bg-accent-soft text-accent-ink' : 'border-line bg-surface-2/50 text-ink-2'"
                      @click="prefs.androidFormat = 'xml'"
                    >
                      XML
                    </button>
                    <button
                      type="button"
                      :disabled="exportingZip"
                      class="inline-flex items-center gap-1 rounded-md border border-teal/30 bg-teal-soft px-2 py-0.5 font-mono text-[0.6875rem] text-teal"
                      @click="downloadAndroidZip"
                    >
                      <Download :size="10" />
                      Drawable ZIP
                    </button>
                  </div>

                  <div v-else class="flex items-center gap-2">
                    <span class="font-mono text-[0.6875rem] text-ink-3">SwiftUI Shape</span>
                    <button
                      type="button"
                      :disabled="exportingZip"
                      class="inline-flex items-center gap-1 rounded-md border border-teal/30 bg-teal-soft px-2 py-0.5 font-mono text-[0.6875rem] text-teal"
                      @click="downloadIosZip"
                    >
                      <Download :size="10" />
                      .imageset ZIP
                    </button>
                  </div>

                  <button
                    type="button"
                    class="inline-flex items-center gap-1 rounded-md border border-line bg-surface-2 px-2.5 py-1 font-mono text-[0.6875rem] text-ink-2 hover:border-accent/40 hover:text-accent-ink"
                    @click="copyText(activeCodeSnippet, 'export-code', '已复制代码')"
                  >
                    <Check v-if="copied === 'export-code'" :size="11" class="text-teal" />
                    <Copy v-else :size="11" />
                    复制代码
                  </button>
                </div>

                <!-- Code Snippet Box (no inner max-height trap; flows cleanly with drawer) -->
                <pre class="mt-2.5 overflow-x-auto whitespace-pre-wrap break-all rounded-xl border border-line bg-surface-2/45 p-3 font-mono text-[0.7188rem] leading-relaxed text-ink-2">{{ activeCodeSnippet }}</pre>
              </div>
            </div>
          </aside>
        </div>
      </Transition>
    </Teleport>
  </ToolShell>
</template>
