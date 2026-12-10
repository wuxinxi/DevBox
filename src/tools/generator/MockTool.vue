<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Dices, RefreshCw, Copy, Check } from 'lucide-vue-next'
import ToolShell from '@/components/tool-kit/ToolShell.vue'
import IOPanel from '@/components/tool-kit/IOPanel.vue'
import SegmentedControl from '@/components/tool-kit/SegmentedControl.vue'
import ToggleSwitch from '@/components/tool-kit/ToggleSwitch.vue'
import { getTool } from '@/core/registry/tools'
import { usePersisted } from '@/core/composables/usePersisted'

const tool = getTool('mock')!

const SURNAMES = '赵钱孙李周吴郑王冯陈褚卫蒋沈韩杨朱秦尤许何吕施张孔曹严华金魏陶姜戚谢邹喻柏水窦章云苏潘葛奚范彭郎鲁韦昌马苗凤花方俞任袁柳唐罗薛雷贺倪汤'
const GIVEN = ['伟', '芳', '娜', '敏', '静', '磊', '军', '洋', '勇', '艳', '杰', '娟', '涛', '明', '超', '霞', '平', '刚', '桂', '华', '晨', '宇', '浩', '子轩', '雨桐', '思远', '若曦', '泽宇', '梦琪', '天翊']
const DOMAINS = ['example.com', 'devbox.io', 'test.dev', 'mail.com.cn', 'demo.org']
const CITIES = ['北京', '上海', '广州', '深圳', '杭州', '成都', '武汉', '南京', '西安', '苏州', '长沙', '重庆']
const DISTRICTS = ['高新区', '浦东新区', '南山区', '天河区', '西湖区', '武侯区', '江汉区', '鼓楼区', '雁塔区', '工业园区']
const ROADS = ['人民路', '中山路', '科技路', '滨江道', '建设大街', '软件园路', '创新大道', '望江路']
const COMPANY_PRE = ['云脉', '星链', '智擎', '码上', '青藤', '极光', '灵犀', '深言', '天工', '启元']
const COMPANY_SUF = ['科技有限公司', '信息技术有限公司', '网络科技股份有限公司', '数据服务有限公司']
const WORDS = ['设计一套本地优先的工具箱', '数据不出浏览器', '键盘快捷键提升效率', '深浅主题自由切换', '注册表驱动的插件架构', '持续集成与构建优化', '高质量的交付与验证', '工具即插即用', '隐私安全是底线', '小而美的日常工具集']

const UINT32_RANGE = 0x100000000 // 2^32

function randInt(max: number): number {
  const m = Math.floor(max)
  if (!Number.isFinite(m) || m <= 1) return 0
  if (m >= UINT32_RANGE) {
    // Combine two 32-bit draws (53-bit safe integer) so large ranges never loop
    const buf = new Uint32Array(2)
    crypto.getRandomValues(buf)
    const hi = buf[0]! & 0x1fffff // 21 bits
    const lo = buf[1]! // 32 bits
    return Math.floor(((hi * UINT32_RANGE + lo) / 9007199254740992) * m)
  }
  const limit = Math.floor(UINT32_RANGE / m) * m
  const buf = new Uint32Array(1)
  let v: number
  do {
    crypto.getRandomValues(buf)
    v = buf[0]!
  } while (v >= limit)
  return v % m
}
function pick(arr: readonly string[]): string {
  return arr[randInt(arr.length)]
}
function pickChar(s: string): string {
  return s[randInt(s.length)]
}

function makeName(): string {
  return pickChar(SURNAMES) + pick(GIVEN) + (randInt(3) === 0 ? pick(GIVEN) : '')
}
function makePhone(): string {
  return '1' + pick(['3', '5', '7', '8', '9']) + String(randInt(1000000000)).padStart(9, '0')
}
function makeEmail(): string {
  const letters = 'abcdefghijklmnopqrstuvwxyz'
  let id = ''
  const n = 3 + randInt(6)
  for (let i = 0; i < n; i++) id += letters[randInt(26)]
  return `${id}${randInt(999)}@${pick(DOMAINS)}`
}
function makeCompany(): string {
  return pick(COMPANY_PRE) + pick(['', '云']) + pick(COMPANY_SUF)
}
function makeAddress(): string {
  return pick(CITIES) + '市' + pick(DISTRICTS) + pick(ROADS) + (randInt(300) + 1) + '号' + (randInt(2) ? pick(['A 座', 'B 座', '大厦', '创意园']) : '')
}
function makeIpv4(): string {
  return `${randInt(223) + 1}.${randInt(256)}.${randInt(256)}.${randInt(254) + 1}`
}
function makeUuid(): string {
  const b = new Uint8Array(16)
  crypto.getRandomValues(b)
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}
function makeTime(): string {
  const offsetMs = randInt(90 * 86400) * 1000 + randInt(1000)
  return new Date(Date.now() - offsetMs).toISOString()
}
function makeSentence(): string {
  const n = 2 + randInt(3)
  const pool = [...WORDS]
  const parts: string[] = []
  for (let i = 0; i < n && pool.length; i++) {
    const idx = randInt(pool.length)
    parts.push(pool.splice(idx, 1)[0]!)
  }
  return parts.join('，') + '。'
}

