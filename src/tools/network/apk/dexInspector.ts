import type { ZipArchive } from './zipReader'

export interface DexParsedPool {
  name: string
  bytes: Uint8Array
  view: DataView
  strings: string[]
  typeIdsSize: number
  typeIdsOff: number
  protoIdsSize: number
  protoIdsOff: number
  fieldIdsSize: number
  fieldIdsOff: number
  methodIdsSize: number
  methodIdsOff: number
  classDefsSize: number
  classDefsOff: number
  classes: string[]
  classDefIndex: Map<string, number>
}

export interface DexFieldDetail {
  access: string
  type: string
  name: string
  isStatic: boolean
}

export interface DexMethodDetail {
  access: string
  returnType: string
  name: string
  params: string[]
  isDirect: boolean
  registers: number
  insnsCount: number
  smali: string[]
  refs: { strings: string[]; calls: string[]; fields: string[] }
}

export interface DexClassDetail {
  dexName: string
  fullName: string
  packageName: string
  simpleName: string
  access: string
  kind: 'class' | 'interface' | 'enum' | '@interface'
  superClass: string
  interfaces: string[]
  sourceFile: string
  fields: DexFieldDetail[]
  methods: DexMethodDetail[]
  javaSkeleton: string
}

const utf8Dec = new TextDecoder('utf-8')
const NO_INDEX = 0xffffffff

function readUleb128(bytes: Uint8Array, offset: number): [number, number] {
  let result = 0
  let shift = 0
  let pos = offset
  while (pos < bytes.length && shift < 35) {
    const b = bytes[pos++]!
    result |= (b & 0x7f) << shift
    if ((b & 0x80) === 0) break
    shift += 7
  }
  return [result >>> 0, pos]
}

function readDexString(bytes: Uint8Array, dataOff: number): string {
  if (dataOff >= bytes.length) return ''
  const [, start] = readUleb128(bytes, dataOff)
  let end = start
  while (end < bytes.length && bytes[end] !== 0) end++
  return utf8Dec.decode(bytes.subarray(start, end))
}

