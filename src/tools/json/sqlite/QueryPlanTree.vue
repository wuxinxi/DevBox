<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { AlertTriangle, CheckCircle2, ChevronDown, Cpu, GitBranch, Plus, Zap } from 'lucide-vue-next'
import type { QueryPlanNode, QueryPlanStatement } from './types'

const props = defineProps<{
  statements: QueryPlanStatement[]
  durationMs: number
}>()

const emit = defineEmits<{
  suggestIndex: [tableName: string]
}>()

const activeStmtIdx = ref(0)
const collapsedIds = ref(new Set<number>())
watch(activeStmtIdx, () => { collapsedIds.value = new Set() })

watch(
  () => props.statements,
  () => {
    activeStmtIdx.value = 0
    collapsedIds.value = new Set()
  },
)

const activeStatement = computed(() => props.statements[activeStmtIdx.value] ?? null)

interface TreeRow {
  node: QueryPlanNode
  depth: number
}

const treeRows = computed<TreeRow[]>(() => {
  const nodes = activeStatement.value?.nodes ?? []
  if (nodes.length === 0) return []

  const byId = new Map<number, QueryPlanNode>(nodes.map((n) => [n.id, n]))
  const depthMemo = new Map<number, number>()

  function getDepth(id: number, visited = new Set<number>()): number {
    if (depthMemo.has(id)) return depthMemo.get(id)!
    const n = byId.get(id)
    if (!n || n.parent === 0 || !byId.has(n.parent) || visited.has(id)) {
      depthMemo.set(id, 0)
      return 0
    }
    visited.add(id)
    const d = getDepth(n.parent, visited) + 1
    depthMemo.set(id, d)
    return d
  }

  const ordered: TreeRow[] = []
  const seen = new Set<number>()
  function append(node: QueryPlanNode, depth: number) {
    if (seen.has(node.id)) return
    seen.add(node.id)
    ordered.push({ node, depth })
    if (!collapsedIds.value.has(node.id)) {
      for (const child of nodes.filter((n) => n.parent === node.id)) append(child, depth + 1)
    }
  }
  for (const node of nodes.filter((n) => !byId.has(n.parent) || n.parent === n.id)) append(node, 0)
  // Native plans are acyclic, but keep malformed input from hiding the whole tree.
  if (!ordered.length) return nodes.map((node) => ({
    node,
    depth: getDepth(node.id),
  }))
  return ordered
})

const summary = computed(() => {
  const nodes = activeStatement.value?.nodes ?? []
  return {
    search: nodes.filter((n) => n.kind === 'search').length,
    scan: nodes.filter(isFullTableScan).length,
    indexScan: nodes.filter((n) => n.kind === 'scan' && n.usesIndex).length,
    temp: nodes.filter((n) => n.kind === 'temp').length,
  }
})

function isFullTableScan(node: QueryPlanNode): boolean {
  return node.kind === 'scan' && Boolean(node.tableName) && !node.usesIndex
}

function hasChildren(node: QueryPlanNode): boolean {
  return activeStatement.value?.nodes.some((n) => n.parent === node.id && n.id !== node.id) ?? false
}

