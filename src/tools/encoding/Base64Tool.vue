<script setup lang="ts">
import { computed } from 'vue'
import ToolShell from '@/components/tool-kit/ToolShell.vue'
import IOPanel from '@/components/tool-kit/IOPanel.vue'
import SegmentedControl from '@/components/tool-kit/SegmentedControl.vue'
import ToggleSwitch from '@/components/tool-kit/ToggleSwitch.vue'
import SwapButton from '@/components/tool-kit/SwapButton.vue'
import { getTool } from '@/core/registry/tools'
import { usePersisted } from '@/core/composables/usePersisted'

const tool = getTool('base64')!

const state = usePersisted('tool:base64', {
  mode: 'encode',
  urlSafe: false,
  input: '',
})

function encodeBase64(text: string, urlSafe: boolean): string {
  const bytes = new TextEncoder().encode(text)
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  let out = btoa(bin)
  if (urlSafe) out = out.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  return out
}

function decodeBase64(text: string): string {
  let src = text.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/')
  while (src.length % 4 !== 0) src += '='
  const bin = atob(src)
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0))
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
}

const result = computed<{ text: string; error: string }>(() => {
  if (!state.input) return { text: '', error: '' }
  try {
    if (state.mode === 'encode') return { text: encodeBase64(state.input, state.urlSafe), error: '' }
    return { text: decodeBase64(state.input), error: '' }
  } catch {
    return {
      text: '',
      error:
        state.mode === 'decode'
          ? '解码失败：不是合法的 Base64 内容，或解码结果不是有效的 UTF-8 文本（可能是二进制数据）。'
          : '编码失败。',
    }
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
          { value: 'encode', label: '编码 Encode' },
          { value: 'decode', label: '解码 Decode' },
        ]"
      />
      <ToggleSwitch
        v-model="state.urlSafe"
        label="URL-safe（-_ 替换 +/，去掉 =）"
      />
    </div>
    <div class="flex flex-col gap-3 lg:flex-row lg:items-stretch">
      <div class="min-w-0 flex-1">
        <IOPanel
          v-model="state.input"
          label="输入"
          :placeholder="state.mode === 'encode' ? '输入任意文本，支持中文与 Emoji…' : '粘贴 Base64 字符串，例如 5L2g5aW9IPCfjI0='"
          sample="你好，DevBox 🧰 — Hello, World!"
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
      按 UTF-8 字节编码，兼容中文与 Emoji；解码自动识别标准与 URL-safe 变体、自动补齐 =。
    </p>
  </ToolShell>
</template>