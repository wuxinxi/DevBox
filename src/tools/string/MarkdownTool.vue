<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  Bold,
  Check,
  Code,
  Code2,
  Copy,
  Download,
  Eye,
  FileCode2,
  FileDown,
  FileText,
  Heading2,
  Link2,
  ListChecks,
  ListTree,
  Maximize2,
  MessageSquareQuote,
  Minimize2,
  Printer,
  Quote,
  RefreshCw,
  Sparkles,
  Strikethrough,
  Table2,
  Upload,
  Wand2,
  ChevronDown,
  Italic,
  Eraser,
} from 'lucide-vue-next'
import ToolShell from '@/components/tool-kit/ToolShell.vue'
import SegmentedControl from '@/components/tool-kit/SegmentedControl.vue'
import MarkdownEditor from './markdown/MarkdownEditor.vue'
import { formatChineseSpacing, renderMarkdown, toggleTaskAtIndex } from './markdown/renderer'
import {
  PREVIEW_THEMES,
  buildStandaloneHtml,
  copyRichTextToClipboard,
  printMarkdownDocument,
  type PreviewThemeId,
} from './markdown/themes'
import { getTool } from '@/core/registry/tools'
import { usePersisted } from '@/core/composables/usePersisted'
import { useToast } from '@/core/composables/useToast'

const tool = getTool('markdown')!
const { toast } = useToast()

const SAMPLE = `# DevBox Markdown 写作台

欢迎使用全新升级的 **纯本地 Markdown 写作与排版工作台**——支持实时语法高亮、多主题切换、交互式任务清单与富文本一键分发。

> [!TIP]
> 点击右上角 **复制富文本**，可将当前选中的排版主题（如「公众号」或「纸墨杂志」）带样式直接粘贴到微信公众号、飞书、知乎或邮件中。

## 核心亮点

- **视口自适应与专注模式**：点击右上角全屏图标（或按 \`Esc\` 退出），大屏写作不再局促；分屏中线支持拖拽调宽。
- **双向交互体验**：左右同步滚动、侧栏大纲跳转，下方的任务清单可以直接在预览区点击勾选：
  - [x] CodeMirror 6 Markdown 语法高亮与快捷键（\`⌘B\` / \`⌘I\` / \`⌘E\`）
  - [x] 代码块语法高亮 + 一键复制
  - [x] GitHub Callouts 提示卡片 & 盘古中英文自动排版
  - [ ] 拖入本地 \`.md\` 文件或直接粘贴截图试试看

## 代码高亮示例

\`\`\`ts
interface RenderOptions {
  theme: 'editorial' | 'github' | 'wechat' | 'minimal'
  syncScroll: boolean
}

export function publish(markdown: string, opts: RenderOptions) {
  console.log(\`使用 \${opts.theme} 主题导出，共 \${markdown.length} 字符\`)
}
\`\`\`

## 主题对比

| 主题 | 视觉风格 | 推荐场景 |
| --- | --- | --- |
| 纸墨杂志 | 暖纸质感、衬托阅读节奏 | 博客长文、个人笔记 |
| GitHub | 经典清爽、结构分明 | README、开源技术文档 |
| 公众号 | 居中主标题、高亮左饰条 | 微信推文、飞书/邮件分发 |
| 极简技术 | 高对比线条、克制留白 | 架构 RFC、评审方案 |

> [!NOTE]
> 所有解析、代码高亮与导出都在浏览器本地完成，文档内容自动持久保存在 \`localStorage\`，数据绝不离开设备。

> 好的工具不该只是“能用”，而是每次打开都让人愿意多写几段。`

const state = usePersisted('tool:markdown:v2', {
  input: SAMPLE,
  mode: 'split' as 'split' | 'edit' | 'preview',
  theme: 'editorial' as PreviewThemeId,
  syncScroll: true,
  showToc: false,
  splitRatio: 50,
})

const MODES = [
  { value: 'split', label: '分屏' },
  { value: 'edit', label: '编辑' },
  { value: 'preview', label: '预览' },
]

const editorRef = ref<InstanceType<typeof MarkdownEditor>>()
const previewScrollRef = ref<HTMLElement>()
const splitWrapRef = ref<HTMLElement>()
const fileInputRef = ref<HTMLInputElement>()
const exportMenuRef = ref<HTMLElement>()

const isFullscreen = ref(false)
const isResizing = ref(false)
const exportMenuOpen = ref(false)
const richCopied = ref(false)
const activeHeadingId = ref('')
let isPreviewProgrammaticScroll = false

