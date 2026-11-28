<script setup lang="ts">
import { computed, ref } from 'vue'
import { Palette, Copy, Check, Contrast } from 'lucide-vue-next'
import ToolShell from '@/components/tool-kit/ToolShell.vue'
import SegmentedControl from '@/components/tool-kit/SegmentedControl.vue'
import { getTool } from '@/core/registry/tools'
import { usePersisted } from '@/core/composables/usePersisted'

const tool = getTool('color')!

const state = usePersisted('tool:color', { input: '#ff4d00', rampMode: 'shade' as 'shade' | 'tint' })
const copied = ref('')

interface Rgba { r: number; g: number; b: number; a: number }

function parseColor(raw: string): Rgba | null {
  const s = raw.trim().toLowerCase()
  let m = s.match(/^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/)
  if (m) {
    let h = m[1]
    if (h.length <= 4) h = [...h].map((c) => c + c).join('')
    return {
      r: parseInt(h.slice(0, 2), 16),
      g: parseInt(h.slice(2, 4), 16),
      b: parseInt(h.slice(4, 6), 16),
      a: h.length >= 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1,
    }
  }
  m = s.match(/^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:[\s,,/]+([\d.]+))?\s*\)$/) || s.match(/^(\d+)[\s,]+(\d+)[\s,]+(\d+)$/)
  if (m) {
    return { r: +m[1], g: +m[2], b: +m[3], a: m[4] !== undefined ? +m[4] : 1 }
  }
  m = s.match(/^hsla?\(\s*([\d.]+)(?:deg)?[\s,]+([\d.]+)%?[\s,]+([\d.]+)%?(?:[\s,,/]+([\d.]+))?\s*\)$/)
  if (m) {
    const [r, g, b] = hslToRgb(+m[1], +m[2] / 100, +m[3] / 100)
    return { r, g, b, a: m[4] !== undefined ? +m[4] : 1 }
  }
  return null
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  h = ((h % 360) + 360) % 360
  const c = (1 - Math.abs(2 * l - 1)) * s
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
  const m = l - c / 2
  const seg = Math.floor(h / 60) % 6
  const table: [number, number, number][] = [
    [c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x],
  ]
  const [r, g, b] = table[seg]
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)]
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255; g /= 255; b /= 255
  const max = Math.max(r, g, b), min = Math.min(r, g, b)
  const l = (max + min) / 2
  const d = max - min
  if (!d) return [0, 0, l]
  const s = d / (1 - Math.abs(2 * l - 1))
  let h: number
  if (max === r) h = 60 * (((g - b) / d) % 6)
  else if (max === g) h = 60 * ((b - r) / d + 2)
  else h = 60 * ((r - g) / d + 4)
  return [Math.round((h + 360) % 360), Math.round(s * 100), Math.round(l * 100)]
}

function rgbToHsv(r: number, g: number, b: number): [number, number, number] {
  r /= 255; g /= 255; b /= 255
  const max = Math.max(r, g, b), min = Math.min(r, g, b)
  const d = max - min
  const v = max
  const s = max ? d / max : 0
  let h = 0
  if (d) {
    if (max === r) h = 60 * (((g - b) / d) % 6)
    else if (max === g) h = 60 * ((b - r) / d + 2)
    else h = 60 * ((r - g) / d + 4)
  }
  return [Math.round((h + 360) % 360), Math.round(s * 100), Math.round(v * 100)]
}

function rgbToCmyk(r: number, g: number, b: number): [number, number, number, number] {
  r /= 255; g /= 255; b /= 255
  const k = 1 - Math.max(r, g, b)
  if (k === 1) return [0, 0, 0, 100]
  const c = (1 - r - k) / (1 - k)
  const mm = (1 - g - k) / (1 - k)
  const y = (1 - b - k) / (1 - k)
  return [Math.round(c * 100), Math.round(mm * 100), Math.round(y * 100), Math.round(k * 100)]
}

function luminance(r: number, g: number, b: number): number {
  const f = (v: number) => {
    v /= 255
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
}

function hex(r: number, g: number, b: number): string {
  return '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')
}

