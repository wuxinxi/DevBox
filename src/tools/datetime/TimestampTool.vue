<script setup lang="ts">
import { computed, ref, onMounted, onBeforeUnmount } from 'vue'
import { Clock, Copy, Check, RefreshCw } from 'lucide-vue-next'
import ToolShell from '@/components/tool-kit/ToolShell.vue'
import SegmentedControl from '@/components/tool-kit/SegmentedControl.vue'
import { getTool } from '@/core/registry/tools'
import { usePersisted } from '@/core/composables/usePersisted'

const tool = getTool('timestamp')!

const state = usePersisted('tool:timestamp', { unit: 'auto' as 'auto' | 's' | 'ms', input: '' })
const now = ref(Date.now())
let timer: number | undefined
onMounted(() => {
  timer = window.setInterval(() => (now.value = Date.now()), 1000)
})
onBeforeUnmount(() => window.clearInterval(timer))

const parsed = computed<{ ms: number | null; error: string }>(() => {
  const raw = state.input.trim()
  if (!raw) return { ms: null, error: '' }
  if (/^-?\d+(\.\d+)?$/.test(raw)) {
    const n = Number(raw)
    if (!Number.isFinite(n)) return { ms: null, error: '数值超出范围。' }
    let ms: number
    if (state.unit === 's') ms = n * 1000
    else if (state.unit === 'ms') ms = n
    else {
      const abs = Math.abs(n)
      if (abs < 1e11) ms = n * 1000
      else if (abs < 1e14) ms = n
      else if (abs < 1e17) ms = n / 1000
      else ms = n / 1e6
    }
    const d = new Date(ms)
    if (isNaN(d.getTime())) return { ms: null, error: '时间戳超出可表示范围。' }
    return { ms, error: '' }
  }
  const d = new Date(raw)
  if (isNaN(d.getTime())) return { ms: null, error: '无法解析该日期字符串，试试 ISO 格式或时间戳数字。' }
  return { ms: d.getTime(), error: '' }
})

const rows = computed(() => {
  if (parsed.value.ms === null) return []
  const ms = parsed.value.ms
  const d = new Date(ms)
  const pad = (n: number, w = 2) => String(n).padStart(w, '0')
  const local = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
  const iso = d.toISOString()
  const utc = d.toUTCString()
  const rel = (() => {
    const diff = ms - now.value
    const abs = Math.abs(diff)
    const fut = diff > 0
    const units: [number, string][] = [[86400000, '天'], [3600000, '小时'], [60000, '分钟'], [1000, '秒']]
    for (const [size, name] of units) {
      if (abs >= size) {
        const v = Math.floor(abs / size)
        return fut ? `${v} ${name}后` : `${v} ${name}前`
      }
    }
    return '刚刚'
  })()
  return [
    { label: '秒（s）', value: String(Math.floor(ms / 1000)) },
    { label: '毫秒（ms）', value: String(ms) },
    { label: 'ISO 8601 / UTC', value: iso },
    { label: '本地时间', value: local },
    { label: 'UTC 字符串', value: utc },
    { label: '相对现在', value: rel },
  ]
})

const copied = ref('')
async function copy(value: string) {
  try {
    await navigator.clipboard.writeText(value)
    copied.value = value
    setTimeout(() => (copied.value = ''), 1200)
  } catch {
    copied.value = ''
  }
}
function useNow() {
  state.input = String(Math.floor(Date.now() / 1000))
  state.unit = 's'
}
</script>

<template>
  <ToolShell :tool="tool">
    <div class="mb-4 flex flex-wrap items-center gap-x-5 gap-y-3">
      <SegmentedControl
        v-model="state.unit"
        :options="[
          { value: 'auto', label: '自动识别' },
          { value: 's', label: '秒' },
          { value: 'ms', label: '毫秒' },
        ]"
      />
      <button
        class="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 text-[0.7813rem] font-medium text-ink-2 transition-all hover:border-blue/40 hover:text-blue"
        @click="useNow"
      >
        <RefreshCw :size="14" />
        填入当前时间
      </button>
      <span class="inline-flex items-center gap-1.5 rounded-full border border-blue/25 bg-blue-soft px-3 py-1 font-mono text-[0.7188rem] font-medium text-blue">
        <Clock :size="13" />
        现在 {{ Math.floor(now / 1000) }}
      </span>
    </div>
    <div class="flex flex-col gap-3">
      <div class="rounded-xl border border-line bg-surface p-4 shadow-card">
        <label class="mb-2 block font-mono text-[0.6875rem] uppercase tracking-widest text-ink-3">输入时间戳或日期字符串</label>
        <input
          v-model="state.input"
          class="w-full rounded-lg border border-line bg-surface-2 px-4 py-3 font-mono text-[0.9375rem] outline-none transition-colors placeholder:text-ink-3 focus:border-blue/50 focus:bg-surface"
          placeholder="例如 1700000000、1700000000000 或 2026-01-01T00:00:00Z"
        />
        <p v-if="parsed.error" class="mt-2 text-[0.7813rem] text-danger">{{ parsed.error }}</p>
      </div>
      <div v-if="rows.length" class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <div
          v-for="r in rows"
          :key="r.label"
          class="group rounded-xl border border-line bg-surface p-4 shadow-card transition-colors hover:border-blue/35"
        >
          <div class="mb-1.5 flex items-center gap-2">
            <span class="font-mono text-[0.6875rem] uppercase tracking-widest text-ink-3">{{ r.label }}</span>
            <button
              class="ml-auto rounded-md p-1 text-ink-3 opacity-0 transition-all hover:bg-surface-2 hover:text-accent-ink group-hover:opacity-100"
              title="复制"
              @click="copy(r.value)"
            >
              <Check v-if="copied === r.value" :size="13" class="text-teal" />
              <Copy v-else :size="13" />
            </button>
          </div>
          <p class="break-all font-mono text-[0.8438rem] font-medium text-ink">{{ r.value }}</p>
        </div>
      </div>
      <div v-else-if="!state.input.trim()" class="rounded-xl border border-dashed border-line-2 py-12 text-center text-[0.8125rem] text-ink-3">
        输入时间戳或日期，实时换算六种表示
      </div>
    </div>
    <p class="mt-3 font-mono text-[0.6875rem] leading-relaxed text-ink-3">
      自动识别按数量级区分秒 / 毫秒 / 微秒 / 纳秒；也接受 ISO 8601 等日期字符串反向转时间戳。相对时间每秒刷新。
    </p>
  </ToolShell>
</template>