const rendered = computed(() => renderMarkdown(state.input))
const html = computed(() => rendered.value.html)
const toc = computed(() => rendered.value.toc)

const stats = computed(() => {
  const text = state.input
  const lines = text ? text.split('\n').length : 0
  const cjk = (text.match(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g) ?? []).length
  const latin = (text.replace(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g, ' ').match(/[A-Za-z0-9_'’-]+/g) ?? []).length
  const words = cjk + latin
  const minutes = words ? Math.max(1, Math.round(words / 380)) : 0
  return { lines, words, minutes }
})

const docTitle = computed(() => {
  const h = state.input.match(/^#\s+(.+)$/m)?.[1]?.trim()
  if (!h) return 'markdown'
  return h.replace(/[\\/:*?"<>|]/g, '_').slice(0, 40) || 'markdown'
})

// Bidirectional sync scroll
function onEditorScroll(ratio: number) {
  if (!state.syncScroll || state.mode !== 'split') return
  const el = previewScrollRef.value
  if (!el) return
  const max = el.scrollHeight - el.clientHeight
  if (max <= 0) return
  isPreviewProgrammaticScroll = true
  el.scrollTop = Math.round(max * ratio)
  requestAnimationFrame(() => {
    isPreviewProgrammaticScroll = false
  })
}

function onPreviewScroll() {
  const el = previewScrollRef.value
  if (!el) return
  updateActiveHeading(el)
  if (!state.syncScroll || state.mode !== 'split' || isPreviewProgrammaticScroll) return
  const max = el.scrollHeight - el.clientHeight
  if (max > 0) {
    editorRef.value?.scrollToRatio(el.scrollTop / max)
  }
}

function updateActiveHeading(container: HTMLElement) {
  if (!toc.value.length) return
  const top = container.scrollTop + 36
  let current = toc.value[0]?.id ?? ''
  for (const item of toc.value) {
    const node = container.querySelector<HTMLElement>(`#${CSS.escape(item.id)}`)
    if (node && node.offsetTop <= top) current = item.id
  }
  activeHeadingId.value = current
}

function scrollToHeading(id: string) {
  const container = previewScrollRef.value
  if (!container) return
  const node = container.querySelector<HTMLElement>(`#${CSS.escape(id)}`)
  if (!node) return
  activeHeadingId.value = id
  container.scrollTo({ top: Math.max(0, node.offsetTop - 16), behavior: 'smooth' })
}

// Preview click delegation: task checkboxes + code block copy button
async function onPreviewClick(e: MouseEvent) {
  const target = e.target as HTMLElement | null
  if (!target) return

  if (target.matches('input.md-task-cb[data-task-index]')) {
    const idx = Number(target.getAttribute('data-task-index'))
    if (!Number.isNaN(idx)) {
      state.input = toggleTaskAtIndex(state.input, idx)
    }
    return
  }

  const copyBtn = target.closest<HTMLButtonElement>('button[data-copy-code]')
  if (copyBtn) {
    const codeText = copyBtn.closest('.md-code-wrap')?.querySelector('pre code')?.textContent ?? ''
    if (!codeText) return
    await navigator.clipboard.writeText(codeText)
    const prev = copyBtn.textContent
    copyBtn.textContent = '已复制'
    copyBtn.classList.add('is-copied')
    setTimeout(() => {
      copyBtn.textContent = prev || '复制'
      copyBtn.classList.remove('is-copied')
    }, 1200)
    toast('代码已复制')
  }
}

// Draggable split divider
function startResize(e: PointerEvent) {
  if (!splitWrapRef.value) return
  e.preventDefault()
  isResizing.value = true
  const rect = splitWrapRef.value.getBoundingClientRect()

  const onMove = (ev: PointerEvent) => {
    const pct = ((ev.clientX - rect.left) / rect.width) * 100
    state.splitRatio = Math.round(Math.max(28, Math.min(72, pct)) * 10) / 10
  }
  const onUp = () => {
    isResizing.value = false
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
  }
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onUp)
}

// Formatting & utility actions
function applyPangu() {
  const next = formatChineseSpacing(state.input)
  if (next === state.input) {
    toast('中英文间距已经很规范了')
    return
  }
  state.input = next
  toast('已完成盘古排版（中英文/数字自动加空格）')
}

function triggerFileImport() {
  fileInputRef.value?.click()
}

function onFileSelected(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0]
  if (!file) return
  file.text().then((text) => {
    state.input = text
    toast(`已导入 ${file.name}`)
  })
  ;(e.target as HTMLInputElement).value = ''
}

async function copyRichText() {
  if (!html.value) return
  try {
    await copyRichTextToClipboard(html.value, state.input, state.theme)
    richCopied.value = true
    setTimeout(() => (richCopied.value = false), 1400)
    const themeName = PREVIEW_THEMES.find((t) => t.id === state.theme)?.name ?? ''
    toast(`已复制「${themeName}」富文本，可直接粘贴到公众号/飞书/知乎`)
  } catch {
    toast('富文本复制失败，已降级复制 HTML', 'error')
    await navigator.clipboard.writeText(html.value)
  }
}

async function copyRawHtml() {
  if (!html.value) return
  exportMenuOpen.value = false
  await navigator.clipboard.writeText(html.value)
  toast('HTML 源码已复制到剪贴板')
}

function downloadFile(content: string, filename: string, mime: string) {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

function exportHtml() {
  if (!html.value) return
  exportMenuOpen.value = false
  const doc = buildStandaloneHtml(docTitle.value, html.value, state.theme)
  downloadFile(doc, `${docTitle.value}.html`, 'text/html;charset=utf-8')
  toast('已导出独立 HTML 文件')
}

function exportMarkdown() {
  if (!state.input.trim()) return
  exportMenuOpen.value = false
  downloadFile(state.input, `${docTitle.value}.md`, 'text/markdown;charset=utf-8')
  toast('已导出 Markdown 文件')
}

function exportPdf() {
  if (!html.value) return
  exportMenuOpen.value = false
  printMarkdownDocument(docTitle.value, html.value, state.theme)
}

function loadSample() {
  exportMenuOpen.value = false
  state.input = SAMPLE
  toast('已载入示例文档')
}

function clearDoc() {
  exportMenuOpen.value = false
  state.input = ''
}

function onGlobalKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    if (exportMenuOpen.value) exportMenuOpen.value = false
    else if (isFullscreen.value) isFullscreen.value = false
  }
}

function onGlobalClick(e: MouseEvent) {
  if (exportMenuOpen.value && exportMenuRef.value && !exportMenuRef.value.contains(e.target as Node)) {
    exportMenuOpen.value = false
  }
}

watch(isFullscreen, (full) => {
  document.body.style.overflow = full ? 'hidden' : ''
})

onMounted(() => {
  window.addEventListener('keydown', onGlobalKeydown)
  window.addEventListener('click', onGlobalClick)
})
onBeforeUnmount(() => {
  document.body.style.overflow = ''
  window.removeEventListener('keydown', onGlobalKeydown)
  window.removeEventListener('click', onGlobalClick)
})
</script>

<template>
  <ToolShell :tool="tool">
    <Teleport to="body" :disabled="!isFullscreen">
      <div
        :class="
          isFullscreen
            ? 'fixed inset-0 z-50 flex h-dvh w-screen flex-col bg-bg p-3 sm:p-4'
            : 'flex h-[74vh] min-h-[520px] flex-col lg:h-[calc(100vh-14.5rem)] lg:min-h-[560px]'
        "
      >
      <!-- Top Control Bar -->
      <div class="mb-2.5 flex flex-wrap items-center gap-2">
        <SegmentedControl v-model="state.mode" :options="MODES" />

        <div class="hidden items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 py-1.5 font-mono text-[0.6875rem] text-ink-3 sm:inline-flex">
          <span>{{ stats.words }} 字</span>
          <span>·</span>
          <span>{{ stats.lines }} 行</span>
          <span>·</span>
          <span>约 {{ stats.minutes }} 分钟</span>
        </div>

        <div class="ml-auto flex flex-wrap items-center gap-1.5">
          <button
            class="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[0.75rem] font-medium transition-all"
            :class="
              state.showToc
                ? 'border-accent/40 bg-accent-soft text-accent-ink'
                : 'border-line bg-surface text-ink-2 hover:border-line-2 hover:text-ink'
            "
            title="切换大纲目录"
            @click="state.showToc = !state.showToc"
          >
            <ListTree :size="14" />
            <span class="hidden sm:inline">大纲</span>
            <span v-if="toc.length" class="font-mono text-[0.6875rem] opacity-75">{{ toc.length }}</span>
          </button>

          <button
            v-if="state.mode === 'split'"
            class="hidden items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[0.75rem] font-medium transition-all lg:inline-flex"
            :class="
              state.syncScroll
                ? 'border-teal/40 bg-teal-soft text-teal'
                : 'border-line bg-surface text-ink-2 hover:border-line-2 hover:text-ink'
            "
            title="左右双向同步滚动"
            @click="state.syncScroll = !state.syncScroll"
          >
            <RefreshCw :size="13" />
            同步滚动
          </button>

          <button
            class="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[0.75rem] font-medium text-ink-2 transition-all hover:border-violet/40 hover:text-violet"
            title="中英文与数字之间自动加空格（跳过代码块与链接）"
            @click="applyPangu"
          >
            <Wand2 :size="14" />
            <span class="hidden md:inline">盘古排版</span>
          </button>

          <button
            class="inline-flex items-center gap-1.5 rounded-lg border border-accent/35 bg-accent-soft px-3 py-1.5 text-[0.75rem] font-semibold text-accent-ink transition-all hover:border-accent hover:bg-accent hover:text-white disabled:opacity-40"
            :disabled="!html"
            title="复制带内联样式的富文本，可直接粘贴到公众号、飞书、知乎或邮件"
            @click="copyRichText"
          >
            <Check v-if="richCopied" :size="14" class="pop-in" />
            <Copy v-else :size="14" />
            <span>{{ richCopied ? '已复制富文本' : '复制富文本' }}</span>
          </button>

          <!-- Export & More Dropdown -->
          <div ref="exportMenuRef" class="relative">
            <button
              class="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[0.75rem] font-medium text-ink-2 transition-all hover:border-line-2 hover:text-ink"
              @click.stop="exportMenuOpen = !exportMenuOpen"
            >
              <Download :size="14" />
              <span>导出</span>
              <ChevronDown :size="13" class="opacity-70" />
            </button>
            <div
              v-if="exportMenuOpen"
              class="absolute right-0 z-30 mt-1.5 w-48 overflow-hidden rounded-xl border border-line bg-surface p-1 shadow-lift"
            >
              <button
                class="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[0.7813rem] text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink disabled:opacity-40"
                :disabled="!html"
                @click="copyRawHtml"
              >
                <FileCode2 :size="14" />
                复制 HTML 源码
              </button>
              <button
                class="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[0.7813rem] text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink disabled:opacity-40"
                :disabled="!html"
                @click="exportHtml"
              >
                <FileDown :size="14" />
                导出独立 .html
              </button>
              <button
                class="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[0.7813rem] text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink disabled:opacity-40"
                :disabled="!state.input.trim()"
                @click="exportMarkdown"
              >
                <FileText :size="14" />
                导出 .md 源文件
              </button>
              <button
                class="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[0.7813rem] text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink disabled:opacity-40"
                :disabled="!html"
                @click="exportPdf"
              >
                <Printer :size="14" />
                打印 / 存为 PDF
              </button>
              <div class="my-1 border-t border-line" />
              <button
                class="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[0.7813rem] text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink"
                @click="loadSample"
              >
                <Sparkles :size="14" />
                载入示例文档
              </button>
              <button
                class="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[0.7813rem] text-danger transition-colors hover:bg-danger-soft disabled:opacity-40"
                :disabled="!state.input"
                @click="clearDoc"
              >
                <Eraser :size="14" />
                清空文档
              </button>
            </div>
          </div>

          <button
            class="inline-flex items-center justify-center rounded-lg border border-line bg-surface p-1.5 text-ink-2 transition-all hover:border-accent/40 hover:text-accent-ink"
            :title="isFullscreen ? '退出全屏 (Esc)' : '全屏专注模式'"
            @click="isFullscreen = !isFullscreen"
          >
            <Minimize2 v-if="isFullscreen" :size="15" />
            <Maximize2 v-else :size="15" />
          </button>
        </div>
      </div>

      <!-- Main Workspace -->
      <div ref="splitWrapRef" class="flex min-h-0 flex-1 flex-col gap-2.5 lg:flex-row lg:gap-0">
        <!-- Editor Pane -->
        <section
          v-if="state.mode !== 'preview'"
          class="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-card"
          :class="state.mode === 'split' ? 'flex-1 lg:flex-none' : 'flex-1'"
          :style="state.mode === 'split' ? { flexBasis: `${state.splitRatio}%` } : undefined"
        >
          <!-- Formatting Toolbar -->
          <div class="flex items-center gap-0.5 overflow-x-auto border-b border-line bg-surface-2/40 px-2.5 py-1.5">
            <button
              class="md-tb-btn"
              title="二级标题"
              @click="editorRef?.insertLinePrefix('## ')"
            >
              <Heading2 :size="14" />
            </button>
            <button
              class="md-tb-btn"
              title="加粗 (⌘B)"
              @click="editorRef?.wrapSelection('**', '**', '加粗文本')"
            >
              <Bold :size="14" />
            </button>
            <button
              class="md-tb-btn"
              title="斜体 (⌘I)"
              @click="editorRef?.wrapSelection('*', '*', '斜体文本')"
            >
              <Italic :size="14" />
            </button>
            <button
              class="md-tb-btn"
              title="删除线"
              @click="editorRef?.wrapSelection('~~', '~~', '删除文本')"
            >
              <Strikethrough :size="14" />
            </button>
            <span class="mx-1 h-3.5 w-px bg-line" />
            <button
              class="md-tb-btn"
              title="行内代码 (⌘E)"
              @click="editorRef?.wrapSelection('`', '`', 'code')"
            >
              <Code :size="14" />
            </button>
            <button
              class="md-tb-btn"
              title="代码块 (⌘⇧K)"
              @click="editorRef?.insertSnippet('```ts\n// 在此输入代码\n```')"
            >
              <Code2 :size="14" />
            </button>
            <button
              class="md-tb-btn"
              title="引用"
              @click="editorRef?.insertLinePrefix('> ')"
            >
              <Quote :size="14" />
            </button>
            <button
              class="md-tb-btn"
              title="提示卡片 (GitHub Callout)"
              @click="editorRef?.insertSnippet('> [!TIP]\n> 在这里写一条醒目的技巧提示。')"
            >
              <MessageSquareQuote :size="14" />
            </button>
            <span class="mx-1 h-3.5 w-px bg-line" />
            <button
              class="md-tb-btn"
              title="任务清单"
              @click="editorRef?.insertLinePrefix('- [ ] ')"
            >
              <ListChecks :size="14" />
            </button>
            <button
              class="md-tb-btn"
              title="插入表格"
              @click="editorRef?.insertSnippet('| 列 1 | 列 2 | 列 3 |\n| --- | :---: | ---: |\n| 内容 | 内容 | 内容 |')"
            >
              <Table2 :size="14" />
            </button>
            <button
              class="md-tb-btn"
              title="插入链接"
              @click="editorRef?.wrapSelection('[', '](https://)', '链接文字')"
            >
              <Link2 :size="14" />
            </button>

            <div class="ml-auto flex shrink-0 items-center gap-1">
              <button
                class="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[0.7188rem] text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink"
                title="导入本地 .md 文件（也支持直接拖拽）"
                @click="triggerFileImport"
              >
                <Upload :size="13" />
                <span class="hidden sm:inline">导入</span>
              </button>
              <input
                ref="fileInputRef"
                type="file"
                accept=".md,.markdown,.txt,text/markdown,text/plain"
                class="hidden"
                @change="onFileSelected"
              />
            </div>
          </div>

          <div class="min-h-0 flex-1">
            <MarkdownEditor
              ref="editorRef"
              v-model="state.input"
              @scroll-ratio="onEditorScroll"
              @file-loaded="(name) => toast(`已导入 ${name}`)"
              @image-inserted="(name) => toast(`已插入图片 ${name}`)"
            />
          </div>
        </section>

        <!-- Draggable Divider (Desktop Split Only) -->
        <div
          v-if="state.mode === 'split'"
          class="group hidden w-3 shrink-0 cursor-col-resize items-center justify-center select-none lg:flex"
          title="拖拽调整分屏比例，双击还原 50/50"
          @pointerdown="startResize"
          @dblclick="state.splitRatio = 50"
        >
          <div
            class="h-12 w-1 rounded-full transition-all"
            :class="isResizing ? 'h-20 bg-accent' : 'bg-line-2 group-hover:h-16 group-hover:bg-accent/70'"
          />
        </div>

        <!-- Preview Pane -->
        <section
          v-if="state.mode !== 'edit'"
          class="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-card"
        >
          <!-- Preview Header with Theme Selector -->
          <div class="flex flex-wrap items-center gap-2 border-b border-line bg-surface-2/40 px-3.5 py-1.5">
            <div class="flex items-center gap-1.5">
              <Eye :size="14" class="text-ink-3" />
              <span class="font-display text-[0.7813rem] font-semibold tracking-wide">预览</span>
            </div>

            <div class="ml-auto flex items-center gap-1 rounded-lg bg-surface-2 p-0.5">
              <button
                v-for="t in PREVIEW_THEMES"
                :key="t.id"
                class="rounded-md px-2 py-0.5 text-[0.7188rem] font-medium transition-all"
                :class="
                  state.theme === t.id
                    ? 'bg-surface text-ink shadow-xs'
                    : 'text-ink-3 hover:text-ink-2'
                "
                :title="t.tagline"
                @click="state.theme = t.id"
              >
                {{ t.name }}
              </button>
            </div>
          </div>

          <div class="flex min-h-0 flex-1">
            <!-- Collapsible TOC Sidebar -->
            <aside
              v-if="state.showToc"
              class="hidden w-52 shrink-0 flex-col border-r border-line bg-surface-2/25 p-3 sm:flex"
            >
              <div class="mb-2 flex items-center justify-between">
                <span class="font-mono text-[0.6875rem] font-semibold uppercase tracking-widest text-ink-3">文档大纲</span>
                <span class="font-mono text-[0.6875rem] text-ink-3">{{ toc.length }}</span>
              </div>
              <div v-if="!toc.length" class="py-6 text-center text-[0.75rem] text-ink-3">
                添加 # 标题后自动生成目录
              </div>
              <nav v-else class="min-h-0 flex-1 space-y-0.5 overflow-auto pr-1">
                <button
                  v-for="item in toc"
                  :key="item.id"
                  class="block w-full truncate rounded-md py-1 text-left text-[0.75rem] transition-colors"
                  :style="{ paddingLeft: `${(item.level - 1) * 10 + 8}px`, paddingRight: '8px' }"
                  :class="
                    activeHeadingId === item.id
                      ? 'bg-accent-soft font-medium text-accent-ink'
                      : 'text-ink-2 hover:bg-surface-2 hover:text-ink'
                  "
                  :title="item.text"
                  @click="scrollToHeading(item.id)"
                >
                  {{ item.text }}
                </button>
              </nav>
            </aside>

            <!-- Preview Content -->
            <div v-if="!html" class="flex flex-1 flex-col items-center justify-center gap-2 text-[0.8125rem] text-ink-3">
              <p>在左侧输入 Markdown，这里实时渲染</p>
              <p class="font-mono text-[0.6875rem] opacity-80">支持拖拽 .md 文件 · 粘贴截图 · GitHub Callouts</p>
            </div>
            <div
              v-else
              ref="previewScrollRef"
              class="min-h-0 flex-1 overflow-auto px-6 py-6 sm:px-8"
              @scroll.passive="onPreviewScroll"
              @click="onPreviewClick"
            >
              <article
                class="md-body mx-auto max-w-[760px] text-[0.9063rem]"
                :class="`md-theme-${state.theme}`"
                v-html="html"
              />
            </div>
          </div>
        </section>
      </div>
      </div>
    </Teleport>
  </ToolShell>
</template>

<style>
.md-tb-btn {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: 6px;
  color: var(--ink-2);
  transition: background-color 0.15s ease, color 0.15s ease;
}
.md-tb-btn:hover {
  background: var(--surface-2);
  color: var(--ink);
}

/* Base Markdown Typography */
.md-body {
  color: var(--ink);
  line-height: 1.85;
  word-break: break-word;
}
.md-body > :first-child { margin-top: 0; }
.md-body > :last-child { margin-bottom: 0; }
.md-body h1,
.md-body h2,
.md-body h3,
.md-body h4,
.md-body h5,
.md-body h6 {
  font-family: var(--font-display);
  font-weight: 700;
  line-height: 1.35;
  color: var(--ink);
  scroll-margin-top: 16px;
}
.md-body h1 { font-size: 1.65em; letter-spacing: -0.015em; margin: 1.6em 0 0.65em; }
.md-body h2 { font-size: 1.3em; letter-spacing: -0.01em; margin: 1.65em 0 0.55em; border-bottom: 1px solid var(--line); padding-bottom: 0.32em; }
.md-body h3 { font-size: 1.13em; font-weight: 650; margin: 1.35em 0 0.45em; }
.md-body h4, .md-body h5, .md-body h6 { font-weight: 600; margin: 1.15em 0 0.35em; }
.md-body p { margin: 0.85em 0; }
.md-body a {
  color: var(--accent-ink);
  font-weight: 500;
  text-decoration: underline;
  text-underline-offset: 3px;
  text-decoration-thickness: 1px;
  text-decoration-color: color-mix(in srgb, var(--accent-ink) 35%, transparent);
  transition: text-decoration-color 0.15s ease, background-color 0.15s ease;
}
.md-body a:hover {
  text-decoration-color: var(--accent-ink);
  background: color-mix(in srgb, var(--accent) 8%, transparent);
  border-radius: 3px;
}
.md-body ul, .md-body ol { margin: 0.85em 0; padding-left: 1.7em; }
.md-body ul { list-style: disc; }
.md-body ol { list-style: decimal; }
.md-body li { margin: 0.32em 0; }
.md-body li::marker { color: var(--accent-ink); }
.md-body li > ul, .md-body li > ol { margin: 0.3em 0; }
.md-body li.md-task-item { list-style: none; margin-left: -1.35em; }
.md-body li.md-task-item.is-checked { color: var(--ink-3); text-decoration: line-through; }
.md-body input.md-task-cb {
  accent-color: var(--accent);
  margin-right: 0.5em;
  transform: translateY(1px);
  cursor: pointer;
}
.md-body :not(pre) > code {
  font-family: var(--font-mono);
  font-size: 0.86em;
  background: var(--surface-2);
  border: 1px solid var(--line);
  border-radius: 6px;
  padding: 0.12em 0.42em;
  color: var(--rose);
}
.md-body .md-code-wrap {
  position: relative;
  margin: 1.15em 0;
  border-radius: 12px;
  border: 1px solid var(--line);
  background: var(--bg-deep);
  overflow: hidden;
}
.md-body .md-code-bar {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  padding: 5px 10px 4px 14px;
  border-bottom: 1px solid color-mix(in srgb, var(--line) 75%, transparent);
  background: color-mix(in srgb, var(--surface-2) 60%, transparent);
}
.md-body .md-code-lang {
  margin-right: auto;
  font-family: var(--font-mono);
  font-size: 10.5px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: var(--ink-3);
}
.md-body .md-code-copy {
  font-family: var(--font-sans);
  font-size: 11px;
  padding: 2px 8px;
  border-radius: 5px;
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--ink-2);
  transition: all 0.15s ease;
}
.md-body .md-code-copy:hover {
  border-color: var(--accent);
  color: var(--accent-ink);
}
.md-body .md-code-copy.is-copied {
  border-color: var(--success);
  color: var(--success);
}
.md-body pre {
  margin: 0;
  padding: 0.95em 1.15em;
  overflow-x: auto;
  background: transparent;
}
.md-body pre code {
  font-family: var(--font-mono);
  font-size: 12.8px;
  line-height: 1.75;
  color: var(--ink);
  background: none;
  border: none;
  padding: 0;
}
.md-body blockquote {
  margin: 1.15em 0;
  padding: 0.7em 1.25em;
  border-left: 3px solid var(--accent);
  background: var(--accent-soft);
  border-radius: 0 10px 10px 0;
  color: var(--ink-2);
}
.md-body blockquote p { margin: 0.25em 0; }
.md-body table { width: 100%; border-collapse: collapse; margin: 1.2em 0; font-size: 0.93em; }
.md-body th, .md-body td { border: 1px solid var(--line); padding: 0.52em 0.85em; text-align: left; }
.md-body th { background: var(--surface-2); font-weight: 600; color: var(--ink); }
.md-body tbody tr:nth-child(2n) { background: color-mix(in srgb, var(--surface-2) 40%, transparent); }
.md-body hr { border: none; border-top: 1px solid var(--line); margin: 2em 0; }
.md-body img { max-width: 100%; border-radius: 10px; border: 1px solid var(--line); }
.md-body strong { color: var(--ink); font-weight: 650; }
.md-body del { color: var(--ink-3); }

/* GitHub Callout Alerts */
.md-body .md-alert {
  margin: 1.15em 0;
  padding: 0.8em 1.15em;
  border-radius: 10px;
  border: 1px solid var(--line);
  border-left-width: 3.5px;
}
.md-body .md-alert-title {
  font-size: 0.84em;
  font-weight: 700;
  letter-spacing: 0.04em;
  margin-bottom: 0.3em;
}
.md-body .md-alert-body p { margin: 0.25em 0; }
.md-body .md-alert-note { background: var(--blue-soft); border-color: color-mix(in srgb, var(--blue) 25%, transparent); border-left-color: var(--blue); }
.md-body .md-alert-note .md-alert-title { color: var(--blue); }
.md-body .md-alert-tip { background: var(--teal-soft); border-color: color-mix(in srgb, var(--teal) 25%, transparent); border-left-color: var(--teal); }
.md-body .md-alert-tip .md-alert-title { color: var(--teal); }
.md-body .md-alert-important { background: var(--violet-soft); border-color: color-mix(in srgb, var(--violet) 25%, transparent); border-left-color: var(--violet); }
.md-body .md-alert-important .md-alert-title { color: var(--violet); }
.md-body .md-alert-warning { background: var(--amber-soft); border-color: color-mix(in srgb, var(--amber) 25%, transparent); border-left-color: var(--amber); }
.md-body .md-alert-warning .md-alert-title { color: var(--amber); }
.md-body .md-alert-caution { background: var(--danger-soft); border-color: color-mix(in srgb, var(--danger) 25%, transparent); border-left-color: var(--danger); }
.md-body .md-alert-caution .md-alert-title { color: var(--danger); }

/* Theme: GitHub */
.md-body.md-theme-github {
  font-family: var(--font-sans);
  line-height: 1.72;
}
.md-body.md-theme-github h1 {
  border-bottom: 1px solid var(--line);
  padding-bottom: 0.3em;
}
.md-body.md-theme-github a { color: var(--blue); text-decoration-color: color-mix(in srgb, var(--blue) 40%, transparent); }
.md-body.md-theme-github li::marker { color: var(--ink-3); }
.md-body.md-theme-github blockquote {
  border-left: 4px solid var(--line-2);
  background: transparent;
  border-radius: 0;
  color: var(--ink-2);
}

/* Theme: WeChat */
.md-body.md-theme-wechat {
  max-width: 680px;
  line-height: 1.92;
  letter-spacing: 0.025em;
}
.md-body.md-theme-wechat h1 {
  text-align: center;
  font-size: 1.55em;
  margin-bottom: 0.9em;
}
.md-body.md-theme-wechat h2 {
  font-size: 1.18em;
  border-bottom: none;
  border-left: 4px solid var(--teal);
  background: var(--teal-soft);
  padding: 0.28em 0.75em;
  border-radius: 0 8px 8px 0;
}
.md-body.md-theme-wechat a { color: var(--teal); text-decoration-color: color-mix(in srgb, var(--teal) 40%, transparent); }
.md-body.md-theme-wechat li::marker { color: var(--teal); }
.md-body.md-theme-wechat blockquote {
  border-left: 3px solid var(--teal);
  background: var(--surface-2);
  border-radius: 8px;
}

/* Theme: Minimal Tech */
.md-body.md-theme-minimal {
  line-height: 1.78;
}
.md-body.md-theme-minimal h1 {
  letter-spacing: -0.025em;
}
.md-body.md-theme-minimal h2 {
  border-bottom: 1.5px solid var(--ink);
  padding-bottom: 0.25em;
}
.md-body.md-theme-minimal a {
  color: var(--ink);
  text-decoration-color: var(--ink-3);
}
.md-body.md-theme-minimal li::marker { color: var(--ink); }
.md-body.md-theme-minimal blockquote {
  border-left: 2px solid var(--ink);
  background: var(--surface-2);
  border-radius: 0;
}

/* Highlight.js Token Colors (Theme-aware Light & Dark) */
.md-body .hljs-comment,
.md-body .hljs-quote { color: var(--ink-3); font-style: italic; }
.md-body .hljs-keyword,
.md-body .hljs-selector-tag,
.md-body .hljs-subst { color: var(--accent-ink); font-weight: 600; }
.md-body .hljs-string,
.md-body .hljs-doctag,
.md-body .hljs-regexp { color: var(--teal); }
.md-body .hljs-number,
.md-body .hljs-literal,
.md-body .hljs-variable,
.md-body .hljs-template-variable { color: var(--violet); }
.md-body .hljs-title,
.md-body .hljs-section,
.md-body .hljs-selector-id,
.md-body .hljs-attr { color: var(--blue); }
.md-body .hljs-type,
.md-body .hljs-class .hljs-title,
.md-body .hljs-built_in { color: var(--amber); }
.md-body .hljs-deletion { color: var(--danger); background: var(--danger-soft); }
.md-body .hljs-addition { color: var(--success); background: var(--teal-soft); }
</style>
