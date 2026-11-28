<script setup lang="ts">
import { computed } from 'vue'
import { Regex, AlertTriangle } from 'lucide-vue-next'
import ToolShell from '@/components/tool-kit/ToolShell.vue'
import IOPanel from '@/components/tool-kit/IOPanel.vue'
import ToggleSwitch from '@/components/tool-kit/ToggleSwitch.vue'
import { getTool } from '@/core/registry/tools'
import { usePersisted } from '@/core/composables/usePersisted'

const tool = getTool('regex')!
const SAMPLE_TEXT = '联系: alice@example.com 或 bob@test.org\n电话 138-0013-8000 / 159-1234-5678\n订单 #20260101 金额 ￥1,299.00'
const SAMPLE_PATTERN = '[\\w.+-]+@[\\w-]+\\.[\\w.]+'

const state = usePersisted('tool:regex', {
  pattern: SAMPLE_PATTERN,
  flags: { g: true, i: true, m: false, s: false, u: false, y: false } as Record<string, boolean>,
  text: SAMPLE_TEXT,
  replacement: '',
})

const flagStr = computed(() => Object.entries(state.flags).filter(([, v]) => v).map(([k]) => k).join(''))

const compiled = computed<{ re: RegExp | null; error: string }>(() => {
  if (!state.pattern) return { re: null, error: '' }
  try {
    return { re: new RegExp(state.pattern, flagStr.value), error: '' }
  } catch (e) {
    return { re: null, error: e instanceof Error ? e.message : String(e) }
  }
})

const matches = computed(() => {
  const re = compiled.value.re
  if (!re || !state.text) return []
  const out: { index: number; text: string; groups: string[] }[] = []
  if (re.global) {
    for (const m of state.text.matchAll(re)) {
      out.push({ index: m.index ?? 0, text: m[0], groups: m.slice(1).map((g) => g ?? '') })
      if (out.length >= 500) break
      if (m[0] === '') re.lastIndex++
    }
  } else {
    const m = re.exec(state.text)
    if (m) out.push({ index: m.index, text: m[0], groups: m.slice(1).map((g) => g ?? '') })
  }
  return out
})

const segments = computed(() => {
  const re = compiled.value.re
  if (!re || !state.text) return [{ text: state.text, hit: false }]
  const segs: { text: string; hit: boolean }[] = []
  let last = 0
  const push = (from: number, to: number, hit: boolean) => {
    if (to > from) segs.push({ text: state.text.slice(from, to), hit })
  }
  const iter = re.global ? state.text.matchAll(re) : (() => { const m = re.exec(state.text); return m ? [m] : [] })()
  for (const m of iter) {
    const i = m.index ?? 0
    push(last, i, false)
    push(i, i + m[0].length, true)
    last = i + m[0].length
    if (m[0] === '') last++
    if (segs.length > 1000) break
  }
  push(last, state.text.length, false)
  return segs
})

const replaced = computed(() => {
  const re = compiled.value.re
  if (!re || !state.replacement) return ''
  try {
    return state.text.replace(re, state.replacement)
  } catch {
    return ''
  }
})
</script>

