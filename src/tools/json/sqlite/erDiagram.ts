import type { TableSchema } from './types'

export const ER_CARD_WIDTH = 222
export const ER_HEADER_HEIGHT = 38
export const ER_ROW_HEIGHT = 26
export const erCardHeight = (table: TableSchema): number => ER_HEADER_HEIGHT + Math.max(1, table.columns.length) * ER_ROW_HEIGHT + 10
const nameKey = (name: string): string => name.replace(/[A-Z]/g, (c) => c.toLowerCase())

export interface ErPosition {
  x: number
  y: number
}
export interface ErRelation {
  key: string
  fromTable: string
  toTable: string
  pairs: { from: string; to: string }[]
  cardinality: '1:1' | '1:N'
  onDelete: string
}
export interface ErEdge extends ErRelation {
  path: string
  labelX: number
  labelY: number
  labelWidth: number
  description: string
}

/** A composite foreign key is one relationship; partial/expression indexes cannot establish global uniqueness. */
export function getErRelations(tables: TableSchema[]): ErRelation[] {
  const byName = new Map(tables.map((table) => [nameKey(table.name), table]))
  return tables.flatMap((table) => {
    const groups = new Map<number, typeof table.foreignKeys>()
    for (const fk of table.foreignKeys) groups.set(fk.id, [...(groups.get(fk.id) ?? []), fk])
    return [...groups].flatMap(([id, group]) => {
      group.sort((a, b) => a.seq - b.seq)
      const first = group[0]!
      const parent = byName.get(nameKey(first.table))
      if (!parent) return []
      const parentPk = parent.columns.filter((c) => c.pk > 0).sort((a, b) => a.pk - b.pk)
      const pairs = group.map((fk) => ({
        from: table.columns.find((c) => nameKey(c.name) === nameKey(fk.from))?.name ?? fk.from,
        to: fk.to ? parent.columns.find((c) => nameKey(c.name) === nameKey(fk.to))?.name ?? fk.to : parentPk[fk.seq]?.name ?? '',
      }))
      const foreignColumns = new Set(pairs.map((p) => nameKey(p.from)))
      const keys = [
        table.columns.filter((c) => c.pk > 0).map((c) => c.name),
        ...table.indexes.filter((i) => i.unique && !i.partial).map((i) => i.columns),
      ]
      const unique = keys.some((cols) => cols.length > 0 && cols.every((col) => col !== '' && foreignColumns.has(nameKey(col))))
      return [{
        key: `${table.name}:${id}`,
        fromTable: table.name,
        toTable: parent.name,
        pairs,
        cardinality: unique ? '1:1' as const : '1:N' as const,
        onDelete: first.onDelete || 'NO ACTION',
      }]
    })
  })
}

/** Collapse cycles first, then place parents before children and sweep rows to reduce crossings. */
export function layoutErTables(tables: TableSchema[], relations = getErRelations(tables)): Record<string, ErPosition> {
  const children = new Map(tables.map((t) => [t.name, new Set<string>()]))
  for (const r of relations) children.get(r.toTable)?.add(r.fromTable)
  let cursor = 0
  const indices = new Map<string, number>()
  const lows = new Map<string, number>()
  const stack: string[] = []
  const stacked = new Set<string>()
  const components: string[][] = []
  function visit(name: string) {
    indices.set(name, cursor)
    lows.set(name, cursor++)
    stack.push(name)
    stacked.add(name)
    for (const child of children.get(name) ?? []) {
      if (!indices.has(child)) {
        visit(child)
        lows.set(name, Math.min(lows.get(name)!, lows.get(child)!))
      } else if (stacked.has(child)) lows.set(name, Math.min(lows.get(name)!, indices.get(child)!))
    }
    if (lows.get(name) !== indices.get(name)) return
    const component: string[] = []
    let popped: string
    do {
      popped = stack.pop()!
      stacked.delete(popped)
      component.push(popped)
    } while (popped !== name)
    components.push(component)
  }
  tables.forEach((t) => { if (!indices.has(t.name)) visit(t.name) })
  const componentOf = new Map(components.flatMap((c, i) => c.map((name) => [name, i] as const)))
  const next = components.map(() => new Set<number>())
  const indegree = components.map(() => 0)
  const levels = components.map(() => 0)
  for (const r of relations) {
    const parent = componentOf.get(r.toTable)!
    const child = componentOf.get(r.fromTable)!
    if (parent !== child && !next[parent]!.has(child)) {
      next[parent]!.add(child)
      indegree[child]!++
    }
  }
  const queue = indegree.flatMap((degree, i) => degree === 0 ? [i] : [])
  for (let i = 0; i < queue.length; i++) {
    const parent = queue[i]!
    for (const child of next[parent]!) {
      levels[child] = Math.max(levels[child]!, levels[parent]! + 1)
      if (--indegree[child]! === 0) queue.push(child)
    }
  }
  const layers: TableSchema[][] = []
  for (const table of tables) (layers[levels[componentOf.get(table.name)!]!] ??= []).push(table)
  const ranks = new Map<string, number>()
  const rankLayer = (layer: TableSchema[]) => layer.forEach((t, i) => ranks.set(t.name, i))
  layers.forEach(rankLayer)
  for (let sweep = 0; sweep < 6; sweep++) {
    const forward = sweep % 2 === 0
    const order = forward ? layers : [...layers].reverse()
    for (const layer of order) {
      const scores = new Map(layer.map((t) => {
        const neighbors = relations.flatMap((r) => forward && r.fromTable === t.name ? [r.toTable] : !forward && r.toTable === t.name ? [r.fromTable] : [])
          .filter((name) => levels[componentOf.get(name)!] !== levels[componentOf.get(t.name)!])
        return [t.name, neighbors.length ? neighbors.reduce((sum, name) => sum + ranks.get(name)!, 0) / neighbors.length : ranks.get(t.name)!]
      }))
      layer.sort((a, b) => scores.get(a.name)! - scores.get(b.name)! || ranks.get(a.name)! - ranks.get(b.name)!)
      rankLayer(layer)
    }
  }
  const heights = layers.map((layer) => layer.reduce((sum, t) => sum + erCardHeight(t) + 60, -60))
  const maxHeight = Math.max(0, ...heights)
  const positions: Record<string, ErPosition> = Object.create(null)
  layers.forEach((layer, level) => {
    let y = 32 + (maxHeight - heights[level]!) / 2
    for (const table of layer) {
      positions[table.name] = { x: 32 + level * (ER_CARD_WIDTH + 226), y }
      y += erCardHeight(table) + 60
    }
  })
  return positions
}

