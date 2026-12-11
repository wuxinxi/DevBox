<script setup lang="ts">
import { computed } from 'vue'
import { ChevronDown, Filter, FolderPlus, Plus, Trash2, X } from 'lucide-vue-next'
import type { ColumnInfo, FilterGroup, FilterOperator } from './types'

const props = withDefaults(
  defineProps<{
    group: FilterGroup
    columns: ColumnInfo[]
    filterOps: { value: FilterOperator; label: string }[]
    depth?: number
    hasActiveFilter?: boolean
  }>(),
  { depth: 0, hasActiveFilter: false },
)

const emit = defineEmits<{
  apply: []
  reset: []
  removeSelf: []
}>()

const isCompactSingleRule = computed(
  () => props.depth === 0 && props.group.items.length === 1 && props.group.items[0]?.kind === 'rule',
)

function defaultColName(): string {
  return props.columns[0]?.name ?? '__all__'
}

function toggleMode() {
  props.group.mode = props.group.mode === 'and' ? 'or' : 'and'
}

function addRule() {
  const col = isCompactSingleRule.value ? defaultColName() : '__all__'
  props.group.items.push({ kind: 'rule', col, op: 'contains', val: '' })
}

function addSubGroup() {
  if (props.depth >= 2) return
  props.group.items.push({
    kind: 'group',
    mode: props.group.mode === 'and' ? 'or' : 'and',
    items: [{ kind: 'rule', col: defaultColName(), op: 'contains', val: '' }],
  })
}

function removeItem(idx: number) {
  if (props.depth === 0 && props.group.items.length <= 1) {
    props.group.items = [{ kind: 'rule', col: '__all__', op: 'contains', val: '' }]
    return
  }
  props.group.items.splice(idx, 1)
  if (props.depth > 0 && props.group.items.length === 0) {
    emit('removeSelf')
  }
}
</script>

