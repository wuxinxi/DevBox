import { Marked, type Tokens } from 'marked'
import DOMPurify from 'dompurify'
import hljs from 'highlight.js/lib/core'
import typescript from 'highlight.js/lib/languages/typescript'
import javascript from 'highlight.js/lib/languages/javascript'
import json from 'highlight.js/lib/languages/json'
import bash from 'highlight.js/lib/languages/bash'
import python from 'highlight.js/lib/languages/python'
import css from 'highlight.js/lib/languages/css'
import xml from 'highlight.js/lib/languages/xml'
import sql from 'highlight.js/lib/languages/sql'
import go from 'highlight.js/lib/languages/go'
import rust from 'highlight.js/lib/languages/rust'
import java from 'highlight.js/lib/languages/java'
import yaml from 'highlight.js/lib/languages/yaml'
import diff from 'highlight.js/lib/languages/diff'
import markdownLang from 'highlight.js/lib/languages/markdown'

hljs.registerLanguage('typescript', typescript)
hljs.registerLanguage('ts', typescript)
hljs.registerLanguage('javascript', javascript)
hljs.registerLanguage('js', javascript)
hljs.registerLanguage('json', json)
hljs.registerLanguage('bash', bash)
hljs.registerLanguage('sh', bash)
hljs.registerLanguage('shell', bash)
hljs.registerLanguage('python', python)
hljs.registerLanguage('py', python)
hljs.registerLanguage('css', css)
hljs.registerLanguage('xml', xml)
hljs.registerLanguage('html', xml)
hljs.registerLanguage('vue', xml)
hljs.registerLanguage('sql', sql)
hljs.registerLanguage('go', go)
hljs.registerLanguage('rust', rust)
hljs.registerLanguage('rs', rust)
hljs.registerLanguage('java', java)
hljs.registerLanguage('yaml', yaml)
hljs.registerLanguage('yml', yaml)
hljs.registerLanguage('diff', diff)
hljs.registerLanguage('markdown', markdownLang)
hljs.registerLanguage('md', markdownLang)

export interface TocItem {
  id: string
  level: number
  text: string
}

export interface RenderResult {
  html: string
  toc: TocItem[]
}

