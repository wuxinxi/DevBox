export type Prim = 'string' | 'int' | 'float' | 'boolean' | 'null' | 'unknown'
export type Node = ObjNode | ArrNode | UnionNode | PrimNode
export interface ObjNode { kind: 'object'; name: string; fields: Field[] }
export interface ArrNode { kind: 'array'; item: Node }
export interface UnionNode { kind: 'union'; options: Node[] }
export interface PrimNode { kind: 'primitive'; prim: Prim }
export interface Field { key: string; type: Node; optional: boolean }
export interface Model { root: Node; objects: ObjNode[] }

export interface GenOptions {
  tsStyle: 'interface' | 'type'
  tsReadonly: boolean
  javaLombok: boolean
  pyStyle: 'dataclass' | 'typeddict'
  pySnake: boolean
}

export const LANGUAGES = [
  { id: 'ts', label: 'TypeScript', ext: 'ts' },
  { id: 'java', label: 'Java', ext: 'java' },
  { id: 'go', label: 'Go', ext: 'go' },
  { id: 'python', label: 'Python', ext: 'py' },
  { id: 'csharp', label: 'C#', ext: 'cs' },
  { id: 'rust', label: 'Rust', ext: 'rs' },
  { id: 'kotlin', label: 'Kotlin', ext: 'kt' },
  { id: 'swift', label: 'Swift', ext: 'swift' },
] as const
export type LangId = (typeof LANGUAGES)[number]['id']

const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1)
export function pascal(s: string): string {
  const parts = s
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map(cap)
  return parts.join('') || 'Item'
}
export function camel(s: string): string {
  const p = pascal(s)
  return p.charAt(0).toLowerCase() + p.slice(1)
}
export function snake(s: string): string {
  return s
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase() || 'item'
}

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v)

export function inferModel(root: unknown, rootName: string, optionalAll: boolean): Model {
  const objects: ObjNode[] = []
  const used = new Set<string>()
  const uniqueName = (base: string) => {
    const name = pascal(base)
    let n = name
    let i = 2
    while (used.has(n)) n = name + i++
    used.add(n)
    return n
  }

  function inferObject(obj: Record<string, unknown>, hint: string, required: Set<string> | null): ObjNode {
    const node: ObjNode = { kind: 'object', name: uniqueName(hint), fields: [] }
    objects.push(node)
    node.fields = Object.keys(obj).map((k) => ({
      key: k,
      type: infer(obj[k], k),
      optional: optionalAll || (required ? !required.has(k) : false),
    }))
    return node
  }

  function infer(value: unknown, hint: string): Node {
    if (value === null) return { kind: 'primitive', prim: 'null' }
    if (Array.isArray(value)) {
      if (!value.length) return { kind: 'array', item: { kind: 'primitive', prim: 'unknown' } }
      const objs = value.filter(isPlainObject)
      if (objs.length === value.length) {
        const allKeys = new Set<string>()
        objs.forEach((o) => Object.keys(o).forEach((k) => allKeys.add(k)))
        const required = new Set([...allKeys].filter((k) => objs.every((o) => k in o)))
        const merged: Record<string, unknown> = {}
        for (const k of allKeys) {
          const present = objs.filter((o) => k in o)
          const sample = present.find((o) => o[k] !== null) ?? present[0]
          merged[k] = sample[k]
        }
        return { kind: 'array', item: inferObject(merged, hint, required) }
      }
      const options: Node[] = []
      for (const v of value) {
        const t = infer(v, hint)
        if (!options.some((o) => JSON.stringify(o) === JSON.stringify(t))) options.push(t)
      }
      return { kind: 'array', item: options.length === 1 ? options[0] : { kind: 'union', options } }
    }
    if (isPlainObject(value)) return inferObject(value, hint, null)
    if (typeof value === 'string') return { kind: 'primitive', prim: 'string' }
    if (typeof value === 'number') return { kind: 'primitive', prim: Number.isInteger(value) ? 'int' : 'float' }
    if (typeof value === 'boolean') return { kind: 'primitive', prim: 'boolean' }
    return { kind: 'primitive', prim: 'unknown' }
  }

  const rootNode = infer(root, rootName || 'Root')
  const ordered: ObjNode[] = []
  if (rootNode.kind === 'object') ordered.push(rootNode)
  for (const o of objects) if (o !== rootNode) ordered.push(o)
  return { root: rootNode, objects: ordered }
}

