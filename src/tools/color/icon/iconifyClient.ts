export type IconSetId = 'all' | 'material-symbols' | 'lucide' | 'tabler' | 'heroicons' | 'ph' | 'solar'

export interface IconSetMeta {
  id: IconSetId
  label: string
  prefix?: string
  strokeAdjustable?: boolean
}

export const ICON_SETS: IconSetMeta[] = [
  { id: 'all', label: '全部图标库' },
  { id: 'material-symbols', label: 'Material Symbols', prefix: 'material-symbols', strokeAdjustable: false },
  { id: 'lucide', label: 'Lucide', prefix: 'lucide', strokeAdjustable: true },
  { id: 'tabler', label: 'Tabler', prefix: 'tabler', strokeAdjustable: true },
  { id: 'heroicons', label: 'Heroicons', prefix: 'heroicons', strokeAdjustable: true },
  { id: 'ph', label: 'Phosphor', prefix: 'ph', strokeAdjustable: false },
  { id: 'solar', label: 'Solar', prefix: 'solar', strokeAdjustable: false },
]

export const ALL_PREFIXES = 'material-symbols,lucide,tabler,heroicons,ph,solar'

export interface IconGlyphData {
  id: string // e.g. "material-symbols:remove-done"
  prefix: string
  name: string
  body: string
  width: number
  height: number
}

export interface IconStyleOptions {
  size: number
  color: string // hex or 'currentColor'
  strokeWidth?: number // only applied if icon uses stroke-width
  rotate?: 0 | 90 | 180 | 270
  flipH?: boolean
  flipV?: boolean
}

