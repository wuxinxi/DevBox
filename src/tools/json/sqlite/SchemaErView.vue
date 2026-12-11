<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, useId, watch } from 'vue'
import { ChevronDown, ChevronLeft, ChevronRight, Download, KeyRound, Link2, Maximize2, RotateCcw, Search, ZoomIn, ZoomOut } from 'lucide-vue-next'
import type { TableSchema } from './types'
import { ER_CARD_WIDTH as CARD_WIDTH, erCardHeight, getErBounds, getErEdges, getErPngSize, getErRelations, layoutErTables, renderErSvg } from './erDiagram'
import type { ErEdge, ErPosition } from './erDiagram'

const props = defineProps<{ tables: TableSchema[]; activeTable: string }>()
const emit = defineEmits<{ selectTable: [name: string] }>()
const markerId = `er-${useId().replace(/:/g, '')}`
const root = ref<HTMLElement | null>(null)
const viewport = ref<HTMLElement | null>(null)
const positions = ref<Record<string, ErPosition>>({})
const zoom = ref(1)
const pan = ref({ x: 0, y: 0 })
const isPanning = ref(false)
const MIN_ZOOM = 0.2
const MAX_ZOOM = 3
const clampZoom = (value: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value))
const hoveredTable = ref<string | null>(null)
const search = ref('')
const searchIndex = ref(0)
const searchMatches = computed(() => {
  const query = search.value.trim().toLowerCase()
  return query ? props.tables.filter((t) => t.name.toLowerCase().includes(query)) : []
})
const focusedTable = computed(() => searchMatches.value[searchIndex.value]?.name ?? null)
const relations = computed(() => getErRelations(props.tables))
const edges = computed(() => getErEdges(props.tables, positions.value, relations.value))
const canvasBounds = computed(() => getErBounds(props.tables, positions.value, edges.value))
const exportBackground = ref<'theme' | 'transparent' | 'solid'>('theme')
const solidColor = ref('#ffffff')
const exporting = ref(false)
const exportMessage = ref('')

function resetLayout() {
  positions.value = layoutErTables(props.tables, relations.value)
  nextTick(() => { fitToView(); focusSearchResult() })
}
watch(() => JSON.stringify(props.tables.map((t) => [t.name, t.columns, t.foreignKeys, t.indexes])), resetLayout, { immediate: true })
watch([search, searchMatches], () => { searchIndex.value = 0; nextTick(() => focusSearchResult()) })
watch(viewport, (element, _, onCleanup) => {
  if (!element) return
  fitToView()
  element.addEventListener('gesturestart', onTrackpadGestureStart, { passive: false })
  element.addEventListener('gesturechange', onTrackpadGestureChange, { passive: false })
  element.addEventListener('gestureend', onTrackpadGestureEnd)
  onCleanup(() => {
    element.removeEventListener('gesturestart', onTrackpadGestureStart)
    element.removeEventListener('gesturechange', onTrackpadGestureChange)
    element.removeEventListener('gestureend', onTrackpadGestureEnd)
    cancelGestures()
  })
})

