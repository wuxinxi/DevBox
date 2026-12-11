<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { KeyRound, Link2, RotateCcw, ZoomIn, ZoomOut } from 'lucide-vue-next'
import type { TableSchema } from './types'

const props = defineProps<{
  tables: TableSchema[]
  activeTable: string
}>()

const emit = defineEmits<{
  selectTable: [name: string]
}>()

interface CardPos {
  x: number
  y: number
}

const CARD_WIDTH = 222
const HEADER_H = 38
const ROW_H = 26
const PAD_BOTTOM = 10

const positions = ref<Record<string, CardPos>>({})
const zoom = ref(1)
const hoveredTable = ref<string | null>(null)

function estimateCardHeight(t: TableSchema): number {
  return HEADER_H + Math.max(1, t.columns.length) * ROW_H + PAD_BOTTOM
}

function resetLayout() {
  const next: Record<string, CardPos> = {}
  const cols = props.tables.length <= 2 ? props.tables.length : 3
  const gapX = 54
  const gapY = 38
  const colHeights = new Array<number>(Math.max(1, cols)).fill(24)

  props.tables.forEach((t) => {
    // Place in shortest column for balanced masonry
    let bestCol = 0
    for (let c = 1; c < colHeights.length; c++) {
      if (colHeights[c]! < colHeights[bestCol]!) bestCol = c
    }
    const x = 24 + bestCol * (CARD_WIDTH + gapX)
    const y = colHeights[bestCol]!
    next[t.name] = { x, y }
    colHeights[bestCol] = y + estimateCardHeight(t) + gapY
  })
  positions.value = next
}

watch(
  () => props.tables.map((t) => `${t.name}:${t.columns.length}`).join('|'),
  () => resetLayout(),
  { immediate: true },
)

const canvasBounds = computed(() => {
  let maxX = 860
  let maxY = 460
  for (const t of props.tables) {
    const p = positions.value[t.name]
    if (!p) continue
    maxX = Math.max(maxX, p.x + CARD_WIDTH + 60)
    maxY = Math.max(maxY, p.y + estimateCardHeight(t) + 60)
  }
  return { width: maxX, height: maxY }
})

interface RelationEdge {
  key: string
  fromTable: string
  toTable: string
  fromCol: string
  toCol: string
  onDelete: string
  path: string
  labelX: number
  labelY: number
}

const edges = computed<RelationEdge[]>(() => {
  const tableMap = new Map(props.tables.map((t) => [t.name, t]))
  const list: RelationEdge[] = []

  for (const t of props.tables) {
    const srcPos = positions.value[t.name]
    if (!srcPos) continue
    t.foreignKeys.forEach((fk, idx) => {
      const dst = tableMap.get(fk.table)
      const dstPos = positions.value[fk.table]
      if (!dst || !dstPos) return

      const fromIdx = Math.max(0, t.columns.findIndex((c) => c.name === fk.from))
      const toIdx = Math.max(0, dst.columns.findIndex((c) => c.name === fk.to))

      const y1 = srcPos.y + HEADER_H + fromIdx * ROW_H + ROW_H / 2
      const y2 = dstPos.y + HEADER_H + toIdx * ROW_H + ROW_H / 2

      const srcCenter = srcPos.x + CARD_WIDTH / 2
      const dstCenter = dstPos.x + CARD_WIDTH / 2
      const goRight = dstCenter >= srcCenter

      let x1: number
      let x2: number
      let path: string

      if (t.name === fk.table) {
        // Self-referencing loop
        x1 = srcPos.x + CARD_WIDTH
        x2 = srcPos.x + CARD_WIDTH
        path = `M ${x1} ${y1} C ${x1 + 56} ${y1 - 14}, ${x2 + 56} ${y2 + 14}, ${x2} ${y2}`
      } else {
        x1 = goRight ? srcPos.x + CARD_WIDTH : srcPos.x
        x2 = goRight ? dstPos.x : dstPos.x + CARD_WIDTH
        const dx = Math.max(48, Math.abs(x2 - x1) * 0.55)
        const c1x = goRight ? x1 + dx : x1 - dx
        const c2x = goRight ? x2 - dx : x2 + dx
        path = `M ${x1} ${y1} C ${c1x} ${y1}, ${c2x} ${y2}, ${x2} ${y2}`
      }

      list.push({
        key: `${t.name}.${fk.from}->${fk.table}.${fk.to}#${idx}`,
        fromTable: t.name,
        toTable: fk.table,
        fromCol: fk.from,
        toCol: fk.to,
        onDelete: fk.onDelete,
        path,
        labelX: (x1 + x2) / 2,
        labelY: (y1 + y2) / 2,
      })
    })
  }
  return list
})

