<script setup lang="ts">
import { ref, watch } from 'vue'
import { Fingerprint, Copy, Check } from 'lucide-vue-next'
import ToolShell from '@/components/tool-kit/ToolShell.vue'
import IOPanel from '@/components/tool-kit/IOPanel.vue'
import ToggleSwitch from '@/components/tool-kit/ToggleSwitch.vue'
import { getTool } from '@/core/registry/tools'
import { usePersisted } from '@/core/composables/usePersisted'
import { md5 } from '@/core/crypto/md5'

const tool = getTool('hash')!
const SAMPLE = 'Hello, DevBox! 你好，世界'

const ALGOS = [
  { id: 'md5', label: 'MD5', bits: 128 },
  { id: 'sha1', label: 'SHA-1', bits: 160 },
  { id: 'sha256', label: 'SHA-256', bits: 256 },
  { id: 'sha512', label: 'SHA-512', bits: 512 },
] as const
type Algo = (typeof ALGOS)[number]['id']

const state = usePersisted('tool:hash', { upper: false, input: SAMPLE })
const digests = ref<Record<Algo, string>>({ md5: '', sha1: '', sha256: '', sha512: '' })
const copied = ref<Algo | ''>('')

async function sha(algo: Exclude<Algo, 'md5'>, text: string): Promise<string> {
  const buf = await crypto.subtle.digest(algo === 'sha1' ? 'SHA-1' : algo === 'sha256' ? 'SHA-256' : 'SHA-512', new TextEncoder().encode(text))
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

let token = 0
watch(
  () => state.input,
  async (text) => {
    const my = ++token
    if (!text) {
      digests.value = { md5: '', sha1: '', sha256: '', sha512: '' }
      return
    }
    const md = md5(text)
    const [s1, s256, s512] = await Promise.all([sha('sha1', text), sha('sha256', text), sha('sha512', text)])
    if (my !== token) return
    digests.value = { md5: md, sha1: s1, sha256: s256, sha512: s512 }
  },
  { immediate: true },
)

function display(algo: Algo): string {
  const v = digests.value[algo]
  return state.upper ? v.toUpperCase() : v
}

async function copy(algo: Algo) {
  const v = display(algo)
  if (!v) return
  try {
    await navigator.clipboard.writeText(v)
    copied.value = algo
    setTimeout(() => (copied.value = ''), 1200)
  } catch {
    copied.value = ''
  }
}
</script>

<template>
  <ToolShell :tool="tool">
    <div class="mb-4 flex flex-wrap items-center gap-x-5 gap-y-3">
      <ToggleSwitch v-model="state.upper" label="大写输出" />
      <span class="inline-flex items-center gap-1.5 rounded-full border border-rose/25 bg-rose-soft px-3 py-1 font-mono text-[0.7188rem] font-medium text-rose">
        <Fingerprint :size="13" />
        四种摘要实时计算
      </span>
    </div>
    <div class="flex flex-col gap-3">
      <IOPanel v-model="state.input" label="输入文本" placeholder="粘贴要计算摘要的文本…" :sample="SAMPLE" />
      <div class="grid grid-cols-1 gap-3 md:grid-cols-2">
        <div
          v-for="a in ALGOS"
          :key="a.id"
          class="rounded-xl border border-line bg-surface p-4 shadow-card transition-colors hover:border-rose/35"
        >
          <div class="mb-2 flex items-center gap-2">
            <span class="font-display text-[0.8125rem] font-semibold">{{ a.label }}</span>
            <span class="rounded-full bg-surface-2 px-1.5 font-mono text-[0.6875rem] text-ink-3">{{ a.bits }} bit</span>
            <button
              class="ml-auto rounded-md p-1.5 text-ink-3 transition-colors hover:bg-surface-2 hover:text-accent-ink disabled:opacity-40"
              :disabled="!digests[a.id]"
              title="复制"
              @click="copy(a.id)"
            >
              <Check v-if="copied === a.id" :size="14" class="text-teal" />
              <Copy v-else :size="14" />
            </button>
          </div>
          <p class="break-all font-mono text-[0.75rem] leading-relaxed text-ink-2">
            {{ display(a.id) || '—' }}
          </p>
        </div>
      </div>
    </div>
    <p class="mt-3 font-mono text-[0.6875rem] leading-relaxed text-ink-3">
      MD5 为纯前端实现，SHA 系列使用浏览器 Web Crypto（SubtleCrypto），全程不上传任何数据。MD5 / SHA-1 已不抗碰撞，仅用于校验与指纹，勿用于安全签名。
    </p>
  </ToolShell>
</template>