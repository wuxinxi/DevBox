<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { Search, CornerDownLeft } from 'lucide-vue-next'
import { searchTools } from '@/core/registry/tools'
import { getCategory } from '@/core/registry/categories'

const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{ close: [] }>()

const router = useRouter()
const query = ref('')
const cursor = ref(0)
const inputEl = ref<HTMLInputElement>()

const results = computed(() => searchTools(query.value).slice(0, 8))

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

function go(id: string) {
  router.push(`/tool/${id}`)
  emit('close')
}

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'ArrowDown') {
    e.preventDefault()
    cursor.value = Math.min(cursor.value + 1, results.value.length - 1)
  } else if (e.key === 'ArrowUp') {
    e.preventDefault()
    cursor.value = Math.max(cursor.value - 1, 0)
  } else if (e.key === 'Enter' && results.value[cursor.value]) {
    go(results.value[cursor.value].id)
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
              class="h-13 flex-1 bg-transparent py-4 text-[15px] outline-none placeholder:text-ink-3"
              placeholder="搜索工具：base64、编码、unicode…"
              @keydown="onKeydown"
            />
            <kbd class="rounded border border-line-2 bg-surface-2 px-1.5 py-0.5 font-mono text-[10px] text-ink-3">ESC</kbd>
          </div>
          <ul class="max-h-[50vh] overflow-y-auto p-2">
            <li v-if="!results.length" class="px-3 py-8 text-center text-[13px] text-ink-3">
              没有匹配的工具 — 试试「编码」「url」「json」
            </li>
            <li v-for="(t, i) in results" :key="t.id">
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
                  <span class="block text-[13.5px] font-medium" :class="i === cursor ? 'text-accent-ink' : ''">{{ t.name }}</span>
                  <span class="block truncate text-[11.5px] text-ink-3">{{ t.description }}</span>
                </span>
                <CornerDownLeft v-if="i === cursor" :size="14" class="shrink-0 text-accent-ink" />
              </button>
            </li>
          </ul>
          <div class="flex items-center gap-4 border-t border-line px-4 py-2 font-mono text-[10.5px] text-ink-3">
            <span>↑↓ 选择</span>
            <span>↵ 打开</span>
            <span class="ml-auto">{{ results.length }} 个结果</span>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>