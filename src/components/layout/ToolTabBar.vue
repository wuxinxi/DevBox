<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { X, XCircle } from 'lucide-vue-next'
import { getCategory } from '@/core/registry/categories'
import { useToolTabs } from '@/core/composables/useToolTabs'

const route = useRoute()
const router = useRouter()
const { openTools, closeTab, closeOtherTabs, closeAllTabs } = useToolTabs()

const scrollerRef = ref<HTMLElement | null>(null)

const activeToolId = computed(() => {
  const id = route.params.id
  return typeof id === 'string' ? id : ''
})

// Keep active tab scrolled into view when navigating via sidebar or ⌘K
watch(activeToolId, async (id) => {
  if (!id) return
  await nextTick()
  const el = scrollerRef.value?.querySelector<HTMLElement>(`[data-tab-id="${id}"]`)
  el?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' })
})

function onSelect(id: string) {
  if (activeToolId.value === id) return
  void router.push(`/tool/${id}`)
}

function onClose(id: string) {
  const nextId = closeTab(id, activeToolId.value)
  if (activeToolId.value === id) {
    void router.push(nextId ? `/tool/${nextId}` : '/')
  }
}

function onCloseOthers() {
  if (!activeToolId.value) return
  closeOtherTabs(activeToolId.value)
}

function onCloseAll() {
  closeAllTabs()
  if (activeToolId.value) void router.push('/')
}
</script>

<template>
  <div
    v-if="openTools.length > 0"
    class="sticky top-14 z-15 flex h-9.5 items-center gap-1.5 border-b border-line bg-bg/85 px-3 backdrop-blur-md sm:px-5"
  >
    <div
      ref="scrollerRef"
      class="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      <div
        v-for="t in openTools"
        :key="t.id"
        :data-tab-id="t.id"
        role="tab"
        :aria-selected="activeToolId === t.id"
        class="group flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[0.75rem] transition-all"
        :class="
          activeToolId === t.id
            ? 'border-accent/35 bg-surface font-medium text-ink shadow-xs'
            : 'border-transparent bg-transparent text-ink-2 hover:border-line hover:bg-surface/70 hover:text-ink'
        "
        @click="onSelect(t.id)"
        @auxclick.middle.prevent="onClose(t.id)"
      >
        <component
          :is="t.icon"
          :size="13"
          class="shrink-0"
          :style="{ color: activeToolId === t.id ? getCategory(t.category).color : undefined }"
        />
        <span class="max-w-[140px] truncate">{{ t.name }}</span>
        <button
          type="button"
          class="ml-0.5 rounded p-0.5 text-ink-3 transition-opacity hover:bg-surface-2 hover:text-ink"
          :class="activeToolId === t.id ? 'opacity-75 hover:opacity-100' : 'opacity-0 group-hover:opacity-80'"
          title="关闭标签（支持中键）"
          @click.stop="onClose(t.id)"
        >
          <X :size="11" />
        </button>
      </div>
    </div>

    <!-- Right-side compact tab actions -->
    <div class="flex shrink-0 items-center gap-1 border-l border-line/80 pl-2">
      <button
        v-if="openTools.length > 1 && activeToolId"
        type="button"
        class="rounded px-1.5 py-0.5 font-mono text-[0.6875rem] text-ink-3 transition-colors hover:bg-surface-2 hover:text-ink"
        title="仅保留当前标签"
        @click="onCloseOthers"
      >
        关闭其他
      </button>
      <button
        type="button"
        class="rounded p-1 text-ink-3 transition-colors hover:bg-surface-2 hover:text-danger"
        title="关闭全部标签"
        @click="onCloseAll"
      >
        <XCircle :size="13" />
      </button>
    </div>
  </div>
</template>
