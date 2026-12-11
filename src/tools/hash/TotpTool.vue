<script setup lang="ts">
import { computed, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { Copy, QrCode, ShieldCheck } from 'lucide-vue-next'
import ToolShell from '@/components/tool-kit/ToolShell.vue'
import { getTool } from '@/core/registry/tools'
import { useCopy } from '@/core/composables/useCopy'
import { useOtpTransfer } from '@/core/composables/useOtpTransfer'
import { buildTotpUri, generateTotpSecret, inspectTotpInput, totpAt, TOTP_SAMPLE, type OtpAlgorithm } from './security/totp'
import './security/security.css'

const tool = getTool('totp')!
const router = useRouter(), transfer = useOtpTransfer()
const { copy } = useCopy()
const input = ref(''), algorithm = ref<OtpAlgorithm>('SHA1'), digits = ref<6 | 8>(6), period = ref(30)
const issuer = ref(''), account = ref(''), offset = ref(0), windowSize = ref(1), code = ref('')
const now = ref(Date.now()), error = ref(''), loading = ref(false), showUri = ref(false)
const codes = ref<{ offset: number; value: string }[]>([])
const isUri = computed(() => /^otpauth:/i.test(input.value.trim()))
const normalizedOffset = computed(() => {
  const raw = offset.value as unknown
  if (raw === '' || raw === null || raw === undefined) return 0
  return Number(raw)
})
const parsed = computed(() => {
  if (!input.value.trim()) return { config: null, warnings: [] as string[], error: '' }
  try {
    const off = normalizedOffset.value
    if (!Number.isInteger(off) || Math.abs(off) > 86400) throw new Error('时钟偏移需为 ±86400 秒以内的整数')
    if (![0, 1, 2].includes(windowSize.value)) throw new Error('验证窗口需为前后 0–2 个周期')
    const rawPeriod = period.value as unknown
    const safePeriod = rawPeriod === '' || rawPeriod === null || rawPeriod === undefined ? 30 : Number(rawPeriod)
    const inspected = inspectTotpInput(
      input.value,
      { algorithm: algorithm.value, digits: digits.value, period: safePeriod, issuer: issuer.value, account: account.value },
      { allowIssuerMismatch: true },
    )
    return { config: inspected.config, warnings: inspected.warnings, error: '' }
  } catch (e) { return { config: null, warnings: [] as string[], error: e instanceof Error ? e.message : 'Secret 无效' } }
})
const seconds = computed(() => Math.floor(now.value / 1000) + normalizedOffset.value)
const counter = computed(() => parsed.value.config ? Math.floor(seconds.value / parsed.value.config.period) : 0)
const remaining = computed(() => {
  const cfg = parsed.value.config
  if (!cfg) return 0
  const mod = ((seconds.value % cfg.period) + cfg.period) % cfg.period
  return cfg.period - mod
})
const uri = computed(() => {
  if (!parsed.value.config) return ''
  try { return buildTotpUri(parsed.value.config) } catch { return '' }
})
function extractUriToForm() {
  const cfg = parsed.value.config
  if (!cfg) return
  algorithm.value = cfg.algorithm
  digits.value = cfg.digits
  period.value = cfg.period
  issuer.value = cfg.issuer.replace(/:/g, ' ')
  account.value = cfg.account.replace(/:/g, ' ')
  input.value = cfg.secret
}
const currentCode = computed(() => codes.value.find((entry) => entry.offset === 0)?.value ?? '')
const match = computed(() => [0, -1, 1, -2, 2].map((value) => codes.value.find((entry) => entry.offset === value)).find((entry) => entry?.value === code.value.trim()))
const validation = computed(() => {
  if (!code.value.trim() || !parsed.value.config || !codes.value.length) return null
  if (!new RegExp(`^\\d{${parsed.value.config.digits}}$`).test(code.value.trim())) return { ok: false, text: `请输入 ${parsed.value.config.digits} 位数字口令` }
  if (!match.value) return { ok: false, text: '口令不匹配，请检查 Secret、算法、周期与设备时间' }
  const delta = match.value.offset
  return { ok: true, text: delta === 0 ? '口令匹配当前周期' : `口令匹配${delta < 0 ? '前' : '后'} ${Math.abs(delta)} 个周期（${delta * parsed.value.config.period} 秒），请检查设备时钟偏移` }
})
let revision = 0
watch([parsed, counter, windowSize], async () => {
  const job = ++revision
  codes.value = []; error.value = ''; loading.value = false
  const config = parsed.value.config
  if (!config) return
  loading.value = true
  try {
    const time = counter.value * config.period
    const result = await Promise.all(Array.from({ length: windowSize.value * 2 + 1 }, async (_, i) => {
      const delta = i - windowSize.value
      return { offset: delta, value: time + delta * config.period < 0 ? '' : await totpAt(config, time + delta * config.period) }
    }))
    if (job === revision) codes.value = result
  } catch (e) { if (job === revision) error.value = e instanceof Error ? e.message : '口令计算失败' }
  finally { if (job === revision) loading.value = false }
}, { immediate: true, flush: 'sync' })
let timer: ReturnType<typeof setInterval> | undefined
function activate() {
  const incoming = transfer.take('totp')
  if (incoming) input.value = incoming.value
  now.value = Date.now()
  if (!timer) timer = setInterval(() => { now.value = Date.now() }, 250)
}
function deactivate() { clearInterval(timer); timer = undefined }
async function openQr(mode: 'generate' | 'scan') {
  if (mode === 'generate' && !uri.value) return
  transfer.send('qr', mode === 'generate' ? uri.value : '', mode)
  await router.push('/tool/qr')
}
onMounted(activate); onActivated(activate); onDeactivated(deactivate)
onBeforeUnmount(() => { deactivate(); revision++ })
</script>

<template>
  <ToolShell :tool="tool">
    <div class="mb-4 flex flex-wrap items-center justify-between gap-3"><p class="security-note">实时口令与时间窗口对齐 · Secret 仅在当前工具内存中保留</p><button class="security-button" @click="openQr('scan')"><QrCode :size="14" />扫码导入 Secret</button></div>
    <div class="grid items-start gap-4 lg:grid-cols-2">
      <section class="security-card space-y-4">
        <label class="security-label">Base32 Secret 或 otpauth:// URI<textarea v-model="input" aria-label="TOTP Secret 或 URI" rows="4" class="security-field" autocomplete="off" spellcheck="false" placeholder="JBSWY3DPEHPK3PXP 或 otpauth://totp/…" /></label>
        <div class="flex flex-wrap gap-2"><button class="security-button" @click="input = generateTotpSecret()">生成随机 Secret</button><button class="security-button" @click="input = TOTP_SAMPLE">填入公开测试 Secret</button><button class="security-button" @click="input = ''; code = ''; showUri = false">清空</button></div>
        <div class="flex flex-wrap items-center justify-between gap-2" v-if="isUri">
          <p class="security-note">已从 URI 读取算法、位数、周期、签发方与账号。</p>
          <button v-if="parsed.config" class="security-button" @click="extractUriToForm">转为表单参数编辑</button>
        </div>
        <div v-if="!isUri" class="grid gap-3 sm:grid-cols-3">
          <label class="security-label">HMAC 算法<select v-model="algorithm" aria-label="TOTP 算法" class="security-field"><option>SHA1</option><option>SHA256</option><option>SHA512</option></select></label>
          <label class="security-label">口令位数<select v-model.number="digits" aria-label="TOTP 位数" class="security-field"><option :value="6">6 位</option><option :value="8">8 位</option></select></label>
          <label class="security-label">周期（秒）<input v-model.number="period" aria-label="TOTP 周期" type="number" min="1" max="3600" class="security-field" /></label>
          <label class="security-label sm:col-span-2">签发方（二维码标签）<input v-model="issuer" aria-label="TOTP 签发方" class="security-field" placeholder="Example" /></label><label class="security-label">账号<input v-model="account" aria-label="TOTP 账号" class="security-field" placeholder="user@example.com" /></label>
        </div>
        <div class="grid gap-3 sm:grid-cols-2"><label class="security-label">本地时钟校正（秒）<input v-model.number="offset" aria-label="TOTP 时钟偏移" type="number" min="-86400" max="86400" class="security-field" /></label><label class="security-label">允许的时间窗口<select v-model.number="windowSize" aria-label="TOTP 验证窗口" class="security-field"><option :value="0">仅当前周期</option><option :value="1">前后 1 个周期</option><option :value="2">前后 2 个周期</option></select></label></div>
        <p class="security-note">正偏移表示用未来时间计算，负偏移表示过去时间。不会访问网络校时。</p>
        <p v-for="warn in parsed.warnings" :key="warn" class="security-status border-amber/35 bg-amber-soft text-amber">{{ warn }}</p>
        <p v-if="parsed.error || error" role="alert" class="security-status security-error">{{ parsed.error || error }}</p>
      </section>
      <section class="security-card space-y-4">
        <h2 class="flex items-center gap-2 text-sm font-semibold"><ShieldCheck :size="16" />实时动态口令</h2>
        <div class="rounded-xl border border-line bg-surface-2 px-4 py-6 text-center"><p class="font-mono text-4xl tracking-[.18em] text-ink sm:text-5xl" aria-label="当前 TOTP 口令">{{ currentCode || (loading ? '计算中…' : '— '.repeat(parsed.config?.digits ?? 6).trim()) }}</p><p v-if="parsed.config" class="security-note mt-4">{{ parsed.config.issuer }} {{ parsed.config.account }} · {{ parsed.config.algorithm }} · {{ parsed.config.digits }} 位 / {{ parsed.config.period }} 秒</p><p v-if="currentCode" class="mt-3 text-sm text-ink-2">{{ remaining }} 秒后刷新</p><progress v-if="parsed.config" :max="parsed.config.period" :value="parsed.config.period - remaining" aria-label="TOTP 周期进度" class="mt-2 h-1.5 w-full accent-[var(--accent)]" /></div>
        <div class="flex flex-wrap gap-2"><button class="security-button" :disabled="!currentCode" @click="copy(currentCode)"><Copy :size="14" />复制口令</button><button class="security-button" :disabled="!uri" @click="openQr('generate')"><QrCode :size="14" />生成配置二维码</button></div>
        <label class="security-label">验证设备上的口令<input v-model="code" aria-label="待验证 TOTP 口令" inputmode="numeric" autocomplete="off" maxlength="8" class="security-field font-mono tracking-widest" placeholder="输入 6 或 8 位数字" /></label>
        <p v-if="validation" role="status" class="security-status" :class="validation.ok ? 'security-success' : 'security-error'">{{ validation.text }}</p>
        <div v-if="codes.length" class="grid gap-2 sm:grid-cols-3"><div v-for="entry in codes" :key="entry.offset" class="rounded-lg border border-line p-2 text-center"><p class="security-note">{{ entry.offset === 0 ? '当前周期' : `${entry.offset < 0 ? '前' : '后'} ${Math.abs(entry.offset)} 周期` }}</p><p class="font-mono text-sm text-ink-2">{{ entry.value || '—' }}</p></div></div>
        <details v-if="uri" :open="showUri" class="security-note"><summary class="cursor-pointer" @click.prevent="showUri = !showUri">查看配置 URI（包含 Secret）</summary><p class="mt-2 break-all font-mono">{{ uri }}</p><button class="security-button mt-2" @click="copy(uri)">复制配置 URI</button></details>
        <p class="security-note">此工具用于本地核对算法与设备时间，不模拟服务端登录；窗口匹配不会实施服务端的防重放策略。</p>
      </section>
    </div>
  </ToolShell>
</template>
