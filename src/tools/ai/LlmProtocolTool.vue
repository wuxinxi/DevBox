<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import {
  ArrowLeftRight,
  Check,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  Eye,
  EyeOff,
  Lock,
  Play,
  RotateCcw,
  Send,
  Settings2,
  Square,
  TerminalSquare,
} from 'lucide-vue-next'
import ToolShell from '@/components/tool-kit/ToolShell.vue'
import SegmentedControl from '@/components/tool-kit/SegmentedControl.vue'
import CodeEditor from '@/components/tool-kit/CodeEditor.vue'
import StreamStageView from './llm/StreamStageView.vue'
import ProtocolAnatomyView from './llm/ProtocolAnatomyView.vue'
import {
  PROTOCOL_LABELS,
  PROVIDER_PRESETS,
} from './llm/schemas'
import { convertOpenAiAndAnthropic, parseLlmPayload } from './llm/sseParser'
import { buildSimulatedSseChunks, SIMULATOR_SCENARIOS, type SimulatorScenario } from './llm/simulator'
import { buildEquivalentCurl, buildRequestPayload, executeLlmCall } from './llm/client'
import type { CallMetrics, LlmProtocol, ProviderPreset } from './llm/types'
import { getTool } from '@/core/registry/tools'
import { usePersisted } from '@/core/composables/usePersisted'
import { useToast } from '@/core/composables/useToast'

const tool = getTool('llm-protocol')!
const { toast } = useToast()

// Persist ONLY non-sensitive UI config (API key is strictly memory-only!)
const prefs = usePersisted('tool:llm-protocol:v3', {
  tab: 'learn' as 'learn' | 'simulate' | 'call' | 'parse',
  learnProtocol: 'openai-chat' as LlmProtocol,
  learnScenarioId: 'basic',
  simProtocol: 'openai-chat' as LlmProtocol,
  simScenario: 'text' as SimulatorScenario,
  simDelayMs: 450,
  callProtocol: 'openai-chat' as LlmProtocol,
  endpoint: 'https://api.openai.com/v1/chat/completions',
  model: 'gpt-4o-mini',
  systemPrompt: '你是一名严谨简洁的技术助手。',
  userPrompt: '用两句话解释 SSE（Server-Sent Events）为什么适合大模型流式输出？',
  stream: true,
  maxTokens: 1024,
  temperature: 0.7,
  includeSampleTool: false,
})

const MAIN_TABS = [
  { value: 'learn', label: '① 结构解剖' },
  { value: 'simulate', label: '② 流式模拟' },
  { value: 'call', label: '③ 真机调用' },
  { value: 'parse', label: '④ 离线解析与互转' },
]

const PROTOCOL_OPTS: { value: LlmProtocol; label: string }[] = [
  { value: 'openai-chat', label: 'OpenAI Chat' },
  { value: 'openai-responses', label: 'OpenAI Responses' },
  { value: 'anthropic', label: 'Anthropic' },
]

// ---------------------------------------------------------------------------
// Tab 1 (Default): Animated SSE Stream Simulator
// ---------------------------------------------------------------------------

const simRawOutput = ref('')
const simRunning = ref(false)
const simProgress = ref({ sent: 0, total: 0 })
let simTimer: number | null = null
let simChunks: string[] = []
let simIdx = 0

const simParsed = computed(() => parseLlmPayload(simRawOutput.value, prefs.simProtocol))

function stopSimulation() {
  if (simTimer !== null) {
    window.clearInterval(simTimer)
    simTimer = null
  }
  simRunning.value = false
}

function advanceSimFrame() {
  if (simIdx >= simChunks.length) {
    stopSimulation()
    return
  }
  simRawOutput.value += simChunks[simIdx]!
  simIdx++
  simProgress.value = { sent: simIdx, total: simChunks.length }
}

function startSimulation() {
  stopSimulation()
  simChunks = buildSimulatedSseChunks(prefs.simProtocol, prefs.simScenario)
  simIdx = 0
  simRawOutput.value = ''
  simProgress.value = { sent: 0, total: simChunks.length }
  simRunning.value = true

  advanceSimFrame()
  simTimer = window.setInterval(advanceSimFrame, Math.max(50, prefs.simDelayMs))
}

watch(
  () => prefs.simDelayMs,
  (ms) => {
    if (simRunning.value && simTimer !== null) {
      window.clearInterval(simTimer)
      simTimer = window.setInterval(advanceSimFrame, Math.max(50, ms))
    }
  },
)

