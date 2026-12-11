import fs from 'node:fs'
import path from 'node:path'
import type { Plugin, ResolvedConfig } from 'vite'

/**
 * DevBox 构建期 SEO 生成器（零依赖）
 *
 * - transformIndexHtml：替换 __TOOL_COUNT__ 占位（dev / build 均生效）
 * - closeBundle（仅 build）：
 *   1. robots.txt + sitemap.xml
 *   2. 首页注入爬虫可读正文（分类 + 全部工具链接）与 ItemList 结构化数据
 *   3. 每个工具生成 tool/<id>.html 与 tool/<id>/index.html（专属 Meta / JSON-LD / 正文 / 同类内链）
 *   4. 404.html（noindex）
 *
 * 文案规则需与 src/core/seo/head.ts（运行时）保持一致。
 */

interface ParsedTool {
  id: string
  name: string
  category: string
  keywords: string[]
  description: string
}

interface ParsedCategory {
  id: string
  name: string
  tagline: string
}

const DEFAULT_SITE = 'https://devbox.xxstudy.cn'

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/** JSON-LD 安全序列化，防止内容里出现 </script> 截断 */
function safeJson(obj: unknown): string {
  return JSON.stringify(obj).replace(/</g, '\\u003c')
}

function toolCountLabel(n: number): string {
  return n >= 10 ? `${Math.floor(n / 10) * 10}+` : String(n)
}

function parseCategories(rootDir: string): ParsedCategory[] {
  const src = fs.readFileSync(path.join(rootDir, 'src/core/registry/categories.ts'), 'utf-8')
  const list: ParsedCategory[] = []
  const re = /\{\s*id:\s*'([^']+)',\s*name:\s*'([^']+)',\s*tagline:\s*'([^']+)'/g
  let m: RegExpExecArray | null
  while ((m = re.exec(src)) !== null) {
    list.push({ id: m[1]!, name: m[2]!, tagline: m[3]! })
  }
  return list
}

