<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Code2,
  Copy,
  Download,
  Eraser,
  Globe,
  History,
  KeyRound,
  Loader2,
  Play,
  Plus,
  Send,
  Shield,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-vue-next'
import ToolShell from '@/components/tool-kit/ToolShell.vue'
import CodeEditor from '@/components/tool-kit/CodeEditor.vue'
import {
  buildCurlCommand,
  buildFullUrl,
  buildHttpRaw,
  generateRequestCode,
  inspectAuthHeader,
  isNoiseHeader,
  parseHttpRaw,
  parseRequestInput,
  redactSensitive,
  stripBrowserNoise,
  type CodeTarget,
  type KeyValue,
  type ParsedCurl,
} from './curlParser'
import { getTool } from '@/core/registry/tools'
import { usePersisted } from '@/core/composables/usePersisted'
import { useToast } from '@/core/composables/useToast'

const tool = getTool('curl')!
const { toast } = useToast()

// Demo JWT (header: {"alg":"HS256","typ":"JWT"}, payload: {"sub":"usr_8842","name":"DevBox","role":"admin","exp":1893456000})
const DEMO_JWT =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c3JfODg0MiIsIm5hbWUiOiJEZXZCb3giLCJyb2xlIjoiYWRtaW4iLCJleHAiOjE4OTM0NTYwMDB9.demo_signature_placeholder'

const SAMPLE_CHROME = `curl 'https://httpbin.org/anything/orders?env=prod&token=sk_live_98a7bc' \\
  -X POST \\
  -H 'accept: application/json, text/plain, */*' \\
  -H 'accept-language: zh-CN,zh;q=0.9,en;q=0.8' \\
  -H 'authorization: Bearer ${DEMO_JWT}' \\
  -H 'content-type: application/json' \\
  -H 'origin: https://app.example.com' \\
  -H 'priority: u=1, i' \\
  -H 'referer: https://app.example.com/checkout' \\
  -H 'sec-ch-ua: "Chromium";v="134", "Not:A-Brand";v="24"' \\
  -H 'sec-ch-ua-mobile: ?0' \\
  -H 'sec-fetch-dest: empty' \\
  -H 'sec-fetch-mode: cors' \\
  -H 'user-agent: Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' \\
  -b 'session_id=sess_9a8b7c6d; theme=warm' \\
  --data-raw '{"orderId":"ORD-2026-01","amount":19900,"currency":"CNY"}' \\
  --compressed`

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

const SAMPLE_HTTP = `POST /anything/orders?env=prod HTTP/1.1
Host: httpbin.org
Content-Type: application/json
Authorization: Bearer ${DEMO_JWT}
X-Client: DevBox-HTTP

{
  "orderId": "ORD-2026-08",
  "items": 3,
  "priority": "high"
}`

const SAMPLES: Array<{ label: string; desc: string; value: string; format?: 'curl' | 'http' }> = [
  { label: 'Chrome 抓包', desc: '含噪音头与 JWT', value: SAMPLE_CHROME, format: 'curl' },
  { label: 'HTTP 原始报文', desc: 'Charles / Burp', value: SAMPLE_HTTP, format: 'http' },
  { label: 'POST JSON', desc: 'httpbin 调试', value: SAMPLE_POST, format: 'curl' },
  { label: 'GET GitHub', desc: 'Query 查询', value: SAMPLE_GET, format: 'curl' },
  { label: 'Form 表单', desc: 'Multipart 上传', value: SAMPLE_FORM, format: 'curl' },
]

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']

