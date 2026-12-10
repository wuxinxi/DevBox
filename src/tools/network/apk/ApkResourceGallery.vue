<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FileCode2,
  Image as ImageIcon,
  Moon,
  PackageOpen,
  Search,
  Sparkles,
  Sun,
} from 'lucide-vue-next'
import SegmentedControl from '@/components/tool-kit/SegmentedControl.vue'
import type { ApkReport } from './analyzer'
import type { ZipEntry } from './zipReader'
import {
  downloadEntriesAsZip,
  extractDrawablePreview,
  getImageGroup,
  isDrawableXmlEntry,
  isImageEntry,
  mimeForImage,
  type DrawablePreview,
  type ImageGroup,
} from './resources'
import { useToast } from '@/core/composables/useToast'

const props = defineProps<{ report: ApkReport }>()
const { toast } = useToast()

const subTab = ref<'images' | 'drawables' | 'arsc'>('images')
const imageGroup = ref<'all' | ImageGroup>('all')
const imageQuery = ref('')
const imagePage = ref(1)
const bgDark = ref(false)
const copied = ref('')

const drawableQuery = ref('')
const drawablePage = ref(1)
const tintColor = ref('#ff4d00')

const arscQuery = ref('')

const IMAGE_PAGE_SIZE = 48
const DRAWABLE_PAGE_SIZE = 24
const TINT_SWATCHES = ['#ff4d00', '#1c1917', '#ffffff', '#2563eb', '#0f766e']

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

function baseName(path: string): string {
  return path.split('/').pop() || path
}

// ---------- Images ----------
const allImages = computed(() =>
  props.report.archive.entries
    .filter(isImageEntry)
    .sort((a, b) => a.name.localeCompare(b.name)),
)

const imageCounts = computed(() => {
  const counts = { all: allImages.value.length, mipmap: 0, drawable: 0, assets: 0, other: 0 }
  for (const e of allImages.value) counts[getImageGroup(e.name)]++
  return counts
})

const filteredImages = computed(() => {
  const q = imageQuery.value.trim().toLowerCase()
  return allImages.value.filter((e) => {
    if (imageGroup.value !== 'all' && getImageGroup(e.name) !== imageGroup.value) return false
    if (q && !e.name.toLowerCase().includes(q)) return false
    return true
  })
})

const imageTotalPages = computed(() => Math.max(1, Math.ceil(filteredImages.value.length / IMAGE_PAGE_SIZE)))

const pagedImages = computed(() => {
  const start = (imagePage.value - 1) * IMAGE_PAGE_SIZE
  return filteredImages.value.slice(start, start + IMAGE_PAGE_SIZE)
})

watch([imageGroup, imageQuery, () => props.report], () => {
  imagePage.value = 1
})

// Manage Blob URLs strictly for currently visible page
const thumbUrls = ref<Map<string, string>>(new Map())
const selectedImage = ref<ZipEntry | null>(null)
const selectedImageUrl = computed(() => (selectedImage.value ? thumbUrls.value.get(selectedImage.value.name) ?? '' : ''))

function revokeAllThumbs() {
  for (const url of thumbUrls.value.values()) URL.revokeObjectURL(url)
  thumbUrls.value = new Map()
}

watch(
  [pagedImages, subTab],
  () => {
    revokeAllThumbs()
    if (subTab.value !== 'images') return
    const next = new Map<string, string>()
    for (const entry of pagedImages.value) {
      try {
        const bytes = props.report.archive.extract(entry)
        const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: mimeForImage(entry.name) }))
        next.set(entry.name, url)
      } catch {
        // skip broken image
      }
    }
    thumbUrls.value = next
    if (selectedImage.value && !next.has(selectedImage.value.name)) {
      selectedImage.value = null
    }
  },
  { immediate: true },
)

onBeforeUnmount(revokeAllThumbs)

function downloadSingle(entry: ZipEntry) {
  try {
    const bytes = props.report.archive.extract(entry)
    const blob = new Blob([new Uint8Array(bytes)], { type: mimeForImage(entry.name) })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = baseName(entry.name)
    a.click()
    URL.revokeObjectURL(url)
    toast(`已下载 ${a.download}`)
  } catch {
    toast('下载失败', 'error')
  }
}