<template>
  <!-- Compact single-row mode when root has 1 rule -->
  <div v-if="isCompactSingleRule && group.items[0]?.kind === 'rule'" class="flex flex-1 flex-wrap items-center gap-2">
    <div class="flex items-center gap-1.5 text-ink-3">
      <Filter :size="14" />
    </div>

    <div class="relative inline-flex items-center">
      <select
        v-model="group.items[0].col"
        class="cursor-pointer appearance-none rounded-lg border border-line bg-surface-2/60 py-1.5 pl-2.5 pr-8 font-mono text-[0.75rem] text-ink transition-colors focus:border-accent focus:outline-none"
      >
        <option value="__all__">全部列</option>
        <option v-for="col in columns" :key="col.name" :value="col.name">
          {{ col.name }}
        </option>
      </select>
      <ChevronDown :size="13" class="pointer-events-none absolute right-2.5 text-ink-3" />
    </div>

    <div class="relative inline-flex items-center">
      <select
        v-model="group.items[0].op"
        class="cursor-pointer appearance-none rounded-lg border border-line bg-surface-2/60 py-1.5 pl-2.5 pr-8 text-[0.75rem] text-ink transition-colors focus:border-accent focus:outline-none"
      >
        <option v-for="op in filterOps" :key="op.value" :value="op.value">{{ op.label }}</option>
      </select>
      <ChevronDown :size="13" class="pointer-events-none absolute right-2.5 text-ink-3" />
    </div>

    <input
      v-if="group.items[0].op !== 'isNull' && group.items[0].op !== 'notNull'"
      v-model="group.items[0].val"
      type="text"
      placeholder="输入筛选值，回车应用…"
      class="min-w-[110px] flex-1 rounded-lg border border-line bg-bg/50 px-2.5 py-1.5 text-[0.7813rem] text-ink placeholder:text-ink-3 focus:border-accent focus:outline-none sm:max-w-[200px]"
    />

    <button
      type="button"
      class="inline-flex items-center gap-1 rounded-lg border border-dashed border-line-2 px-2.5 py-1.5 text-[0.7188rem] text-ink-2 transition-colors hover:border-accent/40 hover:text-accent-ink"
      title="新增筛选条件"
      @click="addRule"
    >
      <Plus :size="12" />
      条件
    </button>

    <button
      type="button"
      class="inline-flex items-center gap-1 rounded-lg border border-dashed border-line-2 px-2.5 py-1.5 text-[0.7188rem] text-ink-2 transition-colors hover:border-blue/40 hover:text-blue"
      title="新增嵌套条件组（支持混合 AND / OR）"
      @click="addSubGroup"
    >
      <FolderPlus :size="12" />
      条件组
    </button>

    <button
      type="submit"
      class="rounded-lg border border-line bg-surface-2 px-3 py-1.5 text-[0.75rem] font-medium text-ink transition-colors hover:border-accent/40 hover:text-accent-ink"
    >
      筛选
    </button>

    <button
      v-if="hasActiveFilter"
      type="button"
      class="rounded-lg px-2 py-1.5 text-[0.75rem] text-ink-3 hover:text-ink"
      @click="emit('reset')"
    >
      重置
    </button>
  </div>

  <!-- Multi-rule / nested group tree -->
  <div
    v-else
    class="w-full space-y-1.5 rounded-xl border p-2"
    :class="
      depth === 0
        ? 'max-h-[168px] overflow-y-auto border-line bg-bg/40'
        : group.mode === 'and'
          ? 'border-accent/25 bg-accent-soft/15'
          : 'border-blue/25 bg-blue-soft/15'
    "
  >
    <!-- Group Header -->
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div class="flex flex-wrap items-center gap-1.5">
        <Filter v-if="depth === 0" :size="13" class="text-ink-3" />
        <button
          type="button"
          class="rounded-md border px-2 py-0.5 font-mono text-[0.6875rem] font-semibold transition-colors"
          :class="
            group.mode === 'and'
              ? 'border-accent/35 bg-accent-soft text-accent-ink hover:border-accent'
              : 'border-blue/35 bg-blue-soft text-blue hover:border-blue'
          "
          title="点击切换该组内条件连接方式 (AND / OR)"
          @click="toggleMode"
        >
          {{ group.mode === 'and' ? '满足全部 AND' : '满足任一 OR' }}
        </button>

        <button
          type="button"
          class="inline-flex items-center gap-1 rounded-md border border-dashed border-line-2 bg-surface px-2 py-0.5 text-[0.6875rem] text-ink-2 transition-colors hover:border-accent/40 hover:text-accent-ink"
          @click="addRule"
        >
          <Plus :size="11" />
          条件
        </button>

        <button
          v-if="depth < 2"
          type="button"
          class="inline-flex items-center gap-1 rounded-md border border-dashed border-line-2 bg-surface px-2 py-0.5 text-[0.6875rem] text-ink-2 transition-colors hover:border-blue/40 hover:text-blue"
          @click="addSubGroup"
        >
          <FolderPlus :size="11" />
          子组
        </button>
      </div>

      <div class="flex items-center gap-1.5">
        <template v-if="depth === 0">
          <button
            type="submit"
            class="rounded-lg bg-accent-fill px-3 py-1 text-[0.7188rem] font-semibold text-white shadow-sm hover:brightness-110"
          >
            应用筛选
          </button>
          <button
            type="button"
            class="rounded-lg px-2 py-1 text-[0.7188rem] text-ink-3 hover:text-ink"
            @click="emit('reset')"
          >
            重置
          </button>
        </template>
        <button
          v-else
          type="button"
          class="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[0.6875rem] text-ink-3 transition-colors hover:bg-danger-soft hover:text-danger"
          title="移除此条件组"
          @click="emit('removeSelf')"
        >
          <Trash2 :size="11" />
          删组
        </button>
      </div>
    </div>

    <!-- Group Children -->
    <div
      class="space-y-2 border-l-2 pl-2.5"
      :class="group.mode === 'and' ? 'border-accent/30' : 'border-blue/30'"
    >
      <div v-for="(item, idx) in group.items" :key="idx" class="flex items-start gap-2">
        <span
          class="mt-2 w-7 shrink-0 text-center font-mono text-[0.625rem] font-semibold uppercase"
          :class="idx === 0 ? 'text-ink-3' : group.mode === 'and' ? 'text-accent-ink' : 'text-blue'"
        >
          {{ idx === 0 ? '当' : group.mode }}
        </span>

        <!-- Rule Row -->
        <div v-if="item.kind === 'rule'" class="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
          <div class="relative inline-flex items-center">
            <select
              v-model="item.col"
              class="cursor-pointer appearance-none rounded-lg border border-line bg-surface py-1 pl-2.5 pr-7 font-mono text-[0.75rem] text-ink transition-colors focus:border-accent focus:outline-none"
            >
              <option value="__all__">全部列</option>
              <option v-for="col in columns" :key="col.name" :value="col.name">
                {{ col.name }}
              </option>
            </select>
            <ChevronDown :size="12" class="pointer-events-none absolute right-2 text-ink-3" />
          </div>

          <div class="relative inline-flex items-center">
            <select
              v-model="item.op"
              class="cursor-pointer appearance-none rounded-lg border border-line bg-surface py-1 pl-2.5 pr-7 text-[0.75rem] text-ink transition-colors focus:border-accent focus:outline-none"
            >
              <option v-for="op in filterOps" :key="op.value" :value="op.value">{{ op.label }}</option>
            </select>
            <ChevronDown :size="12" class="pointer-events-none absolute right-2 text-ink-3" />
          </div>

          <input
            v-if="item.op !== 'isNull' && item.op !== 'notNull'"
            v-model="item.val"
            type="text"
            placeholder="输入筛选值…"
            class="min-w-[110px] flex-1 rounded-lg border border-line bg-surface px-2.5 py-1 text-[0.75rem] text-ink placeholder:text-ink-3 focus:border-accent focus:outline-none sm:max-w-[200px]"
          />

          <button
            type="button"
            class="rounded-md p-1 text-ink-3 transition-colors hover:bg-danger-soft hover:text-danger"
            title="删除此条件"
            @click="removeItem(idx)"
          >
            <X :size="13" />
          </button>
        </div>

        <!-- Nested Child Group -->
        <FilterGroupBuilder
          v-else
          :group="item"
          :columns="columns"
          :filter-ops="filterOps"
          :depth="depth + 1"
          @remove-self="removeItem(idx)"
          @apply="emit('apply')"
        />
      </div>
    </div>
  </div>
</template>
