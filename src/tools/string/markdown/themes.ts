export type PreviewThemeId = 'editorial' | 'github' | 'wechat' | 'minimal'

export interface PreviewThemeMeta {
  id: PreviewThemeId
  name: string
  tagline: string
}

export const PREVIEW_THEMES: PreviewThemeMeta[] = [
  { id: 'editorial', name: '纸墨杂志', tagline: '暖纸质感 · 适合博客与长文' },
  { id: 'github', name: 'GitHub', tagline: '清爽规范 · 适合开源文档' },
  { id: 'wechat', name: '公众号', tagline: '精致排版 · 复制富文本直贴' },
  { id: 'minimal', name: '极简技术', tagline: '锐利高对比 · 适合技术方案' },
]

interface ThemeTokens {
  bg: string
  text: string
  muted: string
  heading: string
  accent: string
  accentSoft: string
  border: string
  surface: string
  codeBg: string
  codeText: string
  inlineCodeBg: string
  inlineCodeText: string
  fontBody: string
  fontHeading: string
  maxWidth: string
  h1Extra: string
  h2Extra: string
  blockquoteExtra: string
}

const EXPORT_TOKENS: Record<PreviewThemeId, ThemeTokens> = {
  editorial: {
    bg: '#fdfcfa',
    text: '#1c1917',
    muted: '#57534e',
    heading: '#1c1917',
    accent: '#c23a00',
    accentSoft: '#fff0e8',
    border: '#e4e0d8',
    surface: '#f5f3ef',
    codeBg: '#f1eee8',
    codeText: '#1c1917',
    inlineCodeBg: '#f1eee8',
    inlineCodeText: '#e11d48',
    fontBody: "15px/1.85 -apple-system, 'PingFang SC', 'HarmonyOS Sans SC', 'Microsoft YaHei', sans-serif",
    fontHeading: "'Space Grotesk', -apple-system, 'PingFang SC', sans-serif",
    maxWidth: '760px',
    h1Extra: 'font-size:1.75em;margin:0.4em 0 0.65em;',
    h2Extra: 'font-size:1.3em;margin:1.7em 0 0.55em;border-bottom:1px solid #e4e0d8;padding-bottom:0.32em;',
    blockquoteExtra: 'border-left:3px solid #ff4d00;background:#fff0e8;border-radius:0 10px 10px 0;',
  },
  github: {
    bg: '#ffffff',
    text: '#1f2328',
    muted: '#59636e',
    heading: '#1f2328',
    accent: '#0969da',
    accentSoft: '#ddf4ff',
    border: '#d1d9e0',
    surface: '#f6f8fa',
    codeBg: '#f6f8fa',
    codeText: '#1f2328',
    inlineCodeBg: 'rgba(175,184,193,0.2)',
    inlineCodeText: '#1f2328',
    fontBody: "15px/1.7 -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', sans-serif",
    fontHeading: "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', sans-serif",
    maxWidth: '820px',
    h1Extra: 'font-size:1.85em;margin:0.3em 0 0.65em;border-bottom:1px solid #d1d9e0;padding-bottom:0.3em;',
    h2Extra: 'font-size:1.38em;margin:1.6em 0 0.55em;border-bottom:1px solid #d1d9e0;padding-bottom:0.3em;',
    blockquoteExtra: 'border-left:4px solid #d1d9e0;background:transparent;color:#59636e;',
  },
  wechat: {
    bg: '#ffffff',
    text: '#2c2c2c',
    muted: '#6e6e6e',
    heading: '#1a1a1a',
    accent: '#07c160',
    accentSoft: '#eefaf3',
    border: '#e8e8e8',
    surface: '#f7f8fa',
    codeBg: '#f7f8fa',
    codeText: '#2c2c2c',
    inlineCodeBg: '#eefaf3',
    inlineCodeText: '#059669',
    fontBody: "15.5px/1.9 -apple-system, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif",
    fontHeading: "-apple-system, 'PingFang SC', 'Microsoft YaHei', sans-serif",
    maxWidth: '680px',
    h1Extra: 'font-size:1.55em;margin:0.5em 0 0.9em;text-align:center;',
    h2Extra: 'font-size:1.2em;margin:1.8em 0 0.7em;padding:0.25em 0.75em;border-left:4px solid #07c160;background:#eefaf3;border-radius:0 6px 6px 0;',
    blockquoteExtra: 'border-left:3px solid #07c160;background:#f7f8fa;border-radius:6px;',
  },
  minimal: {
    bg: '#ffffff',
    text: '#111827',
    muted: '#6b7280',
    heading: '#030712',
    accent: '#111827',
    accentSoft: '#f3f4f6',
    border: '#e5e7eb',
    surface: '#f9fafb',
    codeBg: '#f3f4f6',
    codeText: '#111827',
    inlineCodeBg: '#f3f4f6',
    inlineCodeText: '#111827',
    fontBody: "14.5px/1.8 'Inter', -apple-system, 'PingFang SC', sans-serif",
    fontHeading: "'Space Grotesk', 'Inter', -apple-system, sans-serif",
    maxWidth: '740px',
    h1Extra: 'font-size:1.7em;margin:0.4em 0 0.7em;letter-spacing:-0.025em;',
    h2Extra: 'font-size:1.25em;margin:1.7em 0 0.55em;letter-spacing:-0.015em;border-bottom:1.5px solid #111827;padding-bottom:0.25em;',
    blockquoteExtra: 'border-left:2px solid #111827;background:#f9fafb;',
  },
}

