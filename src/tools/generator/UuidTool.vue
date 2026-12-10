<script setup lang="ts">
import { ref, watch } from 'vue'
import { Wand2, Copy, Check, RefreshCw } from 'lucide-vue-next'
import ToolShell from '@/components/tool-kit/ToolShell.vue'
import SegmentedControl from '@/components/tool-kit/SegmentedControl.vue'
import ToggleSwitch from '@/components/tool-kit/ToggleSwitch.vue'
import { getTool } from '@/core/registry/tools'
import { usePersisted } from '@/core/composables/usePersisted'

const tool = getTool('uuid')!

const state = usePersisted('tool:uuid', {
  version: 'v4' as 'v4' | 'v7',
  count: 5,
  upper: false,
  hyphens: true,
})

const list = ref<string[]>([])
const copied = ref(-1)
const copiedAll = ref(false)

function randBytes(n: number): Uint8Array {
  const b = new Uint8Array(n)
  crypto.getRandomValues(b)
  return b
}
function hex(b: Uint8Array): string {
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
}
function uuidV4(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const b = randBytes(16)
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = hex(b)
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}
function uuidV7(): string {
  const ms = Date.now()
  const b = randBytes(16)
  const ts = ms.toString(16).padStart(12, '0')
  b[0] = parseInt(ts.slice(0, 2), 16)
  b[1] = parseInt(ts.slice(2, 4), 16)
  b[2] = parseInt(ts.slice(4, 6), 16)
  b[3] = parseInt(ts.slice(6, 8), 16)
  b[4] = parseInt(ts.slice(8, 10), 16)
  b[5] = parseInt(ts.slice(10, 12), 16)
  b[6] = (b[6] & 0x0f) | 0x70
  b[8] = (b[8] & 0x3f) | 0x80
  const h = hex(b)
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

function format(u: string): string {
  let s = state.hyphens ? u : u.replace(/-/g, '')
  if (state.upper) s = s.toUpperCase()
  return s
}

function generate() {
  const n = Math.min(100, Math.max(1, state.count))
  list.value = Array.from({ length: n }, () => (state.version === 'v7' ? uuidV7() : uuidV4()))
}
watch(() => [state.version, state.count], generate, { immediate: true })

async function copyOne(i: number) {
  try {
    await navigator.clipboard.writeText(format(list.value[i]))
    copied.value = i
    setTimeout(() => (copied.value = -1), 1200)
  } catch { copied.value = -1 }
}
async function copyAll() {
  try {
    await navigator.clipboard.writeText(list.value.map(format).join('\n'))
    copiedAll.value = true
    setTimeout(() => (copiedAll.value = false), 1200)
  } catch { copiedAll.value = false }
}
</script>

<template>
  <ToolShell :tool="tool">
    <div class="mb-4 flex flex-wrap items-center gap-x-5 gap-y-3">
      <SegmentedControl
        v-model="state.version"
        :options="[
          { value: 'v4', label: 'v4 随机' },
          { value: 'v7', label: 'v7 时间有序' },
        ]"
      />
      <label class="flex items-center gap-2 text-[0.8125rem] text-ink-2">
        数量
        <input
          v-model.number="state.count"
          type="number"
          min="1"
          max="100"
          class="w-20 rounded-lg border border-line bg-surface px-3 py-1.5 font-mono text-[0.8125rem] outline-none focus:border-amber/50"
        />
      </label>
      <ToggleSwitch v-model="state.upper" label="大写" />
      <ToggleSwitch v-model="state.hyphens" label="保留连字符" />
      <button
        class="inline-flex items-center gap-1.5 rounded-lg bg-accent-fill px-3.5 py-1.5 text-[0.7813rem] font-semibold text-white shadow-card transition-all hover:brightness-110 active:scale-95"
        @click="generate"
      >
        <RefreshCw :size="14" />
        重新生成
      </button>
      <button
        class="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 text-[0.7813rem] font-medium text-ink-2 transition-all hover:border-amber/40 hover:text-amber disabled:opacity-40"
        :disabled="!list.length"
        @click="copyAll"
      >
        <Check v-if="copiedAll" :size="14" class="text-teal" />
        <Copy v-else :size="14" />
        复制全部
      </button>
    </div>
    <div class="rounded-xl border border-line bg-surface p-3 shadow-card">
      <div class="mb-2 flex items-center gap-2 px-1">
        <Wand2 :size="14" class="text-amber" />
        <span class="font-mono text-[0.6875rem] uppercase tracking-widest text-ink-3">{{ list.length }} 个 UUID · {{ state.version }}</span>
      </div>
      <ul class="max-h-[26rem] space-y-1 overflow-y-auto pr-1">
        <li
          v-for="(u, i) in list"
          :key="i"
          class="group flex items-center gap-3 rounded-lg border border-transparent bg-surface-2/60 px-3 py-2 transition-colors hover:border-amber/30 hover:bg-amber-soft/40"
        >
          <span class="w-7 shrink-0 font-mono text-[0.6875rem] text-ink-3">{{ String(i + 1).padStart(2, '0') }}</span>
          <span class="min-w-0 flex-1 truncate font-mono text-[0.8125rem] text-ink">{{ format(u) }}</span>
          <button
            class="rounded-md p-1.5 text-ink-3 opacity-0 transition-all hover:bg-surface hover:text-accent-ink group-hover:opacity-100"
            title="复制"
            @click="copyOne(i)"
          >
            <Check v-if="copied === i" :size="14" class="text-teal" />
            <Copy v-else :size="14" />
          </button>
        </li>
      </ul>
    </div>
    <p class="mt-3 font-mono text-[0.6875rem] leading-relaxed text-ink-3">
      使用 crypto.getRandomValues / randomUUID 的密码学安全随机源。v7 前 48 位为毫秒时间戳，按生成时间单调有序，适合数据库主键。
    </p>
  </ToolShell>
</template>