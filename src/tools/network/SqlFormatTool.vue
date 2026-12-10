<script setup lang="ts">
import { computed } from 'vue'
import { AlertTriangle, Database, Download, Sparkles, Table2 } from 'lucide-vue-next'
import ToolShell from '@/components/tool-kit/ToolShell.vue'
import IOPanel from '@/components/tool-kit/IOPanel.vue'
import SegmentedControl from '@/components/tool-kit/SegmentedControl.vue'
import ToggleSwitch from '@/components/tool-kit/ToggleSwitch.vue'
import SwapButton from '@/components/tool-kit/SwapButton.vue'
import {
  analyzeSql,
  processSql,
  type SqlDialect,
  type SqlMode,
} from './sql/sqlEngine'
import type { KeywordCase } from 'sql-formatter'
import { getTool } from '@/core/registry/tools'
import { usePersisted } from '@/core/composables/usePersisted'
import { useToast } from '@/core/composables/useToast'

const tool = getTool('sql-format')!
const { toast } = useToast()

const SAMPLE_CTE = `-- 查询近 30 天高价值用户的订单统计
with recent_orders as (select o.id, o.user_id, o.total_amount, o.created_at from orders o where o.status = 'paid' and o.created_at >= now() - interval '30 days') select u.id, u.nickname, count(ro.id) as order_count, sum(ro.total_amount) as total_spent, rank() over (order by sum(ro.total_amount) desc) as spend_rank from users u inner join recent_orders ro on ro.user_id = u.id left join user_profiles up on up.user_id = u.id where u.deleted_at is null group by u.id, u.nickname having sum(ro.total_amount) > 1000 order by total_spent desc limit 20;`

const SAMPLE_DDL = `create table if not exists order_items (id bigint unsigned not null auto_increment primary key, order_id bigint unsigned not null, sku_code varchar(64) not null comment '商品编码', quantity int not null default 1, unit_price decimal(10, 2) not null, created_at timestamp not null default current_timestamp, index idx_order_id (order_id), unique key uk_order_sku (order_id, sku_code)) engine=InnoDB default charset=utf8mb4;`

const SAMPLE_WARN = `-- 演示高危 SQL 静态预警
UPDATE users SET status = 'inactive';
DELETE FROM audit_logs WHERE created_at < '2025-01-01';`

const MODE_OPTS = [
  { value: 'format', label: '美化' },
  { value: 'minify', label: '压缩单行' },
]

const DIALECT_OPTS = [
  { value: 'mysql', label: 'MySQL' },
  { value: 'postgresql', label: 'PostgreSQL' },
  { value: 'sqlite', label: 'SQLite' },
  { value: 'tsql', label: 'T-SQL' },
  { value: 'sql', label: '标准 SQL' },
]

const CASE_OPTS = [
  { value: 'upper', label: '大写' },
  { value: 'lower', label: '小写' },
  { value: 'preserve', label: '原样' },
]

const INDENT_OPTS = [
  { value: '2', label: '2 空格' },
  { value: '4', label: '4 空格' },
]

const state = usePersisted('tool:sql-format', {
  input: SAMPLE_CTE,
  mode: 'format' as SqlMode,
  dialect: 'mysql' as SqlDialect,
  keywordCase: 'upper' as KeywordCase,
  indent: '2',
  stripComments: false,
})

const result = computed(() =>
  processSql(state.input, {
    mode: state.mode,
    dialect: state.dialect,
    keywordCase: state.keywordCase,
    indent: Number(state.indent) || 2,
    stripComments: state.stripComments,
  }),
)

const analysis = computed(() => analyzeSql(state.input))

function swap() {
  if (result.value.output && !result.value.error) {
    state.input = result.value.output
  }
}

