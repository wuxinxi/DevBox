<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import {
  Activity,
  ArrowDownLeft,
  ArrowUpRight,
  Braces,
  Check,
  Copy,
  Info,
  Plug,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Send,
  Shield,
  Terminal,
  Trash2,
  Unplug,
  X,
} from 'lucide-vue-next'
import ToolShell from '@/components/tool-kit/ToolShell.vue'
import SegmentedControl from '@/components/tool-kit/SegmentedControl.vue'
import { getTool } from '@/core/registry/tools'
import { usePersisted } from '@/core/composables/usePersisted'
import { useToast } from '@/core/composables/useToast'
import { BrowserMqttClient, type MqttQos } from './realtime/mqttClient'
import {
  MQTT_PRESETS,
  WS_PRESETS,
  buildLocalServerRecipes,
  randomSandboxId,
  type LocalServerProtocol,
} from './realtime/presets'

interface LogEntry {
  id: number
  time: string
  dir: 'in' | 'out' | 'sys'
  payload: string
  bytes: number
  topic?: string
  qos?: number
  retain?: boolean
}

const tool = getTool('ws-mqtt')!
const { toast } = useToast()

const initialSandbox = `devbox/tmp-${randomSandboxId()}`

const prefs = usePersisted('tool:ws-mqtt:v1', {
  mode: 'ws' as 'ws' | 'mqtt',
  wsUrl: WS_PRESETS[0]!.url,
  wsSubprotocol: '',
  wsPayload: '{\n  "action": "ping",\n  "message": "hello from DevBox"\n}',
  wsHeartbeatEnabled: false,
  wsHeartbeatSec: 15,
  wsHeartbeatMsg: '{"type":"ping"}',
  mqttUrl: MQTT_PRESETS[0]!.url,
  mqttClientId: `devbox-${randomSandboxId()}`,
  mqttSandbox: initialSandbox,
  mqttSubTopic: `${initialSandbox}/#`,
  mqttSubQos: 0 as MqttQos,
  mqttPubTopic: `${initialSandbox}/test`,
  mqttPubQos: 0 as MqttQos,
  mqttPubRetain: false,
  mqttPubPayload: '{\n  "device": "sensor-01",\n  "temp": 25.6,\n  "ok": true\n}',
  prettyJson: true,
})

// Memory-only credentials (never persisted to localStorage)
const mqttUsername = ref('')
const mqttPassword = ref('')

// WebSocket state
const wsStatus = ref<'idle' | 'connecting' | 'open'>('idle')
const wsLogs = ref<LogEntry[]>([])
const wsFilterDir = ref<'all' | 'in' | 'out' | 'sys'>('all')
const wsSearch = ref('')
let wsConn: WebSocket | null = null
let heartbeatTimer: number | null = null

// MQTT state
const mqttStatus = ref<'idle' | 'connecting' | 'open'>('idle')
const mqttLogs = ref<LogEntry[]>([])
const mqttFilterDir = ref<'all' | 'in' | 'out' | 'sys'>('all')
const mqttSearch = ref('')
const mqttSubscriptions = ref<Array<{ topic: string; qos: MqttQos }>>([])
let mqttConn: BrowserMqttClient | null = null

// Right Drawer: Local Temp Server Recipes
const drawerOpen = ref(false)
const serverProto = ref<LocalServerProtocol>('https')
const serverPort = ref(8443)
const serverMockJson = ref('{"ok": true, "env": "devbox-local"}')

const copied = ref('')
let logSeq = 1

const MODE_OPTIONS = [
  { value: 'ws', label: 'WebSocket 调试' },
  { value: 'mqtt', label: 'MQTT over WS' },
]