export const FEATURED_ICONS_BY_SET: Record<IconSetId, string[]> = {
  all: [
    'material-symbols:search',
    'material-symbols:home-outline',
    'material-symbols:settings-outline',
    'material-symbols:content-copy-outline',
    'material-symbols:check-circle-outline',
    'material-symbols:remove-done',
    'material-symbols:delete-outline',
    'material-symbols:edit-outline',
    'material-symbols:download',
    'material-symbols:upload',
    'material-symbols:share-outline',
    'material-symbols:notifications-outline',
    'material-symbols:lock-outline',
    'material-symbols:visibility-outline',
    'material-symbols:dark-mode-outline',
    'material-symbols:light-mode-outline',
    'lucide:search',
    'lucide:settings',
    'lucide:copy',
    'lucide:check',
    'lucide:trash-2',
    'lucide:pencil',
    'lucide:download',
    'lucide:upload',
    'lucide:share-2',
    'lucide:bell',
    'lucide:lock',
    'lucide:eye',
    'lucide:code-2',
    'lucide:terminal',
    'lucide:database',
    'lucide:sparkles',
    'lucide:folder',
    'lucide:file-text',
    'lucide:calendar',
    'lucide:clock',
    'tabler:brand-github',
    'tabler:cloud-upload',
    'tabler:qrcode',
    'tabler:palette',
    'tabler:cpu',
    'tabler:rocket',
    'heroicons:magnifying-glass',
    'heroicons:cog-6-tooth',
    'heroicons:sparkles',
    'heroicons:shield-check',
    'ph:lightning-bold',
    'solar:magic-stick-3-linear',
  ],
  'material-symbols': [
    'material-symbols:search',
    'material-symbols:home-outline',
    'material-symbols:settings-outline',
    'material-symbols:content-copy-outline',
    'material-symbols:check-circle-outline',
    'material-symbols:remove-done',
    'material-symbols:delete-outline',
    'material-symbols:edit-outline',
    'material-symbols:add-circle-outline',
    'material-symbols:close',
    'material-symbols:arrow-back',
    'material-symbols:arrow-forward',
    'material-symbols:download',
    'material-symbols:upload',
    'material-symbols:share-outline',
    'material-symbols:star-outline',
    'material-symbols:favorite-outline',
    'material-symbols:notifications-outline',
    'material-symbols:lock-outline',
    'material-symbols:key-outline',
    'material-symbols:visibility-outline',
    'material-symbols:visibility-off-outline',
    'material-symbols:person-outline',
    'material-symbols:mail-outline',
    'material-symbols:calendar-today-outline',
    'material-symbols:schedule',
    'material-symbols:folder-outline',
    'material-symbols:description-outline',
    'material-symbols:code',
    'material-symbols:terminal',
    'material-symbols:cloud-outline',
    'material-symbols:warning-outline',
    'material-symbols:info-outline',
    'material-symbols:help-outline',
    'material-symbols:dark-mode-outline',
    'material-symbols:light-mode-outline',
  ],
  lucide: [
    'lucide:search',
    'lucide:home',
    'lucide:settings',
    'lucide:copy',
    'lucide:check',
    'lucide:check-circle-2',
    'lucide:trash-2',
    'lucide:pencil',
    'lucide:plus',
    'lucide:x',
    'lucide:arrow-left',
    'lucide:arrow-right',
    'lucide:download',
    'lucide:upload',
    'lucide:share-2',
    'lucide:star',
    'lucide:heart',
    'lucide:bell',
    'lucide:lock',
    'lucide:key-round',
    'lucide:eye',
    'lucide:eye-off',
    'lucide:user',
    'lucide:mail',
    'lucide:calendar',
    'lucide:clock',
    'lucide:folder',
    'lucide:file-text',
    'lucide:code-2',
    'lucide:terminal',
    'lucide:database',
    'lucide:cloud',
    'lucide:sparkles',
    'lucide:shield-check',
    'lucide:sun',
    'lucide:moon',
  ],
  tabler: [
    'tabler:search',
    'tabler:home',
    'tabler:settings',
    'tabler:copy',
    'tabler:check',
    'tabler:trash',
    'tabler:edit',
    'tabler:download',
    'tabler:upload',
    'tabler:share',
    'tabler:bell',
    'tabler:lock',
    'tabler:eye',
    'tabler:user',
    'tabler:mail',
    'tabler:code',
    'tabler:terminal-2',
    'tabler:database',
    'tabler:cloud',
    'tabler:qrcode',
    'tabler:palette',
    'tabler:cpu',
    'tabler:rocket',
    'tabler:sparkles',
  ],
  heroicons: [
    'heroicons:magnifying-glass',
    'heroicons:home',
    'heroicons:cog-6-tooth',
    'heroicons:clipboard-document',
    'heroicons:check-circle',
    'heroicons:trash',
    'heroicons:pencil-square',
    'heroicons:arrow-down-tray',
    'heroicons:arrow-up-tray',
    'heroicons:share',
    'heroicons:bell',
    'heroicons:lock-closed',
    'heroicons:eye',
    'heroicons:user',
    'heroicons:envelope',
    'heroicons:code-bracket',
    'heroicons:command-line',
    'heroicons:sparkles',
    'heroicons:shield-check',
    'heroicons:sun',
    'heroicons:moon',
  ],
  ph: [
    'ph:magnifying-glass',
    'ph:house',
    'ph:gear',
    'ph:copy',
    'ph:check-circle',
    'ph:trash',
    'ph:pencil-simple',
    'ph:download-simple',
    'ph:upload-simple',
    'ph:share-network',
    'ph:bell',
    'ph:lock',
    'ph:eye',
    'ph:user',
    'ph:envelope',
    'ph:code',
    'ph:terminal-window',
    'ph:database',
    'ph:lightning-bold',
    'ph:sparkle',
  ],
  solar: [
    'solar:magnifer-linear',
    'solar:home-2-linear',
    'solar:settings-linear',
    'solar:copy-linear',
    'solar:check-circle-linear',
    'solar:trash-bin-trash-linear',
    'solar:pen-linear',
    'solar:download-minimalistic-linear',
    'solar:upload-minimalistic-linear',
    'solar:share-linear',
    'solar:bell-linear',
    'solar:lock-linear',
    'solar:eye-linear',
    'solar:user-linear',
    'solar:letter-linear',
    'solar:code-linear',
    'solar:cloud-linear',
    'solar:magic-stick-3-linear',
  ],
}

