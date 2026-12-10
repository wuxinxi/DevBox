<script setup lang="ts">
import { computed } from 'vue'
import { Download } from 'lucide-vue-next'
import ToolShell from '@/components/tool-kit/ToolShell.vue'
import IOPanel from '@/components/tool-kit/IOPanel.vue'
import SegmentedControl from '@/components/tool-kit/SegmentedControl.vue'
import ToggleSwitch from '@/components/tool-kit/ToggleSwitch.vue'
import { getTool } from '@/core/registry/tools'
import { usePersisted } from '@/core/composables/usePersisted'
import { LANGUAGES, inferModel, generate, type LangId, type GenOptions } from './typegen'

const tool = getTool('json-types')!
const SAMPLE = `{
  "id": 1,
  "userName": "sensiwu",
  "isActive": true,
  "address": { "city": "Shanghai", "zip": "200000" },
  "roles": ["admin", "editor"],
  "orders": [
    { "sku": "A1", "qty": 2, "price": 9.9 },
    { "sku": "B2", "qty": 1, "price": 19.9, "note": "gift" }
  ]
}`

const LANG_NOTES: Record<LangId, string> = {
  ts: 'interface / type 两种风格；非法标识符键名自动加引号。',
  java: 'POJO + getter/setter；可选 Lombok @Data；键名映射用 Jackson @JsonProperty。',
  go: 'struct + json tag；可选字段为指针并带 omitempty。',
  python: 'dataclass 或 TypedDict；可选字段 Optional / NotRequired；可转 snake_case。',
  csharp: '属性 { get; set; }；键名映射用 System.Text.Json JsonPropertyName；可选为可空类型。',
  rust: 'serde Serialize/Deserialize；snake_case + serde(rename)；可选为 Option 并跳过序列化。',
  kotlin: 'kotlinx.serialization data class；@SerialName 映射键名；可选为可空并默认 null。',
  swift: 'Codable struct；CodingKeys 映射键名；可选为 Optional；混合类型用内置 JSONValue。',
}

const state = usePersisted('tool:json-types', {
  lang: 'ts' as LangId,
  rootName: 'Root',
  tsStyle: 'interface' as GenOptions['tsStyle'],
  tsReadonly: false,
  javaLombok: false,
  pyStyle: 'dataclass' as GenOptions['pyStyle'],
  pySnake: false,
  optionalAll: false,
  input: SAMPLE,
})

const langMeta = computed(() => LANGUAGES.find((l) => l.id === state.lang)!)

const generated = computed<{ text: string; error: string; count: number }>(() => {
  if (!state.input.trim()) return { text: '', error: '', count: 0 }
  let root: unknown
  try {
    root = JSON.parse(state.input)
  } catch (e) {
    return { text: '', error: e instanceof Error ? e.message : String(e), count: 0 }
  }
  const model = inferModel(root, state.rootName || 'Root', state.optionalAll)
  const text = generate(model, state.lang, {
    tsStyle: state.tsStyle,
    tsReadonly: state.tsReadonly,
    javaLombok: state.javaLombok,
    pyStyle: state.pyStyle,
    pySnake: state.pySnake,
  })
  return { text, error: '', count: model.objects.length }
})

function download() {
  if (!generated.value.text) return
  const blob = new Blob([generated.value.text], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${state.rootName || 'Root'}.${langMeta.value.ext}`
  a.click()
  URL.revokeObjectURL(url)
}
</script>

<template>
  <ToolShell :tool="tool">
    <div class="mb-3 flex flex-wrap items-center gap-1.5">
      <button
        v-for="l in LANGUAGES"
        :key="l.id"
        class="rounded-lg border px-3 py-1.5 font-mono text-[0.7813rem] font-medium transition-all"
        :class="state.lang === l.id
          ? 'border-accent/45 bg-accent-soft text-accent-ink shadow-card'
          : 'border-line bg-surface text-ink-2 hover:border-line-2 hover:text-ink'"
        @click="state.lang = l.id"
      >
        {{ l.label }}
      </button>
    </div>
    <div class="mb-4 flex flex-wrap items-center gap-x-5 gap-y-3">
      <label class="flex items-center gap-2 text-[0.8125rem] text-ink-2">
        根类型名
        <input
          v-model="state.rootName"
          class="w-32 rounded-lg border border-line bg-surface px-3 py-1.5 font-mono text-[0.8125rem] outline-none transition-colors focus:border-accent/50"
          placeholder="Root"
        />
      </label>
      <SegmentedControl
        v-if="state.lang === 'ts'"
        v-model="state.tsStyle"
        :options="[
          { value: 'interface', label: 'interface' },
          { value: 'type', label: 'type' },
        ]"
      />
      <ToggleSwitch v-if="state.lang === 'ts'" v-model="state.tsReadonly" label="只读 readonly" />
      <ToggleSwitch v-if="state.lang === 'java'" v-model="state.javaLombok" label="Lombok @Data" />
      <SegmentedControl
        v-if="state.lang === 'python'"
        v-model="state.pyStyle"
        :options="[
          { value: 'dataclass', label: 'dataclass' },
          { value: 'typeddict', label: 'TypedDict' },
        ]"
      />
      <ToggleSwitch v-if="state.lang === 'python'" v-model="state.pySnake" label="snake_case 字段" />
      <ToggleSwitch v-model="state.optionalAll" label="全部可选" />
      <button
        class="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 text-[0.7813rem] font-medium text-ink-2 transition-all hover:border-accent/40 hover:text-accent-ink disabled:opacity-40"
        :disabled="!generated.text"
        @click="download"
      >
        <Download :size="14" />
        下载 .{{ langMeta.ext }}
      </button>
      <Transition name="fade-slide">
        <span
          v-if="generated.count > 0"
          class="inline-flex items-center gap-1.5 rounded-full border border-violet/25 bg-violet-soft px-3 py-1 font-mono text-[0.7188rem] font-medium text-violet"
        >
          生成 {{ generated.count }} 个类型
        </span>
      </Transition>
    </div>
    <div class="flex flex-col gap-3 lg:flex-row lg:items-stretch">
      <div class="min-w-0 flex-1">
        <IOPanel
          v-model="state.input"
          label="输入 JSON"
          lang="json"
          lint
          line-numbers
          tall
          placeholder="粘贴 JSON，自动生成目标语言类型…"
          :sample="SAMPLE"
          :error="generated.error"
        />
      </div>
      <div class="min-w-0 flex-1">
        <IOPanel
          :model-value="generated.text"
          :label="`${langMeta.label} 类型`"
          :lang="state.lang === 'ts' ? 'ts' : 'text'"
          line-numbers
          readonly
          accent
          tall
          placeholder="类型声明实时生成…"
        />
      </div>
    </div>
    <p class="mt-3 font-mono text-[0.6875rem] leading-relaxed text-ink-3">
      嵌套对象递归生成独立类型；对象数组合并字段，缺失字段自动标记可选；整数与浮点分别映射。{{ LANG_NOTES[state.lang] }}
    </p>
  </ToolShell>
</template>