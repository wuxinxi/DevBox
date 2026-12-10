<script setup lang="ts">
import { computed } from 'vue'
import ToolShell from '@/components/tool-kit/ToolShell.vue'
import IOPanel from '@/components/tool-kit/IOPanel.vue'
import SegmentedControl from '@/components/tool-kit/SegmentedControl.vue'
import ToggleSwitch from '@/components/tool-kit/ToggleSwitch.vue'
import SwapButton from '@/components/tool-kit/SwapButton.vue'
import { getTool } from '@/core/registry/tools'
import { usePersisted } from '@/core/composables/usePersisted'

const tool = getTool('json-escape')!
const SAMPLE = 'He said "hi"\nLine2\tTabbed \\ backslash'
const PLACEHOLDER_ESCAPE = '输入原始文本，含引号、换行或反斜杠…'
const PLACEHOLDER_UNESCAPE = '粘贴 JSON 字符串字面量，如 "hello\\nworld"'

const state = usePersisted('tool:json-escape', {
  mode: 'escape',
  stripQuotes: false,
  input: SAMPLE,
})

const result = computed<{ text: string; error: string }>(() => {
  if (!state.input) return { text: '', error: '' }
  try {
    if (state.mode === 'escape') {
      let out = JSON.stringify(state.input)
      if (state.stripQuotes) out = out.slice(1, -1)
      return { text: out, error: '' }
    }
    const t = state.input.trim()
    if (t.startsWith('"') && t.endsWith('"') && t.length >= 2) {
      const v = JSON.parse(t)
      if (typeof v === 'string') return { text: v, error: '' }
    }
    const safe = state.input.replace(/\r/g, '\\r').replace(/\n/g, '\\n').replace(/\t/g, '\\t')
    const v = JSON.parse('"' + safe + '"')
    return { text: typeof v === 'string' ? v : String(v), error: '' }
  } catch {
    return { text: '', error: '还原失败：不是合法的 JSON 字符串转义序列（检查未转义的引号或反斜杠）。' }
  }
})

function swap() {
  if (!result.value.text) return
  state.input = result.value.text
  state.mode = state.mode === 'escape' ? 'unescape' : 'escape'
}
</script>

<template>
  <ToolShell :tool="tool">
    <div class="mb-4 flex flex-wrap items-center gap-x-5 gap-y-3">
      <SegmentedControl
        v-model="state.mode"
        :options="[
          { value: 'escape', label: '转义 Escape' },
          { value: 'unescape', label: '还原 Unescape' },
        ]"
      />
      <ToggleSwitch v-model="state.stripQuotes" label="去掉首尾引号" />
    </div>
    <div class="flex flex-col gap-3 lg:flex-row lg:items-stretch">
      <div class="min-w-0 flex-1">
        <IOPanel
          v-model="state.input"
          label="输入"
          :placeholder="state.mode === 'escape' ? PLACEHOLDER_ESCAPE : PLACEHOLDER_UNESCAPE"
          :sample="SAMPLE"
        />
      </div>
      <SwapButton @swap="swap" />
      <div class="min-w-0 flex-1">
        <IOPanel :model-value="result.text" label="输出" readonly accent :error="result.error" placeholder="结果实时生成…" />
      </div>
    </div>
    <p class="mt-3 font-mono text-[0.6875rem] leading-relaxed text-ink-3">
      转义生成可直接嵌入 JSON 的字符串字面量（\n \t \" \\ \uXXXX）；还原支持带引号与不带引号两种输入。
    </p>
  </ToolShell>
</template>