const ZH_EN_DICT: Record<string, string> = {
  搜索: 'search',
  查找: 'search',
  首页: 'home',
  主页: 'home',
  设置: 'settings',
  配置: 'settings',
  复制: 'copy',
  粘贴: 'paste',
  删除: 'delete',
  垃圾桶: 'trash',
  编辑: 'edit',
  修改: 'edit',
  新增: 'plus',
  添加: 'add',
  关闭: 'close',
  取消: 'close',
  成功: 'check',
  完成: 'done',
  对勾: 'check',
  箭头: 'arrow',
  返回: 'arrow-left',
  前进: 'arrow-right',
  下载: 'download',
  上传: 'upload',
  导出: 'export',
  分享: 'share',
  收藏: 'star',
  星星: 'star',
  喜欢: 'heart',
  点赞: 'thumb-up',
  通知: 'bell',
  铃铛: 'bell',
  消息: 'message',
  聊天: 'chat',
  邮件: 'mail',
  邮箱: 'mail',
  锁: 'lock',
  安全: 'shield',
  密钥: 'key',
  密码: 'key',
  眼睛: 'eye',
  隐藏: 'eye-off',
  用户: 'user',
  个人: 'person',
  团队: 'users',
  日历: 'calendar',
  日期: 'calendar',
  时间: 'clock',
  时钟: 'clock',
  图片: 'image',
  照片: 'image',
  相机: 'camera',
  视频: 'video',
  音乐: 'music',
  文件: 'file',
  文档: 'file-text',
  文件夹: 'folder',
  代码: 'code',
  终端: 'terminal',
  命令行: 'terminal',
  数据库: 'database',
  服务器: 'server',
  云: 'cloud',
  网络: 'globe',
  链接: 'link',
  手机: 'smartphone',
  电脑: 'laptop',
  警告: 'warning',
  错误: 'error',
  提示: 'info',
  帮助: 'help',
  问号: 'help',
  刷新: 'refresh',
  同步: 'sync',
  菜单: 'menu',
  过滤: 'filter',
  筛选: 'filter',
  排序: 'sort',
  图表: 'chart',
  统计: 'chart',
  支付: 'credit-card',
  钱包: 'wallet',
  购物车: 'shopping-cart',
  地图: 'map',
  定位: 'map-pin',
  亮色: 'sun',
  太阳: 'sun',
  暗色: 'moon',
  月亮: 'moon',
  播放: 'play',
  暂停: 'pause',
  声音: 'volume',
  二维码: 'qr',
  扫码: 'scan',
  颜色: 'palette',
  调色: 'palette',
  机器人: 'bot',
  人工智能: 'sparkles',
  魔法: 'sparkles',
  闪电: 'zap',
  火箭: 'rocket',
}

export function normalizeSearchQuery(raw: string): { query: string; translatedFrom?: string } {
  const trimmed = raw.trim()
  if (!trimmed) return { query: '' }
  if (ZH_EN_DICT[trimmed]) {
    return { query: ZH_EN_DICT[trimmed]!, translatedFrom: trimmed }
  }
  // Partial Chinese match
  for (const [zh, en] of Object.entries(ZH_EN_DICT)) {
    if (trimmed.includes(zh)) {
      return { query: en, translatedFrom: trimmed }
    }
  }
  return { query: trimmed }
}

const glyphCache = new Map<string, IconGlyphData>()
const collectionCache = new Map<string, string[]>()
const API_BASE = 'https://api.iconify.design'

/**
 * Fetches the full icon name list of an Iconify collection (thousands of icons), cached in memory.
 */
export async function fetchCollectionIconIds(
  prefix: string,
  signal?: AbortSignal,
): Promise<string[]> {
  const cached = collectionCache.get(prefix)
  if (cached) return cached

  const url = `${API_BASE}/collection?prefix=${encodeURIComponent(prefix)}`
  const res = await fetch(url, { signal })
  if (!res.ok) throw new Error(`加载图标集 ${prefix} 失败（HTTP ${res.status}）`)
  const data = (await res.json()) as {
    uncategorized?: string[]
    categories?: Record<string, string[]>
  }

  const seen = new Set<string>()
  const out: string[] = []
  const pushName = (name: string) => {
    const id = `${prefix}:${name}`
    if (!seen.has(id)) {
      seen.add(id)
      out.push(id)
    }
  }

  for (const name of data.uncategorized ?? []) pushName(name)
  for (const list of Object.values(data.categories ?? {})) {
    for (const name of list) pushName(name)
  }

  collectionCache.set(prefix, out)
  return out
}

