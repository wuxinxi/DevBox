<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { EditorState, Compartment } from '@codemirror/state'
import {
  EditorView,
  keymap,
  placeholder as cmPlaceholder,
  drawSelection,
  lineNumbers,
} from '@codemirror/view'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import {
  bracketMatching,
  syntaxHighlighting,
  HighlightStyle,
  foldGutter,
  codeFolding,
} from '@codemirror/language'
import { tags } from '@lezer/highlight'
import { json, jsonParseLinter } from '@codemirror/lang-json'
import { javascript } from '@codemirror/lang-javascript'
import { linter, lintGutter } from '@codemirror/lint'

const props = withDefaults(
  defineProps<{
    modelValue: string
    readonly?: boolean
    placeholder?: string
    wrap?: boolean
    lang?: 'text' | 'json' | 'ts' | 'sql'
    lineNumbers?: boolean
    lint?: boolean
    fold?: boolean
  }>(),
  { readonly: false, placeholder: '', wrap: true, lang: 'text', lineNumbers: false, lint: false, fold: false },
)

const emit = defineEmits<{ 'update:modelValue': [value: string] }>()

const host = ref<HTMLElement>()
let view: EditorView | undefined
const readonlyComp = new Compartment()
const langComp = new Compartment()

const highlight = HighlightStyle.define([
  { tag: tags.propertyName, color: 'var(--blue)' },
  { tag: tags.string, color: 'var(--teal)' },
  { tag: tags.number, color: 'var(--violet)' },
  { tag: tags.bool, color: 'var(--amber)' },
  { tag: tags.null, color: 'var(--rose)' },
  { tag: tags.keyword, color: 'var(--accent-ink)', fontWeight: '600' },
  { tag: tags.typeName, color: 'var(--blue)' },
  { tag: tags.className, color: 'var(--blue)' },
  { tag: tags.punctuation, color: 'var(--ink-3)' },
  { tag: tags.bracket, color: 'var(--ink-2)' },
  { tag: tags.operator, color: 'var(--ink-2)' },
  { tag: tags.comment, color: 'var(--ink-3)', fontStyle: 'italic' },
])

const theme = EditorView.theme({
  '&': { height: '100%', color: 'var(--ink)', backgroundColor: 'transparent' },
  '.cm-scroller': { overflow: 'auto' },
  '.cm-content': { caretColor: 'var(--accent)', padding: '12px 0' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--accent)', borderLeftWidth: '2px' },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground': {
    backgroundColor: 'var(--selection) !important',
    boxShadow: 'inset 0 0 0 1px var(--selection-ring) !important',
    borderRadius: '2px',
  },
  '.cm-line': { padding: '0 16px' },
  '.cm-placeholder': { color: 'var(--ink-3)', fontStyle: 'normal' },
  '.cm-activeLine': { backgroundColor: 'transparent' },
  '.cm-selectionMatch': { backgroundColor: 'var(--accent-soft)' },
  '.cm-matchingBracket': { backgroundColor: 'var(--accent-soft)', outline: '1px solid var(--accent)' },
  '.cm-gutters': {
    backgroundColor: 'transparent',
    color: 'var(--ink-3)',
    border: 'none',
    borderRight: '1px solid var(--line)',
  },
  '.cm-lineNumbers .cm-gutterElement': { padding: '0 8px 0 12px', minWidth: '34px' },
  '.cm-foldGutter .cm-gutterElement': { padding: '0 4px', color: 'var(--ink-3)' },
  '.cm-foldGutter .cm-gutterElement:hover': { color: 'var(--accent)' },
  '.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'var(--accent-ink)' },
  '.cm-tooltip': {
    backgroundColor: 'var(--surface)',
    border: '1px solid var(--line-2)',
    borderRadius: '8px',
    color: 'var(--ink)',
    boxShadow: 'var(--shadow-lift)',
  },
  '.cm-tooltip.cm-tooltip-lint': { padding: '4px' },
  '.cm-diagnostic': { padding: '4px 8px', fontSize: '12px', borderLeft: '3px solid var(--danger)' },
  '.cm-diagnostic-error': { borderLeftColor: 'var(--danger)' },
  '.cm-lintRange-error, .cm-lintPoint-error': {
    backgroundImage: 'none',
    textDecoration: 'underline wavy var(--danger)',
    textUnderlineOffset: '3px',
  },
  '.cm-lint-marker-error': { color: 'var(--danger)' },
})

onMounted(() => {
  const extensions = [
    history(),
    drawSelection(),
    bracketMatching(),
    keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
    theme,
    cmPlaceholder(props.placeholder),
    readonlyComp.of([EditorState.readOnly.of(props.readonly), EditorView.editable.of(!props.readonly)]),
    props.wrap ? EditorView.lineWrapping : [],
    EditorView.updateListener.of((u) => {
      if (u.docChanged) emit('update:modelValue', u.state.doc.toString())
    }),
  ]
  if (props.lang !== 'text') extensions.push(syntaxHighlighting(highlight))
  if (props.lang === 'json') extensions.push(langComp.of(json()))
  else if (props.lang === 'ts') extensions.push(langComp.of(javascript({ typescript: true })))
  else extensions.push(langComp.of([]))
  if (props.lint && props.lang === 'json') extensions.push(linter(jsonParseLinter()), lintGutter())
  if (props.lineNumbers) extensions.push(lineNumbers())
  if (props.fold) extensions.push(codeFolding(), foldGutter())

  view = new EditorView({ parent: host.value!, state: EditorState.create({ doc: props.modelValue, extensions }) })

  if (props.lang === 'sql') {
    import('@codemirror/lang-sql').then(({ sql }) => {
      view?.dispatch({ effects: langComp.reconfigure(sql()) })
    })
  }
})

watch(
  () => props.modelValue,
  (v) => {
    if (view && v !== view.state.doc.toString()) {
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: v } })
    }
  },
)

watch(
  () => props.readonly,
  (r) => {
    view?.dispatch({
      effects: readonlyComp.reconfigure([EditorState.readOnly.of(r), EditorView.editable.of(!r)]),
    })
  },
)

onBeforeUnmount(() => view?.destroy())
</script>

<template>
  <div ref="host" class="h-full min-h-0 overflow-hidden" />
</template>