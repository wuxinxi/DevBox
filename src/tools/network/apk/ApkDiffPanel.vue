<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  ArrowRight,
  GitCompare,
  Loader2,
  Minus,
  Plus,
  Upload,
} from 'lucide-vue-next'
import SegmentedControl from '@/components/tool-kit/SegmentedControl.vue'
import { analyzeApkFile, type ApkReport } from './analyzer'
import { useToast } from '@/core/composables/useToast'

const props = defineProps<{ baseReport: ApkReport }>()
const { toast } = useToast()

const fileInputRef = ref<HTMLInputElement>()
const dragging = ref(false)
const loading = ref(false)
const targetReport = ref<ApkReport | null>(null)
const filterMode = ref<'all' | 'added' | 'grown' | 'removed'>('all')

const FILTER_OPTS = [
  { value: 'all', label: '全部变更' },
  { value: 'added', label: '仅新增' },
  { value: 'grown', label: '仅变大' },
  { value: 'removed', label: '删除 / 变小' },
]

function formatSize(bytes: number): string {
  const abs = Math.abs(bytes)
  if (abs < 1024) return `${bytes} B`
  if (abs < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

function formatDelta(delta: number): string {
  if (delta === 0) return '0 B'
  return `${delta > 0 ? '+' : '-'}${formatSize(Math.abs(delta))}`
}

async function handleCompareFile(file: File) {
  if (!/\.(apk|aar|zip)$/i.test(file.name)) {
    toast('请选择 .apk 文件', 'error')
    return
  }
  loading.value = true
  try {
    targetReport.value = await analyzeApkFile(file)
    toast(`对比包解析完成：${file.name}`)
  } catch (err) {
    toast(err instanceof Error ? err.message : '解析失败', 'error')
  } finally {
    loading.value = false
  }
}

function onFileChange(e: Event) {
  const f = (e.target as HTMLInputElement).files?.[0]
  if (f) handleCompareFile(f)
  ;(e.target as HTMLInputElement).value = ''
}

function onDrop(e: DragEvent) {
  dragging.value = false
  const f = e.dataTransfer?.files?.[0]
  if (f) handleCompareFile(f)
}

const diff = computed(() => {
  const a = props.baseReport
  const b = targetReport.value
  if (!b) return null

  const sizeDelta = b.fileSize - a.fileSize
  const aMethods = a.dexList.reduce((acc, d) => acc + d.methods, 0)
  const bMethods = b.dexList.reduce((acc, d) => acc + d.methods, 0)
  const methodDelta = bMethods - aMethods

  // Permissions diff
  const aPerms = new Set(a.manifest.permissions)
  const bPerms = new Set(b.manifest.permissions)
  const addedPerms = b.manifest.permissions.filter((p) => !aPerms.has(p))
  const removedPerms = a.manifest.permissions.filter((p) => !bPerms.has(p))

  // Category size diff
  const aCatMap = new Map(a.categories.map((c) => [c.id, c]))
  const bCatMap = new Map(b.categories.map((c) => [c.id, c]))
  const catIds = Array.from(new Set([...aCatMap.keys(), ...bCatMap.keys()]))
  const catDiffs = catIds
    .map((id) => {
      const ca = aCatMap.get(id)
      const cb = bCatMap.get(id)
      const oldSize = ca?.compressed ?? 0
      const newSize = cb?.compressed ?? 0
      return {
        id,
        label: cb?.label ?? ca?.label ?? id,
        oldSize,
        newSize,
        delta: newSize - oldSize,
      }
    })
    .sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta))

  // File-level diff
  const aFiles = new Map(a.archive.entries.filter((e) => !e.isDir).map((e) => [e.name, e.compressedSize]))
  const bFiles = new Map(b.archive.entries.filter((e) => !e.isDir).map((e) => [e.name, e.compressedSize]))
  const allNames = new Set([...aFiles.keys(), ...bFiles.keys()])

  interface FileDelta {
    name: string
    kind: 'added' | 'removed' | 'grown' | 'shrunk'
    oldSize: number
    newSize: number
    delta: number
  }
  const fileDeltas: FileDelta[] = []
  for (const name of allNames) {
    const oldSize = aFiles.get(name)
    const newSize = bFiles.get(name)
    if (oldSize === undefined && newSize !== undefined) {
      fileDeltas.push({ name, kind: 'added', oldSize: 0, newSize, delta: newSize })
    } else if (oldSize !== undefined && newSize === undefined) {
      fileDeltas.push({ name, kind: 'removed', oldSize, newSize: 0, delta: -oldSize })
    } else if (oldSize !== undefined && newSize !== undefined && oldSize !== newSize) {
      const delta = newSize - oldSize
      fileDeltas.push({
        name,
        kind: delta > 0 ? 'grown' : 'shrunk',
        oldSize,
        newSize,
        delta,
      })
    }
  }
  fileDeltas.sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta))

  return {
    a,
    b,
    sizeDelta,
    aMethods,
    bMethods,
    methodDelta,
    addedPerms,
    removedPerms,
    catDiffs,
    fileDeltas,
  }
})

