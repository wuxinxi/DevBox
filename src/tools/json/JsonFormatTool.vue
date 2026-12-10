<script setup lang="ts">
import { computed } from 'vue'
import { Braces, CheckCircle2 } from 'lucide-vue-next'
import ToolShell from '@/components/tool-kit/ToolShell.vue'
import IOPanel from '@/components/tool-kit/IOPanel.vue'
import SegmentedControl from '@/components/tool-kit/SegmentedControl.vue'
import ToggleSwitch from '@/components/tool-kit/ToggleSwitch.vue'
import { getTool } from '@/core/registry/tools'
import { usePersisted } from '@/core/composables/usePersisted'

const tool = getTool('json-format')!
const SAMPLE = `{
  "name": "DevBox",
  "version": "0.2.0",
  "private": true,
  "tools": [
    { "id": "url", "category": "encoding", "enabled": true },
    { "id": "base64", "category": "encoding", "enabled": true }
  ],
  "meta": { "local": true, "stars": 128, "tags": ["dev", "toolbox"] }
}`

const state = usePersisted('tool:json-format', {
  mode: 'format',
  indent: '2',
  sortKeys: false,
  input: SAMPLE,
})

function sortDeep(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortDeep)
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>
    return Object.keys(obj)
      .sort()
      .reduce<Record<string, unknown>>((acc, k) => {
        acc[k] = sortDeep(obj[k])
        return acc
      }, {})
  }
  return value
}

function measure(value: unknown): { keys: number; depth: number } {
  let keys = 0
  let depth = 0
  const walk = (v: unknown, d: number) => {
    depth = Math.max(depth, d)
    if (Array.isArray(v)) v.forEach((x) => walk(x, d + 1))
    else if (v && typeof v === 'object') {
      const obj = v as Record<string, unknown>
      for (const k of Object.keys(obj)) {
        keys++
        walk(obj[k], d + 1)
      }
    }
  }
  walk(value, 1)
  return { keys, depth }
}

const parsed = computed<{ ok: boolean; value?: unknown; error: string }>(() => {
  if (!state.input.trim()) return { ok: false, error: '' }
  try {
    return { ok: true, value: JSON.parse(state.input), error: '' }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    const posMatch = msg.match(/position (\d+)/)
    let detail = msg
    if (posMatch) {
      const pos = Number(posMatch[1])
      const upto = state.input.slice(0, pos)
      const line = upto.split('\n').length
      const col = pos - upto.lastIndexOf('\n')
      detail = `${msg}（第 ${line} 行，第 ${col} 列）`
    }
    return { ok: false, error: detail }
  }
})

const result = computed(() => {
  if (!parsed.value.ok) return { text: '', keys: 0, depth: 0 }
  const value = state.sortKeys ? sortDeep(parsed.value.value) : parsed.value.value
  const indent = state.indent === 'tab' ? '\t' : Number(state.indent)
  const text = state.mode === 'format' ? JSON.stringify(value, null, indent) : JSON.stringify(value)
  const { keys, depth } = measure(value)
  return { text: text ?? '', keys, depth }
})
</script>

<template>
  <ToolShell :tool="tool">
    <div class="mb-4 flex flex-wrap items-center gap-x-5 gap-y-3">
      <SegmentedControl
        v-model="state.mode"
        :options="[
          { value: 'format', label: '格式化' },
          { value: 'minify', label: '压缩' },
        ]"
      />
      <SegmentedControl
        v-model="state.indent"
        :disabled="state.mode === 'minify'"
        :options="[
          { value: '2', label: '2 空格' },
          { value: '4', label: '4 空格' },
          { value: 'tab', label: 'Tab' },
        ]"
      />
      <ToggleSwitch v-model="state.sortKeys" label="按键名排序" />
      <Transition name="fade-slide">
        <span
          v-if="parsed.ok"
          class="inline-flex items-center gap-1.5 rounded-full border border-success/30 bg-teal-soft px-3 py-1 font-mono text-[0.7188rem] font-medium text-teal"
        >
          <CheckCircle2 :size="13" />
          有效 JSON · {{ result.keys }} 键 · {{ result.depth }} 层
        </span>
      </Transition>
    </div>
    <div class="flex flex-col gap-3 lg:flex-row lg:items-stretch">
      <div class="min-w-0 flex-1">
        <IOPanel
          v-model="state.input"
          label="输入 JSON"
          lang="json"
          lint
          line-numbers
          fold
          tall
          placeholder="粘贴 JSON，实时校验并标记错误位置…"
          :sample="SAMPLE"
          :error="parsed.error"
        />
      </div>
      <div class="min-w-0 flex-1">
        <IOPanel
          :model-value="result.text"
          label="输出"
          lang="json"
          line-numbers
          fold
          readonly
          accent
          tall
          placeholder="格式化 / 压缩结果实时生成…"
        />
      </div>
    </div>
    <p class="mt-3 flex items-center gap-1.5 font-mono text-[0.6875rem] leading-relaxed text-ink-3">
      <Braces :size="13" />
      输入区带语法高亮、折叠与内联错误波浪线；压缩模式去除全部空白，适合传输与存储。
    </p>
  </ToolShell>
</template>