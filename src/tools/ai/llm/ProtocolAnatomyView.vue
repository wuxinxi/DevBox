<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  AlertCircle,
  BookOpen,
  Check,
  Copy,
  Lightbulb,
  Play,
  Send,
} from 'lucide-vue-next'
import SegmentedControl from '@/components/tool-kit/SegmentedControl.vue'
import { PROTOCOL_ANATOMY } from './anatomy'
import { FIELD_MAPPINGS, LEARN_SCENARIOS } from './schemas'
import type { LlmProtocol } from './types'
import type { SimulatorScenario } from './simulator'
import { useToast } from '@/core/composables/useToast'

const props = defineProps<{
  protocol: LlmProtocol
  scenarioId: string
}>()

const emit = defineEmits<{
  'update:protocol': [v: LlmProtocol]
  'update:scenarioId': [v: string]
  'watch-stream': [protocol: LlmProtocol, scenario: SimulatorScenario]
  'send-to-parse': [raw: string]
}>()

const { toast } = useToast()

const subView = ref<'request' | 'response' | 'compare'>('response')
const activePointId = ref('')
const mappingCat = ref<'all' | 'request' | 'response' | 'stream' | 'usage'>('all')
const copied = ref('')

const PROTOCOL_OPTS: { value: LlmProtocol; label: string }[] = [
  { value: 'openai-chat', label: 'OpenAI Chat' },
  { value: 'openai-responses', label: 'OpenAI Responses' },
  { value: 'anthropic', label: 'Anthropic' },
]

const SUB_VIEWS = [
  { value: 'request', label: '① 发给模型（Request）' },
  { value: 'response', label: '② 模型返回（Response）' },
  { value: 'compare', label: '③ 三协议差异对照' },
]

const anatomy = computed(() => PROTOCOL_ANATOMY[props.protocol])

const scenario = computed(
  () => LEARN_SCENARIOS.find((s) => s.id === props.scenarioId) ?? LEARN_SCENARIOS[0]!,
)

const currentPoints = computed(() =>
  subView.value === 'request' ? anatomy.value.requestPoints : anatomy.value.responsePoints,
)

const currentJson = computed(() => {
  const sample = scenario.value.samples[props.protocol]
  return subView.value === 'request' ? sample.request : sample.response
})

// Reset selected anatomy card when protocol or subView changes
watch(
  [() => props.protocol, subView],
  () => {
    activePointId.value = currentPoints.value[0]?.id ?? ''
  },
  { immediate: true },
)

const activePoint = computed(
  () => currentPoints.value.find((p) => p.id === activePointId.value) ?? currentPoints.value[0] ?? null,
)

const highlightedLines = computed(() => {
  const lines = currentJson.value.split('\n')
  const tokens = activePoint.value?.matchTokens ?? []
  return lines.map((text, idx) => ({
    no: idx + 1,
    text,
    hit: tokens.some((tk) => text.includes(tk)),
  }))
})

const filteredMappings = computed(() => {
  if (mappingCat.value === 'all') return FIELD_MAPPINGS
  return FIELD_MAPPINGS.filter((r) => r.category === mappingCat.value)
})

function mappedSimScenario(): SimulatorScenario {
  if (props.scenarioId === 'tool-call') return 'tool_call'
  if (props.scenarioId === 'thinking') return 'thinking'
  return 'text'
}

async function copyText(text: string, key: string, label = '已复制') {
  try {
    await navigator.clipboard.writeText(text)
    copied.value = key
    toast(label)
    setTimeout(() => {
      if (copied.value === key) copied.value = ''
    }, 1200)
  } catch {
    toast('复制失败', 'error')
  }
}
</script>