function isFkColumn(t: TableSchema, colName: string): boolean {
  return t.foreignKeys.some((f) => f.from === colName)
}

function isHighlightedEdge(edge: RelationEdge): boolean {
  if (!hoveredTable.value) return false
  return edge.fromTable === hoveredTable.value || edge.toTable === hoveredTable.value
}

function isDimmedTable(tableName: string): boolean {
  if (!hoveredTable.value || hoveredTable.value === tableName) return false
  return !edges.value.some(
    (e) =>
      (e.fromTable === hoveredTable.value && e.toTable === tableName) ||
      (e.toTable === hoveredTable.value && e.fromTable === tableName),
  )
}

// Dragging table cards
let dragging: { name: string; startX: number; startY: number; origX: number; origY: number } | null = null

function startDrag(name: string, ev: PointerEvent) {
  const pos = positions.value[name]
  if (!pos) return
  dragging = {
    name,
    startX: ev.clientX,
    startY: ev.clientY,
    origX: pos.x,
    origY: pos.y,
  }
  window.addEventListener('pointermove', onDragMove)
  window.addEventListener('pointerup', onDragEnd)
}

function onDragMove(ev: PointerEvent) {
  if (!dragging) return
  const dx = (ev.clientX - dragging.startX) / zoom.value
  const dy = (ev.clientY - dragging.startY) / zoom.value
  positions.value = {
    ...positions.value,
    [dragging.name]: {
      x: Math.max(12, Math.round(dragging.origX + dx)),
      y: Math.max(12, Math.round(dragging.origY + dy)),
    },
  }
}

function onDragEnd() {
  dragging = null
  window.removeEventListener('pointermove', onDragMove)
  window.removeEventListener('pointerup', onDragEnd)
}
</script>

