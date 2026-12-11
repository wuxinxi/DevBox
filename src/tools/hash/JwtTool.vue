<script setup lang="ts">
import { computed, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, watch } from 'vue'
import { KeyRound, ShieldCheck, Copy, Sparkles } from 'lucide-vue-next'
import ToolShell from '@/components/tool-kit/ToolShell.vue'
import SegmentedControl from '@/components/tool-kit/SegmentedControl.vue'
import { getTool } from '@/core/registry/tools'
import { useCopy } from '@/core/composables/useCopy'
import { decodeJwt, generateJwtKey, isJwtAlgorithm, JWT_ALGORITHMS, signJwt, validateJwtClaims, verifyJwt, type JwtAlgorithm, type JwtKeyFormat } from './security/jwt'
import './security/security.css'

const tool = getTool('jwt')!
const { copy } = useCopy()
const mode = ref('verify')
const input = ref('')
const algorithm = ref<JwtAlgorithm>('HS256')
const keyFormat = ref<JwtKeyFormat>('text')
const keyValue = ref('')
const publicKey = ref('')
const header = ref('{\n  "alg": "HS256",\n  "typ": "JWT"\n}')
const payload = ref(JSON.stringify({ sub: 'devbox-test', iss: 'devbox.local', iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 3600 }, null, 2))
const issuer = ref(''), audience = ref(''), tolerance = ref(0)
const now = ref(Date.now())
const busy = ref(false), error = ref(''), issued = ref('')
const verification = ref<{ valid: boolean; weak: boolean } | null>(null)
let revision = 0
const parsed = computed(() => {
  if (!input.value.trim()) return null
  try { return { data: decodeJwt(input.value), error: '' } } catch (e) { return { data: null, error: e instanceof Error ? e.message : '解码失败' } }
})
const claimErrors = computed(() => {
  if (!parsed.value?.data) return []
  const rawTolerance = tolerance.value as unknown
  const safeTolerance = rawTolerance === '' || rawTolerance === null || rawTolerance === undefined ? 0 : Number(rawTolerance)
  try { return validateJwtClaims(parsed.value.data.payload, { now: now.value / 1000, tolerance: safeTolerance, issuer: issuer.value, audience: audience.value }) }
  catch (e) { return [e instanceof Error ? e.message : '声明校验失败'] }
})
const keyFormats = computed(() => algorithm.value.startsWith('HS') ? [{ value: 'text', label: 'UTF-8 Secret' }, { value: 'base64', label: 'Base64 Secret' }, { value: 'hex', label: 'Hex Secret' }, { value: 'jwk', label: 'JWK / JWKS' }] : [{ value: 'pem', label: 'PEM' }, { value: 'jwk', label: 'JWK / JWKS' }])
watch(algorithm, (alg) => {
  publicKey.value = ''
  if (alg.startsWith('HS')) {
    if (keyFormat.value === 'pem') keyFormat.value = 'text'
  } else if (keyFormat.value !== 'pem' && keyFormat.value !== 'jwk') {
    keyFormat.value = 'pem'
  }
  try { const value = JSON.parse(header.value); value.alg = alg; header.value = JSON.stringify(value, null, 2) } catch { /* Preserve an unfinished JSON edit. */ }
})
watch([keyValue, keyFormat], () => { publicKey.value = '' }, { flush: 'sync' })
watch([mode, input, algorithm, keyFormat, keyValue, header, payload], () => { revision++; verification.value = null; issued.value = ''; error.value = ''; busy.value = false }, { flush: 'sync' })
function loadSample() {
  mode.value = 'verify'
  algorithm.value = 'HS256'
  keyFormat.value = 'text'
  input.value = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c'
  keyValue.value = 'your-256-bit-secret'
}
async function run(action: 'verify' | 'sign' | 'generate') {
  const job = ++revision
  busy.value = true; error.value = ''
  try {
    const key = { value: keyValue.value, format: keyFormat.value }
    if (action === 'verify') {
      const result = await verifyJwt(input.value, algorithm.value, key)
      if (job === revision) verification.value = result
    } else if (action === 'sign') {
      const result = await signJwt(header.value, payload.value, algorithm.value, key)
      if (job === revision) issued.value = result
    } else {
      const result = await generateJwtKey(algorithm.value)
      if (job !== revision) return
      keyFormat.value = result.format
      keyValue.value = result.privateKey
      publicKey.value = result.publicKey
    }
  } catch (e) { if (job === revision) error.value = e instanceof Error ? e.message : '操作失败，请检查算法与密钥格式' }
  finally { if (job === revision) busy.value = false }
}
function verifyIssued() {
  const token = issued.value
  mode.value = 'verify'
  input.value = token
}
function useTokenAlgorithm() {
  const alg = parsed.value?.data?.header.alg
  if (isJwtAlgorithm(alg)) algorithm.value = alg
}
let timer: ReturnType<typeof setInterval> | undefined
function startClock() { now.value = Date.now(); if (!timer) timer = setInterval(() => { now.value = Date.now() }, 1000) }
function stopClock() { clearInterval(timer); timer = undefined }
onMounted(startClock); onActivated(startClock); onDeactivated(stopClock)
onBeforeUnmount(() => { stopClock(); revision++ })
</script>

