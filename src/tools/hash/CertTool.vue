<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  FileKey2,
  FileText,
  Fingerprint,
  FolderTree,
  KeyRound,
  Link2,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Upload,
  XCircle,
} from 'lucide-vue-next'
import ToolShell from '@/components/tool-kit/ToolShell.vue'
import SegmentedControl from '@/components/tool-kit/SegmentedControl.vue'
import SwapButton from '@/components/tool-kit/SwapButton.vue'
import CodeEditor from '@/components/tool-kit/CodeEditor.vue'
import Asn1TreeNode from './cert/Asn1TreeNode.vue'
import {
  analyzeCertificateChain,
  parseDerAuto,
  parseDocumentsFromText,
  type ParsedDocument,
} from './cert/x509'
import {
  containsPrivateKeyMaterial,
  jwkToPem,
  matchCertAndKey,
  parseJwksInput,
  pemToJwk,
  type ExtendedJwk,
  type JwkConversionResult,
  type KeyPairMatchResult,
} from './cert/jwk'
import {
  SAMPLE_CA_CERT,
  SAMPLE_CERT_CHAIN,
  SAMPLE_CSR,
  SAMPLE_JWKS,
  SAMPLE_LEAF_CERT,
  SAMPLE_PRIVATE_KEY,
} from './cert/samples'
import { getTool } from '@/core/registry/tools'
import { usePersisted } from '@/core/composables/usePersisted'
import { useToast } from '@/core/composables/useToast'

const tool = getTool('cert')!
const { toast } = useToast()

// Persist only non-sensitive UI preferences (never persist PEM/JWK/private keys!)
const prefs = usePersisted('tool:cert:prefs', {
  tab: 'inspect' as 'inspect' | 'convert' | 'match',
  inspectSubTab: 'overview' as 'overview' | 'export' | 'asn1',
  convertDirection: 'pem-to-jwk' as 'pem-to-jwk' | 'jwk-to-pem',
  jwkPublicOnly: false,
})

const MAIN_TABS = [
  { value: 'inspect', label: '证书 & CSR 解析' },
  { value: 'convert', label: 'PEM ↔ JWK 互转' },
  { value: 'match', label: '证书与私钥配对' },
]

const INSPECT_SUB_TABS = [
  { value: 'overview', label: '概览与扩展' },
  { value: 'export', label: '指纹与公钥导出' },
  { value: 'asn1', label: 'ASN.1 原始树' },
]

const CONVERT_DIRS = [
  { value: 'pem-to-jwk', label: 'PEM → JWK' },
  { value: 'jwk-to-pem', label: 'JWK / JWKS → PEM' },
]

// ---------------------------------------------------------------------------
// Tab 1: X.509 Certificate & CSR Inspector (in-memory only)
// ---------------------------------------------------------------------------

const certInput = ref(SAMPLE_CERT_CHAIN)
const certDocs = ref<ParsedDocument[]>([])
const certError = ref('')
const activeCertIndex = ref(0)
const dragInspect = ref(false)
const expandSignal = ref(0)
const collapseSignal = ref(0)

const activeDoc = computed<ParsedDocument | null>(() => certDocs.value[activeCertIndex.value] ?? null)
const chainLinks = computed(() => analyzeCertificateChain(certDocs.value))

let parseSeq = 0
async function runCertParse() {
  const seq = ++parseSeq
  certError.value = ''
  if (!certInput.value.trim()) {
    certDocs.value = []
    activeCertIndex.value = 0
    return
  }
  try {
    const docs = await parseDocumentsFromText(certInput.value)
    if (seq !== parseSeq) return
    certDocs.value = docs
    if (activeCertIndex.value >= docs.length) activeCertIndex.value = 0
  } catch (err) {
    if (seq !== parseSeq) return
    certDocs.value = []
    certError.value = err instanceof Error ? err.message : String(err)
  }
}

watch(certInput, () => void runCertParse(), { immediate: true })

async function handleInspectFile(file: File | undefined) {
  if (!file) return
  try {
    const buf = new Uint8Array(await file.arrayBuffer())
    // Heuristic: if it starts with ASN.1 SEQUENCE (0x30) and contains non-ASCII bytes, parse as binary DER
    const looksBinaryDer = buf[0] === 0x30 && buf.some((b) => b < 9 || (b > 13 && b < 32) || b > 126)
    if (looksBinaryDer) {
      const doc = await parseDerAuto(buf)
      certInput.value = doc.pem
      toast(`已解析二进制 DER 文件：${file.name}`)
    } else {
      certInput.value = new TextDecoder('utf-8').decode(buf)
      toast(`已加载文件：${file.name}`)
    }
  } catch (err) {
    certError.value = err instanceof Error ? err.message : '读取文件失败'
  }
}

function onInspectDrop(e: DragEvent) {
  dragInspect.value = false
  const file = e.dataTransfer?.files?.[0]
  if (file) void handleInspectFile(file)
}

function onInspectFileChange(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  if (file) void handleInspectFile(file)
  input.value = ''
}

// ---------------------------------------------------------------------------
// Tab 2: PEM <-> JWK / JWKS Converter (in-memory only)
// ---------------------------------------------------------------------------

const convertInput = ref(SAMPLE_PRIVATE_KEY)
const convertResult = ref<JwkConversionResult | null>(null)
const convertError = ref('')
const jwksKeys = ref<ExtendedJwk[]>([])
const activeJwksIdx = ref(0)
const dragConvert = ref(false)

let convertSeq = 0
async function runConvert() {
  const seq = ++convertSeq
  convertError.value = ''
  const raw = convertInput.value.trim()
  if (!raw) {
    convertResult.value = null
    jwksKeys.value = []
    return
  }
  try {
    if (prefs.convertDirection === 'pem-to-jwk') {
      jwksKeys.value = []
      const res = await pemToJwk(raw)
      if (seq !== convertSeq) return
      convertResult.value = res
    } else {
      const parsed = parseJwksInput(raw)
      jwksKeys.value = parsed.keys
      const idx = Math.min(activeJwksIdx.value, parsed.keys.length - 1)
      activeJwksIdx.value = idx
      const res = await jwkToPem(parsed.keys[idx]!)
      if (seq !== convertSeq) return
      convertResult.value = res
    }
  } catch (err) {
    if (seq !== convertSeq) return
    convertResult.value = null
    convertError.value = err instanceof Error ? err.message : String(err)
  }
}

