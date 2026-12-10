<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { Check, ClipboardPaste, Contrast, Copy, ImagePlus, Pipette, Sparkles, Trash2 } from 'lucide-vue-next'
import { extractDominantColors, toHex, type ExtractedColor } from './colorMath'
import { useToast } from '@/core/composables/useToast'

const props = defineProps<{
  externalFile?: File | null
}>()

const emit = defineEmits<{
  pick: [hex: string]
}>()

const { toast } = useToast()

const canvasRef = ref<HTMLCanvasElement | null>(null)
const loupeCanvasRef = ref<HTMLCanvasElement | null>(null)
const hasImage = ref(false)
const imageMeta = ref({ name: '', width: 0, height: 0 })
const dragging = ref(false)
const greyscaleTest = ref(false)
const dominantColors = ref<ExtractedColor[]>([])
const copiedHex = ref('')

// Loupe state
const hoverActive = ref(false)
const hoverHex = ref('#000000')
const hoverRgb = ref('0, 0, 0')
const hoverCoord = ref({ x: 0, y: 0 })
const loupePos = ref({ left: 0, top: 0 })

let cachedImageData: ImageData | null = null
let objectUrl: string | null = null

watch(
  () => props.externalFile,
  (file) => {
    if (file) void loadFile(file)
  },
)

onBeforeUnmount(() => {
  if (objectUrl) URL.revokeObjectURL(objectUrl)
})

async function drawImageSource(img: HTMLImageElement, name: string) {
  const maxDim = 1600
  let w = img.naturalWidth || img.width
  let h = img.naturalHeight || img.height
  if (w > maxDim || h > maxDim) {
    const scale = maxDim / Math.max(w, h)
    w = Math.round(w * scale)
    h = Math.round(h * scale)
  }

  hasImage.value = true
  imageMeta.value = { name, width: w, height: h }
  await nextTick()

  const canvas = canvasRef.value
  if (!canvas) return
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return
  ctx.clearRect(0, 0, w, h)
  ctx.drawImage(img, 0, 0, w, h)

  cachedImageData = ctx.getImageData(0, 0, w, h)
  dominantColors.value = extractDominantColors(cachedImageData, 8)
}

async function loadFile(file: File) {
  if (!file.type.startsWith('image/')) {
    toast('请上传或粘贴图片文件（PNG / JPG / WebP / SVG）', 'error')
    return
  }
  if (objectUrl) URL.revokeObjectURL(objectUrl)
  objectUrl = URL.createObjectURL(file)
  const img = new Image()
  img.onload = () => {
    void drawImageSource(img, file.name || '剪贴板截图')
    toast(`已加载图片，自动提取 ${dominantColors.value.length || 8} 个主色`)
  }
  img.onerror = () => {
    toast('图片解码失败，请更换文件重试', 'error')
  }
  img.src = objectUrl
}

function loadDemoImage() {
  // Generate a crisp synthetic UI card graphic on an offscreen canvas for instant testing
  const off = document.createElement('canvas')
  off.width = 720
  off.height = 420
  const ctx = off.getContext('2d')!

  // Soft background
  ctx.fillStyle = '#f8fafc'
  ctx.fillRect(0, 0, 720, 420)

  // Left sidebar
  ctx.fillStyle = '#0f172a'
  ctx.fillRect(0, 0, 170, 420)
  ctx.fillStyle = '#38bdf8'
  ctx.fillRect(24, 34, 96, 14)
  ctx.fillStyle = '#334155'
  for (let i = 0; i < 4; i++) {
    ctx.fillRect(24, 78 + i * 36, 120, 22)
  }

  // Top banner card
  const grad = ctx.createLinearGradient(200, 30, 690, 180)
  grad.addColorStop(0, '#2563eb')
  grad.addColorStop(0.55, '#7c3aed')
  grad.addColorStop(1, '#ec4899')
  ctx.fillStyle = grad
  ctx.fillRect(200, 30, 490, 150)

  // Accent blocks
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(200, 206, 232, 184)
  ctx.fillRect(458, 206, 232, 184)

  ctx.fillStyle = '#10b981'
  ctx.fillRect(224, 234, 88, 36)
  ctx.fillStyle = '#f59e0b'
  ctx.fillRect(326, 234, 82, 36)
  ctx.fillStyle = '#ff4d00'
  ctx.fillRect(224, 290, 184, 72)

  ctx.fillStyle = '#0f766e'
  ctx.fillRect(482, 234, 184, 52)
  ctx.fillStyle = '#e11d48'
  ctx.fillRect(482, 304, 184, 58)

  const img = new Image()
  img.onload = () => void drawImageSource(img, '示例 UI 稿.png')
  img.src = off.toDataURL('image/png')
}

