<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  Check,
  Code2,
  Contrast,
  Copy,
  Moon,
  Palette,
  Pipette,
  Shuffle,
  Sparkles,
  Sun,
} from 'lucide-vue-next'
import ToolShell from '@/components/tool-kit/ToolShell.vue'
import SegmentedControl from '@/components/tool-kit/SegmentedControl.vue'
import ToggleSwitch from '@/components/tool-kit/ToggleSwitch.vue'
import ColorPickerPad from './ColorPickerPad.vue'
import {
  buildScaleExport,
  contrastRatio,
  findNearestTailwind,
  formatOklch,
  generateDesignScale,
  hsvToRgb,
  parseColor,
  randomPleasingColor,
  rgbToHsl,
  rgbToHsv,
  toHex,
  wcagGrade,
  type Hsva,
  type ScaleExportFormat,
} from './colorMath'
import { getTool } from '@/core/registry/tools'
import { usePersisted } from '@/core/composables/usePersisted'
import { useToast } from '@/core/composables/useToast'

interface EyeDropperCtor {
  new (): { open: () => Promise<{ sRGBHex: string }> }
}

const tool = getTool('color')!
const { toast } = useToast()

const state = usePersisted('tool:color:v2', {
  input: '#ff4d00',
  tokenName: 'brand',
  exportFormat: 'tailwind' as ScaleExportFormat,
  exportOklch: false,
  previewDark: false,
})

const PRESETS = ['#ff4d00', '#0f766e', '#2563eb', '#7c3aed', '#e11d48', '#d97706', '#059669']
const hasEyeDropper = typeof window !== 'undefined' && 'EyeDropper' in window

const copied = ref('')
const lastValid = ref(parseColor(state.input) ?? { r: 255, g: 77, b: 0, a: 1 })
const hsva = ref<Hsva>(initHsva(lastValid.value))
let syncingFromPad = false

function initHsva(rgba: { r: number; g: number; b: number; a: number }): Hsva {
  const [h, s, v] = rgbToHsv(rgba.r, rgba.g, rgba.b)
  return { h, s, v, a: rgba.a }
}

const parsed = computed(() => parseColor(state.input))

watch(parsed, (val) => {
  if (!val) return
  lastValid.value = val
  if (!syncingFromPad) {
    const [h, s, v] = rgbToHsv(val.r, val.g, val.b)
    // Preserve current hue when picking pure black/white/gray
    hsva.value = { h: s === 0 ? hsva.value.h : h, s, v, a: val.a }
  }
})

function onPadUpdate(next: Hsva) {
  hsva.value = next
  const [r, g, b] = hsvToRgb(next.h, next.s, next.v)
  syncingFromPad = true
  state.input = toHex(r, g, b, next.a)
  queueMicrotask(() => {
    syncingFromPad = false
  })
}

const activeRgba = computed(() => parsed.value ?? lastValid.value)
const activeHex = computed(() => toHex(activeRgba.value.r, activeRgba.value.g, activeRgba.value.b, activeRgba.value.a))
const activeSolidHex = computed(() => toHex(activeRgba.value.r, activeRgba.value.g, activeRgba.value.b))

const nearestTw = computed(() =>
  findNearestTailwind(activeRgba.value.r, activeRgba.value.g, activeRgba.value.b),
)

const contrast = computed(() => {
  const { r, g, b } = activeRgba.value
  const white = contrastRatio(r, g, b, 1)
  const black = contrastRatio(r, g, b, 0)
  const best =
    white >= black
      ? { text: '白字推荐', hex: '#ffffff', ratio: white }
      : { text: '黑字推荐', hex: '#18181b', ratio: black }
  return { best, white, black, grade: wcagGrade(best.ratio) }
})

const formats = computed(() => {
  const { r, g, b, a } = activeRgba.value
  const [h, s, l] = rgbToHsl(r, g, b)
  const alphaPct = Math.round(a * 100)
  return [
    { label: 'HEX', value: activeHex.value },
    { label: 'OKLCH', value: formatOklch(r, g, b, a) },
    {
      label: a < 0.999 ? 'RGBA' : 'RGB',
      value: a < 0.999 ? `rgb(${r} ${g} ${b} / ${alphaPct}%)` : `rgb(${r}, ${g}, ${b})`,
    },
    {
      label: a < 0.999 ? 'HSLA' : 'HSL',
      value: a < 0.999 ? `hsl(${h} ${s}% ${l}% / ${alphaPct}%)` : `hsl(${h}, ${s}%, ${l}%)`,
    },
  ]
})

const scale = computed(() => generateDesignScale(activeRgba.value))

