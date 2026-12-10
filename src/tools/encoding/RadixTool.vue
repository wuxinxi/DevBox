<script setup lang="ts">
import { computed, ref } from 'vue'
import { Check, Copy, Calculator, RotateCcw } from 'lucide-vue-next'
import ToolShell from '@/components/tool-kit/ToolShell.vue'
import IOPanel from '@/components/tool-kit/IOPanel.vue'
import SegmentedControl from '@/components/tool-kit/SegmentedControl.vue'
import { parseValue, toBaseDigits, fracToBase, digitValue } from '@/core/convert/radix'
import { getTool } from '@/core/registry/tools'
import { usePersisted } from '@/core/composables/usePersisted'
import { useCopy } from '@/core/composables/useCopy'

const tool = getTool('radix')!
const { copy } = useCopy()

const state = usePersisted('tool:radix', {
  input: '3.141592653589793',
  base: 10,
  upper: false,
  group: true,
  precision: 12,
  customOut: null as number | null,
  stepBase: 2,
  stepMethod: 'divide',
})

const ALL_BASES = Array.from({ length: 35 }, (_, i) => i + 2)
const QUICK_BASES = [2, 8, 10, 16]
const PRECISIONS = [8, 12, 16, 24]
const OUT_BASES = [2, 8, 10, 16, 32, 36]
const OUT_LABELS: Record<number, string> = {
  2: 'BIN · 2',
  8: 'OCT · 8',
  10: 'DEC · 10',
  16: 'HEX · 16',
  32: 'BASE 32',
  36: 'BASE 36',
}

const lastCopied = ref<string | null>(null)
const replayTick = ref(0)

const animKey = computed(
  () => `${state.input}|${state.stepBase}|${state.stepMethod}|${state.precision}|${replayTick.value}`,
)

function delay(i: number, step = 45, cap = 720): number {
  return Math.min(i * step, cap)
}

const parsed = computed<{ v: ReturnType<typeof parseValue> | null; error: string }>(() => {
  try {
    return { v: parseValue(state.input, state.base), error: '' }
  } catch (e) {
    return { v: null, error: (e as Error).message }
  }
})

function chunkRight(s: string, size: number, sep: string): string {
  if (s.length <= size) return s
  const parts: string[] = []
  let i = s.length
  for (; i > size; i -= size) parts.unshift(s.slice(i - size, i))
  parts.unshift(s.slice(0, i))
  return parts.join(sep)
}

function chunkLeft(s: string, size: number, sep: string): string {
  if (s.length <= size) return s
  const parts: string[] = []
  for (let i = 0; i < s.length; i += size) parts.push(s.slice(i, i + size))
  return parts.join(sep)
}

function convert(base: number): string {
  const p = parsed.value
  if (!p.v) return ''
  const { negative, int, frac } = p.v
  const intStr = toBaseDigits(int, base)
  const { digits: fracStr } = fracToBase(frac, state.base, base, state.precision)
  let grouped = intStr
  if (state.group) {
    if (base === 2 || base === 16) grouped = chunkLeft(intStr, 4, ' ')
    else if (base === 10) grouped = chunkRight(intStr, 3, '_')
    else if (base === 8) grouped = chunkLeft(intStr, 3, ' ')
  }
  let out = grouped + (fracStr ? '.' + fracStr : '')
  if (state.upper && base >= 11) out = out.toUpperCase()
  if (negative && (int !== 0n || fracStr)) out = '-' + out
  return out
}

const cards = computed(() => {
  const bases = [...OUT_BASES]
  if (state.customOut && !bases.includes(state.customOut)) bases.push(state.customOut)
  return bases.map((b) => ({ base: b, label: OUT_LABELS[b] ?? `BASE ${b}`, value: convert(b) }))
})

const truncated = computed(() => {
  const p = parsed.value
  if (!p.v || !p.v.frac) return false
  return OUT_BASES.some((b) => !fracToBase(p.v!.frac, state.base, b, state.precision).exact)
})