watch([convertInput, () => prefs.convertDirection, activeJwksIdx], () => void runConvert(), { immediate: true })

const formattedJwkOutput = computed(() => {
  if (!convertResult.value) return ''
  const obj = prefs.jwkPublicOnly ? convertResult.value.publicJwk : convertResult.value.jwk
  return JSON.stringify(obj, null, 2)
})

function swapConvertDirection() {
  const nextDir = prefs.convertDirection === 'pem-to-jwk' ? 'jwk-to-pem' : 'pem-to-jwk'
  if (convertResult.value) {
    if (nextDir === 'jwk-to-pem') {
      convertInput.value = formattedJwkOutput.value
    } else {
      convertInput.value = convertResult.value.pkcs8Pem ?? convertResult.value.spkiPem ?? ''
    }
  }
  prefs.convertDirection = nextDir
}

function loadSamplePem() {
  prefs.convertDirection = 'pem-to-jwk'
  convertInput.value = SAMPLE_PRIVATE_KEY
}

function loadSampleJwks() {
  prefs.convertDirection = 'jwk-to-pem'
  activeJwksIdx.value = 0
  convertInput.value = SAMPLE_JWKS
}

async function handleConvertFile(file: File | undefined) {
  if (!file) return
  const text = await file.text()
  const trimmed = text.trim()
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    prefs.convertDirection = 'jwk-to-pem'
  } else if (trimmed.includes('-----BEGIN')) {
    prefs.convertDirection = 'pem-to-jwk'
  }
  convertInput.value = text
  toast(`已加载文件：${file.name}`)
}

function onConvertDrop(e: DragEvent) {
  dragConvert.value = false
  const file = e.dataTransfer?.files?.[0]
  if (file) void handleConvertFile(file)
}

function onConvertFileChange(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  if (file) void handleConvertFile(file)
  input.value = ''
}

// ---------------------------------------------------------------------------
// Tab 3: Certificate & Private Key Matcher (in-memory only)
// ---------------------------------------------------------------------------

const matchLeft = ref(SAMPLE_LEAF_CERT)
const matchRight = ref(SAMPLE_PRIVATE_KEY)
const matchResult = ref<KeyPairMatchResult | null>(null)
const matchError = ref('')

let matchSeq = 0
async function runMatch() {
  const seq = ++matchSeq
  matchError.value = ''
  if (!matchLeft.value.trim() || !matchRight.value.trim()) {
    matchResult.value = null
    return
  }
  try {
    const res = await matchCertAndKey(matchLeft.value, matchRight.value)
    if (seq !== matchSeq) return
    matchResult.value = res
  } catch (err) {
    if (seq !== matchSeq) return
    matchResult.value = null
    matchError.value = err instanceof Error ? err.message : String(err)
  }
}

watch([matchLeft, matchRight], () => void runMatch(), { immediate: true })

function loadMatchSuccessSample() {
  matchLeft.value = SAMPLE_LEAF_CERT
  matchRight.value = SAMPLE_PRIVATE_KEY
}

function loadMatchFailSample() {
  matchLeft.value = SAMPLE_CA_CERT
  matchRight.value = SAMPLE_PRIVATE_KEY
}

// ---------------------------------------------------------------------------
// Shared helpers & privacy guard
// ---------------------------------------------------------------------------

const hasPrivateMaterial = computed(() => {
  if (prefs.tab === 'convert') return containsPrivateKeyMaterial(convertInput.value)
  if (prefs.tab === 'match') {
    return containsPrivateKeyMaterial(matchLeft.value) || containsPrivateKeyMaterial(matchRight.value)
  }
  return containsPrivateKeyMaterial(certInput.value)
})

const copiedKey = ref('')
function copyText(text: string, key: string, label = '已复制') {
  navigator.clipboard?.writeText(text)
  copiedKey.value = key
  toast(label)
  setTimeout(() => {
    if (copiedKey.value === key) copiedKey.value = ''
  }, 1500)
}

function formatDate(d: Date | null): string {
  if (!d) return '—'
  return d.toLocaleString('zh-CN', { hour12: false })
}

function validityBadgeClass(status: string): string {
  switch (status) {
    case 'valid':
      return 'border-teal/25 bg-teal-soft text-teal'
    case 'expiring':
      return 'border-amber/30 bg-amber-soft text-amber'
    case 'expired':
    case 'not-yet-valid':
      return 'border-danger/30 bg-danger-soft text-danger'
    default:
      return 'border-line bg-surface-2 text-ink-3'
  }
}

function sanTypeClass(type: string): string {
  switch (type) {
    case 'DNS':
      return 'border-blue/25 bg-blue-soft text-blue'
    case 'IP':
      return 'border-teal/25 bg-teal-soft text-teal'
    case 'Email':
      return 'border-violet/25 bg-violet-soft text-violet'
    case 'URI':
      return 'border-amber/25 bg-amber-soft text-amber'
    default:
      return 'border-line bg-surface-2 text-ink-2'
  }
}
</script>