const FIELDS = [
  { id: 'name', key: 'name', label: '姓名', make: makeName },
  { id: 'phone', key: 'phone', label: '手机号', make: makePhone },
  { id: 'email', key: 'email', label: '邮箱', make: makeEmail },
  { id: 'company', key: 'company', label: '公司', make: makeCompany },
  { id: 'address', key: 'address', label: '地址', make: makeAddress },
  { id: 'ip', key: 'ip', label: 'IPv4', make: makeIpv4 },
  { id: 'uuid', key: 'uuid', label: 'UUID', make: makeUuid },
  { id: 'time', key: 'timestamp', label: '时间戳', make: makeTime },
  { id: 'sentence', key: 'sentence', label: '一句话', make: makeSentence },
] as const
type FieldId = (typeof FIELDS)[number]['id']

const state = usePersisted('tool:mock', {
  fields: { name: true, phone: true, email: true, company: false, address: false, ip: false, uuid: false, time: false, sentence: false } as Record<FieldId, boolean>,
  count: 5,
  format: 'json' as 'json' | 'csv' | 'lines',
  zhKeys: false,
})

const rows = ref<Record<string, string>[]>([])
const copied = ref(false)

function generate() {
  const active = FIELDS.filter((f) => state.fields[f.id])
  if (!active.length) { rows.value = []; return }
  const n = Math.min(100, Math.max(1, Number(state.count) || 1))
  rows.value = Array.from({ length: n }, () => {
    const row: Record<string, string> = {}
    for (const f of active) row[state.zhKeys ? f.label : f.key] = f.make()
    return row
  })
}
watch(() => [state.count, state.zhKeys, { ...state.fields }] as const, generate, { immediate: true })

const output = computed(() => {
  if (!rows.value.length) return ''
  if (state.format === 'json') return JSON.stringify(rows.value, null, 2)
  if (state.format === 'csv') {
    const keys = Object.keys(rows.value[0])
    const escCell = (v: string) => (/[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v)
    return [keys.join(','), ...rows.value.map((r) => keys.map((k) => escCell(r[k])).join(','))].join('\n')
  }
  return rows.value.map((r) => Object.values(r).join('  ')).join('\n')
})

const outputLang = computed(() => (state.format === 'json' ? 'json' : 'text'))

async function copyOut() {
  try {
    await navigator.clipboard.writeText(output.value)
    copied.value = true
    setTimeout(() => (copied.value = false), 1200)
  } catch {
    copied.value = false
  }
}
</script>

<template>
  <ToolShell :tool="tool">
    <div class="mb-4 flex flex-wrap items-center gap-x-5 gap-y-3">
      <div class="flex flex-wrap items-center gap-1.5">
        <button
          v-for="f in FIELDS"
          :key="f.id"
          class="rounded-lg border px-3 py-1.5 text-[0.7813rem] font-medium transition-all"
          :class="state.fields[f.id]
            ? 'border-amber/45 bg-amber-soft text-amber'
            : 'border-line bg-surface text-ink-2 hover:border-line-2 hover:text-ink'"
          @click="state.fields[f.id] = !state.fields[f.id]"
        >
          {{ f.label }}
        </button>
      </div>
      <label class="flex items-center gap-2 text-[0.8125rem] text-ink-2">
        条数
        <input v-model.number="state.count" type="number" min="1" max="100" class="w-16 rounded-lg border border-line bg-surface px-2 py-1.5 font-mono text-[0.7813rem] outline-none focus:border-amber/50" />
      </label>
      <button
        class="inline-flex items-center gap-1.5 rounded-lg bg-accent-fill px-3.5 py-1.5 text-[0.7813rem] font-semibold text-white shadow-card transition-all hover:brightness-110 active:scale-95"
        @click="generate"
      >
        <RefreshCw :size="14" />
        换一批
      </button>
    </div>
    <div class="mb-3 flex flex-wrap items-center gap-x-5 gap-y-3">
      <SegmentedControl
        v-model="state.format"
        :options="[
          { value: 'json', label: 'JSON' },
          { value: 'csv', label: 'CSV' },
          { value: 'lines', label: '纯文本' },
        ]"
      />
      <ToggleSwitch v-if="state.format !== 'lines'" v-model="state.zhKeys" label="中文键名" />
      <span class="inline-flex items-center gap-1.5 rounded-full border border-amber/25 bg-amber-soft px-3 py-1 font-mono text-[0.7188rem] font-medium text-amber">
        <Dices :size="13" />
        {{ rows.length }} 条 · {{ FIELDS.filter((f) => state.fields[f.id]).length }} 个字段
      </span>
      <button
        class="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 text-[0.7813rem] font-medium text-ink-2 transition-all hover:border-amber/40 hover:text-amber disabled:opacity-40"
        :disabled="!output"
        @click="copyOut"
      >
        <Check v-if="copied" :size="14" class="text-teal" />
        <Copy v-else :size="14" />
        复制
      </button>
    </div>
    <IOPanel
      :model-value="output"
      :lang="outputLang"
      label="生成结果"
      line-numbers
      readonly
      accent
      tall
      :placeholder="rows.length ? '' : '请至少选择一个字段…'"
    />
    <p class="mt-3 font-mono text-[0.6875rem] leading-relaxed text-ink-3">
      全部数据为随机拼装的占位内容（crypto.getRandomValues 无偏采样），不含任何真实个人信息；CSV 输出自动转义逗号与引号，可直接落盘导入。
    </p>
  </ToolShell>
</template>