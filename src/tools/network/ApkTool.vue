<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import {
  AlertTriangle,
  Check,
  Compass,
  Copy,
  Cpu,
  Download,
  FileArchive,
  FileCode2,
  FolderSearch,
  HardDrive,
  KeyRound,
  Layers,
  Link2,
  Loader2,
  Package,
  Rocket,
  Search,
  ShieldAlert,
  ShieldCheck,
  Tag,
  Terminal,
  Upload,
} from 'lucide-vue-next'
import ToolShell from '@/components/tool-kit/ToolShell.vue'
import IOPanel from '@/components/tool-kit/IOPanel.vue'
import SegmentedControl from '@/components/tool-kit/SegmentedControl.vue'
import ToggleSwitch from '@/components/tool-kit/ToggleSwitch.vue'
import ApkResourceGallery from './apk/ApkResourceGallery.vue'
import ApkDexExplorer from './apk/ApkDexExplorer.vue'
import ApkDiffPanel from './apk/ApkDiffPanel.vue'
import { analyzeApkFile, decodeAxml, type ApkReport } from './apk/analyzer'
import { mimeForImage } from './apk/resources'
import type { ZipEntry } from './apk/zipReader'
import { getTool } from '@/core/registry/tools'
import { useToast } from '@/core/composables/useToast'

const tool = getTool('apk')!
const { toast } = useToast()

const TABS = [
  { value: 'overview', label: '概览与体检' },
  { value: 'resources', label: '资源画廊' },
  { value: 'components', label: 'Activity 与权限' },
  { value: 'manifest', label: 'Manifest' },
  { value: 'dex', label: 'DEX 深度分析' },
  { value: 'diff', label: '双包对比' },
  { value: 'files', label: '包内文件' },
]

const SENSITIVE_PERMS = new Set([
  'android.permission.CAMERA',
  'android.permission.RECORD_AUDIO',
  'android.permission.ACCESS_FINE_LOCATION',
  'android.permission.ACCESS_COARSE_LOCATION',
  'android.permission.ACCESS_BACKGROUND_LOCATION',
  'android.permission.READ_CONTACTS',
  'android.permission.READ_PHONE_STATE',
  'android.permission.READ_EXTERNAL_STORAGE',
  'android.permission.WRITE_EXTERNAL_STORAGE',
  'android.permission.READ_SMS',
  'android.permission.SEND_SMS',
  'android.permission.REQUEST_INSTALL_PACKAGES',
  'android.permission.SYSTEM_ALERT_WINDOW',
])

const fileInputRef = ref<HTMLInputElement>()
const dragging = ref(false)
const loading = ref(false)
const error = ref('')
const report = ref<ApkReport | null>(null)
const tab = ref<'overview' | 'resources' | 'manifest' | 'components' | 'dex' | 'diff' | 'files'>('overview')
const copied = ref('')

const permQuery = ref('')
const activityQuery = ref('')
const onlyExportedActivities = ref(false)
const fileQuery = ref('')
const previewEntry = ref<ZipEntry | null>(null)
const previewText = ref('')
const previewImgUrl = ref('')
const previewInfo = ref('')
const appIconUrl = ref('')

function revokePreviewImg() {
  if (previewImgUrl.value) {
    URL.revokeObjectURL(previewImgUrl.value)
    previewImgUrl.value = ''
  }
}

function revokeAppIcon() {
  if (appIconUrl.value) {
    URL.revokeObjectURL(appIconUrl.value)
    appIconUrl.value = ''
  }
}

onBeforeUnmount(() => {
  revokePreviewImg()
  revokeAppIcon()
})

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

async function handleFile(file: File) {
  if (!/\.(apk|aar|zip)$/i.test(file.name)) {
    toast('请选择 .apk 文件', 'error')
    return
  }
  loading.value = true
  error.value = ''
  revokePreviewImg()
  revokeAppIcon()
  previewEntry.value = null
  previewText.value = ''
  previewInfo.value = ''

  try {
    const t0 = performance.now()
    const rep = await analyzeApkFile(file)
    report.value = rep
    if (rep.appIconPath && !rep.appIconPath.endsWith('.xml')) {
      const entry = rep.archive.byName.get(rep.appIconPath)
      if (entry) {
        try {
          const bytes = rep.archive.extract(entry)
          appIconUrl.value = URL.createObjectURL(
            new Blob([new Uint8Array(bytes)], { type: mimeForImage(rep.appIconPath) }),
          )
        } catch {
          // ignore icon decode failure
        }
      }
    }
    tab.value = 'overview'
    const ms = Math.round(performance.now() - t0)
    toast(`解析完成（${ms} ms，共 ${rep.totalEntries} 个文件）`)
  } catch (err) {
    report.value = null
    error.value = err instanceof Error ? err.message : String(err)
  } finally {
    loading.value = false
  }
}

function onFileChange(e: Event) {
  const f = (e.target as HTMLInputElement).files?.[0]
  if (f) handleFile(f)
  ;(e.target as HTMLInputElement).value = ''
}

function onDrop(e: DragEvent) {
  dragging.value = false
  const f = e.dataTransfer?.files?.[0]
  if (f) handleFile(f)
}

const totalCompressed = computed(() =>
  report.value ? Math.max(1, report.value.categories.reduce((acc, c) => acc + c.compressed, 0)) : 1,
)

const totalMethods = computed(() =>
  report.value ? report.value.dexList.reduce((acc, d) => acc + d.methods, 0) : 0,
)