function formatDescriptor(desc: string, shortJava = false): string {
  if (!desc) return 'void'
  let arr = ''
  let i = 0
  while (desc[i] === '[') {
    arr += '[]'
    i++
  }
  const rest = desc.slice(i)
  const prim: Record<string, string> = {
    V: 'void',
    Z: 'boolean',
    B: 'byte',
    S: 'short',
    C: 'char',
    I: 'int',
    J: 'long',
    F: 'float',
    D: 'double',
  }
  if (prim[rest]) return prim[rest]! + arr
  if (rest.startsWith('L') && rest.endsWith(';')) {
    const full = rest.slice(1, -1).replace(/\//g, '.')
    if (shortJava) {
      if (full.startsWith('java.lang.') && full.indexOf('.', 10) === -1) {
        return full.slice(10) + arr
      }
      const lastDot = full.lastIndexOf('.')
      return (lastDot > 0 ? full.slice(lastDot + 1) : full) + arr
    }
    return full + arr
  }
  return rest + arr
}

function formatAccessFlags(flags: number, forClass = false): string {
  const out: string[] = []
  if (flags & 0x0001) out.push('public')
  if (flags & 0x0002) out.push('private')
  if (flags & 0x0004) out.push('protected')
  if (flags & 0x0008) out.push('static')
  if (flags & 0x0010) out.push('final')
  if (!forClass && flags & 0x0020) out.push('synchronized')
  if (!forClass && flags & 0x0100) out.push('native')
  if (flags & 0x0400 && !(flags & 0x0200)) out.push('abstract')
  if (flags & 0x1000) out.push('/* synthetic */')
  return out.join(' ')
}

function getTypeDesc(pool: DexParsedPool, typeIdx: number): string {
  if (typeIdx === NO_INDEX || typeIdx >= pool.typeIdsSize) return ''
  const off = pool.typeIdsOff + typeIdx * 4
  if (off + 4 > pool.bytes.byteLength) return ''
  const strIdx = pool.view.getUint32(off, true)
  return pool.strings[strIdx] ?? ''
}

function getTypeList(pool: DexParsedPool, offset: number): string[] {
  if (!offset || offset + 4 > pool.bytes.byteLength) return []
  const size = pool.view.getUint32(offset, true)
  const out: string[] = []
  for (let i = 0; i < size; i++) {
    const pos = offset + 4 + i * 2
    if (pos + 2 > pool.bytes.byteLength) break
    out.push(getTypeDesc(pool, pool.view.getUint16(pos, true)))
  }
  return out
}

function getProto(pool: DexParsedPool, protoIdx: number): { ret: string; params: string[] } {
  if (protoIdx >= pool.protoIdsSize) return { ret: 'void', params: [] }
  const off = pool.protoIdsOff + protoIdx * 12
  if (off + 12 > pool.bytes.byteLength) return { ret: 'void', params: [] }
  const retTypeIdx = pool.view.getUint32(off + 4, true)
  const paramsOff = pool.view.getUint32(off + 8, true)
  return {
    ret: formatDescriptor(getTypeDesc(pool, retTypeIdx), true),
    params: getTypeList(pool, paramsOff).map((d) => formatDescriptor(d, true)),
  }
}

function getFieldRef(pool: DexParsedPool, fieldIdx: number): { cls: string; type: string; name: string } {
  if (fieldIdx >= pool.fieldIdsSize) return { cls: '?', type: '?', name: `f${fieldIdx}` }
  const off = pool.fieldIdsOff + fieldIdx * 8
  if (off + 8 > pool.bytes.byteLength) return { cls: '?', type: '?', name: `f${fieldIdx}` }
  const clsIdx = pool.view.getUint16(off, true)
  const typeIdx = pool.view.getUint16(off + 2, true)
  const nameIdx = pool.view.getUint32(off + 4, true)
  return {
    cls: formatDescriptor(getTypeDesc(pool, clsIdx), true),
    type: formatDescriptor(getTypeDesc(pool, typeIdx), true),
    name: pool.strings[nameIdx] ?? `f${fieldIdx}`,
  }
}

function getMethodRef(pool: DexParsedPool, methodIdx: number): { cls: string; name: string; ret: string; params: string[] } {
  if (methodIdx >= pool.methodIdsSize) return { cls: '?', name: `m${methodIdx}`, ret: 'void', params: [] }
  const off = pool.methodIdsOff + methodIdx * 8
  if (off + 8 > pool.bytes.byteLength) return { cls: '?', name: `m${methodIdx}`, ret: 'void', params: [] }
  const clsIdx = pool.view.getUint16(off, true)
  const protoIdx = pool.view.getUint16(off + 2, true)
  const nameIdx = pool.view.getUint32(off + 4, true)
  const proto = getProto(pool, protoIdx)
  return {
    cls: formatDescriptor(getTypeDesc(pool, clsIdx), true),
    name: pool.strings[nameIdx] ?? `m${methodIdx}`,
    ret: proto.ret,
    params: proto.params,
  }
}

// Dalvik opcode table: [mnemonic, width in 16-bit code units, refKind?]
type RefKind = 'str' | 'type' | 'field' | 'method' | 'none'
const OPCODES: Record<number, [string, number, RefKind]> = {
  0x00: ['nop', 1, 'none'],
  0x01: ['move', 1, 'none'],
  0x02: ['move/from16', 2, 'none'],
  0x03: ['move/16', 3, 'none'],
  0x04: ['move-wide', 1, 'none'],
  0x05: ['move-wide/from16', 2, 'none'],
  0x06: ['move-wide/16', 3, 'none'],
  0x07: ['move-object', 1, 'none'],
  0x08: ['move-object/from16', 2, 'none'],
  0x09: ['move-object/16', 3, 'none'],
  0x0a: ['move-result', 1, 'none'],
  0x0b: ['move-result-wide', 1, 'none'],
  0x0c: ['move-result-object', 1, 'none'],
  0x0d: ['move-exception', 1, 'none'],
  0x0e: ['return-void', 1, 'none'],
  0x0f: ['return', 1, 'none'],
  0x10: ['return-wide', 1, 'none'],
  0x11: ['return-object', 1, 'none'],
  0x12: ['const/4', 1, 'none'],
  0x13: ['const/16', 2, 'none'],
  0x14: ['const', 3, 'none'],
  0x15: ['const/high16', 2, 'none'],
  0x16: ['const-wide/16', 2, 'none'],
  0x17: ['const-wide/32', 3, 'none'],
  0x18: ['const-wide', 5, 'none'],
  0x19: ['const-wide/high16', 2, 'none'],
  0x1a: ['const-string', 2, 'str'],
  0x1b: ['const-string/jumbo', 3, 'str'],
  0x1c: ['const-class', 2, 'type'],
  0x1d: ['monitor-enter', 1, 'none'],
  0x1e: ['monitor-exit', 1, 'none'],
  0x1f: ['check-cast', 2, 'type'],
  0x20: ['instance-of', 2, 'type'],
  0x21: ['array-length', 1, 'none'],
  0x22: ['new-instance', 2, 'type'],
  0x23: ['new-array', 2, 'type'],
  0x24: ['filled-new-array', 3, 'type'],
  0x25: ['filled-new-array/range', 3, 'type'],
  0x26: ['fill-array-data', 3, 'none'],
  0x27: ['throw', 1, 'none'],
  0x28: ['goto', 1, 'none'],
  0x29: ['goto/16', 2, 'none'],
  0x2a: ['goto/32', 3, 'none'],
  0x2b: ['packed-switch', 3, 'none'],
  0x2c: ['sparse-switch', 3, 'none'],
  0x32: ['if-eq', 2, 'none'],
  0x33: ['if-ne', 2, 'none'],
  0x34: ['if-lt', 2, 'none'],
  0x35: ['if-ge', 2, 'none'],
  0x36: ['if-gt', 2, 'none'],
  0x37: ['if-le', 2, 'none'],
  0x38: ['if-eqz', 2, 'none'],
  0x39: ['if-nez', 2, 'none'],
  0x3a: ['if-ltz', 2, 'none'],
  0x3b: ['if-gez', 2, 'none'],
  0x3c: ['if-gtz', 2, 'none'],
  0x3d: ['if-lez', 2, 'none'],
  0x52: ['iget', 2, 'field'],
  0x53: ['iget-wide', 2, 'field'],
  0x54: ['iget-object', 2, 'field'],
  0x55: ['iget-boolean', 2, 'field'],
  0x56: ['iget-byte', 2, 'field'],
  0x57: ['iget-char', 2, 'field'],
  0x58: ['iget-short', 2, 'field'],
  0x59: ['iput', 2, 'field'],
  0x5a: ['iput-wide', 2, 'field'],
  0x5b: ['iput-object', 2, 'field'],
  0x5c: ['iput-boolean', 2, 'field'],
  0x5d: ['iput-byte', 2, 'field'],
  0x5e: ['iput-char', 2, 'field'],
  0x5f: ['iput-short', 2, 'field'],
  0x60: ['sget', 2, 'field'],
  0x61: ['sget-wide', 2, 'field'],
  0x62: ['sget-object', 2, 'field'],
  0x63: ['sget-boolean', 2, 'field'],
  0x64: ['sget-byte', 2, 'field'],
  0x65: ['sget-char', 2, 'field'],
  0x66: ['sget-short', 2, 'field'],
  0x67: ['sput', 2, 'field'],
  0x68: ['sput-wide', 2, 'field'],
  0x69: ['sput-object', 2, 'field'],
  0x6a: ['sput-boolean', 2, 'field'],
  0x6b: ['sput-byte', 2, 'field'],
  0x6c: ['sput-char', 2, 'field'],
  0x6d: ['sput-short', 2, 'field'],
  0x6e: ['invoke-virtual', 3, 'method'],
  0x6f: ['invoke-super', 3, 'method'],
  0x70: ['invoke-direct', 3, 'method'],
  0x71: ['invoke-static', 3, 'method'],
  0x72: ['invoke-interface', 3, 'method'],
  0x74: ['invoke-virtual/range', 3, 'method'],
  0x75: ['invoke-super/range', 3, 'method'],
  0x76: ['invoke-direct/range', 3, 'method'],
  0x77: ['invoke-static/range', 3, 'method'],
  0x78: ['invoke-interface/range', 3, 'method'],
}

function getDefaultWidth(op: number): number {
  if (op >= 0x2d && op <= 0x31) return 2 // cmp
  if (op >= 0x44 && op <= 0x51) return 2 // aget/aput
  if (op >= 0x7b && op <= 0x8f) return 1 // unop
  if (op >= 0x90 && op <= 0xaf) return 2 // binop
  if (op >= 0xb0 && op <= 0xcf) return 1 // binop/2addr
  if (op >= 0xd0 && op <= 0xe2) return 2 // binop/lit
  return 1
}

function disassembleMethod(
  pool: DexParsedPool,
  codeOff: number,
  maxInsns = 180,
): { registers: number; insnsCount: number; smali: string[]; refs: DexMethodDetail['refs'] } {
  const empty = { registers: 0, insnsCount: 0, smali: [], refs: { strings: [], calls: [], fields: [] } }
  if (!codeOff || codeOff + 16 > pool.bytes.byteLength) return empty

  const registers = pool.view.getUint16(codeOff, true)
  const insnsCount = pool.view.getUint32(codeOff + 12, true)
  const insnsBase = codeOff + 16
  if (insnsBase + insnsCount * 2 > pool.bytes.byteLength) return empty

  const smali: string[] = []
  const strSet = new Set<string>()
  const callSet = new Set<string>()
  const fieldSet = new Set<string>()

  let pc = 0
  while (pc < insnsCount && smali.length < maxInsns) {
    const unit0 = pool.view.getUint16(insnsBase + pc * 2, true)
    // Skip switch / array payload pseudo-instructions
    if (unit0 === 0x0100 || unit0 === 0x0200 || unit0 === 0x0300) {
      break
    }

    const op = unit0 & 0xff
    const regA = (unit0 >>> 8) & 0xff
    const spec = OPCODES[op]
    const mnemonic = spec?.[0] ?? `op_0x${op.toString(16).padStart(2, '0')}`
    const width = spec?.[1] ?? getDefaultWidth(op)
    const refKind = spec?.[2] ?? 'none'

    if (pc + width > insnsCount) break

    const pcHex = pc.toString(16).padStart(4, '0')
    let detail = ''

    if (refKind === 'str') {
      const strIdx =
        op === 0x1b
          ? pool.view.getUint32(insnsBase + (pc + 1) * 2, true)
          : pool.view.getUint16(insnsBase + (pc + 1) * 2, true)
      const val = pool.strings[strIdx] ?? ''
      const escaped = JSON.stringify(val.length > 120 ? val.slice(0, 120) + '…' : val)
      detail = `v${regA}, ${escaped}`
      if (val) strSet.add(val.length > 120 ? val.slice(0, 120) + '…' : val)
    } else if (refKind === 'type') {
      const typeIdx = pool.view.getUint16(insnsBase + (pc + 1) * 2, true)
      const tName = formatDescriptor(getTypeDesc(pool, typeIdx), true)
      detail = `v${regA & 0x0f}, ${tName}`
    } else if (refKind === 'field') {
      const fieldIdx = pool.view.getUint16(insnsBase + (pc + 1) * 2, true)
      const f = getFieldRef(pool, fieldIdx)
      const sig = `${f.cls}.${f.name}: ${f.type}`
      detail = `v${regA & 0x0f}, ${sig}`
      fieldSet.add(sig)
    } else if (refKind === 'method') {
      const methodIdx = pool.view.getUint16(insnsBase + (pc + 1) * 2, true)
      const m = getMethodRef(pool, methodIdx)
      const sig = `${m.cls}.${m.name}(${m.params.join(', ')}): ${m.ret}`
      detail = sig
      callSet.add(sig)
    } else if (op === 0x12) {
      // const/4 vA, #+B
      const vA = regA & 0x0f
      let imm = (regA >>> 4) & 0x0f
      if (imm >= 8) imm -= 16
      detail = `v${vA}, ${imm}`
    } else if (op === 0x13) {
      const imm = pool.view.getInt16(insnsBase + (pc + 1) * 2, true)
      detail = `v${regA}, ${imm}`
    } else if (op === 0x14) {
      const imm = pool.view.getInt32(insnsBase + (pc + 1) * 2, true)
      detail = `v${regA}, ${imm}`
    } else if (op === 0x0e) {
      detail = ''
    } else if (op === 0x0f || op === 0x10 || op === 0x11 || op === 0x0a || op === 0x0b || op === 0x0c || op === 0x0d) {
      detail = `v${regA}`
    } else if (op >= 0x32 && op <= 0x3d) {
      const rel = pool.view.getInt16(insnsBase + (pc + 1) * 2, true)
      const target = (pc + rel).toString(16).padStart(4, '0')
      detail = `v${regA & 0x0f} -> :${target}`
    }

    smali.push(`${pcHex}: ${mnemonic}${detail ? ' ' + detail : ''}`)
    pc += width
  }

  if (pc < insnsCount && smali.length >= maxInsns) {
    smali.push(`... (共 ${insnsCount} 条指令，已截断展示前 ${maxInsns} 条)`)
  }

  return {
    registers,
    insnsCount,
    smali,
    refs: {
      strings: [...strSet],
      calls: [...callSet],
      fields: [...fieldSet],
    },
  }
}

export function decodeDexClass(pools: DexParsedPool[], fullClassName: string): DexClassDetail | null {
  let pool: DexParsedPool | undefined
  let defIdx = -1
  for (const p of pools) {
    const idx = p.classDefIndex.get(fullClassName)
    if (idx !== undefined) {
      pool = p
      defIdx = idx
      break
    }
  }
  if (!pool || defIdx < 0) return null

  const defPos = pool.classDefsOff + defIdx * 32
  if (defPos + 32 > pool.bytes.byteLength) return null

  const accessFlags = pool.view.getUint32(defPos + 4, true)
  const superIdx = pool.view.getUint32(defPos + 8, true)
  const interfacesOff = pool.view.getUint32(defPos + 12, true)
  const sourceFileIdx = pool.view.getUint32(defPos + 16, true)
  const classDataOff = pool.view.getUint32(defPos + 24, true)

  const lastDot = fullClassName.lastIndexOf('.')
  const packageName = lastDot > 0 ? fullClassName.slice(0, lastDot) : ''
  const simpleName = lastDot > 0 ? fullClassName.slice(lastDot + 1) : fullClassName

  const kind: DexClassDetail['kind'] =
    accessFlags & 0x2000
      ? '@interface'
      : accessFlags & 0x0200
        ? 'interface'
        : accessFlags & 0x4000
          ? 'enum'
          : 'class'

  const access = formatAccessFlags(accessFlags, true)
  const superClass = superIdx !== NO_INDEX ? formatDescriptor(getTypeDesc(pool, superIdx), false) : ''
  const interfaces = getTypeList(pool, interfacesOff).map((d) => formatDescriptor(d, false))
  const sourceFile = sourceFileIdx !== NO_INDEX ? (pool.strings[sourceFileIdx] ?? '') : ''

  const fields: DexFieldDetail[] = []
  const methods: DexMethodDetail[] = []

  if (classDataOff > 0 && classDataOff < pool.bytes.byteLength) {
    let pos = classDataOff
    let staticFieldsSize = 0
    let instanceFieldsSize = 0
    let directMethodsSize = 0
    let virtualMethodsSize = 0
    ;[staticFieldsSize, pos] = readUleb128(pool.bytes, pos)
    ;[instanceFieldsSize, pos] = readUleb128(pool.bytes, pos)
    ;[directMethodsSize, pos] = readUleb128(pool.bytes, pos)
    ;[virtualMethodsSize, pos] = readUleb128(pool.bytes, pos)

    const readFields = (count: number, isStatic: boolean) => {
      let fieldIdx = 0
      for (let i = 0; i < count && pos < pool.bytes.byteLength; i++) {
        let diff = 0
        let fAccess = 0
        ;[diff, pos] = readUleb128(pool.bytes, pos)
        ;[fAccess, pos] = readUleb128(pool.bytes, pos)
        fieldIdx += diff
        const ref = getFieldRef(pool!, fieldIdx)
        fields.push({
          access: formatAccessFlags(fAccess, false),
          type: ref.type,
          name: ref.name,
          isStatic,
        })
      }
    }

    const readMethods = (count: number, isDirect: boolean) => {
      let methodIdx = 0
      for (let i = 0; i < count && pos < pool.bytes.byteLength; i++) {
        let diff = 0
        let mAccess = 0
        let codeOff = 0
        ;[diff, pos] = readUleb128(pool.bytes, pos)
        ;[mAccess, pos] = readUleb128(pool.bytes, pos)
        ;[codeOff, pos] = readUleb128(pool.bytes, pos)
        methodIdx += diff
        const ref = getMethodRef(pool!, methodIdx)
        const disasm = disassembleMethod(pool!, codeOff)
        methods.push({
          access: formatAccessFlags(mAccess, false),
          returnType: ref.ret,
          name: ref.name,
          params: ref.params,
          isDirect,
          ...disasm,
        })
      }
    }

    readFields(staticFieldsSize, true)
    readFields(instanceFieldsSize, false)
    readMethods(directMethodsSize, true)
    readMethods(virtualMethodsSize, false)
  }

  // Build readable Java-like skeleton with inline call/string summary comments
  const lines: string[] = []
  if (packageName) lines.push(`package ${packageName};`, '')
  if (sourceFile) lines.push(`// Source: ${sourceFile} (${pool.name})`)
  const extStr = superClass && superClass !== 'java.lang.Object' ? ` extends ${superClass}` : ''
  const implStr = interfaces.length ? ` implements ${interfaces.join(', ')}` : ''
  lines.push(`${access ? access + ' ' : ''}${kind} ${simpleName}${extStr}${implStr} {`)

  if (fields.length) {
    lines.push('')
    for (const f of fields) {
      lines.push(`    ${f.access ? f.access + ' ' : ''}${f.type} ${f.name};`)
    }
  }

  for (const m of methods) {
    lines.push('')
    const paramStr = m.params.map((t, i) => `${t} p${i}`).join(', ')
    const sig =
      m.name === '<init>'
        ? `${m.access ? m.access + ' ' : ''}${simpleName}(${paramStr})`
        : m.name === '<clinit>'
          ? 'static'
          : `${m.access ? m.access + ' ' : ''}${m.returnType} ${m.name}(${paramStr})`
    if (!m.insnsCount) {
      lines.push(`    ${sig};`)
    } else {
      lines.push(`    ${sig} { // regs=${m.registers}, insns=${m.insnsCount}`)
      if (m.refs.strings.length) {
        lines.push(`        // Strings: ${m.refs.strings.slice(0, 6).map((s) => JSON.stringify(s)).join(', ')}`)
      }
      for (const call of m.refs.calls.slice(0, 12)) {
        lines.push(`        ${call};`)
      }
      if (m.refs.calls.length > 12) {
        lines.push(`        // ... +${m.refs.calls.length - 12} more calls (切换 Smali 查看完整指令)`)
      }
      lines.push('    }')
    }
  }

  lines.push('}')

  return {
    dexName: pool.name,
    fullName: fullClassName,
    packageName,
    simpleName,
    access,
    kind,
    superClass,
    interfaces,
    sourceFile,
    fields,
    methods,
    javaSkeleton: lines.join('\n'),
  }
}

export function parseDexPool(name: string, bytes: Uint8Array): DexParsedPool | null {
  if (bytes.byteLength < 112) return null
  if (bytes[0] !== 0x64 || bytes[1] !== 0x65 || bytes[2] !== 0x78 || bytes[3] !== 0x0a) return null

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const stringIdsSize = view.getUint32(56, true)
  const stringIdsOff = view.getUint32(60, true)
  const typeIdsSize = view.getUint32(64, true)
  const typeIdsOff = view.getUint32(68, true)
  const protoIdsSize = view.getUint32(72, true)
  const protoIdsOff = view.getUint32(76, true)
  const fieldIdsSize = view.getUint32(80, true)
  const fieldIdsOff = view.getUint32(84, true)
  const methodIdsSize = view.getUint32(88, true)
  const methodIdsOff = view.getUint32(92, true)
  const classDefsSize = view.getUint32(96, true)
  const classDefsOff = view.getUint32(100, true)

  const strings: string[] = new Array(stringIdsSize)
  for (let i = 0; i < stringIdsSize; i++) {
    const offPos = stringIdsOff + i * 4
    if (offPos + 4 > bytes.byteLength) break
    const strDataOff = view.getUint32(offPos, true)
    strings[i] = readDexString(bytes, strDataOff)
  }

  const classes: string[] = []
  const classDefIndex = new Map<string, number>()
  for (let i = 0; i < classDefsSize; i++) {
    const defPos = classDefsOff + i * 32
    if (defPos + 4 > bytes.byteLength) break
    const classIdx = view.getUint32(defPos, true)
    if (classIdx >= typeIdsSize) continue
    const typePos = typeIdsOff + classIdx * 4
    if (typePos + 4 > bytes.byteLength) continue
    const descIdx = view.getUint32(typePos, true)
    const desc = strings[descIdx]
    if (desc) {
      const fullName = formatDescriptor(desc, false)
      classes.push(fullName)
      classDefIndex.set(fullName, i)
    }
  }

  return {
    name,
    bytes,
    view,
    strings,
    typeIdsSize,
    typeIdsOff,
    protoIdsSize,
    protoIdsOff,
    fieldIdsSize,
    fieldIdsOff,
    methodIdsSize,
    methodIdsOff,
    classDefsSize,
    classDefsOff,
    classes,
    classDefIndex,
  }
}

export function extractAllDexPools(archive: ZipArchive): DexParsedPool[] {
  const dexEntries = archive.entries
    .filter((e) => !e.isDir && /^classes\d*\.dex$/i.test(e.name))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))

  const pools: DexParsedPool[] = []
  for (const e of dexEntries) {
    try {
      const bytes = archive.extract(e)
      const parsed = parseDexPool(e.name, bytes)
      if (parsed) pools.push(parsed)
    } catch {
      // skip unreadable dex
    }
  }
  return pools
}

