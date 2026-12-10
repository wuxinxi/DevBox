<script setup lang="ts">
import { computed, ref } from 'vue'
import { Search, ShieldCheck, Zap, Star, History, X, QrCode, ExternalLink } from 'lucide-vue-next'
import ToolCard from '@/components/layout/ToolCard.vue'
import { tools, toolsByCategory, searchTools, getTool } from '@/core/registry/tools'
import { useCategoryOrder } from '@/core/composables/useCategoryOrder'
import { useFavorites } from '@/core/composables/useFavorites'
import { useRecents } from '@/core/composables/useRecents'

const query = ref('')
const { favorites } = useFavorites()
const { recents } = useRecents()
const { ordered } = useCategoryOrder()

const searching = computed(() => query.value.trim().length > 0)
const searchResults = computed(() => searchTools(query.value))
const groups = computed(() =>
  ordered.value.map((c) => ({ category: c, tools: toolsByCategory(c.id) })),
)
const favoriteTools = computed(() => favorites.map((id) => getTool(id)).filter((t) => t !== undefined))
const recentTools = computed(() => recents.map((id) => getTool(id)).filter((t) => t !== undefined))
</script>

<template>
  <div class="mx-auto max-w-5xl">
    <section class="rise-in pb-8 pt-2">
      <p class="mb-3 inline-flex items-center gap-1.5 rounded-full border border-teal/25 bg-teal-soft px-3 py-1 font-mono text-[0.6875rem] font-medium text-teal">
        <ShieldCheck :size="13" />
        100% 本地运算 · 数据不出浏览器
      </p>
      <h1 class="font-display text-3xl font-bold leading-tight tracking-tight sm:text-4xl">
        开发者的<span class="text-accent">顺手</span>工具箱
      </h1>
      <p class="mt-3 max-w-xl text-[0.875rem] leading-relaxed text-ink-2">
        编码解码、字符串、JSON、时间戳、哈希——日常开发里那些「搜一下在线工具」的瞬间，
        在这里一步到位。当前已上线 <span class="font-mono font-semibold text-accent-ink">{{ tools.length }}</span> 个工具，持续扩充中。
      </p>

      <div class="relative mt-6 max-w-xl">
        <Search :size="17" class="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-3" />
        <input
          v-model="query"
          class="w-full rounded-xl border border-line bg-surface py-3 pl-11 pr-10 text-[0.875rem] shadow-card outline-none transition-all placeholder:text-ink-3 focus:border-accent/50 focus:shadow-lift"
          placeholder="搜索工具：base64、url、转义…"
        />
        <button
          v-if="query"
          class="absolute right-3 top-1/2 -translate-y-1/2 rounded-md p-1 text-ink-3 hover:text-ink"
          @click="query = ''"
        >
          <X :size="15" />
        </button>
      </div>

      <div v-if="recentTools.length && !searching" class="mt-5 flex flex-wrap items-center gap-2">
        <span class="flex items-center gap-1 font-mono text-[0.6875rem] uppercase tracking-widest text-ink-3">
          <History :size="12" /> 最近使用
        </span>
        <RouterLink
          v-for="t in recentTools"
          :key="t.id"
          :to="`/tool/${t.id}`"
          class="flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1 text-[0.75rem] text-ink-2 transition-all hover:border-accent/40 hover:text-accent-ink"
        >
          <component :is="t.icon" :size="12" />
          {{ t.name }}
        </RouterLink>
      </div>
    </section>

    <section v-if="searching" class="pb-10">
      <p class="mb-4 font-mono text-[0.6875rem] uppercase tracking-widest text-ink-3">
        {{ searchResults.length }} 个匹配结果
      </p>
      <div v-if="searchResults.length" class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <ToolCard v-for="(t, i) in searchResults" :key="t.id" :tool="t" :index="i" class="rise-in" />
      </div>
      <div v-else class="rounded-xl border border-dashed border-line-2 py-14 text-center">
        <p class="text-[0.875rem] text-ink-2">没有找到「{{ query }}」相关的工具</p>
        <p class="mt-1.5 text-[0.7813rem] text-ink-3">试试「编码」「url」「unicode」，或按 ⌘K 全局搜索</p>
      </div>
    </section>

    <template v-else>
      <section v-if="favoriteTools.length" class="pb-8">
        <h2 class="mb-4 flex items-center gap-2 font-display text-lg font-bold tracking-tight">
          <Star :size="17" class="text-amber" fill="currentColor" />
          我的收藏
        </h2>
        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <ToolCard v-for="(t, i) in favoriteTools" :key="`fav-${t.id}`" :tool="t" :index="i" class="rise-in" />
        </div>
      </section>

      <section v-for="g in groups" :key="g.category.id" class="pb-8">
        <div class="mb-4 flex items-baseline gap-3">
          <h2 class="flex items-center gap-2 font-display text-lg font-bold tracking-tight">
            <component :is="g.category.icon" :size="17" :style="{ color: g.category.color }" />
            {{ g.category.name }}
          </h2>
          <span class="hidden font-mono text-[0.6875rem] text-ink-3 sm:inline">{{ g.category.tagline }}</span>
          <span class="ml-auto font-mono text-[0.6875rem] text-ink-3">{{ g.tools.length }} 个工具</span>
        </div>
        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <ToolCard v-for="(t, i) in g.tools" :key="t.id" :tool="t" :index="i" class="rise-in" />
        </div>
      </section>

      <div class="rise-in mt-2 grid grid-cols-1 gap-4 lg:grid-cols-12">
        <section class="flex flex-col justify-between rounded-2xl border border-line bg-surface p-6 shadow-card lg:col-span-5">
          <div class="flex items-start gap-3">
            <span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent-ink">
              <Zap :size="17" />
            </span>
            <div>
              <h3 class="font-display text-[0.9375rem] font-bold">即将上线</h3>
              <p class="mt-1 text-[0.8125rem] leading-relaxed text-ink-2">
                Chmod 权限计算、Proto / OpenAPI 解析等更多开发者顺手工具持续扩充中。
              </p>
              <div class="mt-3 flex flex-wrap gap-2">
                <span
                  v-for="c in ['Chmod 权限', 'Protobuf 解析', '更多工具规划中']"
                  :key="c"
                  class="rounded-full border border-line bg-surface-2 px-3 py-1 font-mono text-[0.6875rem] text-ink-3"
                >
                  {{ c }}
                </span>
              </div>
            </div>
          </div>
        </section>

        <section class="flex flex-col gap-5 rounded-2xl border border-line bg-surface p-6 shadow-card sm:flex-row sm:items-center lg:col-span-7">
          <div class="min-w-0 flex-1">
            <p class="inline-flex items-center gap-1.5 rounded-full border border-accent/25 bg-accent-soft px-2.5 py-0.5 font-mono text-[0.6875rem] font-medium text-accent-ink">
              <QrCode :size="11" />
              关于作者 · 微信公众号
            </p>
            <h3 class="mt-2.5 font-display text-[1.0625rem] font-bold tracking-tight text-ink">
              唐人的 Console
            </h3>
            <p class="mt-1.5 text-[0.8125rem] leading-relaxed text-ink-2">
              专注开发者效率工具、全栈实践与技术干货分享。如果你有想加的新工具或优化建议，欢迎微信扫码关注交流。
            </p>
            <div class="mt-3.5 flex flex-wrap items-center gap-2">
              <a
                href="https://github.com/wuxinxi/DevBox"
                target="_blank"
                rel="noopener noreferrer"
                class="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface-2 px-3 py-1.5 font-mono text-[0.7188rem] font-medium text-ink-2 transition-colors hover:border-accent/40 hover:text-accent-ink"
              >
                GitHub 仓库
                <ExternalLink :size="12" />
              </a>
            </div>
          </div>

          <div class="mx-auto w-32 shrink-0 rounded-2xl border border-line bg-white p-2 shadow-card sm:mx-0">
            <img
              src="/wechat-qr.jpg"
              alt="唐人的 Console 微信公众号二维码"
              class="h-full w-full rounded-xl object-contain"
              loading="lazy"
            />
          </div>
        </section>
      </div>
    </template>
  </div>
</template>