function focusSearchResult(step = 0) {
  const count = searchMatches.value.length
  if (!count) return
  searchIndex.value = (searchIndex.value + step + count) % count
  const table = searchMatches.value[searchIndex.value]!
  const pos = positions.value[table.name]
  if (!pos || !viewport.value) return
  pan.value = {
    x: viewport.value.clientWidth / 2 - (pos.x + CARD_WIDTH / 2) * zoom.value,
    y: viewport.value.clientHeight / 2 - (pos.y + erCardHeight(table) / 2) * zoom.value,
  }
}
function isFkColumn(t: TableSchema, colName: string): boolean {
  return t.foreignKeys.some((f) => f.from.toLowerCase() === colName.toLowerCase())
}
function isHighlightedEdge(edge: ErEdge): boolean {
  const name = hoveredTable.value ?? focusedTable.value
  return name !== null && (edge.fromTable === name || edge.toTable === name)
}
function isDimmedTable(tableName: string): boolean {
  const name = hoveredTable.value ?? focusedTable.value
  return !!name && name !== tableName && !relations.value.some((r) =>
    (r.fromTable === name && r.toTable === tableName) || (r.toTable === name && r.fromTable === tableName))
}
function fitToView() {
  const element = viewport.value
  if (!element || !element.clientWidth || !element.clientHeight) return
  zoom.value = clampZoom(Math.min(1, (element.clientWidth - 48) / canvasBounds.value.width, (element.clientHeight - 48) / canvasBounds.value.height))
  pan.value = {
    x: (element.clientWidth - canvasBounds.value.width * zoom.value) / 2,
    y: (element.clientHeight - canvasBounds.value.height * zoom.value) / 2,
  }
}
function zoomAt(value: number, anchor?: { x: number; y: number }) {
  const element = viewport.value
  if (!element) return
  const point = anchor ?? { x: element.clientWidth / 2, y: element.clientHeight / 2 }
  const next = clampZoom(value)
  const ratio = next / zoom.value
  pan.value = { x: point.x - (point.x - pan.value.x) * ratio, y: point.y - (point.y - pan.value.y) * ratio }
  zoom.value = next
}
function onCanvasWheel(ev: WheelEvent) {
  const element = viewport.value
  if (!element || trackpadGesture) return
  const unit = ev.deltaMode === 1 ? 16 : ev.deltaMode === 2 ? element.clientHeight : 1
  if (ev.ctrlKey || ev.metaKey) {
    const rect = element.getBoundingClientRect()
    zoomAt(zoom.value * Math.exp(-Math.max(-100, Math.min(100, ev.deltaY * unit)) * 0.005), { x: ev.clientX - rect.left, y: ev.clientY - rect.top })
  } else {
    pan.value = {
      x: pan.value.x - (ev.shiftKey && !ev.deltaX ? ev.deltaY : ev.deltaX) * unit,
      y: pan.value.y - (ev.shiftKey && !ev.deltaX ? 0 : ev.deltaY) * unit,
    }
  }
}

interface PointerPoint { x: number; y: number }
type CanvasGesture =
  | { kind: 'pan'; id: number; start: PointerPoint; origin: PointerPoint }
  | { kind: 'node'; id: number; name: string; start: PointerPoint; origin: ErPosition }
  | { kind: 'pinch'; distance: number; zoom: number; world: PointerPoint }
  | { kind: 'tap' }
const pointers = new Map<number, PointerPoint>()
const captures = new Set<number>()
let gesture: CanvasGesture | null = null
let gestureMoved = false
let suppressClickUntil = 0

