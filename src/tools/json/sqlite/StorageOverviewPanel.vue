<script setup lang="ts">
import { computed, ref } from 'vue'
import { AlertTriangle, ArrowRight, HardDrive, Layers, Loader2, RefreshCw, Zap } from 'lucide-vue-next'
import type { DatabaseStorageStats } from './types'
import { formatBytes } from './exporters'

const props = defineProps<{
  stats: DatabaseStorageStats | null
  loading: boolean
  error?: string
}>()

const emit = defineEmits<{
  refresh: []
  vacuum: []
  selectTable: [name: string]
}>()

const hoveredTable = ref<string | null>(null)

const PALETTE = [
  'var(--accent)',
  'var(--teal)',
  'var(--blue)',
  'var(--violet)',
  'var(--amber)',
  'var(--rose)',
  'var(--accent-ink)',
]

function segmentColor(idx: number): string {
  return PALETTE[idx % PALETTE.length]!
}

const segments = computed(() => {
  const s = props.stats
  if (!s) return []
  const denom = s.fileBytes
  return s.tables.map((t, idx) => {
    const val = t.allocatedBytes
    const pct = denom > 0 ? Math.round((val / denom) * 1000) / 10 : 0
    return {
      ...t,
      pct,
      color: segmentColor(idx),
    }
  })
})

const fileSegments = computed(() => {
  if (!props.stats) return []
  const s = props.stats
  return [
    { name: '表数据页', bytes: s.tableBytes, color: 'var(--blue)' },
    { name: '索引页', bytes: s.indexBytes, color: 'var(--teal)' },
    { name: '系统及辅助页', bytes: s.systemBytes, color: 'var(--violet)' },
    { name: '空闲页', bytes: s.reclaimableBytes, color: 'var(--amber)' },
  ].map((segment) => ({ ...segment, pct: s.fileBytes > 0 ? segment.bytes / s.fileBytes * 100 : 0 }))
})
</script>

