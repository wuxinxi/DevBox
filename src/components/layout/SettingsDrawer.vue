<script setup lang="ts">
import { onBeforeUnmount, onMounted } from 'vue'
import {
  Check,
  Code2,
  Monitor,
  Moon,
  Palette,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Type,
  X,
} from 'lucide-vue-next'
import ToggleSwitch from '@/components/tool-kit/ToggleSwitch.vue'
import {
  CODE_FONT_OPTIONS,
  FONT_SCALE_OPTIONS,
  STYLE_PRESET_OPTIONS,
  UI_FONT_OPTIONS,
  useSettings,
  type ColorModeId,
} from '@/core/composables/useSettings'
import { useToast } from '@/core/composables/useToast'

const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{ close: [] }>()

const { settings, setFontPreset, setCustomFontPx, resetSettings } = useSettings()
const { toast } = useToast()

const COLOR_MODES: { id: ColorModeId; label: string; icon: typeof Sun }[] = [
  { id: 'system', label: '跟随系统', icon: Monitor },
  { id: 'light', label: '浅色', icon: Sun },
  { id: 'dark', label: '暗色', icon: Moon },
]

function onKeydown(e: KeyboardEvent) {
  if (props.open && e.key === 'Escape') {
    emit('close')
  }
}

function handleReset() {
  resetSettings()
  toast('已恢复默认外观与字体设置')
}

onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
</script>

