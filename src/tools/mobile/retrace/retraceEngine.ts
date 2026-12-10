/**
 * High-performance R8 / ProGuard mapping.txt Retrace Engine.
 * Designed for 50MB - 150MB+ mapping files:
 * - Zero `split('\n')` allocation during indexing
 * - Builds a compact class-level offset index (start/end byte offsets)
 * - Lazily parses method/field/inline rules ONLY for classes referenced in the stack trace or inspected by the user
 */

export interface ClassIndexEntry {
  obf: string
  orig: string
  start: number
  end: number
  sourceFile?: string
}

export interface MappingIndex {
  raw: string
  byObf: Map<string, ClassIndexEntry>
  entries: ClassIndexEntry[]
  fileBytes: number
  classCount: number
  indexTimeMs: number
  compiler?: string
  compilerVersion?: string
  suggestedPackages: string[]
}

export interface FieldMapping {
  type: string
  origName: string
  obfName: string
}

export interface MethodMapping {
  obfName: string
  obfStart?: number
  obfEnd?: number
  origClass?: string // set when R8 inlined a method from another class
  returnType: string
  origName: string
  params: string
  origStart?: number
  origEnd?: number
  synthesized?: boolean
  /** Index within a consecutive inline chain (0 = innermost, >0 = outer caller) */
  inlineDepth: number
}

export interface ParsedClassDetail {
  obf: string
  orig: string
  sourceFile?: string
  fields: FieldMapping[]
  methods: MethodMapping[]
}

export interface RetracedFrame {
  origClass: string
  origMethod: string
  params: string
  returnType: string
  sourceFile: string
  line?: number
  isInlined: boolean
  isSynthesized: boolean
  isAmbiguous: boolean
  isBusiness: boolean
  obfClass: string
  obfMethod: string
}

export interface RetracedLine {
  kind: 'exception' | 'frame' | 'raw'
  raw: string
  /** For 'exception' lines */
  prefix?: string
  obfException?: string
  origException?: string
  exceptionMsg?: string
  /** For 'frame' lines (may expand to multiple frames when R8 inlined methods) */
  frames?: RetracedFrame[]
  matched?: boolean
}

export interface RetraceOptions {
  businessPackage?: string
  showParams?: boolean
}

export interface RetraceResult {
  lines: RetracedLine[]
  retracedText: string
  businessOnlyText: string
  stats: {
    totalFrames: number
    resolvedFrames: number
    inlinedExpanded: number
    businessFrames: number
    elapsedMs: number
  }
}

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now()
}

const THIRD_PARTY_PREFIXES = [
  'android.',
  'androidx.',
  'kotlin.',
  'kotlinx.',
  'java.',
  'javax.',
  'sun.',
  'dalvik.',
  'org.jetbrains.',
  'org.intellij.',
  'org.apache.',
  'org.json.',
  'org.slf4j.',
  'org.xml.',
  'org.w3c.',
  'org.chromium.',
  'org.greenrobot.',
  'org.bouncycastle.',
  'com.android.',
  'com.google.',
  'com.squareup.',
  'com.bumptech.',
  'com.facebook.',
  'com.airbnb.',
  'com.fasterxml.',
  'com.tencent.',
  'com.alibaba.',
  'com.bytedance.',
  'com.huawei.',
  'com.xiaomi.',
  'com.vivo.',
  'com.oppo.',
  'com.heytap.',
  'com.meizu.',
  'com.umeng.',
  'com.sensorsdata.',
  'com.github.',
  'com.chad.',
  'com.blankj.',
  'com.scwang.',
  'com.lxj.',
  'com.gyf.',
  'com.jeremyliao.',
  'com.permissionx.',
  'com.luck.',
  'com.yalantis.',
  'com.trello.',
  'com.jakewharton.',
  'okhttp3.',
  'okio.',
  'retrofit2.',
  'io.reactivex.',
  'io.grpc.',
  'io.netty.',
  'io.ktor.',
  'io.coil.',
  'coil.',
  'coil3.',
  'dagger.',
  'hilt_aggregated_deps.',
  'ch.qos.',
  'net.sqlcipher.',
  'me.jessyan.',
  'top.zibin.',
  'cn.jpush.',
  'cn.jiguang.',
]

/**
 * Infers the most likely business package prefixes (2-3 segments) from mapping entries,
 * prioritizing packages containing BuildConfig / Application / MainActivity and high class count.
 */
