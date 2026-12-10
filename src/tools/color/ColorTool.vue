<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  Check,
  ClipboardPaste,
  Code2,
  Copy,
  History,
  PanelRightOpen,
  Pipette,
  Shuffle,
  SlidersHorizontal,
  X,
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
import {
  buildTintedShadow,
  exportSemanticTheme,
  generateSemanticTheme,
  type SemanticExportFormat,
  type ShadowElevation,
} from './semanticTokens'
import { getTool } from '@/core/registry/tools'
import { usePersisted } from '@/core/composables/usePersisted'
import { useToast } from '@/core/composables/useToast'

interface EyeDropperCtor {
  new (): { open: () => Promise<{ sRGBHex: string }> }
}

const tool = getTool('color')!
const { toast } = useToast()

const state = usePersisted('tool:color:v4', {
  tab: 'convert' as 'convert' | 'image' | 'semantic',
  input: '#ff4d00',
  hex8Order: 'rgba' as Hex8Order,
  alphaMode: 'css-hex8' as AlphaCopyMode,
  customAlphaPct: 12,
  tintStrength: 60,
  shadowElevation: 'md' as ShadowElevation,
  exportFormat: 'css' as SemanticExportFormat,
  history: ['#ff4d00', '#2563eb', '#0f766e', '#7c3aed', '#e11d48'] as string[],
})

const MAIN_TABS = [
  { value: 'convert', label: '拾色与转换' },
  { value: 'image', label: '截图取色与灰度' },
  { value: 'semantic', label: '语义主题与阴影' },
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

const THEME_EXPORT_OPTS = [
  { value: 'css', label: 'CSS 变量' },
  { value: 'tailwind', label: 'Tailwind v4' },
  { value: 'compose', label: 'Compose' },
  { value: 'swiftui', label: 'SwiftUI' },
]

const ALPHA_PRESETS = [100, 90, 80, 70, 60, 50, 40, 30, 20, 16, 12, 8, 5, 0]
const hasEyeDropper = typeof window !== 'undefined' && 'EyeDropper' in window

const drawerOpen = ref(false)
const drawerTab = ref<'snippets' | 'alpha' | 'theme'>('snippets')
const copied = ref('')
const pastedImageFile = ref<File | null>(null)
const lastValid = ref(parseColor(state.input, state.hex8Order) ?? { r: 255, g: 77, b: 0, a: 1 })
const hsva = ref<Hsva>(initHsva(lastValid.value))
let syncingFromPad = false

function openDrawer(tab: 'snippets' | 'alpha' | 'theme' = 'snippets') {
  drawerTab.value = tab
  drawerOpen.value = true
}

function closeDrawer() {
  drawerOpen.value = false
}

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

const semanticTheme = computed(() => generateSemanticTheme(activeRgba.value, state.tintStrength))
const semanticThemeCode = computed(() => exportSemanticTheme(semanticTheme.value, state.exportFormat))
const tintedShadow = computed(() => buildTintedShadow(activeRgba.value, state.shadowElevation))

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

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape' && drawerOpen.value) {
    closeDrawer()
  }
}

onMounted(() => {
  window.addEventListener('paste', onGlobalPaste)
  window.addEventListener('keydown', onKeydown)
})

