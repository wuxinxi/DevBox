<script setup lang="ts">
import { computed } from 'vue'
import { ListOrdered } from 'lucide-vue-next'
import ToolShell from '@/components/tool-kit/ToolShell.vue'
import IOPanel from '@/components/tool-kit/IOPanel.vue'
import SegmentedControl from '@/components/tool-kit/SegmentedControl.vue'
import ToggleSwitch from '@/components/tool-kit/ToggleSwitch.vue'
import SwapButton from '@/components/tool-kit/SwapButton.vue'
import { getTool } from '@/core/registry/tools'
import { usePersisted } from '@/core/composables/usePersisted'

const tool = getTool('lines')!
const SAMPLE = 'banana\napple\n\nbanana\ncherry\napple\n  date  \nelderberry'

const state = usePersisted('tool:lines', {
  dedupe: true,
  sort: 'none',
  removeEmpty: true,
  trimEach: true,
  numberLines: false,
  reverse: false,
  prefix: '',
  suffix: '',
  input: SAMPLE,
})

const result = computed<{ text: string; from: number; to: number }>(() => {
  let lines = state.input.split(/\r?\n/)
  const from = lines.length
  if (state.trimEach) lines = lines.map((l) => l.trim())
  if (state.removeEmpty) lines = lines.filter((l) => l.length > 0)
  if (state.dedupe) lines = [...new Set(lines)]
  if (state.sort === 'asc') lines = [...lines].sort()
  else if (state.sort === 'desc') lines = [...lines].sort().reverse()
  else if (state.sort === 'locale') lines = [...lines].sort((a, b) => a.localeCompare(b, 'zh'))
  if (state.reverse) lines = [...lines].reverse()
  lines = lines.map((l) => state.prefix + l + state.suffix)
  if (state.numberLines) lines = lines.map((l, i) => `${i + 1}. ${l}`)
  return { text: lines.join('\n'), from, to: lines.length }
})

function swap() {
  state.input = result.value.text
}
</script>

<template>
  <ToolShell :tool="tool">
    <div class="mb-4 flex flex-wrap items-center gap-x-5 gap-y-3">
      <SegmentedControl
        v-model="state.sort"
        :options="[
          { value: 'none', label: '不排序' },
          { value: 'asc', label: '升序' },
          { value: 'desc', label: '降序' },
          { value: 'locale', label: '本地化' },
        ]"
      />
      <ToggleSwitch v-model="state.dedupe" label="去重" />
      <ToggleSwitch v-model="state.removeEmpty" label="去空行" />
      <ToggleSwitch v-model="state.trimEach" label="去每行首尾空白" />
      <ToggleSwitch v-model="state.reverse" label="反转行序" />
      <ToggleSwitch v-model="state.numberLines" label="添加行号" />
    </div>
    <div class="mb-4 flex flex-wrap items-center gap-3">
      <label class="flex items-center gap-2 text-[0.8125rem] text-ink-2">
        前缀
        <input
          v-model="state.prefix"
          class="w-32 rounded-lg border border-line bg-surface px-3 py-1.5 font-mono text-[0.8125rem] outline-none transition-colors focus:border-accent/50"
          placeholder="如 - "
        />
      </label>
      <label class="flex items-center gap-2 text-[0.8125rem] text-ink-2">
        后缀
        <input
          v-model="state.suffix"
          class="w-32 rounded-lg border border-line bg-surface px-3 py-1.5 font-mono text-[0.8125rem] outline-none transition-colors focus:border-accent/50"
          placeholder="如 ;"
        />
      </label>
      <span class="inline-flex items-center gap-1.5 rounded-full border border-teal/25 bg-teal-soft px-3 py-1 font-mono text-[0.7188rem] font-medium text-teal">
        <ListOrdered :size="13" />
        {{ result.from }} 行 → {{ result.to }} 行
      </span>
    </div>
    <div class="flex flex-col gap-3 lg:flex-row lg:items-stretch">
      <div class="min-w-0 flex-1">
        <IOPanel v-model="state.input" label="输入" placeholder="每行一条，粘贴列表、日志或枚举值…" :sample="SAMPLE" />
      </div>
      <SwapButton @swap="swap" />
      <div class="min-w-0 flex-1">
        <IOPanel :model-value="result.text" label="输出" readonly accent placeholder="结果实时生成…" />
      </div>
    </div>
    <p class="mt-3 font-mono text-[0.6875rem] leading-relaxed text-ink-3">
      处理顺序：去每行空白 → 去空行 → 去重 → 排序 → 反转 → 前后缀 → 行号。去重保留首次出现顺序。
    </p>
  </ToolShell>
</template>