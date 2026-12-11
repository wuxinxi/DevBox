<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import { Copy, Download, Fingerprint, KeyRound } from 'lucide-vue-next'
import ToolShell from '@/components/tool-kit/ToolShell.vue'
import SegmentedControl from '@/components/tool-kit/SegmentedControl.vue'
import { getTool } from '@/core/registry/tools'
import { useCopy } from '@/core/composables/useCopy'
import { downloadText } from './security/bytes'
import { fingerprintSsh, generateSshKey, matchesSshFingerprint, type SshAlgorithm } from './security/ssh'
import './security/security.css'

const tool = getTool('ssh-key')!
const { copy } = useCopy()
const mode = ref('generate'), algorithm = ref<SshAlgorithm>('Ed25519'), bits = ref(3072), comment = ref('devbox-local')
const generated = ref<Awaited<ReturnType<typeof generateSshKey>> | null>(null)
const input = ref(''), expected = ref(''), error = ref(''), busy = ref(false), showPrivate = ref(false)
const fingerprint = ref<Awaited<ReturnType<typeof fingerprintSsh>> | null>(null)
let revision = 0
watch([mode, algorithm, bits, comment, input], () => { revision++; busy.value = false; error.value = ''; fingerprint.value = null }, { flush: 'sync' })
async function generate() {
  const job = ++revision
  busy.value = true; error.value = ''
  try {
    const result = await generateSshKey(algorithm.value, bits.value, comment.value)
    if (job === revision) { generated.value = result; showPrivate.value = false }
  } catch (e) {
    if (job !== revision) return
    const msg = e instanceof Error ? e.message : ''
    error.value = algorithm.value === 'Ed25519' && /support|algorithm/i.test(msg)
      ? '当前浏览器暂不支持 Web Crypto Ed25519，可切换为 RSA 算法（2048/3072/4096）或升级新版浏览器'
      : msg || '生成失败；请确认浏览器支持所选 Web Crypto 算法'
  }
  finally { if (job === revision) busy.value = false }
}
async function inspect() {
  const job = ++revision
  busy.value = true; error.value = ''; fingerprint.value = null
  try { const value = await fingerprintSsh(input.value); if (job === revision) fingerprint.value = value }
  catch (e) { if (job === revision) error.value = e instanceof Error ? e.message : '指纹计算失败' }
  finally { if (job === revision) busy.value = false }
}
function inspectGenerated() { const key = generated.value?.publicKey; if (key) { mode.value = 'inspect'; input.value = key; inspect() } }
onBeforeUnmount(() => { revision++ })
</script>

