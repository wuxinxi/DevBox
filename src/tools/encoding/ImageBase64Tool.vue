<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { ImagePlus, RefreshCw, Trash2 } from 'lucide-vue-next'
import ToolShell from '@/components/tool-kit/ToolShell.vue'
import IOPanel from '@/components/tool-kit/IOPanel.vue'
import SegmentedControl from '@/components/tool-kit/SegmentedControl.vue'
import { getTool } from '@/core/registry/tools'
import { usePersisted } from '@/core/composables/usePersisted'
import { useToast } from '@/core/composables/useToast'

const tool = getTool('image-base64')!
const { toast } = useToast()

const state = usePersisted('tool:image64', { format: 'datauri' })

const FORMAT_OPTS = [
  { value: 'datauri', label: 'Data URI' },
  { value: 'b64', label: '纯 Base64' },
  { value: 'html', label: 'HTML' },
  { value: 'css', label: 'CSS' },
]

const file = ref<File | null>(null)
const dataUrl = ref('')
const dims = ref<{ w: number; h: number } | null>(null)
const dragging = ref(false)
const inputEl = ref<HTMLInputElement | null>(null)
const MAX_SIZE = 15 * 1024 * 1024

function sniff(b64: string): string {
  const head = b64.slice(0, 16)
  if (head.startsWith('iVBOR')) return 'image/png'
  if (head.startsWith('/9j/')) return 'image/jpeg'
  if (head.startsWith('R0lGOD')) return 'image/gif'
  if (head.startsWith('UklGR')) return 'image/webp'
  if (head.startsWith('Qk')) return 'image/bmp'
  return ''
}

function loadFile(f: File) {
  if (!f.type.startsWith('image/') && !/\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(f.name)) {
    toast('请选择图片文件（PNG / JPEG / GIF / WebP / BMP / SVG）', 'error')
    return
  }
  if (f.size > MAX_SIZE) {
    toast('图片超过 15MB，Base64 会非常庞大，建议改用 CDN', 'error')
    return
  }
  const reader = new FileReader()
  reader.onload = () => {
    dataUrl.value = String(reader.result ?? '')
    dims.value = null
    const img = new Image()
    img.onload = () => {
      dims.value = { w: img.naturalWidth, h: img.naturalHeight }
    }
    img.src = dataUrl.value
  }
  reader.onerror = () => toast('读取文件失败', 'error')
  reader.readAsDataURL(f)
  file.value = f
}

function onPick(e: Event) {
  const target = e.target as HTMLInputElement
  const f = target.files?.[0]
  if (f) loadFile(f)
  target.value = ''
}

function onDrop(e: DragEvent) {
  dragging.value = false
  const f = e.dataTransfer?.files?.[0]
  if (f) loadFile(f)
}

function onPaste(e: ClipboardEvent) {
  const items = e.clipboardData?.items
  if (!items) return
  for (const item of items) {
    if (item.kind === 'file') {
      const f = item.getAsFile()
      if (f && f.type.startsWith('image/')) {
        loadFile(f)
        break
      }
    }
  }
}

onMounted(() => window.addEventListener('paste', onPaste))
onUnmounted(() => window.removeEventListener('paste', onPaste))

function clear() {
  file.value = null
  dataUrl.value = ''
  dims.value = null
}

