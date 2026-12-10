<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  AlertTriangle,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  Cpu,
  Flame,
  Gauge,
  Lock,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-vue-next'
import ToolShell from '@/components/tool-kit/ToolShell.vue'
import SegmentedControl from '@/components/tool-kit/SegmentedControl.vue'
import ToggleSwitch from '@/components/tool-kit/ToggleSwitch.vue'
import { getTool } from '@/core/registry/tools'
import {
  STAGE_META,
  parseGfxInfo,
  type BottleneckStage,
  type FrameBreakdown,
} from './jank/gfxinfoParser'
import { parseAnrTraces, type ThreadState } from './jank/anrParser'
import {
  ADB_ANR_COMMANDS,
  ADB_GFXINFO_COMMANDS,
  SAMPLE_ANR_TRACES,
  SAMPLE_GFXINFO_FRAMESTATS,
} from './jank/samples'

const tool = getTool('jank-anr')!

const mode = ref<'gfxinfo' | 'anr'>('gfxinfo')
const showAdbHelp = ref(false)
const copiedKey = ref('')
const isDragging = ref(false)

// ---- Mode 1: gfxinfo framestats ----
const gfxRawText = ref('')
const targetFps = ref<60 | 90 | 120>(60)
const onlyJankyFrames = ref(false)
const selectedFrameIndex = ref<number | null>(null)
const gfxFileInputRef = ref<HTMLInputElement | null>(null)

const budgetMs = computed(() => Math.round((1000 / targetFps.value) * 100) / 100)
const gfxAnalysis = computed(() => parseGfxInfo(gfxRawText.value, targetFps.value))

const displayedFrames = computed(() => {
  const all = gfxAnalysis.value.frames
  if (!onlyJankyFrames.value) return all
  return all.filter((f) => f.totalMs > budgetMs.value)
})

const topSlowFrames = computed(() =>
  [...gfxAnalysis.value.frames]
    .sort((a, b) => b.totalMs - a.totalMs)
    .slice(0, 10),
)

const selectedFrame = computed<FrameBreakdown | null>(() => {
  if (!gfxAnalysis.value.frames.length) return null
  if (selectedFrameIndex.value !== null) {
    const found = gfxAnalysis.value.frames.find((f) => f.index === selectedFrameIndex.value)
    if (found) return found
  }
  return topSlowFrames.value[0] ?? gfxAnalysis.value.frames[0] ?? null
})

// Chart geometry
const CHART_H = 210
const chartMaxMs = computed(() => {
  const maxVal = displayedFrames.value.reduce((m, f) => Math.max(m, f.totalMs), 0)
  return Math.max(budgetMs.value * 1.6, Math.ceil(maxVal * 1.12))
})

function msToY(ms: number): number {
  const ratio = Math.min(1, Math.max(0, ms / chartMaxMs.value))
  return Math.round((1 - ratio) * (CHART_H - 16) + 8)
}

function msToH(ms: number): number {
  if (ms <= 0) return 0
  return Math.max(1, Math.round((ms / chartMaxMs.value) * (CHART_H - 16)))
}

const stageOrder: BottleneckStage[] = ['vsync', 'input-anim', 'ui-draw', 'sync-upload', 'gpu-swap']

function frameStackedSegments(f: FrameBreakdown) {
  const vals: Record<BottleneckStage, number> = {
    vsync: f.vsyncDelayMs,
    'input-anim': f.inputAnimMs,
    'ui-draw': f.uiDrawMs,
    'sync-upload': f.syncUploadMs,
    'gpu-swap': f.gpuSwapMs,
  }
  let yBottom = CHART_H - 8
  const segs: Array<{ stage: BottleneckStage; y: number; h: number; color: string }> = []
  for (const st of stageOrder) {
    const h = msToH(vals[st])
    if (h > 0) {
      yBottom -= h
      segs.push({ stage: st, y: Math.max(4, yBottom), h, color: STAGE_META[st].color })
    }
  }
  return segs
}

// ---- Mode 2: ANR traces.txt ----
const anrRawText = ref('')
const businessPkg = ref('')
const threadStateFilter = ref<'all' | ThreadState>('all')
const threadQuery = ref('')
const expandedThreads = ref<Record<number, boolean>>({})
const anrFileInputRef = ref<HTMLInputElement | null>(null)

const anrAnalysis = computed(() => parseAnrTraces(anrRawText.value, businessPkg.value))