function nowStr(): string {
  const d = new Date()
  const pad = (n: number, len = 2) => String(n).padStart(len, '0')
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`
}

function byteLen(str: string): number {
  return new TextEncoder().encode(str).length
}

function pushLog(target: typeof wsLogs, entry: Omit<LogEntry, 'id' | 'time'>) {
  target.value.unshift({
    ...entry,
    id: logSeq++,
    time: nowStr(),
  })
  if (target.value.length > 300) {
    target.value.length = 300
  }
}

function formatPayloadDisplay(raw: string): string {
  if (!prefs.prettyJson) return raw
  const trimmed = raw.trim()
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return raw
  try {
    return JSON.stringify(JSON.parse(trimmed), null, 2)
  } catch {
    return raw
  }
}

function formatJsonField(target: 'ws' | 'mqtt') {
  const raw = target === 'ws' ? prefs.wsPayload : prefs.mqttPubPayload
  try {
    const formatted = JSON.stringify(JSON.parse(raw), null, 2)
    if (target === 'ws') prefs.wsPayload = formatted
    else prefs.mqttPubPayload = formatted
    toast('JSON 已美化')
  } catch {
    toast('当前内容不是合法 JSON', 'error')
  }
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

// ==================== WEBSOCKET ACTIONS ====================
function stopWsHeartbeat() {
  if (heartbeatTimer !== null) {
    clearInterval(heartbeatTimer)
    heartbeatTimer = null
  }
}

function syncWsHeartbeat() {
  stopWsHeartbeat()
  if (!prefs.wsHeartbeatEnabled || wsStatus.value !== 'open') return
  const sec = Math.max(2, Math.min(300, Math.round(Number(prefs.wsHeartbeatSec) || 15)))
  heartbeatTimer = window.setInterval(() => {
    if (wsConn && wsConn.readyState === WebSocket.OPEN) {
      const msg = prefs.wsHeartbeatMsg || 'ping'
      wsConn.send(msg)
      pushLog(wsLogs, { dir: 'out', payload: msg, bytes: byteLen(msg) })
    }
  }, sec * 1000)
}

function connectWs() {
  const url = prefs.wsUrl.trim()
  if (!/^wss?:\/\//i.test(url)) {
    toast('请输入以 ws:// 或 wss:// 开头的地址', 'error')
    return
  }
  disconnectWs(true)
  wsStatus.value = 'connecting'
  pushLog(wsLogs, { dir: 'sys', payload: `正在连接 ${url} …`, bytes: 0 })

  try {
    const sub = prefs.wsSubprotocol.trim()
    wsConn = sub ? new WebSocket(url, sub) : new WebSocket(url)
  } catch (err) {
    wsStatus.value = 'idle'
    pushLog(wsLogs, {
      dir: 'sys',
      payload: `创建连接失败：${err instanceof Error ? err.message : String(err)}`,
      bytes: 0,
    })
    return
  }

  wsConn.onopen = () => {
    wsStatus.value = 'open'
    pushLog(wsLogs, { dir: 'sys', payload: `已建立 WebSocket 连接（${url}）`, bytes: 0 })
    syncWsHeartbeat()
  }

  wsConn.onmessage = (ev) => {
    const text = typeof ev.data === 'string' ? ev.data : `[Binary ${ev.data?.byteLength ?? 0} bytes]`
    pushLog(wsLogs, { dir: 'in', payload: text, bytes: byteLen(text) })
  }

  wsConn.onerror = () => {
    pushLog(wsLogs, {
      dir: 'sys',
      payload: '连接发生错误（请确认地址可达；HTTPS 页面下通常需连接 wss:// 或 localhost）',
      bytes: 0,
    })
  }

  wsConn.onclose = (ev) => {
    stopWsHeartbeat()
    wsStatus.value = 'idle'
    wsConn = null
    pushLog(wsLogs, {
      dir: 'sys',
      payload: `连接已关闭（code ${ev.code}${ev.reason ? `: ${ev.reason}` : ''}）`,
      bytes: 0,
    })
  }
}

function disconnectWs(silent = false) {
  stopWsHeartbeat()
  if (wsConn) {
    const c = wsConn
    wsConn = null
    if (silent) {
      c.onclose = null
      c.onerror = null
      c.onmessage = null
    }
    try {
      c.close(1000, 'user disconnect')
    } catch {
      // ignore
    }
  }
  wsStatus.value = 'idle'
}

function sendWsMessage() {
  if (!wsConn || wsConn.readyState !== WebSocket.OPEN) {
    toast('请先建立 WebSocket 连接', 'error')
    return
  }
  const msg = prefs.wsPayload
  if (!msg) return
  wsConn.send(msg)
  pushLog(wsLogs, { dir: 'out', payload: msg, bytes: byteLen(msg) })
}

function toggleWsHeartbeat() {
  prefs.wsHeartbeatEnabled = !prefs.wsHeartbeatEnabled
  syncWsHeartbeat()
}

// ==================== MQTT ACTIONS ====================
function regenerateSandbox(autoSub = true) {
  const ns = `devbox/tmp-${randomSandboxId()}`
  prefs.mqttSandbox = ns
  prefs.mqttSubTopic = `${ns}/#`
  prefs.mqttPubTopic = `${ns}/test`
  if (autoSub && mqttStatus.value === 'open') {
    subscribeMqttTopic(`${ns}/#`, 0)
  }
  toast(`已生成隔离命名空间：${ns}`)
}

function connectMqtt() {
  const url = prefs.mqttUrl.trim()
  if (!/^wss?:\/\//i.test(url)) {
    toast('浏览器端 MQTT 需使用 ws:// 或 wss:// WebSocket 地址', 'error')
    return
  }
  disconnectMqtt(true)
  mqttStatus.value = 'connecting'
  mqttSubscriptions.value = []
  pushLog(mqttLogs, { dir: 'sys', payload: `正在连接 MQTT Broker (${url}) …`, bytes: 0 })

  mqttConn = new BrowserMqttClient(
    {
      url,
      clientId: prefs.mqttClientId.trim() || `devbox-${randomSandboxId()}`,
      username: mqttUsername.value.trim() || undefined,
      password: mqttPassword.value || undefined,
      keepAlive: 30,
      cleanSession: true,
    },
    {
      onConnect: () => {
        mqttStatus.value = 'open'
        pushLog(mqttLogs, {
          dir: 'sys',
          payload: `已连接 MQTT 3.1.1 Broker（Client ID: ${prefs.mqttClientId}）`,
          bytes: 0,
        })
        // Auto-subscribe to current sandbox wildcard so user can test immediately!
        const initialTopic = prefs.mqttSubTopic.trim()
        if (initialTopic) {
          subscribeMqttTopic(initialTopic, prefs.mqttSubQos)
        }
      },
      onMessage: (msg) => {
        pushLog(mqttLogs, {
          dir: 'in',
          topic: msg.topic,
          payload: msg.payload,
          qos: msg.qos,
          retain: msg.retain,
          bytes: msg.bytes,
        })
      },
      onSystem: (text) => {
        pushLog(mqttLogs, { dir: 'sys', payload: text, bytes: 0 })
      },
      onError: (err) => {
        pushLog(mqttLogs, { dir: 'sys', payload: `错误：${err}`, bytes: 0 })
      },
      onClose: (reason) => {
        mqttStatus.value = 'idle'
        mqttSubscriptions.value = []
        mqttConn = null
        pushLog(mqttLogs, { dir: 'sys', payload: reason, bytes: 0 })
      },
    },
  )
  mqttConn.connect()
}

function disconnectMqtt(silent = false) {
  if (mqttConn) {
    const c = mqttConn
    mqttConn = null
    c.disconnect()
    if (!silent) {
      mqttStatus.value = 'idle'
      mqttSubscriptions.value = []
    }
  } else {
    mqttStatus.value = 'idle'
  }
}

function subscribeMqttTopic(topicInput?: string, qosInput?: MqttQos) {
  if (!mqttConn || mqttStatus.value !== 'open') {
    toast('请先连接 MQTT Broker', 'error')
    return
  }
  const topic = (topicInput ?? prefs.mqttSubTopic).trim()
  if (!topic) return
  const qos = qosInput ?? prefs.mqttSubQos
  mqttConn.subscribe(topic, qos)
  if (!mqttSubscriptions.value.some((s) => s.topic === topic)) {
    mqttSubscriptions.value.push({ topic, qos })
  }
  pushLog(mqttLogs, { dir: 'sys', payload: `已订阅 Topic：${topic} (QoS ${qos})`, bytes: 0 })
}