<template>
  <ToolShell :tool="tool">
    <!-- Top Controls & Security Badges -->
    <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
      <SegmentedControl v-model="prefs.tab" :options="MAIN_TABS" />

      <div class="flex flex-wrap items-center gap-2">
        <span class="inline-flex items-center gap-1.5 rounded-full border border-teal/25 bg-teal-soft px-3 py-1 font-mono text-[0.7188rem] font-medium text-teal">
          <Lock :size="12" />
          100% 本地离线解析
        </span>
        <Transition name="fade-slide">
          <span
            v-if="hasPrivateMaterial"
            class="inline-flex items-center gap-1.5 rounded-full border border-rose/30 bg-rose-soft px-3 py-1 font-mono text-[0.7188rem] font-medium text-rose"
          >
            <ShieldAlert :size="12" />
            检测到私钥 · 仅驻留内存不缓存
          </span>
        </Transition>
      </div>
    </div>

    <!-- ================================================================== -->
    <!-- TAB 1: X.509 Certificate & CSR Inspector                           -->
    <!-- ================================================================== -->
    <div v-if="prefs.tab === 'inspect'" class="flex flex-col gap-4">
      <!-- Input Box with Drag & Drop -->
      <div
        class="rounded-xl border bg-surface p-3.5 shadow-card transition-colors"
        :class="dragInspect ? 'border-accent bg-accent-soft/20' : 'border-line'"
        @dragover.prevent="dragInspect = true"
        @dragleave="dragInspect = false"
        @drop.prevent="onInspectDrop"
      >
        <div class="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <span class="font-mono text-[0.6875rem] font-semibold uppercase tracking-widest text-ink-3">
              证书 / 证书链 / CSR 输入（PEM、Base64 DER 或拖入文件）
            </span>
          </div>
          <div class="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              class="rounded-md border border-line bg-surface-2 px-2.5 py-1 text-[0.75rem] text-ink-2 transition-colors hover:border-line-strong hover:text-ink"
              @click="certInput = SAMPLE_CERT_CHAIN"
            >
              示例证书链
            </button>
            <button
              type="button"
              class="rounded-md border border-line bg-surface-2 px-2.5 py-1 text-[0.75rem] text-ink-2 transition-colors hover:border-line-strong hover:text-ink"
              @click="certInput = SAMPLE_CSR"
            >
              示例 CSR
            </button>
            <label class="inline-flex cursor-pointer items-center gap-1 rounded-md border border-line bg-surface-2 px-2.5 py-1 text-[0.75rem] text-ink-2 transition-colors hover:border-line-strong hover:text-ink">
              <Upload :size="12" />
              上传文件
              <input
                type="file"
                class="hidden"
                accept=".pem,.crt,.cer,.der,.csr,.req,.txt"
                @change="onInspectFileChange"
              />
            </label>
            <button
              v-if="certInput"
              type="button"
              class="rounded-md border border-line bg-surface-2 px-2.5 py-1 text-[0.75rem] text-ink-3 transition-colors hover:text-danger"
              @click="certInput = ''"
            >
              清空
            </button>
          </div>
        </div>

        <textarea
          v-model="certInput"
          rows="5"
          spellcheck="false"
          placeholder="粘贴 -----BEGIN CERTIFICATE----- / -----BEGIN CERTIFICATE REQUEST-----，或将 .crt / .cer / .pem / .der / .csr 文件拖入此处…"
          class="w-full resize-y rounded-lg border border-line bg-surface-2/60 p-2.5 font-mono text-[0.75rem] leading-relaxed text-ink outline-none transition-colors placeholder:text-ink-3 focus:border-accent"
        />

        <p v-if="certError" class="mt-2 flex items-center gap-1.5 font-mono text-[0.75rem] text-danger">
          <AlertTriangle :size="14" class="shrink-0" />
          {{ certError }}
        </p>
      </div>

      <!-- Multi-Certificate Chain Switcher -->
      <div v-if="certDocs.length > 1" class="rounded-xl border border-line bg-surface p-3 shadow-card">
        <div class="mb-2 flex items-center justify-between">
          <span class="flex items-center gap-1.5 font-mono text-[0.6875rem] font-semibold uppercase tracking-widest text-ink-3">
            <Link2 :size="13" />
            检测到证书链（共 {{ certDocs.length }} 级）
          </span>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <template v-for="(doc, idx) in certDocs" :key="idx">
            <button
              type="button"
              class="flex items-center gap-2 rounded-lg border px-3 py-1.5 text-left text-[0.7813rem] transition-all"
              :class="
                activeCertIndex === idx
                  ? 'border-accent bg-accent-soft text-accent-ink shadow-card'
                  : 'border-line bg-surface-2/60 text-ink-2 hover:border-line-strong hover:text-ink'
              "
              @click="activeCertIndex = idx"
            >
              <span class="font-mono text-[0.6875rem] opacity-75">#{{ idx + 1 }}</span>
              <span class="max-w-[220px] truncate font-medium">{{ doc.commonName }}</span>
              <span
                v-if="doc.kind === 'certificate' && doc.extensions.basicConstraints?.isCA"
                class="rounded bg-violet-soft px-1.5 py-0.5 font-mono text-[0.6875rem] text-violet"
              >
                CA
              </span>
            </button>
            <span
              v-if="idx < certDocs.length - 1"
              class="inline-flex items-center gap-1 font-mono text-[0.6875rem]"
              :class="chainLinks[idx]?.valid ? 'text-teal' : 'text-amber'"
              :title="chainLinks[idx]?.note"
            >
              → {{ chainLinks[idx]?.valid ? '签发链连续' : '链不连续' }} →
            </span>
          </template>
        </div>
      </div>

      <!-- Active Document Details -->
      <template v-if="activeDoc">
        <!-- Summary Header Card -->
        <div class="rounded-xl border border-line bg-surface p-4 shadow-card">
          <div class="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div class="flex flex-wrap items-center gap-2">
                <span class="rounded-md border border-rose/25 bg-rose-soft px-2 py-0.5 font-mono text-[0.6875rem] font-semibold text-rose">
                  {{ activeDoc.kind === 'certificate' ? `X.509 ${activeDoc.version}` : `PKCS#10 CSR (${activeDoc.version})` }}
                </span>
                <h2 class="font-display text-[1.0625rem] font-semibold text-ink">
                  {{ activeDoc.commonName }}
                </h2>
                <span
                  v-if="activeDoc.kind === 'certificate' && activeDoc.isSelfSigned"
                  class="rounded-full border border-amber/30 bg-amber-soft px-2 py-0.5 font-mono text-[0.6875rem] text-amber"
                >
                  自签名
                </span>
                <span
                  v-if="activeDoc.extensions.basicConstraints?.isCA"
                  class="rounded-full border border-violet/30 bg-violet-soft px-2 py-0.5 font-mono text-[0.6875rem] text-violet"
                >
                  CA 证书
                </span>
              </div>
              <p class="mt-1 break-all font-mono text-[0.75rem] text-ink-3">
                {{ activeDoc.subjectDn }}
              </p>
            </div>

            <div class="flex flex-wrap items-center gap-2">
              <span
                v-if="activeDoc.kind === 'certificate'"
                class="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-[0.75rem] font-medium"
                :class="validityBadgeClass(activeDoc.validity.status)"
              >
                <ShieldCheck v-if="activeDoc.validity.status === 'valid'" :size="14" />
                <ShieldAlert v-else :size="14" />
                {{ activeDoc.validity.statusText }}
              </span>
            </div>
          </div>

          <!-- Key Metrics Strip -->
          <div class="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div class="rounded-lg border border-line/80 bg-surface-2/50 p-2.5">
              <p class="font-mono text-[0.6875rem] uppercase tracking-wider text-ink-3">公钥算法</p>
              <p class="mt-0.5 font-mono text-[0.8125rem] font-semibold text-ink">
                {{ activeDoc.publicKey.algorithm }} · {{ activeDoc.publicKey.keySize }}
              </p>
            </div>
            <div class="rounded-lg border border-line/80 bg-surface-2/50 p-2.5">
              <p class="font-mono text-[0.6875rem] uppercase tracking-wider text-ink-3">签名算法</p>
              <p class="mt-0.5 truncate font-mono text-[0.8125rem] font-semibold text-ink" :title="activeDoc.signatureAlgorithm">
                {{ activeDoc.signatureAlgorithm }}
              </p>
            </div>
            <div class="rounded-lg border border-line/80 bg-surface-2/50 p-2.5">
              <p class="font-mono text-[0.6875rem] uppercase tracking-wider text-ink-3">
                {{ activeDoc.kind === 'certificate' ? '序列号 (Hex)' : 'DER 体积' }}
              </p>
              <p
                class="mt-0.5 truncate font-mono text-[0.7813rem] font-semibold text-ink"
                :title="activeDoc.kind === 'certificate' ? activeDoc.serialColon : `${activeDoc.derSize} bytes`"
              >
                {{ activeDoc.kind === 'certificate' ? activeDoc.serialHex : `${activeDoc.derSize} bytes` }}
              </p>
            </div>
            <div class="rounded-lg border border-line/80 bg-surface-2/50 p-2.5">
              <p class="font-mono text-[0.6875rem] uppercase tracking-wider text-ink-3">SAN / 扩展数</p>
              <p class="mt-0.5 font-mono text-[0.8125rem] font-semibold text-ink">
                {{ activeDoc.extensions.san.length }} SAN · {{ activeDoc.extensions.items.length }} 扩展
              </p>
            </div>
          </div>
        </div>

        <!-- Sub-tabs -->
        <div class="flex items-center justify-between">
          <SegmentedControl v-model="prefs.inspectSubTab" :options="INSPECT_SUB_TABS" />
        </div>

        <!-- Sub-tab 1: Overview & Extensions -->
        <div v-if="prefs.inspectSubTab === 'overview'" class="flex flex-col gap-3">
          <!-- Subject & Issuer -->
          <div class="grid grid-cols-1 gap-3 lg:grid-cols-2">
            <div class="rounded-xl border border-line bg-surface p-4 shadow-card">
              <p class="mb-2.5 flex items-center gap-1.5 font-display text-[0.8438rem] font-semibold">
                <FileText :size="14" class="text-rose" />
                使用者（Subject）
              </p>
              <div class="space-y-1.5">
                <div
                  v-for="(item, i) in activeDoc.subject"
                  :key="`${item.oid}-${i}`"
                  class="flex items-baseline gap-3 border-b border-line/50 pb-1.5 last:border-0 last:pb-0"
                >
                  <span class="w-16 shrink-0 font-mono text-[0.7188rem] font-semibold text-accent-ink">{{ item.attr }}</span>
                  <span class="break-all font-mono text-[0.7813rem] text-ink-2">{{ item.value }}</span>
                </div>
              </div>
            </div>

            <div v-if="activeDoc.kind === 'certificate'" class="rounded-xl border border-line bg-surface p-4 shadow-card">
              <p class="mb-2.5 flex items-center gap-1.5 font-display text-[0.8438rem] font-semibold">
                <ShieldCheck :size="14" class="text-teal" />
                颁发者（Issuer） & 有效期
              </p>
              <div class="space-y-1.5">
                <div
                  v-for="(item, i) in activeDoc.issuer"
                  :key="`${item.oid}-${i}`"
                  class="flex items-baseline gap-3 border-b border-line/50 pb-1.5"
                >
                  <span class="w-16 shrink-0 font-mono text-[0.7188rem] font-semibold text-teal">{{ item.attr }}</span>
                  <span class="break-all font-mono text-[0.7813rem] text-ink-2">{{ item.value }}</span>
                </div>
                <div class="flex items-baseline gap-3 pt-1">
                  <span class="w-16 shrink-0 font-mono text-[0.7188rem] font-semibold text-ink-3">生效于</span>
                  <span class="font-mono text-[0.7813rem] text-ink-2">{{ formatDate(activeDoc.validity.notBefore) }}</span>
                </div>
                <div class="flex items-baseline gap-3">
                  <span class="w-16 shrink-0 font-mono text-[0.7188rem] font-semibold text-ink-3">过期于</span>
                  <span class="font-mono text-[0.7813rem] text-ink-2">{{ formatDate(activeDoc.validity.notAfter) }}</span>
                </div>
              </div>
            </div>
          </div>

          <!-- SAN & Usages -->
          <div class="grid grid-cols-1 gap-3 lg:grid-cols-2">
            <div class="rounded-xl border border-line bg-surface p-4 shadow-card">
              <p class="mb-2.5 font-display text-[0.8438rem] font-semibold">使用者可选名称（SAN）</p>
              <div v-if="activeDoc.extensions.san.length" class="flex flex-wrap gap-2">
                <span
                  v-for="(s, idx) in activeDoc.extensions.san"
                  :key="idx"
                  class="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 font-mono text-[0.75rem] transition-opacity hover:opacity-80"
                  :class="sanTypeClass(s.type)"
                  title="点击复制"
                  @click="copyText(s.value, `san-${idx}`, `已复制 ${s.value}`)"
                >
                  <span class="text-[0.6875rem] font-bold opacity-75">{{ s.type }}</span>
                  <span>{{ s.value }}</span>
                </span>
              </div>
              <p v-else class="font-mono text-[0.75rem] text-ink-3">未包含 SAN 扩展</p>
            </div>

            <div class="rounded-xl border border-line bg-surface p-4 shadow-card">
              <p class="mb-2.5 font-display text-[0.8438rem] font-semibold">密钥用途与基本约束</p>
              <div class="space-y-2.5">
                <div v-if="activeDoc.extensions.basicConstraints" class="flex flex-wrap items-center gap-2">
                  <span class="font-mono text-[0.6875rem] text-ink-3">Basic Constraints:</span>
                  <span class="rounded border border-line bg-surface-2 px-2 py-0.5 font-mono text-[0.7188rem] text-ink">
                    {{
                      activeDoc.extensions.basicConstraints.isCA
                        ? `CA: TRUE${activeDoc.extensions.basicConstraints.pathLen !== undefined ? ` (pathlen=${activeDoc.extensions.basicConstraints.pathLen})` : ''}`
                        : 'CA: FALSE'
                    }}
                  </span>
                </div>
                <div v-if="activeDoc.extensions.keyUsage.length" class="flex flex-wrap items-center gap-1.5">
                  <span class="mr-1 font-mono text-[0.6875rem] text-ink-3">Key Usage:</span>
                  <span
                    v-for="u in activeDoc.extensions.keyUsage"
                    :key="u"
                    class="rounded border border-blue/20 bg-blue-soft px-2 py-0.5 font-mono text-[0.6875rem] text-blue"
                  >
                    {{ u }}
                  </span>
                </div>
                <div v-if="activeDoc.extensions.extKeyUsage.length" class="flex flex-wrap items-center gap-1.5">
                  <span class="mr-1 font-mono text-[0.6875rem] text-ink-3">EKU:</span>
                  <span
                    v-for="u in activeDoc.extensions.extKeyUsage"
                    :key="u"
                    class="rounded border border-violet/20 bg-violet-soft px-2 py-0.5 font-mono text-[0.6875rem] text-violet"
                  >
                    {{ u }}
                  </span>
                </div>
                <p
                  v-if="!activeDoc.extensions.basicConstraints && !activeDoc.extensions.keyUsage.length && !activeDoc.extensions.extKeyUsage.length"
                  class="font-mono text-[0.75rem] text-ink-3"
                >
                  未包含密钥用途或基本约束扩展
                </p>
              </div>
            </div>
          </div>

          <!-- All Extensions Table -->
          <div v-if="activeDoc.extensions.items.length" class="rounded-xl border border-line bg-surface p-4 shadow-card">
            <p class="mb-3 font-display text-[0.8438rem] font-semibold">
              全部 X.509 扩展（{{ activeDoc.extensions.items.length }} 项）
            </p>
            <div class="overflow-x-auto">
              <table class="w-full border-collapse text-left font-mono text-[0.75rem]">
                <thead>
                  <tr class="border-b border-line text-[0.6875rem] text-ink-3">
                    <th class="py-2 pr-3 font-medium">扩展名称 / OID</th>
                    <th class="py-2 pr-3 font-medium">关键</th>
                    <th class="py-2 font-medium">解析摘要</th>
                  </tr>
                </thead>
                <tbody>
                  <tr
                    v-for="ext in activeDoc.extensions.items"
                    :key="ext.oid"
                    class="border-b border-line/50 last:border-0"
                  >
                    <td class="py-2 pr-3 align-top">
                      <div class="font-medium text-ink">{{ ext.name }}</div>
                      <div class="text-[0.6875rem] text-ink-3">{{ ext.oid }}</div>
                    </td>
                    <td class="py-2 pr-3 align-top">
                      <span
                        class="rounded px-1.5 py-0.5 text-[0.6875rem]"
                        :class="ext.critical ? 'bg-rose-soft text-rose' : 'bg-surface-2 text-ink-3'"
                      >
                        {{ ext.critical ? 'CRITICAL' : '可选' }}
                      </span>
                    </td>
                    <td class="break-all py-2 align-top text-ink-2">{{ ext.summary }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <!-- Sub-tab 2: Fingerprints & Public Key Export -->
        <div v-else-if="prefs.inspectSubTab === 'export'" class="flex flex-col gap-3">
          <!-- Fingerprints -->
          <div class="rounded-xl border border-line bg-surface p-4 shadow-card">
            <p class="mb-3 flex items-center gap-1.5 font-display text-[0.8438rem] font-semibold">
              <Fingerprint :size="15" class="text-rose" />
              证书指纹（DER 摘要）
            </p>
            <div class="space-y-2.5">
              <div
                v-for="fp in [
                  { label: 'SHA-256', val: activeDoc.fingerprints.sha256, id: 'fp-256' },
                  { label: 'SHA-1', val: activeDoc.fingerprints.sha1, id: 'fp-1' },
                  { label: 'MD5', val: activeDoc.fingerprints.md5, id: 'fp-md5' },
                ]"
                :key="fp.id"
                class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line/70 bg-surface-2/50 px-3 py-2"
              >
                <div class="min-w-0 flex-1">
                  <span class="mr-2 inline-block w-16 font-mono text-[0.6875rem] font-semibold text-rose">{{ fp.label }}</span>
                  <span class="break-all font-mono text-[0.75rem] text-ink">{{ fp.val }}</span>
                </div>
                <div class="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    class="inline-flex items-center gap-1 rounded border border-line bg-surface px-2 py-1 font-mono text-[0.6875rem] text-ink-2 hover:text-ink"
                    @click="copyText(fp.val, fp.id, `已复制 ${fp.label}（冒号格式）`)"
                  >
                    <Check v-if="copiedKey === fp.id" :size="11" class="text-teal" />
                    <Copy v-else :size="11" />
                    冒号
                  </button>
                  <button
                    type="button"
                    class="inline-flex items-center gap-1 rounded border border-line bg-surface px-2 py-1 font-mono text-[0.6875rem] text-ink-2 hover:text-ink"
                    @click="copyText(fp.val.replace(/:/g, '').toLowerCase(), `${fp.id}-raw`, `已复制 ${fp.label}（紧凑小写）`)"
                  >
                    <Check v-if="copiedKey === `${fp.id}-raw`" :size="11" class="text-teal" />
                    <Copy v-else :size="11" />
                    紧凑
                  </button>
                </div>
              </div>
            </div>
          </div>

          <!-- Extracted Public Key PEM & JWK -->
          <div class="grid grid-cols-1 gap-3 lg:grid-cols-2">
            <div class="rounded-xl border border-line bg-surface p-3.5 shadow-card">
              <div class="mb-2 flex items-center justify-between">
                <span class="font-mono text-[0.6875rem] font-semibold uppercase tracking-widest text-rose">
                  提取公钥 · SPKI PEM
                </span>
                <button
                  type="button"
                  class="inline-flex items-center gap-1 rounded border border-line bg-surface-2 px-2 py-0.5 font-mono text-[0.6875rem] text-ink-2 hover:text-ink"
                  @click="copyText(activeDoc.publicKey.spkiPem, 'cert-spki', '已复制公钥 PEM')"
                >
                  <Copy :size="11" />
                  复制 PEM
                </button>
              </div>
              <CodeEditor :model-value="activeDoc.publicKey.spkiPem" readonly />
            </div>

            <div class="rounded-xl border border-line bg-surface p-3.5 shadow-card">
              <div class="mb-2 flex flex-wrap items-center justify-between gap-2">
                <span class="font-mono text-[0.6875rem] font-semibold uppercase tracking-widest text-rose">
                  提取公钥 · JWK (RFC 7517)
                </span>
                <div v-if="activeDoc.publicKey.jwk" class="flex items-center gap-1.5">
                  <button
                    type="button"
                    class="inline-flex items-center gap-1 rounded border border-line bg-surface-2 px-2 py-0.5 font-mono text-[0.6875rem] text-ink-2 hover:text-ink"
                    @click="copyText(activeDoc.publicKey.kid, 'cert-kid', '已复制 RFC 7638 kid')"
                  >
                    <KeyRound :size="11" />
                    kid
                  </button>
                  <button
                    type="button"
                    class="inline-flex items-center gap-1 rounded border border-line bg-surface-2 px-2 py-0.5 font-mono text-[0.6875rem] text-ink-2 hover:text-ink"
                    @click="copyText(JSON.stringify(activeDoc.publicKey.jwk, null, 2), 'cert-jwk', '已复制公钥 JWK')"
                  >
                    <Copy :size="11" />
                    复制 JWK
                  </button>
                </div>
              </div>
              <CodeEditor
                v-if="activeDoc.publicKey.jwk"
                :model-value="JSON.stringify(activeDoc.publicKey.jwk, null, 2)"
                lang="json"
                readonly
              />
              <p v-else class="rounded-lg border border-amber/30 bg-amber-soft p-3 font-mono text-[0.75rem] text-amber">
                {{ activeDoc.publicKey.jwkError || '暂不支持导出 JWK' }}
              </p>
            </div>
          </div>
        </div>

        <!-- Sub-tab 3: ASN.1 Raw Tree -->
        <div v-else class="rounded-xl border border-line bg-surface p-4 shadow-card">
          <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
            <p class="flex items-center gap-1.5 font-display text-[0.8438rem] font-semibold">
              <FolderTree :size="15" class="text-blue" />
              ASN.1 DER 原始节点树（{{ activeDoc.derSize }} bytes）
            </p>
            <div class="flex items-center gap-1.5">
              <button
                type="button"
                class="rounded-md border border-line bg-surface-2 px-2.5 py-1 text-[0.75rem] text-ink-2 hover:text-ink"
                @click="expandSignal++"
              >
                全部展开
              </button>
              <button
                type="button"
                class="rounded-md border border-line bg-surface-2 px-2.5 py-1 text-[0.75rem] text-ink-2 hover:text-ink"
                @click="collapseSignal++"
              >
                折叠至顶层
              </button>
            </div>
          </div>
          <div class="max-h-[540px] overflow-auto rounded-lg border border-line/70 bg-surface-2/40 py-2">
            <Asn1TreeNode
              :node="activeDoc.asn1"
              :expand-signal="expandSignal"
              :collapse-signal="collapseSignal"
            />
          </div>
        </div>
      </template>
    </div>

    <!-- ================================================================== -->
    <!-- TAB 2: PEM <-> JWK / JWKS Converter                                -->
    <!-- ================================================================== -->
    <div v-else-if="prefs.tab === 'convert'" class="flex flex-col gap-4">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex flex-wrap items-center gap-2">
          <SegmentedControl v-model="prefs.convertDirection" :options="CONVERT_DIRS" />
          <SwapButton @click="swapConvertDirection" />
        </div>
        <div class="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            class="rounded-md border border-line bg-surface-2 px-2.5 py-1 text-[0.75rem] text-ink-2 hover:text-ink"
            @click="loadSamplePem"
          >
            示例私钥 PEM
          </button>
          <button
            type="button"
            class="rounded-md border border-line bg-surface-2 px-2.5 py-1 text-[0.75rem] text-ink-2 hover:text-ink"
            @click="loadSampleJwks"
          >
            示例 JWKS
          </button>
          <label class="inline-flex cursor-pointer items-center gap-1 rounded-md border border-line bg-surface-2 px-2.5 py-1 text-[0.75rem] text-ink-2 hover:text-ink">
            <Upload :size="12" />
            导入文件
            <input
              type="file"
              class="hidden"
              accept=".pem,.key,.pub,.crt,.cer,.csr,.json,.jwks,.txt"
              @change="onConvertFileChange"
            />
          </label>
        </div>
      </div>

      <div class="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <!-- Left Input -->
        <div
          class="flex flex-col rounded-xl border bg-surface p-3.5 shadow-card transition-colors"
          :class="dragConvert ? 'border-accent bg-accent-soft/20' : 'border-line'"
          @dragover.prevent="dragConvert = true"
          @dragleave="dragConvert = false"
          @drop.prevent="onConvertDrop"
        >
          <div class="mb-2 flex items-center justify-between">
            <span class="font-mono text-[0.6875rem] font-semibold uppercase tracking-widest text-ink-3">
              {{ prefs.convertDirection === 'pem-to-jwk' ? 'PEM 输入（SPKI / PKCS#8 / PKCS#1 / SEC1 / 证书）' : 'JWK 或 JWKS JSON 输入' }}
            </span>
            <button
              v-if="convertInput"
              type="button"
              class="font-mono text-[0.6875rem] text-ink-3 hover:text-danger"
              @click="convertInput = ''"
            >
              清空
            </button>
          </div>
          <textarea
            v-model="convertInput"
            rows="12"
            spellcheck="false"
            :placeholder="prefs.convertDirection === 'pem-to-jwk' ? '粘贴 PEM 公钥、私钥、证书或 CSR…' : '粘贴单个 JWK 或 { &quot;keys&quot;: [...] } JWKS JSON…'"
            class="w-full flex-1 resize-y rounded-lg border border-line bg-surface-2/60 p-2.5 font-mono text-[0.75rem] leading-relaxed text-ink outline-none focus:border-accent"
          />

          <!-- JWKS Key Selector -->
          <div v-if="jwksKeys.length > 1" class="mt-2.5 flex flex-wrap items-center gap-1.5">
            <span class="font-mono text-[0.6875rem] text-ink-3">选择 JWKS 密钥：</span>
            <button
              v-for="(k, idx) in jwksKeys"
              :key="idx"
              type="button"
              class="rounded-md border px-2 py-0.5 font-mono text-[0.6875rem] transition-colors"
              :class="
                activeJwksIdx === idx
                  ? 'border-accent bg-accent-soft text-accent-ink'
                  : 'border-line bg-surface-2 text-ink-2 hover:text-ink'
              "
              @click="activeJwksIdx = idx"
            >
              #{{ idx + 1 }} {{ k.kty }}{{ k.crv ? `/${k.crv}` : '' }}{{ k.kid ? ` (${k.kid.slice(0, 8)})` : '' }}
            </button>
          </div>

          <p v-if="convertError" class="mt-2 flex items-center gap-1.5 font-mono text-[0.75rem] text-danger">
            <AlertTriangle :size="14" class="shrink-0" />
            {{ convertError }}
          </p>
        </div>

        <!-- Right Output -->
        <div class="flex flex-col gap-3">
          <template v-if="convertResult">
            <!-- Metadata Pills -->
            <div class="rounded-xl border border-line bg-surface p-3.5 shadow-card">
              <div class="flex flex-wrap items-center gap-2">
                <span class="rounded-full border border-blue/25 bg-blue-soft px-2.5 py-0.5 font-mono text-[0.7188rem] font-medium text-blue">
                  {{ convertResult.sourceType }}
                </span>
                <span class="rounded-full border border-line bg-surface-2 px-2.5 py-0.5 font-mono text-[0.7188rem] text-ink-2">
                  {{ convertResult.algorithm }} · {{ convertResult.keySize }}
                </span>
                <span
                  class="rounded-full border px-2.5 py-0.5 font-mono text-[0.7188rem] font-medium"
                  :class="convertResult.isPrivate ? 'border-rose/30 bg-rose-soft text-rose' : 'border-teal/25 bg-teal-soft text-teal'"
                >
                  {{ convertResult.isPrivate ? '包含私钥' : '仅公钥' }}
                </span>
              </div>
              <div class="mt-2.5 flex items-center justify-between gap-2 rounded-lg border border-line/70 bg-surface-2/50 px-2.5 py-1.5">
                <div class="min-w-0 flex-1 font-mono text-[0.7188rem]">
                  <span class="mr-2 text-ink-3">RFC 7638 kid:</span>
                  <span class="break-all font-medium text-ink">{{ convertResult.kid }}</span>
                </div>
                <button
                  type="button"
                  class="shrink-0 rounded border border-line bg-surface px-2 py-0.5 font-mono text-[0.6875rem] text-ink-2 hover:text-ink"
                  @click="copyText(convertResult.kid, 'conv-kid', '已复制 RFC 7638 kid')"
                >
                  复制
                </button>
              </div>
            </div>

            <!-- PEM -> JWK Result -->
            <div v-if="prefs.convertDirection === 'pem-to-jwk'" class="rounded-xl border border-line bg-surface p-3.5 shadow-card">
              <div class="mb-2 flex flex-wrap items-center justify-between gap-2">
                <span class="font-mono text-[0.6875rem] font-semibold uppercase tracking-widest text-rose">
                  JWK 输出
                </span>
                <div class="flex items-center gap-2">
                  <label v-if="convertResult.isPrivate" class="inline-flex cursor-pointer items-center gap-1.5 font-mono text-[0.7188rem] text-ink-2">
                    <input v-model="prefs.jwkPublicOnly" type="checkbox" class="accent-accent" />
                    仅输出公钥字段
                  </label>
                  <button
                    type="button"
                    class="inline-flex items-center gap-1 rounded border border-line bg-surface-2 px-2 py-0.5 font-mono text-[0.6875rem] text-ink-2 hover:text-ink"
                    @click="copyText(formattedJwkOutput, 'conv-jwk', '已复制 JWK')"
                  >
                    <Copy :size="11" />
                    复制 JWK
                  </button>
                </div>
              </div>
              <CodeEditor :model-value="formattedJwkOutput" lang="json" readonly />
            </div>

            <!-- JWK -> PEM Result -->
            <template v-else>
              <div v-if="convertResult.spkiPem" class="rounded-xl border border-line bg-surface p-3.5 shadow-card">
                <div class="mb-2 flex items-center justify-between">
                  <span class="font-mono text-[0.6875rem] font-semibold uppercase tracking-widest text-teal">
                    SPKI 公钥 PEM
                  </span>
                  <button
                    type="button"
                    class="inline-flex items-center gap-1 rounded border border-line bg-surface-2 px-2 py-0.5 font-mono text-[0.6875rem] text-ink-2 hover:text-ink"
                    @click="copyText(convertResult.spkiPem!, 'conv-spki', '已复制公钥 PEM')"
                  >
                    <Copy :size="11" />
                    复制
                  </button>
                </div>
                <CodeEditor :model-value="convertResult.spkiPem" readonly />
              </div>

              <div v-if="convertResult.pkcs8Pem" class="rounded-xl border border-line bg-surface p-3.5 shadow-card">
                <div class="mb-2 flex items-center justify-between">
                  <span class="font-mono text-[0.6875rem] font-semibold uppercase tracking-widest text-rose">
                    PKCS#8 私钥 PEM
                  </span>
                  <button
                    type="button"
                    class="inline-flex items-center gap-1 rounded border border-line bg-surface-2 px-2 py-0.5 font-mono text-[0.6875rem] text-ink-2 hover:text-ink"
                    @click="copyText(convertResult.pkcs8Pem!, 'conv-pkcs8', '已复制私钥 PEM')"
                  >
                    <Copy :size="11" />
                    复制
                  </button>
                </div>
                <CodeEditor :model-value="convertResult.pkcs8Pem" readonly />
              </div>
            </template>
          </template>

          <div
            v-else
            class="flex min-h-[240px] flex-col items-center justify-center rounded-xl border border-dashed border-line bg-surface/50 p-6 text-center"
          >
            <FileKey2 :size="28" class="mb-2 text-ink-3" />
            <p class="font-mono text-[0.7813rem] text-ink-3">在左侧粘贴 PEM 或 JWK / JWKS 即可实时双向转换</p>
          </div>
        </div>
      </div>
    </div>

    <!-- ================================================================== -->
    <!-- TAB 3: Certificate & Private Key Pair Matcher                      -->
    <!-- ================================================================== -->
    <div v-else class="flex flex-col gap-4">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <p class="text-[0.8125rem] text-ink-2">
          离线比对任意两份凭据（证书 / CSR / 公钥 / 私钥 / JWK）的公钥指纹与 RFC 7638 Thumbprint，快速排查 HTTPS 证书与私钥不匹配报错。
        </p>
        <div class="flex items-center gap-1.5">
          <button
            type="button"
            class="rounded-md border border-line bg-surface-2 px-2.5 py-1 text-[0.75rem] text-ink-2 hover:text-ink"
            @click="loadMatchSuccessSample"
          >
            加载匹配示例
          </button>
          <button
            type="button"
            class="rounded-md border border-line bg-surface-2 px-2.5 py-1 text-[0.75rem] text-ink-2 hover:text-ink"
            @click="loadMatchFailSample"
          >
            加载不匹配示例
          </button>
        </div>
      </div>

      <!-- Verdict Banner -->
      <div
        v-if="matchResult"
        class="flex flex-wrap items-start gap-3 rounded-xl border p-4 shadow-card"
        :class="
          matchResult.matched
            ? 'border-teal/35 bg-teal-soft/70 text-teal'
            : 'border-danger/35 bg-danger-soft/70 text-danger'
        "
      >
        <CheckCircle2 v-if="matchResult.matched" :size="22" class="mt-0.5 shrink-0" />
        <XCircle v-else :size="22" class="mt-0.5 shrink-0" />
        <div class="min-w-0 flex-1">
          <p class="font-display text-[0.9375rem] font-semibold">
            {{ matchResult.matched ? '配对成功：公钥完全一致' : '配对失败：公钥不匹配' }}
          </p>
          <p class="mt-0.5 text-[0.7813rem] opacity-90">{{ matchResult.reason }}</p>
          <div class="mt-3 grid grid-cols-1 gap-2 rounded-lg bg-surface/80 p-2.5 font-mono text-[0.7188rem] text-ink lg:grid-cols-2">
            <div>
              <div class="text-ink-3">左侧：{{ matchResult.leftType }} · {{ matchResult.leftAlgorithm }}</div>
              <div class="mt-0.5 break-all">kid: {{ matchResult.leftKid }}</div>
              <div class="mt-0.5 break-all text-[0.6875rem] text-ink-2">SPKI SHA-256: {{ matchResult.leftFingerprint }}</div>
            </div>
            <div>
              <div class="text-ink-3">右侧：{{ matchResult.rightType }} · {{ matchResult.rightAlgorithm }}</div>
              <div class="mt-0.5 break-all">kid: {{ matchResult.rightKid }}</div>
              <div class="mt-0.5 break-all text-[0.6875rem] text-ink-2">SPKI SHA-256: {{ matchResult.rightFingerprint }}</div>
            </div>
          </div>
        </div>
      </div>

      <p v-else-if="matchError" class="flex items-center gap-1.5 rounded-lg border border-danger/30 bg-danger-soft px-3 py-2 font-mono text-[0.75rem] text-danger">
        <AlertTriangle :size="14" class="shrink-0" />
        {{ matchError }}
      </p>

      <!-- Side by Side Inputs -->
      <div class="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <div class="rounded-xl border border-line bg-surface p-3.5 shadow-card">
          <div class="mb-2 flex items-center justify-between">
            <span class="font-mono text-[0.6875rem] font-semibold uppercase tracking-widest text-ink-3">
              左侧凭据（证书 / CSR / 公钥 / JWK）
            </span>
            <button
              v-if="matchLeft"
              type="button"
              class="font-mono text-[0.6875rem] text-ink-3 hover:text-danger"
              @click="matchLeft = ''"
            >
              清空
            </button>
          </div>
          <textarea
            v-model="matchLeft"
            rows="10"
            spellcheck="false"
            placeholder="粘贴 X.509 证书、CSR、公钥 PEM 或 JWK…"
            class="w-full resize-y rounded-lg border border-line bg-surface-2/60 p-2.5 font-mono text-[0.75rem] leading-relaxed text-ink outline-none focus:border-accent"
          />
        </div>

        <div class="rounded-xl border border-line bg-surface p-3.5 shadow-card">
          <div class="mb-2 flex items-center justify-between">
            <span class="font-mono text-[0.6875rem] font-semibold uppercase tracking-widest text-ink-3">
              右侧凭据（私钥 / 公钥 / JWK）
            </span>
            <button
              v-if="matchRight"
              type="button"
              class="font-mono text-[0.6875rem] text-ink-3 hover:text-danger"
              @click="matchRight = ''"
            >
              清空
            </button>
          </div>
          <textarea
            v-model="matchRight"
            rows="10"
            spellcheck="false"
            placeholder="粘贴 PKCS#8 / PKCS#1 / SEC1 私钥 PEM、公钥或 JWK…"
            class="w-full resize-y rounded-lg border border-line bg-surface-2/60 p-2.5 font-mono text-[0.75rem] leading-relaxed text-ink outline-none focus:border-accent"
          />
        </div>
      </div>
    </div>

    <p class="mt-4 font-mono text-[0.6875rem] leading-relaxed text-ink-3">
      所有解析、ASN.1 解码与 Web Crypto 密钥转换均在本地浏览器完成，绝不上传至任何服务器；私钥与证书内容仅存于当前内存，刷新页面即自动清除。
    </p>
  </ToolShell>
</template>
