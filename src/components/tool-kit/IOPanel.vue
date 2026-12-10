<script setup lang="ts">
import { computed } from 'vue'
import { ClipboardPaste, Copy, Check, Eraser, Sparkles } from 'lucide-vue-next'
import CodeEditor from './CodeEditor.vue'
import { useCopy } from '@/core/composables/useCopy'
import { useToast } from '@/core/composables/useToast'

const props = withDefaults(
  defineProps<{
    label: string
    modelValue: string
    readonly?: boolean
    placeholder?: string
    sample?: string
    error?: string
    accent?: boolean
    lang?: 'text' | 'json' | 'ts' | 'sql'
    lineNumbers?: boolean
    lint?: boolean
    fold?: boolean
    tall?: boolean
  }>(),
  {
    readonly: false,
    placeholder: '',
    sample: '',
    error: '',
    accent: false,
    lang: 'text',
    lineNumbers: false,
    lint: false,
    fold: false,
    tall: false,
  },
)

const emit = defineEmits<{ 'update:modelValue': [value: string] }>()

const { copied, copy } = useCopy()
const { toast } = useToast()

const chars = computed(() => [...props.modelValue].length)
const bytes = computed(() => new TextEncoder().encode(props.modelValue).length)

async function paste() {
  try {
    const text = await navigator.clipboard.readText()
    if (text) emit('update:modelValue', text)
    else toast('剪贴板为空', 'error')
  } catch {
    toast('无法读取剪贴板，请直接粘贴 (⌘V)', 'error')
  }
}
</script>

<template>
  <section
    class="flex min-h-0 flex-col overflow-hidden rounded-xl border bg-surface shadow-card transition-colors"
    :class="error ? 'border-danger/50' : accent ? 'border-accent/30' : 'border-line'"
  >
    <header class="flex items-center gap-2 border-b border-line px-3.5 py-2">
      <span
        class="h-2 w-2 rounded-full"
        :style="{ background: accent ? 'var(--accent)' : 'var(--ink-3)' }"
      />
      <h3 class="font-display text-[0.8125rem] font-semibold tracking-wide">{{ label }}</h3>
      <span class="ml-1 font-mono text-[0.6875rem] text-ink-3">{{ chars }} 字符 · {{ bytes }} B</span>
      <div class="ml-auto flex items-center gap-0.5">
        <button
          v-if="sample && !readonly"
          class="rounded-md p-1.5 text-ink-2 transition-colors hover:bg-accent-soft hover:text-accent-ink"
          title="填入示例"
          @click="emit('update:modelValue', sample)"
        >
          <Sparkles :size="15" />
        </button>
        <button
          v-if="!readonly"
          class="rounded-md p-1.5 text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink"
          title="从剪贴板粘贴"
          @click="paste"
        >
          <ClipboardPaste :size="15" />
        </button>
        <button
          class="rounded-md p-1.5 text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink disabled:opacity-30"
          title="清空"
          :disabled="!modelValue"
          @click="emit('update:modelValue', '')"
        >
          <Eraser :size="15" />
        </button>
        <button
          class="flex items-center gap-1 rounded-md px-2 py-1.5 text-[0.75rem] font-medium transition-colors disabled:opacity-30"
          :class="copied ? 'text-success' : 'text-ink-2 hover:bg-accent-soft hover:text-accent-ink'"
          :disabled="!modelValue"
          title="复制内容"
          @click="copy(modelValue)"
        >
          <Check v-if="copied" :size="15" class="pop-in" />
          <Copy v-else :size="15" />
          <span class="hidden sm:inline">{{ copied ? '已复制' : '复制' }}</span>
        </button>
      </div>
    </header>
    <div
      class="min-h-0 flex-[1_1_auto]"
      :class="tall ? 'h-80 sm:h-[26rem] lg:h-[clamp(26rem,48vh,36rem)]' : 'h-64 sm:h-72 lg:h-[clamp(18rem,36vh,26rem)]'"
    >
      <CodeEditor
        :model-value="modelValue"
        :readonly="readonly"
        :placeholder="placeholder"
        :lang="lang"
        :line-numbers="lineNumbers"
        :lint="lint"
        :fold="fold"
        @update:model-value="emit('update:modelValue', $event)"
      />
    </div>
    <footer
      v-if="error"
      class="flex items-start gap-2 border-t border-danger/30 bg-danger-soft px-3.5 py-2 text-[0.75rem] leading-relaxed text-danger"
    >
      <span class="mt-0.5 inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-danger" />
      {{ error }}
    </footer>
  </section>
</template>