function pinchPoints() {
  const [a, b] = [...pointers.values()]
  if (!a || !b || !viewport.value) return null
  const rect = viewport.value.getBoundingClientRect()
  return { center: { x: (a.x + b.x) / 2 - rect.left, y: (a.y + b.y) / 2 - rect.top }, distance: Math.hypot(b.x - a.x, b.y - a.y) }
}
function startPinch() {
  const points = pinchPoints()
  if (!points) return
  gesture = {
    kind: 'pinch', distance: Math.max(1, points.distance), zoom: zoom.value,
    world: { x: (points.center.x - pan.value.x) / zoom.value, y: (points.center.y - pan.value.y) / zoom.value },
  }
  gestureMoved = true
  isPanning.value = true
}
function capturePointer(id: number) {
  try { viewport.value?.setPointerCapture(id); captures.add(id) } catch { /* A released pointer no longer needs capture. */ }
}
function releasePointer(id: number) {
  if (!captures.delete(id)) return
  try { viewport.value?.releasePointerCapture(id) } catch { /* The browser may already have released capture on cancellation. */ }
}
function onCanvasPointerDown(ev: PointerEvent) {
  if (ev.button !== 0 && ev.button !== 1) return
  if (!pointers.size) {
    gestureMoved = false
    suppressClickUntil = 0
    window.addEventListener('pointermove', onCanvasPointerMove)
    window.addEventListener('pointerup', onCanvasPointerEnd)
    window.addEventListener('pointercancel', cancelGestures)
    window.addEventListener('blur', cancelGestures)
  }
  const point = { x: ev.clientX, y: ev.clientY }
  pointers.set(ev.pointerId, point)
  if (pointers.size >= 2) {
    ev.preventDefault()
    for (const id of pointers.keys()) capturePointer(id)
    startPinch()
    return
  }
  const target = ev.target as Element | null
  const header = target?.closest<HTMLElement>('[data-er-drag]')
  const name = header?.dataset.erDrag
  if (ev.button === 0 && target?.closest('button')) {
    // Delay capture on the table link so a tap still opens it, while a drag moves the node.
    gesture = name && positions.value[name]
      ? { kind: 'node', id: ev.pointerId, name, start: point, origin: { ...positions.value[name] } }
      : { kind: 'tap' }
    return
  }
  ev.preventDefault()
  capturePointer(ev.pointerId)
  if (ev.button === 0 && name && positions.value[name]) {
    gesture = { kind: 'node', id: ev.pointerId, name, start: point, origin: { ...positions.value[name] } }
  } else {
    gesture = { kind: 'pan', id: ev.pointerId, start: point, origin: { ...pan.value } }
    isPanning.value = true
  }
}
function onCanvasPointerMove(ev: PointerEvent) {
  if (!pointers.has(ev.pointerId) || !gesture) return
  pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY })
  if (gesture.kind === 'tap') return
  ev.preventDefault()
  if (gesture.kind === 'pinch') {
    const points = pinchPoints()
    if (!points) return
    zoom.value = clampZoom(gesture.zoom * points.distance / gesture.distance)
    pan.value = { x: points.center.x - gesture.world.x * zoom.value, y: points.center.y - gesture.world.y * zoom.value }
    return
  }
  if (ev.pointerId !== gesture.id) return
  const dx = ev.clientX - gesture.start.x, dy = ev.clientY - gesture.start.y
  if (!gestureMoved && Math.hypot(dx, dy) < 4) return
  gestureMoved = true
  if (!captures.has(ev.pointerId)) capturePointer(ev.pointerId)
  if (gesture.kind === 'pan') {
    pan.value = { x: gesture.origin.x + dx, y: gesture.origin.y + dy }
  } else {
    positions.value = { ...positions.value, [gesture.name]: {
      x: Math.max(12, Math.round(gesture.origin.x + dx / zoom.value)),
      y: Math.max(12, Math.round(gesture.origin.y + dy / zoom.value)),
    } }
  }
}
function onCanvasPointerEnd(ev: PointerEvent) {
  if (!pointers.delete(ev.pointerId)) return
  if (gestureMoved) suppressClickUntil = Date.now() + 400
  releasePointer(ev.pointerId)
  if (!pointers.size) { cancelGestures(); return }
  if (pointers.size >= 2) { startPinch(); return }
  // After pinching, the remaining finger pans; it must not resume moving a table.
  const [id, point] = [...pointers][0]!
  gesture = { kind: 'pan', id, start: point, origin: { ...pan.value } }
  isPanning.value = true
}
function cancelGestures() {
  if (gestureMoved) suppressClickUntil = Date.now() + 400
  pointers.clear()
  for (const id of captures) releasePointer(id)
  gesture = null
  trackpadGesture = null
  isPanning.value = false
  window.removeEventListener('pointermove', onCanvasPointerMove)
  window.removeEventListener('pointerup', onCanvasPointerEnd)
  window.removeEventListener('pointercancel', cancelGestures)
  window.removeEventListener('blur', cancelGestures)
}
function onCanvasClick(ev: MouseEvent) {
  if (Date.now() >= suppressClickUntil) return
  ev.preventDefault()
  ev.stopPropagation()
}