<template>
  <div class="flex flex-col gap-3.5">
    <!-- Top Selection & Primary CTA -->
    <div class="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-line bg-surface px-4 py-3 shadow-card">
      <div class="flex flex-wrap items-center gap-2.5">
        <SegmentedControl
          :model-value="protocol"
          :options="PROTOCOL_OPTS"
          @update:model-value="emit('update:protocol', $event as LlmProtocol)"
        />
        <div class="flex flex-wrap items-center gap-1.5">
          <button
            v-for="sc in LEARN_SCENARIOS"
            :key="sc.id"
            type="button"
            class="rounded-lg border px-2.5 py-1 text-[0.75rem] font-medium transition-colors"
            :class="
              scenarioId === sc.id
                ? 'border-violet/40 bg-violet-soft text-violet'
                : 'border-line bg-surface-2 text-ink-2 hover:text-ink'
            "
            @click="emit('update:scenarioId', sc.id)"
          >
            {{ sc.title.split('（')[0] }}
          </button>
        </div>
      </div>

      <button
        type="button"
        class="inline-flex items-center gap-1.5 rounded-lg bg-violet px-3.5 py-1.5 text-[0.7813rem] font-semibold text-white shadow-xs transition-opacity hover:opacity-90"
        @click="emit('watch-stream', protocol, mappedSimScenario())"
      >
        <Play :size="12" />
        用流式动画看这一轮
      </button>
    </div>

    <!-- One-sentence Mental Model Banner -->
    <div class="flex items-start gap-2.5 rounded-xl border border-violet/25 bg-violet-soft/35 px-4 py-3">
      <Lightbulb :size="16" class="mt-0.5 shrink-0 text-violet" />
      <div class="min-w-0 flex-1 text-[0.7813rem] leading-relaxed">
        <p class="font-semibold text-ink">{{ anatomy.tagline }}</p>
        <p class="mt-0.5 text-ink-2">{{ anatomy.mentalModel }}</p>
      </div>
    </div>

    <!-- Step Switcher -->
    <div class="flex flex-wrap items-center justify-between gap-2">
      <SegmentedControl v-model="subView" :options="SUB_VIEWS" />
      <span v-if="subView !== 'compare'" class="font-mono text-[0.6875rem] text-ink-3">
        点击左侧任意结构要点，右侧自动高亮对应 JSON 字段
      </span>
    </div>

    <!-- Interactive 2-Column Anatomy (Request or Response) -->
    <div
      v-if="subView !== 'compare'"
      class="grid grid-cols-1 gap-4 lg:grid-cols-12"
    >
      <!-- Left: Interactive Explanation Cards -->
      <div class="flex flex-col gap-2.5 lg:col-span-5">
        <button
          v-for="pt in currentPoints"
          :key="pt.id"
          type="button"
          class="rounded-xl border p-3.5 text-left transition-all"
          :class="
            activePointId === pt.id
              ? 'border-violet/45 bg-surface shadow-card ring-1 ring-violet/20'
              : 'border-line bg-surface/70 hover:border-line-strong hover:bg-surface'
          "
          @click="activePointId = pt.id"
        >
          <div class="flex items-center justify-between gap-2">
            <span class="font-display text-[0.8438rem] font-semibold text-ink">{{ pt.title }}</span>
            <span class="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[0.6875rem] text-violet">
              {{ pt.field }}
            </span>
          </div>
          <p class="mt-1.5 text-[0.7813rem] leading-relaxed text-ink-2">{{ pt.summary }}</p>
          <div
            v-if="pt.pitfall"
            class="mt-2 flex items-start gap-1.5 rounded-lg border border-amber/30 bg-amber-soft/50 px-2.5 py-1.5 text-[0.7188rem] text-amber"
          >
            <AlertCircle :size="13" class="mt-0.5 shrink-0" />
            <span>{{ pt.pitfall }}</span>
          </div>
        </button>
      </div>

      <!-- Right: Highlighted JSON Viewer -->
      <div class="flex flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-card lg:col-span-7">
        <div class="flex items-center justify-between border-b border-line bg-surface-2/40 px-4 py-2.5">
          <span class="flex items-center gap-1.5 font-mono text-[0.7188rem] font-semibold text-ink-2">
            <Send v-if="subView === 'request'" :size="12" class="text-blue" />
            <BookOpen v-else :size="12" class="text-teal" />
            {{ subView === 'request' ? 'Request 请求体 JSON' : 'Response 响应体 JSON' }}
            <span class="font-normal text-ink-3">· {{ scenario.title }}</span>
          </span>
          <div class="flex items-center gap-2">
            <button
              v-if="subView === 'response'"
              type="button"
              class="font-mono text-[0.6875rem] text-violet hover:underline"
              @click="emit('send-to-parse', currentJson)"
            >
              送入解析台 →
            </button>
            <button
              type="button"
              class="inline-flex items-center gap-1 rounded border border-line bg-surface px-2 py-0.5 font-mono text-[0.6875rem] text-ink-2 hover:text-ink"
              @click="copyText(currentJson, 'anatomy-json', '已复制 JSON 示例')"
            >
              <Check v-if="copied === 'anatomy-json'" :size="11" class="text-teal" />
              <Copy v-else :size="11" />
              复制
            </button>
          </div>
        </div>

        <div class="flex-1 overflow-auto p-3 font-mono text-[0.75rem] leading-relaxed">
          <div
            v-for="line in highlightedLines"
            :key="line.no"
            class="flex rounded px-2 py-0.5 transition-colors"
            :class="line.hit ? 'border-l-2 border-violet bg-violet-soft/60 text-ink font-medium' : 'text-ink-2'"
          >
            <span class="w-7 shrink-0 select-none text-right pr-3 text-[0.6875rem] text-ink-3">{{ line.no }}</span>
            <pre class="m-0 whitespace-pre">{{ line.text }}</pre>
          </div>
        </div>
      </div>
    </div>

    <!-- Three-Way Protocol Comparison Table -->
    <section v-else class="rounded-xl border border-line bg-surface p-4 shadow-card">
      <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
        <span class="flex items-center gap-1.5 font-display text-[0.8438rem] font-semibold text-ink">
          <BookOpen :size="15" class="text-violet" />
          OpenAI Chat / Responses / Anthropic 核心字段对照表
        </span>
        <div class="flex flex-wrap items-center gap-1">
          <button
            v-for="cat in [
              { v: 'all', l: '全部' },
              { v: 'request', l: '请求体' },
              { v: 'response', l: '响应体' },
              { v: 'stream', l: 'SSE 流' },
              { v: 'usage', l: 'Token 用量' },
            ]"
            :key="cat.v"
            type="button"
            class="rounded-md border px-2 py-0.5 font-mono text-[0.6875rem] transition-colors"
            :class="
              mappingCat === cat.v
                ? 'border-violet/40 bg-violet-soft text-violet'
                : 'border-line bg-surface-2 text-ink-3 hover:text-ink'
            "
            @click="mappingCat = cat.v as typeof mappingCat"
          >
            {{ cat.l }}
          </button>
        </div>
      </div>

      <div class="overflow-x-auto">
        <table class="w-full border-collapse text-left text-[0.75rem]">
          <thead>
            <tr class="border-b border-line font-mono text-[0.6875rem] text-ink-3">
              <th class="py-2 pr-3 font-medium">概念</th>
              <th class="py-2 pr-3 font-medium">OpenAI Chat</th>
              <th class="py-2 pr-3 font-medium">OpenAI Responses</th>
              <th class="py-2 pr-3 font-medium">Anthropic Messages</th>
              <th class="py-2 font-medium">避坑说明</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="row in filteredMappings"
              :key="row.concept"
              class="border-b border-line/50 align-top last:border-0"
            >
              <td class="whitespace-nowrap py-2.5 pr-3 font-semibold text-ink">{{ row.concept }}</td>
              <td class="py-2.5 pr-3 font-mono text-[0.7188rem] text-ink-2">{{ row.openaiChat }}</td>
              <td class="py-2.5 pr-3 font-mono text-[0.7188rem] text-ink-2">{{ row.openaiResponses }}</td>
              <td class="py-2.5 pr-3 font-mono text-[0.7188rem] text-violet">{{ row.anthropic }}</td>
              <td class="py-2.5 text-[0.75rem] text-ink-3">{{ row.explanation }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </div>
</template>
