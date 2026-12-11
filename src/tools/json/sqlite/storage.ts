export interface StorageRoot {
  name: string
  rootPage: number
}

/**
 * Counts allocated B-tree and overflow pages in an exported SQLite snapshot.
 *
 * Uses the stable SQLite file format because the bundled engine omits dbstat.
 * Every referenced page is checked and claimed once so corrupt links cannot loop.
 * @param bytes Complete SQLite snapshot, including its 100-byte database header.
 * @param roots Table and index root pages from sqlite_schema.
 * @returns Allocated bytes per root, including page headers and unused space inside pages.
 * @see https://www.sqlite.org/fileformat.html#b_tree_pages
 */
export function measureStorageRoots(bytes: Uint8Array, roots: StorageRoot[]): Map<string, number> {
  if (bytes.length < 100) throw new Error('数据库快照不完整，无法统计空间。')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const encodedSize = view.getUint16(16)
  const pageSize = encodedSize === 1 ? 65536 : encodedSize
  const usable = pageSize - bytes[20]!
  if (pageSize < 512 || pageSize > 65536 || (pageSize & (pageSize - 1)) !== 0 || bytes.length % pageSize !== 0 || usable < 480) {
    throw new Error('数据库页大小无效，无法统计空间。')
  }
  const pageCount = bytes.length / pageSize
  const claimed = new Set<number>()

  function claim(page: number): number {
    if (!Number.isInteger(page) || page < 1 || page > pageCount || claimed.has(page)) {
      throw new Error('数据库存在无效或重复的页引用，无法统计空间。')
    }
    claimed.add(page)
    return (page - 1) * pageSize
  }

  function varint(offset: number, end: number): { value: number; next: number } {
    let value = 0n
    for (let i = 0; i < 9; i++) {
      if (offset >= end) throw new Error('数据库记录头超出页边界。')
      const byte = bytes[offset++]!
      value = (value << BigInt(i === 8 ? 8 : 7)) | BigInt(i === 8 ? byte : byte & 127)
      if (i === 8 || byte < 128) return { value: Number(value), next: offset }
    }
    throw new Error('数据库记录头无效。')
  }

  const sizes = new Map<string, number>()
  for (const root of roots) {
    if (root.rootPage === 0) {
      sizes.set(root.name, 0)
      continue
    }
    const before = claimed.size
    const pending = [root.rootPage]
    while (pending.length) {
      const page = pending.pop()!
      const start = claim(page)
      const end = start + usable
      const header = start + (page === 1 ? 100 : 0)
      const type = bytes[header]
      if (type !== 2 && type !== 5 && type !== 10 && type !== 13) throw new Error('不支持的 B-tree 页类型。')
      const interior = type === 2 || type === 5
      const cellCount = view.getUint16(header + 3)
      const pointers = header + (interior ? 12 : 8)
      if (pointers + cellCount * 2 > end) throw new Error('数据库单元格指针超出页边界。')
      if (interior) pending.push(view.getUint32(header + 8))
      for (let i = 0; i < cellCount; i++) {
        let cell = start + view.getUint16(pointers + i * 2)
        if (cell < pointers + cellCount * 2 || cell >= end) throw new Error('数据库单元格位置无效。')
        if (interior) {
          if (cell + 4 > end) throw new Error('数据库子页指针不完整。')
          pending.push(view.getUint32(cell))
          cell += 4
        }
        if (type === 5) continue
        const payload = varint(cell, end)
        cell = payload.next
        if (type === 13) cell = varint(cell, end).next
        const maxLocal = type === 13 ? usable - 35 : Math.floor((usable - 12) * 64 / 255) - 23
        const minLocal = Math.floor((usable - 12) * 32 / 255) - 23
        let local = payload.value
        if (local > maxLocal) {
          const candidate = minLocal + (local - minLocal) % (usable - 4)
          local = candidate <= maxLocal ? candidate : minLocal
        }
        if (cell + local + (payload.value > local ? 4 : 0) > end) throw new Error('数据库载荷超出页边界。')
        if (payload.value > local) {
          let overflow = view.getUint32(cell + local)
          let remaining = payload.value - local
          while (remaining > 0) {
            const overflowStart = claim(overflow)
            overflow = view.getUint32(overflowStart)
            remaining -= usable - 4
          }
          if (overflow !== 0) throw new Error('数据库溢出页链长度无效。')
        }
      }
    }
    sizes.set(root.name, (claimed.size - before) * pageSize)
  }
  return sizes
}
