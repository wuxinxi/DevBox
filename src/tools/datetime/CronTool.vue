<script setup lang="ts">
import { computed } from 'vue'
import { CalendarClock, AlertTriangle } from 'lucide-vue-next'
import ToolShell from '@/components/tool-kit/ToolShell.vue'
import { getTool } from '@/core/registry/tools'
import { usePersisted } from '@/core/composables/usePersisted'

const tool = getTool('cron')!

const PRESETS = [
  { label: '每分钟', expr: '* * * * *' },
  { label: '每小时整点', expr: '0 * * * *' },
  { label: '每天 0 点', expr: '0 0 * * *' },
  { label: '工作日 9 点', expr: '0 9 * * 1-5' },
  { label: '每周一 3:30', expr: '30 3 * * 1' },
  { label: '每 5 分钟', expr: '*/5 * * * *' },
]

const state = usePersisted('tool:cron', { input: '*/5 * * * *' })

interface Field { set: Set<number>; restricted: boolean; raw: string }

function parseField(expr: string, min: number, max: number): Field | string {
  const set = new Set<number>()
  let restricted = true
  for (const part of expr.split(',')) {
    const m = part.match(/^(\*|\d+(?:-\d+)?)(?:\/(\d+))?$/)
    if (!m) return `无法解析字段片段「${part}」`
    const step = m[2] ? Number(m[2]) : 1
    if (step < 1) return '步长必须 ≥ 1'
    let lo: number, hi: number
    if (m[1] === '*') { lo = min; hi = max; restricted = false }
    else if (m[1].includes('-')) {
      const [a, b] = m[1].split('-').map(Number)
      lo = a; hi = b
    } else { lo = Number(m[1]); hi = m[2] ? max : Number(m[1]) }
    if (lo < min || hi > max || lo > hi) return `字段「${part}」超出范围 ${min}-${max}`
    for (let v = lo; v <= hi; v += step) set.add(v)
  }
  return { set, restricted, raw: expr }
}

const FIELD_DEFS = [
  { name: '秒', min: 0, max: 59 },
  { name: '分', min: 0, max: 59 },
  { name: '时', min: 0, max: 23 },
  { name: '日', min: 1, max: 31 },
  { name: '月', min: 1, max: 12 },
  { name: '周', min: 0, max: 7 },
]

const parsed = computed(() => {
  const parts = state.input.trim().split(/\s+/).filter(Boolean)
  if (!state.input.trim()) return { ok: false as const, error: '', fields: [] as Field[], six: false, desc: [] as string[] }
  if (parts.length !== 5 && parts.length !== 6)
    return { ok: false as const, error: `需要 5 段（分 时 日 月 周）或 6 段（秒 分 时 日 月 周），当前 ${parts.length} 段。`, fields: [], six: false, desc: [] }
  const six = parts.length === 6
  const defs = six ? FIELD_DEFS : FIELD_DEFS.slice(1)
  const fields: Field[] = []
  const desc: string[] = []
  for (let i = 0; i < defs.length; i++) {
    const d = defs[i]
    const r = parseField(parts[i], d.min, d.max)
    if (typeof r === 'string') return { ok: false as const, error: r, fields: [], six, desc: [] }
    fields.push(r)
    const vals = [...r.set].sort((a, b) => a - b)
    const shown = d.name === '周' ? vals.map((v) => (v === 7 ? 0 : v)) : vals
    const uniq = [...new Set(shown)].sort((a, b) => a - b)
    desc.push(`${d.name}：${r.raw === '*' ? '每' + d.name : uniq.join(', ')}`)
  }
  return { ok: true as const, error: '', fields, six, desc }
})