export function detectBusinessPackages(entries: ClassIndexEntry[], maxCount = 3): string[] {
  const scores = new Map<string, number>()

  for (const e of entries) {
    const orig = e.orig
    if (THIRD_PARTY_PREFIXES.some((p) => orig.startsWith(p))) continue

    const parts = orig.split('.')
    if (parts.length < 3) continue
    const pkgParts = parts.slice(0, -1)
    const prefix = pkgParts.length >= 3 ? pkgParts.slice(0, 3).join('.') : pkgParts.join('.')
    if (prefix.length < 4) continue

    const simple = parts[parts.length - 1] ?? ''
    let boost = 1
    if (simple === 'BuildConfig' || simple === 'MainActivity' || simple.endsWith('Application')) {
      boost = 40
    } else if (simple.endsWith('Activity') || simple.endsWith('ViewModel') || simple.endsWith('Fragment')) {
      boost = 3
    }

    scores.set(prefix, (scores.get(prefix) ?? 0) + boost)
  }

  return [...scores.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, maxCount)
    .map(([pkg]) => pkg)
}

/**
 * Single-pass linear scan over a potentially 50MB-150MB mapping.txt string.
 * Only records class header offsets — no full method parsing upfront!
 */
export function buildMappingIndex(raw: string, fileBytes?: number): MappingIndex {
  const t0 = nowMs()
  const len = raw.length
  const byObf = new Map<string, ClassIndexEntry>()
  const entries: ClassIndexEntry[] = []

  let compiler: string | undefined
  let compilerVersion: string | undefined
  let current: ClassIndexEntry | null = null

  let pos = 0
  while (pos < len) {
    let nl = raw.indexOf('\n', pos)
    if (nl === -1) nl = len
    const lineEnd = nl > pos && raw.charCodeAt(nl - 1) === 13 ? nl - 1 : nl

    if (lineEnd > pos) {
      const firstCode = raw.charCodeAt(pos)
      if (firstCode === 35) {
        // '#' comment (header metadata or R8 map-id / compiler)
        if (!current && pos < 4096) {
          const line = raw.slice(pos, lineEnd)
          if (line.startsWith('# compiler:')) {
            compiler = line.slice(11).trim()
          } else if (line.startsWith('# compiler_version:')) {
            compilerVersion = line.slice(19).trim()
          }
        }
      } else if (firstCode !== 32 && firstCode !== 9) {
        // Top-level class mapping line: "com.foo.Bar -> a.b.c:"
        if (raw.charCodeAt(lineEnd - 1) === 58) {
          const arrow = raw.indexOf(' -> ', pos)
          if (arrow !== -1 && arrow < lineEnd) {
            if (current) {
              current.end = pos
            }
            const orig = raw.slice(pos, arrow).trim()
            const obf = raw.slice(arrow + 4, lineEnd - 1).trim()
            if (orig && obf) {
              current = {
                obf,
                orig,
                start: nl < len ? nl + 1 : len,
                end: len,
              }
              byObf.set(obf, current)
              entries.push(current)
            }
          }
        }
      }
    }

    pos = nl + 1
  }

  const suggestedPackages = detectBusinessPackages(entries)

  return {
    raw,
    byObf,
    entries,
    fileBytes: fileBytes ?? raw.length,
    classCount: entries.length,
    indexTimeMs: Math.round(nowMs() - t0),
    compiler,
    compilerVersion,
    suggestedPackages,
  }
}

function inferSourceFile(className: string): string {
  const lastDot = className.lastIndexOf('.')
  const simple = lastDot >= 0 ? className.slice(lastDot + 1) : className
  const dollar = simple.indexOf('$')
  const top = dollar >= 0 ? simple.slice(0, dollar) : simple
  return `${top}.java`
}

function parseLineRange(text: string): [number, number] | null {
  const colon = text.indexOf(':')
  if (colon === -1) {
    const n = Number(text)
    return Number.isFinite(n) ? [n, n] : null
  }
  const a = Number(text.slice(0, colon))
  const b = Number(text.slice(colon + 1))
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null
  return [a, b]
}

const METHOD_RE =
  /^(?:(\d+):(\d+):)?(\S+)\s+([^\s(]+)\(([^)]*)\)(?::(\d+(?::\d+)?))?\s*->\s*(\S+)$/
