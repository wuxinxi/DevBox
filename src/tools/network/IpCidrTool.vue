<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  AlertTriangle,
  Binary,
  Check,
  CheckCircle2,
  Copy,
  GitFork,
  Network,
  ShieldCheck,
  XCircle,
} from 'lucide-vue-next'
import ToolShell from '@/components/tool-kit/ToolShell.vue'
import {
  checkIpMembership,
  parseCidrInput,
  splitSubnet,
} from './cidr'
import { getTool } from '@/core/registry/tools'
import { usePersisted } from '@/core/composables/usePersisted'
import { useToast } from '@/core/composables/useToast'

const tool = getTool('ip-cidr')!
const { toast } = useToast()

const PRESETS = [
  { label: '局域网 /24', value: '192.168.1.10/24' },
  { label: 'VPC /20', value: '172.16.32.5/20' },
  { label: '内网 A 类 /8', value: '10.0.0.1/8' },
  { label: 'CGNAT /10', value: '100.64.0.1/10' },
  { label: '点对点 /31', value: '192.168.1.0/31' },
  { label: '单机 /32', value: '8.8.8.8/32' },
]

const state = usePersisted('tool:ip-cidr', {
  input: '192.168.1.10/24',
  checkIps: '192.168.1.1\n192.168.1.254\n192.168.2.1',
  splitDelta: 2, // default split into 2^2 = 4 subnets
})

const copied = ref('')
const parsed = computed(() => parseCidrInput(state.input))
const info = computed(() => parsed.value.info)

const prefixValue = computed({
  get: () => info.value?.prefix ?? 24,
  set: (p: number) => {
    const clamped = Math.max(0, Math.min(32, Math.round(p)))
    const baseIp = info.value?.ip ?? '192.168.1.10'
    state.input = `${baseIp}/${clamped}`
  },
})

const availableDeltas = computed(() => {
  if (!info.value) return []
  const maxDelta = Math.min(6, 32 - info.value.prefix)
  return Array.from({ length: maxDelta }, (_, i) => {
    const delta = i + 1
    const targetPrefix = info.value!.prefix + delta
    return { delta, targetPrefix, count: 2 ** delta }
  })
})

watch(
  () => info.value?.prefix,
  (p) => {
    if (p === undefined) return
    const maxDelta = 32 - p
    if (maxDelta <= 0) return
    if (state.splitDelta > maxDelta || state.splitDelta < 1) {
      state.splitDelta = Math.min(2, maxDelta)
    }
  },
)

const splitResult = computed(() => {
  if (!info.value || info.value.prefix >= 32) return null
  const target = Math.min(32, info.value.prefix + Math.max(1, state.splitDelta))
  return { target, ...splitSubnet(info.value, target, 64) }
})

const checkResults = computed(() => {
  if (!info.value) return []
  return checkIpMembership(state.checkIps, info.value)
})

const metrics = computed(() => {
  const d = info.value
  if (!d) return []
  return [
    { key: 'cidr', label: '标准 CIDR', value: d.cidr, highlight: true },
    { key: 'network', label: '网络地址', value: d.network },
    { key: 'broadcast', label: '广播地址', value: d.broadcast },
    {
      key: 'range',
      label: d.prefix === 32 ? '唯一主机' : '可用主机范围',
      value: d.prefix === 32 ? d.firstHost : `${d.firstHost} – ${d.lastHost}`,
    },
    { key: 'mask', label: '子网掩码', value: d.mask },
    { key: 'wildcard', label: '反掩码 (Wildcard)', value: d.wildcard },
    {
      key: 'hosts',
      label: '可用主机 / 总地址',
      value: `${d.usableCount.toLocaleString()} / ${d.totalCount.toLocaleString()}`,
    },
    { key: 'int', label: '整数 / 十六进制', value: `${d.ipInt} · ${d.hex}` },
  ]
})

