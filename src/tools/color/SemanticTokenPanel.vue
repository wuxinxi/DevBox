<script setup lang="ts">
import { computed, ref } from 'vue'
import { Check, Code2, Contrast, Copy, Layers, Moon, Sparkles, Sun } from 'lucide-vue-next'
import SegmentedControl from '@/components/tool-kit/SegmentedControl.vue'
import CodeEditor from '@/components/tool-kit/CodeEditor.vue'
import { toHex, type Rgba } from './colorMath'
import {
  buildTintedShadow,
  exportSemanticTheme,
  generateSemanticTheme,
  type SemanticExportFormat,
  type ShadowElevation,
} from './semanticTokens'
import { usePersisted } from '@/core/composables/usePersisted'
import { useToast } from '@/core/composables/useToast'

const props = defineProps<{
  rgba: Rgba
}>()

const { toast } = useToast()

const prefs = usePersisted('tool:color:semantic', {
  tintStrength: 60,
  previewMode: 'light' as 'light' | 'dark',
  exportFormat: 'css' as SemanticExportFormat,
  shadowElevation: 'md' as ShadowElevation,
})

const greyscalePreview = ref(false)
const copied = ref('')

const EXPORT_OPTS = [
  { value: 'css', label: 'CSS 变量' },
  { value: 'tailwind', label: 'Tailwind v4' },
  { value: 'compose', label: 'Compose' },
  { value: 'swiftui', label: 'SwiftUI' },
]

const ELEVATION_OPTS = [
  { value: 'sm', label: 'SM 轻浮' },
  { value: 'md', label: 'MD 卡片' },
  { value: 'lg', label: 'LG 弹窗' },
]

const brandHex = computed(() => toHex(props.rgba.r, props.rgba.g, props.rgba.b))
const theme = computed(() => generateSemanticTheme(props.rgba, prefs.tintStrength))
const activeTokens = computed(() => (prefs.previewMode === 'dark' ? theme.value.dark : theme.value.light))
const activePureGrey = computed(() => (prefs.previewMode === 'dark' ? theme.value.pureGreyDark : theme.value.pureGreyLight))
const shadow = computed(() => buildTintedShadow(props.rgba, prefs.shadowElevation))
const themeCode = computed(() => exportSemanticTheme(theme.value, prefs.exportFormat))

const editorLang = computed<'text' | 'ts'>(() =>
  prefs.exportFormat === 'compose' || prefs.exportFormat === 'swiftui' ? 'ts' : 'text',
)

const semanticSwatches = computed(() => {
  const t = activeTokens.value
  return [
    { role: 'bg-canvas', label: '画布底色', hex: t.bgCanvas },
    { role: 'bg-surface', label: '卡片表面', hex: t.bgSurface },
    { role: 'bg-subtle', label: '次级表面', hex: t.bgSubtle },
    { role: 'border', label: '分割边框', hex: t.border },
    { role: 'text-primary', label: '主文本', hex: t.textPrimary },
    { role: 'text-secondary', label: '次文本', hex: t.textSecondary },
    { role: 'accent', label: '品牌交互色', hex: t.accent },
    { role: 'accent-soft', label: '品牌浅底', hex: t.accentSoft },
  ]
})

const stateItems = computed(() => {
  const t = activeTokens.value
  return [
    { name: 'Default', hex: t.accent, bg: t.accent, color: t.onAccent, ring: false },
    { name: 'Hover', hex: t.accentHover, bg: t.accentHover, color: t.onAccent, ring: false },
    { name: 'Pressed', hex: t.accentPressed, bg: t.accentPressed, color: t.onAccent, ring: false },
    { name: 'Focused', hex: t.accentFocusRing, bg: t.accent, color: t.onAccent, ring: true },
    { name: 'Disabled', hex: t.disabledBg, bg: t.disabledBg, color: t.disabledText, ring: false },
  ]
})

