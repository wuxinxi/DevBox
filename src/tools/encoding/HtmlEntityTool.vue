<script setup lang="ts">
import { computed } from 'vue'
import ToolShell from '@/components/tool-kit/ToolShell.vue'
import IOPanel from '@/components/tool-kit/IOPanel.vue'
import SegmentedControl from '@/components/tool-kit/SegmentedControl.vue'
import ToggleSwitch from '@/components/tool-kit/ToggleSwitch.vue'
import SwapButton from '@/components/tool-kit/SwapButton.vue'
import { getTool } from '@/core/registry/tools'
import { usePersisted } from '@/core/composables/usePersisted'

const tool = getTool('html-entity')!

const sampleHtml = '<a href="https://example.com">你好 & 世界</a>'

const state = usePersisted('tool:html-entity', {
  mode: 'encode',
  allNonAscii: false,
  input: '',
})

const NAMED: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}

function encodeEntities(text: string, allNonAscii: boolean): string {
  let out = text.replace(/[&<>"']/g, (c) => NAMED[c])
  if (allNonAscii) {
    out = out.replace(/[^\x00-\x7f]/g, (c) => `&#${c.codePointAt(0)};`)
  }
  return out
}

function decodeEntities(text: string): string {
  const el = document.createElement('textarea')
  el.innerHTML = text
  return el.value
}

const result = computed<{ text: string; error: string }>(() => {
  if (!state.input) return { text: '', error: '' }
  try {
    if (state.mode === 'encode') return { text: encodeEntities(state.input, state.allNonAscii), error: '' }
    return { text: decodeEntities(state.input), error: '' }
  } catch {
    return { text: '', error: '转换失败。' }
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
      <ToggleSwitch
        v-model="state.allNonAscii"
        label="同时转义非 ASCII（&#码点;）"
      />
    </div>
    <div class="flex flex-col gap-3 lg:flex-row lg:items-stretch">
      <div class="min-w-0 flex-1">
        <IOPanel
          v-model="state.input"
          label="输入"
          :placeholder="state.mode === 'encode' ? '粘贴 HTML 片段，例如 &lt;a&gt;你好 &amp; 世界&lt;/a&gt;' : '粘贴含实体的文本，例如 &lt;a&gt;你好&amp;世界&lt;/a&gt;'"
          :sample="sampleHtml"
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
      转义 &amp; &lt; &gt; &quot; &#39; 五个危险字符；还原支持全部命名实体与数字实体（&#123; / &#x7B;）。
    </p>
  </ToolShell>
</template>