const totalClasses = computed(() =>
  report.value ? report.value.dexList.reduce((acc, d) => acc + d.classes, 0) : 0,
)

const filteredPermissions = computed(() => {
  if (!report.value) return []
  const q = permQuery.value.trim().toLowerCase()
  if (!q) return report.value.manifest.permissions
  return report.value.manifest.permissions.filter((p) => p.toLowerCase().includes(q))
})

const filteredActivities = computed(() => {
  if (!report.value) return []
  const q = activityQuery.value.trim().toLowerCase()
  const list = report.value.manifest.activities.filter((a) => {
    if (onlyExportedActivities.value && !a.isLauncher && a.exported !== 'true' && !a.schemes.length) {
      return false
    }
    if (q) {
      const hitName = a.fullName.toLowerCase().includes(q) || a.name.toLowerCase().includes(q)
      const hitScheme = a.schemes.some((s) => s.toLowerCase().includes(q))
      if (!hitName && !hitScheme) return false
    }
    return true
  })
  return [...list].sort((a, b) => {
    const score = (x: typeof a) => (x.isLauncher ? 3 : x.schemes.length ? 2 : x.exported === 'true' ? 1 : 0)
    return score(b) - score(a) || a.fullName.localeCompare(b.fullName)
  })
})

function adbStartCmd(pkg: string, fullName: string): string {
  return `adb shell am start -n ${pkg}/${fullName}`
}

function adbDeepLinkCmd(uri: string): string {
  return `adb shell am start -a android.intent.action.VIEW -d "${uri}"`
}

function sdkBadgeClass(cat: string): string {
  if (cat === '跨端框架') return 'border-violet/30 bg-violet-soft text-violet'
  if (cat === '支付社交') return 'border-teal/30 bg-teal-soft text-teal'
  if (cat === '推送统计') return 'border-blue/30 bg-blue-soft text-blue'
  if (cat === '地图定位') return 'border-accent/30 bg-accent-soft text-accent-ink'
  if (cat === '加固安全') return 'border-rose/30 bg-rose-soft text-rose'
  return 'border-amber/30 bg-amber-soft text-amber'
}

const filteredFiles = computed(() => {
  if (!report.value) return []
  const q = fileQuery.value.trim().toLowerCase()
  const list = report.value.archive.entries.filter((e) => !e.isDir)
  const matched = q ? list.filter((e) => e.name.toLowerCase().includes(q)) : list
  return matched.slice(0, 200)
})

function inspectEntry(entry: ZipEntry) {
  if (!report.value) return
  revokePreviewImg()
  previewEntry.value = entry
  previewText.value = ''
  previewInfo.value = ''

  if (entry.uncompressedSize > 4 * 1024 * 1024) {
    previewInfo.value = `文件较大（${formatSize(entry.uncompressedSize)}），请点击右上角「提取下载」查看`
    return
  }

  try {
    const data = report.value.archive.extract(entry)
    const lower = entry.name.toLowerCase()

    if (/\.(png|webp|jpe?g|gif|bmp)$/.test(lower)) {
      const mime = lower.endsWith('.png')
        ? 'image/png'
        : lower.endsWith('.webp')
          ? 'image/webp'
          : lower.endsWith('.gif')
            ? 'image/gif'
            : 'image/jpeg'
      previewImgUrl.value = URL.createObjectURL(new Blob([new Uint8Array(data)], { type: mime }))
      return
    }

    if (lower.endsWith('.xml')) {
      const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
      if (data.byteLength >= 8 && view.getUint16(0, true) === 0x0003) {
        previewText.value = decodeAxml(data).xml
        previewInfo.value = '已自动反编译二进制 AXML'
        return
      }
      previewText.value = new TextDecoder('utf-8').decode(data)
      return
    }

    if (/\.(txt|json|properties|mf|sf|pro|cfg|ini|html|js|css|svg|md|yml|yaml|version)$/.test(lower)) {
      previewText.value = new TextDecoder('utf-8').decode(data)
      return
    }

    previewInfo.value = `二进制文件（${formatSize(entry.uncompressedSize)}），可直接点击「提取下载」保存到本地`
  } catch (err) {
    previewInfo.value = err instanceof Error ? err.message : '解压预览失败'
  }
}