function unsubscribeMqttTopic(topic: string) {
  mqttConn?.unsubscribe(topic)
  mqttSubscriptions.value = mqttSubscriptions.value.filter((s) => s.topic !== topic)
  pushLog(mqttLogs, { dir: 'sys', payload: `已取消订阅：${topic}`, bytes: 0 })
}

function publishMqttMessage() {
  if (!mqttConn || mqttStatus.value !== 'open') {
    toast('请先连接 MQTT Broker', 'error')
    return
  }
  const topic = prefs.mqttPubTopic.trim()
  if (!topic) {
    toast('请填写 Publish Topic', 'error')
    return
  }
  mqttConn.publish(topic, prefs.mqttPubPayload, prefs.mqttPubQos, prefs.mqttPubRetain)
  pushLog(mqttLogs, {
    dir: 'out',
    topic,
    payload: prefs.mqttPubPayload,
    qos: prefs.mqttPubQos,
    retain: prefs.mqttPubRetain,
    bytes: byteLen(prefs.mqttPubPayload),
  })
}

// ==================== FILTERED LOGS ====================
const filteredWsLogs = computed(() => {
  const q = wsSearch.value.trim().toLowerCase()
  return wsLogs.value.filter((item) => {
    if (wsFilterDir.value !== 'all' && item.dir !== wsFilterDir.value) return false
    if (q && !item.payload.toLowerCase().includes(q)) return false
    return true
  })
})

const filteredMqttLogs = computed(() => {
  const q = mqttSearch.value.trim().toLowerCase()
  return mqttLogs.value.filter((item) => {
    if (mqttFilterDir.value !== 'all' && item.dir !== mqttFilterDir.value) return false
    if (q && !item.payload.toLowerCase().includes(q) && !(item.topic ?? '').toLowerCase().includes(q)) {
      return false
    }
    return true
  })
})

// ==================== LOCAL SERVER DRAWER ====================
function openServerDrawer(proto?: LocalServerProtocol) {
  if (proto) {
    serverProto.value = proto
    serverPort.value = proto === 'https' ? 8443 : proto === 'ws' ? 8080 : 8083
  }
  drawerOpen.value = true
}

function selectServerProto(proto: LocalServerProtocol) {
  serverProto.value = proto
  serverPort.value = proto === 'https' ? 8443 : proto === 'ws' ? 8080 : 8083
}

const localRecipes = computed(() =>
  buildLocalServerRecipes(serverProto.value, serverPort.value, serverMockJson.value),
)

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape' && drawerOpen.value) {
    drawerOpen.value = false
  }
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  disconnectWs(true)
  disconnectMqtt(true)
})
</script>

