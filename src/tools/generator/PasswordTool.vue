<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { KeyRound, Copy, Check, RefreshCw, ShieldCheck } from 'lucide-vue-next'
import ToolShell from '@/components/tool-kit/ToolShell.vue'
import ToggleSwitch from '@/components/tool-kit/ToggleSwitch.vue'
import { getTool } from '@/core/registry/tools'
import { usePersisted } from '@/core/composables/usePersisted'

const tool = getTool('password')!

const SETS = {
  lower: 'abcdefghijklmnopqrstuvwxyz',
  upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  digits: '0123456789',
  symbols: '!@#$%^&*()-_=+[]{};:,.<>?/~',
}
const AMBIGUOUS = '0O1lI|`\'"{}[]()/\\'

const state = usePersisted('tool:password', {
  length: 16,
  count: 5,
  lower: true,
  upper: true,
  digits: true,
  symbols: true,
  noAmbiguous: false,
})

const pool = computed(() => {
  let s = ''
  if (state.lower) s += SETS.lower
  if (state.upper) s += SETS.upper
  if (state.digits) s += SETS.digits
  if (state.symbols) s += SETS.symbols
  if (state.noAmbiguous) s = [...s].filter((c) => !AMBIGUOUS.includes(c)).join('')
  return s
})

const entropy = computed(() => (pool.value.length ? Math.round(state.length * Math.log2(pool.value.length)) : 0))
const strength = computed(() => {
  const e = entropy.value
  if (!pool.value.length) return { label: '无可用字符', color: 'var(--danger)', pct: 0 }
  if (e < 40) return { label: '弱', color: 'var(--danger)', pct: 25 }
  if (e < 60) return { label: '中', color: 'var(--amber)', pct: 50 }
  if (e < 80) return { label: '强', color: 'var(--teal)', pct: 75 }
  return { label: '极强', color: 'var(--blue)', pct: 100 }
})

const list = ref<string[]>([])
const copied = ref(-1)
const copiedAll = ref(false)

function randInt(max: number): number {
  const limit = Math.floor(4294967296 / max) * max
  const buf = new Uint32Array(1)
  let v: number
  do {
    crypto.getRandomValues(buf)
    v = buf[0]
  } while (v >= limit)
  return v % max
}

function generate() {
  const p = pool.value
  if (!p.length) { list.value = []; return }
  const n = Math.min(50, Math.max(1, state.count))
  const len = Math.min(128, Math.max(4, state.length))
  list.value = Array.from({ length: n }, () => Array.from({ length: len }, () => p[randInt(p.length)]).join(''))
}
watch(() => [state.length, state.count, state.lower, state.upper, state.digits, state.symbols, state.noAmbiguous], generate, { immediate: true })

async function copyOne(i: number) {
  try { await navigator.clipboard.writeText(list.value[i]); copied.value = i; setTimeout(() => (copied.value = -1), 1200) } catch { copied.value = -1 }
}
async function copyAll() {
  try { await navigator.clipboard.writeText(list.value.join('\n')); copiedAll.value = true; setTimeout(() => (copiedAll.value = false), 1200) } catch { copiedAll.value = false }
}
</script>