function onFileChange(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  if (file) void loadFile(file)
  input.value = ''
}

function onDrop(e: DragEvent) {
  dragging.value = false
  const file = e.dataTransfer?.files?.[0]
  if (file) void loadFile(file)
}

function getPixelAt(x: number, y: number): [number, number, number] {
  if (!cachedImageData) return [0, 0, 0]
  const cx = Math.max(0, Math.min(cachedImageData.width - 1, x))
  const cy = Math.max(0, Math.min(cachedImageData.height - 1, y))
  const off = (cy * cachedImageData.width + cx) * 4
  return [cachedImageData.data[off]!, cachedImageData.data[off + 1]!, cachedImageData.data[off + 2]!]
}

function drawLoupe(px: number, py: number) {
  const lCanvas = loupeCanvasRef.value
  if (!lCanvas || !cachedImageData) return
  const ctx = lCanvas.getContext('2d')
  if (!ctx) return

  const cells = 11 // 11x11 grid
  const half = Math.floor(cells / 2)
  const cellSize = 11 // 121x121 canvas
  ctx.clearRect(0, 0, lCanvas.width, lCanvas.height)

  for (let dy = -half; dy <= half; dy++) {
    for (let dx = -half; dx <= half; dx++) {
      const sx = px + dx
      const sy = py + dy
      if (sx < 0 || sy < 0 || sx >= cachedImageData.width || sy >= cachedImageData.height) {
        ctx.fillStyle = '#18181b'
      } else {
        const [r, g, b] = getPixelAt(sx, sy)
        ctx.fillStyle = `rgb(${r},${g},${b})`
      }
      ctx.fillRect((dx + half) * cellSize, (dy + half) * cellSize, cellSize, cellSize)
    }
  }

  // Subtle grid lines
  ctx.strokeStyle = 'rgba(255,255,255,0.18)'
  ctx.lineWidth = 0.5
  for (let i = 1; i < cells; i++) {
    ctx.beginPath()
    ctx.moveTo(i * cellSize, 0)
    ctx.lineTo(i * cellSize, cells * cellSize)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(0, i * cellSize)
    ctx.lineTo(cells * cellSize, i * cellSize)
    ctx.stroke()
  }

  // Center pixel highlight
  ctx.strokeStyle = '#ffffff'
  ctx.lineWidth = 1.5
  ctx.strokeRect(half * cellSize + 0.5, half * cellSize + 0.5, cellSize - 1, cellSize - 1)
  ctx.strokeStyle = '#000000'
  ctx.lineWidth = 1
  ctx.strokeRect(half * cellSize - 0.5, half * cellSize - 0.5, cellSize + 1, cellSize + 1)
}

function onCanvasMove(e: MouseEvent) {
  const canvas = canvasRef.value
  if (!canvas || !cachedImageData) return
  const rect = canvas.getBoundingClientRect()
  const rx = (e.clientX - rect.left) / rect.width
  const ry = (e.clientY - rect.top) / rect.height
  if (rx < 0 || rx > 1 || ry < 0 || ry > 1) {
    hoverActive.value = false
    return
  }

  const px = Math.min(cachedImageData.width - 1, Math.max(0, Math.floor(rx * cachedImageData.width)))
  const py = Math.min(cachedImageData.height - 1, Math.max(0, Math.floor(ry * cachedImageData.height)))
  const [r, g, b] = getPixelAt(px, py)
  hoverHex.value = toHex(r, g, b)
  hoverRgb.value = `${r}, ${g}, ${b}`
  hoverCoord.value = { x: px, y: py }
  hoverActive.value = true

  // Position loupe inside container, flipping left/up near edges
  const localX = e.clientX - rect.left
  const localY = e.clientY - rect.top
  const loupeW = 136
  const loupeH = 166
  loupePos.value = {
    left: localX + 18 + loupeW > rect.width ? Math.max(8, localX - loupeW - 14) : localX + 18,
    top: localY + 18 + loupeH > rect.height ? Math.max(8, localY - loupeH - 14) : localY + 18,
  }

  void nextTick(() => drawLoupe(px, py))
}

function onCanvasClick() {
  if (!hoverActive.value) return
  selectColor(hoverHex.value)
}