<template>
  <ToolShell :tool="tool">
    <div class="mb-4 flex flex-wrap items-center justify-between gap-3"><SegmentedControl v-model="mode" :options="[{ value: 'generate', label: '生成 SSH 密钥对' }, { value: 'inspect', label: '公钥指纹核验' }]" /><span class="security-note">Web Crypto 本地生成 · 不自动保存私钥</span></div>
    <div class="grid items-start gap-4 lg:grid-cols-2">
      <section class="security-card space-y-4">
        <template v-if="mode === 'generate'">
          <h2 class="flex items-center gap-2 text-sm font-semibold"><KeyRound :size="16" />密钥参数</h2>
          <label class="security-label">算法<select v-model="algorithm" aria-label="SSH 算法" class="security-field"><option>Ed25519</option><option>RSA</option></select></label>
          <label v-if="algorithm === 'RSA'" class="security-label">RSA 位数<select v-model.number="bits" aria-label="RSA 位数" class="security-field"><option :value="2048">2048 位</option><option :value="3072">3072 位</option><option :value="4096">4096 位</option></select></label>
          <label class="security-label">公钥注释<input v-model="comment" aria-label="SSH 公钥注释" class="security-field" maxlength="256" placeholder="name@device" /></label>
          <button class="security-button security-primary" :disabled="busy" @click="generate">{{ busy ? '正在生成…' : generated ? '重新生成密钥对' : '生成密钥对' }}</button>
          <p class="security-note">下载的 OpenSSH / PKCS#8 私钥均未加密。保存为 id_ed25519 或 id_rsa 后，执行 chmod 600 限制文件权限；私钥与公钥只在当前工具内存中保留。</p>
          <p v-if="generated" class="security-status">当前输出：{{ generated.algorithm }} · {{ generated.fingerprint.bits }} 位。重新生成后输出会被替换。</p>
        </template>
        <template v-else>
          <h2 class="flex items-center gap-2 text-sm font-semibold"><Fingerprint :size="16" />核验公钥指纹</h2>
          <label class="security-label">OpenSSH / PEM / JWK 公钥或 OpenSSH 私钥<textarea v-model="input" aria-label="SSH 公钥输入" rows="9" class="security-field" spellcheck="false" placeholder="ssh-ed25519 AAAA…、ssh-rsa AAAA…、ecdsa-sha2-nistp256 AAAA…、PEM/JWK 或 OPENSSH PRIVATE KEY" /></label>
          <label class="security-label">期望指纹（可选）<input v-model="expected" aria-label="SSH 期望指纹" class="security-field" placeholder="SHA256:…、裸 Base64 或 MD5/冒号十六进制" spellcheck="false" /></label>
          <button class="security-button security-primary" :disabled="busy || !input.trim()" @click="inspect">计算并核验指纹</button>
          <p class="security-note">SHA-256 默认用于核验；MD5 仅兼容旧系统。请将指纹与通过可信渠道获得的值比较。</p>
        </template>
        <p v-if="error" role="alert" class="security-status security-error">{{ error }}</p>
      </section>
      <section v-if="mode === 'generate'" class="security-card space-y-4">
        <h2 class="text-sm font-semibold">密钥输出</h2>
        <template v-if="generated">
          <label class="security-label">OpenSSH 公钥<textarea :value="generated.publicKey" aria-label="生成的 SSH 公钥" readonly rows="4" class="security-field" /></label>
          <div class="flex flex-wrap gap-2"><button class="security-button" @click="copy(generated.publicKey)"><Copy :size="14" />复制公钥</button><button class="security-button" @click="downloadText(generated.publicKey + '\n', generated.algorithm === 'RSA' ? 'id_rsa.pub' : 'id_ed25519.pub')"><Download :size="14" />下载公钥</button></div>
          <p class="break-all font-mono text-xs text-ink-2">{{ generated.fingerprint.sha256 }}</p>
          <button class="security-button" @click="showPrivate = !showPrivate">{{ showPrivate ? '隐藏私钥' : '显示私钥' }}</button>
          <textarea v-if="showPrivate" :value="generated.privateKey" aria-label="生成的 SSH 私钥" readonly rows="8" class="security-field" />
          <div class="flex flex-wrap gap-2"><button class="security-button" @click="downloadText(generated.privateKey, generated.algorithm === 'RSA' ? 'id_rsa' : 'id_ed25519')"><Download :size="14" />下载 OpenSSH 私钥</button><button class="security-button" @click="downloadText(generated.pkcs8, 'private-key.pkcs8.pem')">下载 PKCS#8</button><button class="security-button" @click="inspectGenerated">送入指纹核验</button><button class="security-button" @click="generated = null; showPrivate = false">清除密钥</button></div>
        </template>
        <p v-else class="security-note py-12 text-center">生成后可复制公钥，下载 OpenSSH 私钥与 PKCS#8。</p>
      </section>
      <section v-else class="security-card space-y-4">
        <h2 class="text-sm font-semibold">指纹结果</h2>
        <template v-if="fingerprint"><p class="security-note">{{ fingerprint.type }} · {{ fingerprint.bits }} 位</p><div v-for="kind in (['sha256', 'md5'] as const)" :key="kind" class="rounded-lg bg-surface-2 p-3"><p class="break-all font-mono text-xs leading-6">{{ fingerprint[kind] }}</p><button class="security-button mt-2" @click="copy(fingerprint[kind])">复制 {{ kind.toUpperCase() }}</button></div><p v-if="expected.trim()" role="status" class="security-status" :class="matchesSshFingerprint(fingerprint, expected) ? 'security-success' : 'security-error'">{{ matchesSshFingerprint(fingerprint, expected) ? '指纹匹配' : '指纹不匹配，请核对公钥与期望值' }}</p></template>
        <p v-else class="security-note py-12 text-center">输入公钥后计算 SHA-256 / MD5 指纹。</p>
      </section>
    </div>
  </ToolShell>
</template>