interface TrackpadGestureEvent extends Event { scale: number; clientX: number; clientY: number }
let trackpadGesture: { zoom: number; anchor: PointerPoint } | null = null
function onTrackpadGestureStart(event: Event) {
  const element = viewport.value
  if (!element) return
  event.preventDefault()
  if (pointers.size >= 2) return
  window.addEventListener('blur', cancelGestures)
  const ev = event as TrackpadGestureEvent
  const rect = element.getBoundingClientRect()
  trackpadGesture = {
    zoom: zoom.value,
    anchor: ev.clientX || ev.clientY ? { x: ev.clientX - rect.left, y: ev.clientY - rect.top } : { x: element.clientWidth / 2, y: element.clientHeight / 2 },
  }
}
function onTrackpadGestureChange(event: Event) {
  if (!trackpadGesture) return
  event.preventDefault()
  const scale = (event as TrackpadGestureEvent).scale
  if (Number.isFinite(scale) && scale > 0) zoomAt(trackpadGesture.zoom * scale, trackpadGesture.anchor)
}
function onTrackpadGestureEnd() {
  trackpadGesture = null
  if (!pointers.size) window.removeEventListener('blur', cancelGestures)
}
onBeforeUnmount(cancelGestures)

function download(blob: Blob, extension: string) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `schema-er.${extension}`
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  // Browsers may consume the download URL after the click handler returns.
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
async function exportDiagram(format: 'svg' | 'png') {
  if (!root.value || exporting.value || !props.tables.length) return
  exporting.value = true
  exportMessage.value = ''
  try {
    const styles = getComputedStyle(root.value)
    const token = (name: string) => styles.getPropertyValue(`--${name}`).trim()
    const palette = { background: token('bg'), surface: token('surface'), header: token('surface-2'), line: token('line-2'), ink: token('ink'), muted: token('ink-2'), accent: token('accent') }
    const background = exportBackground.value === 'transparent' ? null : exportBackground.value === 'solid' ? solidColor.value : palette.background
    const svg = renderErSvg(props.tables, positions.value, palette, background)
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' })
    if (format === 'svg') { download(blob, 'svg'); exportMessage.value = '已导出 SVG，可无损缩放'; return }
    const size = getErPngSize(canvasBounds.value.width, canvasBounds.value.height)
    const canvas = document.createElement('canvas')
    canvas.width = size.width
    canvas.height = size.height
    const context = canvas.getContext('2d')
    if (!context) throw new Error('浏览器无法创建图片画布，请导出 SVG')
    const url = URL.createObjectURL(blob)
    try {
      const image = new Image()
      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve()
        image.onerror = () => reject(new Error('图片生成失败，请尝试导出 SVG'))
        image.src = url
      })
      context.drawImage(image, 0, 0, size.width, size.height)
      const png = await new Promise<Blob>((resolve, reject) => canvas.toBlob((data) => data ? resolve(data) : reject(new Error('PNG 生成失败，请导出 SVG')), 'image/png'))
      download(png, 'png')
      exportMessage.value = `已导出 PNG · ${size.width} × ${size.height}${size.scale < 3 ? '（大图已自动调整分辨率，SVG 可无损缩放）' : ' · 3 倍清晰度'}`
    } finally { URL.revokeObjectURL(url); canvas.width = 0; canvas.height = 0 }
  } catch (error) {
    exportMessage.value = error instanceof Error ? error.message : '导出失败，请重试'
  } finally { exporting.value = false }
}
</script>