<template>
  <ToolShell :tool="tool">
    <div class="mb-4 grid grid-cols-1 gap-4 rounded-xl border border-line bg-surface p-4 shadow-card lg:grid-cols-[1fr_auto]">
      <div>
        <div class="mb-3 flex flex-wrap items-center gap-x-5 gap-y-3">
          <label class="flex items-center gap-3 text-[0.8125rem] text-ink-2">
            长度
            <input v-model.number="state.length" type="range" min="4" max="64" class="w-40 accent-[var(--accent)]" />
            <span class="w-8 rounded-md bg-surface-2 text-center font-mono text-[0.7813rem] font-semibold text-accent-ink">{{ state.length }}</span>
          </label>
          <label class="flex items-center gap-2 text-[0.8125rem] text-ink-2">
            数量
            <input v-model.number="state.count" type="number" min="1" max="50" class="w-16 rounded-lg border border-line bg-surface px-2 py-1 font-mono text-[0.7813rem] outline-none focus:border-amber/50" />
          </label>
        </div>
        <div class="flex flex-wrap items-center gap-x-5 gap-y-2">
          <ToggleSwitch v-model="state.lower" label="小写 a-z" />
          <ToggleSwitch v-model="state.upper" label="大写 A-Z" />
          <ToggleSwitch v-model="state.digits" label="数字 0-9" />
          <ToggleSwitch v-model="state.symbols" label="符号 !@#" />
          <ToggleSwitch v-model="state.noAmbiguous" label="排除易混淆字符" />
        </div>
      </div>
      <div class="flex min-w-52 flex-col justify-center gap-2 lg:border-l lg:border-line lg:pl-5">
        <div class="flex items-center gap-2">
          <ShieldCheck :size="15" :style="{ color: strength.color }" />
          <span class="font-display text-[0.8125rem] font-semibold" :style="{ color: strength.color }">{{ strength.label }}</span>
          <span class="ml-auto font-mono text-[0.7188rem] text-ink-3">{{ entropy }} bit</span>
        </div>
        <div class="h-1.5 overflow-hidden rounded-full bg-surface-2">
          <div class="h-full rounded-full transition-all duration-300" :style="{ width: strength.pct + '%', background: strength.color }" />
        </div>
        <p class="font-mono text-[0.6875rem] text-ink-3">字符池 {{ pool.length }} 个</p>
      </div>
    </div>
    <div class="mb-3 flex flex-wrap items-center gap-3">
      <button
        class="inline-flex items-center gap-1.5 rounded-lg bg-accent-fill px-3.5 py-1.5 text-[0.7813rem] font-semibold text-white shadow-card transition-all hover:brightness-110 active:scale-95"
        @click="generate"
      >
        <RefreshCw :size="14" /> 重新生成
      </button>
      <button
        class="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 text-[0.7813rem] font-medium text-ink-2 transition-all hover:border-amber/40 hover:text-amber disabled:opacity-40"
        :disabled="!list.length"
        @click="copyAll"
      >
        <Check v-if="copiedAll" :size="14" class="text-teal" />
        <Copy v-else :size="14" /> 复制全部
      </button>
      <span class="inline-flex items-center gap-1.5 rounded-full border border-amber/25 bg-amber-soft px-3 py-1 font-mono text-[0.7188rem] font-medium text-amber">
        <KeyRound :size="13" /> 密码学安全随机
      </span>
    </div>
    <div class="rounded-xl border border-line bg-surface p-3 shadow-card">
      <ul class="max-h-[24rem] space-y-1 overflow-y-auto pr-1">
        <li
          v-for="(p, i) in list"
          :key="i"
          class="group flex items-center gap-3 rounded-lg bg-surface-2/60 px-3 py-2 transition-colors hover:bg-amber-soft/40"
        >
          <span class="w-7 shrink-0 font-mono text-[0.6875rem] text-ink-3">{{ String(i + 1).padStart(2, '0') }}</span>
          <span class="min-w-0 flex-1 truncate font-mono text-[0.8438rem] tracking-wide text-ink">{{ p }}</span>
          <button class="rounded-md p-1.5 text-ink-3 opacity-0 transition-all hover:bg-surface hover:text-accent-ink group-hover:opacity-100" title="复制" @click="copyOne(i)">
            <Check v-if="copied === i" :size="14" class="text-teal" />
            <Copy v-else :size="14" />
          </button>
        </li>
        <li v-if="!list.length" class="py-8 text-center text-[0.8125rem] text-ink-3">请至少开启一类字符</li>
      </ul>
    </div>
    <p class="mt-3 font-mono text-[0.6875rem] leading-relaxed text-ink-3">
      拒绝采样消除模偏差，熵 = 长度 × log2(字符池)。建议 ≥ 60 bit 用于账户密码，≥ 80 bit 用于密钥与令牌。
    </p>
  </ToolShell>
</template>