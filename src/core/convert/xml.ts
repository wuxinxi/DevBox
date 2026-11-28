export interface XmlNode {
  name: string
  attrs: [string, string][]
  children: XmlNode[]
  texts: string[]
}

export interface JsonToXmlOptions {
  rootName: string
  itemName: string
  attrPrefix: string
  decl: boolean
}

export interface XmlToJsonOptions {
  attrPrefix: string
}

const TEXT_KEY = '#text'

function safeName(key: string): string {
  let n = key.replace(/[^A-Za-z0-9._:-]/g, '_')
  if (!n || !/^[A-Za-z_:]/.test(n)) n = '_' + n
  return n
}

function escText(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function escAttr(s: string): string {
  return escText(s).replace(/"/g, '&quot;')
}

function isPlain(v: unknown): v is string | number | boolean | null {
  return v === null || v === undefined || typeof v !== 'object'
}

function splitAttrs(value: Record<string, unknown>, prefix: string): { attrStr: string; rest: [string, unknown][] } {
  const attrs: string[] = []
  const rest: [string, unknown][] = []
  for (const [k, v] of Object.entries(value)) {
    if (k.startsWith(prefix) && k.length > prefix.length && isPlain(v)) {
      attrs.push(`${safeName(k.slice(prefix.length))}="${escAttr(String(v))}"`)
    } else {
      rest.push([k, v])
    }
  }
  return { attrStr: attrs.length ? ' ' + attrs.join(' ') : '', rest }
}

function emitNode(name: string, value: unknown, indent: number, prefix: string, out: string[]) {
  const pad = '  '.repeat(indent)
  if (Array.isArray(value)) {
    for (const item of value) emitNode(name, item, indent, prefix, out)
    return
  }
  if (isPlain(value)) {
    if (value === null || value === undefined || value === '') {
      out.push(`${pad}<${name}/>`)
    } else {
      out.push(`${pad}<${name}>${escText(String(value))}</${name}>`)
    }
    return
  }
  const { attrStr, rest } = splitAttrs(value as Record<string, unknown>, prefix)
  if (!rest.length) {
    out.push(`${pad}<${name}${attrStr}/>`)
    return
  }
  const textEntry = rest.find(([k]) => k === TEXT_KEY)
  const children = rest.filter(([k]) => k !== TEXT_KEY)
  if (!children.length) {
    out.push(`${pad}<${name}${attrStr}>${escText(String(textEntry![1]))}</${name}>`)
    return
  }
  out.push(`${pad}<${name}${attrStr}>`)
  if (textEntry) out.push(`${'  '.repeat(indent + 1)}${escText(String(textEntry[1]))}`)
  for (const [k, v] of children) emitNode(safeName(k), v, indent + 1, prefix, out)
  out.push(`${pad}</${name}>`)
}

export function jsonToXml(data: unknown, opts: JsonToXmlOptions): string {
  const out: string[] = []
  const prefix = opts.attrPrefix || '@'
  if (opts.decl) out.push('<?xml version="1.0" encoding="UTF-8"?>')
  const root = safeName(opts.rootName || 'root')
  if (Array.isArray(data)) {
    out.push(`<${root}>`)
    for (const item of data) emitNode(safeName(opts.itemName || 'item'), item, 1, prefix, out)
    out.push(`</${root}>`)
  } else {
    emitNode(root, data, 0, prefix, out)
  }
  return out.join('\n')
}

export function decodeEntities(s: string): string {
  return s
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
}

export function parseXml(src: string): XmlNode {
  let i = 0
  const line = () => src.slice(0, i).split('\n').length
  function fail(msg: string): never {
    throw new Error(`第 ${line()} 行附近：${msg}`)
  }
  function skipWs() {
    while (i < src.length && /\s/.test(src[i])) i++
  }
  function skipMisc() {
    for (;;) {
      skipWs()
      if (src.startsWith('<?', i)) {
        const e = src.indexOf('?>', i)
        if (e < 0) fail('未闭合的处理指令')
        i = e + 2
      } else if (src.startsWith('<!--', i)) {
        const e = src.indexOf('-->', i)
        if (e < 0) fail('未闭合的注释')
        i = e + 3
      } else if (src.startsWith('<!', i)) {
        const gt0 = src.indexOf('>', i)
        const bracket = src.indexOf('[', i)
        if (bracket >= 0 && (gt0 < 0 || bracket < gt0)) {
          const close = src.indexOf(']', bracket)
          const gt = close < 0 ? -1 : src.indexOf('>', close)
          if (gt < 0) fail('未闭合的 DOCTYPE')
          i = gt + 1
        } else {
          if (gt0 < 0) fail('未闭合的 DOCTYPE')
          i = gt0 + 1
        }
      } else {
        break
      }
    }
  }
  function parseTag(): { name: string; attrs: [string, string][]; selfClose: boolean } {
    i++
    const m = /^[^\s/>]+/.exec(src.slice(i))
    if (!m) fail('无效的标签名')
    const name = m[0]
    i += name.length
    const attrs: [string, string][] = []
    for (;;) {
      skipWs()
      if (src[i] === '>') {
        i++
        return { name, attrs, selfClose: false }
      }
      if (src[i] === '/' && src[i + 1] === '>') {
        i += 2
        return { name, attrs, selfClose: true }
      }
      const am = /^[^\s=/>]+/.exec(src.slice(i))
      if (!am) fail(`标签 <${name}> 的属性列表无法解析`)
      const attrName = am[0]
      i += attrName.length
      skipWs()
      if (src[i] !== '=') fail(`属性 ${attrName} 缺少 =`)
      i++
      skipWs()
      const q = src[i]
      if (q !== '"' && q !== "'") fail(`属性 ${attrName} 的值需要引号`)
      const end = src.indexOf(q, i + 1)
      if (end < 0) fail('属性值未闭合')
      attrs.push([attrName, decodeEntities(src.slice(i + 1, end))])
      i = end + 1
    }
  }
  function parseChildren(stopName: string): { children: XmlNode[]; texts: string[] } {
    const children: XmlNode[] = []
    const texts: string[] = []
    let buf = ''
    const flush = () => {
      if (buf) {
        texts.push(decodeEntities(buf))
        buf = ''
      }
    }
    while (i < src.length) {
      if (src.startsWith('<![CDATA[', i)) {
        const e = src.indexOf(']]>', i)
        if (e < 0) fail('未闭合的 CDATA')
        flush()
        texts.push(src.slice(i + 9, e))
        i = e + 3
      } else if (src.startsWith('<!--', i)) {
        const e = src.indexOf('-->', i)
        if (e < 0) fail('未闭合的注释')
        i = e + 3
      } else if (src.startsWith('<?', i)) {
        const e = src.indexOf('?>', i)
        if (e < 0) fail('未闭合的处理指令')
        i = e + 2
      } else if (src[i] === '<') {
        if (src[i + 1] === '/') {
          i += 2
          const e = src.indexOf('>', i)
          if (e < 0) fail('未闭合的结束标签')
          const closeName = src.slice(i, e).trim()
          if (closeName !== stopName) fail(`</${closeName}> 与 <${stopName}> 不匹配`)
          i = e + 1
          flush()
          return { children, texts }
        }
        flush()
        children.push(parseElement())
      } else {
        buf += src[i]
        i++
      }
    }
    fail(`缺少 </${stopName}> 结束标签`)
  }
  function parseElement(): XmlNode {
    const { name, attrs, selfClose } = parseTag()
    if (selfClose) return { name, attrs, children: [], texts: [] }
    const { children, texts } = parseChildren(name)
    return { name, attrs, children, texts }
  }
  skipMisc()
  const root = parseElement()
  skipMisc()
  if (i < src.length) fail('只允许一个根元素')
  return root
}

function nodeContent(node: XmlNode, opts: XmlToJsonOptions): unknown {
  const prefix = opts.attrPrefix || '@'
  const hasChildren = node.children.length > 0
  const text = node.texts.filter((t) => !hasChildren || t.trim() !== '').join('').trim()
  const obj: Record<string, unknown> = {}
  for (const [k, v] of node.attrs) obj[prefix + k] = v
  const groups = new Map<string, unknown[]>()
  for (const child of node.children) {
    const converted = nodeContent(child, opts)
    const arr = groups.get(child.name)
    if (arr) arr.push(converted)
    else groups.set(child.name, [converted])
  }
  if (!hasChildren && !Object.keys(obj).length) return text
  if (text) obj[TEXT_KEY] = text
  for (const [name, items] of groups) obj[name] = items.length === 1 ? items[0] : items
  return obj
}

export function xmlToJson(src: string, opts: XmlToJsonOptions): unknown {
  const root = parseXml(src)
  return { [root.name]: nodeContent(root, opts) }
}