watch(
  () => anrAnalysis.value,
  (res) => {
    if (res.processName && !businessPkg.value) {
      businessPkg.value = res.processName
    }
    const next: Record<number, boolean> = {}
    if (res.mainThread) next[res.mainThread.tid] = true
    if (res.lockChain?.blockerThread) next[res.lockChain.blockerThread.tid] = true
    expandedThreads.value = next
  },
)

const filteredThreads = computed(() => {
  const q = threadQuery.value.trim().toLowerCase()
  return anrAnalysis.value.threads.filter((t) => {
    if (threadStateFilter.value !== 'all' && t.state !== threadStateFilter.value) return false
    if (!q) return true
    if (t.name.toLowerCase().includes(q)) return true
    return t.frames.some((f) => f.raw.toLowerCase().includes(q))
  })
})

function toggleThread(tid: number) {
  expandedThreads.value = {
    ...expandedThreads.value,
    [tid]: !expandedThreads.value[tid],
  }
}

function threadStateBadge(state: ThreadState): string {
  if (state === 'Blocked') return 'border-rose/35 bg-rose/10 text-rose'
  if (state === 'Runnable') return 'border-teal/30 bg-teal-soft text-teal'
  if (state === 'Native') return 'border-blue/30 bg-blue-soft text-blue'
  if (state === 'Waiting' || state === 'TimedWaiting') return 'border-amber/35 bg-amber/10 text-amber'
  return 'border-line bg-surface-2 text-ink-3'
}

// ---- Shared Actions ----
function flashCopy(key: string) {
  copiedKey.value = key
  setTimeout(() => {
    if (copiedKey.value === key) copiedKey.value = ''
  }, 1500)
}

async function copyText(text: string, key: string) {
  try {
    await navigator.clipboard.writeText(text)
    flashCopy(key)
  } catch {
    // ignore
  }
}

function loadSample() {
  if (mode.value === 'gfxinfo') {
    gfxRawText.value = SAMPLE_GFXINFO_FRAMESTATS
    selectedFrameIndex.value = null
  } else {
    anrRawText.value = SAMPLE_ANR_TRACES
    businessPkg.value = 'com.example.device'
  }
}

function clearCurrent() {
  if (mode.value === 'gfxinfo') {
    gfxRawText.value = ''
    selectedFrameIndex.value = null
  } else {
    anrRawText.value = ''
    businessPkg.value = ''
  }
}

async function handleFileUpload(file: File) {
  const text = await file.text()
  if (
    text.includes('---PROFILEDATA---') ||
    text.includes('Total frames rendered:') ||
    text.includes('Flags,IntendedVsync,')
  ) {
    mode.value = 'gfxinfo'
    gfxRawText.value = text
    selectedFrameIndex.value = null
  } else if (/^"[^"]+"\s+.*tid=\d+/m.test(text) || text.includes('DALVIK THREADS')) {
    mode.value = 'anr'
    anrRawText.value = text
  } else if (mode.value === 'gfxinfo') {
    gfxRawText.value = text
  } else {
    anrRawText.value = text
  }
}

function onFileChange(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  if (file) void handleFileUpload(file)
  input.value = ''
}

function onDropFile(e: DragEvent) {
  isDragging.value = false
  const file = e.dataTransfer?.files?.[0]
  if (file) void handleFileUpload(file)
}
</script>

