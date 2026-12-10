<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ChevronDown, ChevronRight, Copy } from 'lucide-vue-next'
import { bytesToHex, type Asn1Node } from './asn1'
import { useToast } from '@/core/composables/useToast'

const props = withDefaults(
  defineProps<{
    node: Asn1Node
    depth?: number
    expandSignal?: number
    collapseSignal?: number
  }>(),
  {
    depth: 0,
    expandSignal: 0,
    collapseSignal: 0,
  },
)

const { toast } = useToast()
const hasChildren = computed(() => Boolean((props.node.children && props.node.children.length > 0) || props.node.encapsulated))
const open = ref(props.depth < 2)

watch(
  () => props.expandSignal,
  (v) => {
    if (v > 0) open.value = true
  },
)

watch(
  () => props.collapseSignal,
  (v) => {
    if (v > 0) open.value = props.depth === 0
  },
)

const tagColorClass = computed(() => {
  if (props.node.tagClass === 'context') return 'border-amber/30 bg-amber-soft text-amber'
  if (props.node.constructed) return 'border-blue/25 bg-blue-soft text-blue'
  if (props.node.oid) return 'border-violet/25 bg-violet-soft text-violet'
  if (props.node.tagNumber === 0x17 || props.node.tagNumber === 0x18) return 'border-teal/25 bg-teal-soft text-teal'
  return 'border-line bg-surface-2 text-ink-2'
})

function copyNodeValue() {
  const text = props.node.oid ?? props.node.decoded ?? bytesToHex(props.node.valueBytes)
  navigator.clipboard?.writeText(text)
  toast('已复制节点内容')
}
</script>

<template>
  <div class="select-text">
    <div
      class="group flex items-center gap-2 rounded-md px-2 py-1 text-[0.75rem] transition-colors hover:bg-surface-2/80"
      :style="{ paddingLeft: `${depth * 16 + 8}px` }"
    >
      <button
        v-if="hasChildren"
        type="button"
        class="flex h-4 w-4 shrink-0 items-center justify-center rounded text-ink-3 hover:bg-surface-2 hover:text-ink"
        @click="open = !open"
      >
        <ChevronDown v-if="open" :size="13" />
        <ChevronRight v-else :size="13" />
      </button>
      <span v-else class="inline-block h-4 w-4 shrink-0" />

      <span class="shrink-0 rounded border px-1.5 py-0.5 font-mono text-[0.6875rem] font-medium" :class="tagColorClass">
        {{ node.tagName }}
      </span>

      <span class="shrink-0 font-mono text-[0.6875rem] text-ink-3">
        @{{ node.offset }} ({{ node.contentLength }}B)
      </span>

      <span
        v-if="node.decoded"
        class="min-w-0 flex-1 truncate font-mono text-[0.7188rem] text-ink-2"
        :title="node.decoded"
      >
        {{ node.decoded }}
      </span>
      <span v-else-if="node.children" class="font-mono text-[0.6875rem] text-ink-3">
        {{ node.children.length }} 项
      </span>

      <button
        type="button"
        class="ml-auto shrink-0 rounded p-1 text-ink-3 opacity-0 transition-opacity hover:bg-surface hover:text-ink group-hover:opacity-100"
        title="复制值"
        @click.stop="copyNodeValue"
      >
        <Copy :size="12" />
      </button>
    </div>

    <div v-if="hasChildren && open">
      <Asn1TreeNode
        v-for="(child, idx) in node.children ?? []"
        :key="`${child.offset}-${idx}`"
        :node="child"
        :depth="depth + 1"
        :expand-signal="expandSignal"
        :collapse-signal="collapseSignal"
      />
      <div v-if="node.encapsulated" class="border-l border-dashed border-line/80" :style="{ marginLeft: `${(depth + 1) * 16 + 14}px` }">
        <div class="px-2 py-0.5 font-mono text-[0.6875rem] text-ink-3">↳ 内嵌 ASN.1 结构</div>
        <Asn1TreeNode
          :node="node.encapsulated"
          :depth="0"
          :expand-signal="expandSignal"
          :collapse-signal="collapseSignal"
        />
      </div>
    </div>
  </div>
</template>