<template>
  <ToolShell :tool="tool">
    <div class="mb-4 flex flex-col gap-3 rounded-xl border border-line bg-surface p-4 shadow-card">
      <div class="flex flex-wrap items-center gap-3">
        <span class="font-mono text-[15px] text-ink-3">/</span>
        <input
          v-model="state.pattern"
          class="min-w-0 flex-1 rounded-lg border border-line bg-surface-2 px-3 py-2 font-mono text-[14px] outline-none transition-colors placeholder:text-ink-3 focus:border-teal/50 focus:bg-surface"
          placeholder="正则表达式，例如 \d{3}-\d{4}"
        />
        <span class="font-mono text-[15px] text-ink-3">/</span>
        <span class="rounded-md bg-teal-soft px-2 py-1 font-mono text-[12.5px] font-semibold text-teal">{{ flagStr || '—' }}</span>
      </div>
      <div class="flex flex-wrap items-center gap-x-5 gap-y-2">
        <ToggleSwitch v-model="state.flags.g" label="g 全局" />
        <ToggleSwitch v-model="state.flags.i" label="i 忽略大小写" />
        <ToggleSwitch v-model="state.flags.m" label="m 多行" />
        <ToggleSwitch v-model="state.flags.s" label="s dotAll" />
        <ToggleSwitch v-model="state.flags.u" label="u Unicode" />
        <ToggleSwitch v-model="state.flags.y" label="y 粘性" />
      </div>
      <p v-if="compiled.error" class="flex items-center gap-1.5 text-[12.5px] text-danger">
        <AlertTriangle :size="14" /> {{ compiled.error }}
      </p>
    </div>
    <div class="flex flex-col gap-3 lg:flex-row lg:items-stretch">
      <div class="min-w-0 flex-1">
        <IOPanel v-model="state.text" label="测试文本" placeholder="粘贴要匹配的文本…" :sample="SAMPLE_TEXT" tall />
      </div>
      <div class="min-w-0 flex-1">
        <div class="flex h-full flex-col rounded-xl border border-line bg-surface shadow-card">
          <div class="flex items-center gap-2 border-b border-line px-4 py-2.5">
            <Regex :size="14" class="text-teal" />
            <span class="font-mono text-[11px] uppercase tracking-widest text-ink-3">匹配高亮</span>
            <span class="ml-auto rounded-full bg-teal-soft px-2 py-0.5 font-mono text-[11px] font-semibold text-teal">{{ matches.length }} 处</span>
          </div>
          <pre class="max-h-80 flex-1 overflow-auto whitespace-pre-wrap break-words p-4 font-mono text-[13px] leading-relaxed text-ink-2"><template v-for="(s, i) in segments" :key="i"><mark v-if="s.hit" class="rounded-sm bg-teal-soft px-0.5 text-teal ring-1 ring-teal/30">{{ s.text }}</mark><template v-else>{{ s.text }}</template></template></pre>
        </div>
      </div>
    </div>
    <div v-if="matches.length" class="mt-3 rounded-xl border border-line bg-surface p-4 shadow-card">
      <p class="mb-3 font-display text-[13px] font-semibold">匹配明细</p>
      <div class="max-h-56 space-y-1.5 overflow-y-auto pr-1">
        <div v-for="(m, i) in matches" :key="i" class="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-line/60 pb-1.5 last:border-0">
          <span class="w-8 shrink-0 font-mono text-[11px] text-ink-3">#{{ i + 1 }}</span>
          <span class="font-mono text-[12.5px] font-medium text-teal">{{ m.text || '(空)' }}</span>
          <span class="font-mono text-[11px] text-ink-3">@{{ m.index }}</span>
          <span v-for="(g, gi) in m.groups" :key="gi" class="rounded-md bg-surface-2 px-1.5 font-mono text-[11px] text-ink-2">${{ gi + 1 }}={{ g }}</span>
        </div>
      </div>
    </div>
    <div class="mt-3 rounded-xl border border-line bg-surface p-4 shadow-card">
      <label class="mb-2 block font-mono text-[11px] uppercase tracking-widest text-ink-3">替换模板（支持 $1 / $&lt;name&gt; / $&）</label>
      <input
        v-model="state.replacement"
        class="w-full rounded-lg border border-line bg-surface-2 px-3 py-2 font-mono text-[13px] outline-none transition-colors placeholder:text-ink-3 focus:border-teal/50 focus:bg-surface"
        placeholder="例如 [$&] 或 <$1>"
      />
      <pre v-if="replaced" class="mt-3 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-surface-2 p-3 font-mono text-[12.5px] text-ink-2">{{ replaced }}</pre>
    </div>
    <p class="mt-3 font-mono text-[11px] leading-relaxed text-ink-3">
      实时编译与匹配，最多展示 500 处；空匹配自动前进避免死循环。替换使用 String.replace 语义。
    </p>
  </ToolShell>
</template>