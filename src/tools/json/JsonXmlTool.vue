<script setup lang="ts">
import { computed } from 'vue'
import ToolShell from '@/components/tool-kit/ToolShell.vue'
import IOPanel from '@/components/tool-kit/IOPanel.vue'
import SegmentedControl from '@/components/tool-kit/SegmentedControl.vue'
import SwapButton from '@/components/tool-kit/SwapButton.vue'
import ToggleSwitch from '@/components/tool-kit/ToggleSwitch.vue'
import { jsonToXml, xmlToJson } from '@/core/convert/xml'
import { getTool } from '@/core/registry/tools'
import { usePersisted } from '@/core/composables/usePersisted'

const SAMPLE_JSON = `{
  "user": {
    "@id": "42",
    "name": "唐仁",
    "roles": ["admin", "dev"],
    "profile": { "city": "上海", "vip": true },
    "remark": null
  }
}`

const SAMPLE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<library>
  <book id="1" lang="zh">
    <title>三体</title>
    <author>刘慈欣</author>
    <tags>
      <tag>科幻</tag>
      <tag>小说</tag>
    </tags>
  </book>
  <book id="2" available="false">
    <title>The Pragmatic Programmer</title>
  </book>
</library>`

const tool = getTool('json-xml')!

const state = usePersisted('tool:json-xml', {
  mode: 'json2xml',
  input: SAMPLE_JSON,
  rootName: 'root',
  itemName: 'item',
  attrPrefix: '@',
  decl: false,
})

const result = computed<{ text: string; error: string }>(() => {
  if (!state.input.trim()) return { text: '', error: '' }
  try {
    if (state.mode === 'json2xml') {
      return { text: jsonToXml(JSON.parse(state.input), { rootName: state.rootName, itemName: state.itemName, attrPrefix: state.attrPrefix, decl: state.decl }), error: '' }
    }
    return { text: JSON.stringify(xmlToJson(state.input, { attrPrefix: state.attrPrefix }), null, 2), error: '' }
  } catch (e) {
    const msg = (e as Error).message
    return { text: '', error: state.mode === 'json2xml' && !msg.startsWith('第') ? `JSON 无效 — ${msg}` : `XML ${msg}` }
  }
})

function swap() {
  if (!result.value.text) return
  state.input = result.value.text
  state.mode = state.mode === 'json2xml' ? 'xml2json' : 'json2xml'
}
</script>

<template>
  <ToolShell :tool="tool">
    <div class="mb-4 flex flex-wrap items-center gap-x-5 gap-y-3">
      <SegmentedControl
        v-model="state.mode"
        :options="[
          { value: 'json2xml', label: 'JSON → XML' },
          { value: 'xml2json', label: 'XML → JSON' },
        ]"
      />
      <template v-if="state.mode === 'json2xml'">
        <label class="flex items-center gap-1.5 text-[0.7813rem] text-ink-2">
          根元素
          <input v-model="state.rootName" class="w-24 rounded-lg border border-line bg-surface px-2.5 py-1.5 font-mono text-[0.7813rem] outline-none focus:border-accent/50" />
        </label>
        <label class="flex items-center gap-1.5 text-[0.7813rem] text-ink-2">
          数组项名
          <input v-model="state.itemName" class="w-24 rounded-lg border border-line bg-surface px-2.5 py-1.5 font-mono text-[0.7813rem] outline-none focus:border-accent/50" />
        </label>
        <ToggleSwitch v-model="state.decl" label="XML 声明头" />
      </template>
      <label class="flex items-center gap-1.5 text-[0.7813rem] text-ink-2">
        属性前缀
        <input v-model="state.attrPrefix" class="w-16 rounded-lg border border-line bg-surface px-2.5 py-1.5 font-mono text-[0.7813rem] outline-none focus:border-accent/50" />
      </label>
    </div>
    <div class="flex flex-col gap-3 lg:flex-row lg:items-stretch">
      <div class="min-w-0 flex-1">
        <IOPanel
          v-model="state.input"
          label="输入"
          :lang="state.mode === 'xml2json' ? 'text' : 'json'"
          :placeholder="state.mode === 'json2xml' ? '粘贴 JSON…' : '粘贴 XML…'"
          :sample="state.mode === 'json2xml' ? SAMPLE_JSON : SAMPLE_XML"
        />
      </div>
      <SwapButton @swap="swap" />
      <div class="min-w-0 flex-1">
        <IOPanel
          :model-value="result.text"
          :label="state.mode === 'json2xml' ? 'XML 输出' : 'JSON 输出'"
          :lang="state.mode === 'xml2json' ? 'json' : 'text'"
          readonly
          accent
          :error="result.error"
          placeholder="结果实时生成…"
        />
      </div>
    </div>
    <p class="mt-3 font-mono text-[0.6875rem] leading-relaxed text-ink-3">
      属性以「{{ state.attrPrefix }}」为前缀；数组展开为同名兄弟元素，混排文本归入 {{ '#text' }}；非法标签字符自动替换为 _。
    </p>
  </ToolShell>
</template>