export async function searchIconify(
  rawQuery: string,
  setId: IconSetId,
  limit = 300,
  signal?: AbortSignal,
): Promise<{ icons: string[]; total: number; translatedFrom?: string }> {
  const { query, translatedFrom } = normalizeSearchQuery(rawQuery)
  if (!query) {
    // Load the FULL real catalog when browsing without a search term!
    if (setId === 'all') {
      // Interleave full catalogs of Material Symbols + Lucide + Tabler so user gets 20,000+ icons immediately
      const [ms, luc, tab] = await Promise.all([
        fetchCollectionIconIds('material-symbols', signal).catch(() => FEATURED_ICONS_BY_SET['material-symbols']),
        fetchCollectionIconIds('lucide', signal).catch(() => FEATURED_ICONS_BY_SET.lucide),
        fetchCollectionIconIds('tabler', signal).catch(() => FEATURED_ICONS_BY_SET.tabler),
      ])
      // Put curated high-frequency icons first, then all remaining thousands
      const head = FEATURED_ICONS_BY_SET.all
      const seen = new Set(head)
      const merged: string[] = [...head]
      const maxLen = Math.max(ms.length, luc.length, tab.length)
      for (let i = 0; i < maxLen; i++) {
        for (const list of [luc, ms, tab]) {
          const id = list[i]
          if (id && !seen.has(id)) {
            seen.add(id)
            merged.push(id)
          }
        }
      }
      return { icons: merged, total: merged.length }
    }

    const fullList = await fetchCollectionIconIds(setId, signal).catch(
      () => FEATURED_ICONS_BY_SET[setId] ?? FEATURED_ICONS_BY_SET.all,
    )
    return { icons: fullList, total: fullList.length }
  }

  const prefixes = setId === 'all' ? ALL_PREFIXES : setId
  const url = `${API_BASE}/search?query=${encodeURIComponent(query)}&prefixes=${encodeURIComponent(prefixes)}&limit=${limit}`
  const res = await fetch(url, { signal })
  if (!res.ok) throw new Error(`Iconify 检索失败（HTTP ${res.status}）`)
  const data = (await res.json()) as { icons?: string[]; total?: number }
  return {
    icons: Array.isArray(data.icons) ? data.icons : [],
    total: typeof data.total === 'number' ? data.total : (data.icons?.length ?? 0),
    translatedFrom,
  }
}

/**
 * Batch-fetches SVG bodies from Iconify API (1 HTTP request per prefix) with in-memory cache.
 */
export async function fetchIconsBatch(
  iconIds: string[],
  signal?: AbortSignal,
): Promise<Map<string, IconGlyphData>> {
  const result = new Map<string, IconGlyphData>()
  const missingByPrefix = new Map<string, string[]>()

  for (const id of iconIds) {
    const cached = glyphCache.get(id)
    if (cached) {
      result.set(id, cached)
      continue
    }
    const colon = id.indexOf(':')
    if (colon <= 0) continue
    const prefix = id.slice(0, colon)
    const name = id.slice(colon + 1)
    const arr = missingByPrefix.get(prefix) ?? []
    arr.push(name)
    missingByPrefix.set(prefix, arr)
  }

  const jobs = [...missingByPrefix.entries()].map(async ([prefix, names]) => {
    // Chunk by 60 icons per request to keep URL short
    for (let i = 0; i < names.length; i += 60) {
      const slice = names.slice(i, i + 60)
      const url = `${API_BASE}/${encodeURIComponent(prefix)}.json?icons=${encodeURIComponent(slice.join(','))}`
      const res = await fetch(url, { signal })
      if (!res.ok) continue
      const json = (await res.json()) as {
        width?: number
        height?: number
        icons?: Record<
          string,
          { body: string; width?: number; height?: number; hFlip?: boolean; vFlip?: boolean; rotate?: number }
        >
        aliases?: Record<
          string,
          { parent: string; width?: number; height?: number; hFlip?: boolean; vFlip?: boolean; rotate?: number }
        >
      }
      const defW = json.width ?? 24
      const defH = json.height ?? 24
      const iconsMap = json.icons ?? {}
      const aliasesMap = json.aliases ?? {}

      const wrapBodyTransform = (
        body: string,
        w: number,
        h: number,
        rotateSteps: number,
        hFlip: boolean,
        vFlip: boolean,
      ): string => {
        const transforms: string[] = []
        const deg = (((rotateSteps % 4) + 4) % 4) * 90
        if (deg) transforms.push(`rotate(${deg} ${w / 2} ${h / 2})`)
        if (hFlip || vFlip) {
          const sx = hFlip ? -1 : 1
          const sy = vFlip ? -1 : 1
          transforms.push(`translate(${hFlip ? w : 0} ${vFlip ? h : 0}) scale(${sx} ${sy})`)
        }
        return transforms.length ? `<g transform="${transforms.join(' ')}">${body}</g>` : body
      }

      for (const [name, def] of Object.entries(iconsMap)) {
        const id = `${prefix}:${name}`
        const w = def.width ?? defW
        const h = def.height ?? defH
        const glyph: IconGlyphData = {
          id,
          prefix,
          name,
          body: wrapBodyTransform(def.body, w, h, def.rotate ?? 0, Boolean(def.hFlip), Boolean(def.vFlip)),
          width: w,
          height: h,
        }
        glyphCache.set(id, glyph)
        result.set(id, glyph)
      }

      // Resolve Iconify aliases (e.g. material-symbols:done -> parent: check)
      const resolveAlias = (
        aliasName: string,
        seen = new Set<string>(),
      ): { body: string; width: number; height: number; rotate: number; hFlip: boolean; vFlip: boolean } | null => {
        if (seen.has(aliasName)) return null
        seen.add(aliasName)
        const alias = aliasesMap[aliasName]
        if (!alias) return null

        let base: { body: string; width: number; height: number; rotate: number; hFlip: boolean; vFlip: boolean } | null =
          null
        const parentIcon = iconsMap[alias.parent]
        if (parentIcon) {
          base = {
            body: parentIcon.body,
            width: parentIcon.width ?? defW,
            height: parentIcon.height ?? defH,
            rotate: parentIcon.rotate ?? 0,
            hFlip: Boolean(parentIcon.hFlip),
            vFlip: Boolean(parentIcon.vFlip),
          }
        } else if (aliasesMap[alias.parent]) {
          base = resolveAlias(alias.parent, seen)
        }
        if (!base) return null

        return {
          body: base.body,
          width: alias.width ?? base.width,
          height: alias.height ?? base.height,
          rotate: (base.rotate + (alias.rotate ?? 0)) % 4,
          hFlip: base.hFlip !== Boolean(alias.hFlip),
          vFlip: base.vFlip !== Boolean(alias.vFlip),
        }
      }

      for (const aliasName of Object.keys(aliasesMap)) {
        const resolved = resolveAlias(aliasName)
        if (!resolved) continue
        const id = `${prefix}:${aliasName}`
        const glyph: IconGlyphData = {
          id,
          prefix,
          name: aliasName,
          body: wrapBodyTransform(
            resolved.body,
            resolved.width,
            resolved.height,
            resolved.rotate,
            resolved.hFlip,
            resolved.vFlip,
          ),
          width: resolved.width,
          height: resolved.height,
        }
        glyphCache.set(id, glyph)
        result.set(id, glyph)
      }
    }
  })

  await Promise.all(jobs)
  return result
}

