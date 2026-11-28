import { inflateSync } from 'fflate'

export interface ZipEntry {
  name: string
  compressedSize: number
  uncompressedSize: number
  method: number
  localHeaderOffset: number
  isDir: boolean
}

export interface ZipArchive {
  entries: ZipEntry[]
  byName: Map<string, ZipEntry>
  cdOffset: number
  extract: (entry: ZipEntry) => Uint8Array
}

const dec = new TextDecoder('utf-8')

function readUint16(view: DataView, offset: number): number {
  return view.getUint16(offset, true)
}

function readUint32(view: DataView, offset: number): number {
  return view.getUint32(offset, true)
}

/**
 * Parse ZIP Central Directory without decompressing entries.
 * Opens 100MB+ APKs in a few milliseconds and extracts individual entries on demand.
 */
export function openZip(buffer: ArrayBuffer): ZipArchive {
  const bytes = new Uint8Array(buffer)
  const view = new DataView(buffer)
  const len = bytes.length

  // Locate End of Central Directory (signature 0x06054b50) within last 65KB + 22B
  const minPos = Math.max(0, len - 65557)
  let eocdOffset = -1
  for (let pos = len - 22; pos >= minPos; pos--) {
    if (readUint32(view, pos) === 0x06054b50) {
      eocdOffset = pos
      break
    }
  }
  if (eocdOffset < 0) {
    throw new Error('无效的 APK / ZIP 文件：未找到 Central Directory 结束标记')
  }

  const totalEntries = readUint16(view, eocdOffset + 10)
  const cdSize = readUint32(view, eocdOffset + 12)
  const cdOffset = readUint32(view, eocdOffset + 16)

  if (cdOffset + cdSize > len) {
    throw new Error('ZIP 目录偏移越界，文件可能已损坏')
  }

  const entries: ZipEntry[] = []
  const byName = new Map<string, ZipEntry>()

  let ptr = cdOffset
  const end = cdOffset + cdSize
  while (ptr + 46 <= end && entries.length < totalEntries + 100000) {
    if (readUint32(view, ptr) !== 0x02014b50) break
    const method = readUint16(view, ptr + 10)
    const compressedSize = readUint32(view, ptr + 20)
    const uncompressedSize = readUint32(view, ptr + 24)
    const nameLen = readUint16(view, ptr + 28)
    const extraLen = readUint16(view, ptr + 30)
    const commentLen = readUint16(view, ptr + 32)
    const localHeaderOffset = readUint32(view, ptr + 42)

    const name = dec.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen))
    const entry: ZipEntry = {
      name,
      compressedSize,
      uncompressedSize,
      method,
      localHeaderOffset,
      isDir: name.endsWith('/'),
    }
    entries.push(entry)
    byName.set(name, entry)

    ptr += 46 + nameLen + extraLen + commentLen
  }

  const extract = (entry: ZipEntry): Uint8Array => {
    const off = entry.localHeaderOffset
    if (off + 30 > len || readUint32(view, off) !== 0x04034b50) {
      throw new Error(`无法读取条目 ${entry.name} 的本地文件头`)
    }
    const localNameLen = readUint16(view, off + 26)
    const localExtraLen = readUint16(view, off + 28)
    const dataStart = off + 30 + localNameLen + localExtraLen
    const raw = bytes.subarray(dataStart, dataStart + entry.compressedSize)

    if (entry.method === 0) {
      return raw.slice()
    }
    if (entry.method === 8) {
      return inflateSync(raw)
    }
    throw new Error(`不支持的 ZIP 压缩方式 (${entry.method})`)
  }

  return { entries, byName, cdOffset, extract }
}
