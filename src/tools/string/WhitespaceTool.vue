<script setup lang="ts">
import { computed } from 'vue'
import { ArrowDown } from 'lucide-vue-next'
import ToolShell from '@/components/tool-kit/ToolShell.vue'
import IOPanel from '@/components/tool-kit/IOPanel.vue'
import SegmentedControl from '@/components/tool-kit/SegmentedControl.vue'
import ToggleSwitch from '@/components/tool-kit/ToggleSwitch.vue'
import SwapButton from '@/components/tool-kit/SwapButton.vue'
import { getTool } from '@/core/registry/tools'
import { usePersisted } from '@/core/composables/usePersisted'

const tool = getTool('whitespace')!
const SAMPLE = `{
    "name": "DevBox",

    "description":  "developer    toolbox",
    "tools": [
        "url",
        "base64",
        "json"
    ]
}`

const PRESETS = {
  gentle: { blank: true, indent: true, collapse: false, newlines: false, all: false },
  standard: { blank: true, indent: true, collapse: true, newlines: false, all: false },
  strong: { blank: true, indent: true, collapse: false, newlines: true, all: true },
} as const

type Preset = keyof typeof PRESETS

const state = usePersisted('tool:whitespace', {
  blank: true,
  indent: true,
  collapse: false,
  newlines: false,
  all: false,
  protectQuotes: false,
  input: SAMPLE,
})

const activePreset = computed<Preset | 'custom'>(() => {
  const matched = (Object.keys(PRESETS) as Preset[]).find((key) =>
    Object.entries(PRESETS[key]).every(([k, v]) => state[k as keyof typeof PRESETS.gentle] === v),
  )
  return matched ?? 'custom'
})

function applyPreset(preset: Preset) {
  Object.assign(state, PRESETS[preset])
}

const QUOTE_PAIRS: Record<string, string> = { '"': '"', '`': '`', '“': '”', '‘': '’' }

function findClose(s: string, from: number, close: string, escape: boolean, sameLine: boolean): number {
  for (let j = from; j < s.length; j++) {
    const c = s[j]
    if (sameLine && (c === '\n' || c === '\r')) return -1
    if (escape && c === '\\') {
      j++
      continue
    }
    if (c === close) return j
  }
  return -1
}

function protectQuoted(input: string) {
  const values: string[] = []
  let out = ''
  let i = 0
  while (i < input.length) {
    const ch = input[i]
    let close = QUOTE_PAIRS[ch]
    let sameLine = false
    let escape = ch === '"' || ch === '`'
    if (!close && ch === "'") {
      close = "'"
      sameLine = true
      escape = true
    }
    if (close) {
      const j = findClose(input, i + 1, close, escape, sameLine)
      if (j >= 0) {
        values.push(input.slice(i, j + 1))
        out += `\u0001${values.length - 1}\u0002`
        i = j + 1
        continue
      }
    }
    out += ch
    i++
  }
  return {
    text: out,
    restore: (s: string) => s.replace(/\u0001(\d+)\u0002/g, (_, n) => values[Number(n)]),
  }
}

const result = computed(() => {
  if (!state.input) return { text: '', removed: 0, percent: 0 }
  const protectedText = state.protectQuotes ? protectQuoted(state.input) : null
  let out = protectedText ? protectedText.text : state.input
  if (state.blank) {
    out = out
      .split(/\r?\n/)
      .filter((line) => !/^[ \t\u3000]*$/.test(line))
      .join('\n')
  }
  if (state.indent) out = out.replace(/^[ \t\u3000]+/gm, '')
  if (state.collapse) out = out.replace(/[ \t\u3000]+/g, ' ')
  if (state.newlines) out = out.replace(/\r?\n/g, '')
  if (state.all) out = out.replace(/\s+/g, '')
  if (protectedText) out = protectedText.restore(out)
  const removed = [...state.input].length - [...out].length
  const percent = state.input.length ? Math.round((removed / [...state.input].length) * 100) : 0
  return { text: out, removed, percent }
})

function swap() {
  state.input = result.value.text
}
</script>

<template>
  <ToolShell :tool="tool">
    <div class="mb-4 flex flex-wrap items-center gap-x-5 gap-y-3">
      <SegmentedControl
        :model-value="activePreset"
        :options="[
          { value: 'gentle', label: '温和' },
          { value: 'standard', label: '标准' },
          { value: 'strong', label: '强力' },
        ]"
        @update:model-value="applyPreset($event as Preset)"
      />
      <ToggleSwitch v-model="state.blank" label="删除空行" />
      <ToggleSwitch v-model="state.indent" label="去行首缩进" />
      <ToggleSwitch v-model="state.collapse" label="合并连续空格" />
      <ToggleSwitch v-model="state.newlines" label="删除全部换行" />
      <ToggleSwitch v-model="state.all" label="删除全部空白" />
      <ToggleSwitch v-model="state.protectQuotes" label="保护引号内空白" />
      <Transition name="fade-slide">
        <span
          v-if="result.removed > 0"
          class="inline-flex items-center gap-1.5 rounded-full border border-teal/25 bg-teal-soft px-3 py-1 font-mono text-[0.7188rem] font-medium text-teal"
        >
          <ArrowDown :size="13" />
          减少 {{ result.removed }} 字符 · {{ result.percent }}%
        </span>
      </Transition>
    </div>
    <div class="flex flex-col gap-3 lg:flex-row lg:items-stretch">
      <div class="min-w-0 flex-1">
        <IOPanel v-model="state.input" label="输入" placeholder="粘贴带多余空格、空行或缩进的文本…" :sample="SAMPLE" tall />
      </div>
      <SwapButton @swap="swap" />
      <div class="min-w-0 flex-1">
        <IOPanel :model-value="result.text" label="压缩后的文本" readonly accent placeholder="空白压缩结果实时生成…" tall />
      </div>
    </div>
    <p class="mt-3 font-mono text-[0.6875rem] leading-relaxed text-ink-3">
      与 LZString 不同，这里只移除空白、不改变字符本身。处理顺序：空行 → 缩进 → 连续空格 → 换行 → 全部空白。
      「保护引号内空白」支持双引号、反引号与中文引号（单引号仅同行配对）；不成对的引号视为普通字符，不会误保护后续文本。
    </p>
  </ToolShell>
</template>