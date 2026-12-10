<script setup lang="ts">
import { computed, defineAsyncComponent, defineComponent, h, watch, type Component } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { getTool } from '@/core/registry/tools'
import { useRecents } from '@/core/composables/useRecents'
import { useToolTabs } from '@/core/composables/useToolTabs'

defineOptions({ name: 'ToolView' })

const route = useRoute()
const router = useRouter()
const { recordVisit } = useRecents()
const { openTab, getTabKey } = useToolTabs()

const LoadingSkeleton = defineComponent({
  render() {
    return h('div', { class: 'space-y-4 animate-pulse' }, [
      h('div', { class: 'flex items-center gap-4' }, [
        h('div', { class: 'h-12 w-12 rounded-xl bg-surface-2' }),
        h('div', { class: 'space-y-2 flex-1' }, [
          h('div', { class: 'h-5 w-40 rounded-md bg-surface-2' }),
          h('div', { class: 'h-3.5 w-72 max-w-full rounded-md bg-surface-2' }),
        ]),
      ]),
      h('div', { class: 'h-96 rounded-xl border border-line bg-surface' }),
    ])
  },
})

const ErrorFallback = defineComponent({
  render() {
    return h(
      'div',
      { class: 'rounded-xl border border-danger/30 bg-danger-soft px-6 py-10 text-center' },
      [
        h('p', { class: 'text-[0.875rem] font-medium text-danger' }, '工具模块加载失败'),
        h('p', { class: 'mt-1.5 text-[0.7813rem] text-ink-2' }, '请检查网络连接或刷新页面重试'),
        h(
          'button',
          {
            class:
              'mt-4 rounded-lg border border-line bg-surface px-4 py-1.5 text-[0.7813rem] font-medium text-ink transition-colors hover:border-accent/40 hover:text-accent-ink',
            onClick: () => window.location.reload(),
          },
          '重新加载',
        ),
      ],
    )
  },
})

const asyncCache = new Map<string, Component>()

function getAsyncTool(id: string): Component | null {
  const cached = asyncCache.get(id)
  if (cached) return cached
  const meta = getTool(id)
  if (!meta) return null
  const comp = defineAsyncComponent({
    loader: meta.component,
    loadingComponent: LoadingSkeleton,
    errorComponent: ErrorFallback,
    delay: 120,
    timeout: 15000,
  })
  asyncCache.set(id, comp)
  return comp
}

const tool = computed(() => {
  const id = route.params.id
  return typeof id === 'string' ? getTool(id) : undefined
})

const ToolComponent = computed(() => (tool.value ? getAsyncTool(tool.value.id) : null))

watch(
  tool,
  (t) => {
    if (!t) {
      if (route.name === 'tool') router.replace('/')
      return
    }
    recordVisit(t.id)
    openTab(t.id)
    document.title = `${t.name} · DevBox`
  },
  { immediate: true },
)
</script>

<template>
  <div class="mx-auto max-w-7xl">
    <KeepAlive :max="6">
      <component :is="ToolComponent" v-if="ToolComponent && tool" :key="getTabKey(tool.id)" />
    </KeepAlive>
  </div>
</template>