const visibleFileDeltas = computed(() => {
  if (!diff.value) return []
  const list = diff.value.fileDeltas.filter((f) => {
    if (filterMode.value === 'added') return f.kind === 'added'
    if (filterMode.value === 'grown') return f.kind === 'grown'
    if (filterMode.value === 'removed') return f.kind === 'removed' || f.kind === 'shrunk'
    return true
  })
  return list.slice(0, 60)
})
</script>

<template>
  <div class="space-y-4">
    <input ref="fileInputRef" type="file" accept=".apk,.aar,.zip" class="hidden" @change="onFileChange" />

    <!-- Dropzone for Target APK B -->
    <section
      v-if="!diff"
      class="flex min-h-[260px] cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed p-8 text-center transition-all"
      :class="
        dragging
          ? 'border-accent bg-accent-soft/60'
          : 'border-line-2 bg-surface hover:border-blue/50 hover:bg-surface-2/30'
      "
      @click="fileInputRef?.click()"
      @dragover.prevent="dragging = true"
      @dragleave="dragging = false"
      @drop.prevent="onDrop"
    >
      <div class="mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-blue-soft text-blue">
        <Loader2 v-if="loading" :size="22" class="animate-spin" />
        <GitCompare v-else :size="22" />
      </div>
      <h3 class="font-display text-[1rem] font-bold">
        {{ loading ? '正在解析对比 APK…' : '拖入第二个 APK 进行版本体积对比' }}
      </h3>
      <p class="mt-1.5 max-w-md text-[0.7813rem] leading-relaxed text-ink-2">
        当前已载入基准包 <code class="font-mono text-ink">{{ baseReport.fileName }}</code>（{{ formatSize(baseReport.fileSize) }}）。
        再拖入一个新版本 APK，即可离线对比体积净增减、变大文件排行与权限变更。
      </p>
    </section>

    <!-- Comparison Report -->
    <template v-else>
      <section class="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-surface p-4 shadow-card">
        <div class="flex flex-wrap items-center gap-2 font-mono text-[0.7813rem]">
          <span class="rounded-lg border border-line bg-surface-2 px-2.5 py-1 text-ink-2">
            基准 A：{{ diff.a.fileName }} ({{ diff.a.manifest.versionName || formatSize(diff.a.fileSize) }})
          </span>
          <ArrowRight :size="15" class="text-ink-3" />
          <span class="rounded-lg border border-blue/35 bg-blue-soft px-2.5 py-1 font-semibold text-blue">
            对比 B：{{ diff.b.fileName }} ({{ diff.b.manifest.versionName || formatSize(diff.b.fileSize) }})
          </span>
        </div>

        <button
          class="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface-2 px-3 py-1.5 text-[0.75rem] font-medium text-ink-2 hover:border-blue/40 hover:text-blue"
          @click="fileInputRef?.click()"
        >
          <Upload :size="13" />
          更换对比包 B
        </button>
      </section>

      <!-- Delta Metric Cards -->
      <div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div class="rounded-xl border border-line bg-surface p-3.5 shadow-card">
          <p class="font-mono text-[0.6875rem] uppercase tracking-widest text-ink-3">总体积净变化</p>
          <p
            class="mt-1 font-mono text-[1.125rem] font-bold"
            :class="diff.sizeDelta > 0 ? 'text-rose' : diff.sizeDelta < 0 ? 'text-teal' : 'text-ink'"
          >
            {{ formatDelta(diff.sizeDelta) }}
          </p>
          <p class="font-mono text-[0.6875rem] text-ink-3">{{ formatSize(diff.a.fileSize) }} → {{ formatSize(diff.b.fileSize) }}</p>
        </div>

        <div class="rounded-xl border border-line bg-surface p-3.5 shadow-card">
          <p class="font-mono text-[0.6875rem] uppercase tracking-widest text-ink-3">DEX 方法数变化</p>
          <p
            class="mt-1 font-mono text-[1.125rem] font-bold"
            :class="diff.methodDelta > 0 ? 'text-amber' : diff.methodDelta < 0 ? 'text-teal' : 'text-ink'"
          >
            {{ diff.methodDelta >= 0 ? `+${diff.methodDelta.toLocaleString()}` : diff.methodDelta.toLocaleString() }}
          </p>
          <p class="font-mono text-[0.6875rem] text-ink-3">{{ diff.aMethods.toLocaleString() }} → {{ diff.bMethods.toLocaleString() }}</p>
        </div>

        <div class="rounded-xl border border-line bg-surface p-3.5 shadow-card">
          <p class="font-mono text-[0.6875rem] uppercase tracking-widest text-ink-3">权限变更</p>
          <p class="mt-1 font-mono text-[1rem] font-bold">
            <span class="text-rose">+{{ diff.addedPerms.length }}</span>
            <span class="mx-1.5 text-ink-3">/</span>
            <span class="text-teal">-{{ diff.removedPerms.length }}</span>
          </p>
          <p class="font-mono text-[0.6875rem] text-ink-3">
            {{ diff.a.manifest.permissions.length }} → {{ diff.b.manifest.permissions.length }} 项
          </p>
        </div>

        <div class="rounded-xl border border-line bg-surface p-3.5 shadow-card">
          <p class="font-mono text-[0.6875rem] uppercase tracking-widest text-ink-3">targetSdk 变化</p>
          <p class="mt-1 font-mono text-[1.125rem] font-bold text-ink">
            {{ diff.a.manifest.targetSdk || '?' }} → {{ diff.b.manifest.targetSdk || '?' }}
          </p>
          <p class="font-mono text-[0.6875rem] text-ink-3">minSdk: {{ diff.a.manifest.minSdk || '?' }} → {{ diff.b.manifest.minSdk || '?' }}</p>
        </div>
      </div>

      <!-- Category Diff & Permissions Diff -->
      <div class="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <section class="rounded-xl border border-line bg-surface p-4 shadow-card lg:col-span-7">
          <p class="mb-3 font-display text-[0.8438rem] font-semibold">分类体积净变化</p>
          <div class="overflow-x-auto rounded-lg border border-line">
            <table class="w-full border-collapse text-left font-mono text-[0.75rem]">
              <thead class="bg-surface-2 text-[0.6875rem] uppercase text-ink-3">
                <tr>
                  <th class="border-b border-line px-3 py-2">分类</th>
                  <th class="border-b border-line px-3 py-2 text-right">基准 A</th>
                  <th class="border-b border-line px-3 py-2 text-right">对比 B</th>
                  <th class="border-b border-line px-3 py-2 text-right">净变化</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="c in diff.catDiffs" :key="c.id" class="border-b border-line/60 last:border-0">
                  <td class="px-3 py-2 font-medium text-ink">{{ c.label }}</td>
                  <td class="px-3 py-2 text-right text-ink-3">{{ formatSize(c.oldSize) }}</td>
                  <td class="px-3 py-2 text-right text-ink-2">{{ formatSize(c.newSize) }}</td>
                  <td
                    class="px-3 py-2 text-right font-semibold"
                    :class="c.delta > 0 ? 'text-rose' : c.delta < 0 ? 'text-teal' : 'text-ink-3'"
                  >
                    {{ formatDelta(c.delta) }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <section class="rounded-xl border border-line bg-surface p-4 shadow-card lg:col-span-5">
          <p class="mb-3 font-display text-[0.8438rem] font-semibold">权限增减明细</p>
          <div v-if="!diff.addedPerms.length && !diff.removedPerms.length" class="py-8 text-center text-[0.7813rem] text-ink-3">
            两个版本声明的权限完全一致
          </div>
          <div v-else class="max-h-56 space-y-1.5 overflow-auto pr-1 font-mono text-[0.7188rem]">
            <div
              v-for="p in diff.addedPerms"
              :key="'add-' + p"
              class="flex items-center gap-1.5 rounded-lg border border-rose/25 bg-rose-soft/60 px-2.5 py-1.5 text-rose"
            >
              <Plus :size="12" class="shrink-0" />
              <span class="break-all">{{ p }}</span>
            </div>
            <div
              v-for="p in diff.removedPerms"
              :key="'rem-' + p"
              class="flex items-center gap-1.5 rounded-lg border border-teal/25 bg-teal-soft/60 px-2.5 py-1.5 text-teal"
            >
              <Minus :size="12" class="shrink-0" />
              <span class="break-all">{{ p }}</span>
            </div>
          </div>
        </section>
      </div>

      <!-- File-Level Diff Top 60 -->
      <section class="rounded-xl border border-line bg-surface p-4 shadow-card">
        <div class="mb-3 flex flex-wrap items-center gap-3">
          <span class="font-display text-[0.8438rem] font-semibold">
            文件体积变化排行（共 {{ diff.fileDeltas.length }} 处差异）
          </span>
          <div class="ml-auto">
            <SegmentedControl v-model="filterMode" :options="FILTER_OPTS" />
          </div>
        </div>
        <div v-if="!visibleFileDeltas.length" class="py-8 text-center text-[0.7813rem] text-ink-3">
          当前筛选条件下无差异文件
        </div>
        <div v-else class="max-h-80 overflow-auto rounded-lg border border-line">
          <table class="w-full border-collapse text-left font-mono text-[0.75rem]">
            <thead class="sticky top-0 bg-surface-2 text-[0.6875rem] uppercase text-ink-3">
              <tr>
                <th class="border-b border-line px-3 py-2">路径</th>
                <th class="border-b border-line px-3 py-2 text-right">基准 A</th>
                <th class="border-b border-line px-3 py-2 text-right">对比 B</th>
                <th class="border-b border-line px-3 py-2 text-right">变化</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="f in visibleFileDeltas" :key="f.name" class="border-b border-line/60 last:border-0">
                <td class="break-all px-3 py-1.5 text-ink">
                  <span
                    class="mr-1.5 inline-block rounded px-1 py-0.5 text-[0.6875rem] font-bold uppercase"
                    :class="
                      f.kind === 'added'
                        ? 'bg-rose-soft text-rose'
                        : f.kind === 'removed'
                          ? 'bg-teal-soft text-teal'
                          : f.kind === 'grown'
                            ? 'bg-amber-soft text-amber'
                            : 'bg-blue-soft text-blue'
                    "
                  >
                    {{ f.kind === 'added' ? '新增' : f.kind === 'removed' ? '删除' : f.kind === 'grown' ? '变大' : '变小' }}
                  </span>
                  {{ f.name }}
                </td>
                <td class="whitespace-nowrap px-3 py-1.5 text-right text-ink-3">{{ formatSize(f.oldSize) }}</td>
                <td class="whitespace-nowrap px-3 py-1.5 text-right text-ink-2">{{ formatSize(f.newSize) }}</td>
                <td
                  class="whitespace-nowrap px-3 py-1.5 text-right font-semibold"
                  :class="f.delta > 0 ? 'text-rose' : 'text-teal'"
                >
                  {{ formatDelta(f.delta) }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </template>
  </div>
</template>
