<script setup lang="ts">
import { computed } from 'vue'
import LZString from 'lz-string'
import { FileArchive } from 'lucide-vue-next'
import ToolShell from '@/components/tool-kit/ToolShell.vue'
import IOPanel from '@/components/tool-kit/IOPanel.vue'
import SegmentedControl from '@/components/tool-kit/SegmentedControl.vue'
import SwapButton from '@/components/tool-kit/SwapButton.vue'
import { getTool } from '@/core/registry/tools'
import { usePersisted } from '@/core/composables/usePersisted'

const tool = getTool('lzstring')!
const SAMPLE = '{"id":1,"name":"item","tags":["a","b","c"],"active":true},'.repeat(24)

const state = usePersisted('tool:lzstring', {
  mode: 'compress',
  format: 'base64',
  input: SAMPLE,
})

const bytes = (s: string) => new TextEncoder().encode(s).length

const result = computed<{ text: string; error: string; inBytes: number; outBytes: number }>(() => {
  const inBytes = bytes(state.input)
  if (!state.input) return { text: '', error: '', inBytes: 0, outBytes: 0 }
  try {
    if (state.mode === 'compress') {
      const text =
        state.format === 'base64'
          ? LZString.compressToBase64(state.input)
          : state.format === 'utf16'
            ? LZString.compressToUTF16(state.input)
            : LZString.compressToEncodedURIComponent(state.input)
      return { text, error: '', inBytes, outBytes: bytes(text) }
    }
    const text =
      state.format === 'base64'
        ? LZString.decompressFromBase64(state.input)
        : state.format === 'utf16'
          ? LZString.decompressFromUTF16(state.input)
          : LZString.decompressFromEncodedURIComponent(state.input)
    if (text === null || text === '') {
      return { text: '', error: '解压失败：内容不是有效的 LZString 数据，或所选格式不匹配。', inBytes, outBytes: 0 }
    }
    return { text, error: '', inBytes, outBytes: bytes(text) }
  } catch {
    return { text: '', error: '处理失败。', inBytes, outBytes: 0 }
  }
})

const ratio = computed(() => {
  if (state.mode !== 'compress' || !result.value.inBytes) return 0
  return Math.round((result.value.outBytes / result.value.inBytes) * 100)
})

function swap() {
  if (!result.value.text) return
  state.input = result.value.text
  state.mode = state.mode === 'compress' ? 'decompress' : 'compress'
}
</script>

<template>
  <ToolShell :tool="tool">
    <div class="mb-4 flex flex-wrap items-center gap-x-5 gap-y-3">
      <SegmentedControl
        v-model="state.mode"
        :options="[
          { value: 'compress', label: '压缩 Compress' },
          { value: 'decompress', label: '解压 Decompress' },
        ]"
      />
      <SegmentedControl
        v-model="state.format"
        :options="[
          { value: 'base64', label: 'Base64' },
          { value: 'utf16', label: 'UTF-16' },
          { value: 'uri', label: 'URI' },
        ]"
      />
      <Transition name="fade-slide">
        <span
          v-if="state.mode === 'compress' && result.inBytes > 0"
          class="inline-flex items-center gap-1.5 rounded-full border border-teal/25 bg-teal-soft px-3 py-1 font-mono text-[0.7188rem] font-medium text-teal"
        >
          <FileArchive :size="13" />
          {{ result.inBytes }} B → {{ result.outBytes }} B · {{ ratio }}%
        </span>
      </Transition>
    </div>
    <div class="flex flex-col gap-3 lg:flex-row lg:items-stretch">
      <div class="min-w-0 flex-1">
        <IOPanel
          v-model="state.input"
          label="输入"
          :placeholder="state.mode === 'compress' ? '粘贴待压缩文本，重复内容越多压缩率越高…' : '粘贴 LZString 压缩后的字符串…'"
          :sample="SAMPLE"
          tall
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
          tall
        />
      </div>
    </div>
    <p class="mt-3 font-mono text-[0.6875rem] leading-relaxed text-ink-3">
      基于 LZ 的浏览器端压缩，适合 localStorage 缓存与 URL 传参。Base64 通用、UTF-16 更紧凑、URI 可直接放入链接。
    </p>
  </ToolShell>
</template>