const PRIM_TS: Record<Prim, string> = {
  string: 'string', int: 'number', float: 'number', boolean: 'boolean', null: 'null', unknown: 'unknown',
}

function tsType(n: Node): string {
  switch (n.kind) {
    case 'primitive': return PRIM_TS[n.prim]
    case 'object': return n.name
    case 'array': {
      const t = tsType(n.item)
      return n.item.kind === 'union' ? `(${t})[]` : `${t}[]`
    }
    case 'union': return n.options.map(tsType).join(' | ')
  }
}

function emitTs(m: Model, o: GenOptions): string {
  return m.objects
    .map((obj) => {
      const lines = obj.fields.map((f) => {
        const key = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(f.key) ? f.key : JSON.stringify(f.key)
        const ro = o.tsReadonly ? 'readonly ' : ''
        return `  ${ro}${key}${f.optional ? '?' : ''}: ${tsType(f.type)};`
      })
      return o.tsStyle === 'interface'
        ? `interface ${obj.name} {\n${lines.join('\n')}\n}`
        : `type ${obj.name} = {\n${lines.join('\n')}\n};`
    })
    .join('\n\n')
}

function javaType(n: Node): string {
  switch (n.kind) {
    case 'primitive':
      return { string: 'String', int: 'Integer', float: 'Double', boolean: 'Boolean', null: 'Object', unknown: 'Object' }[n.prim]
    case 'object': return n.name
    case 'array': return `List<${javaType(n.item)}>`
    case 'union': return 'Object'
  }
}

function emitJava(m: Model, o: GenOptions): string {
  const usesList = JSON.stringify(m).includes('"array"')
  const usesRename = m.objects.some((ob) => ob.fields.some((f) => camel(f.key) !== f.key))
  const imports: string[] = []
  if (usesList) imports.push('import java.util.List;')
  if (o.javaLombok) imports.push('import lombok.Data;')
  if (usesRename) imports.push('import com.fasterxml.jackson.annotation.JsonProperty;')
  const blocks = m.objects.map((obj, i) => {
    const fields: string[] = []
    const methods: string[] = []
    for (const f of obj.fields) {
      const name = camel(f.key)
      const t = javaType(f.type)
      if (camel(f.key) !== f.key) fields.push(`    @JsonProperty("${f.key}")`)
      fields.push(`    private ${t} ${name};`)
      if (!o.javaLombok) {
        methods.push(`    public ${t} get${cap(name)}() {\n        return this.${name};\n    }`)
        methods.push(`    public void set${cap(name)}(${t} ${name}) {\n        this.${name} = ${name};\n    }`)
      }
    }
    const anno = o.javaLombok ? '@Data\n' : ''
    const vis = i === 0 ? 'public ' : ''
    const body = [...fields, ...(methods.length ? [''] : []), ...methods].join('\n')
    return `${anno}${vis}class ${obj.name} {\n${body}\n}`
  })
  return [...imports, ...(imports.length ? [''] : []), ...blocks].join('\n')
}

function goType(n: Node): string {
  switch (n.kind) {
    case 'primitive':
      return { string: 'string', int: 'int64', float: 'float64', boolean: 'bool', null: 'interface{}', unknown: 'interface{}' }[n.prim]
    case 'object': return n.name
    case 'array': return `[]${goType(n.item)}`
    case 'union': return 'interface{}'
  }
}

function emitGo(m: Model): string {
  return m.objects
    .map((obj) => {
      const lines = obj.fields.map((f) => {
        let t = goType(f.type)
        if (f.optional) t = '*' + t
        const tag = f.optional ? `json:"${f.key},omitempty"` : `json:"${f.key}"`
        return `\t${pascal(f.key)} ${t} \`${tag}\``
      })
      return `type ${obj.name} struct {\n${lines.join('\n')}\n}`
    })
    .join('\n\n')
}

