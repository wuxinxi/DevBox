import { gunzipSync, unzipSync } from 'fflate'
import {
  buildMappingIndex,
  parseClassBlock,
  retraceStackTrace,
  searchMappingIndex,
  type MappingIndex,
  type RetraceOptions,
} from './retraceEngine'

export type WorkerRequest =
  | { id: number; type: 'loadFile'; file: File }
  | { id: number; type: 'loadText'; text: string; filename: string }
  | { id: number; type: 'retrace'; stack: string; options: RetraceOptions }
  | { id: number; type: 'search'; query: string; mode: 'all' | 'obf' | 'orig'; limit?: number }
  | { id: number; type: 'inspectClass'; obf: string }
  | { id: number; type: 'clear' }

export interface LoadedMappingMeta {
  filename: string
  fileBytes: number
  classCount: number
  indexTimeMs: number
  compiler?: string
  compilerVersion?: string
  suggestedPackages: string[]
}

let activeIndex: MappingIndex | null = null
const utf8Decoder = new TextDecoder('utf-8')

function pickMappingFromZip(files: Record<string, Uint8Array>): { name: string; data: Uint8Array } | null {
  const entries = Object.entries(files).filter(([, data]) => data.byteLength > 0)
  if (entries.length === 0) return null

  // Prefer files named *mapping*.txt, otherwise pick the largest .txt file, otherwise largest file
  const exact = entries.find(([name]) => /mapping.*\.txt$/i.test(name))
  if (exact) return { name: exact[0], data: exact[1] }

  const txtEntries = entries.filter(([name]) => /\.txt$/i.test(name)).sort((a, b) => b[1].byteLength - a[1].byteLength)
  if (txtEntries.length > 0) return { name: txtEntries[0]![0], data: txtEntries[0]![1] }

  entries.sort((a, b) => b[1].byteLength - a[1].byteLength)
  return { name: entries[0]![0], data: entries[0]![1] }
}

self.onmessage = async (ev: MessageEvent<WorkerRequest>) => {
  const msg = ev.data
  try {
    switch (msg.type) {
      case 'loadFile': {
        const name = msg.file.name
        const lower = name.toLowerCase()
        let rawText = ''
        let effectiveBytes = msg.file.size
        let resolvedName = name

        if (lower.endsWith('.gz')) {
          self.postMessage({ id: msg.id, type: 'progress', stage: '正在解压 .gz 映射文件…' })
          const buf = new Uint8Array(await msg.file.arrayBuffer())
          const unzipped = gunzipSync(buf)
          effectiveBytes = unzipped.byteLength
          self.postMessage({ id: msg.id, type: 'progress', stage: '正在解码并建立类偏移索引…' })
          rawText = utf8Decoder.decode(unzipped)
        } else if (lower.endsWith('.zip')) {
          self.postMessage({ id: msg.id, type: 'progress', stage: '正在解压 .zip 压缩包…' })
          const buf = new Uint8Array(await msg.file.arrayBuffer())
          const files = unzipSync(buf)
          const picked = pickMappingFromZip(files)
          if (!picked) throw new Error('压缩包中未找到有效的 mapping.txt 文件')
          resolvedName = `${name} (${picked.name})`
          effectiveBytes = picked.data.byteLength
          self.postMessage({ id: msg.id, type: 'progress', stage: '正在解码并建立类偏移索引…' })
          rawText = utf8Decoder.decode(picked.data)
        } else {
          self.postMessage({ id: msg.id, type: 'progress', stage: '正在读取并建立类偏移索引…' })
          rawText = await msg.file.text()
        }

        activeIndex = buildMappingIndex(rawText, effectiveBytes)
        const meta: LoadedMappingMeta = {
          filename: resolvedName,
          fileBytes: activeIndex.fileBytes,
          classCount: activeIndex.classCount,
          indexTimeMs: activeIndex.indexTimeMs,
          compiler: activeIndex.compiler,
          compilerVersion: activeIndex.compilerVersion,
          suggestedPackages: activeIndex.suggestedPackages,
        }
        self.postMessage({ id: msg.id, type: 'loaded', meta })
        break
      }

      case 'loadText': {
        activeIndex = buildMappingIndex(msg.text, new TextEncoder().encode(msg.text).byteLength)
        const meta: LoadedMappingMeta = {
          filename: msg.filename,
          fileBytes: activeIndex.fileBytes,
          classCount: activeIndex.classCount,
          indexTimeMs: activeIndex.indexTimeMs,
          compiler: activeIndex.compiler,
          compilerVersion: activeIndex.compilerVersion,
          suggestedPackages: activeIndex.suggestedPackages,
        }
        self.postMessage({ id: msg.id, type: 'loaded', meta })
        break
      }

      case 'retrace': {
        const result = retraceStackTrace(activeIndex, msg.stack, msg.options)
        self.postMessage({ id: msg.id, type: 'retraced', result })
        break
      }

      case 'search': {
        const items = activeIndex ? searchMappingIndex(activeIndex, msg.query, msg.mode, msg.limit ?? 60) : []
        self.postMessage({ id: msg.id, type: 'searched', items })
        break
      }

      case 'inspectClass': {
        const entry = activeIndex?.byObf.get(msg.obf)
        const detail = activeIndex && entry ? parseClassBlock(activeIndex.raw, entry) : null
        self.postMessage({ id: msg.id, type: 'inspected', detail })
        break
      }

      case 'clear': {
        activeIndex = null
        self.postMessage({ id: msg.id, type: 'cleared' })
        break
      }
    }
  } catch (err) {
    self.postMessage({
      id: msg.id,
      type: 'error',
      error: err instanceof Error ? err.message : String(err),
    })
  }
}