const ALERT_META: Record<string, { label: string; kind: string }> = {
  NOTE: { label: '说明', kind: 'note' },
  TIP: { label: '技巧', kind: 'tip' },
  IMPORTANT: { label: '重要', kind: 'important' },
  WARNING: { label: '警告', kind: 'warning' },
  CAUTION: { label: '注意', kind: 'caution' },
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function slugify(text: string, seen: Map<string, number>): string {
  const base =
    text
      .toLowerCase()
      .replace(/<[^>]+>/g, '')
      .replace(/[^\p{L}\p{N}\s-]/gu, '')
      .trim()
      .replace(/\s+/g, '-') || 'section'
  const count = seen.get(base) ?? 0
  seen.set(base, count + 1)
  return count === 0 ? `md-${base}` : `md-${base}-${count}`
}

export function renderMarkdown(source: string): RenderResult {
  if (!source.trim()) return { html: '', toc: [] }

  const toc: TocItem[] = []
  const slugCounts = new Map<string, number>()
  let taskIndex = 0

  const instance = new Marked({
    gfm: true,
    breaks: true,
  })

  instance.use({
    renderer: {
      heading(this: { parser: { parseInline: (tokens: Tokens.Generic[]) => string } }, token: Tokens.Heading) {
        const inner = this.parser.parseInline(token.tokens)
        const plain = token.text.replace(/[*_`~[\]()]/g, '').trim()
        const id = slugify(plain, slugCounts)
        if (token.depth <= 4) {
          toc.push({ id, level: token.depth, text: plain })
        }
        return `<h${token.depth} id="${id}">${inner}</h${token.depth}>\n`
      },

      code(token: Tokens.Code) {
        const rawLang = (token.lang || '').trim().split(/\s+/)[0]?.toLowerCase() || ''
        let highlighted: string
        if (rawLang && hljs.getLanguage(rawLang)) {
          highlighted = hljs.highlight(token.text, { language: rawLang, ignoreIllegals: true }).value
        } else {
          highlighted = escapeHtml(token.text)
        }
        const langAttr = rawLang ? ` data-lang="${escapeHtml(rawLang)}"` : ''
        const langBadge = rawLang ? `<span class="md-code-lang">${escapeHtml(rawLang)}</span>` : ''
        return `<div class="md-code-wrap"${langAttr}><div class="md-code-bar">${langBadge}<button type="button" class="md-code-copy" data-copy-code="1">复制</button></div><pre><code class="hljs${rawLang ? ` language-${escapeHtml(rawLang)}` : ''}">${highlighted}</code></pre></div>\n`
      },

      blockquote(this: { parser: { parse: (tokens: Tokens.Generic[]) => string } }, token: Tokens.Blockquote) {
        const body = this.parser.parse(token.tokens)
        const alertMatch = body.match(/^\s*<p>\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*(?:<br\s*\/?>|\n)?([\s\S]*)/i)
        if (alertMatch) {
          const key = alertMatch[1]!.toUpperCase()
          const meta = ALERT_META[key]!
          const rest = alertMatch[2]!.trim()
          const content = rest.startsWith('</p>') ? rest.slice(4) : `<p>${rest}`
          return `<div class="md-alert md-alert-${meta.kind}" data-alert="${meta.kind}"><div class="md-alert-title">${meta.label}</div><div class="md-alert-body">${content}</div></div>\n`
        }
        return `<blockquote>${body}</blockquote>\n`
      },

      listitem(this: { parser: { parse: (tokens: Tokens.Generic[]) => string } }, item: Tokens.ListItem) {
        let body = this.parser.parse(item.tokens)
        if (item.task) {
          const idx = taskIndex++
          const checkedAttr = item.checked ? ' checked' : ''
          const checkbox = `<input type="checkbox" class="md-task-cb" data-task-index="${idx}"${checkedAttr} />`
          if (body.startsWith('<p>')) {
            body = body.replace(/^<p>/, `<p>${checkbox}`)
          } else {
            body = `${checkbox}${body}`
          }
          return `<li class="md-task-item${item.checked ? ' is-checked' : ''}">${body}</li>\n`
        }
        return `<li>${body}</li>\n`
      },

      link(this: { parser: { parseInline: (tokens: Tokens.Generic[]) => string } }, token: Tokens.Link) {
        const text = this.parser.parseInline(token.tokens)
        const href = escapeHtml(token.href || '')
        const title = token.title ? ` title="${escapeHtml(token.title)}"` : ''
        const isExternal = /^https?:/i.test(token.href || '')
        const extAttrs = isExternal ? ' target="_blank" rel="noopener noreferrer"' : ''
        return `<a href="${href}"${title}${extAttrs}>${text}</a>`
      },
    },
  })

  const raw = instance.parse(source) as string
  const clean = DOMPurify.sanitize(raw, {
    ADD_TAGS: ['input', 'button'],
    ADD_ATTR: ['type', 'checked', 'data-lang', 'data-copy-code', 'data-task-index', 'data-alert', 'target', 'rel', 'id', 'class'],
  })

  return { html: clean, toc }
}

/**
 * Toggle the N-th GFM task list item ([ ] <-> [x]) directly in markdown source,
 * skipping fenced code blocks.
 */
export function toggleTaskAtIndex(source: string, targetIndex: number): string {
  const lines = source.split('\n')
  let inFence = false
  let fenceChar = ''
  let current = 0

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    const fenceMatch = line.match(/^\s*(`{3,}|~{3,})/)
    if (fenceMatch) {
      const marker = fenceMatch[1]![0]!
      if (!inFence) {
        inFence = true
        fenceChar = marker
      } else if (marker === fenceChar) {
        inFence = false
      }
      continue
    }
    if (inFence) continue

    const taskMatch = line.match(/^(\s*(?:[-*+]|\d+\.)\s+\[)([ xX])(\]\s+)/)
    if (taskMatch) {
      if (current === targetIndex) {
        const nextMark = taskMatch[2] === ' ' ? 'x' : ' '
        lines[i] = line.replace(/^(\s*(?:[-*+]|\d+\.)\s+\[)[ xX](\]\s+)/, `$1${nextMark}$2`)
        return lines.join('\n')
      }
      current++
    }
  }
  return source
}

/**
 * Pangu-style Chinese/English & number spacing formatter.
 * Preserves fenced code blocks, inline code spans, and markdown link URLs.
 */
export function formatChineseSpacing(source: string): string {
  const lines = source.split('\n')
  let inFence = false
  let fenceChar = ''

  const formatSegment = (text: string): string => {
    const cjk = '[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]'
    const an = '[A-Za-z0-9]'
    return text
      .replace(new RegExp(`(${cjk})(${an})`, 'g'), '$1 $2')
      .replace(new RegExp(`(${an})(${cjk})`, 'g'), '$1 $2')
      .replace(new RegExp(`(${cjk})([%$€£¥])`, 'g'), '$1 $2')
      .replace(new RegExp(`(%)([\\u4e00-\\u9fff])`, 'g'), '$1 $2')
  }

  return lines
    .map((line) => {
      const fenceMatch = line.match(/^\s*(`{3,}|~{3,})/)
      if (fenceMatch) {
        const marker = fenceMatch[1]![0]!
        if (!inFence) {
          inFence = true
          fenceChar = marker
        } else if (marker === fenceChar) {
          inFence = false
        }
        return line
      }
      if (inFence) return line

      // Split by inline code spans and markdown links/images so URLs and code are untouched
      const parts = line.split(/(`[^`]+`|!?\[[^\]]*\]\([^)]+\)|https?:\/\/\S+)/g)
      return parts
        .map((part, idx) => {
          if (idx % 2 === 1) {
            // If it's a markdown link [label](url), only format the label
            const linkMatch = part.match(/^(!?\[)([^\]]*)(\]\([^)]+\))$/)
            if (linkMatch) {
              return `${linkMatch[1]}${formatSegment(linkMatch[2]!)}${linkMatch[3]}`
            }
            return part
          }
          return formatSegment(part)
        })
        .join('')
    })
    .join('\n')
}