function pyType(n: Node, optional: boolean): string {
  let t: string
  switch (n.kind) {
    case 'primitive':
      t = { string: 'str', int: 'int', float: 'float', boolean: 'bool', null: 'None', unknown: 'Any' }[n.prim]
      break
    case 'object': t = n.name; break
    case 'array': t = `List[${pyType(n.item, false)}]`; break
    case 'union': t = `Union[${n.options.map((x) => pyType(x, false)).join(', ')}]`; break
  }
  return optional ? `Optional[${t}]` : t
}

function emitPython(m: Model, o: GenOptions): string {
  const head = ['from __future__ import annotations', '']
  if (o.pyStyle === 'dataclass') head.push('from dataclasses import dataclass')
  const typing = ['List', 'Optional', 'Any', 'Union']
  if (o.pyStyle === 'typeddict') typing.push('TypedDict', 'NotRequired')
  head.push(`from typing import ${typing.join(', ')}`, '')
  const blocks = m.objects.map((obj) => {
    if (o.pyStyle === 'typeddict') {
      const lines = obj.fields.map((f) => {
        const t = pyType(f.type, false)
        return `    ${JSON.stringify(f.key)}: ${f.optional ? `NotRequired[${t}]` : t}`
      })
      return `class ${obj.name}(TypedDict):\n${lines.join('\n')}`
    }
    const lines = obj.fields.map((f) => {
      const name = o.pySnake ? snake(f.key) : f.key
      const safe = /^[A-Za-z_][A-Za-z0-9_]*$/.test(name) ? name : JSON.stringify(name)
      const comment = o.pySnake && snake(f.key) !== f.key ? `  # json: ${f.key}` : ''
      return `    ${safe}: ${pyType(f.type, f.optional)}${comment}`
    })
    return `@dataclass\nclass ${obj.name}:\n${lines.join('\n')}`
  })
  return [...head, ...blocks].join('\n')
}

function csType(n: Node): string {
  switch (n.kind) {
    case 'primitive':
      return { string: 'string', int: 'int', float: 'double', boolean: 'bool', null: 'object', unknown: 'object' }[n.prim]
    case 'object': return n.name
    case 'array': return `List<${csType(n.item)}>`
    case 'union': return 'object'
  }
}

function emitCsharp(m: Model): string {
  const usesList = JSON.stringify(m).includes('"array"')
  const usesRename = m.objects.some((ob) => ob.fields.some((f) => pascal(f.key) !== f.key))
  const imports = ['using System;']
  if (usesList) imports.push('using System.Collections.Generic;')
  if (usesRename) imports.push('using System.Text.Json.Serialization;')
  const blocks = m.objects.map((obj) => {
    const lines = obj.fields.map((f) => {
      const anno = pascal(f.key) !== f.key ? `        [JsonPropertyName("${f.key}")]\n` : ''
      const t = csType(f.type) + (f.optional ? '?' : '')
      return `${anno}        public ${t} ${pascal(f.key)} { get; set; }`
    })
    return `    public class ${obj.name}\n    {\n${lines.join('\n')}\n    }`
  })
  return [...imports, '', 'namespace Generated', '{', ...blocks, '}'].join('\n')
}

function rustType(n: Node): string {
  switch (n.kind) {
    case 'primitive':
      return { string: 'String', int: 'i64', float: 'f64', boolean: 'bool', null: 'serde_json::Value', unknown: 'serde_json::Value' }[n.prim]
    case 'object': return n.name
    case 'array': return `Vec<${rustType(n.item)}>`
    case 'union': return 'serde_json::Value'
  }
}

function emitRust(m: Model): string {
  const blocks = m.objects.map((obj) => {
    const lines = obj.fields.map((f) => {
      const name = snake(f.key)
      const attrs: string[] = []
      if (name !== f.key) attrs.push(`#[serde(rename = "${f.key}")]`)
      let t = rustType(f.type)
      if (f.optional) {
        t = `Option<${t}>`
        attrs.push('#[serde(skip_serializing_if = "Option::is_none")]')
      }
      const attr = attrs.length ? attrs.map((a) => `    ${a}\n`).join('') : ''
      return `${attr}    pub ${name}: ${t},`
    })
    return `#[derive(Debug, Clone, Serialize, Deserialize)]\npub struct ${obj.name} {\n${lines.join('\n')}\n}`
  })
  return ['use serde::{Deserialize, Serialize};', '', ...blocks].join('\n')
}