const HLJS_CSS = `
.hljs-comment,.hljs-quote{color:#8a857e;font-style:italic}
.hljs-keyword,.hljs-selector-tag,.hljs-subst{color:#c23a00;font-weight:600}
.hljs-string,.hljs-doctag,.hljs-regexp{color:#0f766e}
.hljs-number,.hljs-literal,.hljs-variable,.hljs-template-variable{color:#7c3aed}
.hljs-title,.hljs-section,.hljs-selector-id,.hljs-attr{color:#2563eb}
.hljs-type,.hljs-class .hljs-title,.hljs-built_in{color:#d97706}
.hljs-deletion{color:#dc2626;background:#fdeaea}
.hljs-addition{color:#16a34a;background:#e6f4f2}
`

const ALERT_CSS = `
.md-alert{margin:1.15em 0;padding:0.8em 1.15em;border-radius:10px;border:1px solid transparent;border-left-width:3.5px}
.md-alert-title{font-weight:700;font-size:0.86em;letter-spacing:0.03em;margin-bottom:0.3em}
.md-alert-body p{margin:0.25em 0}
.md-alert-note{background:#eff6ff;border-color:#bfdbfe;border-left-color:#2563eb}.md-alert-note .md-alert-title{color:#1d4ed8}
.md-alert-tip{background:#ecfdf5;border-color:#a7f3d0;border-left-color:#059669}.md-alert-tip .md-alert-title{color:#047857}
.md-alert-important{background:#f5f3ff;border-color:#ddd6fe;border-left-color:#7c3aed}.md-alert-important .md-alert-title{color:#6d28d9}
.md-alert-warning{background:#fffbeb;border-color:#fde68a;border-left-color:#d97706}.md-alert-warning .md-alert-title{color:#b45309}
.md-alert-caution{background:#fef2f2;border-color:#fecaca;border-left-color:#dc2626}.md-alert-caution .md-alert-title{color:#b91c1c}
`

function stripUiControls(rawHtml: string): string {
  const holder = document.createElement('div')
  holder.innerHTML = rawHtml
  for (const bar of holder.querySelectorAll('.md-code-bar')) {
    const lang = bar.querySelector('.md-code-lang')?.textContent
    if (lang) {
      bar.parentElement?.setAttribute('data-lang', lang)
    }
    bar.remove()
  }
  return holder.innerHTML
}

