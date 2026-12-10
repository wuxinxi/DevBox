<script setup lang="ts">
import { computed } from 'vue'
import { Type, Binary, WholeWord, List, Fingerprint, Pilcrow } from 'lucide-vue-next'
import ToolShell from '@/components/tool-kit/ToolShell.vue'
import IOPanel from '@/components/tool-kit/IOPanel.vue'
import ToggleSwitch from '@/components/tool-kit/ToggleSwitch.vue'
import { getTool } from '@/core/registry/tools'
import { usePersisted } from '@/core/composables/usePersisted'

const tool = getTool('stats')!
const SAMPLE =
  'DevBox 开发者工具箱 🧰\nHello World! Hello DevBox.\n编码解码、字符串、JSON、时间戳、哈希。\nThe quick brown fox jumps over the lazy dog. 1234567890.'

const state = usePersisted('tool:stats', { ignoreWhitespace: true, input: SAMPLE })

const HUES = [
  'var(--accent)',
  'var(--teal)',
  'var(--violet)',
  'var(--blue)',
  'var(--rose)',
  'var(--amber)',
  'var(--success)',
  '#d946ef',
]

function countWords(s: string): number {
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    const seg = new Intl.Segmenter('zh', { granularity: 'word' })
    let n = 0
    for (const part of seg.segment(s)) if (part.isWordLike) n++
    return n
  }
  return (s.match(/[\p{L}\p{N}]+/gu) || []).length
}

const stats = computed(() => {
  const text = state.input
  const cps = [...text]
  const lines = text.length ? text.split(/\r?\n/) : []
  const freq = new Map<string, number>()
  for (const c of cps) {
    if (state.ignoreWhitespace && /\s/.test(c)) continue
    freq.set(c, (freq.get(c) || 0) + 1)
  }
  const top = [...freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8)
  const max = top.length ? top[0][1] : 0
  return {
    chars: cps.length,
    bytes: new TextEncoder().encode(text).length,
    words: countWords(text),
    lines: lines.length,
    nonEmptyLines: lines.filter((l) => l.trim().length).length,
    paragraphs: text.trim() ? text.trim().split(/\n\s*\n/).length : 0,
    unique: freq.size,
    chinese: (text.match(/[\u4e00-\u9fff]/g) || []).length,
    letters: (text.match(/[A-Za-z]/g) || []).length,
    digits: (text.match(/[0-9]/g) || []).length,
    spaces: (text.match(/\s/g) || []).length,
    top: top.map(([ch, n], i) => ({ ch, n, pct: max ? (n / max) * 100 : 0, hue: HUES[i % HUES.length] })),
  }
})

const tiles = computed(() => [
  { label: '字符数', value: stats.value.chars, icon: Type, color: 'var(--accent)', soft: 'var(--accent-soft)' },
  { label: '字节数 (UTF-8)', value: stats.value.bytes, icon: Binary, color: 'var(--teal)', soft: 'var(--teal-soft)' },
  { label: '词数', value: stats.value.words, icon: WholeWord, color: 'var(--violet)', soft: 'var(--violet-soft)' },
  { label: '行数', value: stats.value.lines, icon: List, color: 'var(--blue)', soft: 'var(--blue-soft)' },
  { label: '唯一字符', value: stats.value.unique, icon: Fingerprint, color: 'var(--rose)', soft: 'var(--rose-soft)' },
  { label: '段落数', value: stats.value.paragraphs, icon: Pilcrow, color: 'var(--amber)', soft: 'var(--amber-soft)' },
])

function displayChar(c: string): string {
  if (c === ' ') return '␣'
  if (c === '\n') return '↵'
  if (c === '\t') return '⇥'
  if (c === '\r') return '␍'
  return c
}
</script>

<template>
  <ToolShell :tool="tool">
    <IOPanel
      v-model="state.input"
      label="输入文本"
      placeholder="粘贴任意文本，实时统计字符、词数、行数与字符频率…"
      :sample="SAMPLE"
    />

    <div class="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
      <div
        v-for="(t, i) in tiles"
        :key="t.label"
        class="rise-in rounded-xl border border-line bg-surface p-4 shadow-card transition-all hover:-translate-y-0.5 hover:shadow-lift"
        :style="{ animationDelay: `${i * 40}ms` }"
      >
        <span
          class="mb-3 flex h-8 w-8 items-center justify-center rounded-lg"
          :style="{ background: t.soft, color: t.color }"
        >
          <component :is="t.icon" :size="16" />
        </span>
        <p class="font-display text-2xl font-bold tabular-nums tracking-tight">{{ t.value }}</p>
        <p class="mt-0.5 text-[0.7188rem] text-ink-2">{{ t.label }}</p>
      </div>
    </div>

    <div class="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-5">
      <div class="rounded-xl border border-line bg-surface p-5 shadow-card lg:col-span-2">
        <h3 class="font-display text-[0.875rem] font-bold">构成分析</h3>
        <div class="mt-4 space-y-3">
          <div
            v-for="row in [
              { label: '中文', value: stats.chinese, color: 'var(--accent)' },
              { label: '字母', value: stats.letters, color: 'var(--blue)' },
              { label: '数字', value: stats.digits, color: 'var(--violet)' },
              { label: '空白', value: stats.spaces, color: 'var(--ink-3)' },
            ]"
            :key="row.label"
            class="flex items-center gap-3"
          >
            <span class="w-10 text-[0.7813rem] text-ink-2">{{ row.label }}</span>
            <div class="h-2 flex-1 overflow-hidden rounded-full bg-surface-2">
              <div
                class="h-full rounded-full transition-all duration-500"
                :style="{ width: stats.chars ? (row.value / stats.chars) * 100 + '%' : '0%', background: row.color }"
              />
            </div>
            <span class="w-10 text-right font-mono text-[0.75rem] tabular-nums text-ink">{{ row.value }}</span>
          </div>
        </div>
        <p class="mt-4 border-t border-line pt-3 font-mono text-[0.6875rem] text-ink-3">
          非空行 {{ stats.nonEmptyLines }} / {{ stats.lines }}
        </p>
      </div>

      <div class="rounded-xl border border-line bg-surface p-5 shadow-card lg:col-span-3">
        <div class="flex items-center justify-between">
          <h3 class="font-display text-[0.875rem] font-bold">字符频率 Top 8</h3>
          <ToggleSwitch v-model="state.ignoreWhitespace" label="忽略空白" />
        </div>
        <div v-if="stats.top.length" class="mt-4 space-y-2.5">
          <div v-for="row in stats.top" :key="row.ch" class="flex items-center gap-3">
            <span class="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-surface-2 font-mono text-[0.8125rem]">
              {{ displayChar(row.ch) }}
            </span>
            <div class="h-4 flex-1 overflow-hidden rounded-md bg-surface-2">
              <div
                class="flex h-full items-center justify-end rounded-md pr-1.5 transition-all duration-500"
                :style="{ width: Math.max(row.pct, 6) + '%', background: row.hue }"
              >
                <span class="font-mono text-[0.6875rem] font-semibold text-white/95">{{ row.n }}</span>
              </div>
            </div>
          </div>
        </div>
        <p v-else class="mt-6 text-center text-[0.8125rem] text-ink-3">输入文本后显示字符频率</p>
      </div>
    </div>
  </ToolShell>
</template>