onBeforeUnmount(() => {
  window.removeEventListener('paste', onGlobalPaste)
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <ToolShell :tool="tool">
    <!-- Top Bar -->
    <div class="mb-4 flex flex-wrap items-center justify-between gap-2.5">
      <SegmentedControl v-model="state.tab" :options="MAIN_TABS" />

      <div class="flex flex-wrap items-center gap-2">
        <span class="hidden items-center gap-1 font-mono text-[0.6875rem] text-ink-3 xl:inline-flex">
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

        <!-- Global Right Drawer Trigger -->
        <button
          type="button"
          class="inline-flex items-center gap-1.5 rounded-lg border border-pink/40 bg-pink-soft px-3 py-1.5 text-[0.75rem] font-medium text-pink transition-colors hover:bg-pink/15"
          @click="openDrawer(state.tab === 'semantic' ? 'theme' : 'alpha')"
        >
          <span
            class="h-3.5 w-3.5 rounded border border-black/15 shadow-xs"
            :style="{ background: activeHex }"
          />
          <span class="font-mono text-[0.7188rem]">{{ activeHex }}</span>
          <PanelRightOpen :size="14" />
          代码与导出
        </button>
      </div>
    </div>

    <!-- ================================================================== -->
    <!-- TAB 1: Single-Screen Picker & Multi-Platform Converter             -->
    <!-- ================================================================== -->
    <div v-if="state.tab === 'convert'" class="grid grid-cols-1 gap-4 lg:grid-cols-12">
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

        <!-- Recent History + Drawer Shortcut -->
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

          <div class="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              class="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-line bg-surface-2/70 px-3 py-1.5 text-[0.75rem] font-medium text-ink-2 transition-colors hover:border-pink/40 hover:text-pink"
              @click="openDrawer('alpha')"
            >
              <SlidersHorizontal :size="13" />
              透明度 16 进制速算
            </button>
            <button
              type="button"
              class="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-pink/35 bg-pink-soft/70 px-3 py-1.5 text-[0.75rem] font-medium text-pink transition-colors hover:bg-pink/15"
              @click="openDrawer('theme')"
            >
              <Code2 :size="13" />
              导出语义主题
            </button>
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

    <!-- ================================================================== -->
    <!-- TAB 2: Screenshot Pixel Loupe & Greyscale Test                     -->
    <!-- ================================================================== -->
    <div v-else-if="state.tab === 'image'" class="flex flex-col gap-4">
      <ImageColorExtractor :external-file="pastedImageFile" @pick="onImagePick" />

      <!-- Compact Picked Color Bar with Direct Drawer Triggers -->
      <div class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface px-4 py-3 shadow-card">
        <div class="flex items-center gap-2.5">
          <span
            class="h-7 w-7 rounded-lg border border-line shadow-xs"
            :style="{ background: activeSolidHex }"
          />
          <div>
            <div class="flex items-center gap-2">
              <span class="font-mono text-[0.8125rem] font-semibold text-ink">{{ activeSolidHex }}</span>
              <button
                type="button"
                class="inline-flex items-center gap-1 rounded-md border border-line bg-surface-2 px-2 py-0.5 font-mono text-[0.6875rem] text-ink-2 hover:border-pink/40 hover:text-pink"
                @click="copyText(activeSolidHex, 'img-hex')"
              >
                <Check v-if="copied === 'img-hex'" :size="11" class="text-teal" />
                <Copy v-else :size="11" />
                复制 Hex
              </button>
            </div>
            <p class="font-mono text-[0.6875rem] text-ink-3">点击右侧抽屉即可直接复制全端色值、透明度 Hex 或主题代码</p>
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <button
            type="button"
            class="rounded-lg border border-line bg-surface-2 px-3 py-1.5 text-[0.75rem] font-medium text-ink-2 transition-colors hover:border-pink/40 hover:text-pink"
            @click="openDrawer('snippets')"
          >
            全端色值
          </button>
          <button
            type="button"
            class="rounded-lg border border-line bg-surface-2 px-3 py-1.5 text-[0.75rem] font-medium text-ink-2 transition-colors hover:border-pink/40 hover:text-pink"
            @click="openDrawer('alpha')"
          >
            透明度速算
          </button>
          <button
            type="button"
            class="rounded-lg border border-pink/35 bg-pink-soft px-3 py-1.5 text-[0.75rem] font-medium text-pink transition-colors hover:bg-pink/15"
            @click="openDrawer('theme')"
          >
            语义主题代码
          </button>
        </div>
      </div>
    </div>

    <!-- ================================================================== -->
    <!-- TAB 3: Semantic Tokens, Tinted Greys & Tinted Shadow (Visual Only) -->
    <!-- ================================================================== -->
    <SemanticTokenPanel
      v-else
      :rgba="activeRgba"
      :tint-strength="state.tintStrength"
      :shadow-elevation="state.shadowElevation"
      :export-format="state.exportFormat"
      @update:tint-strength="state.tintStrength = $event"
      @update:shadow-elevation="state.shadowElevation = $event"
      @open-export="openDrawer('theme')"
    />

    <!-- ================================================================== -->
    <!-- GLOBAL RIGHT SLIDE-OVER DRAWER: SNIPPETS / ALPHA / SEMANTIC CODE   -->
    <!-- ================================================================== -->
    <Teleport to="body">
      <Transition name="color-drawer-fade">
        <div
          v-if="drawerOpen"
          class="fixed inset-0 z-50 flex justify-end bg-black/25 backdrop-blur-[1px]"
          @click.self="closeDrawer"
        >
          <aside class="color-drawer-panel flex h-full w-full max-w-[520px] flex-col border-l border-line bg-surface shadow-2xl">
            <!-- Drawer Header -->
            <div class="flex shrink-0 items-center justify-between gap-2 border-b border-line px-5 py-3.5">
              <div class="flex items-center gap-2">
                <Code2 :size="16" class="text-pink" />
                <h2 class="font-display text-[0.9375rem] font-bold text-ink">
                  颜色代码与导出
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

            <!-- Live Color Status Strip -->
            <div class="flex shrink-0 items-center justify-between gap-3 border-b border-line/80 bg-surface-2/40 px-5 py-2.5">
              <div class="flex items-center gap-2.5">
                <div
                  class="h-10 w-10 shrink-0 overflow-hidden rounded-xl border border-line-2 shadow-xs bg-[repeating-conic-gradient(#d4d4d8_0%_25%,#ffffff_0%_50%)] bg-[length:10px_10px]"
                >
                  <div class="h-full w-full" :style="{ background: activeHex }" />
                </div>
                <div>
                  <div class="font-mono text-[0.8125rem] font-semibold text-ink">{{ activeHex }}</div>
                  <div class="font-mono text-[0.6875rem] text-ink-3">
                    Alpha {{ currentAlphaPct }}% (0x{{ alphaPctToHex(currentAlphaPct) }}) · 微染 {{ state.tintStrength }}%
                  </div>
                </div>
              </div>

              <button
                type="button"
                class="inline-flex shrink-0 items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1.5 font-mono text-[0.7188rem] text-ink-2 transition-colors hover:border-pink/40 hover:text-pink"
                @click="copyText(activeHex, 'drawer-hex')"
              >
                <Check v-if="copied === 'drawer-hex'" :size="12" class="text-teal" />
                <Copy v-else :size="12" />
                复制 Hex
              </button>
            </div>

            <!-- 3 Underline Tabs -->
            <div class="flex shrink-0 border-b border-line px-5">
              <button
                v-for="t in [
                  { id: 'snippets', label: '多端色值' },
                  { id: 'alpha', label: '透明度速算' },
                  { id: 'theme', label: '主题代码' },
                ]"
                :key="t.id"
                type="button"
                class="flex-1 border-b-2 py-2.5 text-center text-[0.8125rem] font-medium transition-colors"
                :class="
                  drawerTab === t.id
                    ? 'border-pink text-pink'
                    : 'border-transparent text-ink-2 hover:text-ink'
                "
                @click="drawerTab = t.id as typeof drawerTab"
              >
                {{ t.label }}
              </button>
            </div>

            <!-- Single Clean Scrollable Body -->
            <div class="flex-1 overflow-y-auto px-5 py-4">
              <!-- DRAWER TAB 1: ALL PLATFORM SNIPPETS -->
              <div v-if="drawerTab === 'snippets'" class="space-y-3">
                <div
                  v-for="group in platformGroups"
                  :key="`dr-${group.group}`"
                  class="rounded-xl border border-line bg-surface-2/30 p-3.5"
                >
                  <div class="mb-2 flex items-center justify-between">
                    <span class="font-display text-[0.8125rem] font-semibold text-ink">{{ group.group }}</span>
                    <span class="rounded-full border border-line bg-surface px-2 py-0.5 font-mono text-[0.6875rem] text-ink-3">
                      {{ group.tag }}
                    </span>
                  </div>
                  <div class="space-y-1.5">
                    <button
                      v-for="item in group.items"
                      :key="`dr-${item.id}`"
                      type="button"
                      class="group flex w-full items-center justify-between gap-2 rounded-lg border border-line/80 bg-surface px-3 py-2 text-left transition-all hover:border-pink/40"
                      @click="copyText(item.value, `dr-${item.id}`, `${item.label} (${item.value})`)"
                    >
                      <div class="min-w-0 flex-1">
                        <div class="flex items-center gap-1.5">
                          <span class="font-mono text-[0.6875rem] font-semibold uppercase tracking-wider text-ink-3">
                            {{ item.label }}
                          </span>
                          <span v-if="item.hint" class="rounded bg-surface-2 px-1 font-mono text-[0.625rem] text-ink-3">
                            {{ item.hint }}
                          </span>
                        </div>
                        <div class="mt-0.5 truncate font-mono text-[0.75rem] font-medium text-ink">
                          {{ item.value }}
                        </div>
                      </div>
                      <Check v-if="copied === `dr-${item.id}`" :size="14" class="shrink-0 text-teal" />
                      <Copy v-else :size="13" class="shrink-0 text-ink-3 group-hover:text-pink" />
                    </button>
                  </div>
                </div>
              </div>

              <!-- DRAWER TAB 2: ALPHA HEX QUICK CALCULATOR -->
              <div v-else-if="drawerTab === 'alpha'" class="space-y-3.5">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <span class="font-mono text-[0.7188rem] text-ink-3">单击复制 · 双击应用到当前颜色</span>
                  <div class="flex flex-wrap gap-1">
                    <button
                      v-for="m in ALPHA_MODES"
                      :key="m.value"
                      type="button"
                      class="rounded-md border px-2 py-0.5 font-mono text-[0.6875rem] transition-colors"
                      :class="
                        state.alphaMode === m.value
                          ? 'border-pink/40 bg-pink-soft text-pink'
                          : 'border-line bg-surface-2 text-ink-2 hover:text-ink'
                      "
                      @click="state.alphaMode = m.value as AlphaCopyMode"
                    >
                      {{ m.label }}
                    </button>
                  </div>
                </div>

                <!-- Custom Alpha Percentage Bar -->
                <div class="space-y-2 rounded-xl border border-line bg-surface-2/45 p-3">
                  <div class="flex items-center justify-between gap-2">
                    <span class="font-mono text-[0.7188rem] text-ink-2">自定义透明度</span>
                    <div class="flex items-center gap-1.5">
                      <input
                        v-model.number="state.customAlphaPct"
                        type="number"
                        min="0"
                        max="100"
                        class="w-14 rounded border border-line bg-surface px-1.5 py-0.5 text-center font-mono text-[0.75rem] text-ink outline-none focus:border-pink/50"
                      />
                      <span class="font-mono text-[0.7188rem] text-ink-3">%</span>
                      <span class="rounded border border-pink/25 bg-pink-soft px-2 py-0.5 font-mono text-[0.7188rem] font-semibold text-pink">
                        0x{{ customAlphaHexByte }}
                      </span>
                    </div>
                  </div>
                  <input
                    v-model.number="state.customAlphaPct"
                    type="range"
                    min="0"
                    max="100"
                    step="1"
                    class="h-1.5 w-full accent-pink"
                  />
                  <button
                    type="button"
                    class="flex w-full items-center justify-between rounded-lg border border-line bg-surface px-3 py-1.5 font-mono text-[0.75rem] font-medium text-ink transition-colors hover:border-pink/40 hover:text-pink"
                    @click="copyText(customAlphaFormatted, 'custom-alpha')"
                  >
                    <span class="truncate">{{ customAlphaFormatted }}</span>
                    <Check v-if="copied === 'custom-alpha'" :size="13" class="shrink-0 text-teal" />
                    <Copy v-else :size="13" class="shrink-0 text-ink-3" />
                  </button>
                </div>

                <!-- 14 Common Alpha Preset Chips -->
                <div class="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  <button
                    v-for="card in alphaCards"
                    :key="card.pct"
                    type="button"
                    class="group flex flex-col overflow-hidden rounded-lg border border-line/80 bg-surface-2/35 text-left transition-all hover:border-pink/45 hover:bg-surface-2"
                    :title="`单击复制 ${card.code}，双击应用 ${card.pct}% 透明度`"
                    @click="copyText(card.code, `alpha-${card.pct}`)"
                    @dblclick="applyAlphaToCurrent(card.pct)"
                  >
                    <div class="relative h-5 w-full bg-[repeating-conic-gradient(#d4d4d8_0%_25%,#ffffff_0%_50%)] bg-[length:8px_8px]">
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
              </div>

              <!-- DRAWER TAB 3: FULL SEMANTIC THEME & TINTED SHADOW CODE -->
              <div v-else class="space-y-4">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div class="flex flex-wrap gap-1">
                    <button
                      v-for="opt in THEME_EXPORT_OPTS"
                      :key="opt.value"
                      type="button"
                      class="rounded-lg border px-2.5 py-1 text-[0.7188rem] font-medium transition-colors"
                      :class="
                        state.exportFormat === opt.value
                          ? 'border-pink/40 bg-pink-soft text-pink'
                          : 'border-line bg-surface-2 text-ink-2 hover:text-ink'
                      "
                      @click="state.exportFormat = opt.value as SemanticExportFormat"
                    >
                      {{ opt.label }}
                    </button>
                  </div>

                  <button
                    type="button"
                    class="inline-flex items-center gap-1 rounded-lg bg-pink px-3 py-1.5 text-[0.7188rem] font-medium text-white shadow-xs transition-opacity hover:opacity-90"
                    @click="copyText(semanticThemeCode, 'theme-export', '完整明暗语义主题代码')"
                  >
                    <Check v-if="copied === 'theme-export'" :size="12" />
                    <Copy v-else :size="12" />
                    {{ copied === 'theme-export' ? '已复制' : '复制主题' }}
                  </button>
                </div>

                <!-- Semantic Theme Code Block (flat, single drawer scroll) -->
                <div class="overflow-hidden rounded-xl border border-line bg-surface-2">
                  <div class="flex items-center justify-between border-b border-line bg-surface/70 px-3.5 py-2 font-mono text-[0.7188rem] text-ink-2">
                    <span>明暗双模式语义 Token（微染 {{ state.tintStrength }}%）</span>
                    <span class="text-ink-3">{{ semanticThemeCode.split('\n').length }} 行</span>
                  </div>
                  <pre class="overflow-x-auto whitespace-pre p-3.5 font-mono text-[0.75rem] leading-relaxed text-ink">{{ semanticThemeCode }}</pre>
                </div>

                <!-- Matching Tinted Shadow Code Block -->
                <div class="overflow-hidden rounded-xl border border-line bg-surface-2">
                  <div class="flex items-center justify-between border-b border-line bg-surface/70 px-3.5 py-2 font-mono text-[0.7188rem] text-ink-2">
                    <span>染色阴影代码（{{ state.shadowElevation.toUpperCase() }}）</span>
                    <button
                      type="button"
                      class="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-2 py-0.5 text-[0.6875rem] text-ink-2 hover:border-pink/40 hover:text-pink"
                      @click="copyText(tintedShadow.snippets[state.exportFormat], 'drawer-shadow', '染色阴影代码')"
                    >
                      <Check v-if="copied === 'drawer-shadow'" :size="11" class="text-teal" />
                      <Copy v-else :size="11" />
                      复制阴影
                    </button>
                  </div>
                  <pre class="overflow-x-auto whitespace-pre p-3.5 font-mono text-[0.75rem] leading-relaxed text-ink">{{ tintedShadow.snippets[state.exportFormat] }}</pre>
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
.color-drawer-fade-enter-active,
.color-drawer-fade-leave-active {
  transition: opacity 0.18s ease;
}
.color-drawer-fade-enter-active .color-drawer-panel,
.color-drawer-fade-leave-active .color-drawer-panel {
  transition: transform 0.22s cubic-bezier(0.22, 1, 0.36, 1);
}
.color-drawer-fade-enter-from,
.color-drawer-fade-leave-to {
  opacity: 0;
}
.color-drawer-fade-enter-from .color-drawer-panel,
.color-drawer-fade-leave-to .color-drawer-panel {
  transform: translateX(100%);
}
</style>
