<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink } from 'vue-router'
import { Star, ArrowRight } from 'lucide-vue-next'
import type { ToolMeta } from '@/core/registry/types'
import { getCategory } from '@/core/registry/categories'
import { toolsByCategory } from '@/core/registry/tools'
import { useFavorites } from '@/core/composables/useFavorites'

const props = defineProps<{ tool: ToolMeta }>()

const category = computed(() => getCategory(props.tool.category))
const { isFavorite, toggleFavorite } = useFavorites()
const related = computed(() => toolsByCategory(props.tool.category).filter((t) => t.id !== props.tool.id))
</script>

<template>
  <div class="rise-in">
    <header class="mb-5 flex items-start gap-4">
      <div
        class="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border"
        :style="{
          background: category.soft,
          color: category.color,
          borderColor: 'color-mix(in srgb, ' + category.color + ' 25%, transparent)',
        }"
      >
        <component :is="tool.icon" :size="22" />
      </div>
      <div class="min-w-0 flex-1">
        <div class="flex items-center gap-2.5">
          <h1 class="font-display text-xl font-bold tracking-tight sm:text-2xl">{{ tool.name }}</h1>
          <button
            class="rounded-md p-1.5 transition-all hover:bg-amber-soft"
            :class="isFavorite(tool.id) ? 'text-amber' : 'text-ink-3 hover:text-amber'"
            :title="isFavorite(tool.id) ? '取消收藏' : '收藏工具'"
            @click="toggleFavorite(tool.id)"
          >
            <Star :size="17" :fill="isFavorite(tool.id) ? 'currentColor' : 'none'" />
          </button>
        </div>
        <p class="mt-1 text-[0.8125rem] leading-relaxed text-ink-2">{{ tool.description }}</p>
      </div>
    </header>

    <slot />

    <footer v-if="related.length" class="mt-8 border-t border-line pt-4">
      <p class="mb-2.5 font-mono text-[0.6875rem] uppercase tracking-widest text-ink-3">相关工具</p>
      <div class="flex flex-wrap gap-2">
        <RouterLink
          v-for="t in related"
          :key="t.id"
          :to="`/tool/${t.id}`"
          class="group flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 text-[0.8125rem] text-ink-2 transition-all hover:border-accent/40 hover:text-accent-ink"
        >
          <component :is="t.icon" :size="14" />
          {{ t.name }}
          <ArrowRight :size="13" class="opacity-0 transition-all group-hover:translate-x-0.5 group-hover:opacity-100" />
        </RouterLink>
      </div>
    </footer>
  </div>
</template>