async function copyImageBase64(entry: ZipEntry) {
  try {
    const bytes = props.report.archive.extract(entry)
    let bin = ''
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!)
    const dataUri = `data:${mimeForImage(entry.name)};base64,${btoa(bin)}`
    await navigator.clipboard.writeText(dataUri)
    copied.value = 'img-b64'
    setTimeout(() => (copied.value = ''), 1200)
    toast('已复制图片 Base64 Data URI')
  } catch {
    toast('复制失败', 'error')
  }
}

function exportFilteredImagesZip() {
  const list = filteredImages.value.slice(0, 300)
  if (!list.length) return
  const pkg = props.report.manifest.packageName || 'apk'
  const n = downloadEntriesAsZip(props.report.archive, list, `${pkg}-images.zip`, false)
  toast(
    filteredImages.value.length > 300
      ? `已打包前 ${n} 张图片（筛选结果共 ${filteredImages.value.length} 张）`
      : `已打包导出 ${n} 张图片`,
  )
}

// ---------- Drawable XMLs ----------
const allDrawables = computed(() =>
  props.report.archive.entries
    .filter(isDrawableXmlEntry)
    .sort((a, b) => a.name.localeCompare(b.name)),
)

const filteredDrawables = computed(() => {
  const q = drawableQuery.value.trim().toLowerCase()
  if (!q) return allDrawables.value
  return allDrawables.value.filter((e) => e.name.toLowerCase().includes(q))
})

const drawableTotalPages = computed(() => Math.max(1, Math.ceil(filteredDrawables.value.length / DRAWABLE_PAGE_SIZE)))

const pagedDrawables = computed(() => {
  const start = (drawablePage.value - 1) * DRAWABLE_PAGE_SIZE
  return filteredDrawables.value.slice(start, start + DRAWABLE_PAGE_SIZE)
})

watch([drawableQuery, () => props.report], () => {
  drawablePage.value = 1
})

const drawablePreviews = computed(() => {
  if (subTab.value !== 'drawables') return []
  return pagedDrawables.value.map((entry) => {
    try {
      const preview = extractDrawablePreview(props.report.archive, entry, tintColor.value, props.report.resTable)
      return { entry, preview }
    } catch {
      return {
        entry,
        preview: { kind: 'other', rootTag: 'error', xml: '<!-- 解析失败 -->' } as DrawablePreview,
      }
    }
  })
})

const filteredArscColors = computed(() => {
  const list = props.report.resTable?.colors ?? []
  const q = arscQuery.value.trim().toLowerCase()
  const matched = q ? list.filter((c) => c.name.toLowerCase().includes(q) || c.hex.toLowerCase().includes(q)) : list
  return matched.slice(0, 120)
})

const filteredArscStrings = computed(() => {
  const list = props.report.resTable?.strings ?? []
  const q = arscQuery.value.trim().toLowerCase()
  const matched = q ? list.filter((s) => s.name.toLowerCase().includes(q) || s.value.toLowerCase().includes(q)) : list
  return matched.slice(0, 200)
})

const selectedDrawable = ref<{ entry: ZipEntry; preview: DrawablePreview } | null>(null)

watch(drawablePreviews, (list) => {
  if (!list.length) {
    selectedDrawable.value = null
    return
  }
  if (selectedDrawable.value) {
    const updated = list.find((item) => item.entry.name === selectedDrawable.value!.entry.name)
    if (updated) {
      selectedDrawable.value = updated
      return
    }
  }
  selectedDrawable.value = list.find((item) => item.preview.kind === 'vector') ?? list[0] ?? null
})

function downloadTextFile(content: string, filename: string, mime: string) {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
  toast(`已导出 ${filename}`)
}

function exportFilteredDrawablesZip() {
  const list = filteredDrawables.value.slice(0, 300)
  if (!list.length) return
  const pkg = props.report.manifest.packageName || 'apk'
  const n = downloadEntriesAsZip(props.report.archive, list, `${pkg}-drawables-xml.zip`, true)
  toast(`已反编译并打包导出 ${n} 个 Drawable XML`)
}

