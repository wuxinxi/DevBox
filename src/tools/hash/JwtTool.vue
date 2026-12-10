<script setup lang="ts">
import { computed } from 'vue'
import { KeyRound, ShieldAlert, ShieldCheck, Clock3 } from 'lucide-vue-next'
import ToolShell from '@/components/tool-kit/ToolShell.vue'
import IOPanel from '@/components/tool-kit/IOPanel.vue'
import CodeEditor from '@/components/tool-kit/CodeEditor.vue'
import { getTool } from '@/core/registry/tools'
import { usePersisted } from '@/core/composables/usePersisted'

const tool = getTool('jwt')!
const SAMPLE =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkRldkJveCIsImlhdCI6MTUxNjIzOTAyMiwiZXhwIjoyMDAwMDAwMDAwfQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c'

const state = usePersisted('tool:jwt', { input: SAMPLE })

function b64urlDecode(seg: string): string {
  const pad = seg.length % 4 === 0 ? '' : '='.repeat(4 - (seg.length % 4))
  const b64 = (seg + pad).replace(/-/g, '+').replace(/_/g, '/')
  const bin = atob(b64)
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0))
  return new TextDecoder().decode(bytes)
}

const parsed = computed(() => {
  const raw = state.input.trim()
  if (!raw) return { ok: false as const, error: '', header: '', payload: '', claims: [] as { k: string; v: string }[], sig: '', alg: '', expiry: null as null | { expired: boolean; text: string } }
  const parts = raw.split('.')
  if (parts.length !== 3) return { ok: false as const, error: 'JWT 应由三段组成（header.payload.signature），当前为 ' + parts.length + ' 段。', header: '', payload: '', claims: [], sig: '', alg: '', expiry: null }
  let headerObj: Record<string, unknown>
  let payloadObj: Record<string, unknown>
  try {
    headerObj = JSON.parse(b64urlDecode(parts[0]))
  } catch {
    return { ok: false as const, error: 'Header 不是合法的 Base64URL JSON。', header: '', payload: '', claims: [], sig: '', alg: '', expiry: null }
  }
  try {
    payloadObj = JSON.parse(b64urlDecode(parts[1]))
  } catch {
    return { ok: false as const, error: 'Payload 不是合法的 Base64URL JSON。', header: '', payload: '', claims: [], sig: '', alg: '', expiry: null }
  }
  const claims = Object.entries(payloadObj).map(([k, v]) => {
    if ((k === 'exp' || k === 'iat' || k === 'nbf') && typeof v === 'number') {
      return { k, v: `${v}  →  ${new Date(v * 1000).toLocaleString()}` }
    }
    return { k, v: typeof v === 'object' ? JSON.stringify(v) : String(v) }
  })
  let expiry: null | { expired: boolean; text: string } = null
  if (typeof payloadObj.exp === 'number') {
    const ms = payloadObj.exp * 1000 - Date.now()
    const expired = ms <= 0
    const abs = Math.abs(ms)
    const d = Math.floor(abs / 86400000)
    const h = Math.floor((abs % 86400000) / 3600000)
    const m = Math.floor((abs % 3600000) / 60000)
    const span = d > 0 ? `${d} 天 ${h} 小时` : h > 0 ? `${h} 小时 ${m} 分` : `${m} 分`
    expiry = { expired, text: expired ? `已过期 ${span}` : `剩余 ${span}` }
  }
  return {
    ok: true as const,
    error: '',
    header: JSON.stringify(headerObj, null, 2),
    payload: JSON.stringify(payloadObj, null, 2),
    claims,
    sig: parts[2],
    alg: String(headerObj.alg ?? '未知'),
    expiry,
  }
})
</script>

<template>
  <ToolShell :tool="tool">
    <div class="mb-4 flex flex-wrap items-center gap-x-5 gap-y-3">
      <span class="inline-flex items-center gap-1.5 rounded-full border border-rose/25 bg-rose-soft px-3 py-1 font-mono text-[0.7188rem] font-medium text-rose">
        <KeyRound :size="13" />
        alg {{ parsed.alg || '—' }}
      </span>
      <Transition name="fade-slide">
        <span
          v-if="parsed.expiry"
          class="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-[0.7188rem] font-medium"
          :class="parsed.expiry.expired ? 'border-danger/30 bg-danger-soft text-danger' : 'border-teal/25 bg-teal-soft text-teal'"
        >
          <ShieldAlert v-if="parsed.expiry.expired" :size="13" />
          <ShieldCheck v-else :size="13" />
          {{ parsed.expiry.text }}
        </span>
      </Transition>
      <span v-if="parsed.ok" class="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface-2 px-3 py-1 font-mono text-[0.7188rem] text-ink-3">
        <Clock3 :size="13" />
        签名 {{ parsed.sig ? parsed.sig.slice(0, 12) + '…' : '（空）' }}
      </span>
    </div>
    <div class="flex flex-col gap-3">
      <IOPanel v-model="state.input" label="JWT Token" placeholder="粘贴 eyJ… 三段式 Token…" :sample="SAMPLE" :error="parsed.error" />
      <div v-if="parsed.ok" class="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <div class="rounded-xl border border-line bg-surface p-3 shadow-card">
          <p class="mb-2 font-mono text-[0.6875rem] uppercase tracking-widest text-rose">Header</p>
          <CodeEditor :model-value="parsed.header" lang="json" readonly />
        </div>
        <div class="rounded-xl border border-line bg-surface p-3 shadow-card">
          <p class="mb-2 font-mono text-[0.6875rem] uppercase tracking-widest text-rose">Payload</p>
          <CodeEditor :model-value="parsed.payload" lang="json" readonly />
        </div>
      </div>
      <div v-if="parsed.ok && parsed.claims.length" class="rounded-xl border border-line bg-surface p-4 shadow-card">
        <p class="mb-3 font-display text-[0.8125rem] font-semibold">声明 Claims</p>
        <div class="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
          <div v-for="c in parsed.claims" :key="c.k" class="flex items-baseline gap-3 border-b border-line/60 pb-1.5">
            <span class="w-16 shrink-0 font-mono text-[0.75rem] font-semibold text-accent-ink">{{ c.k }}</span>
            <span class="break-all font-mono text-[0.75rem] text-ink-2">{{ c.v }}</span>
          </div>
        </div>
      </div>
    </div>
    <p class="mt-3 font-mono text-[0.6875rem] leading-relaxed text-ink-3">
      仅解码不验签：Base64URL 还原 header / payload，exp / iat / nbf 自动转为本地时间并判断过期。签名校验需密钥，请在服务端完成。
    </p>
  </ToolShell>
</template>