export function buildStandaloneHtml(title: string, rawHtml: string, themeId: PreviewThemeId): string {
  const t = EXPORT_TOKENS[themeId]
  const cleanBody = stripUiControls(rawHtml)
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title.replace(/</g, '&lt;')}</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:${t.bg};color:${t.text};font:${t.fontBody};-webkit-font-smoothing:antialiased}
article{max-width:${t.maxWidth};margin:44px auto;padding:0 28px}
h1,h2,h3,h4{font-family:${t.fontHeading};color:${t.heading};font-weight:700;line-height:1.35}
h1{${t.h1Extra}}
h2{${t.h2Extra}}
h3{font-size:1.12em;margin:1.35em 0 0.45em}
h4{font-size:1em;margin:1.15em 0 0.35em}
p{margin:0.85em 0}
a{color:${t.accent};text-decoration:underline;text-underline-offset:3px}
strong{font-weight:650}
ul,ol{padding-left:1.7em;margin:0.85em 0}
li{margin:0.32em 0}
li.md-task-item{list-style:none;margin-left:-1.3em}
li.md-task-item.is-checked{color:${t.muted};text-decoration:line-through}
input[type='checkbox']{accent-color:${t.accent};margin-right:0.45em}
code{font-family:'JetBrains Mono',ui-monospace,Menlo,Consolas,monospace;font-size:0.86em;background:${t.inlineCodeBg};border-radius:5px;padding:0.12em 0.4em;color:${t.inlineCodeText}}
.md-code-wrap{position:relative;margin:1.15em 0}
.md-code-wrap[data-lang]::before{content:attr(data-lang);position:absolute;top:8px;right:12px;font-family:'JetBrains Mono',monospace;font-size:10px;text-transform:uppercase;letter-spacing:0.08em;color:${t.muted}}
pre{background:${t.codeBg};border:1px solid ${t.border};border-radius:10px;padding:1em 1.15em;overflow-x:auto;margin:0}
pre code{background:none;border:none;padding:0;color:${t.codeText};font-size:13px;line-height:1.72}
blockquote{margin:1.1em 0;padding:0.75em 1.2em;color:${t.muted};${t.blockquoteExtra}}
blockquote p{margin:0.25em 0}
table{width:100%;border-collapse:collapse;margin:1.2em 0;font-size:0.93em}
th,td{border:1px solid ${t.border};padding:0.55em 0.85em;text-align:left}
th{background:${t.surface};font-weight:600}
tbody tr:nth-child(2n){background:${t.surface}}
hr{border:none;border-top:1px solid ${t.border};margin:2em 0}
img{max-width:100%;border-radius:8px;border:1px solid ${t.border}}
${HLJS_CSS}
${ALERT_CSS}
@media print{body{background:#fff}article{margin:0 auto;padding:0}pre,.md-alert,blockquote,table{break-inside:avoid}}
</style>
</head>
<body>
<article>
${cleanBody}
</article>
</body>
</html>`
}

/**
 * Produce inline-styled rich HTML suitable for pasting directly into
 * WeChat Official Account, Feishu, Notion, Zhihu, or Email clients.
 */
export function buildRichTextHtml(rawHtml: string, themeId: PreviewThemeId): string {
  const t = EXPORT_TOKENS[themeId]
  const root = document.createElement('section')
  root.setAttribute('style', `font:${t.fontBody};color:${t.text};letter-spacing:0.02em;word-break:break-word;`)
  root.innerHTML = stripUiControls(rawHtml)

  const apply = (selector: string, style: string) => {
    for (const el of root.querySelectorAll(selector)) {
      const prev = el.getAttribute('style') || ''
      el.setAttribute('style', `${prev}${prev ? ';' : ''}${style}`)
    }
  }

  apply('h1', `font-family:${t.fontHeading};color:${t.heading};font-weight:700;line-height:1.35;${t.h1Extra}`)
  apply('h2', `font-family:${t.fontHeading};color:${t.heading};font-weight:700;line-height:1.35;${t.h2Extra}`)
  apply('h3', `font-family:${t.fontHeading};color:${t.heading};font-weight:700;font-size:1.12em;margin:1.3em 0 0.45em;`)
  apply('h4', `font-family:${t.fontHeading};color:${t.heading};font-weight:600;font-size:1em;margin:1.1em 0 0.35em;`)
  apply('p', 'margin:0.85em 0;')
  apply('a', `color:${t.accent};text-decoration:underline;`)
  apply('strong', `font-weight:700;color:${t.heading};`)
  apply('ul,ol', 'padding-left:1.6em;margin:0.85em 0;')
  apply('li', 'margin:0.3em 0;')
  apply('blockquote', `margin:1.1em 0;padding:0.75em 1.15em;color:${t.muted};${t.blockquoteExtra}`)
  apply('pre', `background:${t.codeBg};border:1px solid ${t.border};border-radius:8px;padding:12px 14px;overflow-x:auto;margin:1em 0;font-family:Menlo,Consolas,monospace;font-size:13px;line-height:1.65;color:${t.codeText};`)
  apply(':not(pre) > code', `font-family:Menlo,Consolas,monospace;font-size:0.86em;background:${t.inlineCodeBg};color:${t.inlineCodeText};padding:2px 6px;border-radius:4px;`)
  apply('table', 'width:100%;border-collapse:collapse;margin:1.1em 0;font-size:0.92em;')
  apply('th', `border:1px solid ${t.border};background:${t.surface};padding:8px 12px;text-align:left;font-weight:600;`)
  apply('td', `border:1px solid ${t.border};padding:8px 12px;text-align:left;`)
  apply('hr', `border:none;border-top:1px solid ${t.border};margin:1.8em 0;`)
  apply('img', `max-width:100%;border-radius:8px;`)

  // Inline alert card styles
  const alertColors: Record<string, [string, string, string]> = {
    note: ['#eff6ff', '#2563eb', '#1d4ed8'],
    tip: ['#ecfdf5', '#059669', '#047857'],
    important: ['#f5f3ff', '#7c3aed', '#6d28d9'],
    warning: ['#fffbeb', '#d97706', '#b45309'],
    caution: ['#fef2f2', '#dc2626', '#b91c1c'],
  }
  for (const card of root.querySelectorAll('.md-alert')) {
    const kind = card.getAttribute('data-alert') || 'note'
    const [bg, border, titleColor] = alertColors[kind] ?? alertColors.note!
    card.setAttribute('style', `margin:1.1em 0;padding:12px 16px;border-radius:8px;background:${bg};border-left:4px solid ${border};`)
    const titleEl = card.querySelector('.md-alert-title')
    titleEl?.setAttribute('style', `font-weight:700;font-size:0.88em;color:${titleColor};margin-bottom:4px;`)
  }

  return root.outerHTML
}

export async function copyRichTextToClipboard(rawHtml: string, plainFallback: string, themeId: PreviewThemeId): Promise<void> {
  const richHtml = buildRichTextHtml(rawHtml, themeId)
  if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
    const item = new ClipboardItem({
      'text/html': new Blob([richHtml], { type: 'text/html' }),
      'text/plain': new Blob([plainFallback], { type: 'text/plain' }),
    })
    await navigator.clipboard.write([item])
    return
  }
  await navigator.clipboard.writeText(richHtml)
}

export function printMarkdownDocument(title: string, rawHtml: string, themeId: PreviewThemeId): void {
  const fullHtml = buildStandaloneHtml(title, rawHtml, themeId)
  const iframe = document.createElement('iframe')
  iframe.style.position = 'fixed'
  iframe.style.right = '0'
  iframe.style.bottom = '0'
  iframe.style.width = '0'
  iframe.style.height = '0'
  iframe.style.border = '0'
  document.body.appendChild(iframe)

  const doc = iframe.contentDocument
  if (!doc) {
    iframe.remove()
    return
  }
  doc.open()
  doc.write(fullHtml)
  doc.close()

  iframe.onload = () => {
    setTimeout(() => {
      iframe.contentWindow?.focus()
      iframe.contentWindow?.print()
      setTimeout(() => iframe.remove(), 1000)
    }, 150)
  }
}