export function getErEdges(tables: TableSchema[], positions: Record<string, ErPosition>, relations = getErRelations(tables)): ErEdge[] {
  const byName = new Map(tables.map((t) => [t.name, t]))
  const bottom = Math.max(0, ...tables.map((t) => (positions[t.name]?.y ?? 0) + erCardHeight(t)))
  let bypassLane = 0
  return relations.flatMap((relation) => {
    const source = byName.get(relation.fromTable)!
    const target = byName.get(relation.toTable)!
    const a = positions[source.name]
    const b = positions[target.name]
    if (!a || !b) return []
    const rowY = (table: TableSchema, col: string) => ER_HEADER_HEIGHT + Math.max(0, table.columns.findIndex((c) => c.name === col)) * ER_ROW_HEIGHT + ER_ROW_HEIGHT / 2
    const y1 = a.y + relation.pairs.reduce((sum, p) => sum + rowY(source, p.from), 0) / relation.pairs.length
    const y2 = b.y + relation.pairs.reduce((sum, p) => sum + rowY(target, p.to), 0) / relation.pairs.length
    const right = b.x > a.x
    const sameColumn = Math.abs(b.x - a.x) < ER_CARD_WIDTH
    const x1 = a.x + (right || sameColumn ? ER_CARD_WIDTH : 0)
    const x2 = b.x + (right && !sameColumn ? 0 : ER_CARD_WIDTH)
    const reach = sameColumn ? 160 : Math.max(48, Math.abs(x2 - x1) * 0.55)
    const c1 = sameColumn || right ? x1 + reach : x1 - reach
    const c2 = sameColumn || !right ? x2 + reach : x2 - reach
    const self = source.name === target.name
    let labelX = (x1 + 3 * c1 + 3 * c2 + x2) / 8
    let labelY = (y1 + y2) / 2
    let path = `M ${x1} ${y1} C ${c1} ${y1 - (self ? 65 : 0)}, ${c2} ${y2 + (self ? 65 : 0)}, ${x2} ${y2}`
    // Skip-layer links use an outer lane instead of passing through intermediate table cards.
    if (Math.abs(a.x - b.x) > (ER_CARD_WIDTH + 226) * 1.5) {
      const laneY = bottom + 52 + bypassLane++ * 60
      const direction = right ? 1 : -1
      const start = x1 + direction * 28
      const end = x2 - direction * 28
      path = `M ${x1} ${y1} Q ${start} ${y1} ${start} ${y1 + 16} L ${start} ${laneY - 16} Q ${start} ${laneY} ${start + direction * 16} ${laneY} L ${end - direction * 16} ${laneY} Q ${end} ${laneY} ${end} ${laneY - 16} L ${end} ${y2 + 16} Q ${end} ${y2} ${x2} ${y2}`
      labelX = (start + end) / 2
      labelY = laneY
    }
    return [{
      ...relation,
      path,
      labelX,
      labelY,
      labelWidth: Math.max(128, relation.onDelete.length * 6.5 + 78),
      description: `${target.name} → ${source.name}：${relation.cardinality}；${relation.pairs.map((p) => `${source.name}.${p.from} → ${target.name}.${p.to}`).join('，')}；ON DELETE ${relation.onDelete}`,
    }]
  })
}