function fmtSize(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1048576) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1048576).toFixed(2)} MB`
}

const rawB64 = computed(() =>
  dataUrl.value.includes(',') ? dataUrl.value.slice(dataUrl.value.indexOf(',') + 1) : '',
)
const mime = computed(() => file.value?.type || sniff(rawB64.value) || '未知类型')
const origSize = computed(() => file.value?.size ?? 0)
const overhead = computed(() =>
  origSize.value ? Math.round(((rawB64.value.length - origSize.value) / origSize.value) * 100) : 0,
)

const output = computed(() => {
  if (!dataUrl.value) return ''
  switch (state.format) {
    case 'b64':
      return rawB64.value
    case 'html': {
      const tag = `<img src="${dataUrl.value}" alt="" />`
      return tag
    }
    case 'css':
      return `background-image: url("${dataUrl.value}");`
    default:
      return dataUrl.value
  }
})
</script>

<template>
  <ToolShell :tool="tool">
    <input ref="inputEl" type="file" accept="image/*" class="hidden" @change="onPick" />

    <div
      v-if="!dataUrl"
      class="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-16 text-center transition-colors"
      :class="dragging ? 'border-accent bg-accent-soft' : 'border-line-2 hover:border-accent/50'"
      @click="inputEl?.click()"
      @dragover.prevent="dragging = true"
      @dragleave="dragging = false"
      @drop.prevent="onDrop"
    >
      <ImagePlus :size="36" class="mb-3 text-ink-3" :class="dragging ? 'text-accent-ink' : ''" />
      <p class="text-[0.875rem] font-medium">拖拽图片到这里，或点击选择文件</p>
      <p class="mt-1.5 text-[0.7813rem] text-ink-3">
        支持 ⌘V 直接粘贴截图 · PNG / JPEG / GIF / WebP / BMP / SVG · ≤ 15MB · 全程本地处理
      </p>
    </div>

    <div v-else class="flex flex-col gap-4 lg:flex-row lg:items-stretch">
      <div class="flex shrink-0 flex-col rounded-xl border border-line bg-surface p-4 shadow-card lg:w-80">
        <img
          :src="dataUrl"
          alt="预览"
          class="max-h-64 w-full rounded-lg border border-line bg-surface-2 object-contain"
        />
        <p class="mt-3 truncate font-mono text-[0.75rem] text-ink-2" :title="file?.name">{{ file?.name || '剪贴板图片' }}</p>
        <div class="mt-2.5 grid grid-cols-2 gap-1.5 text-[0.75rem]">
          <div class="rounded-lg bg-surface-2 px-2.5 py-1.5">
            <span class="block font-mono text-[0.6875rem] uppercase tracking-widest text-ink-3">类型</span>
            <span class="block truncate font-mono" :title="mime">{{ mime }}</span>
          </div>
          <div class="rounded-lg bg-surface-2 px-2.5 py-1.5">
            <span class="block font-mono text-[0.6875rem] uppercase tracking-widest text-ink-3">尺寸</span>
            <span class="block font-mono">{{ dims ? `${dims.w} × ${dims.h}` : '读取中…' }}</span>
          </div>
          <div class="rounded-lg bg-surface-2 px-2.5 py-1.5">
            <span class="block font-mono text-[0.6875rem] uppercase tracking-widest text-ink-3">原始大小</span>
            <span class="block font-mono">{{ fmtSize(origSize) }}</span>
          </div>
          <div class="rounded-lg bg-surface-2 px-2.5 py-1.5">
            <span class="block font-mono text-[0.6875rem] uppercase tracking-widest text-ink-3">Base64 体积</span>
            <span class="block font-mono">+{{ overhead }}% · {{ fmtSize(rawB64.length) }}</span>
          </div>
        </div>
        <div class="mt-3 flex gap-2">
          <button
            class="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-line px-3 py-2 text-[0.7813rem] font-medium text-ink-2 transition-all hover:border-accent/40 hover:text-accent-ink"
            @click="inputEl?.click()"
          >
            <RefreshCw :size="14" />
            换一张
          </button>
          <button
            class="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-danger/40 px-3 py-2 text-[0.7813rem] font-medium text-danger transition-all hover:bg-danger-soft"
            @click="clear"
          >
            <Trash2 :size="14" />
            清空
          </button>
        </div>
      </div>

      <div class="flex min-w-0 flex-1 flex-col gap-3">
        <SegmentedControl v-model="state.format" :options="FORMAT_OPTS" />
        <IOPanel
          :model-value="output"
          :label="FORMAT_OPTS.find((o) => o.value === state.format)?.label ?? '输出'"
          lang="text"
          readonly
          accent
          placeholder="选择图片后生成…"
        />
        <p class="font-mono text-[0.6875rem] leading-relaxed text-ink-3">
          Base64 编码会让体积增大约 33%；适合内联小图标与关键首屏图，大图建议走 CDN。示例：background-size 与 MIME 类型请按实际场景调整。
        </p>
      </div>
    </div>
  </ToolShell>
</template>
