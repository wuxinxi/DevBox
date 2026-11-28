<script setup lang="ts">
import { computed, ref } from 'vue'
import { Copy, Check, Download, Sparkles, Eye } from 'lucide-vue-next'
import ToolShell from '@/components/tool-kit/ToolShell.vue'
import IOPanel from '@/components/tool-kit/IOPanel.vue'
import SegmentedControl from '@/components/tool-kit/SegmentedControl.vue'
import { marked } from 'marked'
import DOMPurify from 'dompurify'
import { getTool } from '@/core/registry/tools'
import { usePersisted } from '@/core/composables/usePersisted'
import { useToast } from '@/core/composables/useToast'

const tool = getTool('markdown')!
const { toast } = useToast()

const SAMPLE = `# DevBox 发布说明

DevBox 是一个 **纯本地** 的开发者工具箱——所有计算都在浏览器内完成，数据不出设备。
语法遵循 [CommonMark](https://commonmark.org/) 与 [GFM 规范](https://github.github.com/gfm/)，
排版与标签参考 [MDN](https://developer.mozilla.org/zh-CN/)。

## 新特性
- **JSON 转类型** 支持 8 种语言（TS / Java / Go / Python / Rust…）
- 侧栏分类可 *拖拽排序*，顺序保存在本地
- ~~beta~~ 已转正：\`正则测试\`、\`文本对比\`
- 占位数据、颜色转换、进制转换均已上线

## 待办
- [x] 时间日期分组
- [x] Markdown 预览
- [ ] 图片转 Base64

> 提示：按 ⌘K 全局搜索工具；预览中的外链会在新标签页打开。

| 工具 | 分类 | 状态 |
| --- | :---: | :---: |
| URL 编解码 | 编码 | ✅ |
| 占位数据 | 生成器 | ✅ |
| 进制转换 | 编码 | ✅ |

\`\`\`ts
const box = { name: 'DevBox', local: true }
\`\`\`

详见 [MDN Markdown 指南](https://developer.mozilla.org/zh-CN/docs/MDN/Writing_guidelines)。`

const state = usePersisted('tool:markdown', { input: SAMPLE, mode: 'split' })

const MODES = [
  { value: 'split', label: '分屏' },
  { value: 'edit', label: '编辑' },
  { value: 'preview', label: '预览' },
]

marked.use({ gfm: true, breaks: true })

const html = computed(() => {
  if (!state.input.trim()) return ''
  const raw = marked.parse(state.input) as string
  const clean = DOMPurify.sanitize(raw)
  const holder = document.createElement('div')
  holder.innerHTML = clean
  for (const code of holder.querySelectorAll('pre > code')) {
    const lang = [...code.classList].find((c) => c.startsWith('language-'))
    if (lang) code.parentElement?.setAttribute('data-lang', lang.slice(9))
  }
  for (const a of holder.querySelectorAll('a[href]')) {
    if (/^https?:/i.test(a.getAttribute('href') ?? '')) {
      a.setAttribute('target', '_blank')
      a.setAttribute('rel', 'noopener noreferrer')
    }
  }
  return holder.innerHTML
})

