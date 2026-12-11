<script setup lang="ts">
import { ArrowRight, Copy, KeyRound, Link2, Loader2, X } from 'lucide-vue-next'
import type { ColumnInfo, SqlScalar } from './types'
import { formatBytes, isBlob, tryFormatEpochHint, tryFormatJsonString } from './exporters'
import { stringifySqlJson } from './values'
import { useCopy } from '@/core/composables/useCopy'

const props = defineProps<{
  open: boolean
  loading: boolean
  error: string
  sourceLabel: string
  targetTable: string
  targetColumn: string
  lookupValue: SqlScalar
  columns: ColumnInfo[]
  rows: SqlScalar[][]
}>()

const emit = defineEmits<{
  close: []
  jumpToTarget: [payload: { table: string; column: string; value: string }]
}>()

const { copy } = useCopy()

function copyRecord(row: SqlScalar[]) {
  const obj: Record<string, unknown> = {}
  props.columns.forEach((col, i) => {
    const v = row[i] ?? null
    obj[col.name] = v instanceof Uint8Array ? `[BLOB ${v.byteLength} bytes]` : v
  })
  copy(stringifySqlJson(obj), `已复制 ${props.targetTable} 记录 JSON`)
}

function handleJump() {
  if (props.lookupValue === null || props.lookupValue instanceof Uint8Array) return
  emit('jumpToTarget', {
    table: props.targetTable,
    column: props.targetColumn,
    value: String(props.lookupValue),
  })
}
</script>

<template>
  <Teleport to="body">
    <Transition name="fade-in">
      <div
        v-if="open"
        class="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4 backdrop-blur-[1.5px]"
        @click.self="emit('close')"
      >
        <div
          class="flex max-h-[82vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl"
          role="dialog"
          aria-label="外键关联记录预览"
        >
          <!-- Header -->
          <div class="flex shrink-0 items-center justify-between gap-3 border-b border-line bg-surface-2/50 px-5 py-3.5">
            <div class="min-w-0 flex-1">
              <div class="flex items-center gap-2">
                <span class="inline-flex h-6 w-6 items-center justify-center rounded-md bg-blue-soft text-blue">
                  <Link2 :size="13" />
                </span>
                <h3 class="truncate font-display text-[0.9375rem] font-semibold text-ink">
                  外键穿透预览 · {{ targetTable }}
                </h3>
              </div>
              <p class="mt-0.5 truncate font-mono text-[0.7188rem] text-ink-3">
                {{ sourceLabel }} → {{ targetTable }}.{{ targetColumn }} =
                {{ lookupValue === null ? 'NULL' : isBlob(lookupValue) ? '[BLOB]' : String(lookupValue) }}
              </p>
            </div>
            <button
              type="button"
              class="rounded-lg p-1.5 text-ink-3 transition-colors hover:bg-surface-2 hover:text-ink"
              @click="emit('close')"
            >
              <X :size="16" />
            </button>
          </div>

          <!-- Body -->
          <div class="min-h-0 flex-1 overflow-y-auto p-5">
            <div v-if="loading" class="flex items-center justify-center gap-2 py-10 text-[0.8438rem] text-ink-2">
              <Loader2 :size="16" class="animate-spin text-accent" />
              <span>正在读取关联记录…</span>
            </div>

            <div
              v-else-if="error"
              class="rounded-xl border border-danger/30 bg-danger-soft px-4 py-3 text-[0.8125rem] text-danger"
            >
              {{ error }}
            </div>

            <div v-else-if="rows.length === 0" class="py-10 text-center text-[0.8438rem] text-ink-3">
              未在目标表 <code class="font-mono">{{ targetTable }}</code> 中找到匹配记录。
            </div>

            <div v-else class="space-y-4">
              <div
                v-for="(row, rIdx) in rows"
                :key="rIdx"
                class="overflow-hidden rounded-xl border border-line bg-bg/50"
              >
                <div class="flex items-center justify-between border-b border-line bg-surface-2/40 px-3.5 py-2">
                  <span class="font-mono text-[0.7188rem] font-semibold text-ink-2">
                    {{ rows.length > 1 ? `匹配记录 #${rIdx + 1}` : `${targetTable} 记录详情` }}
                  </span>
                  <button
                    type="button"
                    class="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-2 py-0.5 text-[0.6875rem] text-ink-2 hover:border-accent/40 hover:text-ink"
                    @click="copyRecord(row)"
                  >
                    <Copy :size="11" />
                    复制 JSON
                  </button>
                </div>

                <div class="divide-y divide-line/60">
                  <div
                    v-for="(col, cIdx) in columns"
                    :key="col.name"
                    class="grid grid-cols-[140px_minmax(0,1fr)] gap-3 px-3.5 py-2 text-[0.7813rem]"
                  >
                    <div class="flex min-w-0 items-center gap-1.5 font-mono text-ink-2">
                      <KeyRound v-if="col.pk > 0" :size="11" class="shrink-0 text-amber" />
                      <span class="truncate" :class="{ 'font-semibold text-ink': col.name === targetColumn }">
                        {{ col.name }}
                      </span>
                    </div>

                    <div class="min-w-0 font-mono">
                      <span v-if="row[cIdx] === null" class="italic text-ink-3">NULL</span>
                      <span v-else-if="isBlob(row[cIdx]!)" class="text-blue">
                        [BLOB · {{ formatBytes((row[cIdx] as Uint8Array).byteLength) }}]
                      </span>
                      <div v-else class="space-y-1">
                        <pre
                          v-if="tryFormatJsonString(row[cIdx]!)"
                          class="max-h-36 overflow-auto rounded-lg border border-teal/20 bg-teal-soft/25 p-2 text-[0.7188rem] text-ink"
                        >{{ tryFormatJsonString(row[cIdx]!) }}</pre>
                        <span v-else class="break-all text-ink">{{ String(row[cIdx]) }}</span>
                        <p
                          v-if="tryFormatEpochHint(row[cIdx]!)"
                          class="text-[0.6875rem] text-teal"
                        >
                          {{ tryFormatEpochHint(row[cIdx]!) }}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <!-- Footer -->
          <div class="flex shrink-0 items-center justify-between gap-2 border-t border-line bg-surface px-5 py-3">
            <button
              type="button"
              class="rounded-lg border border-line bg-surface px-3.5 py-1.5 text-[0.7813rem] text-ink-2 hover:bg-surface-2 hover:text-ink"
              @click="emit('close')"
            >
              关闭
            </button>
            <button
              v-if="lookupValue !== null && !isBlob(lookupValue)"
              type="button"
              class="inline-flex items-center gap-1.5 rounded-lg bg-accent-fill px-4 py-1.5 text-[0.7813rem] font-semibold text-white shadow-sm hover:brightness-110"
              @click="handleJump"
            >
              <span>跳转到 {{ targetTable }} 定位</span>
              <ArrowRight :size="14" />
            </button>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>
