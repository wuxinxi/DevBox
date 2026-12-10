<script setup lang="ts">
import { computed } from 'vue'
import { Scissors } from 'lucide-vue-next'
import ToolShell from '@/components/tool-kit/ToolShell.vue'
import IOPanel from '@/components/tool-kit/IOPanel.vue'
import ToggleSwitch from '@/components/tool-kit/ToggleSwitch.vue'
import SwapButton from '@/components/tool-kit/SwapButton.vue'
import { getTool } from '@/core/registry/tools'
import { usePersisted } from '@/core/composables/usePersisted'

const tool = getTool('trim')!
const SAMPLE = '   Hello   World   \n\n  你好，世界  \t\n   DevBox   '

const state = usePersisted('tool:trim', {
  trimEnds: true,
  removeNewlines: false,
  collapseSpaces: true,
  removeAllSpaces: false,
  input: SAMPLE,
})

const result = computed<{ text: string; removed: number }>(() => {
  let out = state.input
  if (state.removeNewlines) out = out.replace(/\r?\n/g, '')
  if (state.collapseSpaces) out = out.replace(/[ \t\u3000]+/g, ' ')
  if (state.removeAllSpaces) out = out.replace(/\s+/g, '')
  if (state.trimEnds) out = out.trim()
  return { text: out, removed: [...state.input].length - [...out].length }
})

function swap() {
  state.input = result.value.text
}
</script>

<template>
  <ToolShell :tool="tool">
    <div class="mb-4 flex flex-wrap items-center gap-x-5 gap-y-3">
      <ToggleSwitch v-model="state.trimEnds" label="去首尾空白" />
      <ToggleSwitch v-model="state.removeNewlines" label="删除换行" />
      <ToggleSwitch v-model="state.collapseSpaces" label="连续空白合并为一" />
      <ToggleSwitch v-model="state.removeAllSpaces" label="删除所有空白" />
      <Transition name="fade-slide">
        <span
          v-if="result.removed > 0"
          class="inline-flex items-center gap-1.5 rounded-full border border-accent/25 bg-accent-soft px-3 py-1 font-mono text-[0.7188rem] font-medium text-accent-ink"
        >
          <Scissors :size="13" />
          移除 {{ result.removed }} 字符
        </span>
      </Transition>
    </div>
    <div class="flex flex-col gap-3 lg:flex-row lg:items-stretch">
      <div class="min-w-0 flex-1">
        <IOPanel
          v-model="state.input"
          label="输入"
          placeholder="粘贴含多余空格、换行或制表符的文本…"
          :sample="SAMPLE"
        />
      </div>
      <SwapButton @swap="swap" />
      <div class="min-w-0 flex-1">
        <IOPanel :model-value="result.text" label="输出" readonly accent placeholder="结果实时生成…" />
      </div>
    </div>
    <p class="mt-3 font-mono text-[0.6875rem] leading-relaxed text-ink-3">
      按「删除换行 → 合并连续空白 → 删除所有空白 → 去首尾」顺序处理，含全角空格（U+3000）与制表符。
    </p>
  </ToolShell>
</template>