function toggleNode(id: number) {
  const next = new Set(collapsedIds.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  collapsedIds.value = next
}

function kindLabel(node: QueryPlanNode): string {
  switch (node.kind) {
    case 'search':
      return node.isCoveringIndex ? '覆盖索引 SEARCH' : '条件检索 SEARCH'
    case 'scan':
      return node.usesIndex ? (node.isCoveringIndex ? '覆盖索引扫描 SCAN' : '索引扫描 SCAN') : isFullTableScan(node) ? '全表扫描 SCAN' : '扫描 SCAN'
    case 'temp':
      return '临时排序 TEMP B-TREE'
    case 'compound':
      return '复合/子计划'
    default:
      return '计划节点'
  }
}

function badgeClass(node: QueryPlanNode): string {
  switch (node.kind) {
    case 'search':
      return 'border-teal/35 bg-teal-soft text-teal'
    case 'scan':
      return isFullTableScan(node) ? 'border-amber/40 bg-amber-soft text-amber' : 'border-line bg-surface-2 text-ink-2'
    case 'temp':
      return 'border-violet/35 bg-violet-soft text-violet'
    case 'compound':
      return 'border-blue/35 bg-blue-soft text-blue'
    default:
      return 'border-line bg-surface-2 text-ink-2'
  }
}

function cardBorderClass(node: QueryPlanNode): string {
  switch (node.kind) {
    case 'search':
      return 'border-teal/25 bg-teal-soft/15'
    case 'scan':
      return isFullTableScan(node) ? 'border-amber/35 bg-amber-soft/20' : 'border-line bg-bg/50'
    case 'temp':
      return 'border-violet/25 bg-violet-soft/15'
    default:
      return 'border-line bg-bg/50'
  }
}
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col overflow-hidden">
    <!-- Top Summary Bar -->
    <div class="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-line bg-surface-2/40 px-3.5 py-2">
      <div class="flex flex-wrap items-center gap-2">
        <span class="font-mono text-[0.75rem] text-teal">
          执行计划 · {{ durationMs }} ms
        </span>

        <span class="inline-flex items-center gap-1 rounded bg-teal-soft px-2 py-0.5 font-mono text-[0.6875rem] text-teal">
          <CheckCircle2 :size="11" />
          条件检索 {{ summary.search }}
        </span>

        <span v-if="summary.indexScan" class="rounded bg-teal-soft px-2 py-0.5 font-mono text-[0.6875rem] text-teal">索引扫描 {{ summary.indexScan }}</span>

        <span
          class="inline-flex items-center gap-1 rounded px-2 py-0.5 font-mono text-[0.6875rem]"
          :class="summary.scan > 0 ? 'bg-amber-soft text-amber' : 'bg-surface-2 text-ink-3'"
        >
          <AlertTriangle :size="11" />
          全表扫描 {{ summary.scan }}
        </span>

        <span
          v-if="summary.temp > 0"
          class="inline-flex items-center gap-1 rounded bg-violet-soft px-2 py-0.5 font-mono text-[0.6875rem] text-violet"
        >
          <Cpu :size="11" />
          临时 B-Tree {{ summary.temp }}
        </span>

        <!-- Multi Statement Tabs -->
        <div v-if="statements.length > 1" class="flex items-center gap-1">
          <button
            v-for="(_, idx) in statements"
            :key="idx"
            type="button"
            class="rounded-md px-2 py-0.5 font-mono text-[0.6875rem] transition-colors"
            :class="
              activeStmtIdx === idx
                ? 'bg-accent-fill font-semibold text-white'
                : 'bg-surface text-ink-2 hover:text-ink'
            "
            @click="activeStmtIdx = idx"
          >
            语句 #{{ idx + 1 }}
          </button>
        </div>
      </div>

      <span class="hidden font-mono text-[0.6875rem] text-ink-3 sm:inline">
        基于 SQLite EXPLAIN QUERY PLAN（只读，不修改数据）
      </span>
    </div>

    <!-- Plan Tree Body -->
    <div class="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-3.5">
      <div v-if="activeStatement" class="rounded-lg border border-line bg-bg/50 px-3 py-2 font-mono text-[0.7188rem] text-ink-2">
        <span class="mr-2 font-semibold text-ink-3">SQL:</span>
        <span class="break-all text-ink">{{ activeStatement.sql }}</span>
      </div>

      <div v-if="treeRows.length === 0" class="py-10 text-center text-[0.8125rem] text-ink-3">
        该语句无需读取数据表，因此没有执行计划节点。
      </div>

      <div v-else class="space-y-2">
        <div
          v-for="row in treeRows"
          :key="`${row.node.id}-${row.node.detail}`"
          class="flex items-stretch gap-2"
          :style="{ paddingLeft: `${row.depth * 22}px` }"
        >
          <div v-if="row.depth > 0" class="flex shrink-0 items-center text-line-2">
            <GitBranch :size="14" />
          </div>

          <div
            class="flex flex-1 flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 transition-colors"
            :class="cardBorderClass(row.node)"
          >
            <div class="min-w-0 flex-1 space-y-1">
              <div class="flex flex-wrap items-center gap-1.5">
                <button v-if="hasChildren(row.node)" type="button" class="rounded p-1 text-ink-2 hover:bg-surface-2" :aria-expanded="!collapsedIds.has(row.node.id)" :aria-label="collapsedIds.has(row.node.id) ? '展开子计划' : '收起子计划'" @click="toggleNode(row.node.id)">
                  <ChevronDown :size="13" :class="{ '-rotate-90': collapsedIds.has(row.node.id) }" />
                </button>
                <span class="rounded border px-1.5 py-0.5 font-mono text-[0.6563rem] font-semibold" :class="badgeClass(row.node)">
                  {{ kindLabel(row.node) }}
                </span>

                <span
                  v-if="row.node.tableLabel"
                  class="rounded bg-surface px-1.5 py-0.5 font-mono text-[0.6875rem] font-semibold text-ink"
                >
                  {{ row.node.tableLabel }}
                </span>

                <span
                  v-if="row.node.indexName"
                  class="inline-flex items-center gap-1 rounded bg-teal-soft/70 px-1.5 py-0.5 font-mono text-[0.6875rem] text-teal"
                >
                  <Zap :size="10" />
                  {{ row.node.indexName }}
                </span>
              </div>

              <p class="font-mono text-[0.75rem] leading-relaxed text-ink">
                {{ row.node.detail }}
              </p>
            </div>

            <button
              v-if="isFullTableScan(row.node) && row.node.tableName"
              type="button"
              class="inline-flex shrink-0 items-center gap-1 rounded-lg border border-amber/40 bg-surface px-2.5 py-1 text-[0.7188rem] font-medium text-amber transition-colors hover:bg-amber-soft"
              :title="`为 ${row.node.tableName} 新建索引以优化扫描`"
              @click="emit('suggestIndex', row.node.tableName)"
            >
              <Plus :size="12" />
              新建索引…
            </button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