async function copyText(text: string, key: string, label?: string) {
  try {
    await navigator.clipboard.writeText(text)
    copied.value = key
    toast(label ? `已复制 ${label}` : `已复制 ${text}`)
    setTimeout(() => {
      if (copied.value === key) copied.value = ''
    }, 1300)
  } catch {
    toast('复制失败', 'error')
  }
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <!-- Top Controls Bar -->
    <div class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface p-3.5 shadow-card">
      <div class="flex flex-wrap items-center gap-3">
        <div class="flex items-center gap-2">
          <span
            class="h-6 w-6 rounded-lg border border-line shadow-xs"
            :style="{ background: brandHex }"
          />
          <span class="font-mono text-[0.7813rem] font-semibold text-ink">{{ brandHex }}</span>
          <span class="font-mono text-[0.6875rem] text-ink-3">色相 {{ theme.brandHue }}°</span>
        </div>

        <div class="flex items-center gap-2 border-l border-line pl-3">
          <span class="font-mono text-[0.7188rem] text-ink-2">中性灰微染</span>
          <input
            v-model.number="prefs.tintStrength"
            type="range"
            min="0"
            max="100"
            step="5"
            class="h-1.5 w-28 accent-pink"
          />
          <span class="w-9 font-mono text-[0.7188rem] text-ink-3">{{ prefs.tintStrength }}%</span>
        </div>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <button
          type="button"
          class="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[0.75rem] font-medium transition-colors"
          :class="
            greyscalePreview
              ? 'border-ink bg-ink text-surface'
              : 'border-line bg-surface-2 text-ink-2 hover:text-ink'
          "
          title="灰度检验：在黑白模式下检查视觉层级与明度对比"
          @click="greyscalePreview = !greyscalePreview"
        >
          <Contrast :size="13" />
          {{ greyscalePreview ? '灰度检验中' : '灰度检验' }}
        </button>

        <button
          type="button"
          class="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface-2 px-2.5 py-1 text-[0.75rem] font-medium text-ink-2 transition-colors hover:text-ink"
          @click="prefs.previewMode = prefs.previewMode === 'light' ? 'dark' : 'light'"
        >
          <Moon v-if="prefs.previewMode === 'dark'" :size="13" />
          <Sun v-else :size="13" />
          {{ prefs.previewMode === 'dark' ? '暗色模式（降饱和）' : '浅色模式' }}
        </button>
      </div>
    </div>

    <!-- Section 1: 5 Interactive States + Tinted Neutrals Comparison -->
    <div class="grid grid-cols-1 gap-4 lg:grid-cols-12" :class="greyscalePreview ? 'grayscale' : ''">
      <!-- Left: 5 Button States & Semantic Swatches -->
      <section class="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4 shadow-card lg:col-span-7">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <span class="flex items-center gap-1.5 font-display text-[0.8438rem] font-semibold text-ink">
            <Sparkles :size="14" class="text-pink" />
            5 态交互色与语义 Token（按职责命名）
          </span>
          <span
            class="rounded-full border px-2.5 py-0.5 font-mono text-[0.6875rem] font-medium"
            :class="
              activeTokens.bodyContrast >= 4.5
                ? 'border-teal/25 bg-teal-soft text-teal'
                : 'border-amber/30 bg-amber-soft text-amber'
            "
          >
            次文本对比度 {{ activeTokens.bodyContrast.toFixed(2) }}:1 {{ activeTokens.bodyContrast >= 4.5 ? '· AA 通过' : '' }}
          </span>
        </div>

        <!-- 5 States Preview Bar -->
        <div
          class="rounded-xl border p-3.5 transition-colors"
          :style="{ background: activeTokens.bgSurface, borderColor: activeTokens.border }"
        >
          <p class="mb-2.5 font-mono text-[0.6875rem] uppercase tracking-wider" :style="{ color: activeTokens.textMuted }">
            Interactive States · 单击复制对应色值
          </p>
          <div class="flex flex-wrap items-center gap-2.5">
            <button
              v-for="st in stateItems"
              :key="st.name"
              type="button"
              class="flex flex-col items-center gap-1"
              @click="copyText(st.hex, `st-${st.name}`, `${st.name} (${st.hex})`)"
            >
              <span
                class="rounded-lg px-3.5 py-1.5 text-[0.7813rem] font-semibold transition-transform active:scale-95"
                :style="{
                  background: st.bg,
                  color: st.color,
                  boxShadow: st.ring ? `0 0 0 3px ${activeTokens.accentFocusRing}` : 'none',
                }"
              >
                {{ st.name }}
              </span>
              <span class="font-mono text-[0.6875rem]" :style="{ color: activeTokens.textSecondary }">
                {{ st.name === 'Focused' ? 'focus-ring' : st.hex }}
              </span>
            </button>
          </div>
        </div>

        <!-- Semantic Swatches Grid -->
        <div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <button
            v-for="sw in semanticSwatches"
            :key="sw.role"
            type="button"
            class="group flex items-center gap-2 rounded-lg border border-line/80 bg-surface-2/40 p-2 text-left transition-colors hover:border-pink/40"
            @click="copyText(sw.hex, `sw-${sw.role}`, `${sw.role}: ${sw.hex}`)"
          >
            <span
              class="h-7 w-7 shrink-0 rounded-md border border-line/80 shadow-xs"
              :style="{ background: sw.hex }"
            />
            <div class="min-w-0 flex-1">
              <div class="truncate font-mono text-[0.6875rem] font-semibold text-ink">{{ sw.role }}</div>
              <div class="flex items-center justify-between font-mono text-[0.6875rem] text-ink-3">
                <span>{{ sw.hex }}</span>
                <Check v-if="copied === `sw-${sw.role}`" :size="10" class="text-teal" />
              </div>
            </div>
          </button>
        </div>
      </section>

      <!-- Right: Pure Grey vs Brand-Tinted Greys Comparison -->
      <section class="flex flex-col justify-between gap-3 rounded-xl border border-line bg-surface p-4 shadow-card lg:col-span-5">
        <div>
          <p class="font-display text-[0.8438rem] font-semibold text-ink">微染中性灰对比（Tint your greys）</p>
          <p class="mt-0.5 font-mono text-[0.6875rem] text-ink-3">
            右侧将品牌色相轻微混入灰阶，比纯灰更有呼吸感与整体一致性
          </p>
        </div>

        <div class="grid grid-cols-2 gap-2.5">
          <!-- Pure Grey Card -->
          <div
            class="rounded-xl border p-3"
            :style="{ background: activePureGrey.bgCanvas, borderColor: activePureGrey.border }"
          >
            <span class="font-mono text-[0.6875rem] font-semibold uppercase tracking-wider" :style="{ color: activePureGrey.textSecondary }">
              纯灰（0% 染色）
            </span>
            <div
              class="mt-2 rounded-lg border p-2.5"
              :style="{ background: activePureGrey.bgSubtle, borderColor: activePureGrey.border }"
            >
              <p class="text-[0.7813rem] font-semibold" :style="{ color: activePureGrey.textPrimary }">Invoice #1042</p>
              <p class="mt-0.5 text-[0.6875rem]" :style="{ color: activePureGrey.textSecondary }">Due in 5 days</p>
              <span
                class="mt-2 inline-block rounded-md px-2.5 py-1 text-[0.6875rem] font-semibold"
                :style="{ background: activeTokens.accent, color: activeTokens.onAccent }"
              >
                立即支付
              </span>
            </div>
          </div>

          <!-- Brand-Tinted Grey Card -->
          <div
            class="rounded-xl border p-3"
            :style="{ background: activeTokens.bgCanvas, borderColor: activeTokens.border }"
          >
            <span class="font-mono text-[0.6875rem] font-semibold uppercase tracking-wider" :style="{ color: activeTokens.textSecondary }">
              品牌微染灰（{{ prefs.tintStrength }}%）
            </span>
            <div
              class="mt-2 rounded-lg border p-2.5"
              :style="{ background: activeTokens.bgSubtle, borderColor: activeTokens.border }"
            >
              <p class="text-[0.7813rem] font-semibold" :style="{ color: activeTokens.textPrimary }">Invoice #1042</p>
              <p class="mt-0.5 text-[0.6875rem]" :style="{ color: activeTokens.textSecondary }">Due in 5 days</p>
              <span
                class="mt-2 inline-block rounded-md px-2.5 py-1 text-[0.6875rem] font-semibold"
                :style="{ background: activeTokens.accent, color: activeTokens.onAccent }"
              >
                立即支付
              </span>
            </div>
          </div>
        </div>

        <p class="font-mono text-[0.6875rem] leading-relaxed text-ink-3">
          60-30-10 原则：60% 画布与留白、30% 表面与文字、10% 品牌色仅留给可点击操作。
        </p>
      </section>
    </div>

    <!-- Section 2: Tinted Shadow Generator -->
    <section class="rounded-xl border border-line bg-surface p-4 shadow-card">
      <div class="mb-3 flex flex-wrap items-center justify-between gap-2.5">
        <div class="flex items-center gap-2">
          <Layers :size="15" class="text-pink" />
          <span class="font-display text-[0.8438rem] font-semibold text-ink">染色阴影生成器（Tint your shadows）</span>
          <span class="hidden font-mono text-[0.6875rem] text-ink-3 sm:inline">
            用环境色相深色替代发脏的纯黑阴影
          </span>
        </div>
        <SegmentedControl v-model="prefs.shadowElevation" :options="ELEVATION_OPTS" />
      </div>

      <div class="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <!-- Visual Comparison -->
        <div
          class="grid grid-cols-2 gap-4 rounded-xl border border-line/70 p-5 lg:col-span-6"
          :style="{ background: shadow.surfaceHex }"
        >
          <div class="flex flex-col items-center gap-2">
            <div
              class="w-full rounded-xl bg-white p-3.5 text-[#18181b]"
              :style="{ boxShadow: shadow.blackCss }"
            >
              <p class="text-[0.6875rem] text-[#71717a]">传统纯黑阴影</p>
              <p class="mt-0.5 font-display text-[0.9375rem] font-semibold">¥2,400.00</p>
            </div>
            <span class="font-mono text-[0.6875rem] text-[#52525b]">rgba(0, 0, 0, …) · 偏灰发闷</span>
          </div>

          <div class="flex flex-col items-center gap-2">
            <div
              class="w-full rounded-xl bg-white p-3.5 text-[#18181b]"
              :style="{ boxShadow: shadow.tintedCss }"
            >
              <p class="text-[0.6875rem] text-[#71717a]">品牌染色阴影</p>
              <p class="mt-0.5 font-display text-[0.9375rem] font-semibold">¥2,400.00</p>
            </div>
            <span class="font-mono text-[0.6875rem] text-[#52525b]">基色 {{ shadow.shadowBaseHex }} · 通透自然</span>
          </div>
        </div>

        <!-- Multi-Platform Shadow Snippet -->
        <div class="flex flex-col justify-between gap-2 rounded-xl border border-line/80 bg-surface-2/40 p-3.5 lg:col-span-6">
          <div class="flex items-center justify-between gap-2">
            <span class="font-mono text-[0.6875rem] font-semibold uppercase tracking-wider text-ink-3">
              当前格式阴影代码（{{ EXPORT_OPTS.find((o) => o.value === prefs.exportFormat)?.label }}）
            </span>
            <button
              type="button"
              class="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-2.5 py-1 font-mono text-[0.7188rem] text-ink-2 hover:border-pink/40 hover:text-pink"
              @click="copyText(shadow.snippets[prefs.exportFormat], 'shadow-code', '染色阴影代码')"
            >
              <Check v-if="copied === 'shadow-code'" :size="12" class="text-teal" />
              <Copy v-else :size="12" />
              复制阴影
            </button>
          </div>
          <pre class="overflow-x-auto rounded-lg border border-line bg-surface p-2.5 font-mono text-[0.7188rem] leading-relaxed text-ink">{{ shadow.snippets[prefs.exportFormat] }}</pre>
        </div>
      </div>
    </section>

    <!-- Section 3: Full Semantic Theme Multi-Platform Code Export -->
    <section class="rounded-xl border border-line bg-surface p-4 shadow-card">
      <div class="mb-3 flex flex-wrap items-center justify-between gap-2.5">
        <div class="flex items-center gap-2">
          <Code2 :size="15" class="text-pink" />
          <span class="font-display text-[0.8438rem] font-semibold text-ink">导出明暗双模式语义主题</span>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <SegmentedControl v-model="prefs.exportFormat" :options="EXPORT_OPTS" />
          <button
            type="button"
            class="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface-2 px-3 py-1.5 font-mono text-[0.75rem] font-medium text-ink-2 transition-colors hover:border-pink/40 hover:text-pink"
            @click="copyText(themeCode, 'theme-export', '完整主题代码')"
          >
            <Check v-if="copied === 'theme-export'" :size="13" class="text-teal" />
            <Copy v-else :size="13" />
            复制代码
          </button>
        </div>
      </div>

      <CodeEditor :model-value="themeCode" :lang="editorLang" readonly />
    </section>
  </div>
</template>