const scaleByStep = computed(() => {
  const map = new Map<number, (typeof scale.value)[number]>()
  for (const s of scale.value) map.set(s.step, s)
  return map
})

const exportCode = computed(() =>
  buildScaleExport(scale.value, state.tokenName, state.exportFormat, state.exportOklch),
)

const EXPORT_OPTS = [
  { value: 'tailwind', label: 'Tailwind v4' },
  { value: 'css', label: 'CSS 变量' },
  { value: 'json', label: 'JSON' },
]

async function copyText(value: string, key: string, label?: string) {
  try {
    await navigator.clipboard.writeText(value)
    copied.value = key
    setTimeout(() => {
      if (copied.value === key) copied.value = ''
    }, 1200)
    if (label) toast(`已复制 ${label}`)
  } catch {
    toast('复制失败', 'error')
  }
}

async function pickFromScreen() {
  if (!hasEyeDropper) return
  try {
    const EyeDropperAPI = (window as unknown as { EyeDropper: EyeDropperCtor }).EyeDropper
    const result = await new EyeDropperAPI().open()
    state.input = result.sRGBHex
    toast(`吸管取色：${result.sRGBHex}`)
  } catch {
    // user cancelled
  }
}

function randomize() {
  state.input = randomPleasingColor()
}
</script>

