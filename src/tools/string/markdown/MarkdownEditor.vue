<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { EditorState } from '@codemirror/state'
import {
  EditorView,
  keymap,
  placeholder as cmPlaceholder,
  drawSelection,
  lineNumbers,
  highlightActiveLine,
} from '@codemirror/view'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { bracketMatching, syntaxHighlighting, HighlightStyle } from '@codemirror/language'
import { markdown } from '@codemirror/lang-markdown'
import { tags } from '@lezer/highlight'

const props = withDefaults(
  defineProps<{
    modelValue: string
    placeholder?: string
    showLineNumbers?: boolean
  }>(),
  {
    placeholder: '开始书写 Markdown… 支持拖拽 .md 文件或粘贴图片',
    showLineNumbers: true,
  },
)

const emit = defineEmits<{
  'update:modelValue': [value: string]
  'scroll-ratio': [ratio: number]
  'file-loaded': [name: string]
  'image-inserted': [name: string]
}>()

const host = ref<HTMLElement>()
const dragging = ref(false)
let view: EditorView | undefined
let isProgrammaticScroll = false

const mdHighlight = HighlightStyle.define([
  { tag: tags.heading1, color: 'var(--ink)', fontWeight: '700', fontSize: '1.16em' },
  { tag: tags.heading2, color: 'var(--ink)', fontWeight: '700', fontSize: '1.08em' },
  { tag: tags.heading3, color: 'var(--ink)', fontWeight: '650' },
  { tag: tags.heading, color: 'var(--ink)', fontWeight: '650' },
  { tag: tags.strong, color: 'var(--ink)', fontWeight: '700' },
  { tag: tags.emphasis, color: 'var(--ink-2)', fontStyle: 'italic' },
  { tag: tags.strikethrough, color: 'var(--ink-3)', textDecoration: 'line-through' },
  { tag: tags.link, color: 'var(--blue)', textDecoration: 'underline' },
  { tag: tags.url, color: 'var(--teal)' },
  { tag: tags.monospace, color: 'var(--rose)' },
  { tag: tags.quote, color: 'var(--ink-2)', fontStyle: 'italic' },
  { tag: tags.list, color: 'var(--accent-ink)', fontWeight: '600' },
  { tag: tags.processingInstruction, color: 'var(--accent-ink)', opacity: '0.85' },
  { tag: tags.meta, color: 'var(--ink-3)' },
  { tag: tags.contentSeparator, color: 'var(--line-2)' },
])

const editorTheme = EditorView.theme({
  '&': { height: '100%', color: 'var(--ink)', backgroundColor: 'transparent' },
  '.cm-scroller': { overflow: 'auto', scrollBehavior: 'auto' },
  '.cm-content': { caretColor: 'var(--accent)', padding: '16px 0 48px' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--accent)', borderLeftWidth: '2px' },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground': {
    backgroundColor: 'var(--selection) !important',
    boxShadow: 'inset 0 0 0 1px var(--selection-ring) !important',
    borderRadius: '2px',
  },
  '.cm-line': { padding: '0 18px', lineHeight: '1.78' },
  '.cm-placeholder': { color: 'var(--ink-3)', fontStyle: 'normal' },
  '.cm-activeLine': { backgroundColor: 'color-mix(in srgb, var(--surface-2) 55%, transparent)' },
  '.cm-gutters': {
    backgroundColor: 'transparent',
    color: 'var(--ink-3)',
    border: 'none',
    borderRight: '1px solid var(--line)',
  },
  '.cm-lineNumbers .cm-gutterElement': { padding: '0 10px 0 12px', minWidth: '38px', fontSize: '11.5px' },
  '.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'var(--accent-ink)', fontWeight: '600' },
})

function wrapSelection(before: string, after = before, fallback = '文本') {
  if (!view) return
  const { from, to } = view.state.selection.main
  const selected = view.state.sliceDoc(from, to) || fallback
  const insert = `${before}${selected}${after}`
  view.dispatch({
    changes: { from, to, insert },
    selection: { anchor: from + before.length, head: from + before.length + selected.length },
  })
  view.focus()
}

function insertLinePrefix(prefix: string) {
  if (!view) return
  const { from } = view.state.selection.main
  const line = view.state.doc.lineAt(from)
  const text = line.text
  if (text.startsWith(prefix)) {
    view.dispatch({ changes: { from: line.from, to: line.from + prefix.length, insert: '' } })
  } else {
    view.dispatch({ changes: { from: line.from, to: line.from, insert: prefix } })
  }
  view.focus()
}