function nextRuns(count: number): Date[] {
  if (!parsed.value.ok) return []
  const f = parsed.value.fields
  const six = parsed.value.six
  const out: Date[] = []
  const cur = new Date()
  cur.setMilliseconds(0)
  if (six) cur.setSeconds(cur.getSeconds() + 1)
  else { cur.setSeconds(0); cur.setMinutes(cur.getMinutes() + 1) }
  let guard = 0
  while (out.length < count && guard++ < 400000) {
    const month = cur.getMonth() + 1
    const monthField = six ? f[4] : f[3]
    if (!monthField.set.has(month)) {
      cur.setMonth(cur.getMonth() + 1, 1)
      cur.setHours(0, 0, 0, 0)
      continue
    }
    const domField = six ? f[3] : f[2]
    const dowField = six ? f[5] : f[4]
    const d = cur.getDate(), w = cur.getDay()
    const dowHit = dowField.set.has(w) || (w === 0 && dowField.set.has(7))
    const dayOk = domField.restricted && dowField.restricted ? domField.set.has(d) || dowHit : domField.set.has(d) && dowHit
    if (!dayOk) {
      cur.setDate(cur.getDate() + 1)
      cur.setHours(0, 0, 0, 0)
      continue
    }
    const hourField = six ? f[2] : f[1]
    if (!hourField.set.has(cur.getHours())) {
      cur.setHours(cur.getHours() + 1, 0, 0, 0)
      continue
    }
    const minField = six ? f[1] : f[0]
    if (!minField.set.has(cur.getMinutes())) {
      cur.setMinutes(cur.getMinutes() + 1, 0, 0)
      continue
    }
    if (six && !f[0].set.has(cur.getSeconds())) {
      cur.setSeconds(cur.getSeconds() + 1, 0)
      continue
    }
    out.push(new Date(cur))
    if (six) cur.setSeconds(cur.getSeconds() + 1)
    else cur.setMinutes(cur.getMinutes() + 1)
  }
  return out
}

const runs = computed(() => nextRuns(5))
const fmt = (d: Date) => {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}
const WEEK = ['日', '一', '二', '三', '四', '五', '六']
</script>

<template>
  <ToolShell :tool="tool">
    <div class="mb-4 flex flex-wrap items-center gap-1.5">
      <button
        v-for="p in PRESETS"
        :key="p.expr"
        class="rounded-lg border px-3 py-1.5 font-mono text-[0.75rem] transition-all"
        :class="state.input.trim() === p.expr ? 'border-blue/45 bg-blue-soft text-blue' : 'border-line bg-surface text-ink-2 hover:border-line-2 hover:text-ink'"
        @click="state.input = p.expr"
      >
        {{ p.label }}
      </button>
    </div>
    <div class="flex flex-col gap-3">
      <div class="rounded-xl border border-line bg-surface p-4 shadow-card">
        <label class="mb-2 block font-mono text-[0.6875rem] uppercase tracking-widest text-ink-3">Cron 表达式（5 或 6 段）</label>
        <input
          v-model="state.input"
          class="w-full rounded-lg border border-line bg-surface-2 px-4 py-3 font-mono text-[1rem] tracking-wide outline-none transition-colors placeholder:text-ink-3 focus:border-blue/50 focus:bg-surface"
          placeholder="*/5 * * * *"
        />
        <p v-if="parsed.error" class="mt-2 flex items-center gap-1.5 text-[0.7813rem] text-danger">
          <AlertTriangle :size="14" /> {{ parsed.error }}
        </p>
        <div v-else-if="parsed.ok" class="mt-3 flex flex-wrap gap-x-5 gap-y-1">
          <span v-for="d in parsed.desc" :key="d" class="font-mono text-[0.75rem] text-ink-2">{{ d }}</span>
        </div>
      </div>
      <div v-if="runs.length" class="rounded-xl border border-line bg-surface p-4 shadow-card">
        <p class="mb-3 flex items-center gap-2 font-display text-[0.8125rem] font-semibold">
          <CalendarClock :size="15" class="text-blue" />
          接下来 5 次执行（本地时区）
        </p>
        <ol class="space-y-1.5">
          <li v-for="(r, i) in runs" :key="i" class="flex items-center gap-3 border-b border-line/60 pb-1.5 last:border-0">
            <span class="w-6 shrink-0 rounded-md bg-blue-soft text-center font-mono text-[0.6875rem] font-semibold text-blue">{{ i + 1 }}</span>
            <span class="font-mono text-[0.8125rem] text-ink">{{ fmt(r) }}</span>
            <span class="ml-auto font-mono text-[0.7188rem] text-ink-3">周{{ WEEK[r.getDay()] }}</span>
          </li>
        </ol>
      </div>
    </div>
    <p class="mt-3 font-mono text-[0.6875rem] leading-relaxed text-ink-3">
      支持 * 、列表 a,b 、区间 a-b 、步长 */n 与 a-b/n；6 段首列为秒。日与周同时限定时按「或」匹配（标准 cron 语义）。
    </p>
  </ToolShell>
</template>