const bitInfo = computed(() => {
  const p = parsed.value
  if (!p.v || p.v.frac) return ''
  const bits = p.v.int === 0n ? 1 : p.v.int.toString(2).length
  return `${bits} bit · ${Math.ceil(bits / 8)} 字节`
})

function fmtSrc(v: bigint): string {
  const s = toBaseDigits(v, state.base)
  return state.upper && state.base >= 11 ? s.toUpperCase() : s
}

function fmtTarget(v: bigint): string {
  const s = toBaseDigits(v, state.stepBase)
  return state.upper && state.stepBase >= 11 ? s.toUpperCase() : s
}

function decOf(num: bigint, den: bigint): string {
  const ip = num / den
  let r = num % den
  if (r === 0n) return ip.toString()
  let frac = ''
  for (let i = 0; i < 12 && r !== 0n; i++) {
    r *= 10n
    frac += String(Number(r / den))
    r %= den
  }
  return `${ip}.${frac}`
}

const divSteps = computed(() => {
  const p = parsed.value
  if (!p.v || state.stepBase === state.base || state.stepBase === 10) {
    return { rows: [] as { n: string; d: string; q: string; r: string }[], capped: false, readUp: '' }
  }
  const B = BigInt(state.stepBase)
  const divisor = fmtSrc(B)
  const rows: { n: string; d: string; q: string; r: string }[] = []
  let n = p.v.int
  let capped = false
  while (n > 0n) {
    if (rows.length >= 100) {
      capped = true
      break
    }
    const q = n / B
    rows.push({ n: fmtSrc(n), d: divisor, q: fmtSrc(q), r: fmtTarget(n % B) })
    n = q
  }
  return { rows, capped, readUp: [...rows].reverse().map((r) => r.r).join(' ') }
})

const powers = computed(() => {
  const p = parsed.value
  if (!p.v || state.stepBase === state.base || state.stepBase === 10) return []
  const s = toBaseDigits(p.v.int, state.stepBase)
  const k = s.length - 1
  return [...s].map((d, i) => ({
    digit: d,
    exp: k - i,
    weight: BigInt(state.stepBase) ** BigInt(k - i),
    used: d !== '0',
  }))
})

const powersShown = computed(() => powers.value.slice(0, 40))
const powersEquation = computed(() => {
  const p = parsed.value
  if (!p.v) return ''
  const used = powers.value.filter((t) => t.used).map((t) => t.weight.toString())
  return used.length ? `${p.v.int} = ${used.join(' + ')}` : `${p.v.int} = 0`
})
const powersDigits = computed(() => {
  const p = parsed.value
  if (!p.v) return ''
  return state.upper && state.stepBase >= 11
    ? toBaseDigits(p.v.int, state.stepBase).toUpperCase()
    : toBaseDigits(p.v.int, state.stepBase)
})

const mulSteps = computed(() => {
  const p = parsed.value
  if (!p.v || !p.v.frac || state.stepBase === state.base || state.stepBase === 10) {
    return { rows: [] as { before: string; after: string; d: string; rest: string }[], capped: false, readDown: '' }
  }
  let n = 0n
  for (const ch of p.v.frac) n = n * BigInt(state.base) + BigInt(digitValue(ch))
  const den = BigInt(state.base) ** BigInt(p.v.frac.length)
  const B = BigInt(state.stepBase)
  const rows: { before: string; after: string; d: string; rest: string }[] = []
  let capped = false
  for (let i = 0; i < state.precision; i++) {
    if (rows.length >= 24) {
      capped = true
      break
    }
    const before = n
    n *= B
    const d = n / den
    rows.push({ before: decOf(before, den), after: decOf(n, den), d: fmtTarget(d), rest: decOf(n % den, den) })
    n %= den
    if (n === 0n) break
  }
  return { rows, capped, readDown: rows.map((r) => r.d).join('') }
})

