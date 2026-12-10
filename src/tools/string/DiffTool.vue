<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { GitCompare, Plus, Minus, Equal } from 'lucide-vue-next'
import ToolShell from '@/components/tool-kit/ToolShell.vue'
import IOPanel from '@/components/tool-kit/IOPanel.vue'
import ToggleSwitch from '@/components/tool-kit/ToggleSwitch.vue'
import SwapButton from '@/components/tool-kit/SwapButton.vue'
import { getTool } from '@/core/registry/tools'
import { usePersisted } from '@/core/composables/usePersisted'

const tool = getTool('diff')!
const SAMPLE_A = 'function greet(name) {\n  console.log("hello " + name);\n  return true;\n}\nconst a = 1;'
const SAMPLE_B = 'function greet(name, lang) {\n  console.log("hi " + name);\n  return true;\n}\nconst a = 2;\nconst b = 3;'

const state = usePersisted('tool:diff', {
  ignoreWs: false,
  ignoreCase: false,
  onlyChanges: false,
  a: SAMPLE_A,
  b: SAMPLE_B,
})

const debouncedA = ref(state.a)
const debouncedB = ref(state.b)
let debounceTimer: ReturnType<typeof setTimeout> | undefined

watch(
  () => [state.a, state.b] as const,
  ([a, b]) => {
    if (debounceTimer) clearTimeout(debounceTimer)
    debounceTimer = setTimeout(() => {
      debouncedA.value = a
      debouncedB.value = b
    }, 150)
  },
)
onBeforeUnmount(() => {
  if (debounceTimer) clearTimeout(debounceTimer)
})

function norm(s: string): string {
  let t = s
  if (state.ignoreCase) t = t.toLowerCase()
  if (state.ignoreWs) t = t.replace(/\s+/g, ' ').trim()
  return t
}

interface Row { type: 'eq' | 'add' | 'del'; text: string; a: number | null; b: number | null }

const diff = computed<{ rows: Row[]; added: number; removed: number; same: number; truncated: boolean }>(() => {
  const A = debouncedA.value.split('\n')
  const B = debouncedB.value.split('\n')
  const truncated = A.length > 1500 || B.length > 1500
  const a = A.slice(0, 1500)
  const b = B.slice(0, 1500)
  const na = a.map(norm)
  const nb = b.map(norm)
  const n = a.length, m = b.length
  const w = m + 1
  const dp = new Int32Array((n + 1) * w)
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i * w + j] = na[i] === nb[j] ? dp[(i + 1) * w + j + 1] + 1 : Math.max(dp[(i + 1) * w + j], dp[i * w + j + 1])
    }
  }
  const rows: Row[] = []
  let i = 0, j = 0
  let added = 0, removed = 0, same = 0
  while (i < n && j < m) {
    if (na[i] === nb[j]) { rows.push({ type: 'eq', text: a[i], a: i + 1, b: j + 1 }); same++; i++; j++ }
    else if (dp[(i + 1) * w + j] >= dp[i * w + j + 1]) { rows.push({ type: 'del', text: a[i], a: i + 1, b: null }); removed++; i++ }
    else { rows.push({ type: 'add', text: b[j], a: null, b: j + 1 }); added++; j++ }
  }
  while (i < n) { rows.push({ type: 'del', text: a[i], a: i + 1, b: null }); removed++; i++ }
  while (j < m) { rows.push({ type: 'add', text: b[j], a: null, b: j + 1 }); added++; j++ }
  return { rows, added, removed, same, truncated }
})

const visibleRows = computed(() =>
  state.onlyChanges ? diff.value.rows.filter((r) => r.type !== 'eq') : diff.value.rows,
)

function swap() {
  const t = state.a
  state.a = state.b
  state.b = t
}
</script>

<template>
  <ToolShell :tool="tool">
    <div class="mb-4 flex flex-wrap items-center gap-x-5 gap-y-3">
      <ToggleSwitch v-model="state.ignoreWs" label="忽略空白差异" />
      <ToggleSwitch v-model="state.ignoreCase" label="忽略大小写" />
      <ToggleSwitch v-model="state.onlyChanges" label="仅看差异行" />
      <span class="inline-flex items-center gap-1.5 rounded-full border border-teal/25 bg-teal-soft px-3 py-1 font-mono text-[0.7188rem] font-medium text-teal">
        <Plus :size="13" /> {{ diff.added }}
      </span>
      <span class="inline-flex items-center gap-1.5 rounded-full border border-rose/25 bg-rose-soft px-3 py-1 font-mono text-[0.7188rem] font-medium text-rose">
        <Minus :size="13" /> {{ diff.removed }}
      </span>
      <span class="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface-2 px-3 py-1 font-mono text-[0.7188rem] text-ink-3">
        <Equal :size="13" /> {{ diff.same }}
      </span>
    </div>
    <div class="flex flex-col gap-3 lg:flex-row lg:items-stretch">
      <div class="min-w-0 flex-1">
        <IOPanel v-model="state.a" label="原始文本 A" placeholder="粘贴原始版本…" :sample="SAMPLE_A" tall />
      </div>
      <SwapButton @swap="swap" />
      <div class="min-w-0 flex-1">
        <IOPanel v-model="state.b" label="修改文本 B" placeholder="粘贴修改版本…" :sample="SAMPLE_B" tall />
      </div>
    </div>
    <div class="mt-3 overflow-hidden rounded-xl border border-line bg-surface shadow-card">
      <div class="flex items-center gap-2 border-b border-line px-4 py-2.5">
        <GitCompare :size="14" class="text-accent-ink" />
        <span class="font-mono text-[0.6875rem] uppercase tracking-widest text-ink-3">逐行对比（LCS）</span>
        <span v-if="diff.truncated" class="ml-auto font-mono text-[0.6875rem] text-amber">超过 1500 行已截断</span>
      </div>
      <div class="max-h-[34rem] overflow-auto font-mono text-[0.7813rem] leading-relaxed">
        <div
          v-for="(r, i) in visibleRows"
          :key="i"
          class="flex items-start gap-0 border-l-2 px-0 py-0.5"
          :class="{
            'border-teal bg-teal-soft/50 text-teal': r.type === 'add',
            'border-rose bg-rose-soft/50 text-rose': r.type === 'del',
            'border-transparent text-ink-2': r.type === 'eq',
          }"
        >
          <span class="w-12 shrink-0 select-none pr-2 text-right text-[0.6875rem] text-ink-3">{{ r.a ?? '' }}</span>
          <span class="w-12 shrink-0 select-none pr-2 text-right text-[0.6875rem] text-ink-3">{{ r.b ?? '' }}</span>
          <span class="w-5 shrink-0 select-none text-center font-semibold">{{ r.type === 'add' ? '+' : r.type === 'del' ? '-' : '' }}</span>
          <span class="min-w-0 flex-1 whitespace-pre-wrap break-words pr-3">{{ r.text || ' ' }}</span>
        </div>
        <div v-if="!visibleRows.length" class="py-10 text-center text-[0.8125rem] text-ink-3">
          {{ diff.rows.length ? '两侧文本无差异' : '输入两侧文本开始对比' }}
        </div>
      </div>
    </div>
    <p class="mt-3 font-mono text-[0.6875rem] leading-relaxed text-ink-3">
      基于最长公共子序列的逐行 diff：绿色为新增、红色为删除、无色为相同；左侧两列为 A / B 行号。可忽略空白与大小写差异。
    </p>
  </ToolShell>
</template>