const parsed = computed(() => parseColor(state.input))

const formats = computed(() => {
  if (!parsed.value) return []
  const { r, g, b, a } = parsed.value
  const [h, s, l] = rgbToHsl(r, g, b)
  const [hv, sv, vv] = rgbToHsv(r, g, b)
  const [c, mm, y, k] = rgbToCmyk(r, g, b)
  const list = [
    { label: 'HEX', value: hex(r, g, b) },
    { label: 'RGB', value: `rgb(${r}, ${g}, ${b})` },
    { label: 'RGBA', value: `rgba(${r}, ${g}, ${b}, ${a})` },
    { label: 'HSL', value: `hsl(${h}, ${s}%, ${l}%)` },
    { label: 'HSV', value: `hsv(${hv}, ${sv}%, ${vv}%)` },
    { label: 'CMYK', value: `cmyk(${c}%, ${mm}%, ${y}%, ${k}%)` },
  ]
  return a < 1 ? list : list.filter((x) => x.label !== 'RGBA')
})

const ramp = computed(() => {
  if (!parsed.value) return []
  const { r, g, b } = parsed.value
  const [h, , l] = rgbToHsl(r, g, b)
  const out: { hex: string; lightness: number }[] = []
  const start = state.rampMode === 'shade' ? Math.max(8, Math.floor(l / 10) * 10 - 10) : Math.min(90, Math.ceil(l / 10) * 10 + 10)
  for (let i = 0; i < 9; i++) {
    const lightness = Math.min(96, Math.max(4, start + i * (state.rampMode === 'shade' ? -9 : 9)))
    const [rr, gg, bb] = hslToRgb(h, rgbToHsl(r, g, b)[1] / 100, lightness / 100)
    out.push({ hex: hex(rr, gg, bb), lightness })
  }
  return out
})

const contrast = computed(() => {
  if (!parsed.value) return null
  const { r, g, b } = parsed.value
  const L = luminance(r, g, b)
  const ratioWith = (other: number) => {
    const [lo, hi] = L < other ? [L, other] : [other, L]
    return (hi + 0.05) / (lo + 0.05)
  }
  const white = ratioWith(1)
  const black = ratioWith(0)
  const best = white >= black ? { text: '白色文字', hex: '#ffffff', ratio: white } : { text: '黑色文字', hex: '#000000', ratio: black }
  const grade = (v: number) => (v >= 7 ? 'AAA' : v >= 4.5 ? 'AA' : v >= 3 ? 'AA 大字' : '不足')
  return { best, white, black, grade: grade(best.ratio) }
})

async function copy(value: string, key: string) {
  try {
    await navigator.clipboard.writeText(value)
    copied.value = key
    setTimeout(() => (copied.value = ''), 1200)
  } catch {
    copied.value = ''
  }
}

const SAMPLES = ['#ff4d00', 'rgb(15, 118, 110)', 'hsl(262, 83%, 58%)', '#7c3aed']
</script>

