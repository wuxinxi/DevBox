<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Check, Code2, Copy, FolderTree, Globe, Loader2, Search } from 'lucide-vue-next'
import SegmentedControl from '@/components/tool-kit/SegmentedControl.vue'
import type { ApkReport } from './analyzer'
import {
  buildPackageSummary,
  decodeDexClass,
  extractAllDexPools,
  searchDexStrings,
  type DexClassDetail,
  type DexParsedPool,
} from './dexInspector'
import { useToast } from '@/core/composables/useToast'

const props = defineProps<{ report: ApkReport }>()
const { toast } = useToast()

const subTab = ref<'packages' | 'strings'>('packages')
const loading = ref(false)
const pools = ref<DexParsedPool[]>([])
const pkgQuery = ref('')
const clsQuery = ref('')
const selectedPkg = ref('')
const selectedClassFull = ref('')
const codeView = ref<'java' | 'smali'>('java')
const strMode = ref<'urls' | 'text'>('urls')
const strQuery = ref('')
const copied = ref('')

const SUB_TABS = [
  { value: 'packages', label: '类与反编译视图' },
  { value: 'strings', label: '常量池 / URL 扫描' },
]

const CODE_VIEWS = [
  { value: 'java', label: 'Java 伪代码' },
  { value: 'smali', label: 'Smali 指令' },
]

const STR_MODES = [
  { value: 'urls', label: 'URL / 域名扫描' },
  { value: 'text', label: '全文关键字搜索' },
]

function loadPools() {
  loading.value = true
  pools.value = []
  selectedPkg.value = ''
  selectedClassFull.value = ''
  requestAnimationFrame(() => {
    try {
      pools.value = extractAllDexPools(props.report.archive)
    } finally {
      loading.value = false
    }
  })
}

watch(() => props.report, loadPools, { immediate: true })

const packages = computed(() => buildPackageSummary(pools.value))

const filteredPackages = computed(() => {
  const q = pkgQuery.value.trim().toLowerCase()
  const list = q ? packages.value.filter((p) => p.pkg.toLowerCase().includes(q)) : packages.value
  return list.slice(0, 200)
})

watch(filteredPackages, (list) => {
  if (!list.length) {
    selectedPkg.value = ''
    return
  }
  if (!selectedPkg.value || !list.some((p) => p.pkg === selectedPkg.value)) {
    selectedPkg.value = list[0]!.pkg
  }
})

const activePkgObj = computed(() => packages.value.find((p) => p.pkg === selectedPkg.value) ?? null)

const filteredClasses = computed(() => {
  if (!activePkgObj.value) return []
  const q = clsQuery.value.trim().toLowerCase()
  const list = q
    ? activePkgObj.value.classes.filter((c) => c.toLowerCase().includes(q))
    : activePkgObj.value.classes
  return list.slice(0, 300)
})

watch([activePkgObj, filteredClasses], () => {
  const pkg = activePkgObj.value
  if (!pkg || !filteredClasses.value.length) {
    selectedClassFull.value = ''
    return
  }
  const makeFull = (cls: string) => (pkg.pkg === '(default)' ? cls : `${pkg.pkg}.${cls}`)
  const hasCurrent = filteredClasses.value.some((c) => makeFull(c) === selectedClassFull.value)
  if (!hasCurrent) {
    selectedClassFull.value = makeFull(filteredClasses.value[0]!)
  }
})

const classDetail = computed<DexClassDetail | null>(() => {
  if (!selectedClassFull.value || !pools.value.length) return null
  return decodeDexClass(pools.value, selectedClassFull.value)
})

const fullSmaliText = computed(() => {
  const d = classDetail.value
  if (!d) return ''
  const out: string[] = [
    `.class ${d.access} ${d.fullName}`,
    d.superClass ? `.super ${d.superClass}` : '',
    d.sourceFile ? `.source "${d.sourceFile}"` : '',
    '',
  ].filter((x, i) => i === 3 || Boolean(x))

  if (d.fields.length) {
    out.push('# Fields')
    for (const f of d.fields) {
      out.push(`.field ${f.access} ${f.name}: ${f.type}`)
    }
    out.push('')
  }

  for (const m of d.methods) {
    out.push(`.method ${m.access} ${m.name}(${m.params.join(', ')}): ${m.returnType}`)
    if (m.insnsCount) {
      out.push(`    .registers ${m.registers}`)
      for (const line of m.smali) out.push(`    ${line}`)
    }
    out.push('.end method', '')
  }
  return out.join('\n')
})

const totalStringCount = computed(() => pools.value.reduce((acc, p) => acc + p.strings.length, 0))
const totalClassCount = computed(() => pools.value.reduce((acc, p) => acc + p.classes.length, 0))

