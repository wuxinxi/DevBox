<script setup lang="ts">
import { computed, ref } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import {
  Box,
  LayoutGrid,
  Star,
  Search,
  Sun,
  Moon,
  HardDrive,
  X,
  ChevronDown,
  ChevronsDownUp,
  ChevronsUpDown,
  GripVertical,
  QrCode,
  PanelLeftClose,
} from 'lucide-vue-next'
import { toolsByCategory, getTool } from '@/core/registry/tools'
import type { CategoryId, ToolMeta } from '@/core/registry/types'
import { useFavorites } from '@/core/composables/useFavorites'
import { useTheme } from '@/core/composables/useTheme'
import { usePersisted } from '@/core/composables/usePersisted'
import { useCategoryOrder } from '@/core/composables/useCategoryOrder'

defineProps<{ open: boolean; collapsed?: boolean }>()
const emit = defineEmits<{ close: []; toggleCollapse: []; openPalette: []; openAuthor: [] }>()

const route = useRoute()
const { favorites } = useFavorites()
const { theme, toggle } = useTheme()
const nav = usePersisted('sidebar-nav', { expanded: {} as Record<string, boolean> })
const query = ref('')
const { ordered: orderedCategories, setOrder } = useCategoryOrder()
const dragId = ref<CategoryId | null>(null)
const overId = ref<CategoryId | null>(null)
const overPos = ref<'before' | 'after'>('before')

function resetDrag() {
  dragId.value = null
  overId.value = null
  overPos.value = 'before'
}
function onDragStart(e: DragEvent, id: CategoryId) {
  dragId.value = id
  e.dataTransfer?.setData('text/plain', id)
  if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move'
}
function onDragOver(e: DragEvent, id: CategoryId) {
  if (!dragId.value) return
  e.preventDefault()
  if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'
  const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
  overId.value = id
  overPos.value = e.clientY < rect.top + rect.height / 2 ? 'before' : 'after'
}
function onDrop(e: DragEvent, targetId: CategoryId) {
  e.preventDefault()
  if (!dragId.value || dragId.value === targetId) { resetDrag(); return }
  const ids = orderedCategories.value.map((c) => c.id)
  const from = ids.indexOf(dragId.value)
  const at = ids.indexOf(targetId)
  if (from < 0 || at < 0) { resetDrag(); return }
  ids.splice(from, 1)
  const to = ids.indexOf(targetId) + (overPos.value === 'after' ? 1 : 0)
  ids.splice(to, 0, dragId.value)
  setOrder(ids)
  resetDrag()
}

const activeTool = computed(() => {
  const id = route.params.id
  return typeof id === 'string' ? getTool(id) : undefined
})
const activeCategory = computed(() => activeTool.value?.category)

const filtering = computed(() => query.value.trim().length > 0)
function matches(t: ToolMeta): boolean {
  if (!filtering.value) return true
  const q = query.value.trim().toLowerCase()
  return (
    t.name.toLowerCase().includes(q) ||
    t.id.includes(q) ||
    t.keywords.some((k) => k.toLowerCase().includes(q))
  )
}

const groups = computed(() =>
  orderedCategories.value
    .map((c) => ({ category: c, tools: toolsByCategory(c.id).filter(matches) }))
    .filter((g) => !filtering.value || g.tools.length > 0),
)
const favoriteTools = computed(() =>
  favorites.map((id) => getTool(id)).filter((t): t is ToolMeta => !!t && matches(t)),
)

function isExpanded(id: string): boolean {
  return nav.expanded[id] ?? activeCategory.value === id
}
function groupExpanded(id: string): boolean {
  return filtering.value ? true : isExpanded(id)
}
function toggleGroup(id: string) {
  nav.expanded[id] = !isExpanded(id)
}
const allExpanded = computed(() => orderedCategories.value.every((c) => isExpanded(c.id)))
function setAll(value: boolean) {
  for (const c of orderedCategories.value) nav.expanded[c.id] = value
}

function isActive(id: string) {
  return route.path === `/tool/${id}`
}

function onEnter(el: Element) {
  const node = el as HTMLElement
  node.style.height = '0'
  void node.offsetHeight
  node.style.transition = 'height 280ms cubic-bezier(0.25, 0.8, 0.35, 1)'
  node.style.height = `${node.scrollHeight}px`
}
function onLeave(el: Element) {
  const node = el as HTMLElement
  node.style.height = `${node.scrollHeight}px`
  void node.offsetHeight
  node.style.transition = 'height 240ms cubic-bezier(0.4, 0, 0.6, 1)'
  node.style.height = '0'
}
function onAfter(el: Element) {
  const node = el as HTMLElement
  node.style.height = ''
  node.style.transition = ''
}
</script>