const FIELD_RE = /^(\S+)\s+([^\s(]+)\s*->\s*(\S+)$/

/**
 * Lazily parses a single class block `[entry.start, entry.end]` into full methods, fields, and R8 metadata.
 */
export function parseClassBlock(raw: string, entry: ClassIndexEntry): ParsedClassDetail {
  const fields: FieldMapping[] = []
  const methods: MethodMapping[] = []
  let sourceFile = entry.sourceFile

  let pos = entry.start
  const end = entry.end
  let prevObfKey = ''
  let inlineCounter = 0

  while (pos < end) {
    let nl = raw.indexOf('\n', pos)
    if (nl === -1 || nl > end) nl = end
    const lineEnd = nl > pos && raw.charCodeAt(nl - 1) === 13 ? nl - 1 : nl
    const line = raw.slice(pos, lineEnd).trim()
    pos = nl + 1

    if (!line) continue

    if (line.startsWith('#')) {
      // R8 extended metadata comments, e.g.:
      // # {"id":"sourceFile","fileName":"OrderRepository.kt"}
      // # {"id":"synthesized"}
      const jsonStart = line.indexOf('{')
      if (jsonStart !== -1) {
        try {
          const meta = JSON.parse(line.slice(jsonStart)) as { id?: string; fileName?: string }
          if (meta.id === 'sourceFile' && meta.fileName) {
            sourceFile = meta.fileName
            entry.sourceFile = meta.fileName
          } else if (meta.id === 'synthesized' && methods.length > 0) {
            methods[methods.length - 1]!.synthesized = true
          }
        } catch {
          // ignore malformed comment JSON
        }
      }
      continue
    }

    const mm = METHOD_RE.exec(line)
    if (mm) {
      const obfStart = mm[1] !== undefined ? Number(mm[1]) : undefined
      const obfEnd = mm[2] !== undefined ? Number(mm[2]) : undefined
      const returnType = mm[3]!
      const fullOrigName = mm[4]!
      const params = mm[5] ?? ''
      const origRange = mm[6] ? parseLineRange(mm[6]) : null
      const obfName = mm[7]!

      let origClass: string | undefined
      let origName = fullOrigName
      const dot = fullOrigName.lastIndexOf('.')
      if (dot !== -1) {
        origClass = fullOrigName.slice(0, dot)
        origName = fullOrigName.slice(dot + 1)
      }

      // Detect R8 consecutive inline frames sharing the same obfName and obfStart:obfEnd
      const obfKey = obfStart !== undefined ? `${obfName}@${obfStart}:${obfEnd}` : ''
      if (obfKey && obfKey === prevObfKey) {
        inlineCounter++
      } else {
        prevObfKey = obfKey
        inlineCounter = 0
      }

      methods.push({
        obfName,
        obfStart,
        obfEnd,
        origClass,
        returnType,
        origName,
        params,
        origStart: origRange?.[0],
        origEnd: origRange?.[1],
        inlineDepth: inlineCounter,
      })
      continue
    }

    const fm = FIELD_RE.exec(line)
    if (fm) {
      fields.push({
        type: fm[1]!,
        origName: fm[2]!,
        obfName: fm[3]!,
      })
      prevObfKey = ''
      inlineCounter = 0
    }
  }

  return {
    obf: entry.obf,
    orig: entry.orig,
    sourceFile,
    fields,
    methods,
  }
}

function isBusinessClass(className: string, prefix: string): boolean {
  const p = prefix.trim()
  if (!p) return false
  return className.startsWith(p)
}

function formatSimpleParams(params: string): string {
  if (!params.trim()) return ''
  return params
    .split(',')
    .map((p) => {
      const t = p.trim()
      const dot = t.lastIndexOf('.')
      return dot >= 0 ? t.slice(dot + 1) : t
    })
    .join(', ')
}

function resolveMethodFrames(
  detail: ParsedClassDetail,
  obfMethod: string,
  obfLine: number | undefined,
  origSourceHint: string,
  businessPrefix: string,
): RetracedFrame[] {
  const candidates = detail.methods.filter((m) => m.obfName === obfMethod)
  if (candidates.length === 0) {
    // Class matched, method was kept or not renamed
    const src = detail.sourceFile || (origSourceHint !== 'SourceFile' ? origSourceHint : inferSourceFile(detail.orig))
    return [
      {
        origClass: detail.orig,
        origMethod: obfMethod,
        params: '',
        returnType: '',
        sourceFile: src,
        line: obfLine,
        isInlined: false,
        isSynthesized: false,
        isAmbiguous: false,
        isBusiness: isBusinessClass(detail.orig, businessPrefix),
        obfClass: detail.obf,
        obfMethod,
      },
    ]
  }

  let matched: MethodMapping[] = []
  if (obfLine !== undefined) {
    matched = candidates.filter(
      (m) => m.obfStart !== undefined && m.obfEnd !== undefined && obfLine >= m.obfStart && obfLine <= m.obfEnd,
    )
  }
  if (matched.length === 0) {
    matched = candidates
  }

  // Group check: if all matched items belong to the same R8 inline chain (same obfStart:obfEnd),
  // they are NOT ambiguous — they are a single expanded inline stack!
  const firstKey =
    matched[0]?.obfStart !== undefined ? `${matched[0].obfStart}:${matched[0].obfEnd}` : ''
  const isInlineChain =
    matched.length > 1 &&
    firstKey !== '' &&
    matched.every((m) => `${m.obfStart}:${m.obfEnd}` === firstKey) &&
    matched.some((m) => m.inlineDepth > 0)

  const isAmbiguous = matched.length > 1 && !isInlineChain

  return matched.map((m, idx) => {
    const cls = m.origClass ?? detail.orig
    let restoredLine: number | undefined = obfLine
    if (m.origStart !== undefined) {
      if (m.origEnd === undefined || m.origStart === m.origEnd) {
        restoredLine = m.origStart
      } else if (obfLine !== undefined && m.obfStart !== undefined) {
        restoredLine = m.origStart + (obfLine - m.obfStart)
      } else {
        restoredLine = m.origStart
      }
    }

    const src =
      m.origClass
        ? inferSourceFile(m.origClass)
        : detail.sourceFile || (origSourceHint !== 'SourceFile' ? origSourceHint : inferSourceFile(cls))

    return {
      origClass: cls,
      origMethod: m.origName,
      params: m.params,
      returnType: m.returnType,
      sourceFile: src,
      line: restoredLine,
      isInlined: isInlineChain && idx < matched.length - 1,
      isSynthesized: Boolean(m.synthesized),
      isAmbiguous,
      isBusiness: isBusinessClass(cls, businessPrefix),
      obfClass: detail.obf,
      obfMethod,
    }
  })
}

const FRAME_RE = /^(\s*at\s+)([a-zA-Z0-9_$.]+)\.([a-zA-Z0-9_$<>-]+)\(([^)]*)\)(.*)$/
const EXCEPTION_RE = /^((?:Caused by:\s+|Suppressed:\s+|Exception in thread "[^"]+"\s+)?)([a-zA-Z0-9_$.]+)(:\s*.*)?$/

/**
 * Retraces a full crash stack trace against a MappingIndex in milliseconds.
 */
export function retraceStackTrace(
  index: MappingIndex | null,
  stackText: string,
  options: RetraceOptions = {},
): RetraceResult {
  const t0 = nowMs()
  const businessPrefix = (options.businessPackage ?? '').trim()
  const showParams = Boolean(options.showParams)
  const rawLines = stackText.split(/\r?\n/)

  const parsedClassCache = new Map<string, ParsedClassDetail>()
  const getClassDetail = (obf: string): ParsedClassDetail | null => {
    if (!index) return null
    const cached = parsedClassCache.get(obf)
    if (cached) return cached
    const entry = index.byObf.get(obf)
    if (!entry) return null
    const detail = parseClassBlock(index.raw, entry)
    parsedClassCache.set(obf, detail)
    return detail
  }

  const lines: RetracedLine[] = []
  const textOut: string[] = []
  const businessOut: string[] = []

  let totalFrames = 0
  let resolvedFrames = 0
  let inlinedExpanded = 0
  let businessFrames = 0

  for (const rawLine of rawLines) {
    const fm = FRAME_RE.exec(rawLine)
    if (fm) {
      totalFrames++
      const lead = fm[1]!
      const obfClass = fm[2]!
      const obfMethod = fm[3]!
      const paren = fm[4]!
      const tail = fm[5] ?? ''

      let sourceHint = paren
      let lineNum: number | undefined
      const lastColon = paren.lastIndexOf(':')
      if (lastColon !== -1) {
        const maybeNum = Number(paren.slice(lastColon + 1))
        if (Number.isFinite(maybeNum)) {
          sourceHint = paren.slice(0, lastColon)
          lineNum = maybeNum
        }
      }

      const detail = getClassDetail(obfClass)
      if (detail) {
        resolvedFrames++
        const frames = resolveMethodFrames(detail, obfMethod, lineNum, sourceHint, businessPrefix)
        if (frames.length > 1 && frames.some((f) => f.isInlined)) {
          inlinedExpanded += frames.length - 1
        }
        for (const f of frames) {
          if (f.isBusiness) businessFrames++
          const paramStr = showParams && f.params ? `(${formatSimpleParams(f.params)})` : ''
          const loc = f.line !== undefined ? `${f.sourceFile}:${f.line}` : f.sourceFile
          const formatted = `${lead}${f.origClass}.${f.origMethod}${paramStr}(${loc})${tail}`
          textOut.push(formatted)
          if (f.isBusiness) businessOut.push(formatted)
        }
        lines.push({ kind: 'frame', raw: rawLine, frames, matched: true })
      } else {
        const isBiz = isBusinessClass(obfClass, businessPrefix)
        if (isBiz) businessFrames++
        const frame: RetracedFrame = {
          origClass: obfClass,
          origMethod: obfMethod,
          params: '',
          returnType: '',
          sourceFile: sourceHint,
          line: lineNum,
          isInlined: false,
          isSynthesized: false,
          isAmbiguous: false,
          isBusiness: isBiz,
          obfClass,
          obfMethod,
        }
        lines.push({ kind: 'frame', raw: rawLine, frames: [frame], matched: false })
        textOut.push(rawLine)
        if (isBiz) businessOut.push(rawLine)
      }
      continue
    }

    const em = EXCEPTION_RE.exec(rawLine)
    if (em && em[2] && index?.byObf.has(em[2])) {
      const prefix = em[1] ?? ''
      const obfEx = em[2]
      const msg = em[3] ?? ''
      const origEx = index.byObf.get(obfEx)!.orig
      const restored = `${prefix}${origEx}${msg}`
      lines.push({
        kind: 'exception',
        raw: rawLine,
        prefix,
        obfException: obfEx,
        origException: origEx,
        exceptionMsg: msg,
        matched: true,
      })
      textOut.push(restored)
      businessOut.push(restored)
      continue
    }

    lines.push({ kind: 'raw', raw: rawLine })
    textOut.push(rawLine)
    if (/^(Caused by:|Suppressed:|java\.|kotlin\.|android\.|[a-zA-Z0-9_$.]+Exception)/.test(rawLine.trim())) {
      businessOut.push(rawLine)
    }
  }

  return {
    lines,
    retracedText: textOut.join('\n'),
    businessOnlyText: businessOut.join('\n'),
    stats: {
      totalFrames,
      resolvedFrames,
      inlinedExpanded,
      businessFrames,
      elapsedMs: Math.max(0.1, Number((nowMs() - t0).toFixed(1))),
    },
  }
}

export interface SearchMappingResult {
  obf: string
  orig: string
}

/**
 * Bidirectional class search (Obfuscated -> Original, or Original -> Obfuscated).
 */
export function searchMappingIndex(
  index: MappingIndex,
  query: string,
  mode: 'all' | 'obf' | 'orig' = 'all',
  limit = 60,
): SearchMappingResult[] {
  const q = query.trim().toLowerCase()
  if (!q) {
    return index.entries.slice(0, limit).map((e) => ({ obf: e.obf, orig: e.orig }))
  }

  const exact: SearchMappingResult[] = []
  const partial: SearchMappingResult[] = []

  for (const e of index.entries) {
    const obfL = e.obf.toLowerCase()
    const origL = e.orig.toLowerCase()
    const hitObf = mode !== 'orig' && obfL.includes(q)
    const hitOrig = mode !== 'obf' && origL.includes(q)
    if (!hitObf && !hitOrig) continue

    if (obfL === q || origL === q || origL.endsWith(`.${q}`)) {
      exact.push({ obf: e.obf, orig: e.orig })
    } else if (partial.length < limit) {
      partial.push({ obf: e.obf, orig: e.orig })
    }

    if (exact.length >= limit) break
  }

  return [...exact, ...partial].slice(0, limit)
}