function downloadEntry(entry: ZipEntry) {
  if (!report.value) return
  try {
    const data = report.value.archive.extract(entry)
    const blob = new Blob([new Uint8Array(data)], { type: 'application/octet-stream' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = entry.name.split('/').pop() || 'file.bin'
    a.click()
    URL.revokeObjectURL(url)
    toast(`已提取 ${a.download}`)
  } catch {
    toast('提取失败', 'error')
  }
}

function downloadManifest() {
  if (!report.value?.manifestXml) return
  const blob = new Blob([report.value.manifestXml], { type: 'application/xml;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${report.value.manifest.packageName || 'AndroidManifest'}.xml`
  a.click()
  URL.revokeObjectURL(url)
  toast('已导出 AndroidManifest.xml')
}

async function copyText(val: string, key: string, label?: string) {
  try {
    await navigator.clipboard.writeText(val)
    copied.value = key
    setTimeout(() => {
      if (copied.value === key) copied.value = ''
    }, 1200)
    if (label) toast(`已复制 ${label}`)
  } catch {
    toast('复制失败', 'error')
  }
}
</script>

<template>
  <ToolShell :tool="tool">
    <input ref="fileInputRef" type="file" accept=".apk,.aar,.zip" class="hidden" @change="onFileChange" />

    <!-- Empty Dropzone -->
    <section
      v-if="!report"
      class="flex min-h-[340px] cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed p-8 text-center transition-all"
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
      <div class="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-soft text-blue">
        <Loader2 v-if="loading" :size="26" class="animate-spin" />
        <Package v-else :size="26" />
      </div>
      <h2 class="font-display text-[1.0625rem] font-bold">
        {{ loading ? '正在离线解析 APK…' : '拖入 APK 文件，或点击选择' }}
      </h2>
      <p class="mt-1.5 max-w-md text-[0.8125rem] leading-relaxed text-ink-2">
        100% 浏览器本地按需解压，绝不上传服务端。支持反编译二进制
        <code class="font-mono text-ink">AndroidManifest.xml</code>、提取签名证书 MD5/SHA-1/SHA-256、分析 DEX 方法数与包体积构成。
      </p>
      <div class="mt-4 flex flex-wrap justify-center gap-2 font-mono text-[0.6875rem] text-ink-3">
        <span class="rounded-full border border-line bg-surface-2 px-3 py-1">二进制 AXML 反编译</span>
        <span class="rounded-full border border-line bg-surface-2 px-3 py-1">证书指纹提取</span>
        <span class="rounded-full border border-line bg-surface-2 px-3 py-1">DEX / ABI 体积分析</span>
      </div>
      <p v-if="error" class="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-danger-soft px-3 py-1.5 text-[0.7813rem] text-danger">
        <AlertTriangle :size="14" /> {{ error }}
      </p>
    </section>

    <!-- Loaded APK Workbench -->
    <template v-else>
      <!-- Top Summary Header -->
      <section class="mb-4 rounded-xl border border-line bg-surface p-4 shadow-card">
        <div class="flex flex-wrap items-center gap-4">
          <div
            class="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-line bg-surface-2 shadow-xs"
          >
            <img v-if="appIconUrl" :src="appIconUrl" :alt="report.appName || report.fileName" class="h-full w-full object-contain" />
            <Package v-else :size="26" class="text-blue" />
          </div>

          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-2">
              <span v-if="report.appName" class="font-display text-[1.0625rem] font-bold text-ink">
                {{ report.appName }}
              </span>
              <button
                class="group inline-flex items-center gap-1.5 font-mono text-[0.875rem] font-semibold text-blue hover:underline"
                title="点击复制包名"
                @click="copyText(report.manifest.packageName || report.fileName, 'pkg', '包名')"
              >
                <span>{{ report.manifest.packageName || report.fileName }}</span>
                <Check v-if="copied === 'pkg'" :size="13" class="text-teal" />
                <Copy v-else :size="13" class="text-ink-3 opacity-0 transition-opacity group-hover:opacity-100" />
              </button>
              <span
                v-if="report.manifest.debuggable"
                class="inline-flex items-center gap-1 rounded-full border border-amber/30 bg-amber-soft px-2.5 py-0.5 font-mono text-[0.6875rem] font-semibold text-amber"
              >
                <ShieldAlert :size="12" /> debuggable=true
              </span>
              <span
                v-else
                class="inline-flex items-center gap-1 rounded-full border border-teal/25 bg-teal-soft px-2.5 py-0.5 font-mono text-[0.6875rem] font-medium text-teal"
              >
                <ShieldCheck :size="12" /> Release 模式
              </span>
            </div>

            <div class="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[0.75rem] text-ink-2">
              <span>文件：{{ report.fileName }}</span>
              <span v-if="report.manifest.versionName">
                版本：{{ report.manifest.versionName }} ({{ report.manifest.versionCode || '—' }})
              </span>
              <span v-if="report.manifest.minSdk || report.manifest.targetSdk">
                SDK：min {{ report.manifest.minSdk || '?' }} / target {{ report.manifest.targetSdk || '?' }}
              </span>
              <span>体积：{{ formatSize(report.fileSize) }} · {{ report.totalEntries }} 个文件</span>
            </div>
          </div>

          <button
            class="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface-2 px-3 py-1.5 text-[0.7813rem] font-medium text-ink-2 transition-all hover:border-blue/40 hover:text-blue"
            @click="fileInputRef?.click()"
          >
            <Upload :size="14" />
            更换 APK
          </button>
        </div>
      </section>

      <!-- Tabs -->
      <div class="mb-4 flex flex-wrap items-center gap-3">
        <SegmentedControl v-model="tab" :options="TABS" />
      </div>

      <!-- TAB 1: Overview & Signing -->
      <div v-if="tab === 'overview'" class="space-y-4">
        <!-- Quick Stats Grid -->
        <div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div class="rounded-xl border border-line bg-surface p-3.5 shadow-card">
            <p class="font-mono text-[0.6875rem] uppercase tracking-widest text-ink-3">DEX 文件 / 总方法数</p>
            <p class="mt-1 font-mono text-[1.125rem] font-bold text-ink">
              {{ report.dexList.length }} <span class="text-[0.75rem] font-normal text-ink-3">dex · {{ totalMethods.toLocaleString() }}</span>
            </p>
          </div>
          <div class="rounded-xl border border-line bg-surface p-3.5 shadow-card">
            <p class="font-mono text-[0.6875rem] uppercase tracking-widest text-ink-3">总类数 (Classes)</p>
            <p class="mt-1 font-mono text-[1.125rem] font-bold text-ink">{{ totalClasses.toLocaleString() }}</p>
          </div>
          <div class="rounded-xl border border-line bg-surface p-3.5 shadow-card">
            <p class="font-mono text-[0.6875rem] uppercase tracking-widest text-ink-3">声明权限数</p>
            <p class="mt-1 font-mono text-[1.125rem] font-bold text-ink">{{ report.manifest.permissions.length }}</p>
          </div>
          <div class="rounded-xl border border-line bg-surface p-3.5 shadow-card">
            <p class="font-mono text-[0.6875rem] uppercase tracking-widest text-ink-3">支持 ABI 架构</p>
            <p class="mt-1 truncate font-mono text-[0.8125rem] font-semibold text-blue">
              {{ report.abis.length ? report.abis.map((a) => a.name).join(', ') : '纯 Java/Kotlin (无 .so)' }}
            </p>
          </div>
        </div>

        <!-- Release Audit Checklist -->
        <section v-if="report.audits.length" class="rounded-xl border border-line bg-surface p-4 shadow-card">
          <div class="mb-3 flex items-center gap-2">
            <ShieldCheck :size="15" class="text-teal" />
            <span class="font-display text-[0.8438rem] font-semibold">发版体检报告</span>
          </div>
          <div class="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            <div
              v-for="(item, idx) in report.audits"
              :key="idx"
              class="rounded-lg border px-3 py-2.5"
              :class="
                item.level === 'danger'
                  ? 'border-danger/35 bg-danger-soft/70'
                  : item.level === 'warn'
                    ? 'border-amber/35 bg-amber-soft/60'
                    : 'border-teal/25 bg-teal-soft/50'
              "
            >
              <p
                class="text-[0.7813rem] font-semibold"
                :class="item.level === 'danger' ? 'text-danger' : item.level === 'warn' ? 'text-amber' : 'text-teal'"
              >
                {{ item.title }}
              </p>
              <p class="mt-0.5 text-[0.7188rem] leading-relaxed text-ink-2">{{ item.detail }}</p>
            </div>
          </div>
        </section>

        <!-- SDK & Framework Fingerprint Detection -->
        <section class="rounded-xl border border-line bg-surface p-4 shadow-card">
          <div class="mb-3 flex items-center gap-2">
            <Compass :size="15" class="text-violet" />
            <span class="font-display text-[0.8438rem] font-semibold">技术栈与第三方 SDK 识别 ({{ report.sdks.length }})</span>
            <span class="ml-auto font-mono text-[0.6875rem] text-ink-3">基于 .so / assets / Manifest 特征离线识别</span>
          </div>
          <div v-if="!report.sdks.length" class="py-2 text-[0.7813rem] text-ink-3">
            未命中常见第三方 SDK / 跨端框架特征（纯原生精简包或深度混淆）
          </div>
          <div v-else class="flex flex-wrap gap-2">
            <div
              v-for="sdk in report.sdks"
              :key="sdk.name"
              class="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[0.75rem] font-medium"
              :class="sdkBadgeClass(sdk.category)"
              :title="`命中特征：${sdk.evidence}`"
            >
              <span class="font-semibold">{{ sdk.name }}</span>
              <span class="font-mono text-[0.6875rem] opacity-75">· {{ sdk.category }}</span>
            </div>
          </div>
        </section>

        <!-- DeepLinks & URL Schemes -->
        <section v-if="report.manifest.deepLinks.length" class="rounded-xl border border-line bg-surface p-4 shadow-card">
          <div class="mb-3 flex items-center gap-2">
            <Link2 :size="15" class="text-teal" />
            <span class="font-display text-[0.8438rem] font-semibold">DeepLink / URL Scheme 路由 ({{ report.manifest.deepLinks.length }})</span>
            <span class="ml-auto font-mono text-[0.6875rem] text-ink-3">支持一键复制 adb 唤起命令</span>
          </div>
          <div class="max-h-56 overflow-auto rounded-lg border border-line">
            <table class="w-full border-collapse text-left font-mono text-[0.75rem]">
              <thead class="sticky top-0 bg-surface-2 text-[0.6875rem] uppercase text-ink-3">
                <tr>
                  <th class="border-b border-line px-3 py-2">Scheme / URI</th>
                  <th class="border-b border-line px-3 py-2">目标 Activity</th>
                  <th class="border-b border-line px-3 py-2 text-right">操作</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(dl, idx) in report.manifest.deepLinks" :key="idx" class="border-b border-line/60 last:border-0">
                  <td class="px-3 py-1.5 font-semibold text-teal">{{ dl.uri }}</td>
                  <td class="break-all px-3 py-1.5 text-ink-2">{{ dl.activity }}</td>
                  <td class="whitespace-nowrap px-3 py-1.5 text-right">
                    <button
                      class="rounded border border-line bg-surface-2 px-2 py-0.5 text-[0.6875rem] text-ink-2 hover:border-teal/40 hover:text-teal"
                      @click="copyText(adbDeepLinkCmd(dl.uri), `dl-${idx}`, 'adb 唤起命令')"
                    >
                      {{ copied === `dl-${idx}` ? '已复制 ✓' : '复制 adb' }}
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <!-- Application Meta-Data -->
        <section v-if="report.manifest.metaData.length" class="rounded-xl border border-line bg-surface p-4 shadow-card">
          <div class="mb-3 flex items-center gap-2">
            <Tag :size="15" class="text-amber" />
            <span class="font-display text-[0.8438rem] font-semibold">Application &lt;meta-data&gt; 配置 ({{ report.manifest.metaData.length }})</span>
          </div>
          <div class="max-h-56 overflow-auto rounded-lg border border-line">
            <table class="w-full border-collapse text-left font-mono text-[0.75rem]">
              <thead class="sticky top-0 bg-surface-2 text-[0.6875rem] uppercase text-ink-3">
                <tr>
                  <th class="w-1/2 border-b border-line px-3 py-2">Name</th>
                  <th class="border-b border-line px-3 py-2">Value（点击复制）</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="(m, idx) in report.manifest.metaData"
                  :key="idx"
                  class="cursor-pointer border-b border-line/60 transition-colors last:border-0 hover:bg-amber-soft/35"
                  @click="copyText(m.value || m.name, `meta-${idx}`, m.name)"
                >
                  <td class="break-all px-3 py-1.5 font-semibold text-ink">{{ m.name }}</td>
                  <td class="break-all px-3 py-1.5 text-ink-2">
                    {{ copied === `meta-${idx}` ? '已复制 ✓' : (m.value || '—') }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <!-- Signing Certificates (V1 + V2 / V3) -->
        <section class="rounded-xl border border-line bg-surface p-4 shadow-card">
          <div class="mb-3 flex flex-wrap items-center gap-2">
            <KeyRound :size="15" class="text-rose" />
            <span class="font-display text-[0.8438rem] font-semibold">签名方案与证书指纹</span>
            <div class="ml-auto flex items-center gap-1.5 font-mono text-[0.6875rem]">
              <span
                class="rounded-full border px-2 py-0.5 font-semibold"
                :class="report.signing.v1 ? 'border-teal/30 bg-teal-soft text-teal' : 'border-line bg-surface-2 text-ink-3'"
              >
                V1 {{ report.signing.v1 ? '✓' : '—' }}
              </span>
              <span
                class="rounded-full border px-2 py-0.5 font-semibold"
                :class="report.signing.v2 ? 'border-teal/30 bg-teal-soft text-teal' : 'border-line bg-surface-2 text-ink-3'"
              >
                V2 {{ report.signing.v2 ? '✓' : '—' }}
              </span>
              <span
                class="rounded-full border px-2 py-0.5 font-semibold"
                :class="report.signing.v3 ? 'border-teal/30 bg-teal-soft text-teal' : 'border-line bg-surface-2 text-ink-3'"
              >
                V3 {{ report.signing.v3 ? '✓' : '—' }}
              </span>
            </div>
          </div>

          <div
            v-if="!report.certs.length && !report.signing.v2v3Certs.length"
            class="py-3 text-[0.7813rem] text-ink-3"
          >
            未检测到 V1 / V2 / V3 签名证书
          </div>
          <div v-else class="space-y-3">
            <div
              v-for="cert in [
                ...report.signing.v2v3Certs.map((c, i) => ({
                  id: `sig-${c.scheme}-${i}`,
                  label: `APK Signature Scheme ${c.scheme} (APK Sig Block 42)`,
                  md5: c.md5,
                  sha1: c.sha1,
                  sha256: c.sha256,
                })),
                ...report.certs.map((c) => ({
                  id: `v1-${c.file}`,
                  label: `V1 JAR 签名 · ${c.file}`,
                  md5: c.md5,
                  sha1: c.sha1,
                  sha256: c.sha256,
                })),
              ]"
              :key="cert.id"
              class="space-y-2 rounded-lg border border-line bg-surface-2/40 p-3"
            >
              <p class="font-mono text-[0.6875rem] font-semibold text-ink-2">{{ cert.label }}</p>
              <div
                v-for="row in [
                  { k: 'MD5', v: cert.md5 },
                  { k: 'SHA-1', v: cert.sha1 },
                  { k: 'SHA-256', v: cert.sha256 },
                ]"
                :key="row.k"
                class="flex flex-wrap items-center gap-2 font-mono text-[0.75rem]"
              >
                <span class="w-16 shrink-0 font-semibold text-rose">{{ row.k }}</span>
                <span class="min-w-0 flex-1 break-all text-ink">{{ row.v }}</span>
                <button
                  class="rounded-md border border-line bg-surface px-2 py-0.5 text-[0.6875rem] text-ink-2 hover:border-rose/40 hover:text-rose"
                  @click="copyText(row.v, `${cert.id}-${row.k}`, row.k)"
                >
                  {{ copied === `${cert.id}-${row.k}` ? '已复制 ✓' : '复制' }}
                </button>
              </div>
            </div>
          </div>
        </section>

        <!-- Package Size Breakdown -->
        <section class="rounded-xl border border-line bg-surface p-4 shadow-card">
          <div class="mb-3 flex items-center gap-2">
            <HardDrive :size="15" class="text-blue" />
            <span class="font-display text-[0.8438rem] font-semibold">包体积构成分析</span>
            <span class="ml-auto font-mono text-[0.6875rem] text-ink-3">按 APK 内压缩体积占比</span>
          </div>

          <!-- Stacked Bar -->
          <div class="mb-4 flex h-4 overflow-hidden rounded-full bg-surface-2">
            <div
              v-for="cat in report.categories"
              :key="cat.id"
              :style="{ width: `${(cat.compressed / totalCompressed) * 100}%`, background: cat.color }"
              :title="`${cat.label}: ${formatSize(cat.compressed)}`"
              class="h-full transition-all"
            />
          </div>

          <div class="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            <div
              v-for="cat in report.categories"
              :key="cat.id"
              class="flex items-center gap-3 rounded-lg border border-line bg-surface-2/40 px-3 py-2.5"
            >
              <span class="h-3 w-3 shrink-0 rounded-full" :style="{ background: cat.color }" />
              <div class="min-w-0 flex-1">
                <p class="text-[0.7813rem] font-medium text-ink">{{ cat.label }}</p>
                <p class="font-mono text-[0.6875rem] text-ink-3">
                  {{ cat.count }} 文件 · 解压后 {{ formatSize(cat.uncompressed) }}
                </p>
              </div>
              <div class="text-right font-mono">
                <p class="text-[0.7813rem] font-semibold text-ink">{{ formatSize(cat.compressed) }}</p>
                <p class="text-[0.6875rem] text-ink-3">{{ ((cat.compressed / totalCompressed) * 100).toFixed(1) }}%</p>
              </div>
            </div>
          </div>

          <!-- ABI Breakdown -->
          <div v-if="report.abis.length" class="mt-4 border-t border-line pt-3.5">
            <p class="mb-2 flex items-center gap-1.5 font-mono text-[0.6875rem] uppercase tracking-widest text-ink-3">
              <Cpu :size="13" /> Native ABI (.so) 分布
            </p>
            <div class="flex flex-wrap gap-2">
              <span
                v-for="abi in report.abis"
                :key="abi.name"
                class="rounded-lg border border-blue/25 bg-blue-soft px-3 py-1 font-mono text-[0.75rem] text-blue"
              >
                {{ abi.name }} · {{ formatSize(abi.size) }} ({{ abi.count }} .so)
              </span>
            </div>
          </div>
        </section>
      </div>

      <!-- TAB 2: Resources Gallery (Images & Drawable XML) -->
      <ApkResourceGallery v-else-if="tab === 'resources'" :report="report" />

      <!-- TAB 3: Decompiled AndroidManifest.xml -->
      <div v-else-if="tab === 'manifest'" class="space-y-3">
        <div class="flex items-center justify-between">
          <span class="font-mono text-[0.75rem] text-ink-3">
            已将二进制 AXML 还原为标准可读 XML
          </span>
          <button
            class="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 text-[0.75rem] font-medium text-ink-2 hover:border-blue/40 hover:text-blue"
            @click="downloadManifest"
          >
            <Download :size="14" />
            导出 XML
          </button>
        </div>
        <IOPanel
          :model-value="report.manifestXml"
          label="AndroidManifest.xml（反编译）"
          line-numbers
          readonly
          accent
          tall
        />
      </div>

      <!-- TAB 3: Activities, Permissions & Components -->
      <div v-else-if="tab === 'components'" class="space-y-4">
        <!-- Dedicated Activity Path & Route Explorer -->
        <section class="rounded-xl border border-line bg-surface p-4 shadow-card">
          <div class="mb-3 flex flex-wrap items-center gap-3">
            <div class="flex items-center gap-2">
              <Rocket :size="15" class="text-blue" />
              <span class="font-display text-[0.8438rem] font-semibold">
                Activity 完整路径清单 ({{ filteredActivities.length }} / {{ report.manifest.activities.length }})
              </span>
            </div>
            <ToggleSwitch v-model="onlyExportedActivities" label="仅看入口 / exported / DeepLink" />
            <div class="relative ml-auto w-full sm:w-64">
              <Search :size="14" class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-3" />
              <input
                v-model="activityQuery"
                class="w-full rounded-lg border border-line bg-surface-2 py-1.5 pl-8 pr-3 font-mono text-[0.75rem] outline-none focus:border-blue/50 focus:bg-surface"
                placeholder="搜索 Activity 类名或 Scheme…"
              />
            </div>
          </div>

          <div v-if="!filteredActivities.length" class="py-8 text-center text-[0.7813rem] text-ink-3">
            无匹配的 Activity
          </div>
          <div v-else class="max-h-96 space-y-1.5 overflow-auto pr-1">
            <div
              v-for="(act, idx) in filteredActivities"
              :key="idx"
              class="flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 font-mono text-[0.75rem] transition-colors"
              :class="
                act.isLauncher
                  ? 'border-teal/35 bg-teal-soft/50'
                  : 'border-line bg-surface-2/35 hover:border-blue/35'
              "
            >
              <button
                class="min-w-0 flex-1 break-all text-left font-medium text-ink hover:text-blue"
                title="点击复制完整类路径"
                @click="copyText(act.fullName, `act-name-${idx}`, 'Activity 路径')"
              >
                {{ copied === `act-name-${idx}` ? '已复制 ✓ ' + act.fullName : act.fullName }}
              </button>

              <div class="flex flex-wrap items-center gap-1.5">
                <span
                  v-if="act.isLauncher"
                  class="rounded-full border border-teal/35 bg-teal-soft px-2 py-0.5 text-[0.6875rem] font-bold text-teal"
                >
                  LAUNCHER 入口
                </span>
                <span
                  v-if="act.exported === 'true'"
                  class="rounded-full border border-rose/30 bg-rose-soft px-2 py-0.5 text-[0.6875rem] font-semibold text-rose"
                >
                  exported
                </span>
                <span
                  v-if="act.launchMode && act.launchMode !== 'standard'"
                  class="rounded-full border border-blue/25 bg-blue-soft px-2 py-0.5 text-[0.6875rem] text-blue"
                >
                  {{ act.launchMode }}
                </span>
                <span
                  v-for="sc in act.schemes"
                  :key="sc"
                  class="rounded-full border border-violet/25 bg-violet-soft px-2 py-0.5 text-[0.6875rem] text-violet"
                >
                  {{ sc }}
                </span>
                <button
                  v-if="report.manifest.packageName"
                  class="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-2 py-0.5 text-[0.6875rem] text-ink-2 transition-colors hover:border-blue/40 hover:text-blue"
                  title="复制 adb shell am start 调试启动命令"
                  @click="copyText(adbStartCmd(report.manifest.packageName, act.fullName), `act-adb-${idx}`, 'adb 启动命令')"
                >
                  <Terminal :size="11" />
                  {{ copied === `act-adb-${idx}` ? '已复制' : 'adb 启动' }}
                </button>
              </div>
            </div>
          </div>
        </section>

        <!-- Permissions & Other Components -->
        <div class="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <!-- Permissions -->
          <section class="rounded-xl border border-line bg-surface p-4 shadow-card lg:col-span-5">
            <div class="mb-3 flex items-center gap-2">
              <ShieldAlert :size="15" class="text-amber" />
              <span class="font-display text-[0.8438rem] font-semibold">权限清单 ({{ report.manifest.permissions.length }})</span>
            </div>
            <div class="relative mb-3">
              <Search :size="14" class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-3" />
              <input
                v-model="permQuery"
                class="w-full rounded-lg border border-line bg-surface-2 py-1.5 pl-8 pr-3 font-mono text-[0.75rem] outline-none focus:border-blue/50 focus:bg-surface"
                placeholder="筛选权限，例如 LOCATION / CAMERA…"
              />
            </div>
            <div class="max-h-80 space-y-1.5 overflow-auto pr-1">
              <div
                v-for="p in filteredPermissions"
                :key="p"
                class="flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 font-mono text-[0.7188rem]"
                :class="
                  SENSITIVE_PERMS.has(p)
                    ? 'border-amber/30 bg-amber-soft/60 text-amber'
                    : 'border-line bg-surface-2/40 text-ink-2'
                "
              >
                <span class="break-all">{{ p }}</span>
                <span v-if="SENSITIVE_PERMS.has(p)" class="shrink-0 rounded bg-surface px-1.5 py-0.5 text-[0.6875rem] font-semibold">
                  敏感
                </span>
              </div>
              <p v-if="!filteredPermissions.length" class="py-6 text-center text-[0.7813rem] text-ink-3">无匹配权限</p>
            </div>
          </section>

          <!-- Service / Receiver / Provider -->
          <section class="rounded-xl border border-line bg-surface p-4 shadow-card lg:col-span-7">
            <div class="mb-3 flex items-center gap-2">
              <Layers :size="15" class="text-blue" />
              <span class="font-display text-[0.8438rem] font-semibold">Service / Receiver / Provider</span>
            </div>
            <div class="max-h-96 space-y-4 overflow-auto pr-1">
              <div
                v-for="group in [
                  { label: 'Service', items: report.manifest.services },
                  { label: 'Receiver', items: report.manifest.receivers },
                  { label: 'Provider', items: report.manifest.providers },
                ]"
                :key="group.label"
              >
                <p class="mb-1.5 font-mono text-[0.6875rem] font-semibold uppercase tracking-widest text-ink-3">
                  {{ group.label }} ({{ group.items.length }})
                </p>
                <div v-if="!group.items.length" class="text-[0.75rem] text-ink-3">无声明</div>
                <div v-else class="space-y-1">
                  <div
                    v-for="(c, idx) in group.items"
                    :key="idx"
                    class="flex items-center justify-between gap-2 rounded-lg border border-line bg-surface-2/40 px-3 py-1.5 font-mono text-[0.7188rem]"
                  >
                    <span class="break-all text-ink">{{ c.fullName }}</span>
                    <span
                      v-if="c.exported === 'true'"
                      class="shrink-0 rounded-full border border-rose/30 bg-rose-soft px-2 py-0.5 text-[0.6875rem] font-semibold text-rose"
                    >
                      exported
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </section>
        </div>
      </div>

      <!-- TAB 5: DEX & Largest Files -->
      <div v-else-if="tab === 'dex'" class="space-y-4">
        <ApkDexExplorer :report="report" />

        <section class="rounded-xl border border-line bg-surface p-4 shadow-card">
          <div class="mb-3 flex items-center gap-2">
            <FileCode2 :size="15" class="text-accent-ink" />
            <span class="font-display text-[0.8438rem] font-semibold">DEX 字节码统计（MultiDex）</span>
          </div>
          <div class="overflow-x-auto rounded-lg border border-line">
            <table class="w-full border-collapse text-left font-mono text-[0.75rem]">
              <thead class="bg-surface-2 text-[0.6875rem] uppercase text-ink-3">
                <tr>
                  <th class="border-b border-line px-3 py-2">DEX</th>
                  <th class="border-b border-line px-3 py-2">版本</th>
                  <th class="border-b border-line px-3 py-2 text-right">方法数 (/65535)</th>
                  <th class="border-b border-line px-3 py-2 text-right">类数</th>
                  <th class="border-b border-line px-3 py-2 text-right">字符串数</th>
                  <th class="border-b border-line px-3 py-2 text-right">解压体积</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="d in report.dexList" :key="d.name" class="border-b border-line/60 last:border-0">
                  <td class="px-3 py-2 font-semibold text-ink">{{ d.name }}</td>
                  <td class="px-3 py-2 text-ink-3">{{ d.version }}</td>
                  <td class="px-3 py-2 text-right" :class="d.methods > 60000 ? 'font-bold text-amber' : 'text-ink'">
                    {{ d.methods.toLocaleString() }}
                  </td>
                  <td class="px-3 py-2 text-right text-ink-2">{{ d.classes.toLocaleString() }}</td>
                  <td class="px-3 py-2 text-right text-ink-2">{{ d.strings.toLocaleString() }}</td>
                  <td class="px-3 py-2 text-right text-ink-2">{{ formatSize(d.size) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <section class="rounded-xl border border-line bg-surface p-4 shadow-card">
          <div class="mb-3 flex items-center gap-2">
            <FileArchive :size="15" class="text-blue" />
            <span class="font-display text-[0.8438rem] font-semibold">Top 25 最大文件</span>
          </div>
          <div class="max-h-80 overflow-auto rounded-lg border border-line">
            <table class="w-full border-collapse text-left font-mono text-[0.75rem]">
              <thead class="sticky top-0 bg-surface-2 text-[0.6875rem] uppercase text-ink-3">
                <tr>
                  <th class="border-b border-line px-3 py-2">路径</th>
                  <th class="border-b border-line px-3 py-2 text-right">压缩体积</th>
                  <th class="border-b border-line px-3 py-2 text-right">原始体积</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="f in report.largestFiles"
                  :key="f.name"
                  class="cursor-pointer border-b border-line/60 transition-colors last:border-0 hover:bg-blue-soft/35"
                  @click="() => { tab = 'files'; inspectEntry(f) }"
                >
                  <td class="break-all px-3 py-1.5 text-ink">{{ f.name }}</td>
                  <td class="whitespace-nowrap px-3 py-1.5 text-right font-semibold text-blue">{{ formatSize(f.compressedSize) }}</td>
                  <td class="whitespace-nowrap px-3 py-1.5 text-right text-ink-3">{{ formatSize(f.uncompressedSize) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <!-- TAB 6: Dual APK Diff -->
      <ApkDiffPanel v-else-if="tab === 'diff'" :base-report="report" />

      <!-- TAB 7: File Explorer -->
      <div v-else class="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <section class="flex flex-col rounded-xl border border-line bg-surface p-4 shadow-card lg:col-span-5">
          <div class="mb-2.5 flex items-center gap-2">
            <FolderSearch :size="15" class="text-blue" />
            <span class="font-display text-[0.8438rem] font-semibold">包内文件（共 {{ report.totalEntries }} 项）</span>
          </div>
          <div class="relative mb-2.5">
            <Search :size="14" class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-3" />
            <input
              v-model="fileQuery"
              class="w-full rounded-lg border border-line bg-surface-2 py-1.5 pl-8 pr-3 font-mono text-[0.75rem] outline-none focus:border-blue/50 focus:bg-surface"
              placeholder="搜索文件名或路径（如 .xml / .so / .png）…"
            />
          </div>
          <div class="max-h-[26rem] space-y-0.5 overflow-auto pr-1">
            <button
              v-for="f in filteredFiles"
              :key="f.name"
              class="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left font-mono text-[0.7188rem] transition-colors"
              :class="
                previewEntry?.name === f.name
                  ? 'bg-blue-soft font-semibold text-blue'
                  : 'text-ink-2 hover:bg-surface-2 hover:text-ink'
              "
              @click="inspectEntry(f)"
            >
              <span class="truncate" :title="f.name">{{ f.name }}</span>
              <span class="shrink-0 text-[0.6875rem] opacity-70">{{ formatSize(f.compressedSize) }}</span>
            </button>
          </div>
        </section>

        <section class="flex flex-col rounded-xl border border-line bg-surface p-4 shadow-card lg:col-span-7">
          <div v-if="!previewEntry" class="flex flex-1 items-center justify-center py-16 text-[0.8125rem] text-ink-3">
            点击左侧任意文件，按需离线解压预览或提取下载
          </div>
          <template v-else>
            <div class="mb-3 flex flex-wrap items-center gap-2 border-b border-line pb-2.5">
              <span class="min-w-0 flex-1 break-all font-mono text-[0.7813rem] font-semibold text-ink">{{ previewEntry.name }}</span>
              <span class="font-mono text-[0.6875rem] text-ink-3">{{ formatSize(previewEntry.uncompressedSize) }}</span>
              <button
                class="inline-flex items-center gap-1 rounded-lg border border-line bg-surface-2 px-2.5 py-1 text-[0.7188rem] font-medium text-ink-2 hover:border-blue/40 hover:text-blue"
                @click="downloadEntry(previewEntry)"
              >
                <Download :size="13" />
                提取下载
              </button>
            </div>

            <p v-if="previewInfo" class="mb-2 font-mono text-[0.7188rem] text-teal">{{ previewInfo }}</p>

            <div v-if="previewImgUrl" class="flex flex-1 items-center justify-center rounded-xl border border-line bg-surface-2/50 p-6">
              <img :src="previewImgUrl" :alt="previewEntry.name" class="max-h-80 max-w-full rounded-lg shadow-card" />
            </div>

            <pre
              v-else-if="previewText"
              class="max-h-[24rem] flex-1 overflow-auto rounded-lg border border-line bg-bg-deep p-3.5 font-mono text-[0.75rem] leading-relaxed text-ink"
            >{{ previewText }}</pre>
          </template>
        </section>
      </div>
    </template>
  </ToolShell>
</template>
