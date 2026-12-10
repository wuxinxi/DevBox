<script setup lang="ts">
import { computed } from 'vue'
import { useRoute, useRouter, RouterLink } from 'vue-router'
import {
  Menu,
  Search,
  ChevronRight,
  Sun,
  Moon,
  Settings,
  PanelLeftOpen,
  PanelLeftClose,
  ArrowLeft,
  ArrowRight,
} from 'lucide-vue-next'
import { getTool } from '@/core/registry/tools'
import { getCategory } from '@/core/registry/categories'
import { useTheme } from '@/core/composables/useTheme'
import { useToolTabs } from '@/core/composables/useToolTabs'

defineProps<{ sidebarCollapsed?: boolean }>()
const emit = defineEmits<{ openSidebar: []; toggleSidebar: []; openPalette: []; openSettings: [] }>()

const route = useRoute()
const router = useRouter()
const { theme, toggle } = useTheme()
const { canGoBack, canGoForward, stepHistory } = useToolTabs()

function go(delta: -1 | 1) {
  const target = stepHistory(delta)
  if (target) void router.push(target)
}

const current = computed(() => {
  const id = route.params.id
  return typeof id === 'string' ? getTool(id) : undefined
})
</script>

<template>
  <header class="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-line bg-bg/80 px-4 backdrop-blur-md sm:px-6">
    <button class="rounded-md p-1.5 text-ink-2 hover:bg-surface-2 lg:hidden" @click="emit('openSidebar')">
      <Menu :size="18" />
    </button>
    <button
      class="hidden rounded-lg border border-line bg-surface p-1.5 text-ink-2 transition-colors hover:border-accent/40 hover:text-accent-ink lg:inline-flex"
      :title="sidebarCollapsed ? '展开侧边栏 (⌘B)' : '收起侧边栏 (⌘B)'"
      @click="emit('toggleSidebar')"
    >
      <PanelLeftOpen v-if="sidebarCollapsed" :size="15" />
      <PanelLeftClose v-else :size="15" />
    </button>

    <div class="inline-flex items-center rounded-lg border border-line bg-surface p-0.5">
      <button
        type="button"
        :disabled="!canGoBack"
        class="rounded-md p-1 text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink disabled:cursor-not-allowed disabled:opacity-30"
        title="后退到上一个页面"
        @click="go(-1)"
      >
        <ArrowLeft :size="14" />
      </button>
      <button
        type="button"
        :disabled="!canGoForward"
        class="rounded-md p-1 text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink disabled:cursor-not-allowed disabled:opacity-30"
        title="前进到下一个页面"
        @click="go(1)"
      >
        <ArrowRight :size="14" />
      </button>
    </div>

    <nav class="flex min-w-0 items-center gap-1.5 text-[0.8125rem]">
      <RouterLink to="/" class="shrink-0 text-ink-3 transition-colors hover:text-accent-ink">工具总览</RouterLink>
      <template v-if="current">
        <ChevronRight :size="13" class="shrink-0 text-ink-3" />
        <span class="hidden shrink-0 text-ink-3 sm:inline">{{ getCategory(current.category).name }}</span>
        <ChevronRight :size="13" class="hidden shrink-0 text-ink-3 sm:inline" />
        <span class="truncate font-medium">{{ current.name }}</span>
      </template>
    </nav>

    <div class="ml-auto flex items-center gap-1.5">
      <button
        class="flex items-center gap-2 rounded-lg border border-line bg-surface px-3 py-1.5 text-[0.7813rem] text-ink-3 transition-colors hover:border-accent/40 hover:text-ink-2"
        @click="emit('openPalette')"
      >
        <Search :size="13" />
        <span class="hidden sm:inline">搜索工具</span>
        <kbd class="hidden rounded border border-line-2 bg-surface-2 px-1.5 font-mono text-[0.6875rem] sm:inline">⌘K</kbd>
      </button>
      <button
        class="rounded-lg border border-line bg-surface p-2 text-ink-2 transition-colors hover:border-accent/40 hover:text-accent-ink"
        :title="theme === 'dark' ? '切换到亮色' : '切换到暗色'"
        @click="toggle"
      >
        <Sun v-if="theme === 'dark'" :size="15" />
        <Moon v-else :size="15" />
      </button>
      <button
        class="rounded-lg border border-line bg-surface p-2 text-ink-2 transition-colors hover:border-accent/40 hover:text-accent-ink"
        title="全局外观与字体设置 (⌘,)"
        @click="emit('openSettings')"
      >
        <Settings :size="15" />
      </button>
    </div>
  </header>
</template>