<template>
  <Teleport to="body">
    <Transition name="fade-in">
      <div
        v-if="open"
        class="fixed inset-0 z-50 flex justify-end bg-black/30 backdrop-blur-[2px]"
        @click.self="emit('close')"
      >
        <aside
          class="flex h-full w-full max-w-[380px] flex-col border-l border-line bg-surface shadow-2xl"
          role="dialog"
          aria-label="全局外观与字体设置"
        >
          <!-- Header -->
          <div class="flex items-center justify-between border-b border-line px-5 py-4">
            <div class="flex items-center gap-2.5">
              <div class="flex h-8 w-8 items-center justify-center rounded-lg border border-accent/25 bg-accent-soft text-accent-ink">
                <SlidersHorizontal :size="15" />
              </div>
              <div>
                <h2 class="font-display text-[0.95rem] font-semibold text-ink">全局外观与字体</h2>
                <p class="font-mono text-[0.6875rem] text-ink-3">实时生效 · 自动保存至本地</p>
              </div>
            </div>
            <button
              type="button"
              class="rounded-lg p-1.5 text-ink-3 transition-colors hover:bg-surface-2 hover:text-ink"
              title="关闭 (Esc)"
              @click="emit('close')"
            >
              <X :size="17" />
            </button>
          </div>

          <!-- Scrollable Content -->
          <div class="flex-1 space-y-6 overflow-y-auto px-5 py-5">
            <!-- 1. Global Font Scale -->
            <section>
              <div class="mb-2.5 flex items-center justify-between">
                <span class="flex items-center gap-1.5 font-display text-[0.8125rem] font-semibold text-ink">
                  <Type :size="14" class="text-accent-ink" />
                  全局字号
                </span>
                <span class="font-mono text-[0.6875rem] font-semibold text-accent-ink">
                  {{ settings.rootFontPx }}px · {{ Math.round((settings.rootFontPx / 16) * 100) }}%
                </span>
              </div>

              <div class="grid grid-cols-2 gap-2">
                <button
                  v-for="opt in FONT_SCALE_OPTIONS"
                  :key="opt.id"
                  type="button"
                  class="flex flex-col items-start rounded-xl border px-3 py-2.5 text-left transition-all"
                  :class="
                    settings.rootFontPx === opt.rootPx
                      ? 'border-accent bg-accent-soft/70 text-accent-ink ring-1 ring-accent/25'
                      : 'border-line bg-surface-2/40 text-ink-2 hover:border-line-2 hover:text-ink'
                  "
                  @click="setFontPreset(opt.id)"
                >
                  <div class="flex w-full items-center justify-between">
                    <span class="font-display text-[0.8125rem] font-semibold">{{ opt.label }}</span>
                    <Check v-if="settings.rootFontPx === opt.rootPx" :size="13" />
                  </div>
                  <span class="mt-0.5 font-mono text-[0.6875rem] opacity-75">{{ opt.desc }}</span>
                </button>
              </div>

              <!-- Fine-Grained Custom Font Slider -->
              <div class="mt-2.5 rounded-xl border border-line bg-surface-2/40 px-3 py-2.5">
                <div class="flex items-center gap-2.5">
                  <button
                    type="button"
                    class="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-line bg-surface font-mono text-[0.75rem] font-semibold text-ink-2 transition-colors hover:border-accent/40 hover:text-accent-ink"
                    title="减小 0.5px"
                    @click="setCustomFontPx(settings.rootFontPx - 0.5)"
                  >
                    −
                  </button>
                  <input
                    :value="settings.rootFontPx"
                    type="range"
                    min="13"
                    max="22"
                    step="0.5"
                    class="h-1.5 flex-1 accent-accent"
                    @input="setCustomFontPx(Number(($event.target as HTMLInputElement).value))"
                  />
                  <button
                    type="button"
                    class="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-line bg-surface font-mono text-[0.75rem] font-semibold text-ink-2 transition-colors hover:border-accent/40 hover:text-accent-ink"
                    title="增大 0.5px"
                    @click="setCustomFontPx(settings.rootFontPx + 0.5)"
                  >
                    +
                  </button>
                </div>
                <div class="mt-1.5 flex items-center justify-between font-mono text-[0.6875rem] text-ink-3">
                  <span>13px (81%)</span>
                  <span>自定义微调（步进 0.5px）</span>
                  <span>22px (138%)</span>
                </div>
              </div>
            </section>

            <!-- 2. Color Mode -->
            <section>
              <span class="mb-2.5 flex items-center gap-1.5 font-display text-[0.8125rem] font-semibold text-ink">
                <Sun :size="14" class="text-accent-ink" />
                明暗模式
              </span>
              <div class="grid grid-cols-3 gap-2">
                <button
                  v-for="m in COLOR_MODES"
                  :key="m.id"
                  type="button"
                  class="flex items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2 text-[0.78125rem] font-medium transition-all"
                  :class="
                    settings.colorMode === m.id
                      ? 'border-accent bg-accent-soft/70 text-accent-ink ring-1 ring-accent/25'
                      : 'border-line bg-surface-2/40 text-ink-2 hover:border-line-2 hover:text-ink'
                  "
                  @click="settings.colorMode = m.id"
                >
                  <component :is="m.icon" :size="13" />
                  {{ m.label }}
                </button>
              </div>
            </section>

            <!-- 3. Visual Style Presets -->
            <section>
              <span class="mb-2.5 flex items-center gap-1.5 font-display text-[0.8125rem] font-semibold text-ink">
                <Palette :size="14" class="text-accent-ink" />
                视觉风格主题
              </span>
              <div class="grid grid-cols-2 gap-2">
                <button
                  v-for="st in STYLE_PRESET_OPTIONS"
                  :key="st.id"
                  type="button"
                  class="flex flex-col gap-1.5 rounded-xl border p-3 text-left transition-all"
                  :class="
                    settings.stylePreset === st.id
                      ? 'border-accent bg-accent-soft/60 ring-1 ring-accent/25'
                      : 'border-line bg-surface-2/40 hover:border-line-2'
                  "
                  @click="settings.stylePreset = st.id"
                >
                  <div class="flex items-center justify-between">
                    <span class="font-display text-[0.8125rem] font-semibold text-ink">{{ st.label }}</span>
                    <div class="flex items-center -space-x-1">
                      <span
                        v-for="(hex, i) in st.swatches"
                        :key="i"
                        class="h-3.5 w-3.5 rounded-full border border-black/15"
                        :style="{ background: hex }"
                      />
                    </div>
                  </div>
                  <span class="text-[0.6875rem] leading-snug text-ink-3">{{ st.desc }}</span>
                </button>
              </div>
            </section>

            <!-- 4. UI & Code Font Families -->
            <section class="space-y-3">
              <div>
                <span class="mb-2 flex items-center gap-1.5 font-display text-[0.8125rem] font-semibold text-ink">
                  <Sparkles :size="14" class="text-accent-ink" />
                  界面字体
                </span>
                <div class="flex flex-col gap-1.5">
                  <button
                    v-for="f in UI_FONT_OPTIONS"
                    :key="f.id"
                    type="button"
                    class="flex items-center justify-between rounded-lg border px-3 py-2 text-left transition-all"
                    :class="
                      settings.uiFont === f.id
                        ? 'border-accent bg-accent-soft/60 text-accent-ink'
                        : 'border-line bg-surface-2/40 text-ink-2 hover:border-line-2 hover:text-ink'
                    "
                    @click="settings.uiFont = f.id"
                  >
                    <span class="text-[0.78125rem] font-medium">{{ f.label }}</span>
                    <span class="font-mono text-[0.6875rem] opacity-75">{{ f.sample }}</span>
                  </button>
                </div>
              </div>

              <div>
                <span class="mb-2 flex items-center gap-1.5 font-display text-[0.8125rem] font-semibold text-ink">
                  <Code2 :size="14" class="text-accent-ink" />
                  代码 / 等宽字体
                </span>
                <div class="grid grid-cols-2 gap-2">
                  <button
                    v-for="cf in CODE_FONT_OPTIONS"
                    :key="cf.id"
                    type="button"
                    class="rounded-lg border px-2.5 py-2 text-center font-mono text-[0.71875rem] transition-all"
                    :class="
                      settings.codeFont === cf.id
                        ? 'border-accent bg-accent-soft/60 font-semibold text-accent-ink'
                        : 'border-line bg-surface-2/40 text-ink-2 hover:border-line-2 hover:text-ink'
                    "
                    @click="settings.codeFont = cf.id"
                  >
                    {{ cf.label }}
                  </button>
                </div>
              </div>
            </section>

            <!-- 5. Background Texture Toggle -->
            <section class="flex items-center justify-between rounded-xl border border-line bg-surface-2/40 px-3.5 py-3">
              <div>
                <p class="text-[0.8125rem] font-medium text-ink">背景点阵与光晕</p>
                <p class="text-[0.6875rem] text-ink-3">关闭后切换为纯净平底</p>
              </div>
              <ToggleSwitch v-model="settings.showBgPattern" :label="settings.showBgPattern ? '开启' : '关闭'" />
            </section>
          </div>

          <!-- Footer -->
          <div class="flex items-center justify-between border-t border-line bg-surface-2/30 px-5 py-3">
            <span class="font-mono text-[0.6875rem] text-ink-3">快捷键 ⌘, 打开设置</span>
            <button
              type="button"
              class="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 text-[0.75rem] font-medium text-ink-2 transition-colors hover:border-line-2 hover:text-ink"
              @click="handleReset"
            >
              <RotateCcw :size="12" />
              恢复默认
            </button>
          </div>
        </aside>
      </div>
    </Transition>
  </Teleport>
</template>