function insertSnippet(snippet: string) {
  if (!view) return
  const { from, to } = view.state.selection.main
  const line = view.state.doc.lineAt(from)
  const needLeadingBreak = line.text.trim().length > 0 && from > line.from ? '\n\n' : ''
  const insert = `${needLeadingBreak}${snippet}`
  view.dispatch({
    changes: { from, to, insert },
    selection: { anchor: from + insert.length },
  })
  view.focus()
}

function scrollToRatio(ratio: number) {
  if (!view) return
  const scroller = view.scrollDOM
  const max = scroller.scrollHeight - scroller.clientHeight
  if (max <= 0) return
  isProgrammaticScroll = true
  scroller.scrollTop = Math.round(max * Math.max(0, Math.min(1, ratio)))
  requestAnimationFrame(() => {
    isProgrammaticScroll = false
  })
}

function focus() {
  view?.focus()
}

function readImageFile(file: File) {
  const reader = new FileReader()
  reader.onload = () => {
    const dataUrl = typeof reader.result === 'string' ? reader.result : ''
    if (!dataUrl) return
    const alt = file.name.replace(/\.[^.]+$/, '') || 'image'
    insertSnippet(`![${alt}](${dataUrl})`)
    emit('image-inserted', file.name)
  }
  reader.readAsDataURL(file)
}

function handleDrop(e: DragEvent) {
  dragging.value = false
  const file = e.dataTransfer?.files?.[0]
  if (!file) return
  if (file.type.startsWith('image/')) {
    e.preventDefault()
    readImageFile(file)
    return
  }
  if (/\.(md|markdown|txt)$/i.test(file.name) || file.type.startsWith('text/')) {
    e.preventDefault()
    file.text().then((content) => {
      emit('update:modelValue', content)
      emit('file-loaded', file.name)
    })
  }
}

function handlePaste(e: ClipboardEvent) {
  const items = e.clipboardData?.items
  if (!items) return
  for (const item of items) {
    if (item.type.startsWith('image/')) {
      const file = item.getAsFile()
      if (file) {
        e.preventDefault()
        readImageFile(file)
        return
      }
    }
  }
}

const mdKeymap = keymap.of([
  { key: 'Mod-b', run: () => (wrapSelection('**', '**', '加粗文本'), true) },
  { key: 'Mod-i', run: () => (wrapSelection('*', '*', '斜体文本'), true) },
  { key: 'Mod-e', run: () => (wrapSelection('`', '`', 'code'), true) },
  { key: 'Mod-Shift-k', run: () => (insertSnippet('```ts\n// 在此输入代码\n```'), true) },
  { key: 'Mod-Alt-k', run: () => (wrapSelection('[', '](https://)', '链接文字'), true) },
])

let scrollCleanup: (() => void) | undefined

onMounted(() => {
  const extensions = [
    history(),
    drawSelection(),
    bracketMatching(),
    highlightActiveLine(),
    markdown(),
    syntaxHighlighting(mdHighlight),
    mdKeymap,
    keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
    editorTheme,
    cmPlaceholder(props.placeholder),
    EditorView.lineWrapping,
    EditorView.updateListener.of((u) => {
      if (u.docChanged) emit('update:modelValue', u.state.doc.toString())
    }),
  ]
  if (props.showLineNumbers) extensions.push(lineNumbers())

  view = new EditorView({
    parent: host.value!,
    state: EditorState.create({ doc: props.modelValue, extensions }),
  })

  const scroller = view.scrollDOM
  const onScroll = () => {
    if (isProgrammaticScroll) return
    const max = scroller.scrollHeight - scroller.clientHeight
    if (max > 0) emit('scroll-ratio', scroller.scrollTop / max)
  }
  scroller.addEventListener('scroll', onScroll, { passive: true })
  scrollCleanup = () => scroller.removeEventListener('scroll', onScroll)
})

watch(
  () => props.modelValue,
  (v) => {
    if (view && v !== view.state.doc.toString()) {
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: v } })
    }
  },
)

onBeforeUnmount(() => {
  scrollCleanup?.()
  view?.destroy()
})

defineExpose({ wrapSelection, insertLinePrefix, insertSnippet, scrollToRatio, focus })
</script>

<template>
  <div
    class="relative h-full min-h-0 overflow-hidden"
    @dragover.prevent="dragging = true"
    @dragleave="dragging = false"
    @drop="handleDrop"
    @paste="handlePaste"
  >
    <div ref="host" class="h-full min-h-0 overflow-hidden" />
    <div
      v-if="dragging"
      class="pointer-events-none absolute inset-2 z-10 flex items-center justify-center rounded-xl border-2 border-dashed border-accent bg-accent-soft/90 text-[0.8125rem] font-medium text-accent-ink backdrop-blur-xs"
    >
      松开以导入 .md 文件或插入图片
    </div>
  </div>
</template>