const TARGETS: Array<{ value: CodeTarget; label: string; lang: 'ts' | 'text' }> = [
  { value: 'fetch', label: 'JavaScript · fetch', lang: 'ts' },
  { value: 'axios', label: 'JavaScript · axios', lang: 'ts' },
  { value: 'okhttp', label: 'Kotlin · OkHttp', lang: 'text' },
  { value: 'swift', label: 'Swift · URLSession', lang: 'text' },
  { value: 'python', label: 'Python · requests', lang: 'text' },
  { value: 'go', label: 'Go · net/http', lang: 'text' },
  { value: 'http', label: 'HTTP · 原始报文', lang: 'text' },
  { value: 'curl', label: 'cURL · 规范格式', lang: 'text' },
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

interface EditableKV {
  id: number
  key: string
  value: string
  enabled: boolean
}

interface RunResponse {
  status: number
  statusText: string
  elapsedMs: number
  bytes: number
  rawBody: string
  prettyBody: string
  isJson: boolean
  headers: KeyValue[]
  skippedHeaders: string[]
}

interface HistoryItem {
  id: string
  method: string
  url: string
  curl: string
  status?: number
  elapsedMs?: number
  timestamp: number
}

const state = usePersisted('tool:curl', {
  input: SAMPLE_POST,
  target: 'fetch' as CodeTarget,
  leftTab: 'curl' as 'curl' | 'http' | 'headers' | 'query' | 'body' | 'cookies',
  rightTab: 'code' as 'response' | 'code',
})

const historyState = usePersisted('tool:curl:history', {
  items: [] as HistoryItem[],
})

let nextRowId = 1
function toEditable(list: KeyValue[]): EditableKV[] {
  return list.map((item) => ({
    id: nextRowId++,
    key: item.key,
    value: item.value,
    enabled: true,
  }))
}

// Editable visual draft state (bidirectional with state.input)
const editMethod = ref('GET')
const editBaseUrl = ref('')
const editHeaders = ref<EditableKV[]>([])
const editQuery = ref<EditableKV[]>([])
const editCookies = ref<EditableKV[]>([])
const editBody = ref('')
const editFormFields = ref<EditableKV[]>([])
const bodyMode = ref<'raw' | 'form'>('raw')

let syncingFromForm = false
let syncingFromHttp = false

const httpDraft = ref('')
const httpError = ref('')

const result = computed(() => parseRequestInput(state.input))
const parsed = computed(() => result.value.parsed)

function hydrateFormFromParsed(p: ParsedCurl) {
  editMethod.value = p.method
  editBaseUrl.value = p.baseUrl
  editHeaders.value = toEditable(p.headers)
  editQuery.value = toEditable(p.queryParams)
  editCookies.value = toEditable(p.cookies)
  editBody.value = p.bodyPretty || p.body
  editFormFields.value = toEditable(p.formFields)
  bodyMode.value = p.formFields.length > 0 ? 'form' : 'raw'
}

watch(
  () => state.input,
  () => {
    if (syncingFromForm) return
    if (parsed.value) {
      hydrateFormFromParsed(parsed.value)
    }
  },
  { immediate: true },
)

const effectiveParsed = computed<ParsedCurl | null>(() => {
  if (!parsed.value && !editBaseUrl.value.trim()) return null
  const activeHeaders = editHeaders.value
    .filter((r) => r.enabled && r.key.trim())
    .map(({ key, value }) => ({ key: key.trim(), value }))
  const activeQuery = editQuery.value
    .filter((r) => r.enabled && r.key.trim())
    .map(({ key, value }) => ({ key: key.trim(), value }))
  const activeCookies = editCookies.value
    .filter((r) => r.enabled && r.key.trim())
    .map(({ key, value }) => ({ key: key.trim(), value }))
  const activeForm =
    bodyMode.value === 'form'
      ? editFormFields.value
          .filter((r) => r.enabled && r.key.trim())
          .map(({ key, value }) => ({ key: key.trim(), value }))
      : []

  const rawBody = bodyMode.value === 'raw' ? editBody.value : ''
  let bodyPretty = rawBody
  let isJsonBody = false
  if (rawBody.trim()) {
    try {
      bodyPretty = JSON.stringify(JSON.parse(rawBody), null, 2)
      isJsonBody = true
    } catch {
      // plain text
    }
  }

  const baseUrl = editBaseUrl.value.trim()
  const rawUrl = buildFullUrl(baseUrl, activeQuery)

  return {
    method: editMethod.value || 'GET',
    rawUrl,
    baseUrl,
    queryParams: activeQuery,
    headers: activeHeaders,
    cookies: activeCookies,
    body: rawBody,
    bodyPretty,
    isJsonBody,
    formFields: activeForm,
  }
})

watch(
  effectiveParsed,
  (p) => {
    if (syncingFromHttp) return
    if (p && p.baseUrl) {
      httpDraft.value = buildHttpRaw(p)
      httpError.value = ''
    }
  },
  { immediate: true },
)

function syncFormToCurl(source?: 'cookies' | 'headers' | 'other') {
  if (!effectiveParsed.value) return
  if (source === 'cookies') {
    const hasCookieHeader = editHeaders.value.some((h) => h.key.trim().toLowerCase() === 'cookie')
    if (hasCookieHeader) {
      editHeaders.value = editHeaders.value.filter((h) => h.key.trim().toLowerCase() !== 'cookie')
    }
  }
  const snap = effectiveParsed.value
  if (!snap || !snap.baseUrl) return
  syncingFromForm = true
  state.input = buildCurlCommand(snap)
  queueMicrotask(() => {
    syncingFromForm = false
  })
}

function addRow(target: 'headers' | 'query' | 'cookies' | 'form') {
  const row: EditableKV = { id: nextRowId++, key: '', value: '', enabled: true }
  if (target === 'headers') editHeaders.value.push(row)
  else if (target === 'query') editQuery.value.push(row)
  else if (target === 'cookies') editCookies.value.push(row)
  else editFormFields.value.push(row)
}

function removeRow(target: 'headers' | 'query' | 'cookies' | 'form', id: number) {
  if (target === 'headers') editHeaders.value = editHeaders.value.filter((r) => r.id !== id)
  else if (target === 'query') editQuery.value = editQuery.value.filter((r) => r.id !== id)
  else if (target === 'cookies') editCookies.value = editCookies.value.filter((r) => r.id !== id)
  else editFormFields.value = editFormFields.value.filter((r) => r.id !== id)
  syncFormToCurl(target === 'cookies' ? 'cookies' : 'other')
}

function formatBodyJson(minify = false) {
  const raw = editBody.value.trim()
  if (!raw) return
  try {
    const obj = JSON.parse(raw)
    editBody.value = minify ? JSON.stringify(obj) : JSON.stringify(obj, null, 2)
    syncFormToCurl()
    toast(minify ? '已压缩 JSON Body' : '已格式化 JSON Body')
  } catch {
    toast('当前 Body 不是有效的 JSON', 'error')
  }
}

const noiseCount = computed(() => {
  if (!effectiveParsed.value) return 0
  return effectiveParsed.value.headers.filter((h) => isNoiseHeader(h.key)).length
})

const authInfo = computed(() => {
  if (!effectiveParsed.value) return null
  return inspectAuthHeader(effectiveParsed.value.headers)
})

const authExpanded = ref(false)
const showHistory = ref(false)
const showSamples = ref(false)
const sampleMenuRef = ref<HTMLElement | null>(null)

function onDocClick(e: MouseEvent) {
  if (showSamples.value && sampleMenuRef.value && !sampleMenuRef.value.contains(e.target as Node)) {
    showSamples.value = false
  }
}

onMounted(() => document.addEventListener('click', onDocClick))
onBeforeUnmount(() => {
  document.removeEventListener('click', onDocClick)
  controller?.abort()
})

function loadSample(s: { value: string; label: string; format?: 'curl' | 'http' }) {
  showSamples.value = false
  if (s.format === 'http') {
    state.leftTab = 'http'
    state.rightTab = 'code'
    state.target = 'curl'
    onHttpDraftUpdate(s.value)
  } else {
    state.input = s.value
    if (state.leftTab === 'http') state.leftTab = 'curl'
  }
  toast(`已载入示例：${s.label}`)
}

function onHttpDraftUpdate(val: string) {
  httpDraft.value = val
  const res = parseHttpRaw(val)
  if (res.parsed) {
    httpError.value = ''
    syncingFromHttp = true
    syncingFromForm = true
    hydrateFormFromParsed(res.parsed)
    state.input = buildCurlCommand(res.parsed)
    queueMicrotask(() => {
      syncingFromHttp = false
      syncingFromForm = false
    })
  } else {
    httpError.value = res.error ?? ''
  }
}

function convertDetectedHttpToCurl() {
  if (!parsed.value) return
  state.input = buildCurlCommand(parsed.value)
  toast('已转换为规范 cURL 命令')
}

function handleStripNoise() {
  if (!effectiveParsed.value) return
  const { cleaned, removedCount } = stripBrowserNoise(effectiveParsed.value)
  if (removedCount === 0) {
    toast('未发现浏览器噪音请求头')
    return
  }
  state.input = buildCurlCommand(cleaned)
  toast(`已清理 ${removedCount} 个浏览器噪音请求头`)
}

function handleRedactSensitive() {
  if (!effectiveParsed.value) return
  const { redacted, redactedCount } = redactSensitive(effectiveParsed.value)
  if (redactedCount === 0) {
    toast('未检测到常见敏感字段（Token / Cookie / Key）')
    return
  }
  state.input = buildCurlCommand(redacted)
  toast(`已脱敏 ${redactedCount} 处敏感凭据`)
}

function handleCopySingleLine() {
  if (!effectiveParsed.value) return
  const cmd = buildCurlCommand(effectiveParsed.value, { singleLine: true })
  copyText(cmd, 'single-curl', '单行 cURL')
}

const generatedCode = computed(() => {
  if (!effectiveParsed.value) return ''
  return generateRequestCode(effectiveParsed.value, state.target)
})

const activeTargetMeta = computed(
  () => TARGETS.find((t) => t.value === state.target) ?? TARGETS[0]!,
)

const copied = ref('')
const running = ref(false)
const runError = ref('')
const response = ref<RunResponse | null>(null)
const responseTab = ref<'pretty' | 'raw' | 'headers'>('pretty')
let controller: AbortController | null = null

const methodColor = computed(() => methodBadgeClass(editMethod.value || 'GET'))

function methodBadgeClass(m: string): string {
  if (m === 'GET') return 'border-teal/30 bg-teal-soft text-teal'
  if (m === 'POST') return 'border-blue/30 bg-blue-soft text-blue'
  if (m === 'PUT' || m === 'PATCH') return 'border-amber/30 bg-amber-soft text-amber'
  if (m === 'DELETE') return 'border-rose/30 bg-rose-soft text-rose'
  return 'border-line bg-surface-2 text-ink-2'
}

const statusColor = computed(() => statusBadgeClass(response.value?.status ?? 0))

function statusBadgeClass(code: number): string {
  if (code >= 200 && code < 300) return 'border-teal/30 bg-teal-soft text-teal'
  if (code >= 300 && code < 400) return 'border-blue/30 bg-blue-soft text-blue'
  if (code >= 400 && code < 500) return 'border-amber/30 bg-amber-soft text-amber'
  return 'border-rose/30 bg-rose-soft text-rose'
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / (1024 * 1024)).toFixed(2)} MB`
}

function formatTime(ts: number): string {
  const d = new Date(ts)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

function recordHistory(p: ParsedCurl, status?: number, elapsedMs?: number) {
  const curl = state.input.trim()
  const filtered = historyState.items.filter((item) => item.curl !== curl)
  filtered.unshift({
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    method: p.method,
    url: p.rawUrl || p.baseUrl,
    curl,
    status,
    elapsedMs,
    timestamp: Date.now(),
  })
  historyState.items = filtered.slice(0, 15)
}

function restoreHistory(item: HistoryItem) {
  state.input = item.curl
  showHistory.value = false
  toast('已载入历史请求')
}

function removeHistory(id: string) {
  historyState.items = historyState.items.filter((item) => item.id !== id)
}

function clearHistory() {
  historyState.items = []
  toast('已清空请求历史')
}

async function runRequest() {
  const p = effectiveParsed.value
  if (!p) return

  if (running.value) {
    controller?.abort()
    return
  }

  state.rightTab = 'response'
  running.value = true
  runError.value = ''
  response.value = null
  responseTab.value = 'pretty'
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

  const finalUrl = buildFullUrl(p.baseUrl || p.rawUrl, p.queryParams)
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
      rawBody: rawText,
      prettyBody,
      isJson,
      headers: respHeaders,
      skippedHeaders,
    }
    recordHistory(p, res.status, elapsedMs)
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      runError.value = '请求已手动取消'
    } else {
      runError.value =
        '请求失败：目标接口可能未开启 CORS 跨域允许、TLS 证书不受信任或地址不可达。纯浏览器直连不经过代理，可复制单行 cURL 到终端执行，或测试支持 CORS 的公开/本地接口。'
      recordHistory(p)
    }
  } finally {
    running.value = false
    controller = null
  }
}

function downloadResponse() {
  if (!response.value) return
  const ext = response.value.isJson ? 'json' : 'txt'
  const mime = response.value.isJson ? 'application/json;charset=utf-8' : 'text/plain;charset=utf-8'
  const blob = new Blob([response.value.isJson ? response.value.prettyBody : response.value.rawBody], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `response-${response.value.status}.${ext}`
  a.click()
  URL.revokeObjectURL(url)
  toast(`已下载 response-${response.value.status}.${ext}`)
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

function tabCountLabel(rows: EditableKV[]): string {
  const active = rows.filter((r) => r.enabled && r.key.trim()).length
  if (active === rows.length) return String(rows.length)
  return `${active}/${rows.length}`
}
</script>

<template>
  <ToolShell :tool="tool">
    <!-- Hero Request Bar: Primary Focal Point -->
    <div class="mb-3.5 flex flex-wrap items-center gap-2 rounded-xl border border-line bg-surface p-2 shadow-card">
      <!-- Method Selector -->
      <select
        v-model="editMethod"
        class="h-9 rounded-lg border px-2.5 font-mono text-[0.75rem] font-bold outline-none transition-colors"
        :class="methodColor"
        @change="syncFormToCurl()"
      >
        <option v-for="m in METHODS" :key="m" :value="m">{{ m }}</option>
      </select>

      <!-- URL Input -->
      <div class="flex h-9 min-w-[200px] flex-1 items-center gap-2 rounded-lg border border-line bg-bg-deep/60 px-3 transition-colors focus-within:border-accent/50 focus-within:bg-surface">
        <Globe :size="14" class="shrink-0 text-ink-3" />
        <input
          v-model="editBaseUrl"
          type="text"
          class="min-w-0 flex-1 bg-transparent font-mono text-[0.8125rem] text-ink outline-none"
          placeholder="输入请求 URL，或在下方 cURL 面板粘贴命令…"
          @input="syncFormToCurl()"
          @keydown.enter="runRequest"
        />
        <button
          v-if="effectiveParsed"
          class="shrink-0 rounded p-1 text-ink-3 transition-colors hover:bg-surface-2 hover:text-accent"
          :title="`复制完整 URL: ${effectiveParsed.rawUrl}`"
          @click="copyText(effectiveParsed.rawUrl, 'url', '完整 URL')"
        >
          <Check v-if="copied === 'url'" :size="13" class="text-teal" />
          <Copy v-else :size="13" />
        </button>
      </div>

      <!-- Primary CTA -->
      <button
        class="inline-flex h-9 items-center gap-1.5 rounded-lg px-4 text-[0.8125rem] font-semibold text-white shadow-card transition-all active:scale-95 disabled:opacity-40"
        :class="running ? 'bg-danger hover:brightness-110' : 'bg-accent-fill hover:brightness-110'"
        :disabled="!effectiveParsed && !running"
        @click="runRequest"
      >
        <Loader2 v-if="running" :size="14" class="animate-spin" />
        <Play v-else :size="13" fill="currentColor" />
        <span>{{ running ? '取消' : '发送请求' }}</span>
      </button>

      <div class="mx-0.5 hidden h-5 w-px bg-line sm:block" />

      <!-- Secondary Utilities (Samples Dropdown + History Toggle) -->
      <div ref="sampleMenuRef" class="relative">
        <button
          class="inline-flex h-9 items-center gap-1 rounded-lg border border-line bg-surface px-2.5 text-[0.75rem] font-medium text-ink-2 transition-colors hover:border-accent/40 hover:text-accent"
          @click.stop="showSamples = !showSamples"
        >
          <Sparkles :size="13" />
          <span>示例</span>
          <ChevronDown :size="12" class="opacity-65" />
        </button>

        <div
          v-if="showSamples"
          class="absolute right-0 top-11 z-30 w-52 overflow-hidden rounded-xl border border-line bg-surface py-1 shadow-lg"
        >
          <button
            v-for="s in SAMPLES"
            :key="s.label"
            class="flex w-full items-center justify-between px-3 py-2 text-left transition-colors hover:bg-surface-2"
            @click="loadSample(s)"
          >
            <span class="text-[0.7813rem] font-medium text-ink">{{ s.label }}</span>
            <span class="font-mono text-[0.6875rem] text-ink-3">{{ s.desc }}</span>
          </button>
        </div>
      </div>

      <button
        class="inline-flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-[0.75rem] font-medium transition-colors"
        :class="
          showHistory
            ? 'border-accent/40 bg-accent-soft text-accent'
            : 'border-line bg-surface text-ink-2 hover:border-accent/40 hover:text-accent'
        "
        @click="showHistory = !showHistory"
      >
        <History :size="13" />
        <span>历史</span>
        <span v-if="historyState.items.length" class="font-mono text-[0.6875rem] opacity-80">
          {{ historyState.items.length }}
        </span>
      </button>
    </div>

    <!-- Collapsible History Strip (Only when toggled) -->
    <section
      v-if="showHistory"
      class="mb-3.5 overflow-hidden rounded-xl border border-line bg-surface shadow-card"
    >
      <div class="flex items-center justify-between border-b border-line bg-surface-2/50 px-3.5 py-2">
        <div class="flex items-center gap-2 text-[0.75rem] font-semibold text-ink">
          <History :size="13" class="text-accent" />
          <span>本地请求历史（最近 15 条）</span>
        </div>
        <div class="flex items-center gap-2.5">
          <button
            v-if="historyState.items.length"
            class="text-[0.7188rem] text-ink-3 transition-colors hover:text-danger"
            @click="clearHistory"
          >
            清空全部
          </button>
          <button class="text-ink-3 hover:text-ink" @click="showHistory = false">
            <X :size="14" />
          </button>
        </div>
      </div>

      <div v-if="!historyState.items.length" class="py-5 text-center text-[0.7813rem] text-ink-3">
        暂无发送记录，点击「发送请求」后会自动保存在本地浏览器
      </div>
      <div v-else class="max-h-48 divide-y divide-line/60 overflow-auto">
        <div
          v-for="item in historyState.items"
          :key="item.id"
          class="group flex items-center gap-2 px-3.5 py-1.5 transition-colors hover:bg-surface-2/60"
        >
          <button class="flex min-w-0 flex-1 items-center gap-2.5 text-left" @click="restoreHistory(item)">
            <span
              class="w-13 shrink-0 rounded border px-1.5 py-0.5 text-center font-mono text-[0.6875rem] font-bold"
              :class="methodBadgeClass(item.method)"
            >
              {{ item.method }}
            </span>
            <span class="min-w-0 flex-1 truncate font-mono text-[0.75rem] text-ink">{{ item.url }}</span>
            <span
              v-if="item.status"
              class="shrink-0 rounded border px-1.5 py-0.5 font-mono text-[0.6875rem] font-semibold"
              :class="statusBadgeClass(item.status)"
            >
              {{ item.status }}
            </span>
            <span v-if="item.elapsedMs !== undefined" class="shrink-0 font-mono text-[0.6875rem] text-ink-3">
              {{ item.elapsedMs }} ms
            </span>
            <span class="shrink-0 font-mono text-[0.6875rem] text-ink-3">{{ formatTime(item.timestamp) }}</span>
          </button>
          <button
            class="shrink-0 rounded p-1 text-ink-3 opacity-0 transition-all hover:bg-danger-soft hover:text-danger group-hover:opacity-100"
            title="删除记录"
            @click="removeHistory(item.id)"
          >
            <Trash2 :size="13" />
          </button>
        </div>
      </div>
    </section>

    <!-- Main Equal-Height Dual-Pane Workbench -->
    <div class="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
      <!-- LEFT PANE: Request Builder (cURL / Headers / Query / Body / Cookies) -->
      <section class="flex h-[clamp(28rem,62vh,42rem)] flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-card">
        <!-- Single-Row Header -->
        <header class="flex h-11 shrink-0 items-center gap-1 border-b border-line bg-surface-2/40 px-2.5">
          <div class="flex items-center gap-0.5 overflow-x-auto">
            <button
              class="shrink-0 rounded-md px-2.5 py-1 text-[0.75rem] font-medium transition-colors"
              :class="state.leftTab === 'curl' ? 'bg-surface font-semibold text-accent shadow-sm' : 'text-ink-2 hover:text-ink'"
              @click="state.leftTab = 'curl'"
            >
              cURL
            </button>
            <button
              class="shrink-0 rounded-md px-2.5 py-1 text-[0.75rem] font-medium transition-colors"
              :class="state.leftTab === 'http' ? 'bg-surface font-semibold text-accent shadow-sm' : 'text-ink-2 hover:text-ink'"
              @click="state.leftTab = 'http'"
            >
              HTTP
            </button>
            <button
              class="shrink-0 rounded-md px-2.5 py-1 text-[0.75rem] font-medium transition-colors"
              :class="state.leftTab === 'headers' ? 'bg-surface font-semibold text-accent shadow-sm' : 'text-ink-2 hover:text-ink'"
              @click="state.leftTab = 'headers'"
            >
              Headers
              <span class="ml-0.5 font-mono text-[0.6875rem] opacity-70">{{ tabCountLabel(editHeaders) }}</span>
            </button>
            <button
              class="shrink-0 rounded-md px-2.5 py-1 text-[0.75rem] font-medium transition-colors"
              :class="state.leftTab === 'query' ? 'bg-surface font-semibold text-accent shadow-sm' : 'text-ink-2 hover:text-ink'"
              @click="state.leftTab = 'query'"
            >
              Query
              <span class="ml-0.5 font-mono text-[0.6875rem] opacity-70">{{ tabCountLabel(editQuery) }}</span>
            </button>
            <button
              class="shrink-0 rounded-md px-2.5 py-1 text-[0.75rem] font-medium transition-colors"
              :class="state.leftTab === 'body' ? 'bg-surface font-semibold text-accent shadow-sm' : 'text-ink-2 hover:text-ink'"
              @click="state.leftTab = 'body'"
            >
              Body
              <span
                v-if="effectiveParsed?.body || effectiveParsed?.formFields.length"
                class="ml-0.5 inline-block h-1.5 w-1.5 rounded-full bg-accent align-middle"
              />
            </button>
            <button
              class="shrink-0 rounded-md px-2.5 py-1 text-[0.75rem] font-medium transition-colors"
              :class="state.leftTab === 'cookies' ? 'bg-surface font-semibold text-accent shadow-sm' : 'text-ink-2 hover:text-ink'"
              @click="state.leftTab = 'cookies'"
            >
              Cookies
              <span class="ml-0.5 font-mono text-[0.6875rem] opacity-70">{{ tabCountLabel(editCookies) }}</span>
            </button>
          </div>

          <!-- Contextual Right Actions (Scoped strictly to active tab) -->
          <div class="ml-auto flex shrink-0 items-center gap-1">
            <template v-if="state.leftTab === 'curl'">
              <button
                class="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[0.7188rem] font-medium text-ink-2 transition-colors hover:bg-surface hover:text-accent disabled:opacity-40"
                :disabled="!effectiveParsed"
                title="移除 Chrome 噪音请求头 (sec-* / user-agent / referer 等)"
                @click="handleStripNoise"
              >
                <Eraser :size="12" />
                <span>去噪</span>
                <span
                  v-if="noiseCount > 0"
                  class="rounded-full bg-accent-soft px-1 font-mono text-[0.6875rem] font-semibold text-accent"
                >
                  {{ noiseCount }}
                </span>
              </button>
              <button
                class="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[0.7188rem] font-medium text-ink-2 transition-colors hover:bg-surface hover:text-accent disabled:opacity-40"
                :disabled="!effectiveParsed"
                title="敏感字段脱敏为 <REDACTED>"
                @click="handleRedactSensitive"
              >
                <Shield :size="12" />
                <span>脱敏</span>
              </button>
              <button
                class="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[0.7188rem] font-medium text-ink-2 transition-colors hover:bg-surface hover:text-accent disabled:opacity-40"
                :disabled="!effectiveParsed"
                title="复制单行 cURL"
                @click="handleCopySingleLine"
              >
                <Check v-if="copied === 'single-curl'" :size="12" class="text-teal" />
                <Copy v-else :size="12" />
                <span class="hidden sm:inline">单行</span>
              </button>
            </template>

            <template v-else-if="state.leftTab === 'http'">
              <button
                v-if="noiseCount > 0"
                class="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[0.7188rem] font-medium text-ink-2 transition-colors hover:bg-surface hover:text-accent"
                title="移除浏览器噪音请求头"
                @click="handleStripNoise"
              >
                <Eraser :size="12" />
                <span>去噪</span>
                <span class="rounded-full bg-accent-soft px-1 font-mono text-[0.6875rem] font-semibold text-accent">
                  {{ noiseCount }}
                </span>
              </button>
              <button
                class="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[0.7188rem] font-medium text-ink-2 transition-colors hover:bg-surface hover:text-accent disabled:opacity-40"
                :disabled="!effectiveParsed"
                title="敏感字段脱敏为 <REDACTED>"
                @click="handleRedactSensitive"
              >
                <Shield :size="12" />
                <span>脱敏</span>
              </button>
              <button
                class="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[0.7188rem] font-medium text-ink-2 transition-colors hover:bg-surface hover:text-accent disabled:opacity-40"
                :disabled="!httpDraft.trim()"
                title="复制 HTTP 原始报文"
                @click="copyText(httpDraft, 'http-raw', 'HTTP 报文')"
              >
                <Check v-if="copied === 'http-raw'" :size="12" class="text-teal" />
                <Copy v-else :size="12" />
                <span class="hidden sm:inline">复制</span>
              </button>
            </template>

            <template v-else-if="state.leftTab === 'headers'">
              <button
                v-if="noiseCount > 0"
                class="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[0.7188rem] font-medium text-amber transition-colors hover:bg-amber-soft"
                @click="handleStripNoise"
              >
                <Eraser :size="12" />
                <span>去噪 ({{ noiseCount }})</span>
              </button>
              <button
                class="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[0.7188rem] font-medium text-accent transition-colors hover:bg-accent-soft"
                @click="addRow('headers')"
              >
                <Plus :size="13" />
                <span>新增</span>
              </button>
            </template>

            <template v-else-if="state.leftTab === 'query' || state.leftTab === 'cookies'">
              <button
                class="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[0.7188rem] font-medium text-accent transition-colors hover:bg-accent-soft"
                @click="addRow(state.leftTab)"
              >
                <Plus :size="13" />
                <span>新增</span>
              </button>
            </template>

            <template v-else-if="state.leftTab === 'body'">
              <div class="inline-flex items-center rounded-md bg-surface-2 p-0.5 text-[0.6875rem]">
                <button
                  class="rounded px-2 py-0.5 font-medium transition-colors"
                  :class="bodyMode === 'raw' ? 'bg-surface text-accent shadow-sm' : 'text-ink-2 hover:text-ink'"
                  @click="bodyMode = 'raw'; syncFormToCurl()"
                >
                  Raw
                </button>
                <button
                  class="rounded px-2 py-0.5 font-medium transition-colors"
                  :class="bodyMode === 'form' ? 'bg-surface text-accent shadow-sm' : 'text-ink-2 hover:text-ink'"
                  @click="bodyMode = 'form'; syncFormToCurl()"
                >
                  Form
                </button>
              </div>
              <button
                v-if="bodyMode === 'raw'"
                class="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[0.7188rem] font-medium text-ink-2 transition-colors hover:bg-surface hover:text-accent disabled:opacity-40"
                :disabled="!editBody.trim()"
                title="格式化 JSON"
                @click="formatBodyJson(false)"
              >
                <Wand2 :size="12" />
                <span class="hidden sm:inline">格式化</span>
              </button>
              <button
                v-else
                class="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[0.7188rem] font-medium text-accent transition-colors hover:bg-accent-soft"
                @click="addRow('form')"
              >
                <Plus :size="13" />
                <span>新增</span>
              </button>
            </template>
          </div>
        </header>

        <!-- Slim Auth Inspector Strip (Auto-detected) -->
        <div v-if="authInfo" class="shrink-0 border-b border-line bg-surface-2/40 px-3 py-1.5">
          <div class="flex flex-wrap items-center gap-1.5 text-[0.7188rem]">
            <KeyRound :size="13" class="shrink-0 text-accent" />
            <span class="rounded border border-accent/25 bg-accent-soft px-1.5 py-0.5 font-mono text-[0.6875rem] font-semibold text-accent">
              {{ authInfo.label }}
            </span>

            <template v-if="authInfo.scheme === 'jwt'">
              <span
                v-if="authInfo.isExpired !== undefined"
                class="rounded border px-1.5 py-0.5 font-mono text-[0.6875rem] font-semibold"
                :class="authInfo.isExpired ? 'border-rose/30 bg-rose-soft text-rose' : 'border-teal/30 bg-teal-soft text-teal'"
              >
                {{ authInfo.isExpired ? '已过期' : '有效' }}
              </span>
              <span v-if="authInfo.expiresAtText" class="truncate font-mono text-[0.6875rem] text-ink-3">
                exp {{ authInfo.expiresAtText }}
              </span>
              <button
                class="ml-auto inline-flex items-center gap-0.5 text-[0.6875rem] font-medium text-ink-2 hover:text-accent"
                @click="authExpanded = !authExpanded"
              >
                <span>{{ authExpanded ? '收起' : '解码' }}</span>
                <ChevronUp v-if="authExpanded" :size="12" />
                <ChevronDown v-else :size="12" />
              </button>
            </template>

            <template v-else-if="authInfo.scheme === 'basic'">
              <span class="truncate font-mono text-[0.6875rem] text-ink-2">
                {{ authInfo.username }} : {{ authInfo.password || '(空)' }}
              </span>
            </template>

            <template v-else>
              <span class="truncate font-mono text-[0.6875rem] text-ink-3">
                {{ authInfo.headerName }} · {{ authInfo.rawValue.slice(0, 28) }}{{ authInfo.rawValue.length > 28 ? '…' : '' }}
              </span>
            </template>
          </div>

          <div
            v-if="authInfo.scheme === 'jwt' && authExpanded && authInfo.jwtPayload"
            class="mt-2 max-h-32 overflow-auto rounded-lg border border-line bg-surface p-2 font-mono text-[0.6875rem] leading-relaxed text-ink"
          >
            <pre>{{ JSON.stringify(authInfo.jwtPayload, null, 2) }}</pre>
          </div>
        </div>

        <!-- Left Pane Content -->
        <div class="flex min-h-0 flex-1 flex-col overflow-hidden">
          <!-- cURL Source Editor -->
          <template v-if="state.leftTab === 'curl'">
            <div class="min-h-0 flex-1">
              <CodeEditor
                v-model="state.input"
                lang="text"
                placeholder="粘贴 Chrome DevTools / Postman 复制的 curl 命令，或直接粘贴 HTTP 原始报文…"
              />
            </div>
            <div
              v-if="result.format === 'http' && parsed"
              class="flex shrink-0 items-center justify-between gap-2 border-t border-accent/25 bg-accent-soft/60 px-3.5 py-1.5 text-[0.7188rem] text-accent"
            >
              <span>已自动识别为 HTTP 原始报文并同步解析</span>
              <button
                class="rounded-md bg-surface px-2 py-0.5 font-medium text-accent shadow-sm transition-colors hover:brightness-95"
                @click="convertDetectedHttpToCurl"
              >
                转为规范 cURL
              </button>
            </div>
            <div
              v-else-if="result.error"
              class="flex shrink-0 items-center gap-2 border-t border-danger/30 bg-danger-soft px-3.5 py-2 text-[0.75rem] text-danger"
            >
              <AlertTriangle :size="14" class="shrink-0" />
              <span class="truncate">{{ result.error }}</span>
            </div>
          </template>

          <!-- HTTP Raw Wire Editor (Bidirectional with cURL) -->
          <template v-else-if="state.leftTab === 'http'">
            <div class="min-h-0 flex-1">
              <CodeEditor
                :model-value="httpDraft"
                lang="text"
                placeholder="粘贴或编辑 HTTP 原始报文（支持 Charles / Proxyman / Burp / .http 格式），例如：&#10;POST /api/v1/orders HTTP/1.1&#10;Host: api.example.com&#10;Content-Type: application/json&#10;&#10;{&quot;id&quot;: 1}"
                @update:model-value="onHttpDraftUpdate"
              />
            </div>
            <div
              v-if="httpError"
              class="flex shrink-0 items-center gap-2 border-t border-danger/30 bg-danger-soft px-3.5 py-2 text-[0.75rem] text-danger"
            >
              <AlertTriangle :size="14" class="shrink-0" />
              <span class="truncate">{{ httpError }}</span>
            </div>
          </template>

          <!-- Editable KV Table: Headers / Query / Cookies -->
          <template v-else-if="state.leftTab === 'headers' || state.leftTab === 'query' || state.leftTab === 'cookies'">
            <div class="min-h-0 flex-1 overflow-auto">
              <table class="w-full border-collapse text-left font-mono text-[0.75rem]">
                <thead class="sticky top-0 z-10 bg-surface-2/90 text-[0.6875rem] uppercase text-ink-3 backdrop-blur-sm">
                  <tr>
                    <th class="w-9 border-b border-line px-2 py-2 text-center">启</th>
                    <th class="w-[38%] border-b border-line px-2.5 py-2">Key</th>
                    <th class="border-b border-line px-2.5 py-2">Value</th>
                    <th class="w-14 border-b border-line px-2 py-2" />
                  </tr>
                </thead>
                <tbody>
                  <tr
                    v-for="row in state.leftTab === 'headers' ? editHeaders : state.leftTab === 'query' ? editQuery : editCookies"
                    :key="row.id"
                    class="group border-b border-line/60 transition-colors last:border-0 hover:bg-surface-2/35"
                    :class="row.enabled ? '' : 'opacity-45'"
                  >
                    <td class="px-2 py-1.5 text-center">
                      <input
                        v-model="row.enabled"
                        type="checkbox"
                        class="h-3.5 w-3.5 accent-[var(--accent)]"
                        @change="syncFormToCurl(state.leftTab === 'cookies' ? 'cookies' : 'other')"
                      />
                    </td>
                    <td class="px-1.5 py-1">
                      <div class="flex items-center gap-1">
                        <input
                          v-model="row.key"
                          type="text"
                          placeholder="Key"
                          class="w-full rounded bg-transparent px-1.5 py-1 font-semibold text-ink outline-none focus:bg-surface-2"
                          @input="syncFormToCurl(state.leftTab === 'cookies' ? 'cookies' : 'other')"
                        />
                        <span
                          v-if="state.leftTab === 'headers' && row.key && isNoiseHeader(row.key)"
                          class="shrink-0 rounded bg-amber-soft px-1 py-0.5 text-[0.6875rem] font-medium text-amber"
                          title="浏览器噪音请求头"
                        >
                          噪音
                        </span>
                      </div>
                    </td>
                    <td class="px-1.5 py-1">
                      <input
                        v-model="row.value"
                        type="text"
                        placeholder="Value"
                        class="w-full rounded bg-transparent px-1.5 py-1 text-ink-2 outline-none focus:bg-surface-2"
                        @input="syncFormToCurl(state.leftTab === 'cookies' ? 'cookies' : 'other')"
                      />
                    </td>
                    <td class="px-1.5 py-1 text-right">
                      <div class="inline-flex items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
                        <button
                          class="rounded p-1 text-ink-3 hover:bg-surface-2 hover:text-accent"
                          title="复制值"
                          @click="copyText(row.value, `kv-${row.id}`, row.key || 'Value')"
                        >
                          <Check v-if="copied === `kv-${row.id}`" :size="12" class="text-teal" />
                          <Copy v-else :size="12" />
                        </button>
                        <button
                          class="rounded p-1 text-ink-3 hover:bg-danger-soft hover:text-danger"
                          title="删除"
                          @click="removeRow(state.leftTab, row.id)"
                        >
                          <Trash2 :size="12" />
                        </button>
                      </div>
                    </td>
                  </tr>
                  <tr
                    v-if="
                      (state.leftTab === 'headers' && !editHeaders.length) ||
                      (state.leftTab === 'query' && !editQuery.length) ||
                      (state.leftTab === 'cookies' && !editCookies.length)
                    "
                  >
                    <td colspan="4" class="py-12 text-center font-sans text-[0.7813rem] text-ink-3">
                      暂无 {{ state.leftTab === 'headers' ? 'Header' : state.leftTab === 'query' ? 'Query 参数' : 'Cookie' }}，点击右上角「+ 新增」添加
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </template>

          <!-- Editable Body / Form -->
          <template v-else>
            <div v-if="bodyMode === 'form'" class="min-h-0 flex-1 overflow-auto">
              <table class="w-full border-collapse text-left font-mono text-[0.75rem]">
                <thead class="sticky top-0 z-10 bg-surface-2/90 text-[0.6875rem] uppercase text-ink-3">
                  <tr>
                    <th class="w-9 border-b border-line px-2 py-2 text-center">启</th>
                    <th class="w-[38%] border-b border-line px-2.5 py-2">Field</th>
                    <th class="border-b border-line px-2.5 py-2">Value</th>
                    <th class="w-10 border-b border-line px-2 py-2" />
                  </tr>
                </thead>
                <tbody>
                  <tr
                    v-for="f in editFormFields"
                    :key="f.id"
                    class="group border-b border-line/60 last:border-0 hover:bg-surface-2/35"
                    :class="f.enabled ? '' : 'opacity-45'"
                  >
                    <td class="px-2 py-1.5 text-center">
                      <input
                        v-model="f.enabled"
                        type="checkbox"
                        class="h-3.5 w-3.5 accent-[var(--accent)]"
                        @change="syncFormToCurl()"
                      />
                    </td>
                    <td class="px-1.5 py-1">
                      <input
                        v-model="f.key"
                        type="text"
                        placeholder="field_name"
                        class="w-full rounded bg-transparent px-1.5 py-1 font-semibold text-ink outline-none focus:bg-surface-2"
                        @input="syncFormToCurl()"
                      />
                    </td>
                    <td class="px-1.5 py-1">
                      <input
                        v-model="f.value"
                        type="text"
                        placeholder="value"
                        class="w-full rounded bg-transparent px-1.5 py-1 text-ink-2 outline-none focus:bg-surface-2"
                        @input="syncFormToCurl()"
                      />
                    </td>
                    <td class="px-1.5 py-1 text-right">
                      <button
                        class="rounded p-1 text-ink-3 opacity-0 transition-opacity hover:bg-danger-soft hover:text-danger group-hover:opacity-100"
                        @click="removeRow('form', f.id)"
                      >
                        <Trash2 :size="12" />
                      </button>
                    </td>
                  </tr>
                  <tr v-if="!editFormFields.length">
                    <td colspan="4" class="py-12 text-center font-sans text-[0.7813rem] text-ink-3">
                      暂无 Form 字段，点击右上角「+ 新增」添加
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div v-else class="min-h-0 flex-1">
              <CodeEditor
                v-model="editBody"
                :lang="effectiveParsed?.isJsonBody ? 'json' : 'text'"
                line-numbers
                placeholder='输入 JSON 或原始请求体，例如 {"key": "value"}…'
                @update:model-value="syncFormToCurl()"
              />
            </div>
          </template>
        </div>
      </section>

      <!-- RIGHT PANE: Live Response & Code Generation (Single-Row Header, Zero Double Header) -->
      <section class="flex h-[clamp(28rem,62vh,42rem)] flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-card">
        <!-- Single-Row Header -->
        <header class="flex h-11 shrink-0 items-center gap-2 border-b border-line bg-surface-2/40 px-2.5">
          <!-- Primary Mode Switch -->
          <div class="inline-flex items-center gap-0.5 rounded-lg bg-surface-2 p-0.5">
            <button
              class="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[0.75rem] font-medium transition-colors"
              :class="state.rightTab === 'response' ? 'bg-surface font-semibold text-accent shadow-sm' : 'text-ink-2 hover:text-ink'"
              @click="state.rightTab = 'response'"
            >
              <Send :size="12" />
              <span>实时响应</span>
              <span
                v-if="response"
                class="h-1.5 w-1.5 rounded-full"
                :class="response.status < 400 ? 'bg-teal' : 'bg-rose'"
              />
            </button>
            <button
              class="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[0.75rem] font-medium transition-colors"
              :class="state.rightTab === 'code' ? 'bg-surface font-semibold text-accent shadow-sm' : 'text-ink-2 hover:text-ink'"
              @click="state.rightTab = 'code'"
            >
              <Code2 :size="12" />
              <span>生成代码</span>
            </button>
          </div>

          <!-- Contextual Right Controls -->
          <div class="ml-auto flex items-center gap-1.5">
            <template v-if="state.rightTab === 'code'">
              <select
                v-model="state.target"
                class="h-7 rounded-md border border-line bg-surface px-2 font-mono text-[0.7188rem] font-medium text-ink outline-none transition-colors focus:border-accent/50"
              >
                <option v-for="t in TARGETS" :key="t.value" :value="t.value">{{ t.label }}</option>
              </select>
              <button
                class="inline-flex h-7 items-center gap-1 rounded-md border border-line bg-surface px-2.5 text-[0.7188rem] font-medium text-ink-2 transition-colors hover:border-accent/40 hover:text-accent disabled:opacity-40"
                :disabled="!generatedCode"
                @click="copyText(generatedCode, 'gen-code', activeTargetMeta.label)"
              >
                <Check v-if="copied === 'gen-code'" :size="12" class="text-teal" />
                <Copy v-else :size="12" />
                <span>{{ copied === 'gen-code' ? '已复制' : '复制' }}</span>
              </button>
            </template>

            <template v-else-if="response">
              <span class="rounded border px-1.5 py-0.5 font-mono text-[0.6875rem] font-bold" :class="statusColor">
                {{ response.status }}
              </span>
              <span class="hidden items-center gap-0.5 font-mono text-[0.6875rem] text-ink-3 sm:inline-flex">
                <Clock :size="11" /> {{ response.elapsedMs }}ms
              </span>
              <span class="hidden font-mono text-[0.6875rem] text-ink-3 sm:inline">
                · {{ formatBytes(response.bytes) }}
              </span>
              <button
                class="rounded-md p-1.5 text-ink-2 transition-colors hover:bg-surface hover:text-accent"
                title="复制响应内容"
                @click="copyText(response.isJson ? response.prettyBody : response.rawBody, 'resp-body', '响应内容')"
              >
                <Check v-if="copied === 'resp-body'" :size="13" class="text-teal" />
                <Copy v-else :size="13" />
              </button>
              <button
                class="rounded-md p-1.5 text-ink-2 transition-colors hover:bg-surface hover:text-accent"
                title="下载响应文件"
                @click="downloadResponse"
              >
                <Download :size="13" />
              </button>
            </template>
          </div>
        </header>

        <!-- RIGHT CONTENT: Code Generation -->
        <div v-if="state.rightTab === 'code'" class="min-h-0 flex-1">
          <CodeEditor
            :model-value="generatedCode"
            :lang="activeTargetMeta.lang"
            placeholder="解析成功后在这里生成可直接运行的请求代码"
            line-numbers
            readonly
          />
        </div>

        <!-- RIGHT CONTENT: Live Response -->
        <div v-else class="flex min-h-0 flex-1 flex-col overflow-hidden">
          <!-- Running State -->
          <div v-if="running" class="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
            <Loader2 :size="24" class="animate-spin text-accent" />
            <div class="text-[0.8125rem] font-medium text-ink">正在向目标接口发送请求…</div>
            <button
              class="rounded-lg border border-line bg-surface px-3 py-1 text-[0.75rem] text-ink-2 hover:border-danger/40 hover:text-danger"
              @click="runRequest"
            >
              取消请求
            </button>
          </div>

          <!-- Error State -->
          <div v-else-if="runError" class="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
            <div class="flex h-10 w-10 items-center justify-center rounded-full bg-danger-soft text-danger">
              <AlertTriangle :size="18" />
            </div>
            <p class="max-w-md text-[0.7813rem] leading-relaxed text-ink-2">{{ runError }}</p>
            <button
              class="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 text-[0.75rem] font-medium text-ink transition-colors hover:border-accent/40 hover:text-accent"
              @click="handleCopySingleLine"
            >
              <Copy :size="13" />
              <span>复制单行 cURL 到终端执行</span>
            </button>
          </div>

          <!-- Success Response State -->
          <template v-else-if="response">
            <div class="flex shrink-0 flex-wrap items-center gap-2 border-b border-line bg-surface-2/25 px-3 py-1.5">
              <div class="inline-flex items-center gap-1">
                <button
                  class="rounded px-2 py-0.5 text-[0.7188rem] font-medium transition-colors"
                  :class="responseTab === 'pretty' ? 'bg-accent-soft text-accent' : 'text-ink-2 hover:text-ink'"
                  @click="responseTab = 'pretty'"
                >
                  Pretty
                </button>
                <button
                  class="rounded px-2 py-0.5 text-[0.7188rem] font-medium transition-colors"
                  :class="responseTab === 'raw' ? 'bg-accent-soft text-accent' : 'text-ink-2 hover:text-ink'"
                  @click="responseTab = 'raw'"
                >
                  Raw
                </button>
                <button
                  class="rounded px-2 py-0.5 text-[0.7188rem] font-medium transition-colors"
                  :class="responseTab === 'headers' ? 'bg-accent-soft text-accent' : 'text-ink-2 hover:text-ink'"
                  @click="responseTab = 'headers'"
                >
                  Headers ({{ response.headers.length }})
                </button>
              </div>

              <span
                v-if="response.skippedHeaders.length"
                class="ml-auto truncate font-mono text-[0.6875rem] text-amber"
                :title="`受浏览器安全策略限制已自动跳过：${response.skippedHeaders.join(', ')}`"
              >
                已跳过 {{ response.skippedHeaders.length }} 个受限头
              </span>
            </div>

            <div v-if="responseTab === 'pretty'" class="min-h-0 flex-1">
              <CodeEditor
                :model-value="response.prettyBody"
                :lang="response.isJson ? 'json' : 'text'"
                line-numbers
                fold
                readonly
              />
            </div>

            <div v-else-if="responseTab === 'raw'" class="min-h-0 flex-1">
              <CodeEditor :model-value="response.rawBody" lang="text" line-numbers readonly />
            </div>

            <div v-else class="min-h-0 flex-1 overflow-auto">
              <div v-if="!response.headers.length" class="py-12 text-center text-[0.7813rem] text-ink-3">
                未暴露可读的响应头（受 CORS Access-Control-Expose-Headers 限制）
              </div>
              <table v-else class="w-full border-collapse text-left font-mono text-[0.75rem]">
                <thead class="sticky top-0 bg-surface-2/90 text-[0.6875rem] uppercase text-ink-3">
                  <tr>
                    <th class="w-[38%] border-b border-line px-3 py-2">Header</th>
                    <th class="border-b border-line px-3 py-2">Value（点击复制）</th>
                  </tr>
                </thead>
                <tbody>
                  <tr
                    v-for="(h, idx) in response.headers"
                    :key="idx"
                    class="cursor-pointer border-b border-line/60 transition-colors last:border-0 hover:bg-accent-soft/30"
                    @click="copyText(h.value, `resp-h-${idx}`, h.key)"
                  >
                    <td class="px-3 py-1.5 font-semibold text-ink">{{ h.key }}</td>
                    <td class="break-all px-3 py-1.5 text-ink-2">
                      {{ copied === `resp-h-${idx}` ? '已复制 ✓' : h.value }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </template>

          <!-- Idle Empty State -->
          <div v-else class="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
            <div class="flex h-11 w-11 items-center justify-center rounded-xl border border-line bg-surface-2 text-ink-3">
              <Send :size="18" />
            </div>
            <div>
              <p class="text-[0.8125rem] font-medium text-ink">尚未发送请求</p>
              <p class="mt-1 text-[0.75rem] text-ink-3">点击顶部「发送请求」查看实时响应，或切换到「生成代码」导出</p>
            </div>
            <button
              class="mt-1 inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3.5 py-1.5 text-[0.75rem] font-medium text-ink transition-colors hover:border-accent/40 hover:text-accent disabled:opacity-40"
              :disabled="!effectiveParsed"
              @click="runRequest"
            >
              <Play :size="12" fill="currentColor" />
              <span>立即发送</span>
            </button>
          </div>
        </div>
      </section>
    </div>

    <p class="mt-3 font-mono text-[0.6875rem] leading-relaxed text-ink-3">
      浏览器直连目标接口（不经第三方代理），支持允许 CORS 的公开 API 与本地服务；解析、鉴权解码、去噪脱敏与代码生成全程本地完成。
    </p>
  </ToolShell>
</template>
