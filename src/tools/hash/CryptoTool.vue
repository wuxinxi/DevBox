<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  ShieldCheck,
  Shuffle,
  Unlock,
  XCircle,
} from 'lucide-vue-next'
import ToolShell from '@/components/tool-kit/ToolShell.vue'
import IOPanel from '@/components/tool-kit/IOPanel.vue'
import SegmentedControl from '@/components/tool-kit/SegmentedControl.vue'
import SwapButton from '@/components/tool-kit/SwapButton.vue'
import {
  aesGcmDecrypt,
  aesGcmEncrypt,
  computeHmac,
  generateRandomSecret,
  verifyHmacMatch,
  type HmacAlgo,
  type HmacResult,
  type OutputEncoding,
} from '@/core/crypto/webcrypto'
import { getTool } from '@/core/registry/tools'
import { usePersisted } from '@/core/composables/usePersisted'
import { useToast } from '@/core/composables/useToast'

const tool = getTool('crypto')!
const { toast } = useToast()

const SAMPLE_PLAIN = '{"userId":1024,"role":"admin","note":"DevBox AES-256-GCM 本地加密测试"}'
const SAMPLE_HMAC_MSG = '{"event":"order.paid","orderId":"ORD-20261128-01","amount":19900}'

const state = usePersisted('tool:crypto', {
  tab: 'aes' as 'aes' | 'hmac',
  aesAction: 'encrypt' as 'encrypt' | 'decrypt',
  encoding: 'base64' as OutputEncoding,
  hmacAlgo: 'SHA-256' as HmacAlgo,
})

// Keep secrets and plaintext in memory only (never persisted to localStorage)
const aesInput = ref(SAMPLE_PLAIN)
const aesOutput = ref('')
const aesError = ref('')
const aesPassphrase = ref('devbox-demo-secret')
const aesAad = ref('')
const showPass = ref(false)
const busy = ref(false)

const hmacMessage = ref(SAMPLE_HMAC_MSG)
const hmacSecret = ref('whsec_devbox_demo_key')
const hmacExpected = ref('')
const hmacResult = ref<HmacResult | null>(null)
const showHmacSecret = ref(false)

const copied = ref('')

const TABS = [
  { value: 'aes', label: 'AES-256-GCM 加解密' },
  { value: 'hmac', label: 'HMAC 签名校验' },
]

const AES_ACTIONS = [
  { value: 'encrypt', label: '加密' },
  { value: 'decrypt', label: '解密' },
]

const ENCODINGS = [
  { value: 'base64', label: 'Base64' },
  { value: 'hex', label: 'Hex' },
]

const HMAC_ALGOS = [
  { value: 'SHA-256', label: 'SHA-256' },
  { value: 'SHA-384', label: 'SHA-384' },
  { value: 'SHA-512', label: 'SHA-512' },
]

async function runAes() {
  aesError.value = ''
  if (!aesInput.value.trim()) {
    aesOutput.value = ''
    return
  }
  if (!aesPassphrase.value) {
    aesError.value = '请输入加密/解密口令'
    aesOutput.value = ''
    return
  }
  busy.value = true
  try {
    if (state.aesAction === 'encrypt') {
      aesOutput.value = await aesGcmEncrypt(aesInput.value, aesPassphrase.value, state.encoding, aesAad.value)
    } else {
      aesOutput.value = await aesGcmDecrypt(aesInput.value, aesPassphrase.value, state.encoding, aesAad.value)
    }
  } catch (err) {
    aesOutput.value = ''
    aesError.value = err instanceof Error ? err.message : String(err)
  } finally {
    busy.value = false
  }
}

function swapAes() {
  state.aesAction = state.aesAction === 'encrypt' ? 'decrypt' : 'encrypt'
  if (aesOutput.value && !aesError.value) {
    aesInput.value = aesOutput.value
    aesOutput.value = ''
  }
}

// Auto-compute HMAC whenever message, secret, or algorithm changes
let hmacSeq = 0
watch(
  () => [hmacMessage.value, hmacSecret.value, state.hmacAlgo] as const,
  async ([msg, sec, algo]) => {
    const id = ++hmacSeq
    if (!msg || !sec) {
      hmacResult.value = null
      return
    }
    try {
      const res = await computeHmac(msg, sec, algo)
      if (id === hmacSeq) hmacResult.value = res
    } catch {
      if (id === hmacSeq) hmacResult.value = null
    }
  },
  { immediate: true },
)

const hmacCards = computed(() => {
  const r = hmacResult.value
  if (!r) return []
  return [
    { key: 'hex', label: 'Hex (小写)', value: r.hex },
    { key: 'hexUpper', label: 'Hex (大写)', value: r.hexUpper },
    { key: 'base64', label: 'Base64', value: r.base64 },
    { key: 'base64Url', label: 'Base64URL', value: r.base64Url },
  ]
})