export function buildPackageSummary(pools: DexParsedPool[]): { pkg: string; count: number; classes: string[] }[] {
  const map = new Map<string, string[]>()
  for (const p of pools) {
    for (const cls of p.classes) {
      const lastDot = cls.lastIndexOf('.')
      const pkg = lastDot > 0 ? cls.slice(0, lastDot) : '(default)'
      let arr = map.get(pkg)
      if (!arr) {
        arr = []
        map.set(pkg, arr)
      }
      arr.push(lastDot > 0 ? cls.slice(lastDot + 1) : cls)
    }
  }

  return [...map.entries()]
    .map(([pkg, classes]) => ({ pkg, count: classes.length, classes: classes.sort() }))
    .sort((a, b) => b.count - a.count || a.pkg.localeCompare(b.pkg))
}

export function searchDexStrings(
  pools: DexParsedPool[],
  query: string,
  mode: 'text' | 'urls' = 'text',
  limit = 200,
): { dex: string; value: string }[] {
  const out: { dex: string; value: string }[] = []
  const seen = new Set<string>()
  const q = query.trim().toLowerCase()
  const urlRe = /^(?:https?|wss?):\/\/[^\s"'<>]{4,}/i

  for (const pool of pools) {
    for (const s of pool.strings) {
      if (!s || s.length < 3 || s.length > 500) continue
      if (mode === 'urls') {
        if (!urlRe.test(s)) continue
        if (q && !s.toLowerCase().includes(q)) continue
      } else {
        if (!q || !s.toLowerCase().includes(q)) continue
      }
      if (seen.has(s)) continue
      seen.add(s)
      out.push({ dex: pool.name, value: s })
      if (out.length >= limit) return out
    }
  }
  return out
}
