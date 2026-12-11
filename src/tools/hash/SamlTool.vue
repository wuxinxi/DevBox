<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { FileCode2, Copy, Download } from 'lucide-vue-next'
import ToolShell from '@/components/tool-kit/ToolShell.vue'
import { getTool } from '@/core/registry/tools'
import { useCopy } from '@/core/composables/useCopy'
import { decodeSamlPayload, inspectSamlXml, SAML_SAMPLE, SAML_RESPONSE_SAMPLE } from './security/saml'
import { base64, downloadText, utf8 } from './security/bytes'
import { deflateSync } from 'fflate'
import './security/security.css'

const tool = getTool('saml')!
const { copy } = useCopy()
const input = ref(''), error = ref('')
const result = ref<(ReturnType<typeof decodeSamlPayload> & ReturnType<typeof inspectSamlXml>) | null>(null)
watch(input, () => { result.value = null; error.value = '' }, { flush: 'sync' })
const sampleRedirect = computed(() => `https://idp.example.com/sso?SAMLRequest=${encodeURIComponent(base64(deflateSync(utf8.encode(SAML_SAMPLE))))}&RelayState=devbox-test`)
const samplePost = computed(() => `SAMLResponse=${base64(utf8.encode(SAML_RESPONSE_SAMPLE))}&RelayState=devbox-acs`)
function decode() {
  result.value = null; error.value = ''
  try {
    const decoded = decodeSamlPayload(input.value)
    result.value = { ...decoded, ...inspectSamlXml(decoded.xml) }
  } catch (e) { error.value = e instanceof Error ? e.message : '报文解码失败' }
}
function fillSample(kind: 'redirect' | 'post') { input.value = kind === 'redirect' ? sampleRedirect.value : samplePost.value; decode() }
</script>

<template>
  <ToolShell :tool="tool">
    <div class="grid items-start gap-4 lg:grid-cols-2">
      <section class="security-card space-y-4">
        <h2 class="flex items-center gap-2 text-sm font-semibold"><FileCode2 :size="16" />SAML 报文</h2>
        <label class="security-label">SAMLRequest / SAMLResponse<textarea v-model="input" aria-label="SAML 报文" rows="14" class="security-field" spellcheck="false" placeholder="粘贴 Base64、URL 编码后的值、完整 Redirect URL，或原始 SAML XML…" /></label>
        <div class="flex flex-wrap gap-2"><button class="security-button security-primary" :disabled="!input.trim()" @click="decode">解码报文</button><button class="security-button" @click="fillSample('redirect')">Redirect 示例</button><button class="security-button" @click="fillSample('post')">Response 示例</button><button class="security-button" @click="input = ''">清空</button></div>
        <p v-if="error" role="alert" class="security-status security-error">{{ error }}</p>
        <p class="security-note">自动识别 HTTP-POST（Base64）、HTTP-Redirect（URL + Base64 + 原始 Deflate）及 zlib。输出限制为 2 MB，不处理 DTD / 外部实体。</p>
      </section>
      <section class="security-card space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-2"><h2 class="text-sm font-semibold">可读 XML</h2><span class="security-note">{{ result?.encoding || '等待解码' }}</span></div>
        <p class="security-status">仅解码，不验证 XML 签名或 SSO 身份。格式化后的 XML 用于阅读，下载保留原始解码字节对应的文本。</p>
        <textarea :value="result?.formatted ?? ''" aria-label="SAML XML 输出" readonly rows="16" class="security-field" />
        <div class="flex flex-wrap gap-2"><button class="security-button" :disabled="!result" @click="copy(result!.formatted)"><Copy :size="14" />复制可读 XML</button><button class="security-button" :disabled="!result" @click="downloadText(result!.xml, 'saml-message.xml', 'application/xml;charset=utf-8')"><Download :size="14" />下载原始 XML</button></div>
        <dl v-if="result" class="space-y-2 text-xs"><div v-for="[name, value] in result.fields" :key="name" class="grid grid-cols-[7rem_1fr] gap-2 border-b border-line pb-2"><dt class="text-ink-3">{{ name }}</dt><dd class="break-all text-ink">{{ value }}</dd></div><div v-if="result.relayState" class="grid grid-cols-[7rem_1fr] gap-2"><dt class="text-ink-3">RelayState</dt><dd class="break-all">{{ result.relayState }}</dd></div></dl>
        <div v-if="result?.attributes.length" class="space-y-2 pt-1">
          <h3 class="text-xs font-semibold text-ink-2">用户属性声明（AttributeStatement）</h3>
          <dl class="space-y-1.5 rounded-lg border border-line bg-surface-2 p-3 text-xs">
            <div v-for="attr in result.attributes" :key="attr.name" class="grid grid-cols-[8rem_1fr] gap-2 border-b border-line/60 pb-1.5 last:border-b-0 last:pb-0">
              <dt class="break-all font-mono text-ink-3">{{ attr.name }}</dt>
              <dd class="break-all font-mono text-ink">{{ attr.values.join(', ') || '（空）' }}</dd>
            </div>
          </dl>
        </div>
      </section>
    </div>
    <p class="security-note mt-3">报文仅驻留当前页面，不上传、不自动保存。</p>
  </ToolShell>
</template>