<template>
  <div ref="root" class="flex h-full min-h-[440px] flex-col overflow-hidden rounded-xl border border-line bg-surface lg:min-h-0">
    <!-- Toolbar -->
    <div class="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-line bg-surface-2/50 px-4 py-2.5">
      <div class="flex items-center gap-3 text-[0.7813rem] text-ink-2">
        <span>共 <strong class="font-mono text-ink">{{ tables.length }}</strong> 张表</span>
        <span>·</span>
        <span><strong class="font-mono text-ink">{{ edges.length }}</strong> 条外键关系</span>
        <span class="hidden text-ink-3 sm:inline">（拖表头移动节点，点击表名浏览）</span>
      </div>
      <div class="flex flex-wrap items-center gap-1.5">
        <div class="relative flex items-center">
          <Search :size="13" class="pointer-events-none absolute left-2.5 text-ink-3" />
          <input v-model="search" type="search" aria-label="搜索定位表" placeholder="搜索表名" class="w-40 rounded-lg border border-line bg-surface py-1.5 pl-8 pr-2 text-[0.75rem] text-ink outline-none focus:border-accent" @keydown.enter.prevent="focusSearchResult($event.shiftKey ? -1 : 1)" />
        </div>
        <template v-if="search.trim()">
          <span class="text-[0.6875rem] text-ink-3" aria-live="polite">{{ searchMatches.length ? `${searchIndex + 1}/${searchMatches.length}` : '无匹配' }}</span>
          <button type="button" aria-label="上一个匹配表" :disabled="!searchMatches.length" class="p-1 text-ink-2 disabled:opacity-40" @click="focusSearchResult(-1)"><ChevronLeft :size="14" /></button>
          <button type="button" aria-label="下一个匹配表" :disabled="!searchMatches.length" class="p-1 text-ink-2 disabled:opacity-40" @click="focusSearchResult(1)"><ChevronRight :size="14" /></button>
        </template>
        <button
          type="button"
          class="rounded-lg border border-line bg-surface p-1.5 text-ink-2 transition-colors hover:border-accent/40 hover:text-ink"
          title="缩小"
          @click="zoomAt(zoom - 0.1)"
        >
          <ZoomOut :size="14" />
        </button>
        <button type="button" title="还原 100% 缩放" class="min-w-12 text-center font-mono text-[0.75rem] text-ink-2 hover:text-ink" @click="zoomAt(1)">{{ Math.round(zoom * 100) }}%</button>
        <button
          type="button"
          class="rounded-lg border border-line bg-surface p-1.5 text-ink-2 transition-colors hover:border-accent/40 hover:text-ink"
          title="放大"
          @click="zoomAt(zoom + 0.1)"
        >
          <ZoomIn :size="14" />
        </button>
        <button type="button" title="适应画布" class="rounded-lg border border-line bg-surface p-1.5 text-ink-2 transition-colors hover:border-accent/40 hover:text-ink" @click="fitToView"><Maximize2 :size="14" /></button>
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

    <div class="flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line px-4 py-2">
      <span class="text-[0.6875rem] text-ink-3" title="1:1 表示引用端外键具有唯一约束，允许为空时不保证关联必定存在">箭头指向被引用表 · 基数顺序：被引用表 → 引用表</span>
      <div class="flex flex-wrap items-center gap-2">
        <span class="relative inline-flex items-center">
          <select v-model="exportBackground" aria-label="导出背景" class="sqlite-select">
            <option value="theme">主题背景</option><option value="transparent">透明背景</option><option value="solid">纯色背景</option>
          </select>
          <ChevronDown class="sqlite-select-chevron" aria-hidden="true" />
        </span>
        <input v-if="exportBackground === 'solid'" v-model="solidColor" type="color" aria-label="导出背景颜色" class="h-8 w-8 cursor-pointer rounded border border-line bg-surface p-1" />
        <button v-for="format in (['svg', 'png'] as const)" :key="format" type="button" :disabled="exporting || !tables.length" class="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[0.75rem] text-ink-2 hover:border-accent/40 disabled:opacity-40" @click="exportDiagram(format)">
          <Download :size="13" />{{ format === 'svg' ? '导出 SVG' : '高清 PNG' }}
        </button>
      </div>
      <p class="w-full text-[0.6875rem] text-ink-3">拖拽空白处平移 · 触控双指移动 / 捏合缩放 · 触控板双指滚动平移 · Ctrl/⌘ + 滚轮缩放</p>
      <p v-if="exportMessage" role="status" class="w-full text-[0.75rem] text-ink-2">{{ exportMessage }}</p>
    </div>

    <!-- Canvas -->
    <div v-if="tables.length === 0" class="flex min-h-0 flex-1 items-center justify-center px-6 py-16 text-center text-[0.875rem] text-ink-3">
      当前数据库中没有数据表，无法生成 ER 关系图。
    </div>

    <div
      v-else
      ref="viewport"
      class="relative min-h-0 flex-1 touch-none overflow-hidden overscroll-none bg-bg/50"
      :class="isPanning ? 'cursor-grabbing select-none' : 'cursor-grab'"
      aria-label="ER 关系图画布"
      :style="{ backgroundImage: 'radial-gradient(var(--dot) 1.2px, transparent 1.2px)', backgroundSize: `${18 * zoom}px ${18 * zoom}px`, backgroundPosition: `${pan.x}px ${pan.y}px` }"
      @pointerdown.capture="onCanvasPointerDown"
      @click.capture="onCanvasClick"
      @wheel.prevent.stop="onCanvasWheel"
    >
      <div
        class="absolute left-0 top-0 origin-top-left will-change-transform"
        :style="{
          width: `${canvasBounds.width}px`,
          height: `${canvasBounds.height}px`,
          transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
        }"
      >
        <!-- SVG FK Relation Curves -->
        <svg class="pointer-events-none absolute inset-0 h-full w-full">
          <defs>
            <marker :id="`${markerId}-arrow`" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="var(--line-2)" />
            </marker>
            <marker :id="`${markerId}-active`" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="var(--accent)" />
            </marker>
          </defs>
          <g v-for="edge in edges" :key="edge.key">
            <title>{{ edge.description }}</title>
            <path
              :d="edge.path"
              fill="none"
              :stroke="isHighlightedEdge(edge) ? 'var(--accent)' : 'var(--line-2)'"
              :stroke-width="isHighlightedEdge(edge) ? 2.2 : 1.5"
              :stroke-opacity="(hoveredTable || focusedTable) && !isHighlightedEdge(edge) ? 0.28 : 0.9"
              :marker-end="`url(#${markerId}-${isHighlightedEdge(edge) ? 'active' : 'arrow'})`"
            />
            <g class="pointer-events-auto" :opacity="(hoveredTable || focusedTable) && !isHighlightedEdge(edge) ? 0.35 : 1">
              <rect :x="edge.labelX - edge.labelWidth / 2" :y="edge.labelY - 23" :width="edge.labelWidth" height="46" rx="7" fill="var(--surface)" :stroke="isHighlightedEdge(edge) ? 'var(--accent)' : 'var(--line)'" />
              <text :x="edge.labelX" :y="edge.labelY - 5" text-anchor="middle" fill="var(--ink)" font-size="12" font-weight="600">{{ edge.cardinality }}</text>
              <text :x="edge.labelX" :y="edge.labelY + 12" text-anchor="middle" fill="var(--ink-2)" font-size="10">ON DELETE {{ edge.onDelete }}</text>
            </g>
          </g>
        </svg>

        <!-- Table Cards -->
        <div
          v-for="t in tables"
          :key="t.name"
          class="absolute overflow-hidden rounded-xl border bg-surface shadow-card transition-opacity"
          :class="[
            t.name === (focusedTable ?? activeTable) ? 'border-accent/60 ring-2 ring-accent/15' : 'border-line',
            isDimmedTable(t.name) ? 'opacity-45' : 'opacity-100',
          ]"
          :style="{
            width: `${CARD_WIDTH}px`,
            left: `${positions[t.name]?.x ?? 24}px`,
            top: `${positions[t.name]?.y ?? 24}px`,
            paddingBottom: '10px',
            minHeight: `${erCardHeight(t)}px`,
          }"
          @mouseenter="hoveredTable = t.name"
          @mouseleave="hoveredTable = null"
        >
          <!-- Card Header (draggable) -->
          <div
            class="flex h-[38px] touch-none select-none cursor-grab items-center justify-between gap-2 border-b border-line bg-surface-2/80 px-3 active:cursor-grabbing"
            :data-er-drag="t.name"
          >
            <button
              type="button"
              class="truncate font-mono text-[0.8125rem] font-semibold text-ink hover:text-accent-ink"
              title="点击浏览该表数据"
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