function parseTools(rootDir: string): ParsedTool[] {
  const src = fs.readFileSync(path.join(rootDir, 'src/core/registry/tools.ts'), 'utf-8')
  const tools: ParsedTool[] = []
  const entryRe =
    /\{\s*id:\s*'([^']+)',\s*name:\s*'([^']+)',\s*category:\s*'([^']+)',[\s\S]*?keywords:\s*\[([^\]]*)\],\s*description:\s*'([^']+)'/g
  let m: RegExpExecArray | null
  while ((m = entryRe.exec(src)) !== null) {
    const keywords = [...(m[4] ?? '').matchAll(/'([^']+)'/g)].map((k) => k[1]!)
    tools.push({ id: m[1]!, name: m[2]!, category: m[3]!, keywords, description: m[5]! })
  }

  // 安全阀：解析数量必须与注册的组件数量一致，否则某些工具线上会没有静态页
  const expected = (src.match(/component:\s*\(\)\s*=>\s*import\(/g) ?? []).length
  if (tools.length !== expected) {
    throw new Error(
      `[seo] tools.ts 解析数量不一致：解析到 ${tools.length} 个，实际注册 ${expected} 个。` +
        '请检查新增工具的 id/name/category/keywords/description 字段顺序与单引号写法。',
    )
  }
  return tools
}

function setMetaName(html: string, name: string, content: string): string {
  const re = new RegExp(`<meta\\s+name="${name}"\\s+content="[^"]*"\\s*\\/?>`, 'i')
  return html.replace(re, `<meta name="${name}" content="${escapeHtml(content)}" />`)
}

function setMetaProp(html: string, prop: string, content: string): string {
  const re = new RegExp(`<meta\\s+property="${prop}"\\s+content="[^"]*"\\s*\\/?>`, 'i')
  return html.replace(re, `<meta property="${prop}" content="${escapeHtml(content)}" />`)
}

function setTitle(html: string, title: string): string {
  return html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(title)}</title>`)
}

function setCanonical(html: string, url: string): string {
  return html.replace(/<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/i, `<link rel="canonical" href="${url}" />`)
}

function setJsonLd(html: string, obj: unknown): string {
  return html.replace(
    /<!--[^>]*JSON-LD[^>]*-->\s*<script\s+id="devbox-jsonld"\s+type="application\/ld\+json">[\s\S]*?<\/script>|<script\s+id="devbox-jsonld"\s+type="application\/ld\+json">[\s\S]*?<\/script>/i,
    `<script id="devbox-jsonld" type="application/ld+json">${safeJson(obj)}</script>`,
  )
}

/**
 * 把爬虫可读正文写入 #app。Vue mount 时会整体替换掉这里的内容，
 * 用户只会在 JS 加载前短暂看到（相当于带内容的骨架屏）。
 */
function setAppShell(html: string, inner: string): string {
  const shell =
    `<div id="app"><div class="seo-shell" style="max-width:860px;margin:56px auto;padding:0 24px;` +
    `font-family:system-ui,-apple-system,'PingFang SC','Microsoft YaHei',sans-serif;line-height:1.75;opacity:.85">` +
    `${inner}</div></div>`
  return html.replace(/<div id="app"><\/div>/i, shell)
}

function applyShare(html: string, o: { title: string; shareTitle: string; desc: string; keywords?: string; url: string }) {
  let h = setTitle(html, o.title)
  h = setCanonical(h, o.url)
  h = setMetaName(h, 'description', o.desc)
  if (o.keywords) h = setMetaName(h, 'keywords', o.keywords)
  h = setMetaProp(h, 'og:title', o.shareTitle)
  h = setMetaProp(h, 'og:description', o.desc)
  h = setMetaProp(h, 'og:url', o.url)
  h = setMetaName(h, 'twitter:title', o.shareTitle)
  h = setMetaName(h, 'twitter:description', o.desc)
  return h
}

export function viteSeoPlugin(): Plugin {
  let config: ResolvedConfig

  return {
    name: 'devbox-seo-generator',

    configResolved(resolved) {
      config = resolved
    },

    transformIndexHtml(html) {
      const tools = parseTools(config.root)
      return html.replace(/__TOOL_COUNT__/g, toolCountLabel(tools.length))
    },

    closeBundle() {
      if (config.command !== 'build') return

      const rootDir = config.root
      const distDir = path.resolve(rootDir, config.build.outDir)
      const indexHtmlPath = path.join(distDir, 'index.html')
      if (!fs.existsSync(indexHtmlPath)) return

      const siteUrl = (process.env.VITE_SITE_URL || DEFAULT_SITE).replace(/\/+$/, '')
      const today = new Date().toISOString().slice(0, 10)
      const categories = parseCategories(rootDir)
      const catName = new Map(categories.map((c) => [c.id, c.name]))
      const tools = parseTools(rootDir)
      const countLabel = toolCountLabel(tools.length)

      const baseHtml = fs.readFileSync(indexHtmlPath, 'utf-8').split(DEFAULT_SITE).join(siteUrl)

      // ---------- 1. robots.txt ----------
      fs.writeFileSync(
        path.join(distDir, 'robots.txt'),
        ['User-agent: *', 'Allow: /', '', `Sitemap: ${siteUrl}/sitemap.xml`, ''].join('\n'),
      )

      // ---------- 2. sitemap.xml ----------
      const urlXml = (loc: string, freq: string, pri: string) =>
        `  <url>\n    <loc>${loc}</loc>\n    <lastmod>${today}</lastmod>\n    <changefreq>${freq}</changefreq>\n    <priority>${pri}</priority>\n  </url>`
      fs.writeFileSync(
        path.join(distDir, 'sitemap.xml'),
        [
          '<?xml version="1.0" encoding="UTF-8"?>',
          '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
          urlXml(`${siteUrl}/`, 'weekly', '1.0'),
          ...tools.map((t) => urlXml(`${siteUrl}/tool/${t.id}`, 'monthly', '0.8')),
          '</urlset>',
          '',
        ].join('\n'),
      )

      // ---------- 3. 首页：正文 + ItemList ----------
      const homeSections = categories
        .map((c) => {
          const items = tools.filter((t) => t.category === c.id)
          if (items.length === 0) return ''
          const lis = items
            .map((t) => `<li><a href="/tool/${t.id}">${escapeHtml(t.name)}</a>：${escapeHtml(t.description)}</li>`)
            .join('')
          return `<section><h2>${escapeHtml(c.name)}<small style="font-weight:400;opacity:.6"> · ${escapeHtml(c.tagline)}</small></h2><ul>${lis}</ul></section>`
        })
        .join('')
      const homeShell =
        `<h1>DevBox · 离线开发者工具箱</h1>` +
        `<p>100% 浏览器本地运行、零数据上传、无需登录，共收录 ${tools.length} 款高频开发者工具。</p>` +
        homeSections

      let homeHtml = setAppShell(baseHtml, homeShell)
      homeHtml = setJsonLd(homeHtml, {
        '@context': 'https://schema.org',
        '@graph': [
          { '@type': 'WebSite', name: 'DevBox · 开发者工具箱', url: `${siteUrl}/`, inLanguage: 'zh-CN' },
          {
            '@type': 'SoftwareApplication',
            name: 'DevBox',
            url: `${siteUrl}/`,
            applicationCategory: 'DeveloperApplication',
            operatingSystem: 'Web',
            offers: { '@type': 'Offer', price: '0', priceCurrency: 'CNY' },
          },
          {
            '@type': 'ItemList',
            name: 'DevBox 工具列表',
            numberOfItems: tools.length,
            itemListElement: tools.map((t, i) => ({
              '@type': 'ListItem',
              position: i + 1,
              name: t.name,
              url: `${siteUrl}/tool/${t.id}`,
            })),
          },
        ],
      })
      fs.writeFileSync(indexHtmlPath, homeHtml)

      // ---------- 4. 每个工具的静态页 ----------
      for (const tool of tools) {
        const cat = catName.get(tool.category) ?? '开发工具'
        const url = `${siteUrl}/tool/${tool.id}`
        const desc = `${tool.description} 100% 浏览器本地运行，零数据上传。`
        const keywords = [...new Set([tool.name, cat, 'DevBox', '在线工具', '离线工具', ...tool.keywords])].join(',')

        let html = applyShare(baseHtml, {
          title: `${tool.name} · 在线免费离线工具 — DevBox`,
          shareTitle: `${tool.name} — DevBox`,
          desc,
          keywords,
          url,
        })
        html = setJsonLd(html, {
          '@context': 'https://schema.org',
          '@graph': [
            {
              '@type': 'SoftwareApplication',
              name: `${tool.name} - DevBox`,
              url,
              applicationCategory: 'DeveloperApplication',
              applicationSubCategory: cat,
              operatingSystem: 'Web',
              browserRequirements: 'Requires JavaScript',
              inLanguage: 'zh-CN',
              keywords,
              description: desc,
              offers: { '@type': 'Offer', price: '0', priceCurrency: 'CNY' },
            },
            {
              '@type': 'BreadcrumbList',
              itemListElement: [
                { '@type': 'ListItem', position: 1, name: 'DevBox', item: `${siteUrl}/` },
                { '@type': 'ListItem', position: 2, name: tool.name, item: url },
              ],
            },
          ],
        })

        const related = tools.filter((t) => t.category === tool.category && t.id !== tool.id).slice(0, 8)
        const relatedHtml = related.length
          ? `<h2>同类工具 · ${escapeHtml(cat)}</h2><ul>${related
              .map((t) => `<li><a href="/tool/${t.id}">${escapeHtml(t.name)}</a>：${escapeHtml(t.description)}</li>`)
              .join('')}</ul>`
          : ''
        html = setAppShell(
          html,
          `<nav><a href="/">DevBox</a> › ${escapeHtml(cat)}</nav>` +
            `<h1>${escapeHtml(tool.name)}</h1>` +
            `<p>${escapeHtml(desc)}</p>` +
            relatedHtml +
            `<p><a href="/">查看全部 ${countLabel} 款开发者工具 →</a></p>`,
        )

        // 同时输出 tool/<id>.html 与 tool/<id>/index.html，兼容 Vercel cleanUrls / Nginx / Netlify 等
        fs.mkdirSync(path.join(distDir, 'tool', tool.id), { recursive: true })
        fs.writeFileSync(path.join(distDir, 'tool', `${tool.id}.html`), html)
        fs.writeFileSync(path.join(distDir, 'tool', tool.id, 'index.html'), html)
      }

      // ---------- 5. 404.html（noindex，避免软 404） ----------
      let notFound = applyShare(baseHtml, {
        title: '页面不存在 — DevBox',
        shareTitle: '页面不存在 — DevBox',
        desc: '你访问的页面不存在，返回 DevBox 首页查看全部开发者工具。',
        url: `${siteUrl}/`,
      })
      notFound = setMetaName(notFound, 'robots', 'noindex, follow')
      notFound = setAppShell(
        notFound,
        `<h1>页面不存在</h1><p><a href="/">返回 DevBox 首页，查看全部 ${countLabel} 款开发者工具 →</a></p>`,
      )
      fs.writeFileSync(path.join(distDir, '404.html'), notFound)

      config.logger.info(
        `\x1b[32m[seo]\x1b[0m robots.txt · sitemap.xml (${tools.length + 1} URLs) · ${tools.length} 个工具静态页 · 404.html → ${siteUrl}`,
      )
    },
  }
}