const matchedStrings = computed(() => {
  if (subTab.value !== 'strings') return []
  return searchDexStrings(pools.value, strQuery.value, strMode.value, 200)
})

async function copyText(val: string, key: string, label: string) {
  try {
    await navigator.clipboard.writeText(val)
    copied.value = key
    setTimeout(() => {
      if (copied.value === key) copied.value = ''
    }, 1200)
    toast(`已复制 ${label}`)
  } catch {
    toast('复制失败', 'error')
  }
}
</script>

<template>
  <div class="space-y-4">
    <div v-if="loading" class="flex items-center justify-center gap-2 rounded-xl border border-line bg-surface py-16 text-[0.8125rem] text-ink-3">
      <Loader2 :size="18" class="animate-spin text-blue" />
      正在按需解析 DEX 类表与常量池…
    </div>

    <template v-else>
      <div class="flex flex-wrap items-center gap-3">
        <SegmentedControl v-model="subTab" :options="SUB_TABS" />
        <span class="font-mono text-[0.7188rem] text-ink-3">
          共 {{ pools.length }} 个 DEX · {{ packages.length.toLocaleString() }} 个包 · {{ totalClassCount.toLocaleString() }} 个类 · {{ totalStringCount.toLocaleString() }} 条字符串常量
        </span>
      </div>

      <!-- 3-PANE CLASS & DECOMPILER VIEW -->
      <div v-if="subTab === 'packages'" class="grid grid-cols-1 gap-3 lg:grid-cols-12">
        <!-- Pane 1: Packages -->
        <section class="flex flex-col rounded-xl border border-line bg-surface p-3.5 shadow-card lg:col-span-3">
          <div class="mb-2 flex items-center gap-1.5">
            <FolderTree :size="14" class="text-blue" />
            <span class="font-display text-[0.8125rem] font-semibold">包名 ({{ packages.length }})</span>
          </div>
          <div class="relative mb-2">
            <Search :size="13" class="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-3" />
            <input
              v-model="pkgQuery"
              class="w-full rounded-lg border border-line bg-surface-2 py-1.5 pl-7 pr-2.5 font-mono text-[0.7188rem] outline-none focus:border-blue/50 focus:bg-surface"
              placeholder="搜索包名…"
            />
          </div>
          <div class="max-h-[30rem] space-y-0.5 overflow-auto pr-0.5">
            <button
              v-for="p in filteredPackages"
              :key="p.pkg"
              class="flex w-full items-center justify-between gap-1.5 rounded-lg px-2 py-1.5 text-left font-mono text-[0.6875rem] transition-colors"
              :class="
                selectedPkg === p.pkg
                  ? 'bg-blue-soft font-semibold text-blue'
                  : 'text-ink-2 hover:bg-surface-2 hover:text-ink'
              "
              @click="selectedPkg = p.pkg"
            >
              <span class="truncate" :title="p.pkg">{{ p.pkg }}</span>
              <span class="shrink-0 rounded bg-surface-2 px-1 py-0.5 text-[0.6875rem] text-ink-3">{{ p.count }}</span>
            </button>
          </div>
        </section>

        <!-- Pane 2: Classes in Package -->
        <section class="flex flex-col rounded-xl border border-line bg-surface p-3.5 shadow-card lg:col-span-3">
          <div class="mb-2 flex items-center justify-between gap-1.5">
            <span class="truncate font-display text-[0.8125rem] font-semibold">类列表</span>
            <span v-if="activePkgObj" class="shrink-0 font-mono text-[0.6875rem] text-ink-3">{{ activePkgObj.count }}</span>
          </div>
          <div class="relative mb-2">
            <Search :size="13" class="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-3" />
            <input
              v-model="clsQuery"
              class="w-full rounded-lg border border-line bg-surface-2 py-1.5 pl-7 pr-2.5 font-mono text-[0.7188rem] outline-none focus:border-blue/50 focus:bg-surface"
              placeholder="筛选类名…"
            />
          </div>
          <div class="max-h-[30rem] space-y-0.5 overflow-auto pr-0.5">
            <button
              v-for="cls in filteredClasses"
              :key="cls"
              class="block w-full truncate rounded-lg px-2.5 py-1.5 text-left font-mono text-[0.7188rem] transition-colors"
              :class="
                selectedClassFull === (activePkgObj?.pkg === '(default)' ? cls : `${activePkgObj?.pkg}.${cls}`)
                  ? 'bg-accent-soft font-semibold text-accent-ink'
                  : 'text-ink-2 hover:bg-surface-2 hover:text-ink'
              "
              :title="cls"
              @click="selectedClassFull = activePkgObj?.pkg === '(default)' ? cls : `${activePkgObj?.pkg}.${cls}`"
            >
              {{ cls }}
            </button>
          </div>
        </section>

        <!-- Pane 3: Decompiled Class Code Viewer -->
        <section class="flex flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-card lg:col-span-6">
          <div v-if="!classDetail" class="flex flex-1 items-center justify-center py-20 text-[0.8125rem] text-ink-3">
            点击左侧任意类，离线反汇编查看 Java 结构与 Smali 字节码
          </div>
          <template v-else>
            <div class="flex flex-wrap items-center gap-2 border-b border-line bg-surface-2/40 px-3.5 py-2.5">
              <Code2 :size="14" class="text-accent-ink" />
              <span class="min-w-0 flex-1 truncate font-mono text-[0.75rem] font-semibold text-ink" :title="classDetail.fullName">
                {{ classDetail.simpleName }}
              </span>
              <span class="hidden font-mono text-[0.6875rem] text-ink-3 sm:inline">
                {{ classDetail.fields.length }} 字段 · {{ classDetail.methods.length }} 方法
              </span>
              <SegmentedControl v-model="codeView" :options="CODE_VIEWS" />
              <button
                class="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-2 py-1 text-[0.6875rem] font-medium text-ink-2 hover:border-accent/40 hover:text-accent-ink"
                @click="copyText(codeView === 'java' ? classDetail.javaSkeleton : fullSmaliText, 'dex-code', codeView === 'java' ? 'Java 伪代码' : 'Smali 指令')"
              >
                <Check v-if="copied === 'dex-code'" :size="12" class="text-teal" />
                <Copy v-else :size="12" />
                复制
              </button>
            </div>
            <pre class="max-h-[32rem] flex-1 overflow-auto bg-bg-deep p-4 font-mono text-[0.75rem] leading-relaxed text-ink">{{ codeView === 'java' ? classDetail.javaSkeleton : fullSmaliText }}</pre>
          </template>
        </section>
      </div>

      <!-- STRINGS & URLS -->
      <section v-else class="rounded-xl border border-line bg-surface p-4 shadow-card">
        <div class="mb-3 flex flex-wrap items-center gap-2.5">
          <SegmentedControl v-model="strMode" :options="STR_MODES" />
          <div class="relative min-w-[220px] flex-1">
            <Search :size="14" class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-3" />
            <input
              v-model="strQuery"
              class="w-full rounded-lg border border-line bg-surface-2 py-1.5 pl-8 pr-3 font-mono text-[0.75rem] outline-none focus:border-blue/50 focus:bg-surface"
              :placeholder="strMode === 'urls' ? '筛选域名/关键字，如 api / test / http://…' : '输入关键字在 DEX 常量池中全文搜索…'"
            />
          </div>
          <div class="flex flex-wrap items-center gap-1">
            <button
              v-for="tag in ['http://', 'test', 'dev', 'localhost', 'api']"
              :key="tag"
              class="rounded-md border border-line bg-surface-2 px-2 py-1 font-mono text-[0.6875rem] text-ink-2 hover:border-blue/40 hover:text-blue"
              @click="strQuery = tag"
            >
              {{ tag }}
            </button>
          </div>
        </div>

        <div v-if="strMode === 'text' && !strQuery.trim()" class="py-10 text-center text-[0.8125rem] text-ink-3">
          输入任意关键字（如域名、配置项、接口路径）即可检索全部 DEX 常量池
        </div>
        <div v-else-if="!matchedStrings.length" class="py-10 text-center text-[0.8125rem] text-ink-3">
          未找到匹配的常量字符串
        </div>
        <div v-else class="max-h-[26rem] overflow-auto rounded-lg border border-line">
          <table class="w-full border-collapse text-left font-mono text-[0.75rem]">
            <thead class="sticky top-0 bg-surface-2 text-[0.6875rem] uppercase text-ink-3">
              <tr>
                <th class="w-28 border-b border-line px-3 py-2">DEX</th>
                <th class="border-b border-line px-3 py-2">
                  <span class="inline-flex items-center gap-1">
                    <Globe :size="12" /> 匹配结果 ({{ matchedStrings.length }}，点击复制)
                  </span>
                </th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="(item, idx) in matchedStrings"
                :key="idx"
                class="cursor-pointer border-b border-line/60 transition-colors last:border-0 hover:bg-blue-soft/35"
                @click="copyText(item.value, `dex-s-${idx}`, '常量字符串')"
              >
                <td class="whitespace-nowrap px-3 py-1.5 text-[0.6875rem] text-ink-3">{{ item.dex }}</td>
                <td class="break-all px-3 py-1.5 text-ink">
                  {{ copied === `dex-s-${idx}` ? '已复制 ✓ ' + item.value : item.value }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </template>
  </div>
</template>