<template>
  <div
    v-if="open"
    class="fixed inset-0 z-30 bg-overlay backdrop-blur-sm lg:hidden"
    @click="emit('close')"
  />
  <aside
    class="fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-line bg-surface transition-transform duration-250"
    :class="[
      open ? 'translate-x-0' : '-translate-x-full',
      collapsed ? 'lg:-translate-x-full' : 'lg:translate-x-0',
    ]"
  >
    <div class="flex items-center gap-2.5 px-5 pb-4 pt-5">
      <RouterLink to="/" class="flex items-center gap-2.5" @click="emit('close')">
        <span class="flex h-8 w-8 items-center justify-center rounded-lg bg-accent-fill text-white shadow-card">
          <Box :size="17" />
        </span>
        <span class="font-display text-lg font-bold tracking-tight">
          Dev<span class="text-accent">Box</span>
        </span>
      </RouterLink>
      <button
        class="ml-auto hidden rounded-md p-1.5 text-ink-3 transition-colors hover:bg-surface-2 hover:text-ink lg:inline-flex"
        title="收起侧边栏 (⌘B)"
        @click="emit('toggleCollapse')"
      >
        <PanelLeftClose :size="16" />
      </button>
      <button class="ml-auto rounded-md p-1.5 text-ink-2 hover:bg-surface-2 lg:hidden" @click="emit('close')">
        <X :size="17" />
      </button>
    </div>

    <div class="px-4 pb-3">
      <div class="relative">
        <Search :size="14" class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-3" />
        <input
          v-model="query"
          class="w-full rounded-lg border border-line bg-surface-2 py-2 pl-9 pr-9 text-[0.8125rem] outline-none transition-colors placeholder:text-ink-3 focus:border-accent/50 focus:bg-surface"
          placeholder="过滤工具…"
        />
        <button
          v-if="query"
          class="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-ink-3 hover:text-ink"
          title="清除过滤"
          @click="query = ''"
        >
          <X :size="13" />
        </button>
        <kbd
          v-else
          class="absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer rounded border border-line-2 bg-surface px-1.5 py-0.5 font-mono text-[0.6875rem] text-ink-3 hover:text-accent-ink"
          title="全局搜索 ⌘K"
          @click="emit('openPalette')"
        >⌘K</kbd>
      </div>
    </div>

    <nav class="min-h-0 flex-1 overflow-y-auto px-3 pb-4">
      <RouterLink
        to="/"
        class="mb-2 flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[0.8438rem] font-medium transition-colors"
        :class="route.path === '/' ? 'bg-accent-soft text-accent-ink' : 'text-ink-2 hover:bg-surface-2 hover:text-ink'"
        @click="emit('close')"
      >
        <LayoutGrid :size="16" />
        工具总览
      </RouterLink>

      <template v-if="favoriteTools.length">
        <p class="mb-1 mt-3 flex items-center gap-2 px-2.5 font-display text-[0.7813rem] font-semibold text-ink-2">
          <Star :size="13" class="text-amber" fill="currentColor" />
          收藏
          <span class="rounded-full bg-surface-2 px-1.5 font-mono text-[0.6875rem] font-normal text-ink-3">{{ favoriteTools.length }}</span>
        </p>
        <div class="ml-[13px] space-y-0.5 border-l border-line pl-2">
          <RouterLink
            v-for="t in favoriteTools"
            :key="`fav-${t.id}`"
            :to="`/tool/${t.id}`"
            class="relative flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[0.8125rem] transition-colors"
            :class="isActive(t.id) ? 'bg-accent-soft font-medium text-accent-ink' : 'text-ink-2 hover:bg-surface-2 hover:text-ink'"
            @click="emit('close')"
          >
            <component :is="t.icon" :size="14" />
            <span class="truncate">{{ t.name }}</span>
          </RouterLink>
        </div>
      </template>

      <div class="mb-1 mt-4 flex items-center justify-between px-2.5">
        <p class="font-display text-[0.7813rem] font-semibold text-ink-2">分类</p>
        <button
          class="rounded-md p-1 text-ink-3 transition-colors hover:bg-surface-2 hover:text-accent-ink"
          :title="allExpanded ? '收起全部' : '展开全部'"
          @click="setAll(!allExpanded)"
        >
          <ChevronsDownUp v-if="allExpanded" :size="14" />
          <ChevronsUpDown v-else :size="14" />
        </button>
      </div>

      <div v-for="g in groups" :key="g.category.id" class="mb-1">
        <button
          draggable="true"
          class="group relative flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-surface-2"
          :class="[
            dragId === g.category.id ? 'opacity-40' : '',
            dragId && overId === g.category.id && dragId !== g.category.id
              ? overPos === 'before'
                ? 'shadow-[inset_0_2px_0_0_var(--accent)]'
                : 'shadow-[inset_0_-2px_0_0_var(--accent)]'
              : '',
          ]"
          :aria-expanded="groupExpanded(g.category.id)"
          :title="'拖拽可调整分类顺序'"
          @click="toggleGroup(g.category.id)"
          @dragstart="onDragStart($event, g.category.id)"
          @dragover="onDragOver($event, g.category.id)"
          @drop="onDrop($event, g.category.id)"
          @dragend="resetDrag"
        >
          <GripVertical
            :size="13"
            class="h-3.5 w-0 shrink-0 cursor-grab text-ink-3 opacity-0 transition-all duration-200 group-hover:w-3.5 group-hover:opacity-100 active:cursor-grabbing"
          />
          <span
            class="flex h-6 w-6 shrink-0 items-center justify-center rounded-md"
            :style="{ background: g.category.soft, color: g.category.color }"
          >
            <component :is="g.category.icon" :size="13" />
          </span>
          <span class="font-display text-[0.8125rem] font-semibold tracking-tight">{{ g.category.name }}</span>
          <span class="rounded-full bg-surface-2 px-1.5 font-mono text-[0.6875rem] text-ink-3">{{ g.tools.length }}</span>
          <ChevronDown
            :size="14"
            class="ml-auto shrink-0 text-ink-3 transition-transform duration-200"
            :class="groupExpanded(g.category.id) ? '' : '-rotate-90'"
          />
        </button>
        <Transition
          @enter="onEnter"
          @after-enter="onAfter"
          @leave="onLeave"
          @after-leave="onAfter"
        >
          <div v-show="groupExpanded(g.category.id)" class="overflow-hidden">
            <div class="ml-[13px] space-y-0.5 border-l border-line pl-2 pt-0.5 pb-1">
              <RouterLink
                v-for="t in g.tools"
                :key="t.id"
                :to="`/tool/${t.id}`"
                class="relative flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[0.8125rem] transition-colors"
                :class="isActive(t.id) ? 'bg-accent-soft font-medium text-accent-ink' : 'text-ink-2 hover:bg-surface-2 hover:text-ink'"
                @click="emit('close')"
              >
                <span
                  v-if="isActive(t.id)"
                  class="absolute -left-[9px] top-1/2 h-4 w-0.5 -translate-y-1/2 rounded-full bg-accent"
                />
                <component :is="t.icon" :size="14" />
                <span class="truncate">{{ t.name }}</span>
              </RouterLink>
            </div>
          </div>
        </Transition>
      </div>

      <p v-if="filtering && !groups.length" class="px-2.5 py-6 text-center text-[0.7813rem] text-ink-3">
        没有匹配「{{ query }}」的工具
      </p>
    </nav>

    <div class="space-y-2.5 border-t border-line px-4 py-3">
      <button
        class="group flex w-full items-center gap-2.5 rounded-xl border border-line bg-surface-2/60 px-3 py-2 text-left transition-all hover:border-accent/40 hover:bg-accent-soft/50"
        title="查看作者与公众号二维码"
        @click="emit('openAuthor')"
      >
        <span class="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent-ink transition-colors group-hover:bg-accent group-hover:text-white">
          <QrCode :size="14" />
        </span>
        <span class="min-w-0 flex-1">
          <span class="block truncate font-display text-[0.7813rem] font-semibold text-ink group-hover:text-accent-ink">
            唐人的 Console
          </span>
          <span class="block font-mono text-[0.6875rem] text-ink-3">关注公众号 · 交流反馈</span>
        </span>
      </button>

      <div class="flex items-center justify-between">
        <span class="flex items-center gap-1.5 font-mono text-[0.6875rem] text-ink-3">
          <HardDrive :size="12" />
          纯本地 · 数据不出浏览器
        </span>
        <button
          class="rounded-lg border border-line bg-surface-2 p-2 text-ink-2 transition-all hover:border-accent/40 hover:text-accent-ink"
          :title="theme === 'dark' ? '切换到亮色' : '切换到暗色'"
          @click="toggle"
        >
          <Sun v-if="theme === 'dark'" :size="15" />
          <Moon v-else :size="15" />
        </button>
      </div>
    </div>
  </aside>
</template>