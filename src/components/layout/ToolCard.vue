<script setup lang="ts">
import { RouterLink } from 'vue-router'
import { Star, ArrowUpRight } from 'lucide-vue-next'
import type { ToolMeta } from '@/core/registry/types'
import { getCategory } from '@/core/registry/categories'
import { useFavorites } from '@/core/composables/useFavorites'
import { computed } from 'vue'

const props = defineProps<{ tool: ToolMeta; index?: number }>()

const category = computed(() => getCategory(props.tool.category))
const { isFavorite, toggleFavorite } = useFavorites()
</script>

<template>
  <RouterLink
    :to="`/tool/${tool.id}`"
    class="group relative flex flex-col rounded-xl border border-line bg-surface p-4 shadow-card transition-all duration-200 hover:-translate-y-0.5 hover:border-accent/40 hover:shadow-lift"
    :style="{ animationDelay: `${(index ?? 0) * 45}ms` }"
  >
    <div class="flex items-start gap-3">
      <div
        class="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg transition-transform duration-200 group-hover:scale-110"
        :style="{ background: category.soft, color: category.color }"
      >
        <component :is="tool.icon" :size="19" />
      </div>
      <div class="min-w-0 flex-1">
        <h3 class="font-display text-[0.9375rem] font-semibold tracking-tight">{{ tool.name }}</h3>
        <p class="mt-0.5 font-mono text-[0.6875rem] font-medium uppercase tracking-widest" :style="{ color: category.color }">
          {{ category.name }}
        </p>
      </div>
      <button
        class="rounded-md p-1 transition-colors"
        :class="isFavorite(tool.id) ? 'text-amber' : 'text-ink-3 opacity-0 hover:text-amber group-hover:opacity-100'"
        :title="isFavorite(tool.id) ? '取消收藏' : '收藏'"
        @click.prevent.stop="toggleFavorite(tool.id)"
      >
        <Star :size="15" :fill="isFavorite(tool.id) ? 'currentColor' : 'none'" />
      </button>
    </div>
    <p class="mt-3 line-clamp-2 flex-1 text-[0.7813rem] leading-relaxed text-ink-2">
      {{ tool.description }}
    </p>
    <div class="mt-3 flex items-center gap-1 text-[0.75rem] font-medium text-accent-ink opacity-0 transition-all duration-200 group-hover:opacity-100">
      打开工具
      <ArrowUpRight :size="13" class="transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
    </div>
  </RouterLink>
</template>