<template>
  <ToolShell :tool="tool">
    <div class="mb-4 flex flex-wrap items-center gap-x-5 gap-y-3">
      <div class="flex items-center gap-2">
        <span class="font-mono text-[11px] uppercase tracking-widest text-ink-3">试试</span>
        <button
          v-for="s in SAMPLES"
          :key="s"
          class="h-7 w-7 rounded-lg border border-line transition-transform hover:scale-110"
          :style="{ background: s }"
          :title="s"
          @click="state.input = s"
        />
      </div>
      <SegmentedControl
        v-model="state.rampMode"
        :options="[
          { value: 'shade', label: '变暗色阶' },
          { value: 'tint', label: '变亮色阶' },
        ]"
      />
    </div>
    <div class="flex flex-col gap-3">
      <div class="flex flex-col gap-4 rounded-xl border border-line bg-surface p-4 shadow-card sm:flex-row sm:items-stretch">
        <div
          class="h-24 w-full shrink-0 rounded-xl border border-line-2 sm:h-auto sm:w-40"
          :style="{ background: parsed ? hex(parsed.r, parsed.g, parsed.b) : 'var(--surface-2)' }"
        >
          <p v-if="!parsed" class="flex h-full items-center justify-center text-[12px] text-ink-3">无效色值</p>
        </div>
        <div class="min-w-0 flex-1">
          <label class="mb-2 block font-mono text-[11px] uppercase tracking-widest text-ink-3">输入 HEX / RGB / HSL</label>
          <input
            v-model="state.input"
            class="w-full rounded-lg border border-line bg-surface-2 px-4 py-3 font-mono text-[15px] outline-none transition-colors placeholder:text-ink-3 focus:border-pink/50 focus:bg-surface"
            placeholder="#ff4d00 或 rgb(255,77,0) 或 hsl(16,100%,50%)"
          />
          <div v-if="parsed && contrast" class="mt-3 flex flex-wrap items-center gap-2">
            <span
              class="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-[11.5px] font-medium"
              :class="contrast.best.ratio >= 4.5 ? 'border-teal/25 bg-teal-soft text-teal' : 'border-amber/25 bg-amber-soft text-amber'"
            >
              <Contrast :size="13" />
              {{ contrast.best.text }} {{ contrast.best.ratio.toFixed(2) }}:1 · {{ contrast.grade }}
            </span>
            <span class="font-mono text-[11.5px] text-ink-3">vs 黑 {{ contrast.black.toFixed(2) }} / vs 白 {{ contrast.white.toFixed(2) }}</span>
          </div>
        </div>
      </div>
      <div v-if="formats.length" class="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <button
          v-for="f in formats"
          :key="f.label"
          class="group rounded-xl border border-line bg-surface p-3.5 text-left shadow-card transition-all hover:border-pink/40"
          @click="copy(f.value, f.label)"
        >
          <div class="mb-1 flex items-center gap-2">
            <span class="font-mono text-[10.5px] font-semibold uppercase tracking-widest text-pink">{{ f.label }}</span>
            <Check v-if="copied === f.label" :size="13" class="ml-auto text-teal" />
            <Copy v-else :size="13" class="ml-auto text-ink-3 opacity-0 transition-opacity group-hover:opacity-100" />
          </div>
          <p class="truncate font-mono text-[13px] text-ink">{{ f.value }}</p>
        </button>
      </div>
      <div v-if="ramp.length" class="rounded-xl border border-line bg-surface p-4 shadow-card">
        <div class="mb-3 flex items-center gap-2">
          <Palette :size="14" class="text-pink" />
          <span class="font-display text-[13px] font-semibold">色阶</span>
          <span class="font-mono text-[11px] text-ink-3">点击复制</span>
        </div>
        <div class="grid grid-cols-9 gap-1.5">
          <button
            v-for="(c, i) in ramp"
            :key="i"
            class="group relative h-14 rounded-lg border border-line transition-transform hover:scale-105"
            :style="{ background: c.hex }"
            :title="c.hex"
            @click="copy(c.hex, 'ramp-' + i)"
          >
            <span
              v-if="copied === 'ramp-' + i"
              class="absolute inset-0 flex items-center justify-center rounded-lg bg-black/35 text-white"
            >
              <Check :size="14" />
            </span>
            <span class="absolute bottom-1 left-0 right-0 text-center font-mono text-[9.5px] opacity-0 transition-opacity group-hover:opacity-100" :style="{ color: c.lightness > 55 ? '#1c1917' : '#ffffff' }">
              L{{ c.lightness }}
            </span>
          </button>
        </div>
      </div>
    </div>
    <p class="mt-3 font-mono text-[11px] leading-relaxed text-ink-3">
      支持 HEX（3/4/6/8 位）、rgb/rgba、hsl/hsla 与裸 RGB 数字；色阶基于同色相明度推算；对比度按 WCAG 相对亮度计算，≥4.5 达 AA、≥7 达 AAA。
    </p>
  </ToolShell>
</template>