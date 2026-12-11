import { Inflate, Unzlib } from 'fflate'
import { unbase64, text, concat } from './bytes'

const MAX_BYTES = 2 * 1024 * 1024

function inflateBounded(bytes: Uint8Array, zlib: boolean) {
  const chunks: Uint8Array[] = []
  let size = 0
  const ondata = (chunk: Uint8Array) => {
    size += chunk.length
    if (size > MAX_BYTES) throw new Error('解压后的 XML 超过 2 MB 限制')
    chunks.push(chunk)
  }
  const stream = zlib ? new Unzlib(ondata) : new Inflate(ondata)
  for (let offset = 0; offset < bytes.length; offset += 1024) stream.push(bytes.subarray(offset, offset + 1024), offset + 1024 >= bytes.length)
  return concat(...chunks)
}
function tryDecodeUriComponent(value: string, label: string): string {
  try { return decodeURIComponent(value) }
  catch { throw new Error(`${label} 包含无效的 URL 百分号编码`) }
}
function inflateWithFallback(bytes: Uint8Array): { data: Uint8Array; zlib: boolean } {
  const looksZlib = bytes.length >= 2 && (bytes[0]! & 15) === 8 && ((bytes[0]! << 8) + bytes[1]!) % 31 === 0
  try {
    return { data: inflateBounded(bytes, looksZlib), zlib: looksZlib }
  } catch (primary) {
    if (primary instanceof Error && primary.message.includes('2 MB')) throw primary
    try {
      return { data: inflateBounded(bytes, !looksZlib), zlib: !looksZlib }
    } catch (secondary) {
      if (secondary instanceof Error && secondary.message.includes('2 MB')) throw secondary
      throw new Error('无法解码：请检查 Base64 / Deflate 报文是否完整')
    }
  }
}
/** Accept copied bindings without treating a literal Base64 '+' as form whitespace. */
export function decodeSamlPayload(input: string): { xml: string; encoding: string; relayState: string } {
  let value = input.trim(), relayState = ''
  if (!value) throw new Error('请输入 SAML 报文')
  if (value.length > MAX_BYTES * 2) throw new Error('输入超过大小限制')
  if (!value.replace(/^\uFEFF/, '').startsWith('<')) {
    const query = value.includes('?') ? value.slice(value.indexOf('?') + 1).split('#')[0]! : value.replace(/^\?/, '')
    const fields = query.split('&').filter((part) => /^(SAMLRequest|SAMLResponse)=/.test(part))
    if (fields.length > 1) throw new Error('请每次仅输入一份 SAMLRequest / SAMLResponse')
    if (fields.length) {
      value = fields[0]!.slice(fields[0]!.indexOf('=') + 1)
      const relay = query.split('&').find((part) => part.startsWith('RelayState='))
      if (relay) relayState = tryDecodeUriComponent(relay.slice(11).replace(/\+/g, ' '), 'RelayState')
    }
    if (value.includes('%')) value = tryDecodeUriComponent(value, 'SAML 参数')
  }
  let encoding = '原始 XML', xml = value.replace(/^\uFEFF/, '')
  if (!xml.trimStart().startsWith('<')) {
    const bytes = unbase64(value)
    let isPlainXml = false
    try {
      const decoded = text.decode(bytes).replace(/^\uFEFF/, '')
      if (decoded.trimStart().startsWith('<')) { xml = decoded; encoding = 'Base64 · HTTP-POST'; isPlainXml = true }
    } catch { /* Not UTF-8 XML; proceed to compressed SAML bindings. */ }
    if (!isPlainXml) {
      const { data, zlib } = inflateWithFallback(bytes)
      try { xml = text.decode(data).replace(/^\uFEFF/, '') }
      catch { throw new Error('解压后的报文不是合法 UTF-8 文本') }
      encoding = zlib ? 'Base64 + zlib' : 'Base64 + Deflate · HTTP-Redirect'
    }
  }
  if (new TextEncoder().encode(xml).length > MAX_BYTES) throw new Error('XML 超过 2 MB 限制')
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('不接受含 DOCTYPE / ENTITY 的 XML')
  return { xml, encoding, relayState }
}

export interface SamlAttribute { name: string; values: string[] }