<template>
  <ToolShell :tool="tool">
    <!-- Top Action Bar -->
    <div class="mb-4 flex flex-wrap items-center gap-2.5">
      <div class="flex items-center gap-1.5">
        <span class="mr-0.5 font-mono text-[11px] uppercase tracking-widest text-ink-3">预设</span>
        <button
          v-for="p in PRESETS"
          :key="p"
          class="h-6.5 w-6.5 rounded-lg border transition-transform hover:scale-110"
          :class="activeSolidHex.toLowerCase() === p ? 'border-ink ring-2 ring-accent/35' : 'border-line'"
          :style="{ background: p }"
          :title="p"
          @click="state.input = p"
        />
      </div>

      <div class="ml-auto flex flex-wrap items-center gap-2">
        <button
          v-if="hasEyeDropper"
          class="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[12px] font-medium text-ink-2 transition-all hover:border-pink/40 hover:text-pink"
          title="从屏幕任意位置吸取颜色"
          @click="pickFromScreen"
        >
          <Pipette :size="14" />
          屏幕吸管
        </button>
        <button
          class="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[12px] font-medium text-ink-2 transition-all hover:border-accent/40 hover:text-accent-ink"
          title="生成一个协调的品牌主色"
          @click="randomize"
        >
          <Shuffle :size="14" />
          随机灵感色
        </button>
      </div>
    </div>

    <!-- Main 2-Column Studio Grid -->
    <div class="grid grid-cols-1 gap-4 lg:grid-cols-12">
      <!-- Left: Interactive Picker + Smart Input -->
      <section class="flex flex-col gap-4 rounded-xl border border-line bg-surface p-4 shadow-card lg:col-span-5">
        <ColorPickerPad :model-value="hsva" @update:model-value="onPadUpdate" />

        <div class="space-y-2.5 border-t border-line pt-3.5">
          <div class="flex items-center gap-2.5">
            <div
              class="h-11 w-11 shrink-0 rounded-xl border border-line-2 shadow-xs"
              :style="{ background: activeHex }"
            />
            <div class="min-w-0 flex-1">
              <input
                v-model="state.input"
                class="w-full rounded-lg border bg-surface-2 px-3 py-2 font-mono text-[14px] outline-none transition-colors placeholder:text-ink-3 focus:bg-surface"
                :class="parsed ? 'border-line focus:border-pink/50' : 'border-danger/60 text-danger'"
                placeholder="#ff4d00 / rgb(...) / hsl(...) / oklch(...)"
              />
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <span
              class="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-medium"
              :class="
                contrast.best.ratio >= 4.5
                  ? 'border-teal/25 bg-teal-soft text-teal'
                  : 'border-amber/25 bg-amber-soft text-amber'
              "
            >
              <Contrast :size="12" />
              {{ contrast.best.text }} {{ contrast.best.ratio.toFixed(2) }}:1 · {{ contrast.grade }}
            </span>
            <span class="rounded-full border border-line bg-surface-2 px-2.5 py-0.5 font-mono text-[11px] text-ink-2">
              ≈ {{ nearestTw }}
            </span>
          </div>
        </div>
      </section>

      <!-- Right: Live UI Component Preview -->
      <section class="flex flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-card lg:col-span-7">
        <div class="flex items-center gap-2 border-b border-line bg-surface-2/40 px-4 py-2.5">
          <Sparkles :size="14" class="text-pink" />
          <span class="font-display text-[13px] font-semibold">实时组件预览</span>
          <span class="font-mono text-[11px] text-ink-3">拖动左侧色板即时查看 UI 质感</span>
          <button
            class="ml-auto inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1 text-[11.5px] font-medium text-ink-2 transition-colors hover:text-ink"
            @click="state.previewDark = !state.previewDark"
          >
            <Moon v-if="state.previewDark" :size="13" />
            <Sun v-else :size="13" />
            {{ state.previewDark ? '暗色画布' : '浅色画布' }}
          </button>
        </div>

        <div
          class="flex flex-1 flex-col justify-between gap-5 p-5 transition-colors"
          :style="{
            background: state.previewDark ? '#141417' : '#ffffff',
            color: state.previewDark ? '#f4f4f5' : '#18181b',
          }"
        >
          <!-- Buttons Row -->
          <div class="space-y-2">
            <p class="font-mono text-[10.5px] uppercase tracking-widest opacity-55">Buttons & Badges</p>
            <div class="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                class="rounded-lg px-4 py-2 text-[13px] font-semibold shadow-xs transition-transform active:scale-95"
                :style="{ background: activeSolidHex, color: contrast.best.hex }"
              >
                主操作按钮
              </button>
              <button
                type="button"
                class="rounded-lg px-4 py-2 text-[13px] font-medium"
                :style="{
                  background: state.previewDark ? scaleByStep.get(950)?.hex : scaleByStep.get(100)?.hex,
                  color: state.previewDark ? scaleByStep.get(300)?.hex : scaleByStep.get(700)?.hex,
                }"
              >
                柔和次按钮
              </button>
              <button
                type="button"
                class="rounded-lg border px-4 py-2 text-[13px] font-medium"
                :style="{
                  borderColor: state.previewDark ? scaleByStep.get(700)?.hex : scaleByStep.get(300)?.hex,
                  color: state.previewDark ? scaleByStep.get(300)?.hex : scaleByStep.get(700)?.hex,
                }"
              >
                描边按钮
              </button>
              <span
                class="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-medium"
                :style="{
                  background: state.previewDark ? scaleByStep.get(950)?.hex : scaleByStep.get(50)?.hex,
                  color: state.previewDark ? scaleByStep.get(300)?.hex : scaleByStep.get(700)?.hex,
                  border: `1px solid ${state.previewDark ? scaleByStep.get(800)?.hex : scaleByStep.get(200)?.hex}`,
                }"
              >
                <span class="h-1.5 w-1.5 rounded-full" :style="{ background: activeSolidHex }" />
                v2.4 已发布
              </span>
            </div>
          </div>

          <!-- Sample Alert & Stat Card -->
          <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div
              class="rounded-xl border p-3.5"
              :style="{
                background: state.previewDark ? scaleByStep.get(950)?.hex : scaleByStep.get(50)?.hex,
                borderColor: state.previewDark ? scaleByStep.get(800)?.hex : scaleByStep.get(200)?.hex,
              }"
            >
              <p
                class="text-[12.5px] font-semibold"
                :style="{ color: state.previewDark ? scaleByStep.get(200)?.hex : scaleByStep.get(800)?.hex }"
              >
                品牌提示卡片
              </p>
              <p
                class="mt-1 text-[12px] leading-relaxed"
                :style="{ color: state.previewDark ? scaleByStep.get(300)?.hex : scaleByStep.get(700)?.hex }"
              >
                基于 OKLCH 50–950 色阶自动配对浅底、边框与深字，明暗主题均清晰可读。
              </p>
            </div>

            <div
              class="rounded-xl border p-3.5"
              :style="{
                background: state.previewDark ? '#1c1c21' : '#fafafa',
                borderColor: state.previewDark ? '#27272a' : '#e4e4e7',
              }"
            >
              <div class="flex items-baseline justify-between">
                <span class="text-[12px] opacity-65">构建完成度</span>
                <span
                  class="font-mono text-[15px] font-bold"
                  :style="{ color: state.previewDark ? scaleByStep.get(400)?.hex : scaleByStep.get(600)?.hex }"
                >
                  84%
                </span>
              </div>
              <div
                class="mt-2.5 h-2 overflow-hidden rounded-full"
                :style="{ background: state.previewDark ? '#27272a' : '#e4e4e7' }"
              >
                <div class="h-full w-[84%] rounded-full transition-all" :style="{ background: activeSolidHex }" />
              </div>
              <div class="mt-2.5 flex items-center justify-between font-mono text-[10.5px] opacity-60">
                <span>vs 白 {{ contrast.white.toFixed(2) }}:1</span>
                <span>vs 黑 {{ contrast.black.toFixed(2) }}:1</span>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>

    <!-- Modern Formats Strip -->
    <div class="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
      <button
        v-for="f in formats"
        :key="f.label"
        class="group rounded-xl border border-line bg-surface px-3.5 py-3 text-left shadow-card transition-all hover:border-pink/40"
        @click="copyText(f.value, f.label, f.label)"
      >
        <div class="mb-1 flex items-center gap-2">
          <span class="font-mono text-[10.5px] font-semibold uppercase tracking-widest text-pink">{{ f.label }}</span>
          <Check v-if="copied === f.label" :size="13" class="ml-auto text-teal" />
          <Copy v-else :size="13" class="ml-auto text-ink-3 opacity-0 transition-opacity group-hover:opacity-100" />
        </div>
        <p class="truncate font-mono text-[12.5px] text-ink">{{ f.value }}</p>
      </button>
    </div>

    <!-- 50-950 OKLCH Brand Scale + Token Exporter -->
    <section class="mt-4 rounded-xl border border-line bg-surface p-4 shadow-card">
      <div class="mb-3 flex flex-wrap items-center gap-2">
        <Palette :size="15" class="text-pink" />
        <span class="font-display text-[13.5px] font-semibold">50–950 品牌色阶（OKLCH）</span>
        <span class="font-mono text-[11px] text-ink-3">单击复制色值 · 双击设为当前色</span>

        <div class="ml-auto flex flex-wrap items-center gap-2">
          <label class="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface-2 px-2.5 py-1 text-[12px]">
            <span class="font-mono text-[11px] text-ink-3">Token</span>
            <input
              v-model="state.tokenName"
              class="w-20 bg-transparent font-mono text-[12px] text-ink outline-none focus-visible:outline-none"
              placeholder="brand"
            />
          </label>
          <SegmentedControl v-model="state.exportFormat" :options="EXPORT_OPTS" />
          <ToggleSwitch v-model="state.exportOklch" label="OKLCH" />
        </div>
      </div>

      <!-- 11 Swatches -->
      <div class="grid grid-cols-4 gap-1.5 sm:grid-cols-6 lg:grid-cols-11">
        <button
          v-for="s in scale"
          :key="s.step"
          class="group relative flex h-20 flex-col justify-between rounded-xl border p-2 text-left transition-transform hover:-translate-y-0.5"
          :class="s.isAnchor ? 'border-ink ring-2 ring-accent/40' : 'border-black/10'"
          :style="{ background: s.hex, color: s.textColor }"
          :title="`${s.step} · ${s.hex} · ${s.oklch}`"
          @click="copyText(state.exportOklch ? s.oklch : s.hex, `scale-${s.step}`, `${state.tokenName}-${s.step}`)"
          @dblclick.stop="state.input = s.hex"
        >
          <div class="flex items-center justify-between">
            <span class="font-mono text-[11px] font-bold">{{ s.step }}</span>
            <span
              v-if="s.isAnchor"
              class="h-1.5 w-1.5 rounded-full"
              :style="{ background: s.textColor }"
              title="当前输入色锚点"
            />
          </div>
          <span class="font-mono text-[10px] opacity-85">
            {{ copied === `scale-${s.step}` ? '已复制' : s.hex }}
          </span>
        </button>
      </div>

      <!-- Exported Code Snippet -->
      <div class="mt-3.5 overflow-hidden rounded-xl border border-line bg-bg-deep">
        <div class="flex items-center gap-2 border-b border-line bg-surface-2/50 px-3.5 py-2">
          <Code2 :size="14" class="text-ink-3" />
          <span class="font-mono text-[11px] text-ink-3">
            {{ state.exportFormat === 'tailwind' ? 'Tailwind CSS v4 @theme' : state.exportFormat === 'css' ? 'CSS Custom Properties' : 'Design Tokens JSON' }}
          </span>
          <button
            class="ml-auto inline-flex items-center gap-1.5 rounded-md border border-line bg-surface px-2.5 py-1 text-[11.5px] font-medium text-ink-2 transition-colors hover:border-accent/40 hover:text-accent-ink"
            @click="copyText(exportCode, 'export-code', '色阶代码')"
          >
            <Check v-if="copied === 'export-code'" :size="13" class="text-teal" />
            <Copy v-else :size="13" />
            {{ copied === 'export-code' ? '已复制代码' : '复制代码' }}
          </button>
        </div>
        <pre class="max-h-48 overflow-auto p-3.5 font-mono text-[12px] leading-relaxed text-ink-2">{{ exportCode }}</pre>
      </div>
    </section>
  </ToolShell>
</template>