export function isStrokeBasedGlyph(glyph: IconGlyphData): boolean {
  return glyph.body.includes('stroke="currentColor"') || glyph.body.includes('stroke-width')
}

export function buildStyledSvg(glyph: IconGlyphData, opts: IconStyleOptions): string {
  const size = Math.max(12, Math.min(512, Math.round(opts.size || 24)))
  const color = opts.color.trim() || 'currentColor'
  let body = glyph.body

  // Replace currentColor with explicit hex when user chose a concrete color
  if (color !== 'currentColor') {
    body = body.replace(/currentColor/g, color)
  }

  // Adjust stroke-width for stroke-based icon sets (Lucide, Tabler, Heroicons)
  if (opts.strokeWidth !== undefined && isStrokeBasedGlyph(glyph)) {
    const sw = Number(opts.strokeWidth.toFixed(2))
    if (/stroke-width="[^"]+"/.test(body)) {
      body = body.replace(/stroke-width="[^"]+"/g, `stroke-width="${sw}"`)
    } else {
      body = `<g stroke-width="${sw}">${body}</g>`
    }
  }

  // Optional rotation / flip transform around center
  const transforms: string[] = []
  const cx = glyph.width / 2
  const cy = glyph.height / 2
  if (opts.rotate) transforms.push(`rotate(${opts.rotate} ${cx} ${cy})`)
  if (opts.flipH || opts.flipV) {
    const sx = opts.flipH ? -1 : 1
    const sy = opts.flipV ? -1 : 1
    transforms.push(`translate(${opts.flipH ? glyph.width : 0} ${opts.flipV ? glyph.height : 0}) scale(${sx} ${sy})`)
  }
  if (transforms.length) {
    body = `<g transform="${transforms.join(' ')}">${body}</g>`
  }

  const colorAttr = color === 'currentColor' ? '' : ` color="${color}"`
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${glyph.width} ${glyph.height}"${colorAttr}>${body}</svg>`
}

export function isLightHexColor(hex: string): boolean {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return false
  const v = m[1]!
  const r = parseInt(v.slice(0, 2), 16)
  const g = parseInt(v.slice(2, 4), 16)
  const b = parseInt(v.slice(4, 6), 16)
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.72
}