const expand = computed(() => {
  const p = parsed.value
  if (!p.v || state.stepBase !== 10 || state.stepBase === state.base) return null
  const up = state.upper && state.base >= 11
  const s = toBaseDigits(p.v.int, state.base)
  const intTerms = [...s].map((d, i) => ({ digit: up ? d.toUpperCase() : d, exp: s.length - 1 - i }))
  const fracAll = [...p.v.frac]
  const fracTerms = fracAll.slice(0, 12).map((d, i) => ({ digit: up ? d.toUpperCase() : d, exp: i + 1 }))
  const fracDec = p.v.frac ? fracToBase(p.v.frac, state.base, 10, 16) : null
  return {
    intTerms,
    intDecimal: p.v.int.toString(),
    fracTerms,
    fracCapped: fracAll.length > 12,
    fracDec: fracDec ? `0.${fracDec.digits}${fracDec.exact ? '' : '…'}` : '',
  }
})

function pickCard(base: number, value: string) {
  copy(value)
  lastCopied.value = String(base)
  setTimeout(() => {
    if (lastCopied.value === String(base)) lastCopied.value = null
  }, 1200)
}

function setCustomOut(e: Event) {
  const v = (e.target as HTMLSelectElement).value
  state.customOut = v === '' ? null : Number(v)
}
</script>