function downloadSql() {
  if (!result.value.output) return
  const blob = new Blob([result.value.output], { type: 'application/sql;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = state.mode === 'minify' ? 'query.min.sql' : 'query.formatted.sql'
  a.click()
  URL.revokeObjectURL(url)
  toast(`已导出 ${a.download}`)
}
</script>

<template>
  <ToolShell :tool="tool">
    <!-- Top Controls Row 1 -->
    <div class="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2.5">
      <SegmentedControl v-model="state.mode" :options="MODE_OPTS" />
      <SegmentedControl v-if="state.mode === 'format'" v-model="state.dialect" :options="DIALECT_OPTS" />

      <div class="ml-auto flex flex-wrap items-center gap-1.5">
        <span class="hidden items-center gap-1 font-mono text-[0.6875rem] uppercase tracking-widest text-ink-3 sm:inline-flex">
          <Sparkles :size="12" /> 示例
        </span>
        <button
          class="rounded-lg border border-line bg-surface px-2.5 py-1 text-[0.75rem] font-medium text-ink-2 transition-all hover:border-blue/40 hover:text-blue"
          @click="state.input = SAMPLE_CTE"
        >
          CTE 查询
        </button>
        <button
          class="rounded-lg border border-line bg-surface px-2.5 py-1 text-[0.75rem] font-medium text-ink-2 transition-all hover:border-blue/40 hover:text-blue"
          @click="state.input = SAMPLE_DDL"
        >
          建表 DDL
        </button>
        <button
          class="rounded-lg border border-line bg-surface px-2.5 py-1 text-[0.75rem] font-medium text-ink-2 transition-all hover:border-amber/40 hover:text-amber"
          @click="state.input = SAMPLE_WARN"
        >
          风险预警
        </button>
        <button
          class="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 py-1 text-[0.75rem] font-medium text-ink-2 transition-all hover:border-accent/40 hover:text-accent-ink disabled:opacity-40"
          :disabled="!result.output"
          @click="downloadSql"
        >
          <Download :size="13" />
          导出 .sql
        </button>
      </div>
    </div>

    <!-- Top Controls Row 2 (Format Options) -->
    <div class="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2">
      <template v-if="state.mode === 'format'">
        <div class="flex items-center gap-2">
          <span class="font-mono text-[0.6875rem] text-ink-3">关键字</span>
          <SegmentedControl v-model="state.keywordCase" :options="CASE_OPTS" />
        </div>
        <SegmentedControl v-model="state.indent" :options="INDENT_OPTS" />
      </template>
      <ToggleSwitch v-model="state.stripComments" label="移除注释 (-- / /* */)" />

      <div v-if="analysis.statements" class="ml-auto flex flex-wrap items-center gap-1.5">
        <span class="inline-flex items-center gap-1 rounded-full border border-blue/25 bg-blue-soft px-2.5 py-0.5 font-mono text-[0.6875rem] font-medium text-blue">
          <Database :size="11" />
          {{ analysis.statements }} 条语句
        </span>
        <span
          v-for="tbl in analysis.tables"
          :key="tbl"
          class="inline-flex items-center gap-1 rounded-full border border-line bg-surface-2 px-2.5 py-0.5 font-mono text-[0.6875rem] text-ink-2"
        >
          <Table2 :size="11" class="text-ink-3" />
          {{ tbl }}
        </span>
      </div>
    </div>

    <!-- High-Risk SQL Warnings -->
    <div
      v-if="analysis.warnings.length"
      class="mb-3 space-y-1 rounded-xl border border-danger/35 bg-danger-soft px-4 py-2.5 text-[0.7813rem] text-danger"
    >
      <p v-for="(w, idx) in analysis.warnings" :key="idx" class="flex items-center gap-2 font-medium">
        <AlertTriangle :size="15" class="shrink-0" />
        {{ w }}
      </p>
    </div>

    <!-- Split Editors -->
    <div class="flex flex-col gap-3 lg:flex-row lg:items-stretch">
      <div class="min-w-0 flex-1">
        <IOPanel
          v-model="state.input"
          label="原始 SQL"
          lang="sql"
          line-numbers
          fold
          :sample="SAMPLE_CTE"
          :error="result.error"
          placeholder="粘贴要格式化或压缩的 SQL 语句…"
          tall
        />
      </div>

      <SwapButton @swap="swap" />

      <div class="min-w-0 flex-1">
        <IOPanel
          :model-value="result.output"
          :label="state.mode === 'format' ? `美化结果 (${DIALECT_OPTS.find((d) => d.value === state.dialect)?.label})` : '压缩单行结果'"
          lang="sql"
          line-numbers
          fold
          readonly
          accent
          placeholder="格式化结果将实时显示在这里"
          tall
        />
      </div>
    </div>

    <p class="mt-3 font-mono text-[0.6875rem] leading-relaxed text-ink-3">
      支持 MySQL / PostgreSQL / SQLite / T-SQL / 标准 SQL，完整兼容 CTE、窗口函数与注释；压缩模式严格保护字符串字面量，并自动检测无 WHERE 条件的 UPDATE / DELETE 风险语句。
    </p>
  </ToolShell>
</template>
