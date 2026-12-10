<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { marked } from 'marked'
import DOMPurify from 'dompurify'
import {
  AlertTriangle,
  Brain,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  FileCode2,
  Radio,
  Timer,
  Wrench,
  X,
} from 'lucide-vue-next'
import type { CallMetrics, FrameKind, ParsedLlmResult, ParsedSseFrame } from './types'
import { useToast } from '@/core/composables/useToast'

const props = defineProps<{
  result: ParsedLlmResult
  rawText: string
  metrics?: CallMetrics | null
  streaming?: boolean
  showSendToParse?: boolean
}>()

const emit = defineEmits<{
  'send-to-parse': [raw: string]
}>()

const { toast } = useToast()

const frameListEl = ref<HTMLElement | null>(null)
const outputScrollEl = ref<HTMLElement | null>(null)

const frameFilter = ref<'all' | FrameKind>('all')
const expandedFrameIdx = ref<number | null>(null)
const hoveredFrame = ref<ParsedSseFrame | null>(null)
const showThinking = ref(true)
const renderMarkdown = ref(true)
const showRawModal = ref(false)
const copied = ref('')

// Auto-scroll both panes smoothly when streaming new frames
watch(
  () => props.result.frames.length,
  async (len) => {
    if (len === 0) {
      expandedFrameIdx.value = null
      hoveredFrame.value = null
      return
    }
    if (props.streaming) {
      await nextTick()
      if (frameListEl.value) {
        frameListEl.value.scrollTop = frameListEl.value.scrollHeight
      }
      if (outputScrollEl.value) {
        outputScrollEl.value.scrollTop = outputScrollEl.value.scrollHeight
      }
    }
  },
)

// Protocol mental model one-liner
const protocolTip = computed(() => {
  switch (props.result.protocol) {
    case 'anthropic':
      return '内容块状态机：message_start → block_start / delta / stop → message_delta → message_stop'
    case 'openai-responses':
      return '语义事件流：response.created → output_text.delta / function_call → response.completed'
    case 'openai-chat':
      return '扁平增量流：统一 data: choices[0].delta 逐片拼接 → usage → [DONE]'
    default:
      return '自动识别 OpenAI Chat / Responses / Anthropic 协议结构与流式帧'
  }
})

// Lifecycle stages for the top pipeline bar
const lifecycleStages = computed(() => {
  const frames = props.result.frames
  const hasMeta = frames.some((f) => f.kind === 'meta') || Boolean(props.result.model)
  const hasThinking = Boolean(props.result.thinking)
  const hasOutput = Boolean(props.result.content) || props.result.toolCalls.length > 0
  const hasUsage =
    props.result.usage.inputTokens !== undefined || props.result.usage.outputTokens !== undefined
  const isDone =
    frames.some((f) => f.kind === 'done') || (!props.streaming && (hasOutput || Boolean(props.result.errorMessage)))
  const lastKind = frames[frames.length - 1]?.kind

  return [
    { id: 'connect', label: '① 建连/元信息', done: hasMeta, active: props.streaming && lastKind === 'meta' },
    { id: 'thinking', label: '② 思考增量', done: hasThinking, active: props.streaming && lastKind === 'thinking' },
    {
      id: 'delta',
      label: props.result.toolCalls.length ? '③ 工具调用拼装' : '③ 文本增量',
      done: hasOutput,
      active: props.streaming && (lastKind === 'text' || lastKind === 'tool'),
    },
    { id: 'usage', label: '④ 用量统计', done: hasUsage, active: props.streaming && lastKind === 'usage' },
    { id: 'done', label: '⑤ 结束', done: isDone, active: false },
  ]
})

const filteredFrames = computed(() => {
  if (frameFilter.value === 'all') return props.result.frames
  return props.result.frames.filter((f) => f.kind === frameFilter.value)
})

const renderedMarkdownHtml = computed(() => {
  const raw = props.result.content
  if (!raw) return ''
  try {
    const html = marked.parse(raw, { async: false, gfm: true, breaks: true }) as string
    return DOMPurify.sanitize(html)
  } catch {
    return ''
  }
})