<template>
  <ToolShell :tool="tool">
    <!-- Top Mode Switcher & Local Server Drawer Button -->
    <div class="mb-4 flex flex-wrap items-center justify-between gap-2.5">
      <SegmentedControl v-model="prefs.mode" :options="MODE_OPTIONS" />

      <div class="flex flex-wrap items-center gap-2">
        <span class="hidden items-center gap-1 font-mono text-[0.6875rem] text-ink-3 md:inline-flex">
          <Shield :size="12" class="text-teal" />
          纯浏览器直连 · 密码仅存内存
        </span>
        <button
          type="button"
          class="inline-flex items-center gap-1.5 rounded-lg border border-accent/40 bg-accent-soft px-3 py-1.5 text-[0.75rem] font-medium text-accent-ink transition-colors hover:bg-accent/15"
          @click="openServerDrawer(prefs.mode === 'mqtt' ? 'mqtt' : 'ws')"
        >
          <Terminal :size="14" />
          本机 3 秒起服命令
        </button>
      </div>
    </div>

    <!-- ================================================================== -->
    <!-- MODE 1: WEBSOCKET DEBUGGER                                         -->
    <!-- ================================================================== -->
    <div v-if="prefs.mode === 'ws'" class="space-y-4">
      <!-- Connection Bar -->
      <section class="rounded-xl border border-line bg-surface p-3.5 shadow-card">
        <div class="flex flex-wrap items-center gap-2">
          <div class="relative min-w-[260px] flex-1">
            <input
              v-model="prefs.wsUrl"
              :disabled="wsStatus !== 'idle'"
              spellcheck="false"
              placeholder="wss://ws.postman-echo.com/raw 或 ws://localhost:8080"
              class="w-full rounded-lg border border-line bg-surface-2 px-3 py-2 font-mono text-[0.8125rem] text-ink outline-none focus:border-accent/50 focus:bg-surface disabled:opacity-60"
              @keydown.enter="wsStatus === 'idle' && connectWs()"
            />
          </div>
          <input
            v-model="prefs.wsSubprotocol"
            :disabled="wsStatus !== 'idle'"
            spellcheck="false"
            placeholder="Subprotocol (可选)"
            class="w-40 rounded-lg border border-line bg-surface-2 px-2.5 py-2 font-mono text-[0.75rem] text-ink outline-none focus:border-accent/50 focus:bg-surface disabled:opacity-60"
          />
          <button
            v-if="wsStatus === 'idle'"
            type="button"
            class="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-[0.7813rem] font-semibold text-white shadow-xs hover:opacity-90"
            @click="connectWs"
          >
            <Plug :size="14" />
            连接
          </button>
          <button
            v-else
            type="button"
            class="inline-flex items-center gap-1.5 rounded-lg bg-danger px-4 py-2 text-[0.7813rem] font-semibold text-white shadow-xs hover:opacity-90"
            @click="disconnectWs(false)"
          >
            <Unplug :size="14" />
            {{ wsStatus === 'connecting' ? '取消连接' : '断开' }}
          </button>
        </div>

        <!-- Presets + Status -->
        <div class="mt-2.5 flex flex-wrap items-center justify-between gap-2">
          <div class="flex flex-wrap items-center gap-1.5">
            <span class="font-mono text-[0.6875rem] text-ink-3">快速节点：</span>
            <button
              v-for="p in WS_PRESETS"
              :key="p.id"
              type="button"
              :disabled="wsStatus !== 'idle'"
              class="rounded-md border px-2 py-0.5 font-mono text-[0.6875rem] transition-colors disabled:opacity-50"
              :class="
                prefs.wsUrl === p.url
                  ? 'border-accent/40 bg-accent-soft text-accent-ink'
                  : 'border-line bg-surface-2/60 text-ink-2 hover:text-ink'
              "
              :title="p.desc"
              @click="prefs.wsUrl = p.url"
            >
              {{ p.label }}
            </button>
          </div>

          <span
            class="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[0.6875rem] font-medium"
            :class="
              wsStatus === 'open'
                ? 'border-teal/30 bg-teal-soft text-teal'
                : wsStatus === 'connecting'
                  ? 'border-amber/35 bg-amber-soft text-amber'
                  : 'border-line bg-surface-2 text-ink-3'
            "
          >
            <span
              class="h-1.5 w-1.5 rounded-full"
              :class="wsStatus === 'open' ? 'bg-teal animate-pulse' : wsStatus === 'connecting' ? 'bg-amber animate-ping' : 'bg-ink-3'"
            />
            {{ wsStatus === 'open' ? '已连接' : wsStatus === 'connecting' ? '连接中…' : '未连接' }}
          </span>
        </div>
      </section>

      <!-- Main Split: Composer + Timeline -->
      <div class="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <!-- Left 5 cols: Message Composer & Heartbeat -->
        <div class="flex flex-col gap-4 lg:col-span-5">
          <section class="flex flex-col gap-2.5 rounded-xl border border-line bg-surface p-4 shadow-card">
            <div class="flex items-center justify-between gap-2">
              <span class="font-display text-[0.8438rem] font-semibold text-ink">发送消息</span>
              <div class="flex items-center gap-1.5">
                <button
                  type="button"
                  class="inline-flex items-center gap-1 rounded-md border border-line bg-surface-2 px-2 py-0.5 font-mono text-[0.6875rem] text-ink-2 hover:text-ink"
                  @click="formatJsonField('ws')"
                >
                  <Braces :size="11" />
                  格式化 JSON
                </button>
                <button
                  type="button"
                  class="rounded-md border border-line bg-surface-2 px-2 py-0.5 font-mono text-[0.6875rem] text-ink-2 hover:text-ink"
                  @click="prefs.wsPayload = 'ping'"
                >
                  ping
                </button>
              </div>
            </div>

            <textarea
              v-model="prefs.wsPayload"
              rows="8"
              spellcheck="false"
              class="w-full resize-y rounded-xl border border-line bg-surface-2 p-3 font-mono text-[0.7813rem] leading-relaxed text-ink outline-none focus:border-accent/50 focus:bg-surface"
              placeholder="输入文本或 JSON 帧内容…"
              @keydown.meta.enter="sendWsMessage"
              @keydown.ctrl.enter="sendWsMessage"
            />

            <div class="flex items-center justify-between gap-2">
              <span class="font-mono text-[0.6875rem] text-ink-3">⌘/Ctrl + Enter 发送</span>
              <button
                type="button"
                :disabled="wsStatus !== 'open'"
                class="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-[0.7813rem] font-semibold text-white shadow-xs transition-opacity hover:opacity-90 disabled:opacity-40"
                @click="sendWsMessage"
              >
                <Send :size="13" />
                发送帧
              </button>
            </div>
          </section>

          <!-- Heartbeat Card -->
          <section class="rounded-xl border border-line bg-surface p-4 shadow-card">
            <div class="flex items-center justify-between gap-2">
              <span class="flex items-center gap-1.5 font-display text-[0.8125rem] font-semibold text-ink">
                <Activity :size="14" class="text-accent" />
                自动心跳（Heartbeat）
              </span>
              <button
                type="button"
                class="rounded-full border px-2.5 py-0.5 font-mono text-[0.6875rem] font-medium transition-colors"
                :class="
                  prefs.wsHeartbeatEnabled
                    ? 'border-teal/35 bg-teal-soft text-teal'
                    : 'border-line bg-surface-2 text-ink-3 hover:text-ink'
                "
                @click="toggleWsHeartbeat"
              >
                {{ prefs.wsHeartbeatEnabled ? '已开启' : '未开启' }}
              </button>
            </div>

            <div class="mt-3 grid grid-cols-3 gap-2">
              <div>
                <label class="mb-1 block font-mono text-[0.6875rem] text-ink-3">间隔（秒）</label>
                <input
                  v-model.number="prefs.wsHeartbeatSec"
                  type="number"
                  min="2"
                  max="300"
                  class="w-full rounded-lg border border-line bg-surface-2 px-2.5 py-1.5 font-mono text-[0.75rem] text-ink outline-none focus:border-accent/50"
                  @change="syncWsHeartbeat"
                />
              </div>
              <div class="col-span-2">
                <label class="mb-1 block font-mono text-[0.6875rem] text-ink-3">心跳内容</label>
                <input
                  v-model="prefs.wsHeartbeatMsg"
                  spellcheck="false"
                  class="w-full rounded-lg border border-line bg-surface-2 px-2.5 py-1.5 font-mono text-[0.75rem] text-ink outline-none focus:border-accent/50"
                />
              </div>
            </div>
          </section>
        </div>

        <!-- Right 7 cols: WebSocket Timeline -->
        <section class="flex min-h-[460px] flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-card lg:col-span-7">
          <div class="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface-2/35 px-4 py-2.5">
            <div class="flex items-center gap-1">
              <button
                v-for="f in [
                  { v: 'all', l: '全部' },
                  { v: 'in', l: '接收' },
                  { v: 'out', l: '发送' },
                  { v: 'sys', l: '系统' },
                ]"
                :key="f.v"
                type="button"
                class="rounded-md px-2 py-0.5 text-[0.7188rem] font-medium transition-colors"
                :class="wsFilterDir === f.v ? 'bg-accent-soft text-accent-ink' : 'text-ink-3 hover:text-ink'"
                @click="wsFilterDir = f.v as typeof wsFilterDir"
              >
                {{ f.l }}
              </button>
            </div>

            <div class="flex items-center gap-1.5">
              <div class="relative">
                <Search :size="12" class="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 text-ink-3" />
                <input
                  v-model="wsSearch"
                  placeholder="筛选消息…"
                  class="w-32 rounded-md border border-line bg-surface py-1 pr-2 pl-6 font-mono text-[0.6875rem] text-ink outline-none focus:border-accent/50"
                />
              </div>
              <button
                type="button"
                class="rounded-md border px-2 py-1 font-mono text-[0.6875rem] transition-colors"
                :class="prefs.prettyJson ? 'border-accent/40 bg-accent-soft text-accent-ink' : 'border-line bg-surface text-ink-3'"
                @click="prefs.prettyJson = !prefs.prettyJson"
              >
                JSON 美化
              </button>
              <button
                type="button"
                class="rounded-md border border-line bg-surface p-1 text-ink-3 hover:border-danger/40 hover:text-danger"
                title="清空日志"
                @click="wsLogs = []"
              >
                <Trash2 :size="13" />
              </button>
            </div>
          </div>

          <div class="flex-1 divide-y divide-line/60 overflow-y-auto p-3 max-h-[540px]">
            <div
              v-if="filteredWsLogs.length === 0"
              class="flex h-64 flex-col items-center justify-center text-center font-mono text-[0.7813rem] text-ink-3"
            >
              点击上方「连接」即可开始收发 WebSocket 实时报文
            </div>
            <div v-for="log in filteredWsLogs" :key="log.id" class="py-2.5 first:pt-0">
              <div class="mb-1 flex items-center justify-between gap-2 font-mono text-[0.6875rem]">
                <div class="flex items-center gap-1.5">
                  <span
                    class="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 font-semibold"
                    :class="
                      log.dir === 'out'
                        ? 'bg-accent-soft text-accent-ink'
                        : log.dir === 'in'
                          ? 'bg-teal-soft text-teal'
                          : 'bg-surface-2 text-ink-3'
                    "
                  >
                    <ArrowUpRight v-if="log.dir === 'out'" :size="11" />
                    <ArrowDownLeft v-else-if="log.dir === 'in'" :size="11" />
                    <Info v-else :size="11" />
                    {{ log.dir === 'out' ? 'SEND' : log.dir === 'in' ? 'RECV' : 'SYS' }}
                  </span>
                  <span class="text-ink-3">{{ log.time }}</span>
                  <span v-if="log.bytes > 0" class="text-ink-3">· {{ log.bytes }} B</span>
                </div>
                <button
                  v-if="log.dir !== 'sys'"
                  type="button"
                  class="rounded p-1 text-ink-3 hover:bg-surface-2 hover:text-ink"
                  @click="copyText(log.payload, `ws-${log.id}`)"
                >
                  <Check v-if="copied === `ws-${log.id}`" :size="12" class="text-teal" />
                  <Copy v-else :size="12" />
                </button>
              </div>
              <pre class="overflow-x-auto whitespace-pre-wrap break-all rounded-lg bg-surface-2/55 px-3 py-2 font-mono text-[0.75rem] leading-relaxed text-ink">{{ formatPayloadDisplay(log.payload) }}</pre>
            </div>
          </div>
        </section>
      </div>
    </div>

    <!-- ================================================================== -->
    <!-- MODE 2: MQTT OVER WEBSOCKET DEBUGGER                               -->
    <!-- ================================================================== -->
    <div v-else class="space-y-4">
      <!-- Broker Connection Bar -->
      <section class="space-y-2.5 rounded-xl border border-line bg-surface p-3.5 shadow-card">
        <div class="flex flex-wrap items-center gap-2">
          <input
            v-model="prefs.mqttUrl"
            :disabled="mqttStatus !== 'idle'"
            spellcheck="false"
            placeholder="wss://broker.emqx.io:8084/mqtt"
            class="min-w-[260px] flex-1 rounded-lg border border-line bg-surface-2 px-3 py-2 font-mono text-[0.8125rem] text-ink outline-none focus:border-accent/50 focus:bg-surface disabled:opacity-60"
            @keydown.enter="mqttStatus === 'idle' && connectMqtt()"
          />
          <div class="flex items-center gap-1">
            <input
              v-model="prefs.mqttClientId"
              :disabled="mqttStatus !== 'idle'"
              spellcheck="false"
              placeholder="Client ID"
              class="w-36 rounded-lg border border-line bg-surface-2 px-2.5 py-2 font-mono text-[0.75rem] text-ink outline-none focus:border-accent/50 disabled:opacity-60"
            />
            <button
              type="button"
              :disabled="mqttStatus !== 'idle'"
              class="rounded-lg border border-line bg-surface-2 p-2 text-ink-3 hover:text-ink disabled:opacity-40"
              title="随机 Client ID"
              @click="prefs.mqttClientId = `devbox-${randomSandboxId()}`"
            >
              <RefreshCw :size="13" />
            </button>
          </div>
          <input
            v-model="mqttUsername"
            :disabled="mqttStatus !== 'idle'"
            spellcheck="false"
            placeholder="Username (可选)"
            class="w-32 rounded-lg border border-line bg-surface-2 px-2.5 py-2 font-mono text-[0.75rem] text-ink outline-none focus:border-accent/50 disabled:opacity-60"
          />
          <input
            v-model="mqttPassword"
            :disabled="mqttStatus !== 'idle'"
            type="password"
            placeholder="Password (仅内存)"
            class="w-36 rounded-lg border border-line bg-surface-2 px-2.5 py-2 font-mono text-[0.75rem] text-ink outline-none focus:border-accent/50 disabled:opacity-60"
          />
          <button
            v-if="mqttStatus === 'idle'"
            type="button"
            class="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-[0.7813rem] font-semibold text-white shadow-xs hover:opacity-90"
            @click="connectMqtt"
          >
            <Plug :size="14" />
            连接 Broker
          </button>
          <button
            v-else
            type="button"
            class="inline-flex items-center gap-1.5 rounded-lg bg-danger px-4 py-2 text-[0.7813rem] font-semibold text-white shadow-xs hover:opacity-90"
            @click="disconnectMqtt(false)"
          >
            <Unplug :size="14" />
            {{ mqttStatus === 'connecting' ? '取消连接' : '断开' }}
          </button>
        </div>

        <!-- Broker Presets + Status -->
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex flex-wrap items-center gap-1.5">
            <span class="font-mono text-[0.6875rem] text-ink-3">公共 / 本地 Broker：</span>
            <button
              v-for="p in MQTT_PRESETS"
              :key="p.id"
              type="button"
              :disabled="mqttStatus !== 'idle'"
              class="rounded-md border px-2 py-0.5 font-mono text-[0.6875rem] transition-colors disabled:opacity-50"
              :class="
                prefs.mqttUrl === p.url
                  ? 'border-accent/40 bg-accent-soft text-accent-ink'
                  : 'border-line bg-surface-2/60 text-ink-2 hover:text-ink'
              "
              :title="p.desc"
              @click="prefs.mqttUrl = p.url"
            >
              {{ p.label }}
            </button>
          </div>

          <span
            class="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[0.6875rem] font-medium"
            :class="
              mqttStatus === 'open'
                ? 'border-teal/30 bg-teal-soft text-teal'
                : mqttStatus === 'connecting'
                  ? 'border-amber/35 bg-amber-soft text-amber'
                  : 'border-line bg-surface-2 text-ink-3'
            "
          >
            <span
              class="h-1.5 w-1.5 rounded-full"
              :class="mqttStatus === 'open' ? 'bg-teal animate-pulse' : mqttStatus === 'connecting' ? 'bg-amber animate-ping' : 'bg-ink-3'"
            />
            {{ mqttStatus === 'open' ? 'MQTT 3.1.1 已连接' : mqttStatus === 'connecting' ? '握手中…' : '未连接' }}
          </span>
        </div>
      </section>

      <!-- Main Split: Subscribe/Publish + Message Stream -->
      <div class="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <!-- Left 5 cols: Sandbox + Subscribe + Publish -->
        <div class="flex flex-col gap-4 lg:col-span-5">
          <!-- Isolated Sandbox Strip -->
          <div class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-accent/25 bg-accent-soft/45 px-3.5 py-2.5">
            <div class="min-w-0">
              <div class="flex items-center gap-1.5 text-[0.75rem] font-semibold text-accent-ink">
                <Radio :size="13" />
                临时隔离命名空间（防公共节点串流）
              </div>
              <div class="mt-0.5 truncate font-mono text-[0.6875rem] text-ink-2">
                {{ prefs.mqttSandbox }}/#
              </div>
            </div>
            <button
              type="button"
              class="inline-flex items-center gap-1 rounded-lg border border-accent/35 bg-surface px-2.5 py-1 font-mono text-[0.6875rem] font-medium text-accent-ink hover:bg-accent-soft"
              @click="regenerateSandbox(true)"
            >
              <RefreshCw :size="11" />
              换一个隔离前缀
            </button>
          </div>

          <!-- Subscribe Card -->
          <section class="rounded-xl border border-line bg-surface p-3.5 shadow-card">
            <div class="mb-2 flex items-center justify-between">
              <span class="font-display text-[0.8125rem] font-semibold text-ink">订阅 Topic（Subscribe）</span>
              <span class="font-mono text-[0.6875rem] text-ink-3">已订阅 {{ mqttSubscriptions.length }}</span>
            </div>
            <div class="flex items-center gap-1.5">
              <input
                v-model="prefs.mqttSubTopic"
                spellcheck="false"
                placeholder="例如 devbox/tmp-xxxx/#"
                class="min-w-0 flex-1 rounded-lg border border-line bg-surface-2 px-2.5 py-1.5 font-mono text-[0.75rem] text-ink outline-none focus:border-accent/50"
                @keydown.enter="subscribeMqttTopic()"
              />
              <select
                v-model.number="prefs.mqttSubQos"
                class="rounded-lg border border-line bg-surface-2 px-2 py-1.5 font-mono text-[0.7188rem] text-ink outline-none"
              >
                <option :value="0">QoS 0</option>
                <option :value="1">QoS 1</option>
              </select>
              <button
                type="button"
                :disabled="mqttStatus !== 'open'"
                class="inline-flex items-center gap-1 rounded-lg bg-accent px-3 py-1.5 text-[0.75rem] font-medium text-white hover:opacity-90 disabled:opacity-40"
                @click="subscribeMqttTopic()"
              >
                <Plus :size="13" />
                订阅
              </button>
            </div>

            <div v-if="mqttSubscriptions.length" class="mt-2.5 flex flex-wrap gap-1.5">
              <span
                v-for="sub in mqttSubscriptions"
                :key="sub.topic"
                class="inline-flex items-center gap-1 rounded-full border border-teal/30 bg-teal-soft/70 px-2.5 py-0.5 font-mono text-[0.6875rem] text-teal"
              >
                <button
                  type="button"
                  class="hover:underline"
                  title="点击填入下方 Publish Topic"
                  @click="prefs.mqttPubTopic = sub.topic.replace(/\/#$/, '/test')"
                >
                  {{ sub.topic }} (Q{{ sub.qos }})
                </button>
                <button
                  type="button"
                  class="ml-0.5 rounded-full p-0.5 hover:bg-teal/15"
                  @click="unsubscribeMqttTopic(sub.topic)"
                >
                  <X :size="10" />
                </button>
              </span>
            </div>
          </section>

          <!-- Publish Card -->
          <section class="flex flex-col gap-2.5 rounded-xl border border-line bg-surface p-3.5 shadow-card">
            <div class="flex items-center justify-between gap-2">
              <span class="font-display text-[0.8125rem] font-semibold text-ink">发布消息（Publish）</span>
              <button
                type="button"
                class="inline-flex items-center gap-1 rounded-md border border-line bg-surface-2 px-2 py-0.5 font-mono text-[0.6875rem] text-ink-2 hover:text-ink"
                @click="formatJsonField('mqtt')"
              >
                <Braces :size="11" />
                格式化 JSON
              </button>
            </div>

            <div class="flex flex-wrap items-center gap-1.5">
              <input
                v-model="prefs.mqttPubTopic"
                spellcheck="false"
                placeholder="Topic，如 devbox/tmp-xxxx/test"
                class="min-w-0 flex-1 rounded-lg border border-line bg-surface-2 px-2.5 py-1.5 font-mono text-[0.75rem] text-ink outline-none focus:border-accent/50"
              />
              <select
                v-model.number="prefs.mqttPubQos"
                class="rounded-lg border border-line bg-surface-2 px-2 py-1.5 font-mono text-[0.7188rem] text-ink outline-none"
              >
                <option :value="0">QoS 0</option>
                <option :value="1">QoS 1</option>
              </select>
              <label class="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-line bg-surface-2 px-2 py-1.5 font-mono text-[0.7188rem] text-ink-2">
                <input v-model="prefs.mqttPubRetain" type="checkbox" class="accent-accent" />
                Retain
              </label>
            </div>

            <textarea
              v-model="prefs.mqttPubPayload"
              rows="6"
              spellcheck="false"
              class="w-full resize-y rounded-xl border border-line bg-surface-2 p-3 font-mono text-[0.7813rem] leading-relaxed text-ink outline-none focus:border-accent/50 focus:bg-surface"
              placeholder="输入要发布的 Payload…"
              @keydown.meta.enter="publishMqttMessage"
              @keydown.ctrl.enter="publishMqttMessage"
            />

            <div class="flex items-center justify-between">
              <span class="font-mono text-[0.6875rem] text-ink-3">⌘/Ctrl + Enter 发布</span>
              <button
                type="button"
                :disabled="mqttStatus !== 'open'"
                class="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-[0.7813rem] font-semibold text-white shadow-xs hover:opacity-90 disabled:opacity-40"
                @click="publishMqttMessage"
              >
                <Send :size="13" />
                发布消息
              </button>
            </div>
          </section>
        </div>

        <!-- Right 7 cols: MQTT Timeline -->
        <section class="flex min-h-[500px] flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-card lg:col-span-7">
          <div class="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface-2/35 px-4 py-2.5">
            <div class="flex items-center gap-1">
              <button
                v-for="f in [
                  { v: 'all', l: '全部' },
                  { v: 'in', l: '收到' },
                  { v: 'out', l: '发出' },
                  { v: 'sys', l: '系统' },
                ]"
                :key="f.v"
                type="button"
                class="rounded-md px-2 py-0.5 text-[0.7188rem] font-medium transition-colors"
                :class="mqttFilterDir === f.v ? 'bg-accent-soft text-accent-ink' : 'text-ink-3 hover:text-ink'"
                @click="mqttFilterDir = f.v as typeof mqttFilterDir"
              >
                {{ f.l }}
              </button>
            </div>

            <div class="flex items-center gap-1.5">
              <div class="relative">
                <Search :size="12" class="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 text-ink-3" />
                <input
                  v-model="mqttSearch"
                  placeholder="筛选 Topic / 内容…"
                  class="w-36 rounded-md border border-line bg-surface py-1 pr-2 pl-6 font-mono text-[0.6875rem] text-ink outline-none focus:border-accent/50"
                />
              </div>
              <button
                type="button"
                class="rounded-md border px-2 py-1 font-mono text-[0.6875rem] transition-colors"
                :class="prefs.prettyJson ? 'border-accent/40 bg-accent-soft text-accent-ink' : 'border-line bg-surface text-ink-3'"
                @click="prefs.prettyJson = !prefs.prettyJson"
              >
                JSON 美化
              </button>
              <button
                type="button"
                class="rounded-md border border-line bg-surface p-1 text-ink-3 hover:border-danger/40 hover:text-danger"
                title="清空日志"
                @click="mqttLogs = []"
              >
                <Trash2 :size="13" />
              </button>
            </div>
          </div>

          <div class="flex-1 divide-y divide-line/60 overflow-y-auto p-3 max-h-[580px]">
            <div
              v-if="filteredMqttLogs.length === 0"
              class="flex h-64 flex-col items-center justify-center text-center font-mono text-[0.7813rem] text-ink-3"
            >
              点击「连接 Broker」后将自动订阅隔离命名空间，直接点「发布消息」即可秒测收发
            </div>
            <div v-for="log in filteredMqttLogs" :key="log.id" class="py-2.5 first:pt-0">
              <div class="mb-1 flex flex-wrap items-center justify-between gap-2 font-mono text-[0.6875rem]">
                <div class="flex flex-wrap items-center gap-1.5">
                  <span
                    class="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 font-semibold"
                    :class="
                      log.dir === 'out'
                        ? 'bg-accent-soft text-accent-ink'
                        : log.dir === 'in'
                          ? 'bg-teal-soft text-teal'
                          : 'bg-surface-2 text-ink-3'
                    "
                  >
                    {{ log.dir === 'out' ? 'PUB' : log.dir === 'in' ? 'MSG' : 'SYS' }}
                  </span>
                  <span
                    v-if="log.topic"
                    class="rounded border border-line bg-surface-2 px-1.5 py-0.5 font-semibold text-ink"
                  >
                    {{ log.topic }}
                  </span>
                  <span v-if="log.qos !== undefined" class="text-ink-3">QoS {{ log.qos }}</span>
                  <span v-if="log.retain" class="rounded bg-amber-soft px-1 text-amber">RETAIN</span>
                  <span class="text-ink-3">{{ log.time }}</span>
                  <span v-if="log.bytes > 0" class="text-ink-3">· {{ log.bytes }} B</span>
                </div>
                <button
                  v-if="log.dir !== 'sys'"
                  type="button"
                  class="rounded p-1 text-ink-3 hover:bg-surface-2 hover:text-ink"
                  @click="copyText(log.payload, `mqtt-${log.id}`)"
                >
                  <Check v-if="copied === `mqtt-${log.id}`" :size="12" class="text-teal" />
                  <Copy v-else :size="12" />
                </button>
              </div>
              <pre class="overflow-x-auto whitespace-pre-wrap break-all rounded-lg bg-surface-2/55 px-3 py-2 font-mono text-[0.75rem] leading-relaxed text-ink">{{ formatPayloadDisplay(log.payload) }}</pre>
            </div>
          </div>
        </section>
      </div>
    </div>

    <!-- ================================================================== -->
    <!-- RIGHT SLIDE-OVER DRAWER: 3-SECOND LOCAL TEMP SERVER RECIPES        -->
    <!-- ================================================================== -->
    <Teleport to="body">
      <Transition name="ws-drawer-fade">
        <div
          v-if="drawerOpen"
          class="fixed inset-0 z-50 flex justify-end bg-black/25 backdrop-blur-[1px]"
          @click.self="drawerOpen = false"
        >
          <aside class="ws-drawer-panel flex h-full w-full max-w-[540px] flex-col border-l border-line bg-surface shadow-2xl">
            <div class="flex shrink-0 items-center justify-between gap-2 border-b border-line px-5 py-3.5">
              <div class="flex items-center gap-2">
                <Terminal :size="16" class="text-accent" />
                <h2 class="font-display text-[0.9375rem] font-bold text-ink">
                  本机 3 秒临时起服命令
                </h2>
              </div>
              <button
                type="button"
                class="rounded-lg p-1.5 text-ink-3 hover:bg-surface-2 hover:text-ink"
                title="关闭 (Esc)"
                @click="drawerOpen = false"
              >
                <X :size="17" />
              </button>
            </div>

            <div class="shrink-0 border-b border-line/80 bg-surface-2/40 px-5 py-2.5 text-[0.75rem] text-ink-2">
              DevBox 保持 100% 纯前端部署、不占用任何服务器资源。若需在本机快速拉起真实测试服务端，选好协议与端口复制命令到终端即可。
            </div>

            <!-- Protocol Tabs -->
            <div class="flex shrink-0 border-b border-line px-5">
              <button
                v-for="t in [
                  { id: 'https', label: 'HTTPS Mock' },
                  { id: 'ws', label: 'WebSocket 服务' },
                  { id: 'mqtt', label: 'MQTT Broker' },
                ]"
                :key="t.id"
                type="button"
                class="flex-1 border-b-2 py-2.5 text-center text-[0.8125rem] font-medium transition-colors"
                :class="
                  serverProto === t.id
                    ? 'border-accent text-accent-ink'
                    : 'border-transparent text-ink-2 hover:text-ink'
                "
                @click="selectServerProto(t.id as LocalServerProtocol)"
              >
                {{ t.label }}
              </button>
            </div>

            <div class="flex-1 space-y-4 overflow-y-auto px-5 py-4">
              <!-- Port & Mock JSON Options -->
              <div class="grid grid-cols-1 gap-3 rounded-xl border border-line bg-surface-2/40 p-3 sm:grid-cols-3">
                <div>
                  <label class="mb-1 block font-mono text-[0.6875rem] text-ink-3">监听端口</label>
                  <input
                    v-model.number="serverPort"
                    type="number"
                    min="1024"
                    max="65535"
                    class="w-full rounded-lg border border-line bg-surface px-2.5 py-1.5 font-mono text-[0.7813rem] text-ink outline-none focus:border-accent/50"
                  />
                </div>
                <div v-if="serverProto === 'https'" class="sm:col-span-2">
                  <label class="mb-1 block font-mono text-[0.6875rem] text-ink-3">Mock 返回 JSON</label>
                  <input
                    v-model="serverMockJson"
                    spellcheck="false"
                    class="w-full rounded-lg border border-line bg-surface px-2.5 py-1.5 font-mono text-[0.75rem] text-ink outline-none focus:border-accent/50"
                  />
                </div>
                <div v-else class="flex items-end sm:col-span-2">
                  <span class="font-mono text-[0.6875rem] text-ink-3">
                    启动后在左侧直接填入
                    <code class="rounded bg-surface px-1 py-0.5 text-ink">
                      {{ serverProto === 'ws' ? `ws://localhost:${serverPort}` : `ws://localhost:${serverPort}` }}
                    </code>
                    即可连上测试
                  </span>
                </div>
              </div>

              <!-- Recipes List -->
              <div
                v-for="r in localRecipes"
                :key="r.id"
                class="overflow-hidden rounded-xl border border-line bg-surface-2/40"
              >
                <div class="flex items-start justify-between gap-2 border-b border-line bg-surface/70 px-3.5 py-2.5">
                  <div>
                    <div class="text-[0.8125rem] font-semibold text-ink">{{ r.title }}</div>
                    <p class="mt-0.5 text-[0.7188rem] text-ink-3">{{ r.desc }}</p>
                  </div>
                  <span class="shrink-0 rounded-full border border-line bg-surface-2 px-2 py-0.5 font-mono text-[0.625rem] text-ink-2">
                    {{ r.runtime }}
                  </span>
                </div>

                <div class="p-3">
                  <pre class="overflow-x-auto whitespace-pre-wrap break-all rounded-lg border border-line bg-surface p-2.5 font-mono text-[0.7188rem] leading-relaxed text-ink">{{ r.command }}</pre>
                  <div class="mt-2 flex justify-end">
                    <button
                      type="button"
                      class="inline-flex items-center gap-1 rounded-lg bg-accent px-3 py-1.5 text-[0.7188rem] font-medium text-white hover:opacity-90"
                      @click="copyText(r.command, r.id, '已复制启动命令')"
                    >
                      <Check v-if="copied === r.id" :size="12" />
                      <Copy v-else :size="12" />
                      {{ copied === r.id ? '已复制' : '复制单行命令' }}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </aside>
        </div>
      </Transition>
    </Teleport>
  </ToolShell>
</template>

<style scoped>
.ws-drawer-fade-enter-active,
.ws-drawer-fade-leave-active {
  transition: opacity 0.18s ease;
}
.ws-drawer-fade-enter-active .ws-drawer-panel,
.ws-drawer-fade-leave-active .ws-drawer-panel {
  transition: transform 0.22s cubic-bezier(0.22, 1, 0.36, 1);
}
.ws-drawer-fade-enter-from,
.ws-drawer-fade-leave-to {
  opacity: 0;
}
.ws-drawer-fade-enter-from .ws-drawer-panel,
.ws-drawer-fade-leave-to .ws-drawer-panel {
  transform: translateX(100%);
}
</style>