export function inspectSamlXml(xml: string): { formatted: string; fields: [string, string][]; attributes: SamlAttribute[] } {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('不接受含 DOCTYPE / ENTITY 的 XML')
  const document = new DOMParser().parseFromString(xml, 'application/xml')
  if (document.getElementsByTagName('parsererror').length || document.documentElement.localName === 'parsererror') throw new Error('解码结果不是合法 XML')
  const root = document.documentElement
  if (!['urn:oasis:names:tc:SAML:2.0:protocol', 'urn:oasis:names:tc:SAML:2.0:assertion'].includes(root.namespaceURI ?? '')) throw new Error('根节点不属于 SAML 2.0 命名空间')
  const first = (name: string) => document.getElementsByTagNameNS('*', name)[0]
  const issuers = [...document.getElementsByTagNameNS('*', 'Issuer')].map((el) => el.textContent?.trim()).filter((v): v is string => !!v)
  const uniqueIssuers = [...new Set(issuers)]
  const hasSignature = document.getElementsByTagNameNS('*', 'Signature').length > 0
  const hasEncrypted = document.getElementsByTagNameNS('*', 'EncryptedAssertion').length > 0 || document.getElementsByTagNameNS('*', 'EncryptedData').length > 0
  const securitySummary = [hasSignature ? '包含 XML Signature' : '无 XML Signature', ...(hasEncrypted ? ['含加密节点'] : [])].join(' · ')
  const fields = [
    ['报文类型', root.localName],
    ['ID', root.getAttribute('ID')],
    ['签发时间', root.getAttribute('IssueInstant')],
    ['目标地址', root.getAttribute('Destination')],
    ['Issuer', uniqueIssuers.join(' → ')],
    ['NameID', first('NameID')?.textContent?.trim()],
    ['SessionIndex', first('AuthnStatement')?.getAttribute('SessionIndex')],
    ['Status', first('StatusCode')?.getAttribute('Value')],
    ['Audience', first('Audience')?.textContent?.trim()],
    ['NotBefore', first('Conditions')?.getAttribute('NotBefore')],
    ['NotOnOrAfter', first('Conditions')?.getAttribute('NotOnOrAfter')],
    ['安全标记', securitySummary],
  ].filter((field): field is [string, string] => !!field[1])

  const attributes: SamlAttribute[] = [...document.getElementsByTagNameNS('*', 'Attribute')].map((attr) => {
    const name = attr.getAttribute('FriendlyName') || attr.getAttribute('Name') || '未命名属性'
    const values = [...attr.getElementsByTagNameNS('*', 'AttributeValue')].map((v) => v.textContent?.trim() ?? '')
    return { name, values }
  })

  let count = 0
  function indent(node: Element, depth: number) {
    if (++count > 20000 || depth > 100) throw new Error('XML 节点数或嵌套层级过多')
    const children = [...node.children]
    if (!children.length) return
    for (const child of children) indent(child, depth + 1)
    if ([...node.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim())) return
    for (const childNode of [...node.childNodes]) {
      if (childNode.nodeType === 3 && !childNode.textContent?.trim()) node.removeChild(childNode)
    }
    for (const child of children) node.insertBefore(document.createTextNode(`\n${'  '.repeat(depth + 1)}`), child)
    node.appendChild(document.createTextNode(`\n${'  '.repeat(depth)}`))
  }
  const copy = root.cloneNode(true) as Element
  indent(copy, 0)
  return { formatted: new XMLSerializer().serializeToString(copy), fields, attributes }
}
export const SAML_SAMPLE = '<samlp:AuthnRequest xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion" ID="_devbox_test" Version="2.0" IssueInstant="2026-01-01T00:00:00Z" Destination="https://idp.example.com/sso"><saml:Issuer>https://sp.example.com</saml:Issuer></samlp:AuthnRequest>'
export const SAML_RESPONSE_SAMPLE = '<samlp:Response xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion" ID="_resp_01" Version="2.0" IssueInstant="2026-01-01T00:00:05Z" Destination="https://sp.example.com/acs"><saml:Issuer>https://idp.example.com</saml:Issuer><samlp:Status><samlp:StatusCode Value="urn:oasis:names:tc:SAML:2.0:status:Success"/></samlp:Status><saml:Assertion ID="_assert_01" Version="2.0" IssueInstant="2026-01-01T00:00:05Z"><saml:Issuer>https://idp.example.com</saml:Issuer><saml:Subject><saml:NameID Format="urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress">alice@example.com</saml:NameID></saml:Subject><saml:Conditions NotBefore="2026-01-01T00:00:00Z" NotOnOrAfter="2026-01-01T00:05:00Z"><saml:AudienceRestriction><saml:Audience>https://sp.example.com</saml:Audience></saml:AudienceRestriction></saml:Conditions><saml:AuthnStatement AuthnInstant="2026-01-01T00:00:05Z" SessionIndex="_sess_123"/><saml:AttributeStatement><saml:Attribute Name="email"><saml:AttributeValue>alice@example.com</saml:AttributeValue></saml:Attribute><saml:Attribute Name="roles"><saml:AttributeValue>developer</saml:AttributeValue><saml:AttributeValue>admin</saml:AttributeValue></saml:Attribute></saml:AttributeStatement></saml:Assertion></samlp:Response>'
