import { categoryMap } from '@/core/registry/categories'
import { tools } from '@/core/registry/tools'
import type { ToolMeta } from '@/core/registry/types'

/**
 * 运行时 SEO Head 同步。
 * 注意：文案规则需与 scripts/viteSeoPlugin.ts（构建期静态页）保持一致。
 */

export const SITE_URL = (import.meta.env.VITE_SITE_URL || 'https://devbox.xxstudy.cn').replace(/\/+$/, '')
const OG_IMAGE = `${SITE_URL}/og-cover.png`

/** 41 → "40+"，避免每加一个工具就要改文案 */
export function toolCountLabel(n: number): string {
  return n >= 10 ? `${Math.floor(n / 10) * 10}+` : String(n)
}

const COUNT = toolCountLabel(tools.length)
const HOME_TITLE = 'DevBox · 离线开发者工具箱｜JSON/cURL/MQTT/LLM 协议调试'
const HOME_DESC = `DevBox 是 100% 浏览器本地运行的离线开发者工具箱，零数据上传、打开即用。收录 ${COUNT} 款工具：SQLite .db 离线浏览器、JSON/SQL 格式化、JWT 与 X.509 证书解析、cURL/WebSocket/MQTT 调试、OpenAI/Anthropic LLM 协议工作台、图标库与 SVG/配色多端导出、APK 离线分析等。`
const HOME_KEYWORDS =
  'DevBox,开发者工具箱,在线开发工具,离线工具,SQLite离线浏览器,SQLite在线查看,db文件打开,JSON格式化,JWT解析,cURL调试,WebSocket调试,MQTT调试,LLM协议,X.509证书解析,APK分析,图标库,SVG导出,配色工作台,正则表达式,Cron表达式,时间戳转换'

function setMeta(attrName: 'name' | 'property', attrVal: string, content: string) {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attrName}="${attrVal}"]`)
  if (!el) {
    el = document.createElement('meta')
    el.setAttribute(attrName, attrVal)
    document.head.appendChild(el)
  }
  el.setAttribute('content', content)
}

function setCanonical(url: string) {
  let link = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]')
  if (!link) {
    link = document.createElement('link')
    link.setAttribute('rel', 'canonical')
    document.head.appendChild(link)
  }
  link.setAttribute('href', url)
}

function setJsonLd(data: Record<string, unknown>) {
  let script = document.getElementById('devbox-jsonld') as HTMLScriptElement | null
  if (!script) {
    script = document.createElement('script')
    script.id = 'devbox-jsonld'
    script.type = 'application/ld+json'
    document.head.appendChild(script)
  }
  script.textContent = JSON.stringify(data)
}

function applyCommon(opts: { title: string; shareTitle: string; desc: string; keywords: string; url: string }) {
  document.title = opts.title
  setMeta('name', 'robots', 'index, follow')
  setMeta('name', 'description', opts.desc)
  setMeta('name', 'keywords', opts.keywords)
  setCanonical(opts.url)
  setMeta('property', 'og:title', opts.shareTitle)
  setMeta('property', 'og:description', opts.desc)
  setMeta('property', 'og:url', opts.url)
  setMeta('property', 'og:image', OG_IMAGE)
  setMeta('name', 'twitter:title', opts.shareTitle)
  setMeta('name', 'twitter:description', opts.desc)
  setMeta('name', 'twitter:image', OG_IMAGE)
}

export function applyHomeSeo() {
  const url = `${SITE_URL}/`
  applyCommon({
    title: HOME_TITLE,
    shareTitle: 'DevBox · 离线开发者工具箱',
    desc: HOME_DESC,
    keywords: HOME_KEYWORDS,
    url,
  })
  setJsonLd({
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'WebSite', name: 'DevBox · 开发者工具箱', url, inLanguage: 'zh-CN', description: HOME_DESC },
      {
        '@type': 'SoftwareApplication',
        name: 'DevBox',
        url,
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
          url: `${SITE_URL}/tool/${t.id}`,
        })),
      },
    ],
  })
}

export function applyToolSeo(tool: ToolMeta) {
  const url = `${SITE_URL}/tool/${tool.id}`
  const catName = categoryMap.get(tool.category)?.name ?? '开发工具'
  const desc = `${tool.description} 100% 浏览器本地运行，零数据上传。`
  const keywords = [...new Set([tool.name, catName, 'DevBox', '在线工具', '离线工具', ...tool.keywords])].join(',')

  applyCommon({
    title: `${tool.name} · 在线免费离线工具 — DevBox`,
    shareTitle: `${tool.name} — DevBox`,
    desc,
    keywords,
    url,
  })
  setJsonLd({
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'SoftwareApplication',
        name: `${tool.name} - DevBox`,
        url,
        applicationCategory: 'DeveloperApplication',
        applicationSubCategory: catName,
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
          { '@type': 'ListItem', position: 1, name: 'DevBox', item: `${SITE_URL}/` },
          { '@type': 'ListItem', position: 2, name: tool.name, item: url },
        ],
      },
    ],
  })
}