const stats = computed(() => {
  const text = state.input
  const lines = text ? text.split('\n').length : 0
  const cjk = (text.match(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g) ?? []).length
  const latin = (text.replace(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g, ' ').match(/[A-Za-z0-9_'’-]+/g) ?? []).length
  const words = cjk + latin
  const minutes = words ? Math.max(1, Math.round(words / 400)) : 0
  return { lines, words, minutes }
})

const docTitle = computed(() => {
  const h = state.input.match(/^#\s+(.+)$/m)?.[1]?.trim()
  if (!h) return 'markdown'
  return h.replace(/[\\/:*?"<>|]/g, '_').slice(0, 40) || 'markdown'
})

const copied = ref(false)

async function copyHtml() {
  if (!html.value) return
  await navigator.clipboard.writeText(html.value)
  copied.value = true
  setTimeout(() => (copied.value = false), 1200)
  toast('HTML 已复制到剪贴板')
}

function exportHtml() {
  if (!html.value) return
  const doc = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${docTitle.value}</title>
<style>
body { font: 15px/1.85 -apple-system, 'PingFang SC', 'HarmonyOS Sans SC', 'Microsoft YaHei', 'Segoe UI', sans-serif; color: #1c1917; max-width: 760px; margin: 48px auto; padding: 0 28px; }
h1, h2, h3, h4 { font-weight: 700; letter-spacing: -0.01em; line-height: 1.35; }
h1 { font-size: 1.75em; margin: 0.4em 0 0.6em; }
h2 { font-size: 1.3em; margin: 1.7em 0 0.5em; border-bottom: 1px solid #e4e0d8; padding-bottom: 0.3em; }
h3 { font-size: 1.12em; margin: 1.3em 0 0.4em; }
h4 { font-size: 1em; margin: 1.1em 0 0.35em; }
p { margin: 0.85em 0; }
a { color: #c23a00; text-decoration: underline; text-underline-offset: 3px; text-decoration-color: rgba(194, 58, 0, 0.4); }
a:hover { text-decoration-color: #c23a00; }
strong { font-weight: 650; }
ul, ol { padding-left: 1.7em; margin: 0.85em 0; }
li { margin: 0.3em 0; }
li::marker { color: #c23a00; }
input[type='checkbox'] { accent-color: #ff4d00; margin-right: 0.45em; }
li:has(> input[type='checkbox']) { list-style: none; margin-left: -1.3em; }
code { font-family: 'JetBrains Mono', ui-monospace, Menlo, Consolas, monospace; font-size: 0.86em; background: #f1eee8; border: 1px solid #e4e0d8; border-radius: 6px; padding: 0.12em 0.4em; color: #e11d48; }
pre { position: relative; background: #edeae3; border: 1px solid #e4e0d8; border-radius: 12px; padding: 1em 1.15em; overflow-x: auto; margin: 1.1em 0; }
pre[data-lang]::before { content: attr(data-lang); position: absolute; top: 8px; right: 12px; font-family: 'JetBrains Mono', monospace; font-size: 10px; text-transform: uppercase; letter-spacing: 0.08em; color: #a8a29e; }
pre code { background: none; border: none; padding: 0; color: #1c1917; font-size: 12.8px; line-height: 1.75; }
blockquote { margin: 1.1em 0; padding: 0.7em 1.2em; border-left: 3px solid #ff4d00; background: #fff0e8; border-radius: 0 10px 10px 0; color: #57534e; }
blockquote p { margin: 0.25em 0; }
table { width: 100%; border-collapse: collapse; margin: 1.2em 0; font-size: 0.92em; }
th, td { border: 1px solid #e4e0d8; padding: 0.5em 0.85em; text-align: left; }
th { background: #f1eee8; font-weight: 600; }
tbody tr:nth-child(2n) { background: rgba(241, 238, 232, 0.45); }
hr { border: none; border-top: 1px solid #e4e0d8; margin: 2em 0; }
img { max-width: 100%; border-radius: 10px; border: 1px solid #e4e0d8; }
</style>
</head>
<body>
<article>
${html.value}
</article>
</body>
</html>`
  const blob = new Blob([doc], { type: 'text/html;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${docTitle.value}.html`
  a.click()
  URL.revokeObjectURL(url)
  toast('已导出独立 HTML 文件')
}
</script>

<template>
  <ToolShell :tool="tool">
    <div class="mb-4 flex flex-wrap items-center gap-x-4 gap-y-3">
      <SegmentedControl v-model="state.mode" :options="MODES" />
      <span class="font-mono text-[11.5px] text-ink-3">
        {{ stats.words }} 字 · {{ stats.lines }} 行 · 约 {{ stats.minutes }} 分钟
      </span>
      <div class="ml-auto flex items-center gap-1.5">
        <button
          class="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[12.5px] font-medium text-ink-2 transition-all hover:border-teal/40 hover:text-teal"
          @click="state.input = SAMPLE"
        >
          <Sparkles :size="14" />
          示例
        </button>
        <button
          class="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[12.5px] font-medium text-ink-2 transition-all hover:border-teal/40 hover:text-teal disabled:opacity-40"
          :disabled="!html"
          @click="copyHtml"
        >
          <Check v-if="copied" :size="14" class="text-teal" />
          <Copy v-else :size="14" />
          复制 HTML
        </button>
        <button
          class="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[12.5px] font-medium text-ink-2 transition-all hover:border-accent/40 hover:text-accent-ink disabled:opacity-40"
          :disabled="!html"
          @click="exportHtml"
        >
          <Download :size="14" />
          导出
        </button>
      </div>
    </div>

    <div class="flex flex-col gap-3 lg:flex-row">
      <div v-if="state.mode !== 'preview'" class="h-[24rem] min-w-0 flex-1 sm:h-[26rem] lg:h-[30rem]">
        <IOPanel v-model="state.input" label="Markdown" lang="text" placeholder="输入 Markdown…" tall class="h-full" />
      </div>
      <div
        v-if="state.mode !== 'edit'"
        class="min-w-0 flex-1"
        :class="state.mode === 'split' ? 'h-[24rem] sm:h-[26rem] lg:h-[30rem]' : 'h-[28rem] sm:h-[32rem]'"
      >
        <div class="flex h-full flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-card">
          <div class="flex items-center gap-2 border-b border-line px-4 py-2.5">
            <Eye :size="14" class="text-ink-3" />
            <span class="font-display text-[13px] font-semibold tracking-wide">预览</span>
            <span class="ml-auto font-mono text-[10.5px] text-ink-3">CommonMark + GFM · DOMPurify</span>
          </div>
          <div v-if="!html" class="flex flex-1 items-center justify-center text-[12.5px] text-ink-3">
            在左侧输入 Markdown，这里实时渲染
          </div>
          <div v-else class="md-body min-h-0 flex-1 overflow-auto px-6 py-5 text-[14.5px]" v-html="html" />
        </div>
      </div>
    </div>

    <p class="mt-3 font-mono text-[11px] leading-relaxed text-ink-3">
      遵循 CommonMark + GFM：表格、任务清单、删除线、自动链接均支持；外链新窗口打开，输出经 DOMPurify 消毒；「导出」生成带完整排版样式的独立 HTML 文件。
    </p>
  </ToolShell>
</template>

<style>
.md-body { color: var(--ink); line-height: 1.85; word-break: break-word; }
.md-body > :first-child { margin-top: 0; }
.md-body > :last-child { margin-bottom: 0; }
.md-body h1 { font-family: var(--font-display); font-size: 1.6em; font-weight: 700; letter-spacing: -0.015em; line-height: 1.35; margin: 1.8em 0 0.65em; }
.md-body h2 { font-family: var(--font-display); font-size: 1.28em; font-weight: 700; letter-spacing: -0.01em; margin: 1.7em 0 0.55em; border-bottom: 1px solid var(--line); padding-bottom: 0.32em; }
.md-body h3 { font-family: var(--font-display); font-size: 1.13em; font-weight: 650; margin: 1.4em 0 0.45em; }
.md-body h4, .md-body h5, .md-body h6 { font-weight: 600; margin: 1.2em 0 0.4em; }
.md-body p { margin: 0.85em 0; }
.md-body a { color: var(--accent-ink); font-weight: 500; text-decoration: underline; text-underline-offset: 3px; text-decoration-thickness: 1px; text-decoration-color: color-mix(in srgb, var(--accent-ink) 35%, transparent); transition: text-decoration-color 0.15s ease, background-color 0.15s ease; }
.md-body a:hover { text-decoration-color: var(--accent-ink); background: color-mix(in srgb, var(--accent) 8%, transparent); border-radius: 3px; }
.md-body ul, .md-body ol { margin: 0.85em 0; padding-left: 1.7em; }
.md-body ul { list-style: disc; }
.md-body ol { list-style: decimal; }
.md-body li { margin: 0.32em 0; }
.md-body li::marker { color: var(--accent-ink); }
.md-body li > ul, .md-body li > ol { margin: 0.3em 0; }
.md-body li:has(> input[type='checkbox']) { list-style: none; margin-left: -1.3em; }
.md-body input[type='checkbox'] { accent-color: var(--accent); margin-right: 0.45em; transform: translateY(1px); }
.md-body code { font-family: var(--font-mono); font-size: 0.86em; background: var(--surface-2); border: 1px solid var(--line); border-radius: 6px; padding: 0.12em 0.42em; color: var(--rose); }
.md-body pre { position: relative; background: var(--bg-deep); border: 1px solid var(--line); border-radius: 12px; padding: 1em 1.15em; overflow-x: auto; margin: 1.15em 0; }
.md-body pre[data-lang]::before { content: attr(data-lang); position: absolute; top: 8px; right: 13px; font-family: var(--font-mono); font-size: 10px; text-transform: uppercase; letter-spacing: 0.08em; color: var(--ink-3); }
.md-body pre code { background: none; border: none; padding: 0; color: var(--ink); font-size: 12.8px; line-height: 1.75; }
.md-body blockquote { margin: 1.15em 0; padding: 0.7em 1.25em; border-left: 3px solid var(--accent); background: var(--accent-soft); border-radius: 0 10px 10px 0; color: var(--ink-2); }
.md-body blockquote p { margin: 0.25em 0; }
.md-body blockquote blockquote { margin: 0.5em 0; }
.md-body table { width: 100%; border-collapse: collapse; margin: 1.2em 0; font-size: 0.93em; }
.md-body th, .md-body td { border: 1px solid var(--line); padding: 0.5em 0.85em; text-align: left; }
.md-body th { background: var(--surface-2); font-weight: 600; color: var(--ink); }
.md-body tbody tr:nth-child(2n) { background: color-mix(in srgb, var(--surface-2) 40%, transparent); }
.md-body hr { border: none; border-top: 1px solid var(--line); margin: 2em 0; }
.md-body img { max-width: 100%; border-radius: 10px; border: 1px solid var(--line); }
.md-body strong { color: var(--ink); font-weight: 650; }
.md-body del { color: var(--ink-3); }
</style>