// Highlighted text slicing when user hovers a specific frame on the left
function splitForHighlight(fullText: string, target: 'thinking' | 'content' | 'tool') {
  const f = hoveredFrame.value
  if (
    !f ||
    f.deltaTarget !== target ||
    f.deltaStart === undefined ||
    f.deltaEnd === undefined ||
    f.deltaEnd <= f.deltaStart
  ) {
    return null
  }
  return {
    before: fullText.slice(0, f.deltaStart),
    mark: fullText.slice(f.deltaStart, f.deltaEnd),
    after: fullText.slice(f.deltaEnd),
  }
}

const contentHighlight = computed(() => splitForHighlight(props.result.content, 'content'))
const thinkingHighlight = computed(() => splitForHighlight(props.result.thinking, 'thinking'))

const computedTps = computed(() => {
  if (!props.metrics?.totalMs || props.metrics.totalMs <= 0) return null
  const out = props.result.usage.outputTokens
  if (out && out > 0) return (out / (props.metrics.totalMs / 1000)).toFixed(1)
  return null
})

function kindDotClass(kind: FrameKind): string {
  switch (kind) {
    case 'text':
      return 'bg-teal'
    case 'thinking':
      return 'bg-violet'
    case 'tool':
      return 'bg-amber'
    case 'usage':
      return 'bg-blue'
    case 'error':
      return 'bg-danger'
    default:
      return 'bg-ink-3'
  }
}

function kindBadgeClass(kind: FrameKind): string {
  switch (kind) {
    case 'text':
      return 'border-teal/25 bg-teal-soft text-teal'
    case 'thinking':
      return 'border-violet/25 bg-violet-soft text-violet'
    case 'tool':
      return 'border-amber/30 bg-amber-soft text-amber'
    case 'usage':
      return 'border-blue/25 bg-blue-soft text-blue'
    case 'done':
      return 'border-line bg-surface-2 text-ink-2'
    case 'error':
      return 'border-danger/30 bg-danger-soft text-danger'
    default:
      return 'border-line bg-surface-2 text-ink-3'
  }
}