function formatDelayLabel(ms: number): string {
  return ms >= 1000 ? `${(ms / 1000).toFixed(2).replace(/\.?0+$/, '')}s` : `${ms}ms`
}

function loadFullSimInstant() {
  stopSimulation()
  simChunks = buildSimulatedSseChunks(prefs.simProtocol, prefs.simScenario)
  simIdx = simChunks.length
  simRawOutput.value = simChunks.join('')
  simProgress.value = { sent: simChunks.length, total: simChunks.length }
}

function copyFullSimulatedSse() {
  const full = buildSimulatedSseChunks(prefs.simProtocol, prefs.simScenario).join('')
  void copyText(full, 'sim-full-sse', '已复制完整模拟 SSE 流')
}

function jumpToStreamFromAnatomy(proto: LlmProtocol, scenario: SimulatorScenario) {
  prefs.simProtocol = proto
  prefs.simScenario = scenario
  prefs.tab = 'simulate'
  startSimulation()
}

// Auto-play once when switching into simulate tab with empty output
watch(
  () => prefs.tab,
  (t) => {
    if (t === 'simulate' && !simRawOutput.value && !simRunning.value) {
      startSimulation()
    }
  },
)

// ---------------------------------------------------------------------------
// Tab 2: Real API Call (Auto-collapses form to keep stage in 1 screen)
// ---------------------------------------------------------------------------

const apiKey = ref('')
const showApiKey = ref(false)
const callFormOpen = ref(true)
const showRequestPreview = ref(false)
const callLoading = ref(false)
const callRawResponse = ref('')
const callError = ref('')
const callMetrics = ref<CallMetrics | null>(null)
let callAbort: AbortController | null = null

const callConfig = computed(() => ({
  protocol: prefs.callProtocol,
  endpoint: prefs.endpoint,
  apiKey: apiKey.value,
  model: prefs.model,
  systemPrompt: prefs.systemPrompt,
  userPrompt: prefs.userPrompt,
  stream: prefs.stream,
  maxTokens: prefs.maxTokens,
  temperature: prefs.temperature,
  includeSampleTool: prefs.includeSampleTool,
}))

const requestPreviewJson = computed(() =>
  JSON.stringify(buildRequestPayload(callConfig.value).body, null, 2),
)

const callParsed = computed(() =>
  parseLlmPayload(callRawResponse.value, prefs.callProtocol),
)

function applyPreset(p: ProviderPreset) {
  prefs.callProtocol = p.protocol
  prefs.endpoint = p.endpoint
  prefs.model = p.defaultModel
  toast(`已切换预设：${p.name}`)
}

async function startCall() {
  if (callLoading.value) return
  callError.value = ''
  callRawResponse.value = ''
  callMetrics.value = null
  callFormOpen.value = false // Collapse form to give full viewport to the live stream stage
  callAbort = new AbortController()
  callLoading.value = true

  try {
    await executeLlmCall(callConfig.value, callAbort.signal, (raw, metrics) => {
      callRawResponse.value = raw
      callMetrics.value = metrics
    })
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') {
      toast('已中断请求')
    } else {
      const msg = err instanceof Error ? err.message : String(err)
      callError.value =
        msg === 'Failed to fetch'
          ? '请求失败（可能是目标接口未开启浏览器 CORS、网络不通或证书受限；可先复制等价 cURL 在终端验证）。'
          : msg
      callFormOpen.value = true
    }
  } finally {
    callLoading.value = false
    callAbort = null
  }
}

function stopCall() {
  callAbort?.abort()
}

function copyEquivalentCurl() {
  const curl = buildEquivalentCurl(callConfig.value, true)
  void copyText(curl, 'call-curl', '已复制脱敏 cURL 命令')
}

// ---------------------------------------------------------------------------
// Tab 3: Offline SSE / JSON Parser & Protocol Converter
// ---------------------------------------------------------------------------

const parseInput = ref(buildSimulatedSseChunks('anthropic', 'tool_call').join(''))
const parseInputOpen = ref(true)
const convertedOutput = ref('')
const convertedSummary = ref('')
const convertError = ref('')

const offlineParsed = computed(() => parseLlmPayload(parseInput.value))