<template>
  <div class="flex h-full min-h-[440px] flex-col overflow-hidden rounded-xl border border-line bg-surface lg:min-h-0">
    <!-- Toolbar -->
    <div class="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-line bg-surface-2/50 px-4 py-2.5">
      <div class="flex items-center gap-3 text-[0.7813rem] text-ink-2">
        <span>共 <strong class="font-mono text-ink">{{ tables.length }}</strong> 张表</span>
        <span>·</span>
        <span><strong class="font-mono text-ink">{{ edges.length }}</strong> 条外键关系</span>
        <span class="hidden text-ink-3 sm:inline">（拖拽表头可调整位置，点击表名可跳转浏览）</span>
      </div>
      <div class="flex items-center gap-1.5">
        <button
          type="button"
          class="rounded-lg border border-line bg-surface p-1.5 text-ink-2 transition-colors hover:border-accent/40 hover:text-ink"
          title="缩小"
          @click="zoom = Math.max(0.6, Math.round((zoom - 0.1) * 10) / 10)"
        >
          <ZoomOut :size="14" />
        </button>
        <span class="min-w-12 text-center font-mono text-[0.75rem] text-ink-2">{{ Math.round(zoom * 100) }}%</span>
        <button
          type="button"
          class="rounded-lg border border-line bg-surface p-1.5 text-ink-2 transition-colors hover:border-accent/40 hover:text-ink"
          title="放大"
          @click="zoom = Math.min(1.4, Math.round((zoom + 0.1) * 10) / 10)"
        >
          <ZoomIn :size="14" />
        </button>
        <button
          type="button"
          class="ml-1 inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1 text-[0.75rem] text-ink-2 transition-colors hover:border-accent/40 hover:text-ink"
          @click="resetLayout"
        >
          <RotateCcw :size="13" />
          重排
        </button>
      </div>
    </div>

    <!-- Canvas -->
    <div v-if="tables.length === 0" class="flex min-h-0 flex-1 items-center justify-center px-6 py-16 text-center text-[0.875rem] text-ink-3">
      当前数据库中没有数据表，无法生成 ER 关系图。
    </div>

    <div
      v-else
      class="relative min-h-0 flex-1 overflow-auto bg-bg/50"
      style="background-image: radial-gradient(var(--dot) 1.2px, transparent 1.2px); background-size: 18px 18px"
    >
      <div
        class="relative origin-top-left transition-transform duration-150"
        :style="{
          width: `${canvasBounds.width}px`,
          height: `${canvasBounds.height}px`,
          transform: `scale(${zoom})`,
        }"
      >
        <!-- SVG FK Relation Curves -->
        <svg class="pointer-events-none absolute inset-0 h-full w-full">
          <defs>
            <marker id="er-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="var(--line-2)" />
            </marker>
            <marker id="er-arrow-active" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="var(--accent)" />
            </marker>
          </defs>
          <g v-for="edge in edges" :key="edge.key">
            <path
              :d="edge.path"
              fill="none"
              :stroke="isHighlightedEdge(edge) ? 'var(--accent)' : 'var(--line-2)'"
              :stroke-width="isHighlightedEdge(edge) ? 2.2 : 1.5"
              :stroke-opacity="hoveredTable && !isHighlightedEdge(edge) ? 0.28 : 0.9"
              :marker-end="isHighlightedEdge(edge) ? 'url(#er-arrow-active)' : 'url(#er-arrow)'"
            />
          </g>
        </svg>

        <!-- Table Cards -->
        <div
          v-for="t in tables"
          :key="t.name"
          class="absolute overflow-hidden rounded-xl border bg-surface shadow-card transition-opacity"
          :class="[
            t.name === activeTable ? 'border-accent/60 ring-2 ring-accent/15' : 'border-line',
            isDimmedTable(t.name) ? 'opacity-45' : 'opacity-100',
          ]"
          :style="{
            width: `${CARD_WIDTH}px`,
            left: `${positions[t.name]?.x ?? 24}px`,
            top: `${positions[t.name]?.y ?? 24}px`,
          }"
          @mouseenter="hoveredTable = t.name"
          @mouseleave="hoveredTable = null"
        >
          <!-- Card Header (draggable) -->
          <div
            class="flex h-[38px] cursor-grab items-center justify-between gap-2 border-b border-line bg-surface-2/80 px-3 active:cursor-grabbing"
            @pointerdown="startDrag(t.name, $event)"
          >
            <button
              type="button"
              class="truncate font-mono text-[0.8125rem] font-semibold text-ink hover:text-accent-ink"
              title="点击浏览该表数据"
              @pointerdown.stop
              @click="emit('selectTable', t.name)"
            >
              {{ t.name }}
            </button>
            <span class="shrink-0 rounded bg-surface px-1.5 py-0.5 font-mono text-[0.625rem] text-ink-3">
              {{ t.rowCount }}
            </span>
          </div>

          <!-- Columns -->
          <div class="divide-y divide-line/60">
            <div
              v-for="col in t.columns"
              :key="col.name"
              class="flex h-[26px] items-center justify-between gap-2 px-3 text-[0.75rem]"
            >
              <div class="flex min-w-0 items-center gap-1.5">
                <KeyRound v-if="col.pk > 0" :size="11" class="shrink-0 text-amber" title="主键" />
                <Link2 v-else-if="isFkColumn(t, col.name)" :size="11" class="shrink-0 text-blue" title="外键" />
                <span v-else class="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-line-2" />
                <span class="truncate font-mono text-ink" :class="{ 'font-semibold': col.pk > 0 }">
                  {{ col.name }}
                </span>
              </div>
              <span class="shrink-0 font-mono text-[0.6563rem] text-ink-3">
                {{ col.type || 'ANY' }}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
