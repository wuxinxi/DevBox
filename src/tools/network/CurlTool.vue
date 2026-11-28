<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import {
  AlertTriangle,
  Check,
  Clock,
  Copy,
  Globe,
  Loader2,
  Play,
  Sparkles,
  Square,
  TerminalSquare,
} from 'lucide-vue-next'
import ToolShell from '@/components/tool-kit/ToolShell.vue'
import IOPanel from '@/components/tool-kit/IOPanel.vue'
import SegmentedControl from '@/components/tool-kit/SegmentedControl.vue'
import { generateRequestCode, parseCurl, type CodeTarget, type KeyValue } from './curlParser'
import { getTool } from '@/core/registry/tools'
import { usePersisted } from '@/core/composables/usePersisted'
import { useToast } from '@/core/composables/useToast'

const tool = getTool('curl')!
const { toast } = useToast()

const SAMPLE_POST = `curl 'https://httpbin.org/post?env=prod&locale=zh-CN' \\
  -X POST \\
  -H 'Content-Type: application/json' \\
  -H 'X-Request-Id: req_20261128_001' \\
  --data-raw '{"productId":"SKU-1024","quantity":2,"coupon":"DEVBOX"}' \\
  --compressed`

const SAMPLE_GET = `curl -G 'https://api.github.com/search/repositories' \\
  -H 'Accept: application/vnd.github+json' \\
  --data-urlencode 'q=vue3 vite' \\
  --data-urlencode 'per_page=3'`

const SAMPLE_FORM = `curl -X POST 'https://httpbin.org/post' \\
  -H 'X-Demo: form-upload' \\
  -F 'project=DevBox' \\
  -F 'version=0.1.0'`

const SAMPLES = [
  { label: 'POST JSON', value: SAMPLE_POST },
  { label: 'GET GitHub', value: SAMPLE_GET },
  { label: 'Form 表单', value: SAMPLE_FORM },
]

const TARGETS = [
  { value: 'fetch', label: 'fetch' },
  { value: 'axios', label: 'axios' },
  { value: 'python', label: 'Python' },
  { value: 'go', label: 'Go' },
]

const FORBIDDEN_HEADERS = new Set([
  'accept-charset',
  'accept-encoding',
  'access-control-request-headers',
  'access-control-request-method',
  'connection',
  'content-length',
  'cookie',
  'cookie2',
  'date',
  'dnt',
  'expect',
  'host',
  'keep-alive',
  'origin',
  'referer',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'user-agent',
  'via',
])

function isForbiddenHeader(name: string): boolean {
  const lower = name.toLowerCase()
  return FORBIDDEN_HEADERS.has(lower) || lower.startsWith('sec-') || lower.startsWith('proxy-')
}

interface RunResponse {
  status: number
  statusText: string
  elapsedMs: number
  bytes: number
  body: string
  isJson: boolean
  headers: KeyValue[]
  skippedHeaders: string[]
}

const state = usePersisted('tool:curl', {
  input: SAMPLE_POST,
  target: 'fetch' as CodeTarget,
  tab: 'headers' as 'headers' | 'query' | 'body' | 'cookies',
})

const copied = ref('')
const running = ref(false)
const runError = ref('')
const response = ref<RunResponse | null>(null)
const responseTab = ref<'body' | 'headers'>('body')
let controller: AbortController | null = null

const result = computed(() => parseCurl(state.input))
const parsed = computed(() => result.value.parsed)

const generatedCode = computed(() => {
  if (!parsed.value) return ''
  return generateRequestCode(parsed.value, state.target)
})

const codeLang = computed(() => (state.target === 'fetch' || state.target === 'axios' ? 'ts' : 'text'))

const methodColor = computed(() => {
  const m = parsed.value?.method ?? 'GET'
  if (m === 'GET') return 'border-teal/30 bg-teal-soft text-teal'
  if (m === 'POST') return 'border-blue/30 bg-blue-soft text-blue'
  if (m === 'PUT' || m === 'PATCH') return 'border-amber/30 bg-amber-soft text-amber'
  if (m === 'DELETE') return 'border-rose/30 bg-rose-soft text-rose'
  return 'border-line bg-surface-2 text-ink-2'
})