function ktType(n: Node): string {
  switch (n.kind) {
    case 'primitive':
      return { string: 'String', int: 'Int', float: 'Double', boolean: 'Boolean', null: 'JsonElement', unknown: 'JsonElement' }[n.prim]
    case 'object': return n.name
    case 'array': return `List<${ktType(n.item)}>`
    case 'union': return 'JsonElement'
  }
}

function emitKotlin(m: Model): string {
  const usesJson = JSON.stringify(m).includes('"null"') || JSON.stringify(m).includes('"unknown"') || JSON.stringify(m).includes('"union"')
  const imports = ['import kotlinx.serialization.Serializable', 'import kotlinx.serialization.SerialName']
  if (usesJson) imports.push('import kotlinx.serialization.json.JsonElement')
  const blocks = m.objects.map((obj) => {
    const lines = obj.fields.map((f) => {
      const name = camel(f.key)
      const anno = name !== f.key ? `    @SerialName("${f.key}")\n` : ''
      const t = ktType(f.type) + (f.optional ? '?' : '')
      const def = f.optional ? ' = null' : ''
      return `${anno}    val ${name}: ${t}${def},`
    })
    return `@Serializable\ndata class ${obj.name}(\n${lines.join('\n')}\n)`
  })
  return [...imports, '', ...blocks].join('\n')
}

function swiftType(n: Node): string {
  switch (n.kind) {
    case 'primitive':
      return { string: 'String', int: 'Int', float: 'Double', boolean: 'Bool', null: 'JSONValue', unknown: 'JSONValue' }[n.prim]
    case 'object': return n.name
    case 'array': return `[${swiftType(n.item)}]`
    case 'union': return 'JSONValue'
  }
}

const SWIFT_JSON_VALUE = `enum JSONValue: Codable {
    case string(String), int(Int), double(Double), bool(Bool)
    case array([JSONValue]), object([String: JSONValue]), null

    init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if let v = try? c.decode(String.self) { self = .string(v) }
        else if let v = try? c.decode(Int.self) { self = .int(v) }
        else if let v = try? c.decode(Double.self) { self = .double(v) }
        else if let v = try? c.decode(Bool.self) { self = .bool(v) }
        else if let v = try? c.decode([JSONValue].self) { self = .array(v) }
        else if let v = try? c.decode([String: JSONValue].self) { self = .object(v) }
        else { self = .null }
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        switch self {
        case .string(let v): try c.encode(v)
        case .int(let v): try c.encode(v)
        case .double(let v): try c.encode(v)
        case .bool(let v): try c.encode(v)
        case .array(let v): try c.encode(v)
        case .object(let v): try c.encode(v)
        case .null: try c.encodeNil()
        }
    }
}`

function emitSwift(m: Model): string {
  const usesJson = JSON.stringify(m).includes('"null"') || JSON.stringify(m).includes('"unknown"') || JSON.stringify(m).includes('"union"')
  const blocks = m.objects.map((obj) => {
    const renames = obj.fields.filter((f) => camel(f.key) !== f.key)
    const lines = obj.fields.map((f) => {
      const t = swiftType(f.type) + (f.optional ? '?' : '')
      return `    let ${camel(f.key)}: ${t}`
    })
    let keys = ''
    if (renames.length) {
      const cases = obj.fields.map((f) => `        case ${camel(f.key)}${camel(f.key) !== f.key ? ` = "${f.key}"` : ''}`)
      keys = `\n\n    enum CodingKeys: String, CodingKey {\n${cases.join('\n')}\n    }`
    }
    return `struct ${obj.name}: Codable {\n${lines.join('\n')}${keys}\n}`
  })
  return [...blocks, ...(usesJson ? ['', SWIFT_JSON_VALUE] : [])].join('\n')
}

export function generate(m: Model, lang: LangId, o: GenOptions): string {
  switch (lang) {
    case 'ts': return emitTs(m, o)
    case 'java': return emitJava(m, o)
    case 'go': return emitGo(m)
    case 'python': return emitPython(m, o)
    case 'csharp': return emitCsharp(m)
    case 'rust': return emitRust(m)
    case 'kotlin': return emitKotlin(m)
    case 'swift': return emitSwift(m)
  }
}