<template>
  <div class="space-y-4">
    <div v-if="error" class="flex items-center justify-between gap-3 rounded-xl border border-danger/30 bg-danger-soft p-4 text-[0.8125rem] text-danger">
      <span class="flex items-center gap-2"><AlertTriangle :size="15" />{{ error }}</span>
      <button type="button" :disabled="loading" class="shrink-0 underline disabled:opacity-50" @click="emit('refresh')">重试</button>
    </div>
    <!-- Loading / Empty -->
    <div
      v-if="loading && !stats"
      class="flex items-center justify-center gap-2 rounded-xl border border-line bg-surface py-16 text-[0.8438rem] text-ink-2"
    >
      <Loader2 :size="16" class="animate-spin text-accent" />
      <span>正在统计表、索引及空闲页占用…</span>
    </div>

    <template v-else-if="stats">
      <!-- KPI Cards -->
      <div class="grid gap-3 sm:grid-cols-2 2xl:grid-cols-4">
        <div class="rounded-xl border border-line bg-surface p-3.5 shadow-card">
          <div class="flex items-center justify-between text-[0.7188rem] text-ink-3">
            <span>库文件体积</span>
            <HardDrive :size="13" class="text-violet" />
          </div>
          <p class="mt-1 font-mono text-lg font-bold text-ink">{{ formatBytes(stats.fileBytes) }}</p>
          <p class="mt-0.5 font-mono text-[0.6875rem] text-ink-3">
            {{ stats.pageCount }} 页 × {{ stats.pageSize }} B
          </p>
        </div>

        <div class="rounded-xl border border-line bg-surface p-3.5 shadow-card">
          <div class="flex items-center justify-between text-[0.7188rem] text-ink-3">
            <span>表与索引占用</span>
            <Layers :size="13" class="text-blue" />
          </div>
          <p class="mt-1 font-mono text-lg font-bold text-ink">{{ formatBytes(stats.totalAllocatedBytes) }}</p>
          <p class="mt-0.5 font-mono text-[0.6875rem] text-ink-3">
            共 {{ stats.tables.length }} 张表 · {{ stats.totalRows.toLocaleString() }} 行
          </p>
        </div>

        <div class="rounded-xl border border-line bg-surface p-3.5 shadow-card">
          <div class="flex items-center justify-between text-[0.7188rem] text-ink-3">
            <span>空闲碎片页 (Freelist)</span>
            <Zap :size="13" :class="stats.freelistPages > 0 ? 'text-amber' : 'text-teal'" />
          </div>
          <p class="mt-1 font-mono text-lg font-bold" :class="stats.freelistPages > 0 ? 'text-amber' : 'text-teal'">
            {{ formatBytes(stats.reclaimableBytes) }}
          </p>
          <p class="mt-0.5 font-mono text-[0.6875rem] text-ink-3">
            {{ stats.freelistPages }} 个空闲页
            <button
              v-if="stats.freelistPages > 0"
              type="button"
              class="ml-1 text-accent-ink underline hover:opacity-80"
              :disabled="loading"
              @click="emit('vacuum')"
            >
              立即 VACUUM 回收
            </button>
            <span v-else>· 空间紧凑</span>
          </p>
        </div>

        <div class="flex flex-col justify-between rounded-xl border border-line bg-surface p-3.5 shadow-card">
          <div class="flex items-center justify-between text-[0.7188rem] text-ink-3">
            <span>统计口径</span>
            <button
              type="button"
              class="inline-flex items-center gap-1 rounded-md border border-line bg-surface-2 px-2 py-0.5 text-[0.6875rem] text-ink-2 hover:border-accent/40 hover:text-ink"
              :disabled="loading"
              @click="emit('refresh')"
            >
              <RefreshCw :size="11" :class="{ 'animate-spin': loading }" />
              刷新
            </button>
          </div>
          <p class="mt-2 text-[0.7188rem] leading-relaxed text-ink-2">
            按数据库快照统计 B-Tree 与溢出页，包含页头和页内空余。虚拟表数据计入其影子表；均值为表页占用 / 行数。
          </p>
        </div>
      </div>

      <div class="rounded-xl border border-line bg-surface p-4 shadow-card">
        <h3 class="mb-3 font-display text-[0.875rem] font-semibold text-ink">库空间占用分布</h3>
        <div class="flex h-6 overflow-hidden rounded-lg bg-surface-2" role="img" aria-label="表数据页、索引页、系统辅助页和空闲页占比分布">
          <div v-for="segment in fileSegments" :key="segment.name" class="h-full shrink-0" :style="{ width: `${segment.pct}%`, background: segment.color }" :title="`${segment.name}：${formatBytes(segment.bytes)} (${segment.pct.toFixed(1)}%)`" />
        </div>
        <div class="mt-3 flex flex-wrap gap-x-5 gap-y-2 font-mono text-[0.7188rem] text-ink-2">
          <span v-for="segment in fileSegments" :key="segment.name" class="inline-flex items-center gap-1.5">
            <span class="h-2.5 w-2.5 rounded-xs" :style="{ background: segment.color }" />
            {{ segment.name }} · {{ formatBytes(segment.bytes) }} · {{ segment.pct.toFixed(1) }}%
          </span>
        </div>
      </div>

      <!-- Visual Stacked Distribution Bar -->
      <div class="rounded-xl border border-line bg-surface p-4 shadow-card">
        <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
          <span class="font-display text-[0.875rem] font-semibold text-ink">各表占用排行（含所属索引）</span>
          <span class="font-mono text-[0.7188rem] text-ink-3">点击色块或表行可跳转浏览数据</span>
        </div>

        <div v-if="segments.length === 0" class="py-8 text-center text-[0.8125rem] text-ink-3">
          当前数据库中没有用户数据表。
        </div>

        <template v-else>
          <div class="flex h-5 w-full overflow-hidden rounded-lg border border-line bg-surface-2">
            <button
              v-for="seg in segments"
              :key="seg.name"
              type="button"
              class="h-full transition-opacity first:rounded-l-md last:rounded-r-md"
              :style="{
                width: `${seg.pct}%`,
                flexShrink: 0,
                background: seg.color,
                opacity: hoveredTable && hoveredTable !== seg.name ? 0.35 : 1,
              }"
              :title="`${seg.name}：${formatBytes(seg.allocatedBytes)} (${seg.pct}%) · ${seg.rowCount} 行`"
              :aria-label="`浏览 ${seg.name}`"
              @mouseenter="hoveredTable = seg.name"
              @mouseleave="hoveredTable = null"
              @click="emit('selectTable', seg.name)"
            />
          </div>

          <!-- Ranked Table List -->
          <div class="mt-4 overflow-x-auto">
            <table class="w-full border-collapse text-left">
              <thead class="border-b border-line font-mono text-[0.7188rem] text-ink-2">
                <tr>
                  <th class="py-2 pr-3">表名</th>
                  <th class="px-3 py-2 text-right">行数</th>
                  <th class="px-3 py-2 text-right">列 / 索引</th>
                  <th class="px-3 py-2 text-right">表页 / 索引页</th>
                  <th class="px-3 py-2 text-right">分配空间</th>
                  <th class="w-40 py-2 pl-3">占库文件</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-line/60 font-mono text-[0.7813rem]">
                <tr
                  v-for="seg in segments"
                  :key="seg.name"
                  class="group cursor-pointer transition-colors hover:bg-accent-soft/25"
                  @mouseenter="hoveredTable = seg.name"
                  @mouseleave="hoveredTable = null"
                  @click="emit('selectTable', seg.name)"
                >
                  <td class="py-2.5 pr-3">
                    <div class="flex items-center gap-2">
                      <span class="h-2.5 w-2.5 shrink-0 rounded-xs" :style="{ background: seg.color }" />
                      <button type="button" class="font-semibold text-ink hover:underline" @click.stop="emit('selectTable', seg.name)">{{ seg.name }}</button>
                      <ArrowRight :size="12" class="text-ink-3 opacity-0 transition-opacity group-hover:opacity-100" />
                    </div>
                  </td>
                  <td class="px-3 py-2.5 text-right text-violet">{{ seg.rowCount.toLocaleString() }}</td>
                  <td class="px-3 py-2.5 text-right text-ink-2">{{ seg.columnCount }} / {{ seg.indexCount }}</td>
                  <td class="px-3 py-2.5 text-right text-ink-2" :title="`表页均值 ${formatBytes(seg.avgRowBytes)} / 行`">{{ formatBytes(seg.tableBytes) }} / {{ formatBytes(seg.indexBytes) }}</td>
                  <td class="px-3 py-2.5 text-right font-semibold text-ink">{{ formatBytes(seg.allocatedBytes) }}</td>
                  <td class="py-2.5 pl-3">
                    <div class="flex items-center gap-2">
                      <div class="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2">
                        <div class="h-full rounded-full" :style="{ width: `${seg.pct}%`, background: seg.color }" />
                      </div>
                      <span class="w-11 text-right text-[0.7188rem] text-ink-2">{{ seg.pct }}%</span>
                    </div>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </template>
      </div>
    </template>
    <div v-else-if="!error && !loading" class="rounded-xl border border-line bg-surface p-8 text-center text-[0.8125rem] text-ink-3">
      <button type="button" class="text-accent-ink underline" @click="emit('refresh')">加载空间统计</button>
    </div>
  </div>
</template>