async function copyText(value: string, key: string, label?: string) {
  try {
    await navigator.clipboard.writeText(value)
    copied.value = key
    setTimeout(() => {
      if (copied.value === key) copied.value = ''
    }, 1200)
    if (label) toast(`已复制 ${label}`)
  } catch {
    toast('复制失败', 'error')
  }
}

function setPrefixFromBit(bitIndex: number) {
  prefixValue.value = bitIndex + 1
}
</script>

<template>
  <ToolShell :tool="tool">
    <!-- Presets -->
    <div class="mb-4 flex flex-wrap items-center gap-1.5">
      <span class="mr-1 font-mono text-[0.6875rem] uppercase tracking-widest text-ink-3">常用示例</span>
      <button
        v-for="p in PRESETS"
        :key="p.value"
        class="rounded-lg border px-2.5 py-1 text-[0.75rem] font-medium transition-all"
        :class="
          state.input.trim() === p.value
            ? 'border-blue/40 bg-blue-soft text-blue'
            : 'border-line bg-surface text-ink-2 hover:border-line-2 hover:text-ink'
        "
        @click="state.input = p.value"
      >
        {{ p.label }}
      </button>
    </div>

    <!-- Main Input + Prefix Slider Card -->
    <section class="rounded-xl border border-line bg-surface p-4 shadow-card sm:p-5">
      <div class="flex flex-col gap-4 lg:flex-row lg:items-end">
        <div class="min-w-0 flex-1">
          <label class="mb-2 flex items-center gap-2 font-mono text-[0.6875rem] uppercase tracking-widest text-ink-3">
            <Network :size="13" class="text-blue" />
            输入 IPv4 / CIDR 或 IP + 子网掩码
          </label>
          <input
            v-model="state.input"
            class="w-full rounded-xl border bg-surface-2 px-4 py-3 font-mono text-[1rem] outline-none transition-colors placeholder:text-ink-3 focus:bg-surface"
            :class="parsed.error ? 'border-danger/60 text-danger' : 'border-line focus:border-blue/50'"
            placeholder="192.168.1.10/24 或 192.168.1.10 255.255.255.0"
          />
        </div>

        <div class="w-full lg:w-80">
          <div class="mb-2 flex items-center justify-between">
            <span class="font-mono text-[0.6875rem] uppercase tracking-widest text-ink-3">掩码前缀</span>
            <span class="rounded-md bg-blue-soft px-2 py-0.5 font-mono text-[0.7813rem] font-bold text-blue">
              /{{ prefixValue }}
            </span>
          </div>
          <input
            v-model.number="prefixValue"
            type="range"
            min="0"
            max="32"
            class="h-2 w-full cursor-pointer accent-blue"
          />
          <div class="mt-1 flex justify-between font-mono text-[0.6875rem] text-ink-3">
            <span>/0</span>
            <span>/8</span>
            <span>/16</span>
            <span>/24</span>
            <span>/32</span>
          </div>
        </div>
      </div>

      <p v-if="parsed.error" class="mt-3 flex items-center gap-1.5 text-[0.7813rem] text-danger">
        <AlertTriangle :size="14" /> {{ parsed.error }}
      </p>

      <div v-else-if="info" class="mt-3.5 flex flex-wrap items-center gap-2">
        <span
          class="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[0.6875rem] font-medium"
          :class="
            info.scope.kind === 'private'
              ? 'border-teal/25 bg-teal-soft text-teal'
              : info.scope.kind === 'public'
                ? 'border-blue/25 bg-blue-soft text-blue'
                : 'border-amber/25 bg-amber-soft text-amber'
          "
        >
          <ShieldCheck :size="12" />
          {{ info.scope.label }}
        </span>
        <span class="rounded-full border border-line bg-surface-2 px-2.5 py-0.5 font-mono text-[0.6875rem] text-ink-2">
          {{ info.ipClass }}
        </span>
        <span class="font-mono text-[0.6875rem] text-ink-3">
          网络位 {{ info.prefix }} bit · 主机位 {{ 32 - info.prefix }} bit
        </span>
      </div>
    </section>

    <template v-if="info">
      <!-- 32-Bit Binary Bitmask Visualizer -->
      <section class="mt-4 rounded-xl border border-line bg-surface p-4 shadow-card">
        <div class="mb-3 flex flex-wrap items-center gap-2">
          <Binary :size="15" class="text-blue" />
          <span class="font-display text-[0.8438rem] font-semibold">32 位二进制掩码视图</span>
          <span class="font-mono text-[0.6875rem] text-ink-3">点击任意位快速切换前缀长度</span>
          <div class="ml-auto flex items-center gap-3 font-mono text-[0.6875rem]">
            <span class="inline-flex items-center gap-1.5 text-blue">
              <span class="h-2.5 w-2.5 rounded-xs bg-blue" /> 网络位 ({{ info.prefix }})
            </span>
            <span class="inline-flex items-center gap-1.5 text-amber">
              <span class="h-2.5 w-2.5 rounded-xs bg-amber" /> 主机位 ({{ 32 - info.prefix }})
            </span>
          </div>
        </div>

        <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
          <div
            v-for="(oct, oi) in info.binaryOctets"
            :key="oi"
            class="rounded-xl border border-line bg-surface-2/40 p-2.5"
          >
            <div class="mb-1.5 flex items-center justify-between font-mono text-[0.6875rem] text-ink-3">
              <span>第 {{ oi + 1 }} 段</span>
              <span class="font-semibold text-ink-2">{{ info.ip.split('.')[oi] }}</span>
            </div>
            <div class="grid grid-cols-8 gap-1">
              <button
                v-for="b in oct.bits"
                :key="b.index"
                type="button"
                class="flex h-7 items-center justify-center rounded-md border font-mono text-[0.75rem] font-semibold transition-all hover:scale-105"
                :class="
                  b.isNetwork
                    ? 'border-blue/30 bg-blue-soft text-blue'
                    : 'border-amber/30 bg-amber-soft text-amber'
                "
                :title="`第 ${b.index + 1} 位（点击设为 /${b.index + 1}）`"
                @click="setPrefixFromBit(b.index)"
              >
                {{ b.bit }}
              </button>
            </div>
          </div>
        </div>
      </section>

      <!-- Key Metrics Grid -->
      <div class="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        <button
          v-for="m in metrics"
          :key="m.key"
          class="group rounded-xl border bg-surface px-3.5 py-3 text-left shadow-card transition-all"
          :class="m.highlight ? 'border-blue/40 hover:border-blue' : 'border-line hover:border-blue/40'"
          @click="copyText(m.value, m.key, m.label)"
        >
          <div class="mb-1 flex items-center gap-2">
            <span class="font-mono text-[0.6875rem] font-semibold uppercase tracking-widest text-blue">{{ m.label }}</span>
            <Check v-if="copied === m.key" :size="13" class="ml-auto text-teal" />
            <Copy v-else :size="13" class="ml-auto text-ink-3 opacity-0 transition-opacity group-hover:opacity-100" />
          </div>
          <p class="truncate font-mono text-[0.8125rem] font-medium text-ink" :title="m.value">{{ m.value }}</p>
        </button>
      </div>

      <!-- Bottom 2-Column Utilities -->
      <div class="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-12">
        <!-- IP Membership Checker -->
        <section class="flex flex-col rounded-xl border border-line bg-surface p-4 shadow-card lg:col-span-5">
          <div class="mb-2.5 flex items-center gap-2">
            <CheckCircle2 :size="15" class="text-teal" />
            <span class="font-display text-[0.8438rem] font-semibold">IP 归属检测</span>
            <span class="ml-auto font-mono text-[0.6875rem] text-ink-3">支持换行或逗号批量</span>
          </div>
          <textarea
            v-model="state.checkIps"
            rows="3"
            class="w-full resize-y rounded-lg border border-line bg-surface-2 px-3 py-2 font-mono text-[0.7813rem] outline-none transition-colors placeholder:text-ink-3 focus:border-teal/50 focus:bg-surface"
            placeholder="输入要检测的 IP，每行一个…"
          />
          <div v-if="checkResults.length" class="mt-3 max-h-52 space-y-1.5 overflow-auto pr-1">
            <div
              v-for="(item, idx) in checkResults"
              :key="idx"
              class="flex items-center justify-between rounded-lg border px-3 py-1.5 font-mono text-[0.75rem]"
              :class="
                !item.valid
                  ? 'border-line bg-surface-2 text-ink-3'
                  : item.inside
                    ? 'border-teal/25 bg-teal-soft/70 text-teal'
                    : 'border-rose/25 bg-rose-soft/70 text-rose'
              "
            >
              <span class="truncate">{{ item.raw }}</span>
              <span class="ml-2 inline-flex shrink-0 items-center gap-1 text-[0.6875rem] font-semibold">
                <template v-if="!item.valid">格式无效</template>
                <template v-else-if="item.inside">
                  <CheckCircle2 :size="13" /> 属于网段
                </template>
                <template v-else>
                  <XCircle :size="13" /> 不在网段内
                </template>
              </span>
            </div>
          </div>
        </section>

        <!-- Subnet Splitter -->
        <section class="flex flex-col rounded-xl border border-line bg-surface p-4 shadow-card lg:col-span-7">
          <div class="mb-3 flex flex-wrap items-center gap-2">
            <GitFork :size="15" class="text-blue" />
            <span class="font-display text-[0.8438rem] font-semibold">子网等分拆解</span>
            <div v-if="availableDeltas.length" class="ml-auto flex flex-wrap items-center gap-1">
              <button
                v-for="opt in availableDeltas"
                :key="opt.delta"
                class="rounded-md border px-2 py-0.5 font-mono text-[0.6875rem] font-medium transition-all"
                :class="
                  state.splitDelta === opt.delta
                    ? 'border-blue/40 bg-blue-soft text-blue'
                    : 'border-line bg-surface-2 text-ink-2 hover:text-ink'
                "
                @click="state.splitDelta = opt.delta"
              >
                /{{ opt.targetPrefix }} ({{ opt.count }})
              </button>
            </div>
          </div>

          <div v-if="!splitResult || !splitResult.items.length" class="flex flex-1 items-center justify-center py-8 text-[0.7813rem] text-ink-3">
            当前为 /32 单主机地址，无法继续拆分子网
          </div>
          <div v-else class="max-h-64 overflow-auto rounded-lg border border-line">
            <table class="w-full border-collapse text-left font-mono text-[0.75rem]">
              <thead class="sticky top-0 bg-surface-2 text-[0.6875rem] uppercase text-ink-3">
                <tr>
                  <th class="border-b border-line px-3 py-2">子网 CIDR</th>
                  <th class="border-b border-line px-3 py-2">可用范围</th>
                  <th class="border-b border-line px-3 py-2 text-right">可用数</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="sub in splitResult.items"
                  :key="sub.cidr"
                  class="cursor-pointer border-b border-line/60 transition-colors last:border-0 hover:bg-blue-soft/40"
                  title="点击复制 CIDR"
                  @click="copyText(sub.cidr, `sub-${sub.cidr}`, sub.cidr)"
                >
                  <td class="px-3 py-1.5 font-semibold text-blue">
                    {{ copied === `sub-${sub.cidr}` ? '已复制 ✓' : sub.cidr }}
                  </td>
                  <td class="px-3 py-1.5 text-ink-2">{{ sub.range }}</td>
                  <td class="px-3 py-1.5 text-right text-ink-3">{{ sub.usable.toLocaleString() }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </template>
  </ToolShell>
</template>
