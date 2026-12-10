<script setup lang="ts">
import { computed } from 'vue'
import ToolShell from '@/components/tool-kit/ToolShell.vue'
import IOPanel from '@/components/tool-kit/IOPanel.vue'
import SegmentedControl from '@/components/tool-kit/SegmentedControl.vue'
import ToggleSwitch from '@/components/tool-kit/ToggleSwitch.vue'
import SwapButton from '@/components/tool-kit/SwapButton.vue'
import { getTool } from '@/core/registry/tools'
import { usePersisted } from '@/core/composables/usePersisted'

const tool = getTool('unicode')!

const state = usePersisted('tool:unicode', {
  mode: 'encode',
  format: 'bmp',
  nonAsciiOnly: true,
  input: '',
})

const hex4 = (n: number) => n.toString(16).padStart(4, '0')

function encodeUnicode(text: string, format: string, nonAsciiOnly: boolean): string {
  let out = ''
  if (format === 'codepoint') {
    for (const ch of text) {
      const cp = ch.codePointAt(0)!
      out += nonAsciiOnly && cp < 128 ? ch : `\\u{${cp.toString(16)}}`
    }
    return out
  }
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    out += nonAsciiOnly && code < 128 ? text[i] : `\\u${hex4(code)}`
  }
  return out
}

function decodeUnicode(text: string): string {
  return text
    .replace(/\\u\{([0-9a-fA-F]{1,6})\}/g, (_, h) => {
      const cp = parseInt(h, 16)
      if (cp > 0x10ffff) throw new Error('bad codepoint')
      return String.fromCodePoint(cp)
    })
    .replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
}

const result = computed<{ text: string; error: string }>(() => {
  if (!state.input) return { text: '', error: '' }
  try {
    if (state.mode === 'encode')
      return { text: encodeUnicode(state.input, state.format, state.nonAsciiOnly), error: '' }
    return { text: decodeUnicode(state.input), error: '' }
  } catch {
    return { text: '', error: '解码失败：存在超出 Unicode 范围（> 10FFFF）的码点。' }
  }
})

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
          { value: 'encode', label: '转义 Escape' },
          { value: 'decode', label: '还原 Unescape' },
        ]"
      />
      <SegmentedControl
        v-model="state.format"
        :options="[
          { value: 'bmp', label: '\\uXXXX' },
          { value: 'codepoint', label: '\\u{...}' },
        ]"
      />
      <ToggleSwitch
        v-model="state.nonAsciiOnly"
        label="仅转义非 ASCII"
      />
    </div>
    <div class="flex flex-col gap-3 lg:flex-row lg:items-stretch">
      <div class="min-w-0 flex-1">
        <IOPanel
          v-model="state.input"
          label="输入"
          :placeholder="state.mode === 'encode' ? '输入文本，例如 你好🌍' : '粘贴转义序列，例如 \\u4f60\\u597d 或 \\u{1f30d}'"
          sample="你好🌍 Hello"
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
      \uXXXX 使用 UTF-16 代理对表示 Emoji；\u{...} 直接表示码点。还原时两种格式可混用。
    </p>
  </ToolShell>
</template>