function selectColor(hex: string) {
  emit('pick', hex)
  navigator.clipboard?.writeText(hex)
  copiedHex.value = hex
  toast(`已取色并复制 ${hex}`)
  setTimeout(() => {
    if (copiedHex.value === hex) copiedHex.value = ''
  }, 1400)
}

function clearImage() {
  hasImage.value = false
  cachedImageData = null
  dominantColors.value = []
  hoverActive.value = false
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <!-- Empty / Drop Zone -->
    <div
      v-if="!hasImage"
      class="flex min-h-[280px] flex-col items-center justify-center rounded-xl border-2 border-dashed bg-surface p-8 text-center transition-colors"
      :class="dragging ? 'border-pink bg-pink-soft/30' : 'border-line hover:border-line-strong'"
      @dragover.prevent="dragging = true"
      @dragleave="dragging = false"
      @drop.prevent="onDrop"
    >
      <div class="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-pink/25 bg-pink-soft text-pink">
        <Pipette :size="22" />
      </div>
      <p class="font-display text-[0.9375rem] font-semibold text-ink">
        直接按 <kbd class="rounded border border-line bg-surface-2 px-1.5 py-0.5 font-mono text-[0.75rem]">⌘V / Ctrl+V</kbd> 粘贴截图，或拖入图片
      </p>
      <p class="mt-1.5 max-w-md text-[0.7813rem] text-ink-3">
        支持像素级放大镜精准取色（跨浏览器可用，不依赖系统 EyeDropper）并自动提取画面 Top 8 主色板。
      </p>
      <div class="mt-4 flex flex-wrap items-center justify-center gap-2.5">
        <label class="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-pink/30 bg-pink-soft px-3.5 py-2 text-[0.7813rem] font-medium text-pink transition-opacity hover:opacity-85">
          <ImagePlus :size="14" />
          选择本地图片
          <input type="file" accept="image/*" class="hidden" @change="onFileChange" />
        </label>
        <button
          type="button"
          class="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface-2 px-3.5 py-2 text-[0.7813rem] font-medium text-ink-2 transition-colors hover:border-line-strong hover:text-ink"
          @click="loadDemoImage"
        >
          <Sparkles :size="14" />
          加载示例 UI 图体验
        </button>
      </div>
    </div>

    <!-- Active Canvas + Loupe + Extracted Palette -->
    <template v-else>
      <div class="rounded-xl border border-line bg-surface p-3.5 shadow-card">
        <div class="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <span class="font-mono text-[0.7188rem] font-semibold text-ink">{{ imageMeta.name }}</span>
            <span class="rounded border border-line bg-surface-2 px-1.5 py-0.5 font-mono text-[0.6875rem] text-ink-3">
              {{ imageMeta.width }} × {{ imageMeta.height }}
            </span>
            <span class="hidden font-mono text-[0.6875rem] text-ink-3 sm:inline">
              移动鼠标放大镜取色 · 点击像素即可复制并同步到多端代码
            </span>
          </div>
          <div class="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              class="inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[0.75rem] font-medium transition-colors"
              :class="
                greyscaleTest
                  ? 'border-ink bg-ink text-surface'
                  : 'border-line bg-surface-2 text-ink-2 hover:border-line-strong hover:text-ink'
              "
              title="将画面转为黑白灰度，检验明度层级是否清晰（点击像素仍提取原图色值）"
              @click="greyscaleTest = !greyscaleTest"
            >
              <Contrast :size="12" />
              {{ greyscaleTest ? '灰度检验中' : '灰度检验' }}
            </button>
            <span class="hidden items-center gap-1 font-mono text-[0.6875rem] text-ink-3 sm:inline-flex">
              <ClipboardPaste :size="12" />
              随时 ⌘V 换图
            </span>
            <label class="inline-flex cursor-pointer items-center gap-1 rounded-md border border-line bg-surface-2 px-2.5 py-1 text-[0.75rem] text-ink-2 hover:text-ink">
              <ImagePlus :size="12" />
              换图
              <input type="file" accept="image/*" class="hidden" @change="onFileChange" />
            </label>
            <button
              type="button"
              class="inline-flex items-center gap-1 rounded-md border border-line bg-surface-2 px-2.5 py-1 text-[0.75rem] text-ink-3 hover:text-danger"
              @click="clearImage"
            >
              <Trash2 :size="12" />
              清除
            </button>
          </div>
        </div>

        <!-- Canvas Stage -->
        <div
          class="relative flex max-h-[460px] items-center justify-center overflow-hidden rounded-lg border border-line/80 bg-[repeating-conic-gradient(var(--surface-2)_0%_25%,transparent_0%_50%)] bg-[length:16px_16px]"
          @dragover.prevent="dragging = true"
          @dragleave="dragging = false"
          @drop.prevent="onDrop"
        >
          <div class="relative inline-block max-h-[460px] max-w-full">
            <canvas
              ref="canvasRef"
              class="block max-h-[460px] max-w-full cursor-crosshair object-contain transition-[filter] duration-200"
              :class="greyscaleTest ? 'grayscale' : ''"
              @mousemove="onCanvasMove"
              @mouseleave="hoverActive = false"
              @click="onCanvasClick"
            />

            <!-- Floating Pixel Loupe -->
            <div
              v-show="hoverActive"
              class="pointer-events-none absolute z-20 w-[136px] overflow-hidden rounded-xl border border-ink/20 bg-surface shadow-lg"
              :style="{ left: `${loupePos.left}px`, top: `${loupePos.top}px` }"
            >
              <canvas ref="loupeCanvasRef" width="121" height="121" class="mx-auto mt-1.5 block rounded-lg border border-line" />
              <div class="flex items-center gap-1.5 px-2 py-1.5">
                <span
                  class="h-4 w-4 shrink-0 rounded border border-line"
                  :style="{ background: hoverHex }"
                />
                <div class="min-w-0 flex-1 leading-tight">
                  <div class="font-mono text-[0.6875rem] font-semibold text-ink">{{ hoverHex }}</div>
                  <div class="truncate font-mono text-[0.6875rem] text-ink-3">({{ hoverCoord.x }}, {{ hoverCoord.y }})</div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <p
          v-if="greyscaleTest"
          class="mt-2 rounded-lg border border-line bg-surface-2/70 px-3 py-1.5 font-mono text-[0.6875rem] text-ink-2"
        >
          灰度检验已开启：如果黑白状态下主按钮、标题、次要文本的层级依然清晰，说明明度对比合理（点击画布仍取原图色值）。
        </p>
      </div>

      <!-- Extracted Dominant Palette -->
      <div v-if="dominantColors.length" class="rounded-xl border border-line bg-surface p-4 shadow-card">
        <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
          <span class="font-display text-[0.8438rem] font-semibold text-ink">
            自动提取主色板（Top {{ dominantColors.length }}）
          </span>
          <span class="font-mono text-[0.6875rem] text-ink-3">点击色块直接复制 HEX 并同步为当前工作色</span>
        </div>

        <!-- Proportional distribution bar -->
        <div class="mb-3 flex h-3 w-full overflow-hidden rounded-full border border-line/60">
          <button
            v-for="c in dominantColors"
            :key="`bar-${c.hex}`"
            type="button"
            class="h-full transition-opacity hover:opacity-80"
            :style="{ width: `${c.ratio}%`, background: c.hex }"
            :title="`${c.hex} (${c.ratio.toFixed(1)}%)`"
            @click="selectColor(c.hex)"
          />
        </div>

        <div class="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
          <button
            v-for="c in dominantColors"
            :key="c.hex"
            type="button"
            class="group flex flex-col overflow-hidden rounded-xl border border-line bg-surface-2/40 text-left transition-all hover:-translate-y-0.5 hover:border-line-strong hover:shadow-card"
            @click="selectColor(c.hex)"
          >
            <div class="h-12 w-full" :style="{ background: c.hex }" />
            <div class="flex items-center justify-between px-2 py-1.5">
              <div class="min-w-0">
                <div class="truncate font-mono text-[0.7188rem] font-semibold text-ink">{{ c.hex }}</div>
                <div class="font-mono text-[0.6875rem] text-ink-3">{{ c.ratio.toFixed(1) }}%</div>
              </div>
              <Check v-if="copiedHex === c.hex" :size="12" class="shrink-0 text-teal" />
              <Copy v-else :size="12" class="shrink-0 text-ink-3 opacity-0 transition-opacity group-hover:opacity-100" />
            </div>
          </button>
        </div>

        <p
          v-if="greyscaleTest"
          class="mt-2 rounded-lg border border-line bg-surface-2/70 px-3 py-1.5 font-mono text-[0.6875rem] text-ink-2"
        >
          灰度检验已开启：如果黑白状态下主按钮、标题、次要文本的层级依然清晰，说明明度对比合理（点击画布仍取原图色值）。
        </p>
      </div>
    </template>
  </div>
</template>
