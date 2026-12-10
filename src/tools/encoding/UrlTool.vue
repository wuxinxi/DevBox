<script setup lang="ts">
import { computed } from 'vue'
import { Layers } from 'lucide-vue-next'
import ToolShell from '@/components/tool-kit/ToolShell.vue'
import IOPanel from '@/components/tool-kit/IOPanel.vue'
import SegmentedControl from '@/components/tool-kit/SegmentedControl.vue'
import ToggleSwitch from '@/components/tool-kit/ToggleSwitch.vue'
import SwapButton from '@/components/tool-kit/SwapButton.vue'
import { getTool } from '@/core/registry/tools'
import { usePersisted } from '@/core/composables/usePersisted'

const tool = getTool('url')!

const SAMPLE = 'https://example.com/搜索?q=你好 世界&tag=a+b'
const PLACEHOLDER_ENCODE = '粘贴文本或 URL，例如 https://例子.com/搜索?q=你好 世界'
const PLACEHOLDER_DECODE = '粘贴编码后的文本，支持多层编码，例如 %25E4%25BD%25A0'
const DECODE_ERROR = '解码失败：输入包含非法的百分号编码序列（如单独的 % 或截断的 %E4）。'
const PERCENT_TRIPLET = /%[0-9a-fA-F]{2}/

const state = usePersisted('tool:url', {
  mode: 'encode',
  scope: 'component',
  plusSpace: false,
  deep: true,
  input: '',
})

const result = computed<{ text: string; error: string; rounds: number }>(() => {
  if (!state.input) return { text: '', error: '', rounds: 0 }

  if (state.mode === 'encode') {
    try {
      let out = state.scope === 'component' ? encodeURIComponent(state.input) : encodeURI(state.input)
      if (state.plusSpace) out = out.replace(/%20/g, '+')
      return { text: out, error: '', rounds: 0 }
    } catch {
      return { text: '', error: '编码失败。', rounds: 0 }
    }
  }

  const src = state.plusSpace ? state.input.replace(/\+/g, ' ') : state.input

  if (!state.deep) {
    try {
      const text = state.scope === 'component' ? decodeURIComponent(src) : decodeURI(src)
      return { text, error: '', rounds: text !== src ? 1 : 0 }
    } catch {
      return { text: '', error: DECODE_ERROR, rounds: 0 }
    }
  }

  let current = src
  let rounds = 0
  let failed = false
  while (rounds < 16) {
    let next: string
    try {
      next = decodeURIComponent(current)
    } catch {
      failed = true
      break
    }
    if (next === current) break
    current = next
    rounds++
    if (!PERCENT_TRIPLET.test(current)) break
  }
  if (rounds === 0 && failed) return { text: '', error: DECODE_ERROR, rounds: 0 }
  return { text: current, error: '', rounds }
})

const deepActive = computed(() => state.mode === 'decode' && state.deep)

function swap() {
  if (!result.value.text) return
  state.input = result.value.text
  state.mode = state.mode === 'encode' ? 'decode' : 'encode'
}
</script>

<template>
  <ToolShell :tool="tool">
    <div class="mb-4 flex flex-wrap items-center gap-x-5 gap-y-3">
      <SegmentedControl
        v-model="state.mode"
        :options="[
          { value: 'encode', label: '编码 Encode' },
          { value: 'decode', label: '解码 Decode' },
        ]"
      />
      <SegmentedControl
        v-model="state.scope"
        :disabled="deepActive"
        :options="[
          { value: 'component', label: 'URL 组件' },
          { value: 'uri', label: '完整 URL' },
        ]"
      />
      <ToggleSwitch
        v-model="state.plusSpace"
        label="空格转为 +"
      />
      <ToggleSwitch
        v-model="state.deep"
        label="递归解码（多层一次解完）"
      />
      <Transition name="fade-slide">
        <span
          v-if="state.mode === 'decode' && result.rounds > 0"
          class="inline-flex items-center gap-1.5 rounded-full border border-teal/25 bg-teal-soft px-3 py-1 font-mono text-[0.7188rem] font-medium text-teal"
        >
          <Layers :size="13" />
          已解码 {{ result.rounds }} 层
        </span>
      </Transition>
    </div>
    <div class="flex flex-col gap-3 lg:flex-row lg:items-stretch">
      <div class="min-w-0 flex-1">
        <IOPanel
          v-model="state.input"
          label="输入"
          :placeholder="state.mode === 'encode' ? PLACEHOLDER_ENCODE : PLACEHOLDER_DECODE"
          :sample="SAMPLE"
        />
      </div>
      <SwapButton @swap="swap" />
      <div class="min-w-0 flex-1">
        <IOPanel
          :model-value="result.text"
          label="输出"
          readonly
          accent
          :error="result.error"
          placeholder="结果实时生成…"
        />
      </div>
    </div>
    <p class="mt-3 font-mono text-[0.6875rem] leading-relaxed text-ink-3">
      递归解码会逐层剥离百分号编码，直到结果不再变化（最多 16 层），适合处理被多次编码的跳转链接与日志。
      编码时：组件模式转义所有保留字符（适合参数值），完整 URL 模式保留 :/?#&amp;= 等结构字符。
    </p>
  </ToolShell>
</template>