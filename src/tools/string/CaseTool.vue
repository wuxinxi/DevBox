<script setup lang="ts">
import { computed, ref } from 'vue'
import { Check, Copy } from 'lucide-vue-next'
import ToolShell from '@/components/tool-kit/ToolShell.vue'
import IOPanel from '@/components/tool-kit/IOPanel.vue'
import { getTool } from '@/core/registry/tools'
import { usePersisted } from '@/core/composables/usePersisted'
import { useToast } from '@/core/composables/useToast'

const tool = getTool('case')!
const SAMPLE = 'user first name'

const state = usePersisted('tool:case', { input: SAMPLE })
const { toast } = useToast()
const copiedKey = ref('')

function words(s: string): string[] {
  const parts = s
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
  if (parts.length) return parts
  return s.trim() ? s.trim().split(/\s+/) : []
}

const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()
const lower = (w: string) => w.toLowerCase()
const upper = (w: string) => w.toUpperCase()

const forms = computed(() => {
  const w = words(state.input)
  const join = (fn: (x: string) => string, sep: string) => w.map(fn).join(sep)
  const sentence = join(lower, ' ')
  return [
    { key: 'camel', label: 'camelCase', value: w.map((x, i) => (i === 0 ? lower(x) : cap(x))).join('') },
    { key: 'pascal', label: 'PascalCase', value: join(cap, '') },
    { key: 'snake', label: 'snake_case', value: join(lower, '_') },
    { key: 'kebab', label: 'kebab-case', value: join(lower, '-') },
    { key: 'constant', label: 'CONSTANT_CASE', value: join(upper, '_') },
    { key: 'title', label: 'Title Case', value: join(cap, ' ') },
    { key: 'sentence', label: 'Sentence case', value: sentence ? sentence.charAt(0).toUpperCase() + sentence.slice(1) : '' },
    { key: 'lower', label: 'lowercase', value: join(lower, ' ') },
    { key: 'upper', label: 'UPPERCASE', value: join(upper, ' ') },
    { key: 'dot', label: 'dot.case', value: join(lower, '.') },
    { key: 'path', label: 'path/case', value: join(lower, '/') },
  ]
})

async function copyCase(key: string, value: string) {
  if (!value) return
  try {
    await navigator.clipboard.writeText(value)
    copiedKey.value = key
    toast(`已复制 ${value}`)
    setTimeout(() => {
      if (copiedKey.value === key) copiedKey.value = ''
    }, 1500)
  } catch {
    toast('复制失败，请手动选择复制', 'error')
  }
}
</script>

<template>
  <ToolShell :tool="tool">
    <IOPanel
      v-model="state.input"
      label="输入词组或标识符"
      placeholder="例如 userFirstName、hello world、some-api-path"
      :sample="SAMPLE"
    />
    <div class="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
      <div
        v-for="(f, i) in forms"
        :key="f.key"
        class="rise-in group flex items-center gap-3 rounded-xl border border-line bg-surface px-4 py-3 shadow-card transition-all hover:border-accent/40 hover:shadow-lift"
        :style="{ animationDelay: `${i * 30}ms` }"
      >
        <div class="min-w-0 flex-1">
          <p class="font-mono text-[0.6875rem] uppercase tracking-widest text-ink-3">{{ f.label }}</p>
          <p class="mt-1 break-all font-mono text-[0.875rem] font-medium text-ink">{{ f.value || '—' }}</p>
        </div>
        <button
          class="shrink-0 rounded-lg border border-line bg-surface-2 p-2 text-ink-2 transition-all hover:border-accent/40 hover:text-accent-ink disabled:opacity-30"
          :class="copiedKey === f.key ? 'border-success/40 text-success' : ''"
          :disabled="!f.value"
          title="复制"
          @click="copyCase(f.key, f.value)"
        >
          <Check v-if="copiedKey === f.key" :size="15" class="pop-in" />
          <Copy v-else :size="15" />
        </button>
      </div>
    </div>
    <p class="mt-3 font-mono text-[0.6875rem] leading-relaxed text-ink-3">
      自动识别 camelCase / snake_case / kebab-case / 空格分隔并重新组合，适合变量命名、API 字段与 CSS 类名转换。
    </p>
  </ToolShell>
</template>