function toggleFrameExpand(idx: number) {
  expandedFrameIdx.value = expandedFrameIdx.value === idx ? null : idx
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
  <div class="overflow-hidden rounded-xl border border-line bg-surface shadow-card">
    <!-- Top Lifecycle Pipeline Header -->
    <div class="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface-2/50 px-4 py-2.5">
      <div class="flex flex-wrap items-center gap-1.5">
        <template v-for="(st, i) in lifecycleStages" :key="st.id">
          <span
            class="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[0.6875rem] transition-all"
            :class="
              st.active
                ? 'border-violet bg-violet text-white shadow-xs'
                : st.done
                  ? 'border-teal/30 bg-teal-soft text-teal font-medium'
                  : 'border-line/70 bg-surface text-ink-3'
            "
          >
            <span v-if="st.active" class="h-1.5 w-1.5 animate-ping rounded-full bg-white" />
            <Check v-else-if="st.done" :size="10" />
            {{ st.label }}
          </span>
          <span v-if="i < lifecycleStages.length - 1" class="font-mono text-[0.6875rem] text-ink-3">→</span>
        </template>
      </div>

      <span class="hidden truncate font-mono text-[0.6875rem] text-ink-3 xl:inline" :title="protocolTip">
        {{ protocolTip }}
      </span>
    </div>

    <!-- Fixed-Height Split-Pane Stage (Zero Page Scroll!) -->
    <div class="grid grid-cols-1 divide-y divide-line overflow-hidden lg:h-[520px] lg:grid-cols-12 lg:divide-x lg:divide-y-0">
      <!-- LEFT PANE (45%): Live Animated SSE Frame Waterfall -->
      <div class="flex h-[360px] min-h-0 flex-col overflow-hidden lg:col-span-5 lg:h-full">
        <div class="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-line/80 bg-surface-2/25 px-3.5 py-2">
          <span class="flex items-center gap-1.5 font-mono text-[0.6875rem] font-semibold uppercase tracking-wider text-ink-2">
            <Radio :size="12" :class="streaming ? 'animate-pulse text-violet' : 'text-ink-3'" />
            SSE 帧流（{{ filteredFrames.length }}）
          </span>
          <div class="flex items-center gap-1">
            <button
              v-for="opt in [
                { v: 'all', l: '全部' },
                { v: 'text', l: '文本' },
                { v: 'thinking', l: '思考' },
                { v: 'tool', l: '工具' },
              ]"
              :key="opt.v"
              type="button"
              class="rounded border px-1.5 py-0.5 font-mono text-[0.6875rem] transition-colors"
              :class="
                frameFilter === opt.v
                  ? 'border-violet/40 bg-violet-soft text-violet font-medium'
                  : 'border-transparent text-ink-3 hover:bg-surface-2 hover:text-ink'
              "
              @click="frameFilter = opt.v as 'all' | FrameKind"
            >
              {{ opt.l }}
            </button>
            <button
              v-if="rawText"
              type="button"
              class="ml-1 inline-flex items-center gap-1 rounded border border-line bg-surface px-1.5 py-0.5 font-mono text-[0.6875rem] text-ink-2 hover:text-ink"
              title="复制当前全部 SSE 原始流"
              @click="copyText(rawText, 'stage-raw-sse', '已复制全部 SSE 流')"
            >
              <Check v-if="copied === 'stage-raw-sse'" :size="10" class="text-teal" />
              <Copy v-else :size="10" />
              复制流
            </button>
          </div>
        </div>

        <div
          ref="frameListEl"
          class="min-h-0 flex-1 space-y-1 overflow-y-auto p-2 pb-4"
          @mouseleave="hoveredFrame = null"
        >
          <div
            v-for="frame in filteredFrames"
            :key="frame.index"
            class="frame-item rounded-lg border transition-all"
            :class="
              expandedFrameIdx === frame.index
                ? 'border-violet/40 bg-violet-soft/20'
                : hoveredFrame?.index === frame.index
                  ? 'border-line-strong bg-surface-2/80'
                  : 'border-transparent hover:border-line hover:bg-surface-2/50'
            "
            @mouseenter="hoveredFrame = frame"
          >
            <button
              type="button"
              class="flex w-full items-center gap-2 px-2 py-1.5 text-left font-mono text-[0.7188rem]"
              @click="toggleFrameExpand(frame.index)"
            >
              <span class="h-1.5 w-1.5 shrink-0 rounded-full" :class="kindDotClass(frame.kind)" />
              <span class="w-6 shrink-0 text-[0.6875rem] text-ink-3">#{{ frame.index + 1 }}</span>
              <span class="shrink-0 rounded border px-1.5 py-0.2 text-[0.6875rem]" :class="kindBadgeClass(frame.kind)">
                {{ frame.event }}
              </span>
              <span class="min-w-0 flex-1 truncate text-ink-2" :title="frame.zhNote || frame.preview">
                {{ frame.zhNote || frame.preview }}
              </span>
              <ChevronDown v-if="expandedFrameIdx === frame.index" :size="12" class="shrink-0 text-ink-3" />
              <ChevronRight v-else :size="12" class="shrink-0 text-ink-3 opacity-50" />
            </button>

            <!-- Inline JSON Accordion -->
            <div v-if="expandedFrameIdx === frame.index" class="border-t border-line/70 px-2.5 py-2">
              <div class="mb-1 flex items-center justify-between">
                <span class="font-mono text-[0.6875rem] text-ink-3">原始帧 JSON</span>
                <button
                  type="button"
                  class="font-mono text-[0.6875rem] text-violet hover:underline"
                  @click.stop="copyText(frame.rawJson, `f-${frame.index}`, '已复制该帧 JSON')"
                >
                  复制
                </button>
              </div>
              <pre class="max-h-40 overflow-auto whitespace-pre-wrap break-all rounded bg-surface p-2 font-mono text-[0.6875rem] leading-relaxed text-ink-2">{{ frame.rawJson }}</pre>
            </div>
          </div>

          <div
            v-if="filteredFrames.length === 0"
            class="flex h-full items-center justify-center font-mono text-[0.75rem] text-ink-3"
          >
            等待流式帧到达…
          </div>
        </div>
      </div>

      <!-- RIGHT PANE (55%): Live Assembled Output with Cross-Highlight -->
      <div class="flex h-[420px] min-h-0 flex-col overflow-hidden lg:col-span-7 lg:h-full">
        <div class="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-line/80 bg-surface-2/25 px-4 py-2">
          <div class="flex items-center gap-2">
            <span class="font-display text-[0.7813rem] font-semibold text-ink">实时拼装视图</span>
            <span
              v-if="hoveredFrame?.deltaText"
              class="rounded bg-amber-soft px-1.5 py-0.5 font-mono text-[0.6875rem] font-medium text-amber"
            >
              高亮第 #{{ hoveredFrame.index + 1 }} 帧贡献内容
            </span>
          </div>

          <div class="flex items-center gap-1.5">
            <button
              v-if="result.content"
              type="button"
              class="rounded border border-line bg-surface px-2 py-0.5 font-mono text-[0.6875rem] text-ink-2 hover:text-ink"
              @click="renderMarkdown = !renderMarkdown"
            >
              {{ renderMarkdown ? '源码' : 'Markdown' }}
            </button>
            <button
              v-if="result.content"
              type="button"
              class="inline-flex items-center gap-1 rounded border border-line bg-surface px-2 py-0.5 font-mono text-[0.6875rem] text-ink-2 hover:text-ink"
              @click="copyText(result.content, 'stage-content', '已复制正文')"
            >
              <Check v-if="copied === 'stage-content'" :size="11" class="text-teal" />
              <Copy v-else :size="11" />
              复制
            </button>
            <button
              type="button"
              class="inline-flex items-center gap-1 rounded border border-violet/30 bg-violet-soft px-2 py-0.5 font-mono text-[0.6875rem] font-medium text-violet hover:opacity-85"
              @click="showRawModal = true"
            >
              <FileCode2 :size="11" />
              原始报文
            </button>
          </div>
        </div>

        <div ref="outputScrollEl" class="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
          <!-- Error Banner -->
          <div
            v-if="result.errorMessage"
            class="flex items-start gap-2 rounded-xl border border-danger/35 bg-danger-soft/70 p-3 text-danger"
          >
            <AlertTriangle :size="15" class="mt-0.5 shrink-0" />
            <div class="min-w-0 flex-1 break-all font-mono text-[0.75rem]">{{ result.errorMessage }}</div>
          </div>

          <!-- Thinking Block -->
          <div v-if="result.thinking" class="rounded-xl border border-violet/25 bg-violet-soft/25 p-3">
            <button
              type="button"
              class="flex w-full items-center justify-between font-display text-[0.7813rem] font-semibold text-violet"
              @click="showThinking = !showThinking"
            >
              <span class="flex items-center gap-1.5">
                <ChevronDown v-if="showThinking" :size="13" />
                <ChevronRight v-else :size="13" />
                <Brain :size="13" />
                思考过程（{{ result.thinking.length }} 字）
              </span>
              <span v-if="streaming && !result.content && !result.toolCalls.length" class="font-mono text-[0.6875rem] opacity-80">
                思考中…
              </span>
            </button>

            <div
              v-if="showThinking"
              class="mt-2 whitespace-pre-wrap break-words rounded-lg border border-violet/15 bg-surface/85 p-2.5 font-mono text-[0.75rem] leading-relaxed text-ink-2"
            >
              <template v-if="thinkingHighlight">
                <span>{{ thinkingHighlight.before }}</span>
                <mark class="rounded bg-violet/25 px-0.5 text-ink">{{ thinkingHighlight.mark }}</mark>
                <span>{{ thinkingHighlight.after }}</span>
              </template>
              <template v-else>
                {{ result.thinking }}<span v-if="streaming && !result.content && !result.toolCalls.length" class="typing-cursor">▌</span>
              </template>
            </div>
          </div>

          <!-- Main Assistant Content -->
          <div v-if="result.content" class="rounded-xl border border-line/70 bg-surface-2/30 p-3.5">
            <!-- When hovering a content frame OR in raw mode: show exact character highlight -->
            <div
              v-if="contentHighlight || !renderMarkdown"
              class="whitespace-pre-wrap break-words font-mono text-[0.7813rem] leading-relaxed text-ink"
            >
              <template v-if="contentHighlight">
                <span>{{ contentHighlight.before }}</span>
                <mark class="rounded bg-amber/35 px-0.5 font-semibold text-ink">{{ contentHighlight.mark }}</mark>
                <span>{{ contentHighlight.after }}</span>
              </template>
              <template v-else>
                {{ result.content }}<span v-if="streaming" class="typing-cursor">▌</span>
              </template>
            </div>

            <!-- Rendered Markdown with live typing indicator -->
            <div v-else class="llm-md text-[0.8438rem] leading-relaxed text-ink">
              <div v-html="renderedMarkdownHtml" />
              <span v-if="streaming" class="typing-cursor ml-0.5 inline-block text-violet">▌</span>
            </div>
          </div>

          <!-- Tool Calls Live Assembly -->
          <div v-if="result.toolCalls.length" class="space-y-2.5">
            <div
              v-for="tc in result.toolCalls"
              :key="tc.id"
              class="rounded-xl border border-amber/30 bg-amber-soft/20 p-3"
            >
              <div class="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div class="flex items-center gap-2 font-mono text-[0.75rem]">
                  <Wrench :size="13" class="text-amber" />
                  <span class="font-semibold text-ink">{{ tc.name || '(解析中…)' }}</span>
                  <span class="text-[0.6875rem] text-ink-3">{{ tc.id }}</span>
                </div>
                <button
                  type="button"
                  class="rounded border border-line bg-surface px-2 py-0.5 font-mono text-[0.6875rem] text-ink-2 hover:text-ink"
                  @click="copyText(tc.argumentsParsed ? JSON.stringify(tc.argumentsParsed, null, 2) : tc.argumentsRaw, `tc-${tc.id}`, '已复制工具参数')"
                >
                  复制参数
                </button>
              </div>
              <pre class="overflow-x-auto whitespace-pre-wrap break-all rounded-lg border border-line bg-surface p-2.5 font-mono text-[0.7188rem] leading-relaxed text-ink"><template v-if="hoveredFrame?.deltaTarget === 'tool' && hoveredFrame.deltaStart !== undefined && hoveredFrame.deltaEnd !== undefined"><span>{{ tc.argumentsRaw.slice(0, hoveredFrame.deltaStart) }}</span><mark class="rounded bg-amber/35 px-0.5 font-semibold text-ink">{{ tc.argumentsRaw.slice(hoveredFrame.deltaStart, hoveredFrame.deltaEnd) }}</mark><span>{{ tc.argumentsRaw.slice(hoveredFrame.deltaEnd) }}</span></template><template v-else>{{ tc.argumentsParsed ? JSON.stringify(tc.argumentsParsed, null, 2) : (tc.argumentsRaw || '{}') }}<span v-if="streaming" class="typing-cursor">▌</span></template></pre>
            </div>
          </div>

          <!-- Empty State inside Stage -->
          <div
            v-if="!result.thinking && !result.content && !result.toolCalls.length && !result.errorMessage"
            class="flex h-full min-h-[260px] flex-col items-center justify-center text-center font-mono text-[0.75rem] text-ink-3"
          >
            <p>左侧每收到一帧 SSE，右侧将同步动画拼装出最终结果</p>
            <p class="mt-1 text-[0.6875rem] opacity-75">悬停左侧任意一帧，可高亮该帧在右侧对应的增量片段</p>
          </div>
        </div>
      </div>
    </div>

    <!-- Bottom Single-Line Compact Metrics Bar -->
    <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 border-t border-line bg-surface-2/40 px-4 py-2 font-mono text-[0.6875rem] text-ink-2">
      <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span class="font-semibold text-violet">{{ result.protocolLabel }}</span>
        <span v-if="result.model" class="text-ink">{{ result.model }}</span>
        <span v-if="result.finishReason" class="rounded bg-teal-soft px-1.5 py-0.2 text-teal">{{ result.finishReason }}</span>
      </div>

      <div class="flex flex-wrap items-center gap-x-3.5 gap-y-1">
        <span v-if="result.usage.inputTokens !== undefined">In: <strong class="text-ink">{{ result.usage.inputTokens }}</strong></span>
        <span v-if="result.usage.outputTokens !== undefined">Out: <strong class="text-ink">{{ result.usage.outputTokens }}</strong></span>
        <span v-if="result.usage.reasoningTokens">Think: <strong class="text-violet">{{ result.usage.reasoningTokens }}</strong></span>
        <span v-if="result.usage.cacheReadTokens">Cache: <strong class="text-teal">{{ result.usage.cacheReadTokens }}</strong></span>
        <span v-if="metrics?.ttftMs !== null && metrics?.ttftMs !== undefined" class="inline-flex items-center gap-1">
          <Timer :size="11" />
          TTFT {{ metrics.ttftMs }}ms
        </span>
        <span v-if="metrics?.totalMs">{{ (metrics.totalMs / 1000).toFixed(2) }}s</span>
        <span v-if="computedTps" class="text-blue">{{ computedTps }} tok/s</span>
      </div>
    </div>

    <!-- Raw SSE / JSON Wire Modal -->
    <Teleport to="body">
      <div
        v-if="showRawModal"
        class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
        @click.self="showRawModal = false"
      >
        <div class="flex max-h-[82vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl">
          <div class="flex items-center justify-between border-b border-line bg-surface-2/50 px-4 py-3">
            <div class="flex items-center gap-2">
              <FileCode2 :size="16" class="text-violet" />
              <span class="font-display text-[0.875rem] font-semibold text-ink">完整原始 SSE / JSON 报文</span>
              <span class="rounded border border-line bg-surface px-2 py-0.5 font-mono text-[0.6875rem] text-ink-3">
                {{ rawText.length }} 字符 · {{ result.frames.length }} 帧
              </span>
            </div>
            <div class="flex items-center gap-2">
              <button
                v-if="showSendToParse"
                type="button"
                class="rounded-lg border border-violet/30 bg-violet-soft px-2.5 py-1 font-mono text-[0.7188rem] text-violet hover:opacity-85"
                @click="showRawModal = false; emit('send-to-parse', rawText)"
              >
                送入离线解析与互转 →
              </button>
              <button
                type="button"
                class="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1 font-mono text-[0.7188rem] text-ink-2 hover:text-ink"
                @click="copyText(rawText, 'modal-raw', '已复制完整原始报文')"
              >
                <Check v-if="copied === 'modal-raw'" :size="12" class="text-teal" />
                <Copy v-else :size="12" />
                复制全部
              </button>
              <button
                type="button"
                class="rounded-lg p-1 text-ink-3 hover:bg-surface-2 hover:text-ink"
                @click="showRawModal = false"
              >
                <X :size="16" />
              </button>
            </div>
          </div>

          <pre class="flex-1 overflow-auto whitespace-pre-wrap break-all bg-surface-2/30 p-4 font-mono text-[0.7188rem] leading-relaxed text-ink-2">{{ rawText }}</pre>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
