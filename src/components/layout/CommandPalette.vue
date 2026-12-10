<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { Search, CornerDownLeft, Star, History } from 'lucide-vue-next'
import { searchTools, tools } from '@/core/registry/tools'
import { getCategory } from '@/core/registry/categories'
import { useFavorites } from '@/core/composables/useFavorites'
import { useRecents } from '@/core/composables/useRecents'

const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{ close: [] }>()

const router = useRouter()
const { favorites, isFavorite } = useFavorites()
const { recents } = useRecents()

const query = ref('')
const cursor = ref(0)
const inputEl = ref<HTMLInputElement>()
const listEl = ref<HTMLElement>()

const recentRank = computed(() => new Map(recents.map((id, i) => [id, i])))
const favSet = computed(() => new Set(favorites))

const results = computed(() => {
  const q = query.value.trim()
  if (!q) {
    // Prioritize recents & favorites when palette opens empty
    const ranked = [...tools].sort((a, b) => {
      const aRec = recentRank.value.has(a.id) ? 100 - recentRank.value.get(a.id)! : 0
      const bRec = recentRank.value.has(b.id) ? 100 - recentRank.value.get(b.id)! : 0
      const aFav = favSet.value.has(a.id) ? 50 : 0
      const bFav = favSet.value.has(b.id) ? 50 : 0
      return bRec + bFav - (aRec + aFav)
    })
    return ranked.slice(0, 12)
  }

  const matched = searchTools(q)
  // Subtle boost for favorites & recents among matched tools
  return [...matched]
    .sort((a, b) => {
      const aBoost = (favSet.value.has(a.id) ? 2 : 0) + (recentRank.value.has(a.id) ? 1 : 0)
      const bBoost = (favSet.value.has(b.id) ? 2 : 0) + (recentRank.value.has(b.id) ? 1 : 0)
      return bBoost - aBoost
    })
    .slice(0, 12)
})

watch(
  () => props.open,
  async (o) => {
    if (o) {
      query.value = ''
      cursor.value = 0
      await nextTick()
      inputEl.value?.focus()
    }
  },
)
watch(query, () => (cursor.value = 0))
watch(cursor, async (idx) => {
  await nextTick()
  const item = listEl.value?.querySelector<HTMLElement>(`[data-idx="${idx}"]`)
  item?.scrollIntoView({ block: 'nearest' })
})

function go(id: string) {
  router.push(`/tool/${id}`)
  emit('close')
}

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'ArrowDown' || (e.ctrlKey && e.key.toLowerCase() === 'n')) {
    e.preventDefault()
    if (results.value.length) cursor.value = (cursor.value + 1) % results.value.length
  } else if (e.key === 'ArrowUp' || (e.ctrlKey && e.key.toLowerCase() === 'p')) {
    e.preventDefault()
    if (results.value.length) cursor.value = (cursor.value - 1 + results.value.length) % results.value.length
  } else if (e.key === 'Enter' && results.value[cursor.value]) {
    go(results.value[cursor.value]!.id)
  } else if (e.key === 'Escape') {
    emit('close')
  }
}
</script>

<template>
  <Teleport to="body">
    <Transition name="fade-slide">
      <div
        v-if="open"
        class="fixed inset-0 z-50 flex items-start justify-center bg-overlay px-4 pt-[12vh] backdrop-blur-sm"
        @click.self="emit('close')"
      >
        <div class="w-full max-w-lg overflow-hidden rounded-2xl border border-line bg-surface shadow-lift">
          <div class="flex items-center gap-3 border-b border-line px-4">
            <Search :size="17" class="text-accent" />
            <input
              ref="inputEl"
              v-model="query"
              class="h-13 flex-1 bg-transparent py-4 text-[0.9375rem] outline-none focus-visible:outline-none placeholder:text-ink-3"
              placeholder="搜索工具：base64、编码、markdown…"
              @keydown="onKeydown"
            />
            <kbd class="rounded border border-line-2 bg-surface-2 px-1.5 py-0.5 font-mono text-[0.6875rem] text-ink-3">ESC</kbd>
          </div>
          <ul ref="listEl" class="max-h-[52vh] overflow-y-auto p-2">
            <li v-if="!results.length" class="px-3 py-8 text-center text-[0.8125rem] text-ink-3">
              没有匹配的工具 — 试试「编码」「url」「json」
            </li>
            <li v-for="(t, i) in results" :key="t.id" :data-idx="i">
              <button
                class="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors"
                :class="i === cursor ? 'bg-accent-soft' : 'hover:bg-surface-2'"
                @click="go(t.id)"
                @mouseenter="cursor = i"
              >
                <span
                  class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
                  :style="{ background: getCategory(t.category).soft, color: getCategory(t.category).color }"
                >
                  <component :is="t.icon" :size="15" />
                </span>
                <span class="min-w-0 flex-1">
                  <span class="flex items-center gap-1.5">
                    <span class="truncate text-[0.8438rem] font-medium" :class="i === cursor ? 'text-accent-ink' : ''">{{ t.name }}</span>
                    <Star v-if="isFavorite(t.id)" :size="11" class="shrink-0 text-amber" fill="currentColor" />
                    <History v-else-if="recentRank.has(t.id)" :size="11" class="shrink-0 text-ink-3" />
                  </span>
                  <span class="block truncate text-[0.7188rem] text-ink-3">{{ t.description }}</span>
                </span>
                <CornerDownLeft v-if="i === cursor" :size="14" class="shrink-0 text-accent-ink" />
              </button>
            </li>
          </ul>
          <div class="flex items-center gap-4 border-t border-line px-4 py-2 font-mono text-[0.6875rem] text-ink-3">
            <span>↑↓ / ^N^P 选择</span>
            <span>↵ 打开</span>
            <span class="ml-auto">{{ results.length }} 个结果</span>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>
