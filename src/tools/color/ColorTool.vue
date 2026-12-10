<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  Check,
  ClipboardPaste,
  Copy,
  History,
  Pipette,
  Shuffle,
  SlidersHorizontal,
} from 'lucide-vue-next'
import ToolShell from '@/components/tool-kit/ToolShell.vue'
import SegmentedControl from '@/components/tool-kit/SegmentedControl.vue'
import ColorPickerPad from './ColorPickerPad.vue'
import ImageColorExtractor from './ImageColorExtractor.vue'
import SemanticTokenPanel from './SemanticTokenPanel.vue'
import {
  alphaPctToHex,
  buildPlatformSnippets,
  formatColorWithAlphaPct,
  hsvToRgb,
  parseColor,
  randomPleasingColor,
  rgbToHsv,
  toHex,
  type AlphaCopyMode,
  type Hex8Order,
  type Hsva,
} from './colorMath'
import { getTool } from '@/core/registry/tools'
import { usePersisted } from '@/core/composables/usePersisted'
import { useToast } from '@/core/composables/useToast'

interface EyeDropperCtor {
  new (): { open: () => Promise<{ sRGBHex: string }> }
}

const tool = getTool('color')!
const { toast } = useToast()

const state = usePersisted('tool:color:v3', {
  tab: 'convert' as 'convert' | 'image' | 'semantic',
  input: '#ff4d00',
  hex8Order: 'rgba' as Hex8Order,
  alphaMode: 'css-hex8' as AlphaCopyMode,
  customAlphaPct: 12,
  history: ['#ff4d00', '#2563eb', '#0f766e', '#7c3aed', '#e11d48'] as string[],
})

const MAIN_TABS = [
  { value: 'convert', label: '多端色值与透明度' },
  { value: 'image', label: '截图取色与灰度检验' },
  { value: 'semantic', label: '语义主题与染色阴影' },
]

const HEX8_ORDERS = [
  { value: 'rgba', label: 'CSS #RRGGBBAA' },
  { value: 'argb', label: 'Android #AARRGGBB' },
]

const ALPHA_MODES = [
  { value: 'css-hex8', label: 'CSS #RRGGBBAA' },
  { value: 'android-argb', label: 'Android #AARRGGBB' },
  { value: 'compose', label: 'Compose' },
  { value: 'hex-only', label: '仅 2 位 Hex' },
]

const ALPHA_PRESETS = [100, 90, 80, 70, 60, 50, 40, 30, 20, 16, 12, 8, 5, 0]
const hasEyeDropper = typeof window !== 'undefined' && 'EyeDropper' in window

const copied = ref('')
const pastedImageFile = ref<File | null>(null)
const lastValid = ref(parseColor(state.input, state.hex8Order) ?? { r: 255, g: 77, b: 0, a: 1 })
const hsva = ref<Hsva>(initHsva(lastValid.value))
let syncingFromPad = false

function initHsva(rgba: { r: number; g: number; b: number; a: number }): Hsva {
  const [h, s, v] = rgbToHsv(rgba.r, rgba.g, rgba.b)
  return { h, s, v, a: rgba.a }
}

const parsed = computed(() => parseColor(state.input, state.hex8Order))