export function getErBounds(tables: TableSchema[], positions: Record<string, ErPosition>, edges: ErEdge[]) {
  let width = 320
  let height = 180
  for (const table of tables) {
    const pos = positions[table.name]
    if (pos) {
      width = Math.max(width, pos.x + ER_CARD_WIDTH + 32)
      height = Math.max(height, pos.y + erCardHeight(table) + 32)
    }
  }
  for (const edge of edges) {
    width = Math.max(width, edge.labelX + edge.labelWidth / 2 + 48)
    height = Math.max(height, edge.labelY + 65 + 32)
  }
  return { width: Math.ceil(width), height: Math.ceil(height) }
}

export interface ErPalette { background: string; surface: string; header: string; line: string; ink: string; muted: string; accent: string }
const xml = (value: string | number): string => String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!)

/** Standalone vector export uses the current positions and resolved colors, without external fonts or HTML. */
export function renderErSvg(tables: TableSchema[], positions: Record<string, ErPosition>, palette: ErPalette, background: string | null): string {
  const edges = getErEdges(tables, positions)
  const { width, height } = getErBounds(tables, positions, edges)
  const color = Object.fromEntries(Object.entries(palette).map(([key, value]) => [key, xml(value)])) as unknown as ErPalette
  const links = edges.map((e) => `<g><title>${xml(e.description)}</title><path d="${e.path}" fill="none" stroke="${color.accent}" stroke-width="1.5" marker-end="url(#arrow)"/><rect x="${e.labelX - e.labelWidth / 2}" y="${e.labelY - 23}" width="${e.labelWidth}" height="46" rx="7" fill="${color.surface}" stroke="${color.line}"/><text x="${e.labelX}" y="${e.labelY - 5}" text-anchor="middle" font-size="12" font-weight="600" fill="${color.ink}">${e.cardinality}</text><text x="${e.labelX}" y="${e.labelY + 12}" text-anchor="middle" font-size="10" fill="${color.muted}">ON DELETE ${xml(e.onDelete)}</text></g>`).join('')
  const nodes = tables.map((t, index) => {
    const p = positions[t.name]
    if (!p) return ''
    const height = erCardHeight(t)
    const fields = t.columns.map((col, i) => {
      const y = ER_HEADER_HEIGHT + i * ER_ROW_HEIGHT
      const badge = col.pk > 0 ? 'PK' : t.foreignKeys.some((fk) => nameKey(fk.from) === nameKey(col.name)) ? 'FK' : '·'
      const type = col.type || 'ANY'
      const typeWidth = Math.min(86, type.length * 6 + 6)
      return `<g><title>${xml(col.name)} ${xml(type)}${col.pk ? ' PRIMARY KEY' : ''}</title><path d="M 0 ${y} H ${ER_CARD_WIDTH}" stroke="${color.line}"/><text x="10" y="${y + 17}" font-size="9" fill="${color.accent}">${badge}</text><svg x="32" y="${y}" width="${ER_CARD_WIDTH - typeWidth - 44}" height="26"><text y="17" font-size="12" fill="${color.ink}">${xml(col.name)}</text></svg><svg x="${ER_CARD_WIDTH - typeWidth - 10}" y="${y}" width="${typeWidth}" height="26"><text x="${typeWidth}" y="17" text-anchor="end" font-size="10" fill="${color.muted}">${xml(type)}</text></svg></g>`
    }).join('')
    return `<g transform="translate(${p.x} ${p.y})"><title>${xml(t.name)}</title><defs><clipPath id="card-${index}"><rect width="${ER_CARD_WIDTH}" height="${height}" rx="12"/></clipPath></defs><g clip-path="url(#card-${index})"><rect width="${ER_CARD_WIDTH}" height="${height}" fill="${color.surface}"/><rect width="${ER_CARD_WIDTH}" height="${ER_HEADER_HEIGHT}" fill="${color.header}"/><svg x="12" width="${ER_CARD_WIDTH - 60}" height="38"><text y="24" font-size="13" font-weight="600" fill="${color.ink}">${xml(t.name)}</text></svg><text x="${ER_CARD_WIDTH - 12}" y="24" text-anchor="end" font-size="10" fill="${color.muted}">${xml(t.rowCount)}</text>${fields}</g><rect width="${ER_CARD_WIDTH}" height="${height}" rx="12" fill="none" stroke="${color.line}"/></g>`
  }).join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="ui-monospace, monospace"><title>数据库 ER 关系图</title><desc>箭头指向被引用表。基数顺序：被引用表 → 引用表。1:1 表示外键具有唯一约束，允许为空的外键不保证关联必定存在。</desc><defs><marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="${color.accent}"/></marker></defs>${background ? `<rect width="100%" height="100%" fill="${xml(background)}"/>` : ''}${links}${nodes}</svg>`
}

/** Keep raster allocation within browser canvas limits; SVG always retains full vector resolution. */
export function getErPngSize(width: number, height: number, requestedScale = 3) {
  const scale = Math.min(requestedScale, 16384 / width, 16384 / height, Math.sqrt(32_000_000 / (width * height)))
  return { width: Math.max(1, Math.floor(width * scale)), height: Math.max(1, Math.floor(height * scale)), scale }
}