async function copyText(val: string, key: string, label: string) {
  try {
    await navigator.clipboard.writeText(val)
    copied.value = key
    setTimeout(() => {
      if (copied.value === key) copied.value = ''
    }, 1200)
    toast(`已复制 ${label}`)
  } catch {
    toast('复制失败', 'error')
  }
}

const SUB_TABS = computed(() => {
  const arscCount = (props.report.resTable?.strings.length ?? 0) + (props.report.resTable?.colors.length ?? 0)
  return [
    { value: 'images', label: `图片资源 (${allImages.value.length})` },
    { value: 'drawables', label: `Drawable XML (${allDrawables.value.length})` },
    { value: 'arsc', label: `资源表 (${arscCount})` },
  ]
})
</script>

<template>
  <div class="space-y-4">
    <!-- Sub-Tab & Shared Controls -->
    <div class="flex flex-wrap items-center gap-3">
      <SegmentedControl v-model="subTab" :options="SUB_TABS" />

      <button
        class="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[0.75rem] font-medium text-ink-2 transition-colors hover:text-ink"
        title="切换透明棋盘格底色（方便查看白色图标）"
        @click="bgDark = !bgDark"
      >
        <Moon v-if="bgDark" :size="13" />
        <Sun v-else :size="13" />
        {{ bgDark ? '暗色棋盘底' : '浅色棋盘底' }}
      </button>

      <div v-if="subTab === 'drawables'" class="flex items-center gap-1.5">
        <span class="font-mono text-[0.6875rem] text-ink-3">矢量着色</span>
        <button
          v-for="c in TINT_SWATCHES"
          :key="c"
          class="h-5 w-5 rounded-full border transition-transform hover:scale-110"
          :class="tintColor === c ? 'border-accent ring-2 ring-accent/40' : 'border-line-2'"
          :style="{ background: c }"
          :title="`用于资源引用色值的默认预览色 (${c})`"
          @click="tintColor = c"
        />
      </div>

      <button
        v-if="subTab === 'images'"
        class="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-blue/35 bg-blue-soft px-3 py-1.5 text-[0.75rem] font-semibold text-blue transition-all hover:border-blue hover:bg-blue hover:text-white disabled:opacity-40"
        :disabled="!filteredImages.length"
        @click="exportFilteredImagesZip"
      >
        <PackageOpen :size="14" />
        打包下载图片 ({{ Math.min(filteredImages.length, 300) }})
      </button>

      <button
        v-else-if="subTab === 'drawables'"
        class="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-blue/35 bg-blue-soft px-3 py-1.5 text-[0.75rem] font-semibold text-blue transition-all hover:border-blue hover:bg-blue hover:text-white disabled:opacity-40"
        :disabled="!filteredDrawables.length"
        @click="exportFilteredDrawablesZip"
      >
        <PackageOpen :size="14" />
        打包导出反编译 XML ({{ Math.min(filteredDrawables.length, 300) }})
      </button>
    </div>

    <!-- IMAGES GALLERY -->
    <template v-if="subTab === 'images'">
      <div class="flex flex-wrap items-center gap-2">
        <button
          v-for="g in [
            { id: 'all', label: `全部 (${imageCounts.all})` },
            { id: 'mipmap', label: `mipmap (${imageCounts.mipmap})` },
            { id: 'drawable', label: `res/drawable (${imageCounts.drawable})` },
            { id: 'assets', label: `assets (${imageCounts.assets})` },
            ...(imageCounts.other > 0 ? [{ id: 'other', label: `其他/混淆 (${imageCounts.other})` }] : []),
          ]"
          :key="g.id"
          class="rounded-lg border px-2.5 py-1 font-mono text-[0.7188rem] transition-all"
          :class="
            imageGroup === g.id
              ? 'border-blue/40 bg-blue-soft font-semibold text-blue'
              : 'border-line bg-surface text-ink-2 hover:text-ink'
          "
          @click="imageGroup = g.id as 'all' | ImageGroup"
        >
          {{ g.label }}
        </button>

        <div class="relative ml-auto w-full sm:w-64">
          <Search :size="14" class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-3" />
          <input
            v-model="imageQuery"
            class="w-full rounded-lg border border-line bg-surface py-1.5 pl-8 pr-3 font-mono text-[0.75rem] outline-none focus:border-blue/50"
            placeholder="搜索图标/图片名，如 ic_launcher…"
          />
        </div>
      </div>

      <!-- Selected Image Detail Bar -->
      <section
        v-if="selectedImage && selectedImageUrl"
        class="flex flex-col gap-4 rounded-xl border border-blue/35 bg-surface p-4 shadow-card sm:flex-row sm:items-center"
      >
        <div
          class="flex h-28 w-28 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-line p-2"
          :class="bgDark ? 'apk-checker-dark' : 'apk-checker-light'"
        >
          <img :src="selectedImageUrl" :alt="selectedImage.name" class="max-h-full max-w-full object-contain" />
        </div>
        <div class="min-w-0 flex-1 space-y-1">
          <p class="break-all font-mono text-[0.8125rem] font-semibold text-ink">{{ selectedImage.name }}</p>
          <p class="font-mono text-[0.7188rem] text-ink-3">
            原始 {{ formatSize(selectedImage.uncompressedSize) }} · 压缩 {{ formatSize(selectedImage.compressedSize) }}
            <span v-if="selectedImage.name.endsWith('.9.png')" class="ml-2 rounded bg-amber-soft px-1.5 py-0.5 text-amber">
              9-Patch
            </span>
          </p>
          <div class="flex flex-wrap gap-2 pt-2">
            <button
              class="inline-flex items-center gap-1.5 rounded-lg bg-accent-fill px-3 py-1.5 text-[0.75rem] font-semibold text-white hover:brightness-110"
              @click="downloadSingle(selectedImage)"
            >
              <Download :size="13" />
              提取原图
            </button>
            <button
              class="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface-2 px-3 py-1.5 text-[0.75rem] font-medium text-ink-2 hover:border-blue/40 hover:text-blue"
              @click="copyImageBase64(selectedImage)"
            >
              <Check v-if="copied === 'img-b64'" :size="13" class="text-teal" />
              <Copy v-else :size="13" />
              复制 Base64
            </button>
          </div>
        </div>
      </section>

      <!-- Image Grid -->
      <div v-if="!pagedImages.length" class="rounded-xl border border-dashed border-line-2 py-12 text-center text-[0.8125rem] text-ink-3">
        <ImageIcon :size="24" class="mx-auto mb-2 opacity-50" />
        没有找到匹配的图片资源
      </div>
      <div v-else class="grid grid-cols-2 gap-2.5 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8">
        <button
          v-for="entry in pagedImages"
          :key="entry.name"
          class="group flex flex-col overflow-hidden rounded-xl border bg-surface text-left shadow-card transition-all hover:-translate-y-0.5 hover:border-blue/50"
          :class="selectedImage?.name === entry.name ? 'border-blue ring-2 ring-blue/25' : 'border-line'"
          :title="entry.name"
          @click="selectedImage = entry"
        >
          <div
            class="relative flex h-20 w-full items-center justify-center p-2"
            :class="bgDark ? 'apk-checker-dark' : 'apk-checker-light'"
          >
            <img
              v-if="thumbUrls.get(entry.name)"
              :src="thumbUrls.get(entry.name)"
              :alt="baseName(entry.name)"
              loading="lazy"
              class="max-h-full max-w-full object-contain"
            />
            <span
              v-if="entry.name.endsWith('.9.png')"
              class="absolute right-1 top-1 rounded bg-black/55 px-1 font-mono text-[0.6875rem] text-white"
            >
              .9
            </span>
          </div>
          <div class="border-t border-line px-2 py-1.5">
            <p class="truncate font-mono text-[0.6875rem] font-medium text-ink">{{ baseName(entry.name) }}</p>
            <p class="font-mono text-[0.6875rem] text-ink-3">{{ formatSize(entry.compressedSize) }}</p>
          </div>
        </button>
      </div>

      <!-- Pagination -->
      <div v-if="imageTotalPages > 1" class="flex items-center justify-center gap-3 pt-1 font-mono text-[0.75rem]">
        <button
          class="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1 text-ink-2 disabled:opacity-40"
          :disabled="imagePage <= 1"
          @click="imagePage--"
        >
          <ChevronLeft :size="14" /> 上一页
        </button>
        <span class="text-ink-3">{{ imagePage }} / {{ imageTotalPages }}</span>
        <button
          class="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1 text-ink-2 disabled:opacity-40"
          :disabled="imagePage >= imageTotalPages"
          @click="imagePage++"
        >
          下一页 <ChevronRight :size="14" />
        </button>
      </div>
    </template>

    <!-- DRAWABLE XML GALLERY -->
    <template v-else-if="subTab === 'drawables'">
      <div class="flex flex-wrap items-center gap-2">
        <span class="inline-flex items-center gap-1.5 font-mono text-[0.7188rem] text-ink-3">
          <Sparkles :size="13" class="text-accent" />
          自动反编译二进制 Drawable XML，支持 &lt;vector&gt; 矢量渲染与 &lt;shape&gt; 样式预览
        </span>
        <div class="relative ml-auto w-full sm:w-64">
          <Search :size="14" class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-3" />
          <input
            v-model="drawableQuery"
            class="w-full rounded-lg border border-line bg-surface py-1.5 pl-8 pr-3 font-mono text-[0.75rem] outline-none focus:border-blue/50"
            placeholder="搜索 Drawable XML，如 ic_ / bg_…"
          />
        </div>
      </div>

      <div v-if="!drawablePreviews.length" class="rounded-xl border border-dashed border-line-2 py-12 text-center text-[0.8125rem] text-ink-3">
        <FileCode2 :size="24" class="mx-auto mb-2 opacity-50" />
        没有找到匹配的 Drawable XML 资源
      </div>

      <div v-else class="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <!-- Left Grid of Drawables -->
        <div class="space-y-3 lg:col-span-6">
          <div class="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            <button
              v-for="item in drawablePreviews"
              :key="item.entry.name"
              class="flex flex-col overflow-hidden rounded-xl border bg-surface text-left shadow-card transition-all hover:border-blue/50"
              :class="selectedDrawable?.entry.name === item.entry.name ? 'border-blue ring-2 ring-blue/25' : 'border-line'"
              :title="item.entry.name"
              @click="selectedDrawable = item"
            >
              <div
                class="relative flex h-20 w-full items-center justify-center p-3"
                :class="bgDark ? 'apk-checker-dark' : 'apk-checker-light'"
              >
                <div
                  v-if="item.preview.kind === 'vector' && item.preview.svg"
                  class="h-12 w-12"
                  v-html="item.preview.svg"
                />
                <div
                  v-else-if="item.preview.kind === 'shape' && item.preview.shapeStyle"
                  class="h-10 w-16 shadow-xs"
                  :style="item.preview.shapeStyle"
                />
                <span
                  v-else
                  class="rounded-md border border-line bg-surface/90 px-2 py-0.5 font-mono text-[0.6875rem] text-ink-2"
                >
                  &lt;{{ item.preview.rootTag }}&gt;
                </span>
                <span
                  class="absolute right-1.5 top-1 rounded px-1 font-mono text-[0.6875rem] font-semibold uppercase"
                  :class="
                    item.preview.kind === 'vector'
                      ? 'bg-teal-soft text-teal'
                      : item.preview.kind === 'shape'
                        ? 'bg-violet-soft text-violet'
                        : 'bg-surface-2 text-ink-3'
                  "
                >
                  {{ item.preview.kind === 'vector' ? 'SVG' : item.preview.rootTag }}
                </span>
              </div>
              <div class="border-t border-line px-2.5 py-1.5">
                <p class="truncate font-mono text-[0.6875rem] font-medium text-ink">{{ baseName(item.entry.name) }}</p>
              </div>
            </button>
          </div>

          <div v-if="drawableTotalPages > 1" class="flex items-center justify-center gap-3 font-mono text-[0.75rem]">
            <button
              class="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1 text-ink-2 disabled:opacity-40"
              :disabled="drawablePage <= 1"
              @click="drawablePage--"
            >
              <ChevronLeft :size="14" /> 上一页
            </button>
            <span class="text-ink-3">{{ drawablePage }} / {{ drawableTotalPages }}</span>
            <button
              class="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1 text-ink-2 disabled:opacity-40"
              :disabled="drawablePage >= drawableTotalPages"
              @click="drawablePage++"
            >
              下一页 <ChevronRight :size="14" />
            </button>
          </div>
        </div>

        <!-- Right Inspector -->
        <section
          v-if="selectedDrawable"
          class="flex flex-col overflow-hidden rounded-xl border border-line bg-surface p-4 shadow-card lg:col-span-6"
        >
          <div class="mb-3 flex flex-wrap items-center gap-2 border-b border-line pb-2.5">
            <span class="min-w-0 flex-1 break-all font-mono text-[0.7813rem] font-semibold text-ink">
              {{ selectedDrawable.entry.name }}
            </span>
            <button
              v-if="selectedDrawable.preview.svg"
              class="inline-flex items-center gap-1 rounded-lg bg-accent-fill px-2.5 py-1 text-[0.7188rem] font-semibold text-white hover:brightness-110"
              @click="downloadTextFile(selectedDrawable.preview.svg!, baseName(selectedDrawable.entry.name).replace(/\.xml$/i, '.svg'), 'image/svg+xml;charset=utf-8')"
            >
              <Download :size="12" />
              导出 SVG
            </button>
            <button
              class="inline-flex items-center gap-1 rounded-lg border border-line bg-surface-2 px-2.5 py-1 text-[0.7188rem] font-medium text-ink-2 hover:border-blue/40 hover:text-blue"
              @click="downloadTextFile(selectedDrawable.preview.xml, baseName(selectedDrawable.entry.name), 'application/xml;charset=utf-8')"
            >
              <Download :size="12" />
              导出 XML
            </button>
            <button
              class="inline-flex items-center gap-1 rounded-lg border border-line bg-surface-2 px-2.5 py-1 text-[0.7188rem] font-medium text-ink-2 hover:border-blue/40 hover:text-blue"
              @click="copyText(selectedDrawable.preview.xml, 'drawable-xml', 'XML 源码')"
            >
              <Check v-if="copied === 'drawable-xml'" :size="12" class="text-teal" />
              <Copy v-else :size="12" />
              复制 XML
            </button>
          </div>

          <!-- Visual Preview Box -->
          <div
            v-if="selectedDrawable.preview.kind !== 'other'"
            class="mb-3 flex h-36 items-center justify-center rounded-xl border border-line p-4"
            :class="bgDark ? 'apk-checker-dark' : 'apk-checker-light'"
          >
            <div
              v-if="selectedDrawable.preview.kind === 'vector' && selectedDrawable.preview.svg"
              class="h-24 w-24"
              v-html="selectedDrawable.preview.svg"
            />
            <div
              v-else-if="selectedDrawable.preview.kind === 'shape' && selectedDrawable.preview.shapeStyle"
              class="h-16 w-40 shadow-card"
              :style="selectedDrawable.preview.shapeStyle"
            />
          </div>

          <pre class="max-h-80 flex-1 overflow-auto rounded-lg border border-line bg-bg-deep p-3.5 font-mono text-[0.7188rem] leading-relaxed text-ink">{{ selectedDrawable.preview.xml }}</pre>
        </section>
      </div>
    </template>

    <!-- ARSC STRINGS & COLORS TABLE -->
    <template v-else>
      <div class="flex flex-wrap items-center gap-3">
        <span class="font-mono text-[0.7188rem] text-ink-3">
          来自 <code class="text-ink-2">resources.arsc</code>：{{ report.resTable?.colors.length ?? 0 }} 个颜色 · {{ report.resTable?.strings.length ?? 0 }} 条字符串
        </span>
        <div class="relative ml-auto w-full sm:w-72">
          <Search :size="14" class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-3" />
          <input
            v-model="arscQuery"
            class="w-full rounded-lg border border-line bg-surface py-1.5 pl-8 pr-3 font-mono text-[0.75rem] outline-none focus:border-blue/50"
            placeholder="搜索资源名、色值或文案…"
          />
        </div>
      </div>

      <div v-if="!report.resTable" class="rounded-xl border border-dashed border-line-2 py-12 text-center text-[0.8125rem] text-ink-3">
        未在 APK 中解析到 resources.arsc 资源表
      </div>

      <div v-else class="space-y-4">
        <!-- Colors Swatches -->
        <section v-if="filteredArscColors.length" class="rounded-xl border border-line bg-surface p-4 shadow-card">
          <p class="mb-3 font-display text-[0.8125rem] font-semibold">
            颜色资源 Colors ({{ filteredArscColors.length }} / {{ report.resTable.colors.length }})
          </p>
          <div class="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
            <button
              v-for="c in filteredArscColors"
              :key="c.id"
              class="flex items-center gap-2 rounded-lg border border-line bg-surface-2/40 p-2 text-left transition-colors hover:border-blue/40"
              :title="`${c.name} (${c.id})`"
              @click="copyText(c.hex, `arsc-c-${c.id}`, `${c.name}: ${c.hex}`)"
            >
              <span class="h-6 w-6 shrink-0 rounded-md border border-black/15" :style="{ background: c.hex }" />
              <div class="min-w-0 flex-1 font-mono">
                <p class="truncate text-[0.6875rem] font-semibold text-ink">{{ c.name }}</p>
                <p class="text-[0.6875rem] text-ink-3">{{ copied === `arsc-c-${c.id}` ? '已复制 ✓' : c.hex }}</p>
              </div>
            </button>
          </div>
        </section>

        <!-- Strings Table -->
        <section class="rounded-xl border border-line bg-surface p-4 shadow-card">
          <p class="mb-3 font-display text-[0.8125rem] font-semibold">
            字符串资源 Strings ({{ filteredArscStrings.length }} / {{ report.resTable.strings.length }})
          </p>
          <div v-if="!filteredArscStrings.length" class="py-6 text-center text-[0.7813rem] text-ink-3">无匹配字符串</div>
          <div v-else class="max-h-96 overflow-auto rounded-lg border border-line">
            <table class="w-full border-collapse text-left font-mono text-[0.75rem]">
              <thead class="sticky top-0 bg-surface-2 text-[0.6875rem] uppercase text-ink-3">
                <tr>
                  <th class="w-1/3 border-b border-line px-3 py-2">Key</th>
                  <th class="border-b border-line px-3 py-2">Value（点击复制）</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="s in filteredArscStrings"
                  :key="s.id"
                  class="cursor-pointer border-b border-line/60 transition-colors last:border-0 hover:bg-blue-soft/35"
                  @click="copyText(s.value, `arsc-s-${s.id}`, s.name)"
                >
                  <td class="break-all px-3 py-1.5 font-semibold text-blue">{{ s.name }}</td>
                  <td class="break-all px-3 py-1.5 text-ink-2">
                    {{ copied === `arsc-s-${s.id}` ? '已复制 ✓' : s.value }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </template>
  </div>
</template>

<style scoped>
.apk-checker-light {
  background-color: #f8f7f4;
  background-image:
    linear-gradient(45deg, #e7e4dc 25%, transparent 25%),
    linear-gradient(-45deg, #e7e4dc 25%, transparent 25%),
    linear-gradient(45deg, transparent 75%, #e7e4dc 75%),
    linear-gradient(-45deg, transparent 75%, #e7e4dc 75%);
  background-size: 14px 14px;
  background-position: 0 0, 0 7px, 7px -7px, -7px 0;
}
.apk-checker-dark {
  background-color: #18181b;
  background-image:
    linear-gradient(45deg, #27272a 25%, transparent 25%),
    linear-gradient(-45deg, #27272a 25%, transparent 25%),
    linear-gradient(45deg, transparent 75%, #27272a 75%),
    linear-gradient(-45deg, transparent 75%, #27272a 75%);
  background-size: 14px 14px;
  background-position: 0 0, 0 7px, 7px -7px, -7px 0;
}
</style>