@keyframes frameEnter {
  0% {
    opacity: 0;
    transform: translateY(6px);
    background-color: color-mix(in srgb, var(--violet) 16%, transparent);
  }
  100% {
    opacity: 1;
    transform: translateY(0);
    background-color: transparent;
  }
}

.frame-item {
  animation: frameEnter 0.24s ease-out;
}

@keyframes cursorBlink {
  0%, 49% {
    opacity: 1;
  }
  50%, 100% {
    opacity: 0;
  }
}

.typing-cursor {
  animation: cursorBlink 0.8s infinite;
}

.llm-md :deep(p) {
  margin: 0.45em 0;
}
.llm-md :deep(p:first-child) {
  margin-top: 0;
}
.llm-md :deep(p:last-child) {
  margin-bottom: 0;
}
.llm-md :deep(ol),
.llm-md :deep(ul) {
  margin: 0.5em 0;
  padding-left: 1.4em;
}
.llm-md :deep(ol) {
  list-style-type: decimal;
}
.llm-md :deep(ul) {
  list-style-type: disc;
}
.llm-md :deep(li) {
  margin: 0.25em 0;
}
.llm-md :deep(strong) {
  font-weight: 600;
  color: var(--ink);
}
.llm-md :deep(code) {
  font-family: var(--font-mono);
  font-size: 0.88em;
  padding: 0.12em 0.38em;
  border-radius: 5px;
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--violet);
}
.llm-md :deep(pre) {
  margin: 0.65em 0;
  padding: 0.75em 0.9em;
  overflow-x: auto;
  border-radius: 8px;
  border: 1px solid var(--line);
  background: var(--surface);
}
.llm-md :deep(pre code) {
  padding: 0;
  border: none;
  background: transparent;
  color: var(--ink);
}
.llm-md :deep(blockquote) {
  margin: 0.5em 0;
  padding-left: 0.85em;
  border-left: 3px solid var(--line-strong);
  color: var(--ink-2);
}
</style>