<template>
  <ToolShell :tool="tool">
    <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
      <SegmentedControl v-model="mode" :options="[{ value: 'verify', label: '解析与验签' }, { value: 'sign', label: '本地签发测试 Token' }]" />
      <span class="security-note">纯本地计算 · 输入不写入浏览器存储</span>
    </div>
    <div class="grid items-start gap-4 lg:grid-cols-2">
      <section class="security-card space-y-4">
        <label v-if="mode === 'verify'" class="security-label">JWT Token<textarea v-model="input" aria-label="JWT Token" rows="7" class="security-field" spellcheck="false" placeholder="粘贴 header.payload.signature（支持 Bearer 前缀）…" /></label>
        <template v-else>
          <label class="security-label">Header JSON<textarea v-model="header" aria-label="Header JSON" class="security-field" rows="4" spellcheck="false" /></label>
          <label class="security-label">Payload JSON<textarea v-model="payload" aria-label="Payload JSON" class="security-field" rows="7" spellcheck="false" /></label>
          <p class="security-note">测试 Token 的 alg 必须与选定算法一致，时间字段使用 Unix 秒。</p>
        </template>
        <div class="grid gap-3 sm:grid-cols-2">
          <label class="security-label">预期算法<select v-model="algorithm" aria-label="JWT 预期算法" class="security-field"><option v-for="alg in JWT_ALGORITHMS" :key="alg">{{ alg }}</option></select></label>
          <label class="security-label">密钥格式<select v-model="keyFormat" aria-label="JWT 密钥格式" class="security-field"><option v-for="item in keyFormats" :key="item.value" :value="item.value">{{ item.label }}</option></select></label>
        </div>
        <button v-if="mode === 'verify' && parsed?.data && isJwtAlgorithm(parsed.data.header.alg) && parsed.data.header.alg !== algorithm" class="security-button" @click="useTokenAlgorithm">选择报文算法 {{ parsed.data.header.alg }}</button>
        <label class="security-label">{{ algorithm.startsWith('HS') ? '共享 Secret / oct JWK' : mode === 'sign' ? 'PEM / JWK 私钥' : 'PEM / JWK / JWKS 公钥、私钥或证书' }}<textarea v-model="keyValue" aria-label="JWT 密钥" class="security-field" rows="5" autocomplete="off" spellcheck="false" placeholder="仅在本地使用的密钥…" /></label>
        <div class="flex flex-wrap gap-2">
          <button class="security-button security-primary" :disabled="busy || !keyValue || (mode === 'verify' && !input)" @click="run(mode === 'verify' ? 'verify' : 'sign')"><ShieldCheck :size="15" />{{ busy ? '处理中…' : mode === 'verify' ? '校验签名' : '签发 Token' }}</button>
          <button class="security-button" :disabled="busy" @click="run('generate')"><Sparkles :size="14" />生成测试密钥</button>
          <button v-if="mode === 'verify'" class="security-button" :disabled="busy" @click="loadSample">加载示例</button>
          <button class="security-button" @click="keyValue = ''; publicKey = ''">清除密钥</button>
        </div>
        <details v-if="publicKey" class="security-note"><summary class="cursor-pointer">测试公钥（可用于验签）</summary><pre class="mt-2 overflow-auto whitespace-pre-wrap break-all">{{ publicKey }}</pre><button class="security-button mt-2" @click="copy(publicKey)">复制公钥</button></details>
        <div v-if="mode === 'verify'" class="grid gap-3 sm:grid-cols-2">
          <label class="security-label">期望 issuer（可选）<input v-model="issuer" aria-label="期望 issuer" class="security-field" placeholder="https://issuer.example" /></label>
          <label class="security-label">期望 audience（可选）<input v-model="audience" aria-label="期望 audience" class="security-field" placeholder="my-app" /></label>
          <label class="security-label">时间容差（秒）<input v-model.number="tolerance" aria-label="JWT 时间容差" type="number" min="0" class="security-field" /></label>
        </div>
        <p v-if="error || parsed?.error && mode === 'verify'" role="alert" class="security-status security-error">{{ error || parsed?.error }}</p>
      </section>
      <div class="space-y-4">
        <section v-if="mode === 'verify'" class="security-card space-y-4">
          <h2 class="flex items-center gap-2 text-sm font-semibold"><KeyRound :size="16" />解析与验证结果</h2>
          <p v-if="!verification" class="security-status">{{ parsed?.data ? '已解码，尚未验证签名。' : '粘贴 Token 后查看 Header、Payload 与时间声明。' }}</p>
          <div v-else role="status" class="security-status" :class="verification.valid ? 'security-success' : 'security-error'">{{ verification.valid ? '签名校验通过' : '签名校验失败：密钥不匹配或报文已被修改' }}<p v-if="verification.weak" class="mt-1">该共享 Secret 长度低于 JWA 要求，仅用于诊断已有 Token。</p></div>
          <template v-if="parsed?.data">
            <div class="security-status" :class="claimErrors.length ? 'security-error' : ''"><p class="font-medium">时间与声明条件（与签名分开判断）</p><p v-for="message in claimErrors" :key="message">{{ message }}</p><p v-if="!claimErrors.length">已填写的声明条件均通过{{ parsed.data.payload.exp === undefined ? '；未提供 exp 过期声明' : '' }}。</p></div>
            <div v-for="part in (['header', 'payload'] as const)" :key="part"><h3 class="mb-2 font-mono text-xs uppercase text-ink-3">{{ part }}</h3><pre class="overflow-auto rounded-lg bg-surface-2 p-3 text-xs leading-6 text-ink">{{ JSON.stringify(parsed.data[part], null, 2) }}</pre></div>
            <template v-for="name in ['exp', 'nbf', 'iat']" :key="name"><div v-if="typeof parsed.data.payload[name] === 'number'" class="security-note">{{ name }} · {{ new Date(Number(parsed.data.payload[name]) * 1000).toLocaleString() }}</div></template>
          </template>
        </section>
        <section v-else class="security-card space-y-4">
          <h2 class="text-sm font-semibold">已签发测试 Token</h2>
          <textarea :value="issued" aria-label="已签发 JWT" readonly rows="9" class="security-field" placeholder="签发结果将在这里显示…" />
          <div class="flex flex-wrap gap-2"><button class="security-button" :disabled="!issued" @click="copy(issued)"><Copy :size="14" />复制 Token</button><button class="security-button" :disabled="!issued" @click="verifyIssued">送入验签</button></div>
        </section>
        <p class="security-note">不接受 alg=none，不下载 Token 中的 jku / x5u。签名通过只证明持有对应密钥；是否信任签发方、是否授权访问，仍需按业务条件判断。支持 HS / RS / PS / ES 的 256、384、512 变体。</p>
      </div>
    </div>
  </ToolShell>
</template>