<template>
  <ToolShell :tool="tool">
    <div class="mb-4 flex flex-wrap items-center gap-x-5 gap-y-3">
      <div class="flex items-center gap-2">
        <span class="text-[0.7813rem] font-medium text-ink-2">输入进制</span>
        <div class="flex gap-1">
          <button
            v-for="b in QUICK_BASES"
            :key="b"
            class="rounded-lg border px-2.5 py-1 font-mono text-[0.7813rem] font-medium transition-all"
            :class="
              state.base === b
                ? 'border-accent/50 bg-accent-soft text-accent-ink'
                : 'border-line bg-surface text-ink-2 hover:border-line-2 hover:text-ink'
            "
            @click="state.base = b"
          >
            {{ b }}
          </button>
        </div>
        <select
          class="rounded-lg border border-line bg-surface px-2 py-1.5 text-[0.7813rem] text-ink-2 outline-none transition-colors hover:text-ink"
          :value="state.base"
          @change="state.base = Number(($event.target as HTMLSelectElement).value)"
        >
          <option v-for="b in ALL_BASES" :key="b" :value="b">{{ b }} 进制</option>
        </select>
      </div>
      <div class="flex items-center gap-2">
        <span class="text-[0.7813rem] font-medium text-ink-2">小数精度</span>
        <select
          class="rounded-lg border border-line bg-surface px-2 py-1.5 text-[0.7813rem] text-ink-2 outline-none transition-colors hover:text-ink"
          :value="state.precision"
          @change="state.precision = Number(($event.target as HTMLSelectElement).value)"
        >
          <option v-for="p in PRECISIONS" :key="p" :value="p">{{ p }} 位</option>
        </select>
      </div>
      <label class="flex items-center gap-1.5 text-[0.7813rem] text-ink-2">
        <input v-model="state.upper" type="checkbox" class="accent-(--accent)" />
        字母大写
      </label>
      <label class="flex items-center gap-1.5 text-[0.7813rem] text-ink-2">
        <input v-model="state.group" type="checkbox" class="accent-(--accent)" />
        分组显示
      </label>
      <div class="flex items-center gap-2">
        <span class="text-[0.7813rem] font-medium text-ink-2">更多输出</span>
        <select
          class="rounded-lg border border-line bg-surface px-2 py-1.5 text-[0.7813rem] text-ink-2 outline-none transition-colors hover:text-ink"
          :value="state.customOut ?? ''"
          @change="setCustomOut"
        >
          <option value="">不追加</option>
          <option v-for="b in ALL_BASES" :key="b" :value="b">{{ b }} 进制</option>
        </select>
      </div>
    </div>

    <IOPanel
      v-model="state.input"
      label="输入数值"
      placeholder="输入数值，如 255、0x1A、1101.101、-42.5，支持下划线分隔"
      sample="3.141592653589793"
    />

    <div v-if="parsed.error" class="mt-3 rounded-xl border border-danger/40 bg-danger-soft px-4 py-2.5 text-[0.7813rem] leading-relaxed text-danger">
      {{ parsed.error }}
    </div>

    <template v-else>
      <div class="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <button
          v-for="card in cards"
          :key="card.base"
          class="group rounded-xl border border-line bg-surface p-3.5 text-left shadow-card transition-all hover:-translate-y-0.5 hover:border-accent/40 hover:shadow-lift"
          @click="pickCard(card.base, card.value)"
        >
          <div class="flex items-center justify-between">
            <span class="font-mono text-[0.6875rem] font-medium uppercase tracking-widest text-ink-3">{{ card.label }}</span>
            <span
              class="text-success transition-opacity"
              :class="lastCopied === String(card.base) ? 'opacity-100' : 'opacity-0'"
            >
              <Check :size="14" />
            </span>
            <Copy :size="13" class="text-ink-3 opacity-0 transition-opacity group-hover:opacity-100" />
          </div>
          <p class="mt-2 min-h-[1.5em] break-all font-mono text-[0.8438rem] leading-relaxed text-ink">
            {{ card.value || '—' }}
          </p>
        </button>
      </div>

      <p v-if="bitInfo || truncated" class="mt-3 font-mono text-[0.6875rem] text-ink-3">
        {{ [bitInfo, truncated ? `小数按 ${state.precision} 位精度展开（循环小数无法精确表示）` : ''].filter(Boolean).join(' · ') }}
      </p>

      <section class="mt-4 overflow-hidden rounded-xl border border-line bg-surface shadow-card">
        <div class="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line px-4 py-2.5">
          <h3 class="flex items-center gap-1.5 font-display text-[0.8125rem] font-semibold tracking-tight">
            <Calculator :size="15" class="text-accent-ink" />
            换算过程
          </h3>
          <div class="ml-auto flex items-center gap-2">
            <button
              class="rounded-md p-1.5 text-ink-3 transition-colors hover:bg-surface-2 hover:text-ink"
              title="重播动画"
              @click="replayTick++"
            >
              <RotateCcw :size="14" />
            </button>
            <span class="text-[0.7188rem] text-ink-3">目标进制</span>
            <div class="flex gap-1">
              <button
                v-for="b in OUT_BASES"
                :key="b"
                class="rounded-lg border px-2.5 py-1 font-mono text-[0.75rem] font-medium transition-all"
                :class="
                  state.stepBase === b
                    ? 'border-accent/50 bg-accent-soft text-accent-ink'
                    : 'border-line bg-surface text-ink-2 hover:border-line-2 hover:text-ink'
                "
                @click="state.stepBase = b"
              >
                {{ b }}
              </button>
            </div>
          </div>
        </div>

        <div :key="animKey" class="px-4 py-3.5">
          <p v-if="state.stepBase === state.base" class="text-[0.7813rem] text-ink-2">
            目标进制与输入进制相同，无需换算。
          </p>

          <template v-else>
            <p
              v-if="parsed.v?.negative"
              class="mb-3 rounded-lg bg-amber-soft px-3 py-1.5 text-[0.7188rem] leading-relaxed text-amber"
            >
              输入为负数：以下过程按绝对值演示，最终结果取负。
            </p>

            <template v-if="state.stepBase === 10 && expand">
              <div>
                <p class="mb-1.5 text-[0.7188rem] font-medium text-ink-3">整数部分 · 按权展开</p>
                <p class="font-mono text-[0.7813rem] leading-loose">
                  <template v-for="(t, i) in expand.intTerms" :key="i">
                    <span
                      class="fade-in inline-flex items-baseline"
                      :style="{ animationDelay: `${delay(i, 40, 600)}ms` }"
                    >
                      <span :class="t.digit === '0' ? 'text-ink-3' : 'text-ink'">{{ t.digit }}</span>
                      <span class="text-ink-2"> × {{ state.base }}<sup class="text-[0.6875rem]">{{ t.exp }}</sup></span>
                    </span>
                    <span v-if="i < expand.intTerms.length - 1" class="text-ink-3"> + </span>
                  </template>
                  <span class="text-ink-3"> = </span>
                  <span
                    class="fade-in font-semibold text-accent-ink"
                    :style="{ animationDelay: `${delay(expand.intTerms.length, 40, 600) + 120}ms` }"
                  >{{ expand.intDecimal }}<sub class="text-[0.6875rem] font-normal">10</sub></span>
                </p>
              </div>
              <div v-if="expand.fracTerms.length">
                <p class="mb-1.5 mt-3 text-[0.7188rem] font-medium text-ink-3">小数部分 · 负指数按权展开</p>
                <p class="font-mono text-[0.7813rem] leading-loose">
                  <template v-for="(t, i) in expand.fracTerms" :key="i">
                    <span
                      class="fade-in inline-flex items-baseline"
                      :style="{ animationDelay: `${delay(i, 40, 600)}ms` }"
                    >
                      <span :class="t.digit === '0' ? 'text-ink-3' : 'text-ink'">{{ t.digit }}</span>
                      <span class="text-ink-2"> × {{ state.base }}<sup class="text-[0.6875rem]">-{{ t.exp }}</sup></span>
                    </span>
                    <span v-if="i < expand.fracTerms.length - 1" class="text-ink-3"> + </span>
                  </template>
                  <span v-if="expand.fracCapped" class="text-ink-3"> + …</span>
                  <span class="text-ink-3"> ≈ </span>
                  <span
                    class="fade-in font-semibold text-accent-ink"
                    :style="{ animationDelay: `${delay(expand.fracTerms.length, 40, 600) + 120}ms` }"
                  >{{ expand.fracDec }}</span>
                </p>
              </div>
            </template>

            <template v-else-if="state.stepBase !== 10">
              <SegmentedControl
                v-model="state.stepMethod"
                class="mb-3"
                :options="[
                  { value: 'divide', label: '除基取余 · 短除法' },
                  { value: 'powers', label: '位权拆解' },
                ]"
              />

              <div v-if="state.stepMethod === 'divide'">
                <p class="mb-2 text-[0.7188rem] leading-relaxed text-ink-3">
                  整数部分：不断除以 {{ state.stepBase }}、记下余数，直到商为 0<span v-if="state.base !== 10">（数值以 {{ state.base }} 进制书写）</span>
                </p>
                <p v-if="!divSteps.rows.length" class="text-[0.7813rem] text-ink-2">0 无需除法，直接得 0。</p>
                <div v-else class="overflow-hidden rounded-lg border border-line">
                  <div
                    v-for="(r, i) in divSteps.rows"
                    :key="i"
                    class="step-in flex flex-wrap items-center gap-x-2 gap-y-0.5 border-b border-line px-3 py-1.5 font-mono text-[0.7813rem] last:border-b-0 odd:bg-surface-2"
                    :style="{ animationDelay: `${delay(i)}ms` }"
                  >
                    <span class="w-6 text-right text-ink-3">{{ i + 1 }}</span>
                    <span>{{ r.n }}</span>
                    <span class="text-ink-3">÷</span>
                    <span class="text-accent-ink">{{ r.d }}</span>
                    <span class="text-ink-3">=</span>
                    <span>{{ r.q }}</span>
                    <span class="text-ink-3">……</span>
                    <span class="font-semibold text-accent-ink">{{ r.r }}</span>
                  </div>
                </div>
                <p v-if="divSteps.capped" class="mt-1.5 text-[0.6875rem] text-ink-3">数值较大，仅展示前 100 步。</p>
                <p
                  v-if="divSteps.rows.length"
                  class="step-in mt-2 font-mono text-[0.7813rem]"
                  :style="{ animationDelay: `${delay(divSteps.rows.length) + 120}ms` }"
                >
                  <span class="text-ink-3">余数自下而上读取 → </span>
                  <span class="font-semibold text-accent-ink">{{ divSteps.readUp }}<sub class="text-[0.6875rem] font-normal">{{ state.stepBase }}</sub></span>
                </p>
              </div>

              <div v-else>
                <p class="mb-2 text-[0.7188rem] leading-relaxed text-ink-3">
                  整数部分：从高位到低位检查 {{ state.stepBase }} 的幂，能减去的标亮，剩下的数字就是各位<span v-if="state.base !== 10">（数值以十进制展示）</span>
                </p>
                <div class="flex flex-wrap gap-1.5">
                  <div
                    v-for="(t, i) in powersShown"
                    :key="t.exp"
                    class="pop-in flex min-w-11 flex-col items-center rounded-lg border px-2 py-1.5"
                    :class="t.used ? 'border-accent/50 bg-accent-soft text-accent-ink' : 'border-line bg-surface-2 text-ink-3'"
                    :style="{ animationDelay: `${delay(i, 60, 900)}ms` }"
                  >
                    <span class="font-display text-[0.8125rem] font-bold leading-none">{{ t.digit }}</span>
                    <span class="mt-1 font-mono text-[0.6875rem] leading-none">{{ t.weight }}</span>
                  </div>
                </div>
                <p v-if="powers.length > 40" class="mt-1.5 text-[0.6875rem] text-ink-3">位数较多，仅展示最高 40 位。</p>
                <p
                  class="step-in mt-2 break-all font-mono text-[0.7813rem] leading-loose"
                  :style="{ animationDelay: `${delay(powers.length, 60, 900) + 150}ms` }"
                >
                  <span class="text-ink-3">求和 → </span>{{ powersEquation }}
                  <span class="text-ink-3"> → </span>
                  <span class="font-semibold text-accent-ink">{{ powersDigits }}<sub class="text-[0.6875rem] font-normal">{{ state.stepBase }}</sub></span>
                </p>
              </div>

              <div v-if="mulSteps.rows.length" class="mt-4 border-t border-line pt-3">
                <p class="mb-2 text-[0.7188rem] leading-relaxed text-ink-3">
                  小数部分：不断乘以 {{ state.stepBase }}、取走整数部分，直到小数归零或达到精度上限（以十进制演示）
                </p>
                <div class="overflow-hidden rounded-lg border border-line">
                  <div
                    v-for="(r, i) in mulSteps.rows"
                    :key="i"
                    class="step-in flex flex-wrap items-center gap-x-2 gap-y-0.5 border-b border-line px-3 py-1.5 font-mono text-[0.7813rem] last:border-b-0 odd:bg-surface-2"
                    :style="{ animationDelay: `${delay(i)}ms` }"
                  >
                    <span class="w-6 text-right text-ink-3">{{ i + 1 }}</span>
                    <span>{{ r.before }}</span>
                    <span class="text-ink-3">×</span>
                    <span class="text-accent-ink">{{ state.stepBase }}</span>
                    <span class="text-ink-3">=</span>
                    <span>{{ r.after }}</span>
                    <span class="text-ink-3">→</span>
                    <span>取 <span class="font-semibold text-accent-ink">{{ r.d }}</span></span>
                    <span v-if="r.rest !== '0'" class="text-ink-3">余 {{ r.rest }}</span>
                  </div>
                </div>
                <p v-if="mulSteps.capped" class="mt-1.5 text-[0.6875rem] text-ink-3">已达 {{ state.precision }} 位精度上限，仅展示前 24 步。</p>
                <p
                  class="step-in mt-2 font-mono text-[0.7813rem]"
                  :style="{ animationDelay: `${delay(mulSteps.rows.length) + 120}ms` }"
                >
                  <span class="text-ink-3">整数自上而下读取 → 小数 </span>
                  <span class="font-semibold text-accent-ink">0.{{ mulSteps.readDown }}<sub class="text-[0.6875rem] font-normal">{{ state.stepBase }}</sub></span>
                </p>
              </div>
            </template>
          </template>
        </div>
      </section>
    </template>

    <p class="mt-3 font-mono text-[0.6875rem] leading-relaxed text-ink-3">
      整数用 BigInt 精确转换（支持超大数），支持 0x / 0b / 0o 前缀、下划线分隔与负数；小数按选定精度精确展开。「换算过程」演示短除法、位权拆解与按权展开，可切换目标进制。
    </p>
  </ToolShell>
</template>