watch(parsed, (val) => {
  if (!val) return
  lastValid.value = val
  if (!syncingFromPad) {
    const [h, s, v] = rgbToHsv(val.r, val.g, val.b)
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
const activeHex = computed(() =>
  toHex(activeRgba.value.r, activeRgba.value.g, activeRgba.value.b, activeRgba.value.a),
)
const activeSolidHex = computed(() =>
  toHex(activeRgba.value.r, activeRgba.value.g, activeRgba.value.b),
)
const currentAlphaPct = computed(() => Math.round(activeRgba.value.a * 100))

const platformGroups = computed(() => buildPlatformSnippets(activeRgba.value))

// Compact cross-platform strip shown under the Image Picker tab
const imageQuickSnippets = computed(() => {
  const all = platformGroups.value.flatMap((g) => g.items)
  const wanted = ['web-hex', 'web-rgb', 'web-oklch', 'and-compose', 'and-xml', 'ios-swiftui']
  return wanted.map((id) => all.find((x) => x.id === id)).filter((x): x is NonNullable<typeof x> => Boolean(x))
})

const customAlphaHexByte = computed(() => alphaPctToHex(state.customAlphaPct))
const customAlphaFormatted = computed(() =>
  formatColorWithAlphaPct(activeRgba.value, state.customAlphaPct, state.alphaMode),
)

const alphaCards = computed(() =>
  ALPHA_PRESETS.map((pct) => ({
    pct,
    hexByte: alphaPctToHex(pct),
    code: formatColorWithAlphaPct(activeRgba.value, pct, state.alphaMode),
    previewBg: `rgba(${activeRgba.value.r}, ${activeRgba.value.g}, ${activeRgba.value.b}, ${pct / 100})`,
  })),
)

function pushHistory(hex: string) {
  const clean = hex.toLowerCase()
  const next = [clean, ...state.history.filter((c) => c.toLowerCase() !== clean)].slice(0, 10)
  state.history = next
}

async function copyText(value: string, key: string, label?: string) {
  try {
    await navigator.clipboard.writeText(value)
    copied.value = key
    pushHistory(activeSolidHex.value)
    setTimeout(() => {
      if (copied.value === key) copied.value = ''
    }, 1200)
    toast(label ? `已复制 ${label}` : `已复制 ${value}`)
  } catch {
    toast('复制失败', 'error')
  }
}

function applyAlphaToCurrent(pct: number) {
  const { r, g, b } = activeRgba.value
  const a = Math.max(0, Math.min(100, pct)) / 100
  state.input = toHex(r, g, b, a)
  toast(`已将当前颜色透明度设为 ${pct}%`)
}

async function pickFromScreen() {
  if (!hasEyeDropper) return
  try {
    const EyeDropperAPI = (window as unknown as { EyeDropper: EyeDropperCtor }).EyeDropper
    const result = await new EyeDropperAPI().open()
    state.input = result.sRGBHex
    pushHistory(result.sRGBHex)
    toast(`吸管取色：${result.sRGBHex}`)
  } catch {
    // user cancelled
  }
}

function randomize() {
  const c = randomPleasingColor()
  state.input = c
  pushHistory(c)
}

function onImagePick(hex: string) {
  state.input = hex
  pushHistory(hex)
}

function onGlobalPaste(e: ClipboardEvent) {
  const items = e.clipboardData?.items
  if (!items) return
  for (const item of items) {
    if (item.type.startsWith('image/')) {
      const file = item.getAsFile()
      if (file) {
        e.preventDefault()
        state.tab = 'image'
        pastedImageFile.value = file
        return
      }
    }
  }
}

onMounted(() => {
  window.addEventListener('paste', onGlobalPaste)
})

onBeforeUnmount(() => {
  window.removeEventListener('paste', onGlobalPaste)
})
</script>

<template>
  <ToolShell :tool="tool">
    <!-- Top Bar -->
    <div class="mb-4 flex flex-wrap items-center justify-between gap-2.5">
      <SegmentedControl v-model="state.tab" :options="MAIN_TABS" />

      <div class="flex flex-wrap items-center gap-2">
        <span class="hidden items-center gap-1 font-mono text-[0.6875rem] text-ink-3 md:inline-flex">
          <ClipboardPaste :size="12" />
          随时 ⌘V 粘贴截图取色
        </span>
        <button
          v-if="hasEyeDropper"
          type="button"
          class="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[0.75rem] font-medium text-ink-2 transition-all hover:border-pink/40 hover:text-pink"
          title="从屏幕任意位置吸取颜色"
          @click="pickFromScreen"
        >
          <Pipette :size="14" />
          屏幕吸管
        </button>
        <button
          type="button"
          class="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[0.75rem] font-medium text-ink-2 transition-all hover:border-accent/40 hover:text-accent-ink"
          title="生成一个随机颜色"
          @click="randomize"
        >
          <Shuffle :size="14" />
          随机色
        </button>
      </div>
    </div>

    <!-- ================================================================== -->
    <!-- TAB 1: Multi-Platform Color Converter & Alpha Hex Calculator       -->
    <!-- ================================================================== -->
    <div v-if="state.tab === 'convert'" class="flex flex-col gap-4">
      <div class="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <!-- Left: Picker + Universal Input + History -->
        <section class="flex flex-col gap-3.5 rounded-xl border border-line bg-surface p-4 shadow-card lg:col-span-5">
          <ColorPickerPad :model-value="hsva" @update:model-value="onPadUpdate" />

          <div class="space-y-2.5 border-t border-line pt-3.5">
            <div class="flex items-center gap-2.5">
              <div
                class="relative h-11 w-11 shrink-0 overflow-hidden rounded-xl border border-line-2 shadow-xs bg-[repeating-conic-gradient(#d4d4d8_0%_25%,#ffffff_0%_50%)] bg-[length:10px_10px]"
              >
                <div class="h-full w-full" :style="{ background: activeHex }" />
              </div>
              <div class="min-w-0 flex-1">
                <input
                  v-model="state.input"
                  spellcheck="false"
                  class="w-full rounded-lg border bg-surface-2 px-3 py-2 font-mono text-[0.8438rem] outline-none transition-colors placeholder:text-ink-3 focus:bg-surface"
                  :class="parsed ? 'border-line focus:border-pink/50' : 'border-danger/60 text-danger'"
                  placeholder="#ff4d00 / 0xFFFF4D00 / rgb(...) / oklch(...) / Color(red:...)"
                />
              </div>
            </div>

            <div class="flex flex-wrap items-center justify-between gap-2">
              <span class="font-mono text-[0.6875rem] text-ink-3">8 位 Hex 解析顺序：</span>
              <div class="inline-flex rounded-md border border-line bg-surface-2 p-0.5">
                <button
                  v-for="opt in HEX8_ORDERS"
                  :key="opt.value"
                  type="button"
                  class="rounded px-2 py-0.5 font-mono text-[0.6875rem] transition-colors"
                  :class="
                    state.hex8Order === opt.value
                      ? 'bg-surface font-semibold text-ink shadow-xs'
                      : 'text-ink-3 hover:text-ink'
                  "
                  @click="state.hex8Order = opt.value as Hex8Order"
                >
                  {{ opt.label }}
                </button>
              </div>
            </div>
          </div>

          <!-- Recent History Strip -->
          <div class="border-t border-line pt-3">
            <div class="mb-2 flex items-center justify-between">
              <span class="flex items-center gap-1 font-mono text-[0.6875rem] uppercase tracking-widest text-ink-3">
                <History :size="11" />
                最近使用
              </span>
              <span class="font-mono text-[0.6875rem] text-ink-3">
                Alpha {{ currentAlphaPct }}% (0x{{ alphaPctToHex(currentAlphaPct) }})
              </span>
            </div>
            <div class="flex flex-wrap items-center gap-1.5">
              <button
                v-for="c in state.history"
                :key="c"
                type="button"
                class="h-6.5 w-6.5 rounded-lg border transition-transform hover:scale-110"
                :class="activeSolidHex.toLowerCase() === c.toLowerCase() ? 'border-ink ring-2 ring-pink/35' : 'border-line'"
                :style="{ background: c }"
                :title="c"
                @click="state.input = c"
              />
            </div>
          </div>
        </section>

        <!-- Right: Multi-Platform Code Snippets (Click to Copy) -->
        <section class="flex flex-col gap-3 lg:col-span-7">
          <div
            v-for="group in platformGroups"
            :key="group.group"
            class="rounded-xl border border-line bg-surface p-3.5 shadow-card"
          >
            <div class="mb-2.5 flex items-center justify-between">
              <span class="font-display text-[0.8125rem] font-semibold text-ink">{{ group.group }}</span>
              <span class="rounded-full border border-line bg-surface-2 px-2 py-0.5 font-mono text-[0.6875rem] text-ink-3">
                {{ group.tag }}
              </span>
            </div>

            <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                v-for="item in group.items"
                :key="item.id"
                type="button"
                class="group flex items-center justify-between gap-2 rounded-lg border border-line/80 bg-surface-2/45 px-3 py-2 text-left transition-all hover:border-pink/40 hover:bg-surface-2"
                @click="copyText(item.value, item.id, `${item.label} (${item.value})`)"
              >
                <div class="min-w-0 flex-1">
                  <div class="flex items-center gap-1.5">
                    <span class="font-mono text-[0.6875rem] font-semibold uppercase tracking-wider text-ink-3">
                      {{ item.label }}
                    </span>
                    <span
                      v-if="item.hint"
                      class="rounded bg-surface px-1 py-0.2 font-mono text-[0.6875rem] text-ink-3"
                    >
                      {{ item.hint }}
                    </span>
                  </div>
                  <div class="mt-0.5 truncate font-mono text-[0.7813rem] font-medium text-ink" :title="item.value">
                    {{ item.value }}
                  </div>
                </div>
                <span class="shrink-0 text-ink-3 transition-colors group-hover:text-pink">
                  <Check v-if="copied === item.id" :size="14" class="text-teal" />
                  <Copy v-else :size="13" />
                </span>
              </button>
            </div>
          </div>
        </section>
      </div>

      <!-- Alpha Hex Quick Calculator -->
      <section class="rounded-xl border border-line bg-surface p-4 shadow-card">
        <div class="mb-3 flex flex-wrap items-center justify-between gap-2.5">
          <div class="flex items-center gap-2">
            <SlidersHorizontal :size="15" class="text-pink" />
            <span class="font-display text-[0.875rem] font-semibold text-ink">透明度 16 进制速算</span>
            <span class="hidden font-mono text-[0.6875rem] text-ink-3 sm:inline">
              单击复制 · 双击应用到当前颜色
            </span>
          </div>
          <SegmentedControl v-model="state.alphaMode" :options="ALPHA_MODES" />
        </div>

        <!-- Custom Alpha Percentage Bar -->
        <div class="mb-3.5 flex flex-wrap items-center gap-3 rounded-lg border border-line/80 bg-surface-2/50 px-3 py-2">
          <span class="font-mono text-[0.7188rem] text-ink-2">自定义透明度</span>
          <input
            v-model.number="state.customAlphaPct"
            type="range"
            min="0"
            max="100"
            step="1"
            class="h-1.5 w-36 accent-pink sm:w-44"
          />
          <div class="flex items-center gap-1">
            <input
              v-model.number="state.customAlphaPct"
              type="number"
              min="0"
              max="100"
              class="w-14 rounded border border-line bg-surface px-2 py-0.5 text-center font-mono text-[0.75rem] text-ink outline-none focus:border-pink/50"
            />
            <span class="font-mono text-[0.7188rem] text-ink-3">%</span>
          </div>
          <span class="rounded border border-pink/25 bg-pink-soft px-2 py-0.5 font-mono text-[0.7188rem] font-semibold text-pink">
            0x{{ customAlphaHexByte }}
          </span>
          <button
            type="button"
            class="ml-auto inline-flex items-center gap-1.5 rounded-md border border-line bg-surface px-2.5 py-1 font-mono text-[0.75rem] font-medium text-ink transition-colors hover:border-pink/40 hover:text-pink"
            @click="copyText(customAlphaFormatted, 'custom-alpha')"
          >
            <Check v-if="copied === 'custom-alpha'" :size="12" class="text-teal" />
            <Copy v-else :size="12" />
            {{ customAlphaFormatted }}
          </button>
        </div>

        <!-- 14 Common Alpha Preset Chips -->
        <div class="grid grid-cols-2 gap-2 sm:grid-cols-4 md:grid-cols-7">
          <button
            v-for="card in alphaCards"
            :key="card.pct"
            type="button"
            class="group flex flex-col overflow-hidden rounded-lg border border-line/80 bg-surface-2/35 text-left transition-all hover:border-pink/45 hover:bg-surface-2"
            :title="`单击复制 ${card.code}，双击应用 ${card.pct}% 透明度`"
            @click="copyText(card.code, `alpha-${card.pct}`)"
            @dblclick="applyAlphaToCurrent(card.pct)"
          >
            <div class="relative h-6 w-full bg-[repeating-conic-gradient(#d4d4d8_0%_25%,#ffffff_0%_50%)] bg-[length:8px_8px]">
              <div class="h-full w-full" :style="{ background: card.previewBg }" />
            </div>
            <div class="px-2 py-1.5">
              <div class="flex items-center justify-between font-mono text-[0.6875rem]">
                <span class="font-semibold text-ink">{{ card.pct }}%</span>
                <span class="rounded bg-surface px-1 text-[0.6875rem] font-medium text-pink">{{ card.hexByte }}</span>
              </div>
              <div class="mt-0.5 flex items-center justify-between gap-1">
                <span class="truncate font-mono text-[0.6875rem] text-ink-2">{{ card.code }}</span>
                <Check v-if="copied === `alpha-${card.pct}`" :size="11" class="shrink-0 text-teal" />
              </div>
            </div>
          </button>
        </div>
      </section>
    </div>

    <!-- ================================================================== -->
    <!-- TAB 2: Screenshot Pixel Loupe & Greyscale Test                     -->
    <!-- ================================================================== -->
    <div v-else-if="state.tab === 'image'" class="flex flex-col gap-4">
      <ImageColorExtractor :external-file="pastedImageFile" @pick="onImagePick" />

      <!-- Live Multi-Platform Bar for Picked Color -->
      <div class="rounded-xl border border-line bg-surface p-3.5 shadow-card">
        <div class="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <span
              class="h-5 w-5 rounded-md border border-line shadow-xs"
              :style="{ background: activeSolidHex }"
            />
            <span class="font-display text-[0.8125rem] font-semibold text-ink">当前取色多端代码</span>
            <span class="font-mono text-[0.75rem] text-ink-3">{{ activeSolidHex }}</span>
          </div>
          <button
            type="button"
            class="font-mono text-[0.7188rem] text-pink hover:underline"
            @click="state.tab = 'convert'"
          >
            前往透明度速算与完整格式 →
          </button>
        </div>

        <div class="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          <button
            v-for="item in imageQuickSnippets"
            :key="`img-${item.id}`"
            type="button"
            class="group flex items-center justify-between gap-2 rounded-lg border border-line/80 bg-surface-2/45 px-3 py-1.5 text-left transition-all hover:border-pink/40 hover:bg-surface-2"
            @click="copyText(item.value, `img-${item.id}`, `${item.label} (${item.value})`)"
          >
            <div class="min-w-0 flex-1">
              <div class="font-mono text-[0.6875rem] font-semibold uppercase tracking-wider text-ink-3">
                {{ item.label }}
              </div>
              <div class="truncate font-mono text-[0.75rem] font-medium text-ink">{{ item.value }}</div>
            </div>
            <Check v-if="copied === `img-${item.id}`" :size="13" class="shrink-0 text-teal" />
            <Copy v-else :size="12" class="shrink-0 text-ink-3 opacity-60 group-hover:opacity-100" />
          </button>
        </div>
      </div>
    </div>

    <!-- ================================================================== -->
    <!-- TAB 3: Semantic Tokens, Tinted Greys & Tinted Shadow               -->
    <!-- ================================================================== -->
    <SemanticTokenPanel v-else :rgba="activeRgba" />
  </ToolShell>
</template>