const verifyState = computed<'idle' | 'match' | 'mismatch'>(() => {
  if (!hmacExpected.value.trim() || !hmacResult.value) return 'idle'
  return verifyHmacMatch(hmacResult.value, hmacExpected.value) ? 'match' : 'mismatch'
})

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

function genSecret(target: 'aes' | 'hmac') {
  const s = generateRandomSecret(24)
  if (target === 'aes') aesPassphrase.value = s
  else hmacSecret.value = s
  toast('已生成高熵随机密钥（仅保存在当前内存）')
}
</script>

<template>
  <ToolShell :tool="tool">
    <!-- Mode Switcher -->
    <div class="mb-4 flex flex-wrap items-center gap-3">
      <SegmentedControl v-model="state.tab" :options="TABS" />
      <span class="inline-flex items-center gap-1.5 rounded-full border border-teal/25 bg-teal-soft px-3 py-1 font-mono text-[0.6875rem] font-medium text-teal">
        <ShieldCheck :size="13" />
        纯本地 Web Crypto · 密钥不落盘
      </span>
    </div>

    <!-- TAB 1: AES-256-GCM -->
    <template v-if="state.tab === 'aes'">
      <section class="mb-4 rounded-xl border border-line bg-surface p-4 shadow-card">
        <div class="flex flex-wrap items-center gap-3">
          <SegmentedControl v-model="state.aesAction" :options="AES_ACTIONS" />
          <SegmentedControl v-model="state.encoding" :options="ENCODINGS" />

          <button
            class="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-accent-fill px-4 py-1.5 text-[0.7813rem] font-semibold text-white shadow-card transition-all hover:brightness-110 active:scale-95 disabled:opacity-40"
            :disabled="busy || !aesInput.trim() || !aesPassphrase"
            @click="runAes"
          >
            <Lock v-if="state.aesAction === 'encrypt'" :size="14" />
            <Unlock v-else :size="14" />
            {{ busy ? '处理中…' : state.aesAction === 'encrypt' ? '立即加密' : '立即解密' }}
          </button>
        </div>

        <div class="mt-3.5 grid grid-cols-1 gap-3 lg:grid-cols-12">
          <div class="lg:col-span-7">
            <label class="mb-1.5 block font-mono text-[0.6875rem] uppercase tracking-widest text-ink-3">
              口令 / 密钥（PBKDF2-SHA256 100,000 次派生 256-bit 密钥）
            </label>
            <div class="flex items-center gap-1.5">
              <div class="relative flex-1">
                <input
                  v-model="aesPassphrase"
                  :type="showPass ? 'text' : 'password'"
                  class="w-full rounded-lg border border-line bg-surface-2 py-2 pl-3 pr-9 font-mono text-[0.8125rem] outline-none transition-colors focus:border-rose/50 focus:bg-surface"
                  placeholder="输入加密或解密口令…"
                  @keydown.enter="runAes"
                />
                <button
                  type="button"
                  class="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-ink-3 hover:text-ink"
                  @click="showPass = !showPass"
                >
                  <EyeOff v-if="showPass" :size="14" />
                  <Eye v-else :size="14" />
                </button>
              </div>
              <button
                type="button"
                class="inline-flex shrink-0 items-center gap-1 rounded-lg border border-line bg-surface-2 px-2.5 py-2 text-[0.75rem] font-medium text-ink-2 transition-colors hover:border-rose/40 hover:text-rose"
                title="生成随机高强度口令"
                @click="genSecret('aes')"
              >
                <Shuffle :size="13" />
                随机
              </button>
            </div>
          </div>

          <div class="lg:col-span-5">
            <label class="mb-1.5 block font-mono text-[0.6875rem] uppercase tracking-widest text-ink-3">
              AAD 附加认证数据（可选）
            </label>
            <input
              v-model="aesAad"
              class="w-full rounded-lg border border-line bg-surface-2 px-3 py-2 font-mono text-[0.8125rem] outline-none transition-colors placeholder:text-ink-3 focus:border-rose/50 focus:bg-surface"
              placeholder="留空则不使用；加解密需保持一致"
              @keydown.enter="runAes"
            />
          </div>
        </div>
      </section>

      <div class="flex flex-col gap-3 lg:flex-row lg:items-stretch">
        <div class="min-w-0 flex-1">
          <IOPanel
            v-model="aesInput"
            :label="state.aesAction === 'encrypt' ? '明文内容' : `密文 (${state.encoding.toUpperCase()})`"
            :sample="state.aesAction === 'encrypt' ? SAMPLE_PLAIN : ''"
            :error="aesError"
            :placeholder="state.aesAction === 'encrypt' ? '输入要加密的文本…' : '粘贴加密后的密文…'"
            tall
          />
        </div>
        <SwapButton @swap="swapAes" />
        <div class="min-w-0 flex-1">
          <IOPanel
            :model-value="aesOutput"
            :label="state.aesAction === 'encrypt' ? `加密结果 (${state.encoding.toUpperCase()})` : '解密明文'"
            readonly
            accent
            placeholder="点击上方「立即加密 / 解密」生成结果"
            tall
          />
        </div>
      </div>

      <p class="mt-3 font-mono text-[0.6875rem] leading-relaxed text-ink-3">
        每次加密均随机生成 16B Salt 与 12B IV，封装格式为 <code class="text-ink-2">v1(1B) + salt(16B) + iv(12B) + ciphertext + tag(16B)</code>；AES-GCM 自带完整性校验，密文被篡改或口令错误会立即拒绝解密。
      </p>
    </template>

    <!-- TAB 2: HMAC -->
    <template v-else>
      <section class="mb-4 rounded-xl border border-line bg-surface p-4 shadow-card">
        <div class="flex flex-wrap items-center gap-3">
          <SegmentedControl v-model="state.hmacAlgo" :options="HMAC_ALGOS" />
          <div class="flex min-w-[240px] flex-1 items-center gap-1.5">
            <div class="relative flex-1">
              <KeyRound :size="14" class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-3" />
              <input
                v-model="hmacSecret"
                :type="showHmacSecret ? 'text' : 'password'"
                class="w-full rounded-lg border border-line bg-surface-2 py-2 pl-9 pr-9 font-mono text-[0.8125rem] outline-none transition-colors focus:border-rose/50 focus:bg-surface"
                placeholder="输入 HMAC Secret Key…"
              />
              <button
                type="button"
                class="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-ink-3 hover:text-ink"
                @click="showHmacSecret = !showHmacSecret"
              >
                <EyeOff v-if="showHmacSecret" :size="14" />
                <Eye v-else :size="14" />
              </button>
            </div>
            <button
              type="button"
              class="inline-flex shrink-0 items-center gap-1 rounded-lg border border-line bg-surface-2 px-2.5 py-2 text-[0.75rem] font-medium text-ink-2 transition-colors hover:border-rose/40 hover:text-rose"
              @click="genSecret('hmac')"
            >
              <Shuffle :size="13" />
              随机
            </button>
          </div>
        </div>
      </section>

      <IOPanel
        v-model="hmacMessage"
        label="待签名消息（Payload）"
        :sample="SAMPLE_HMAC_MSG"
        placeholder="输入或粘贴 Webhook 请求体 / 待签名原文…"
      />

      <!-- Live HMAC Outputs -->
      <div v-if="hmacCards.length" class="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <button
          v-for="c in hmacCards"
          :key="c.key"
          class="group rounded-xl border border-line bg-surface px-4 py-3 text-left shadow-card transition-all hover:border-rose/40"
          @click="copyText(c.value, c.key, c.label)"
        >
          <div class="mb-1 flex items-center gap-2">
            <span class="font-mono text-[0.6875rem] font-semibold uppercase tracking-widest text-rose">
              HMAC-{{ state.hmacAlgo }} · {{ c.label }}
            </span>
            <Check v-if="copied === c.key" :size="13" class="ml-auto text-teal" />
            <Copy v-else :size="13" class="ml-auto text-ink-3 opacity-0 transition-opacity group-hover:opacity-100" />
          </div>
          <p class="break-all font-mono text-[0.7813rem] text-ink">{{ c.value }}</p>
        </button>
      </div>

      <!-- Webhook Signature Verifier -->
      <section class="mt-4 rounded-xl border border-line bg-surface p-4 shadow-card">
        <div class="mb-2 flex flex-wrap items-center gap-2">
          <span class="font-display text-[0.8125rem] font-semibold">签名核验（支持自动去除 sha256= 前缀）</span>
          <span
            v-if="verifyState === 'match'"
            class="ml-auto inline-flex items-center gap-1 rounded-full border border-teal/30 bg-teal-soft px-2.5 py-0.5 font-mono text-[0.6875rem] font-semibold text-teal"
          >
            <CheckCircle2 :size="13" /> 签名一致
          </span>
          <span
            v-else-if="verifyState === 'mismatch'"
            class="ml-auto inline-flex items-center gap-1 rounded-full border border-rose/30 bg-rose-soft px-2.5 py-0.5 font-mono text-[0.6875rem] font-semibold text-rose"
          >
            <XCircle :size="13" /> 签名不匹配
          </span>
        </div>
        <input
          v-model="hmacExpected"
          class="w-full rounded-lg border border-line bg-surface-2 px-3 py-2 font-mono text-[0.7813rem] outline-none transition-colors placeholder:text-ink-3 focus:border-rose/50 focus:bg-surface"
          placeholder="粘贴待比对的签名，例如 sha256=a1b2c3... 或 Base64 签名"
        />
      </section>
    </template>
  </ToolShell>
</template>