function loadParseSample(proto: LlmProtocol, scenario: SimulatorScenario) {
  parseInput.value = buildSimulatedSseChunks(proto, scenario).join('')
  convertedOutput.value = ''
  convertError.value = ''
}

function runConvert(target: 'openai-chat' | 'anthropic') {
  convertError.value = ''
  try {
    const res = convertOpenAiAndAnthropic(parseInput.value, target)
    convertedOutput.value = res.output
    convertedSummary.value = res.summary
    toast(res.summary)
  } catch (err) {
    convertedOutput.value = ''
    convertError.value = err instanceof Error ? err.message : String(err)
  }
}

function sendToOfflineParser(text: string) {
  parseInput.value = text
  parseInputOpen.value = false
  convertedOutput.value = ''
  convertError.value = ''
  prefs.tab = 'parse'
  toast('已载入离线解析台')
}

// ---------------------------------------------------------------------------
// Shared Copy & Cleanup
// ---------------------------------------------------------------------------

const copied = ref('')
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

onBeforeUnmount(() => {
  stopCall()
  stopSimulation()
})
</script>

<template>
  <ToolShell :tool="tool">
    <!-- Top Tabs & Security Badge -->
    <div class="mb-3.5 flex flex-wrap items-center justify-between gap-2.5">
      <SegmentedControl v-model="prefs.tab" :options="MAIN_TABS" />

      <span class="inline-flex items-center gap-1.5 rounded-full border border-teal/25 bg-teal-soft px-3 py-1 font-mono text-[0.6875rem] font-medium text-teal">
        <Lock :size="11" />
        纯本地直连 · Key 仅存内存不落盘
      </span>
    </div>

    <!-- ================================================================== -->
    <!-- TAB 1 (DEFAULT): Interactive Protocol Anatomy                      -->
    <!-- ================================================================== -->
    <ProtocolAnatomyView
      v-if="prefs.tab === 'learn'"
      v-model:protocol="prefs.learnProtocol"
      v-model:scenario-id="prefs.learnScenarioId"
      @watch-stream="jumpToStreamFromAnatomy"
      @send-to-parse="sendToOfflineParser"
    />

    <!-- ================================================================== -->
    <!-- TAB 2: Animated SSE Stream Simulator Stage                         -->
    <!-- ================================================================== -->
    <div v-else-if="prefs.tab === 'simulate'" class="flex flex-col gap-3">
      <!-- Single-row compact toolbar -->
      <div class="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-line bg-surface px-3.5 py-2.5 shadow-card">
        <div class="flex flex-wrap items-center gap-2">
          <SegmentedControl v-model="prefs.simProtocol" :options="PROTOCOL_OPTS" />
          <SegmentedControl v-model="prefs.simScenario" :options="SIMULATOR_SCENARIOS" />
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <label class="inline-flex items-center gap-1.5 font-mono text-[0.6875rem] text-ink-3">
            帧间隔
            <input
              v-model.number="prefs.simDelayMs"
              type="range"
              min="50"
              max="1500"
              step="50"
              class="w-24 accent-violet"
            />
            <span class="w-11 text-ink-2">{{ formatDelayLabel(prefs.simDelayMs) }}</span>
          </label>

          <button
            v-if="simRunning"
            type="button"
            class="inline-flex items-center gap-1 rounded-lg border border-danger/35 bg-danger-soft px-3 py-1.5 text-[0.75rem] font-semibold text-danger"
            @click="stopSimulation"
          >
            <Square :size="12" />
            停止 ({{ simProgress.sent }}/{{ simProgress.total }})
          </button>
          <button
            v-else
            type="button"
            class="inline-flex items-center gap-1 rounded-lg bg-violet px-3 py-1.5 text-[0.75rem] font-semibold text-white shadow-xs hover:opacity-90"
            @click="startSimulation"
          >
            <RotateCcw v-if="simRawOutput" :size="12" />
            <Play v-else :size="12" />
            {{ simRawOutput ? '重放动画' : '开始流式回放' }}
          </button>
          <button
            type="button"
            class="rounded-lg border border-line bg-surface-2 px-2.5 py-1.5 text-[0.75rem] text-ink-2 hover:text-ink"
            @click="loadFullSimInstant"
          >
            瞬间展开
          </button>
          <button
            type="button"
            class="inline-flex items-center gap-1 rounded-lg border border-line bg-surface-2 px-2.5 py-1.5 text-[0.75rem] text-ink-2 hover:border-violet/40 hover:text-violet"
            title="复制当前协议与场景的完整模拟 SSE 流文本"
            @click="copyFullSimulatedSse"
          >
            <Check v-if="copied === 'sim-full-sse'" :size="12" class="text-teal" />
            <Copy v-else :size="12" />
            复制全部 SSE
          </button>
        </div>
      </div>

      <!-- Fixed-height Animated Split Stage -->
      <StreamStageView
        :result="simParsed"
        :raw-text="simRawOutput"
        :streaming="simRunning"
        show-send-to-parse
        @send-to-parse="sendToOfflineParser"
      />
    </div>

    <!-- ================================================================== -->
    <!-- TAB 2: Real API Call (Auto-Collapsing Config + Live Stage)         -->
    <!-- ================================================================== -->
    <div v-else-if="prefs.tab === 'call'" class="flex flex-col gap-3">
      <!-- Collapsed Compact Summary Bar when running/viewing result -->
      <div
        v-if="!callFormOpen"
        class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface px-3.5 py-2.5 shadow-card"
      >
        <div class="flex flex-wrap items-center gap-2 font-mono text-[0.75rem]">
          <span class="rounded bg-violet-soft px-2 py-0.5 font-semibold text-violet">
            {{ PROTOCOL_LABELS[prefs.callProtocol] }}
          </span>
          <span class="font-semibold text-ink">{{ prefs.model }}</span>
          <span class="max-w-[260px] truncate text-ink-3">{{ prefs.endpoint }}</span>
        </div>

        <div class="flex items-center gap-2">
          <button
            v-if="callLoading"
            type="button"
            class="inline-flex items-center gap-1 rounded-lg border border-danger/35 bg-danger-soft px-3 py-1 text-[0.75rem] font-semibold text-danger"
            @click="stopCall"
          >
            <Square :size="12" />
            停止
          </button>
          <button
            v-else
            type="button"
            class="inline-flex items-center gap-1 rounded-lg bg-violet px-3 py-1 text-[0.75rem] font-semibold text-white hover:opacity-90"
            @click="startCall"
          >
            <RotateCcw :size="12" />
            重新调用
          </button>
          <button
            type="button"
            class="inline-flex items-center gap-1 rounded-lg border border-line bg-surface-2 px-2.5 py-1 text-[0.75rem] text-ink-2 hover:text-ink"
            @click="callFormOpen = true"
          >
            <Settings2 :size="12" />
            修改配置
          </button>
        </div>
      </div>

      <!-- Expandable Config Form -->
      <section v-else class="rounded-xl border border-line bg-surface p-4 shadow-card">
        <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div class="flex flex-wrap items-center gap-1.5">
            <span class="mr-1 font-mono text-[0.6875rem] uppercase tracking-wider text-ink-3">预设</span>
            <button
              v-for="p in PROVIDER_PRESETS"
              :key="p.id"
              type="button"
              class="rounded-md border px-2 py-0.5 text-[0.7188rem] font-medium transition-colors"
              :class="
                prefs.endpoint === p.endpoint && prefs.callProtocol === p.protocol
                  ? 'border-violet/40 bg-violet-soft text-violet'
                  : 'border-line bg-surface-2 text-ink-2 hover:text-ink'
              "
              :title="p.note"
              @click="applyPreset(p)"
            >
              {{ p.name }}
            </button>
          </div>
          <div class="flex items-center gap-1.5">
            <button
              type="button"
              class="inline-flex items-center gap-1 rounded-md border border-line bg-surface-2 px-2 py-1 text-[0.7188rem] text-ink-2 hover:text-ink"
              @click="showRequestPreview = !showRequestPreview"
            >
              <Code2 :size="12" />
              请求体
            </button>
            <button
              type="button"
              class="inline-flex items-center gap-1 rounded-md border border-line bg-surface-2 px-2 py-1 text-[0.7188rem] text-ink-2 hover:text-ink"
              @click="copyEquivalentCurl"
            >
              <TerminalSquare :size="12" />
              cURL
            </button>
            <button
              v-if="callRawResponse"
              type="button"
              class="inline-flex items-center gap-1 rounded-md border border-line bg-surface-2 px-2 py-1 text-[0.7188rem] text-ink-3 hover:text-ink"
              @click="callFormOpen = false"
            >
              <ChevronUp :size="12" />
              收起
            </button>
          </div>
        </div>

        <div class="mb-3">
          <SegmentedControl v-model="prefs.callProtocol" :options="PROTOCOL_OPTS" />
        </div>

        <div class="grid grid-cols-1 gap-2.5 md:grid-cols-12">
          <div class="md:col-span-6">
            <label class="mb-1 block font-mono text-[0.6875rem] text-ink-3">API Endpoint URL</label>
            <input
              v-model="prefs.endpoint"
              type="text"
              spellcheck="false"
              placeholder="https://api.openai.com/v1/chat/completions"
              class="w-full rounded-lg border border-line bg-surface-2 px-3 py-1.5 font-mono text-[0.75rem] text-ink outline-none focus:border-violet/50 focus:bg-surface"
            />
          </div>
          <div class="md:col-span-3">
            <label class="mb-1 block font-mono text-[0.6875rem] text-ink-3">Model</label>
            <input
              v-model="prefs.model"
              type="text"
              spellcheck="false"
              class="w-full rounded-lg border border-line bg-surface-2 px-3 py-1.5 font-mono text-[0.75rem] text-ink outline-none focus:border-violet/50 focus:bg-surface"
            />
          </div>
          <div class="md:col-span-3">
            <label class="mb-1 block font-mono text-[0.6875rem] text-ink-3">API Key（仅内存）</label>
            <div class="relative">
              <input
                v-model="apiKey"
                :type="showApiKey ? 'text' : 'password'"
                autocomplete="off"
                spellcheck="false"
                placeholder="sk-... / Ollama 可留空"
                class="w-full rounded-lg border border-line bg-surface-2 py-1.5 pr-8 pl-3 font-mono text-[0.75rem] text-ink outline-none focus:border-violet/50 focus:bg-surface"
              />
              <button
                type="button"
                class="absolute top-1/2 right-2 -translate-y-1/2 text-ink-3 hover:text-ink"
                @click="showApiKey = !showApiKey"
              >
                <EyeOff v-if="showApiKey" :size="13" />
                <Eye v-else :size="13" />
              </button>
            </div>
          </div>
        </div>

        <div class="mt-2.5 grid grid-cols-1 gap-2.5 md:grid-cols-12">
          <div class="md:col-span-4">
            <label class="mb-1 block font-mono text-[0.6875rem] text-ink-3">System Prompt（可选）</label>
            <textarea
              v-model="prefs.systemPrompt"
              rows="2"
              class="w-full resize-y rounded-lg border border-line bg-surface-2 px-3 py-1.5 text-[0.75rem] text-ink outline-none focus:border-violet/50 focus:bg-surface"
            />
          </div>
          <div class="md:col-span-8">
            <label class="mb-1 block font-mono text-[0.6875rem] text-ink-3">User Prompt</label>
            <textarea
              v-model="prefs.userPrompt"
              rows="2"
              class="w-full resize-y rounded-lg border border-line bg-surface-2 px-3 py-1.5 text-[0.75rem] text-ink outline-none focus:border-violet/50 focus:bg-surface"
            />
          </div>
        </div>

        <div class="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2.5">
          <div class="flex flex-wrap items-center gap-4 text-[0.75rem] text-ink-2">
            <label class="inline-flex cursor-pointer items-center gap-1.5">
              <input v-model="prefs.stream" type="checkbox" class="accent-violet" />
              Stream 流式 (SSE)
            </label>
            <label class="inline-flex cursor-pointer items-center gap-1.5">
              <input v-model="prefs.includeSampleTool" type="checkbox" class="accent-violet" />
              附带 get_weather 工具
            </label>
            <label class="inline-flex items-center gap-1 font-mono text-[0.6875rem]">
              max_tokens
              <input
                v-model.number="prefs.maxTokens"
                type="number"
                min="16"
                max="32768"
                class="w-18 rounded border border-line bg-surface-2 px-1.5 py-0.5 text-center text-ink outline-none"
              />
            </label>
          </div>

          <button
            type="button"
            class="inline-flex items-center gap-1.5 rounded-lg bg-violet px-4 py-1.5 text-[0.7813rem] font-semibold text-white shadow-xs hover:opacity-90"
            @click="startCall"
          >
            <Send :size="13" />
            发起调用并实时解析
          </button>
        </div>

        <div v-if="showRequestPreview" class="mt-3 border-t border-line pt-3">
          <CodeEditor :model-value="requestPreviewJson" lang="json" readonly />
        </div>
      </section>

      <div
        v-if="callError"
        class="rounded-xl border border-danger/35 bg-danger-soft/70 px-4 py-2.5 font-mono text-[0.75rem] text-danger"
      >
        {{ callError }}
      </div>

      <StreamStageView
        v-if="callRawResponse || callLoading"
        :result="callParsed"
        :raw-text="callRawResponse"
        :metrics="callMetrics"
        :streaming="callLoading"
        show-send-to-parse
        @send-to-parse="sendToOfflineParser"
      />
    </div>

    <!-- ================================================================== -->
    <!-- TAB 4: Offline SSE / JSON Parser & Protocol Converter              -->
    <!-- ================================================================== -->
    <div v-else class="flex flex-col gap-3">
      <section class="rounded-xl border border-line bg-surface p-3 shadow-card">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            class="flex items-center gap-1.5 font-mono text-[0.7188rem] font-semibold text-ink-2 hover:text-ink"
            @click="parseInputOpen = !parseInputOpen"
          >
            <ChevronDown v-if="parseInputOpen" :size="14" />
            <ChevronUp v-else :size="14" />
            粘贴原始 SSE / JSON 报文（{{ parseInput.length }} 字符）
          </button>

          <div class="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              class="rounded border border-line bg-surface-2 px-2 py-0.5 text-[0.6875rem] text-ink-2 hover:text-ink"
              @click="loadParseSample('openai-chat', 'thinking')"
            >
              OpenAI 思考流
            </button>
            <button
              type="button"
              class="rounded border border-line bg-surface-2 px-2 py-0.5 text-[0.6875rem] text-ink-2 hover:text-ink"
              @click="loadParseSample('anthropic', 'tool_call')"
            >
              Anthropic 工具流
            </button>
            <button
              type="button"
              class="rounded border border-line bg-surface-2 px-2 py-0.5 text-[0.6875rem] text-ink-2 hover:text-ink"
              @click="loadParseSample('openai-responses', 'text')"
            >
              Responses 流
            </button>
            <span class="mx-0.5 text-line-strong">|</span>
            <button
              type="button"
              class="inline-flex items-center gap-1 rounded border border-violet/30 bg-violet-soft px-2 py-0.5 font-mono text-[0.6875rem] text-violet"
              @click="runConvert('openai-chat')"
            >
              <ArrowLeftRight :size="10" />
              转 OpenAI
            </button>
            <button
              type="button"
              class="inline-flex items-center gap-1 rounded border border-violet/30 bg-violet-soft px-2 py-0.5 font-mono text-[0.6875rem] text-violet"
              @click="runConvert('anthropic')"
            >
              <ArrowLeftRight :size="10" />
              转 Anthropic
            </button>
          </div>
        </div>

        <textarea
          v-if="parseInputOpen"
          v-model="parseInput"
          rows="5"
          spellcheck="false"
          placeholder="粘贴 event: content_block_delta / data: {...} 流式文本，或完整 JSON 请求/响应体…"
          class="mt-2.5 w-full resize-y rounded-lg border border-line bg-surface-2/60 p-2.5 font-mono text-[0.7188rem] leading-relaxed text-ink outline-none focus:border-violet/50"
        />

        <p v-if="convertError" class="mt-2 font-mono text-[0.7188rem] text-danger">{{ convertError }}</p>
      </section>

      <section v-if="convertedOutput" class="rounded-xl border border-violet/30 bg-surface p-3 shadow-card">
        <div class="mb-2 flex items-center justify-between gap-2">
          <span class="font-mono text-[0.7188rem] font-semibold text-violet">{{ convertedSummary }}</span>
          <button
            type="button"
            class="inline-flex items-center gap-1 rounded border border-line bg-surface-2 px-2 py-0.5 font-mono text-[0.6875rem] text-ink-2 hover:text-ink"
            @click="copyText(convertedOutput, 'conv-out', '已复制转换结果')"
          >
            <Check v-if="copied === 'conv-out'" :size="11" class="text-teal" />
            <Copy v-else :size="11" />
            复制 JSON
          </button>
        </div>
        <CodeEditor :model-value="convertedOutput" lang="json" readonly />
      </section>

      <StreamStageView
        v-if="parseInput.trim()"
        :result="offlineParsed"
        :raw-text="parseInput"
      />
    </div>
  </ToolShell>
</template>
