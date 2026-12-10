<script setup lang="ts">
import { computed } from 'vue'
import { Download, Sparkles } from 'lucide-vue-next'
import ToolShell from '@/components/tool-kit/ToolShell.vue'
import IOPanel from '@/components/tool-kit/IOPanel.vue'
import SegmentedControl from '@/components/tool-kit/SegmentedControl.vue'
import ToggleSwitch from '@/components/tool-kit/ToggleSwitch.vue'
import SwapButton from '@/components/tool-kit/SwapButton.vue'
import { convertConfig, type ConfigFormat } from '@/core/convert/config'
import { getTool } from '@/core/registry/tools'
import { usePersisted } from '@/core/composables/usePersisted'
import { useToast } from '@/core/composables/useToast'

const tool = getTool('json-yaml')!
const { toast } = useToast()

const SAMPLE_YAML = `services:
  web:
    image: node:22-alpine
    ports:
      - "3000:3000"
    environment:
      NODE_ENV: production
      API_URL: https://api.devbox.local
    restart: unless-stopped
  redis:
    image: redis:7-alpine
    command: redis-server --appendonly yes`

const SAMPLE_JSON = `{
  "app": {
    "name": "DevBox",
    "port": 3000,
    "debug": false
  },
  "database": {
    "host": "127.0.0.1",
    "port": 5432,
    "name": "devbox_prod",
    "ssl": true
  },
  "redis": {
    "url": "redis://localhost:6379/0",
    "ttl": 3600
  }
}`

const SAMPLE_ENV = `# 应用基础配置
APP__NAME=DevBox
APP__PORT=3000
APP__DEBUG=false

# 数据库配置
DATABASE__HOST=127.0.0.1
DATABASE__PORT=5432
DATABASE__NAME="devbox_prod"
DATABASE__SSL=true`

const FORMAT_OPTS = [
  { value: 'json', label: 'JSON' },
  { value: 'yaml', label: 'YAML' },
  { value: 'env', label: '.env' },
]

const INDENT_OPTS = [
  { value: '2', label: '2 空格' },
  { value: '4', label: '4 空格' },
]

const state = usePersisted('tool:config-convert', {
  from: 'yaml' as ConfigFormat,
  to: 'json' as ConfigFormat,
  input: SAMPLE_YAML,
  indent: '2',
  sortKeys: false,
  envExportPrefix: false,
  envNestedDoubleUnderscore: true,
})

const result = computed(() =>
  convertConfig(state.input, state.from, state.to, {
    indent: Number(state.indent) || 2,
    sortKeys: state.sortKeys,
    envExportPrefix: state.envExportPrefix,
    envNestedDoubleUnderscore: state.envNestedDoubleUnderscore,
  }),
)

const fromLabel = computed(() => FORMAT_OPTS.find((f) => f.value === state.from)?.label ?? '')
const toLabel = computed(() => FORMAT_OPTS.find((f) => f.value === state.to)?.label ?? '')

function swap() {
  const prevFrom = state.from
  state.from = state.to
  state.to = prevFrom
  if (result.value.output && !result.value.error) {
    state.input = result.value.output
  }
}

function loadSample(fmt: ConfigFormat, text: string) {
  state.from = fmt
  if (state.to === fmt) {
    state.to = fmt === 'json' ? 'yaml' : 'json'
  }
  state.input = text
}

function downloadOut() {
  if (!result.value.output) return
  const ext = state.to === 'env' ? '.env' : `config.${state.to}`
  const blob = new Blob([result.value.output], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = ext
  a.click()
  URL.revokeObjectURL(url)
  toast(`已下载 ${ext}`)
}
</script>

<template>
  <ToolShell :tool="tool">
    <!-- Top Controls -->
    <div class="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2.5">
      <div class="flex items-center gap-2">
        <span class="font-mono text-[0.6875rem] uppercase tracking-widest text-ink-3">源</span>
        <SegmentedControl v-model="state.from" :options="FORMAT_OPTS" />
        <span class="font-mono text-[0.75rem] text-ink-3">→</span>
        <SegmentedControl v-model="state.to" :options="FORMAT_OPTS" />
      </div>

      <SegmentedControl v-if="state.to !== 'env'" v-model="state.indent" :options="INDENT_OPTS" />
      <ToggleSwitch v-model="state.sortKeys" label="按键排序" />
      <ToggleSwitch
        v-if="state.from === 'env' || state.to === 'env'"
        v-model="state.envNestedDoubleUnderscore"
        label="双下划线嵌套 (__)"
      />
      <ToggleSwitch v-if="state.to === 'env'" v-model="state.envExportPrefix" label="export 前缀" />

      <div class="ml-auto flex flex-wrap items-center gap-1.5">
        <span class="hidden items-center gap-1 font-mono text-[0.6875rem] uppercase tracking-widest text-ink-3 sm:inline-flex">
          <Sparkles :size="12" /> 示例
        </span>
        <button
          class="rounded-lg border border-line bg-surface px-2.5 py-1 text-[0.75rem] font-medium text-ink-2 transition-all hover:border-violet/40 hover:text-violet"
          @click="loadSample('yaml', SAMPLE_YAML)"
        >
          Docker YAML
        </button>
        <button
          class="rounded-lg border border-line bg-surface px-2.5 py-1 text-[0.75rem] font-medium text-ink-2 transition-all hover:border-violet/40 hover:text-violet"
          @click="loadSample('json', SAMPLE_JSON)"
        >
          JSON 配置
        </button>
        <button
          class="rounded-lg border border-line bg-surface px-2.5 py-1 text-[0.75rem] font-medium text-ink-2 transition-all hover:border-violet/40 hover:text-violet"
          @click="loadSample('env', SAMPLE_ENV)"
        >
          .env
        </button>
        <button
          class="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 py-1 text-[0.75rem] font-medium text-ink-2 transition-all hover:border-accent/40 hover:text-accent-ink disabled:opacity-40"
          :disabled="!result.output"
          @click="downloadOut"
        >
          <Download :size="13" />
          导出
        </button>
      </div>
    </div>

    <!-- Split Editor -->
    <div class="flex flex-col gap-3 lg:flex-row lg:items-stretch">
      <div class="min-w-0 flex-1">
        <IOPanel
          v-model="state.input"
          :label="`输入 (${fromLabel})`"
          :lang="state.from === 'json' ? 'json' : 'text'"
          :lint="state.from === 'json'"
          line-numbers
          :fold="state.from === 'json'"
          :error="result.error"
          placeholder="粘贴 JSON、YAML 或 .env 配置…"
          tall
        />
      </div>

      <SwapButton @swap="swap" />

      <div class="min-w-0 flex-1">
        <IOPanel
          :model-value="result.output"
          :label="`输出 (${toLabel})`"
          :lang="state.to === 'json' ? 'json' : 'text'"
          line-numbers
          :fold="state.to === 'json'"
          readonly
          accent
          placeholder="转换结果将实时显示在这里"
          tall
        />
      </div>
    </div>

    <p class="mt-3 font-mono text-[0.6875rem] leading-relaxed text-ink-3">
      支持 JSON、YAML 与 .env 三向互转；开启「双下划线嵌套 (__)」可将 <code class="text-ink-2">DATABASE__HOST</code> 自动还原为嵌套对象，导出 .env 时自动处理引号与转义。
    </p>
  </ToolShell>
</template>