const statusColor = computed(() => {
  const code = response.value?.status ?? 0
  if (code >= 200 && code < 300) return 'border-teal/30 bg-teal-soft text-teal'
  if (code >= 300 && code < 400) return 'border-blue/30 bg-blue-soft text-blue'
  if (code >= 400 && code < 500) return 'border-amber/30 bg-amber-soft text-amber'
  return 'border-rose/30 bg-rose-soft text-rose'
})

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / (1024 * 1024)).toFixed(2)} MB`
}

async function runRequest() {
  const p = parsed.value
  if (!p) return

  if (running.value) {
    controller?.abort()
    return
  }

  running.value = true
  runError.value = ''
  response.value = null
  responseTab.value = 'body'
  controller = new AbortController()

  const skippedHeaders: string[] = []
  const reqHeaders = new Headers()
  const isMultipart = p.formFields.length > 0

  for (const h of p.headers) {
    if (isForbiddenHeader(h.key)) {
      skippedHeaders.push(h.key)
      continue
    }
    if (isMultipart && h.key.toLowerCase() === 'content-type') {
      continue
    }
    try {
      reqHeaders.append(h.key, h.value)
    } catch {
      skippedHeaders.push(h.key)
    }
  }

  let body: BodyInit | undefined
  if (p.method !== 'GET' && p.method !== 'HEAD') {
    if (isMultipart) {
      const fd = new FormData()
      for (const f of p.formFields) fd.append(f.key, f.value)
      body = fd
    } else if (p.body) {
      body = p.body
    }
  }

  // Build final URL (incorporating -G query params if any)
  let finalUrl = p.rawUrl
  try {
    const u = new URL(p.baseUrl)
    for (const q of p.queryParams) u.searchParams.append(q.key, q.value)
    finalUrl = u.toString()
  } catch {
    finalUrl = p.rawUrl
  }

  const t0 = performance.now()
  try {
    const res = await fetch(finalUrl, {
      method: p.method,
      headers: reqHeaders,
      body,
      signal: controller.signal,
    })
    const rawText = await res.text()
    const elapsedMs = Math.round(performance.now() - t0)
    const bytes = new TextEncoder().encode(rawText).length

    const respHeaders: KeyValue[] = []
    res.headers.forEach((value, key) => {
      respHeaders.push({ key, value })
    })

    let prettyBody = rawText
    let isJson = false
    if (rawText.trim()) {
      try {
        prettyBody = JSON.stringify(JSON.parse(rawText), null, 2)
        isJson = true
      } catch {
        // non-JSON text
      }
    }

    response.value = {
      status: res.status,
      statusText: res.statusText || (res.ok ? 'OK' : ''),
      elapsedMs,
      bytes,
      body: prettyBody,
      isJson,
      headers: respHeaders,
      skippedHeaders,
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      runError.value = '请求已手动取消'
    } else {
      runError.value =
        '请求失败：目标接口可能未开启 CORS 跨域允许，或地址不可达（纯浏览器直连不经过代理，可测试支持 CORS 的公开 API 或本地服务）。'
    }
  } finally {
    running.value = false
    controller = null
  }
}

async function copyText(val: string, key: string, label?: string) {
  try {
    await navigator.clipboard.writeText(val)
    copied.value = key
    setTimeout(() => {
      if (copied.value === key) copied.value = ''
    }, 1200)
    if (label) toast(`已复制 ${label}`)
  } catch {
    toast('复制失败', 'error')
  }
}

onBeforeUnmount(() => {
  controller?.abort()
})
</script>

<template>
  <ToolShell :tool="tool">
    <!-- Top Bar -->
    <div class="mb-4 flex flex-wrap items-center gap-3">
      <div class="flex flex-wrap items-center gap-1.5">
        <span class="mr-0.5 inline-flex items-center gap-1 font-mono text-[11px] uppercase tracking-widest text-ink-3">
          <Sparkles :size="12" /> 示例
        </span>
        <button
          v-for="s in SAMPLES"
          :key="s.label"
          class="rounded-lg border border-line bg-surface px-2.5 py-1 text-[12px] font-medium text-ink-2 transition-all hover:border-blue/40 hover:text-blue"
          @click="state.input = s.value"
        >
          {{ s.label }}
        </button>
      </div>

      <div class="ml-auto flex flex-wrap items-center gap-2">
        <SegmentedControl v-model="state.target" :options="TARGETS" />
        <button
          class="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-[12.5px] font-semibold text-white shadow-card transition-all active:scale-95 disabled:opacity-40"
          :class="running ? 'bg-danger hover:brightness-110' : 'bg-accent-fill hover:brightness-110'"
          :disabled="!parsed && !running"
          @click="runRequest"
        >
          <Loader2 v-if="running" :size="14" class="animate-spin" />
          <Play v-else :size="14" fill="currentColor" />
          <Square v-if="running" :size="11" fill="currentColor" class="hidden" />
          <span>{{ running ? '取消请求' : '发送请求' }}</span>
        </button>
      </div>
    </div>

    <!-- Input & Code Output -->
    <div class="flex flex-col gap-3 lg:flex-row lg:items-stretch">
      <div class="min-w-0 flex-1">
        <IOPanel
          v-model="state.input"
          label="cURL 命令"
          placeholder="粘贴 Chrome DevTools / Postman 复制的 curl 命令…"
          :sample="SAMPLE_POST"
          :error="result.error"
          tall
        />
      </div>
      <div class="min-w-0 flex-1">
        <IOPanel
          :model-value="generatedCode"
          :label="`生成代码 · ${TARGETS.find((t) => t.value === state.target)?.label}`"
          :lang="codeLang"
          placeholder="解析成功后在这里生成可直接运行的请求代码"
          line-numbers
          readonly
          accent
          tall
        />
      </div>
    </div>

    <!-- Live Response Panel -->
    <section
      v-if="running || runError || response"
      class="mt-4 overflow-hidden rounded-xl border border-line bg-surface shadow-card"
    >
      <div class="flex flex-wrap items-center gap-2.5 border-b border-line bg-surface-2/40 px-4 py-2.5">
        <span class="font-display text-[13px] font-semibold">实时响应</span>

        <template v-if="running">
          <span class="inline-flex items-center gap-1.5 font-mono text-[11.5px] text-ink-3">
            <Loader2 :size="13" class="animate-spin text-accent" /> 正在发送请求…
          </span>
        </template>

        <template v-else-if="response">
          <span class="rounded-md border px-2 py-0.5 font-mono text-[11.5px] font-bold" :class="statusColor">
            {{ response.status }} {{ response.statusText }}
          </span>
          <span class="inline-flex items-center gap-1 font-mono text-[11.5px] text-ink-3">
            <Clock :size="12" /> {{ response.elapsedMs }} ms
          </span>
          <span class="font-mono text-[11.5px] text-ink-3">· {{ formatBytes(response.bytes) }}</span>

          <div class="ml-auto flex items-center gap-1">
            <button
              class="rounded-md px-2.5 py-1 text-[11.5px] font-medium transition-colors"
              :class="responseTab === 'body' ? 'bg-blue-soft text-blue' : 'text-ink-2 hover:bg-surface-2'"
              @click="responseTab = 'body'"
            >
              Body
            </button>
            <button
              class="rounded-md px-2.5 py-1 text-[11.5px] font-medium transition-colors"
              :class="responseTab === 'headers' ? 'bg-blue-soft text-blue' : 'text-ink-2 hover:bg-surface-2'"
              @click="responseTab = 'headers'"
            >
              Headers ({{ response.headers.length }})
            </button>
          </div>
        </template>
      </div>

      <!-- Error Banner -->
      <div v-if="runError" class="flex items-start gap-2.5 bg-danger-soft px-4 py-3.5 text-[12.5px] leading-relaxed text-danger">
        <AlertTriangle :size="16" class="mt-0.5 shrink-0" />
        <span>{{ runError }}</span>
      </div>

      <!-- Response Content -->
      <template v-else-if="response">
        <div
          v-if="response.skippedHeaders.length"
          class="flex flex-wrap items-center gap-1.5 border-b border-line bg-amber-soft/70 px-4 py-2 font-mono text-[11px] text-amber"
        >
          <span>浏览器安全策略已自动跳过受限请求头：</span>
          <span
            v-for="h in response.skippedHeaders"
            :key="h"
            class="rounded bg-surface px-1.5 py-0.5 text-ink-2"
          >
            {{ h }}
          </span>
        </div>

        <div v-if="responseTab === 'body'" class="p-3">
          <IOPanel
            :model-value="response.body"
            :label="response.isJson ? '响应体 (JSON)' : '响应体 (Text)'"
            :lang="response.isJson ? 'json' : 'text'"
            line-numbers
            fold
            readonly
          />
        </div>

        <div v-else class="p-4">
          <div v-if="!response.headers.length" class="py-4 text-center text-[12.5px] text-ink-3">
            未暴露可读的响应头（受 CORS Access-Control-Expose-Headers 限制）
          </div>
          <div v-else class="max-h-60 overflow-auto rounded-lg border border-line">
            <table class="w-full border-collapse text-left font-mono text-[12px]">
              <thead class="sticky top-0 bg-surface-2 text-[10.5px] uppercase text-ink-3">
                <tr>
                  <th class="w-1/3 border-b border-line px-3 py-2">Header</th>
                  <th class="border-b border-line px-3 py-2">Value（点击复制）</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="(h, idx) in response.headers"
                  :key="idx"
                  class="cursor-pointer border-b border-line/60 transition-colors last:border-0 hover:bg-blue-soft/35"
                  @click="copyText(h.value, `resp-h-${idx}`, h.key)"
                >
                  <td class="px-3 py-1.5 font-semibold text-blue">{{ h.key }}</td>
                  <td class="break-all px-3 py-1.5 text-ink-2">
                    {{ copied === `resp-h-${idx}` ? '已复制 ✓' : h.value }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </template>
    </section>

    <!-- Structured Request Inspector -->
    <section v-if="parsed" class="mt-4 overflow-hidden rounded-xl border border-line bg-surface shadow-card">
      <div class="flex flex-wrap items-center gap-2.5 border-b border-line bg-surface-2/40 px-4 py-3">
        <TerminalSquare :size="15" class="text-blue" />
        <span class="rounded-md border px-2 py-0.5 font-mono text-[11.5px] font-bold" :class="methodColor">
          {{ parsed.method }}
        </span>
        <button
          class="group flex min-w-0 flex-1 items-center gap-2 truncate text-left font-mono text-[13px] text-ink transition-colors hover:text-blue"
          :title="`点击复制完整 URL: ${parsed.rawUrl}`"
          @click="copyText(parsed.rawUrl, 'url', '完整 URL')"
        >
          <Globe :size="13" class="shrink-0 text-ink-3" />
          <span class="truncate">{{ parsed.baseUrl }}</span>
          <Check v-if="copied === 'url'" :size="13" class="shrink-0 text-teal" />
          <Copy v-else :size="13" class="shrink-0 text-ink-3 opacity-0 transition-opacity group-hover:opacity-100" />
        </button>
      </div>

      <div class="flex flex-wrap items-center gap-1 border-b border-line px-3 py-2">
        <button
          class="rounded-lg px-3 py-1 text-[12px] font-medium transition-colors"
          :class="state.tab === 'headers' ? 'bg-blue-soft text-blue' : 'text-ink-2 hover:bg-surface-2 hover:text-ink'"
          @click="state.tab = 'headers'"
        >
          Headers <span class="ml-0.5 font-mono text-[11px] opacity-75">{{ parsed.headers.length }}</span>
        </button>
        <button
          class="rounded-lg px-3 py-1 text-[12px] font-medium transition-colors"
          :class="state.tab === 'query' ? 'bg-blue-soft text-blue' : 'text-ink-2 hover:bg-surface-2 hover:text-ink'"
          @click="state.tab = 'query'"
        >
          Query 参数 <span class="ml-0.5 font-mono text-[11px] opacity-75">{{ parsed.queryParams.length }}</span>
        </button>
        <button
          class="rounded-lg px-3 py-1 text-[12px] font-medium transition-colors"
          :class="state.tab === 'body' ? 'bg-blue-soft text-blue' : 'text-ink-2 hover:bg-surface-2 hover:text-ink'"
          @click="state.tab = 'body'"
        >
          Body
          <span v-if="parsed.body || parsed.formFields.length" class="ml-0.5 font-mono text-[10.5px] opacity-75">
            {{ parsed.isJsonBody ? 'JSON' : parsed.formFields.length ? 'Form' : 'Raw' }}
          </span>
        </button>
        <button
          class="rounded-lg px-3 py-1 text-[12px] font-medium transition-colors"
          :class="state.tab === 'cookies' ? 'bg-blue-soft text-blue' : 'text-ink-2 hover:bg-surface-2 hover:text-ink'"
          @click="state.tab = 'cookies'"
        >
          Cookies <span class="ml-0.5 font-mono text-[11px] opacity-75">{{ parsed.cookies.length }}</span>
        </button>
      </div>

      <div class="p-4">
        <template v-if="state.tab === 'headers' || state.tab === 'query' || state.tab === 'cookies'">
          <div
            v-if="
              (state.tab === 'headers' && !parsed.headers.length) ||
              (state.tab === 'query' && !parsed.queryParams.length) ||
              (state.tab === 'cookies' && !parsed.cookies.length)
            "
            class="py-6 text-center text-[12.5px] text-ink-3"
          >
            该请求未包含 {{ state.tab === 'headers' ? 'Header' : state.tab === 'query' ? 'Query 参数' : 'Cookie' }}
          </div>
          <div v-else class="max-h-60 overflow-auto rounded-lg border border-line">
            <table class="w-full border-collapse text-left font-mono text-[12px]">
              <thead class="sticky top-0 bg-surface-2 text-[10.5px] uppercase text-ink-3">
                <tr>
                  <th class="w-1/3 border-b border-line px-3 py-2">Key</th>
                  <th class="border-b border-line px-3 py-2">Value（点击复制）</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="(item, idx) in state.tab === 'headers' ? parsed.headers : state.tab === 'query' ? parsed.queryParams : parsed.cookies"
                  :key="idx"
                  class="cursor-pointer border-b border-line/60 transition-colors last:border-0 hover:bg-blue-soft/35"
                  @click="copyText(item.value, `${state.tab}-${idx}`, item.key)"
                >
                  <td class="px-3 py-1.5 font-semibold text-blue">{{ item.key }}</td>
                  <td class="break-all px-3 py-1.5 text-ink-2">
                    {{ copied === `${state.tab}-${idx}` ? '已复制 ✓' : item.value }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </template>

        <template v-else>
          <div v-if="parsed.formFields.length" class="max-h-60 overflow-auto rounded-lg border border-line">
            <table class="w-full border-collapse text-left font-mono text-[12px]">
              <thead class="sticky top-0 bg-surface-2 text-[10.5px] uppercase text-ink-3">
                <tr>
                  <th class="w-1/3 border-b border-line px-3 py-2">Field</th>
                  <th class="border-b border-line px-3 py-2">Value</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(f, idx) in parsed.formFields" :key="idx" class="border-b border-line/60 last:border-0">
                  <td class="px-3 py-1.5 font-semibold text-blue">{{ f.key }}</td>
                  <td class="break-all px-3 py-1.5 text-ink-2">{{ f.value }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div v-else-if="parsed.body" class="relative">
            <button
              class="absolute right-2.5 top-2.5 inline-flex items-center gap-1 rounded-md border border-line bg-surface px-2 py-1 text-[11px] text-ink-2 hover:border-blue/40 hover:text-blue"
              @click="copyText(parsed.bodyPretty, 'body', 'Body')"
            >
              <Check v-if="copied === 'body'" :size="12" class="text-teal" />
              <Copy v-else :size="12" />
              {{ copied === 'body' ? '已复制' : '复制' }}
            </button>
            <pre class="max-h-64 overflow-auto rounded-lg border border-line bg-bg-deep p-3.5 font-mono text-[12.5px] leading-relaxed text-ink">{{ parsed.bodyPretty }}</pre>
          </div>
          <div v-else class="py-6 text-center text-[12.5px] text-ink-3">
            该请求无 Body 负载
          </div>
        </template>
      </div>
    </section>

    <p class="mt-3 font-mono text-[11px] leading-relaxed text-ink-3">
      点击「发送请求」由浏览器直连目标接口（不经任何第三方代理），支持允许 CORS 的公开 API 与本地服务；解析与代码生成全程本地完成。
    </p>
  </ToolShell>
</template>