<template>
  <ToolShell :tool="tool">
    <!-- Top Mode & Actions Bar -->
    <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
      <SegmentedControl
        v-model="mode"
        :options="[
          { value: 'gfxinfo', label: '掉帧瀑布图 (gfxinfo)' },
          { value: 'anr', label: 'ANR / 线程堆栈 (traces.txt)' },
        ]"
      />

      <div class="flex flex-wrap items-center gap-2">
        <input
          ref="gfxFileInputRef"
          type="file"
          accept=".txt,.log,.csv"
          class="hidden"
          @change="onFileChange"
        />
        <input
          ref="anrFileInputRef"
          type="file"
          accept=".txt,.log,.trace"
          class="hidden"
          @change="onFileChange"
        />
        <button
          class="inline-flex items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-[0.7813rem] font-medium text-white shadow-sm hover:opacity-90"
          @click="mode === 'gfxinfo' ? gfxFileInputRef?.click() : anrFileInputRef?.click()"
        >
          <Upload :size="14" />
          导入日志文件
        </button>
        <button
          class="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface px-3 py-2 text-[0.7813rem] font-medium text-ink-2 hover:border-accent/40 hover:text-accent-ink"
          @click="loadSample"
        >
          <Sparkles :size="13" />
          加载示例数据
        </button>
        <button
          class="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface px-3 py-2 text-[0.75rem] text-ink-2 hover:border-accent/40 hover:text-accent-ink"
          @click="showAdbHelp = !showAdbHelp"
        >
          <Code2 :size="13" />
          ADB 采集命令
          <ChevronUp v-if="showAdbHelp" :size="13" />
          <ChevronDown v-else :size="13" />
        </button>
        <button
          v-if="(mode === 'gfxinfo' && gfxRawText) || (mode === 'anr' && anrRawText)"
          class="inline-flex items-center gap-1 rounded-xl border border-line bg-surface px-2.5 py-2 text-[0.75rem] text-ink-3 hover:border-rose/40 hover:text-rose"
          @click="clearCurrent"
        >
          <Trash2 :size="13" />
        </button>
      </div>
    </div>

    <!-- Collapsible ADB Capture Guide -->
    <section
      v-if="showAdbHelp"
      class="mb-4 rounded-2xl border border-line bg-surface p-4 shadow-card"
    >
      <div class="mb-2 flex items-center justify-between">
        <span class="font-mono text-[0.75rem] font-semibold text-ink">
          {{ mode === 'gfxinfo' ? '采集逐帧 framestats 命令' : '采集 ANR / 线程堆栈命令' }}
        </span>
        <button
          class="inline-flex items-center gap-1 rounded-lg border border-line bg-surface-2 px-2.5 py-1 text-[0.7188rem] text-ink-2 hover:border-accent/40 hover:text-accent-ink"
          @click="copyText(mode === 'gfxinfo' ? ADB_GFXINFO_COMMANDS : ADB_ANR_COMMANDS, 'adb')"
        >
          <Check v-if="copiedKey === 'adb'" :size="12" class="text-teal" />
          <Copy v-else :size="12" />
          {{ copiedKey === 'adb' ? '已复制命令' : '复制命令' }}
        </button>
      </div>
      <pre class="overflow-x-auto rounded-xl border border-line bg-surface-2 p-3 font-mono text-[0.75rem] leading-relaxed text-ink">{{
        mode === 'gfxinfo' ? ADB_GFXINFO_COMMANDS : ADB_ANR_COMMANDS
      }}</pre>
    </section>

    <!-- ==================== MODE 1: GFXINFO FRAMESTATS ==================== -->
    <div v-if="mode === 'gfxinfo'" class="space-y-4">
      <!-- Empty / Paste Input -->
      <section
        v-if="!gfxRawText.trim()"
        class="rounded-2xl border-2 border-dashed p-6 transition-colors"
        :class="isDragging ? 'border-accent bg-accent-soft/40' : 'border-line-2 bg-surface'"
        @dragover.prevent="isDragging = true"
        @dragleave.prevent="isDragging = false"
        @drop.prevent="onDropFile"
      >
        <div class="text-center">
          <span class="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-soft text-accent-ink">
            <Gauge :size="24" />
          </span>
          <h2 class="font-display text-[1rem] font-bold text-ink">
            拖入或粘贴 <code class="font-mono">dumpsys gfxinfo &lt;pkg&gt; framestats</code> 输出
          </h2>
          <p class="mt-1.5 text-[0.7813rem] text-ink-3">
            自动拆解每帧 Vsync 延迟 / Input / 主线程 Layout+Draw / Sync 上传 / GPU 渲染 6 阶段耗时
          </p>
        </div>
        <textarea
          v-model="gfxRawText"
          rows="5"
          class="mt-4 w-full resize-y rounded-xl border border-line bg-surface-2 p-3 font-mono text-[0.75rem] text-ink outline-none placeholder:text-ink-3 focus:border-accent/50"
          placeholder="在此粘贴 dumpsys gfxinfo <pkg> framestats 原始输出，或点击上方「加载示例数据」…"
        />
      </section>

      <!-- Analyzed GfxInfo Dashboard -->
      <template v-else>
        <!-- Diagnosis Banner & FPS Selector -->
        <section class="rounded-2xl border border-line bg-surface p-4 shadow-card">
          <div class="flex flex-wrap items-start justify-between gap-3">
            <div class="min-w-0 flex-1">
              <div class="flex items-center gap-2">
                <Flame
                  :size="16"
                  :class="gfxAnalysis.stats.jankyRate > 10 ? 'text-rose' : gfxAnalysis.stats.jankyRate > 3 ? 'text-amber' : 'text-teal'"
                />
                <h3 class="font-display text-[0.875rem] font-bold text-ink">卡顿根因诊断</h3>
              </div>
              <p class="mt-1 text-[0.8125rem] leading-relaxed text-ink-2">{{ gfxAnalysis.stats.diagnosis }}</p>
            </div>

            <div class="flex flex-wrap items-center gap-2">
              <div class="flex rounded-lg border border-line bg-surface-2 p-0.5 font-mono text-[0.7188rem]">
                <button
                  v-for="fps in ([60, 90, 120] as const)"
                  :key="fps"
                  class="rounded-md px-2.5 py-1 transition-colors"
                  :class="
                    targetFps === fps
                      ? 'bg-surface font-semibold text-accent-ink shadow-sm'
                      : 'text-ink-3 hover:text-ink'
                  "
                  @click="targetFps = fps"
                >
                  {{ fps }} FPS
                </button>
              </div>
            </div>
          </div>
        </section>

        <!-- 4 KPI Cards -->
        <div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div class="rounded-2xl border border-line bg-surface p-4 shadow-card">
            <div class="text-[0.75rem] text-ink-3">掉帧率 (&gt;{{ budgetMs }}ms)</div>
            <div class="mt-1.5 flex items-baseline gap-1.5">
              <span
                class="font-display text-3xl font-bold"
                :class="
                  gfxAnalysis.stats.jankyRate > 10
                    ? 'text-rose'
                    : gfxAnalysis.stats.jankyRate > 3
                      ? 'text-amber'
                      : 'text-teal'
                "
              >
                {{ gfxAnalysis.stats.jankyRate }}%
              </span>
            </div>
            <p class="mt-1 font-mono text-[0.6875rem] text-ink-3">
              {{ gfxAnalysis.stats.jankyCount }} / {{ gfxAnalysis.stats.totalFrames }} 帧
              <span v-if="gfxAnalysis.stats.frozenCount" class="text-rose">
                · 冻帧 {{ gfxAnalysis.stats.frozenCount }}
              </span>
            </p>
          </div>

          <div class="rounded-2xl border border-line bg-surface p-4 shadow-card">
            <div class="text-[0.75rem] text-ink-3">P50 / P90 / P99</div>
            <div class="mt-2 font-mono text-[1rem] font-bold text-ink">
              {{ gfxAnalysis.stats.p50 }} <span class="text-ink-3">/</span>
              <span :class="gfxAnalysis.stats.p90 > budgetMs ? 'text-amber' : 'text-teal'">
                {{ gfxAnalysis.stats.p90 }}
              </span>
              <span class="text-ink-3">/</span>
              <span :class="gfxAnalysis.stats.p99 > budgetMs * 2 ? 'text-rose' : 'text-ink'">
                {{ gfxAnalysis.stats.p99 }}
              </span>
              <span class="ml-0.5 text-[0.6875rem] font-normal text-ink-3">ms</span>
            </div>
            <p class="mt-1 font-mono text-[0.6875rem] text-ink-3">均值 {{ gfxAnalysis.stats.avgMs }} ms</p>
          </div>

          <div class="rounded-2xl border border-line bg-surface p-4 shadow-card">
            <div class="text-[0.75rem] text-ink-3">最慢单帧 (Max)</div>
            <div
              class="mt-1.5 font-display text-3xl font-bold"
              :class="gfxAnalysis.stats.maxMs > budgetMs * 2 ? 'text-rose' : 'text-ink'"
            >
              {{ gfxAnalysis.stats.maxMs }}<span class="ml-1 font-mono text-[0.8125rem] font-normal text-ink-3">ms</span>
            </div>
            <p class="mt-1 font-mono text-[0.6875rem] text-ink-3">
              严重掉帧(&gt;{{ (budgetMs * 2).toFixed(1) }}ms)：{{ gfxAnalysis.stats.severeJankCount }} 帧
            </p>
          </div>

          <div class="rounded-2xl border border-line bg-surface p-4 shadow-card">
            <div class="text-[0.75rem] text-ink-3">首要卡顿瓶颈</div>
            <div class="mt-2 truncate font-display text-[0.9375rem] font-bold text-ink">
              {{ gfxAnalysis.stats.primaryBottleneckLabel }}
            </div>
            <p v-if="gfxAnalysis.stats.bottleneckBreakdown[0]" class="mt-1 font-mono text-[0.6875rem] text-ink-3">
              占掉帧总数 {{ gfxAnalysis.stats.bottleneckBreakdown[0].pct }}%
            </p>
          </div>
        </div>

        <!-- Stacked-Bar Frame Waterfall Chart -->
        <section v-if="gfxAnalysis.frames.length" class="rounded-2xl border border-line bg-surface p-5 shadow-card">
          <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap items-center gap-3">
              <h3 class="font-display text-[0.875rem] font-bold text-ink">
                逐帧渲染阶段耗时瀑布图（点击任意柱查看明细）
              </h3>
              <ToggleSwitch v-model="onlyJankyFrames" label="仅看掉帧" />
            </div>
            <!-- Legend -->
            <div class="flex flex-wrap items-center gap-2.5 text-[0.6875rem] text-ink-2">
              <span v-for="st in stageOrder" :key="st" class="inline-flex items-center gap-1">
                <span class="h-2.5 w-2.5 rounded-sm" :style="{ background: STAGE_META[st].color }" />
                {{ STAGE_META[st].label.split(' ')[0] }}
              </span>
            </div>
          </div>

          <div class="overflow-x-auto rounded-xl border border-line bg-surface-2/60 p-3">
            <svg
              :width="Math.max(640, displayedFrames.length * 14 + 44)"
              :height="CHART_H + 18"
              class="block"
            >
              <!-- Budget Threshold Line -->
              <line
                x1="36"
                :y1="msToY(budgetMs)"
                :x2="Math.max(640, displayedFrames.length * 14 + 36)"
                :y2="msToY(budgetMs)"
                stroke="#e11d48"
                stroke-width="1.2"
                stroke-dasharray="4 3"
              />
              <text x="2" :y="msToY(budgetMs) + 3" fill="#e11d48" font-size="10" font-family="monospace">
                {{ budgetMs.toFixed(0) }}ms
              </text>

              <!-- Max Y Label -->
              <text x="2" y="14" fill="currentColor" class="text-ink-3" font-size="10" font-family="monospace">
                {{ Math.round(chartMaxMs) }}ms
              </text>

              <!-- Stacked Bars -->
              <g
                v-for="(f, idx) in displayedFrames"
                :key="f.index"
                class="cursor-pointer"
                @click="selectedFrameIndex = f.index"
              >
                <rect
                  :x="40 + idx * 14"
                  y="4"
                  width="12"
                  :height="CHART_H - 12"
                  :fill="selectedFrame?.index === f.index ? 'rgba(249,115,22,0.14)' : 'transparent'"
                  rx="2"
                />
                <rect
                  v-for="seg in frameStackedSegments(f)"
                  :key="`${f.index}-${seg.stage}`"
                  :x="42 + idx * 14"
                  :y="seg.y"
                  width="8"
                  :height="seg.h"
                  :fill="seg.color"
                  rx="1"
                  :opacity="selectedFrame?.index === f.index ? 1 : f.totalMs > budgetMs ? 0.92 : 0.6"
                />
                <text
                  v-if="idx % 10 === 0"
                  :x="42 + idx * 14"
                  :y="CHART_H + 10"
                  fill="currentColor"
                  class="text-ink-3"
                  font-size="9"
                  font-family="monospace"
                >
                  #{{ f.index }}
                </text>
              </g>
            </svg>
          </div>

          <!-- Selected Frame 6-Stage Breakdown -->
          <div
            v-if="selectedFrame"
            class="mt-4 rounded-xl border border-line bg-surface-2/70 p-4"
          >
            <div class="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-2">
                <span class="font-mono text-[0.8125rem] font-bold text-ink">帧 #{{ selectedFrame.index }}</span>
                <span
                  class="rounded-full px-2 py-0.5 font-mono text-[0.6875rem] font-semibold"
                  :class="
                    selectedFrame.totalMs > budgetMs
                      ? 'bg-rose/15 text-rose'
                      : 'bg-teal-soft text-teal'
                  "
                >
                  总耗时 {{ selectedFrame.totalMs }} ms
                </span>
                <span class="font-mono text-[0.7188rem] text-ink-2">
                  瓶颈：{{ selectedFrame.bottleneckLabel }}
                </span>
              </div>
              <span class="font-mono text-[0.6875rem] text-ink-3">
                预算 {{ budgetMs }} ms（{{ targetFps }} FPS）
              </span>
            </div>

            <div class="grid grid-cols-2 gap-2 sm:grid-cols-5">
              <div
                v-for="item in [
                  { st: 'vsync' as BottleneckStage, ms: selectedFrame.vsyncDelayMs },
                  { st: 'input-anim' as BottleneckStage, ms: selectedFrame.inputAnimMs },
                  { st: 'ui-draw' as BottleneckStage, ms: selectedFrame.uiDrawMs },
                  { st: 'sync-upload' as BottleneckStage, ms: selectedFrame.syncUploadMs },
                  { st: 'gpu-swap' as BottleneckStage, ms: selectedFrame.gpuSwapMs },
                ]"
                :key="item.st"
                class="rounded-lg border bg-surface p-2.5"
                :class="selectedFrame.bottleneck === item.st ? 'border-accent/50' : 'border-line'"
              >
                <div class="flex items-center gap-1.5 text-[0.6875rem] text-ink-3">
                  <span class="h-2 w-2 rounded-full" :style="{ background: STAGE_META[item.st].color }" />
                  <span class="truncate">{{ STAGE_META[item.st].label.split(' ')[0] }}</span>
                </div>
                <div class="mt-1 font-mono text-[0.875rem] font-bold text-ink">{{ item.ms }} ms</div>
              </div>
            </div>
          </div>
        </section>

        <!-- Bottleneck Attribution + Top 10 Slowest Frames -->
        <div class="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <section class="rounded-2xl border border-line bg-surface p-5 shadow-card lg:col-span-5">
            <h3 class="mb-3 font-display text-[0.875rem] font-bold">掉帧根因阶段归因</h3>
            <div v-if="!gfxAnalysis.stats.bottleneckBreakdown.length" class="py-6 text-center text-[0.8125rem] text-teal">
              没有超出 {{ budgetMs }}ms 的掉帧
            </div>
            <div v-else class="space-y-3">
              <div v-for="b in gfxAnalysis.stats.bottleneckBreakdown" :key="b.stage">
                <div class="mb-1 flex items-center justify-between text-[0.75rem]">
                  <span class="font-medium text-ink">{{ b.label }}</span>
                  <span class="font-mono text-ink-3">{{ b.count }} 帧 ({{ b.pct }}%)</span>
                </div>
                <div class="h-2 overflow-hidden rounded-full bg-surface-2">
                  <div
                    class="h-full rounded-full"
                    :style="{ width: `${b.pct}%`, background: STAGE_META[b.stage].color }"
                  />
                </div>
              </div>
            </div>
          </section>

          <section class="rounded-2xl border border-line bg-surface p-5 shadow-card lg:col-span-7">
            <h3 class="mb-3 font-display text-[0.875rem] font-bold">Top 10 最慢帧排行</h3>
            <div v-if="!topSlowFrames.length" class="py-6 text-center text-[0.8125rem] text-ink-3">
              未解析到逐帧 PROFILEDATA 数据
            </div>
            <div v-else class="space-y-1.5">
              <button
                v-for="f in topSlowFrames"
                :key="f.index"
                class="flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left font-mono text-[0.75rem] transition-colors"
                :class="
                  selectedFrame?.index === f.index
                    ? 'border-accent/50 bg-accent-soft/40'
                    : 'border-line bg-surface-2/60 hover:border-accent/40'
                "
                @click="selectedFrameIndex = f.index"
              >
                <div class="flex items-center gap-2.5">
                  <span class="w-10 text-ink-3">#{{ f.index }}</span>
                  <span
                    class="font-bold"
                    :class="f.totalMs > budgetMs * 2 ? 'text-rose' : f.totalMs > budgetMs ? 'text-amber' : 'text-teal'"
                  >
                    {{ f.totalMs }} ms
                  </span>
                </div>
                <span class="truncate text-[0.7188rem] text-ink-2">{{ f.bottleneckLabel }}</span>
              </button>
            </div>
          </section>
        </div>
      </template>
    </div>

    <!-- ==================== MODE 2: ANR TRACES.TXT ==================== -->
    <div v-else class="space-y-4">
      <section
        v-if="!anrRawText.trim()"
        class="rounded-2xl border-2 border-dashed p-6 transition-colors"
        :class="isDragging ? 'border-accent bg-accent-soft/40' : 'border-line-2 bg-surface'"
        @dragover.prevent="isDragging = true"
        @dragleave.prevent="isDragging = false"
        @drop.prevent="onDropFile"
      >
        <div class="text-center">
          <span class="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-rose/10 text-rose">
            <Cpu :size="24" />
          </span>
          <h2 class="font-display text-[1rem] font-bold text-ink">
            拖入或粘贴 ANR <code class="font-mono">traces.txt</code> / 主线程卡顿堆栈
          </h2>
          <p class="mt-1.5 text-[0.7813rem] text-ink-3">
            自动识别主线程卡死类型、追踪 <code class="font-mono">waiting to lock → held by thread</code> 锁竞争与死锁链、高亮业务包名堆栈
          </p>
        </div>
        <textarea
          v-model="anrRawText"
          rows="6"
          class="mt-4 w-full resize-y rounded-xl border border-line bg-surface-2 p-3 font-mono text-[0.75rem] text-ink outline-none placeholder:text-ink-3 focus:border-accent/50"
          placeholder="在此粘贴 /data/anr/traces.txt 或 kill -3 抓取的线程堆栈，或点击上方「加载示例数据」…"
        />
      </section>

      <template v-else>
        <!-- Main Thread Diagnosis Banner -->
        <section
          class="rounded-2xl border p-4 shadow-card"
          :class="
            anrAnalysis.mainDiagnosis.severity === 'critical'
              ? 'border-rose/40 bg-rose/5'
              : anrAnalysis.mainDiagnosis.severity === 'warning'
                ? 'border-amber/40 bg-amber/5'
                : 'border-teal/30 bg-teal-soft/40'
          "
        >
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-2">
              <AlertTriangle
                :size="16"
                :class="
                  anrAnalysis.mainDiagnosis.severity === 'critical'
                    ? 'text-rose'
                    : anrAnalysis.mainDiagnosis.severity === 'warning'
                      ? 'text-amber'
                      : 'text-teal'
                "
              />
              <h3 class="font-display text-[0.9063rem] font-bold text-ink">
                {{ anrAnalysis.mainDiagnosis.category }}
              </h3>
            </div>
            <div class="flex flex-wrap items-center gap-2 font-mono text-[0.6875rem] text-ink-3">
              <span v-if="anrAnalysis.processName">{{ anrAnalysis.processName }}</span>
              <span v-if="anrAnalysis.pid">PID {{ anrAnalysis.pid }}</span>
              <span v-if="anrAnalysis.timestamp">{{ anrAnalysis.timestamp }}</span>
            </div>
          </div>
          <p class="mt-2 text-[0.8125rem] font-medium text-ink">{{ anrAnalysis.mainDiagnosis.summary }}</p>
          <p class="mt-1 text-[0.7813rem] leading-relaxed text-ink-2">
            <strong>排查建议：</strong>{{ anrAnalysis.mainDiagnosis.advice }}
          </p>
        </section>

        <!-- Lock Contention / Deadlock Chain Card -->
        <section
          v-if="anrAnalysis.lockChain"
          class="rounded-2xl border border-rose/35 bg-surface p-4 shadow-card"
        >
          <div class="mb-3 flex items-center gap-2">
            <Lock :size="15" class="text-rose" />
            <h3 class="font-display text-[0.875rem] font-bold text-ink">
              {{ anrAnalysis.lockChain.isDeadlock ? '检测到循环死锁链！' : '锁等待链追踪' }}
            </h3>
          </div>
          <div class="flex flex-wrap items-center gap-2 font-mono text-[0.75rem]">
            <template v-for="(node, idx) in anrAnalysis.lockChain.nodes" :key="`${node.tid}-${idx}`">
              <div class="rounded-xl border border-line bg-surface-2 px-3 py-1.5">
                <span class="font-bold text-ink">{{ node.name }}</span>
                <span class="ml-1 text-[0.6875rem] text-ink-3">(tid={{ node.tid }} · {{ node.state }})</span>
              </div>
              <div
                v-if="node.waitingAddress"
                class="inline-flex items-center gap-1 text-[0.6875rem] text-rose"
              >
                <ArrowRight :size="13" />
                <span>等待 &lt;{{ node.waitingAddress }}&gt;</span>
                <ArrowRight :size="13" />
              </div>
            </template>
          </div>
        </section>

        <!-- Thread Filter & Business Package Highlight Bar -->
        <div class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-surface p-3.5 shadow-card">
          <div class="flex flex-wrap items-center gap-1.5">
            <button
              v-for="st in [
                { id: 'all', label: `全部线程 (${anrAnalysis.threads.length})` },
                { id: 'Blocked', label: `Blocked (${anrAnalysis.stateCounts.Blocked})` },
                { id: 'Runnable', label: `Runnable (${anrAnalysis.stateCounts.Runnable})` },
                { id: 'Native', label: `Native (${anrAnalysis.stateCounts.Native})` },
                { id: 'Waiting', label: `Waiting (${anrAnalysis.stateCounts.Waiting + anrAnalysis.stateCounts.TimedWaiting})` },
              ]"
              :key="st.id"
              class="rounded-lg border px-2.5 py-1 text-[0.75rem] font-medium transition-colors"
              :class="
                threadStateFilter === st.id
                  ? 'border-accent/40 bg-accent-soft text-accent-ink'
                  : 'border-line bg-surface-2 text-ink-2 hover:text-ink'
              "
              @click="threadStateFilter = st.id as typeof threadStateFilter"
            >
              {{ st.label }}
            </button>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <input
              v-model="businessPkg"
              class="w-48 rounded-lg border border-line bg-surface-2 px-2.5 py-1.5 font-mono text-[0.75rem] text-ink outline-none focus:border-accent/50"
              placeholder="高亮业务包名 (如 com.app)"
            />
            <div class="relative w-48">
              <Search :size="13" class="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-3" />
              <input
                v-model="threadQuery"
                class="w-full rounded-lg border border-line bg-surface-2 py-1.5 pl-7 pr-6 text-[0.75rem] text-ink outline-none focus:border-accent/50"
                placeholder="搜线程名或方法…"
              />
              <button
                v-if="threadQuery"
                class="absolute right-1.5 top-1/2 -translate-y-1/2 text-ink-3 hover:text-ink"
                @click="threadQuery = ''"
              >
                <X :size="12" />
              </button>
            </div>
          </div>
        </div>

        <!-- Threads List -->
        <div class="space-y-2">
          <article
            v-for="t in filteredThreads"
            :key="`${t.tid}-${t.name}`"
            class="overflow-hidden rounded-xl border bg-surface shadow-card"
            :class="
              t.isMain || anrAnalysis.lockChain?.blockerThread?.tid === t.tid
                ? 'border-rose/40'
                : 'border-line'
            "
          >
            <button
              type="button"
              class="flex w-full flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-left hover:bg-surface-2/60"
              @click="toggleThread(t.tid)"
            >
              <div class="flex flex-wrap items-center gap-2">
                <ChevronUp v-if="expandedThreads[t.tid]" :size="14" class="text-ink-3" />
                <ChevronDown v-else :size="14" class="text-ink-3" />
                <span class="font-mono text-[0.8125rem] font-bold text-ink">"{{ t.name }}"</span>
                <span
                  class="rounded-full border px-2 py-0.5 font-mono text-[0.6875rem] font-semibold"
                  :class="threadStateBadge(t.state)"
                >
                  {{ t.state }}
                </span>
                <span
                  v-if="t.isMain"
                  class="rounded-full bg-accent-soft px-2 py-0.5 font-mono text-[0.6875rem] font-semibold text-accent-ink"
                >
                  主线程
                </span>
                <span
                  v-if="anrAnalysis.lockChain?.blockerThread?.tid === t.tid"
                  class="rounded-full bg-rose/15 px-2 py-0.5 font-mono text-[0.6875rem] font-semibold text-rose"
                >
                  持锁阻塞元凶
                </span>
              </div>
              <span class="font-mono text-[0.6875rem] text-ink-3">
                tid={{ t.tid }}<template v-if="t.sysTid"> · sysTid={{ t.sysTid }}</template> · {{ t.frames.length }} 帧
              </span>
            </button>

            <div
              v-if="expandedThreads[t.tid]"
              class="border-t border-line/70 bg-surface-2/40 px-4 py-3 font-mono text-[0.7188rem] leading-relaxed"
            >
              <div v-if="!t.frames.length" class="text-ink-3">无 Java / Native 调用栈帧</div>
              <div
                v-for="(fr, idx) in t.frames"
                :key="idx"
                class="rounded px-1.5 py-0.5"
                :class="
                  fr.isLockLine
                    ? 'bg-rose/10 font-semibold text-rose'
                    : fr.isBusiness
                      ? 'bg-accent-soft/70 font-semibold text-accent-ink'
                      : 'text-ink-2'
                "
              >
                {{ fr.raw }}
              </div>
            </div>
          </article>
        </div>
      </template>
    </div>
  </ToolShell>
</template>
