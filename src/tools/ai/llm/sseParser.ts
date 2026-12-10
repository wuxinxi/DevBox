import { PROTOCOL_LABELS } from './schemas'
import type {
  FrameKind,
  LlmProtocol,
  ParsedLlmResult,
  ParsedToolCall,
  ParsedUsage,
} from './types'

type AnyRec = Record<string, unknown>

function asObj(v: unknown): AnyRec | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as AnyRec) : null
}

function asArr(v: unknown): unknown[] {
  return Array.isArray(v) ? v : []
}

function asStr(v: unknown): string {
  return typeof v === 'string' ? v : ''
}

function asNum(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined
}

function tryParseJson(raw: string): unknown {
  try {
    return JSON.parse(raw)
  } catch {
    return undefined
  }
}

function detectProtocolFromPayload(obj: AnyRec, eventName = ''): LlmProtocol | null {
  const ev = eventName.toLowerCase()
  const type = asStr(obj.type).toLowerCase()
  const objectField = asStr(obj.object).toLowerCase()

  if (
    ev.startsWith('response.') ||
    type.startsWith('response.') ||
    objectField === 'response' ||
    Array.isArray(obj.output)
  ) {
    return 'openai-responses'
  }

  if (
    ev === 'message_start' ||
    ev === 'content_block_start' ||
    ev === 'content_block_delta' ||
    ev === 'content_block_stop' ||
    ev === 'message_delta' ||
    ev === 'message_stop' ||
    type === 'message' ||
    type === 'message_start' ||
    type === 'content_block_delta' ||
    typeof obj.stop_reason === 'string' ||
    (Array.isArray(obj.content) && !Array.isArray(obj.choices))
  ) {
    return 'anthropic'
  }

  if (
    objectField.startsWith('chat.completion') ||
    Array.isArray(obj.choices)
  ) {
    return 'openai-chat'
  }

  return null
}

function mergeUsage(target: ParsedUsage, u: AnyRec | null) {
  if (!u) return
  const inp = asNum(u.input_tokens) ?? asNum(u.prompt_tokens)
  const out = asNum(u.output_tokens) ?? asNum(u.completion_tokens)
  const tot = asNum(u.total_tokens)
  if (inp !== undefined) target.inputTokens = inp
  if (out !== undefined) target.outputTokens = out
  if (tot !== undefined) target.totalTokens = tot

  const promptDetails = asObj(u.prompt_tokens_details) ?? asObj(u.input_tokens_details)
  const cached = asNum(promptDetails?.cached_tokens) ?? asNum(u.cache_read_input_tokens)
  if (cached !== undefined) target.cacheReadTokens = cached

  const cacheWrite = asNum(u.cache_creation_input_tokens)
  if (cacheWrite !== undefined) target.cacheWriteTokens = cacheWrite

  const compDetails = asObj(u.completion_tokens_details) ?? asObj(u.output_tokens_details)
  const reasoning = asNum(compDetails?.reasoning_tokens)
  if (reasoning !== undefined) target.reasoningTokens = reasoning

  if (target.totalTokens === undefined && target.inputTokens !== undefined && target.outputTokens !== undefined) {
    target.totalTokens = target.inputTokens + target.outputTokens
  }
}

interface RawSseEvent {
  event: string
  data: string
}

/**
 * Splits raw SSE text into structured { event, data } frames.
 */
export function splitSseText(raw: string): RawSseEvent[] {
  const lines = raw.replace(/\r\n/g, '\n').split('\n')
  const events: RawSseEvent[] = []
  let curEvent = ''
  let dataLines: string[] = []

  const flush = () => {
    if (dataLines.length === 0 && !curEvent) return
    const data = dataLines.join('\n').trim()
    if (data) {
      events.push({ event: curEvent || 'message', data })
    }
    curEvent = ''
    dataLines = []
  }

  for (const line of lines) {
    if (line.trim() === '') {
      flush()
      continue
    }
    if (line.startsWith(':')) continue
    if (line.startsWith('event:')) {
      curEvent = line.slice(6).trim()
    } else if (line.startsWith('data:')) {
      dataLines.push(line.slice(5).trimStart())
    }
  }
  flush()
  return events
}

function finalizeToolCalls(map: Map<string, ParsedToolCall>): ParsedToolCall[] {
  return [...map.values()].map((tc) => ({
    ...tc,
    argumentsParsed: tc.argumentsRaw ? tryParseJson(tc.argumentsRaw) : tc.argumentsParsed,
  }))
}

/**
 * Parses either a non-streaming JSON response OR a raw SSE stream from
 * OpenAI Chat Completions, OpenAI Responses API, or Anthropic Messages API.
 */
export function parseLlmPayload(rawInput: string, hintProtocol?: LlmProtocol): ParsedLlmResult {
  const trimmed = rawInput.trim()
  const base: ParsedLlmResult = {
    protocol: hintProtocol ?? 'unknown',
    protocolLabel: hintProtocol ? PROTOCOL_LABELS[hintProtocol] : '未识别',
    isStreaming: false,
    responseId: '',
    model: '',
    finishReason: '',
    thinking: '',
    content: '',
    toolCalls: [],
    usage: {},
    frames: [],
  }
  if (!trimmed) return base

  // 1) Try non-streaming JSON first
  if (trimmed.startsWith('{')) {
    const obj = asObj(tryParseJson(trimmed))
    if (obj) {
      const detected = detectProtocolFromPayload(obj) ?? hintProtocol ?? 'unknown'
      base.protocol = detected
      base.protocolLabel = detected === 'unknown' ? '通用 JSON' : PROTOCOL_LABELS[detected]
      base.isStreaming = false

      // API Error object
      const errObj = asObj(obj.error)
      if (errObj) {
        const msg = asStr(errObj.message) || JSON.stringify(errObj)
        const errType = asStr(errObj.type) || asStr(errObj.code)
        base.errorMessage = errType ? `[${errType}] ${msg}` : msg
        base.frames.push({
          index: 0,
          event: 'error',
          kind: 'error',
          preview: base.errorMessage,
          rawJson: JSON.stringify(obj, null, 2),
        })
        return base
      }

      base.responseId = asStr(obj.id)
      base.model = asStr(obj.model)
      mergeUsage(base.usage, asObj(obj.usage))

      const toolMap = new Map<string, ParsedToolCall>()

      if (detected === 'anthropic') {
        base.finishReason = asStr(obj.stop_reason)
        for (const blockRaw of asArr(obj.content)) {
          const b = asObj(blockRaw)
          if (!b) continue
          const bt = asStr(b.type)
          if (bt === 'thinking') {
            base.thinking += asStr(b.thinking)
          } else if (bt === 'text') {
            base.content += asStr(b.text)
          } else if (bt === 'tool_use') {
            const id = asStr(b.id) || `tool_${toolMap.size}`
            const rawArgs = b.input !== undefined ? JSON.stringify(b.input, null, 2) : ''
            toolMap.set(id, {
              id,
              name: asStr(b.name),
              argumentsRaw: rawArgs,
              argumentsParsed: b.input,
            })
          }
        }
      } else if (detected === 'openai-responses') {
        base.finishReason = asStr(obj.status)
        for (const itemRaw of asArr(obj.output)) {
          const item = asObj(itemRaw)
          if (!item) continue
          const it = asStr(item.type)
          if (it === 'reasoning') {
            for (const sRaw of asArr(item.summary)) {
              const s = asObj(sRaw)
              if (s?.text) base.thinking += asStr(s.text) + '\n'
            }
          } else if (it === 'message') {
            for (const cRaw of asArr(item.content)) {
              const c = asObj(cRaw)
              if (c?.text) base.content += asStr(c.text)
            }
          } else if (it === 'function_call') {
            const id = asStr(item.call_id) || asStr(item.id) || `call_${toolMap.size}`
            toolMap.set(id, {
              id,
              name: asStr(item.name),
              argumentsRaw: asStr(item.arguments),
            })
          }
        }
      } else {
        // OpenAI Chat Completions
        const choice0 = asObj(asArr(obj.choices)[0])
        if (choice0) {
          base.finishReason = asStr(choice0.finish_reason)
          const msg = asObj(choice0.message)
          if (msg) {
            base.thinking += asStr(msg.reasoning_content) || asStr(msg.reasoning)
            base.content += asStr(msg.content)
            for (const tcRaw of asArr(msg.tool_calls)) {
              const tc = asObj(tcRaw)
              const fn = asObj(tc?.function)
              if (!tc || !fn) continue
              const id = asStr(tc.id) || `call_${toolMap.size}`
              toolMap.set(id, {
                id,
                name: asStr(fn.name),
                argumentsRaw: asStr(fn.arguments),
              })
            }
          }
        }
      }

      base.toolCalls = finalizeToolCalls(toolMap)
      base.frames.push({
        index: 0,
        event: 'json',
        kind: 'meta',
        preview: `${base.protocolLabel} · 非流式完整 JSON 响应`,
        rawJson: JSON.stringify(obj, null, 2),
      })
      return base
    }
  }

  // 2) SSE Streaming parser
  const sseEvents = splitSseText(trimmed)
  if (sseEvents.length === 0) {
    base.errorMessage = '未识别到合法的 JSON 对象或 SSE 流（每行需以 data: 或 event: 开头）'
    return base
  }

  base.isStreaming = true
  const toolMap = new Map<string, ParsedToolCall>()
  const indexToToolId = new Map<number, string>()
  let detected: LlmProtocol | null = hintProtocol ?? null

  sseEvents.forEach((ev, idx) => {
    if (ev.data === '[DONE]') {
      if (!detected) detected = 'openai-chat'
      base.frames.push({
        index: idx,
        event: ev.event,
        kind: 'done',
        preview: '[DONE] 流结束标记',
        zhNote: '结束哨兵：通知前端流已关闭（非 JSON）',
        rawJson: '[DONE]',
      })
      return
    }

    const obj = asObj(tryParseJson(ev.data))
    if (!obj) {
      base.frames.push({
        index: idx,
        event: ev.event,
        kind: 'error',
        preview: `无法解析为 JSON：${ev.data.slice(0, 60)}`,
        rawJson: ev.data,
      })
      return
    }

    const frameProto = detectProtocolFromPayload(obj, ev.event)
    if (frameProto) detected = frameProto

    const pretty = JSON.stringify(obj, null, 2)
    const errObj = asObj(obj.error)
    if (errObj || ev.event === 'error' || asStr(obj.type) === 'error') {
      const msg = asStr(errObj?.message) || asStr(obj.message) || ev.data
      base.errorMessage = msg
      base.frames.push({ index: idx, event: ev.event, kind: 'error', preview: msg, rawJson: pretty })
      return
    }

    // --- Anthropic SSE ---
    if (detected === 'anthropic') {
      const evType = asStr(obj.type) || ev.event
      let kind: FrameKind = 'meta'
      let preview = evType
      let zhNote = '协议控制帧'
      let deltaText: string | undefined
      let deltaTarget: 'thinking' | 'content' | 'tool' | undefined
      let deltaStart: number | undefined
      let deltaEnd: number | undefined

      if (evType === 'message_start') {
        const msg = asObj(obj.message)
        if (msg) {
          base.responseId = asStr(msg.id) || base.responseId
          base.model = asStr(msg.model) || base.model
          mergeUsage(base.usage, asObj(msg.usage))
          preview = `message_start · model=${base.model}`
          zhNote = `握手建连：返回模型名与输入 Token`
        }
      } else if (evType === 'content_block_start') {
        const blockIdx = asNum(obj.index) ?? 0
        const cb = asObj(obj.content_block)
        const cbType = asStr(cb?.type)
        if (cbType === 'tool_use') {
          const id = asStr(cb?.id) || `tool_${blockIdx}`
          indexToToolId.set(blockIdx, id)
          toolMap.set(id, { id, name: asStr(cb?.name), argumentsRaw: '' })
          kind = 'tool'
          preview = `tool_use start: ${asStr(cb?.name)}`
          zhNote = `开启工具块：准备调用 ${asStr(cb?.name)}`
        } else if (cbType === 'thinking') {
          kind = 'thinking'
          preview = 'thinking block start'
          zhNote = '开启思考内容块（thinking）'
        } else {
          preview = `content_block_start (${cbType || 'text'})`
          zhNote = '开启正文内容块（text）'
        }
      } else if (evType === 'content_block_delta') {
        const blockIdx = asNum(obj.index) ?? 0
        const delta = asObj(obj.delta)
        const dt = asStr(delta?.type)
        if (dt === 'text_delta') {
          const t = asStr(delta?.text)
          deltaStart = base.content.length
          base.content += t
          deltaEnd = base.content.length
          deltaText = t
          deltaTarget = 'content'
          kind = 'text'
          preview = JSON.stringify(t)
          zhNote = `追加正文：${JSON.stringify(t)}`
        } else if (dt === 'thinking_delta') {
          const th = asStr(delta?.thinking)
          deltaStart = base.thinking.length
          base.thinking += th
          deltaEnd = base.thinking.length
          deltaText = th
          deltaTarget = 'thinking'
          kind = 'thinking'
          preview = JSON.stringify(th)
          zhNote = `追加思考：${JSON.stringify(th)}`
        } else if (dt === 'input_json_delta') {
          const pj = asStr(delta?.partial_json)
          const tid = indexToToolId.get(blockIdx) ?? `tool_${blockIdx}`
          const existing = toolMap.get(tid) ?? { id: tid, name: '', argumentsRaw: '' }
          deltaStart = existing.argumentsRaw.length
          existing.argumentsRaw += pj
          deltaEnd = existing.argumentsRaw.length
          deltaText = pj
          deltaTarget = 'tool'
          toolMap.set(tid, existing)
          kind = 'tool'
          preview = `input_json_delta: ${pj}`
          zhNote = `拼接工具参数：${pj}`
        } else if (dt === 'signature_delta') {
          kind = 'meta'
          preview = 'thinking signature_delta'
          zhNote = '思考块签名校验值'
        }
      } else if (evType === 'content_block_stop') {
        zhNote = '关闭当前内容块'
      } else if (evType === 'message_delta') {
        const delta = asObj(obj.delta)
        if (delta?.stop_reason) base.finishReason = asStr(delta.stop_reason)
        mergeUsage(base.usage, asObj(obj.usage))
        kind = 'usage'
        preview = `message_delta · stop_reason=${base.finishReason || '—'}`
        zhNote = `汇总结果：结束原因 ${base.finishReason || '—'} + 输出用量`
      } else if (evType === 'message_stop') {
        kind = 'done'
        preview = 'message_stop'
        zhNote = '流式传输结束（message_stop）'
      }

      base.frames.push({
        index: idx,
        event: evType,
        kind,
        preview,
        zhNote,
        rawJson: pretty,
        deltaText,
        deltaTarget,
        deltaStart,
        deltaEnd,
      })
      return
    }

    // --- OpenAI Responses SSE ---
    if (detected === 'openai-responses') {
      const evType = asStr(obj.type) || ev.event
      let kind: FrameKind = 'meta'
      let preview = evType
      let zhNote = '协议事件帧'
      let deltaText: string | undefined
      let deltaTarget: 'thinking' | 'content' | 'tool' | undefined
      let deltaStart: number | undefined
      let deltaEnd: number | undefined

      if (evType === 'response.created' || evType === 'response.completed') {
        const resp = asObj(obj.response)
        if (resp) {
          base.responseId = asStr(resp.id) || base.responseId
          base.model = asStr(resp.model) || base.model
          if (resp.status) base.finishReason = asStr(resp.status)
          mergeUsage(base.usage, asObj(resp.usage))
        }
        kind = evType === 'response.completed' ? 'done' : 'meta'
        preview = `${evType}${base.model ? ` · ${base.model}` : ''}`
        zhNote =
          evType === 'response.completed'
            ? '响应完成：附带最终状态与 Token 用量'
            : `建连创建：分配响应 ID（${base.model || 'model'}）`
      } else if (evType === 'response.output_text.delta') {
        const d = asStr(obj.delta)
        deltaStart = base.content.length
        base.content += d
        deltaEnd = base.content.length
        deltaText = d
        deltaTarget = 'content'
        kind = 'text'
        preview = JSON.stringify(d)
        zhNote = `追加正文：${JSON.stringify(d)}`
      } else if (evType === 'response.reasoning_summary_text.delta' || evType === 'response.reasoning.delta') {
        const d = asStr(obj.delta)
        deltaStart = base.thinking.length
        base.thinking += d
        deltaEnd = base.thinking.length
        deltaText = d
        deltaTarget = 'thinking'
        kind = 'thinking'
        preview = JSON.stringify(d)
        zhNote = `追加思考摘要：${JSON.stringify(d)}`
      } else if (evType === 'response.output_item.added') {
        const item = asObj(obj.item)
        if (asStr(item?.type) === 'function_call') {
          const id = asStr(item?.call_id) || asStr(item?.id) || `fc_${idx}`
          const outIdx = asNum(obj.output_index) ?? idx
          indexToToolId.set(outIdx, id)
          toolMap.set(id, { id, name: asStr(item?.name), argumentsRaw: asStr(item?.arguments) })
          kind = 'tool'
          preview = `function_call added: ${asStr(item?.name)}`
          zhNote = `新增工具项：准备调用 ${asStr(item?.name)}`
        }
      } else if (evType === 'response.function_call_arguments.delta') {
        const d = asStr(obj.delta)
        const outIdx = asNum(obj.output_index) ?? 0
        const tid = indexToToolId.get(outIdx) ?? `fc_${outIdx}`
        const existing = toolMap.get(tid) ?? { id: tid, name: '', argumentsRaw: '' }
        deltaStart = existing.argumentsRaw.length
        existing.argumentsRaw += d
        deltaEnd = existing.argumentsRaw.length
        deltaText = d
        deltaTarget = 'tool'
        toolMap.set(tid, existing)
        kind = 'tool'
        preview = `args delta: ${d}`
        zhNote = `拼接工具参数：${d}`
      }

      base.frames.push({
        index: idx,
        event: evType,
        kind,
        preview,
        zhNote,
        rawJson: pretty,
        deltaText,
        deltaTarget,
        deltaStart,
        deltaEnd,
      })
      return
    }

    // --- OpenAI Chat Completions SSE (default) ---
    if (!detected) detected = 'openai-chat'
    base.responseId = asStr(obj.id) || base.responseId
    base.model = asStr(obj.model) || base.model
    mergeUsage(base.usage, asObj(obj.usage))

    const choice0 = asObj(asArr(obj.choices)[0])
    const delta = asObj(choice0?.delta)
    const finish = asStr(choice0?.finish_reason)
    if (finish) base.finishReason = finish

    let kind: FrameKind = 'meta'
    const previews: string[] = []
    let zhNote = ''
    let deltaText: string | undefined
    let deltaTarget: 'thinking' | 'content' | 'tool' | undefined
    let deltaStart: number | undefined
    let deltaEnd: number | undefined

    const rc = asStr(delta?.reasoning_content) || asStr(delta?.reasoning)
    if (rc) {
      deltaStart = base.thinking.length
      base.thinking += rc
      deltaEnd = base.thinking.length
      deltaText = rc
      deltaTarget = 'thinking'
      kind = 'thinking'
      previews.push(`reasoning: ${JSON.stringify(rc)}`)
      zhNote = `追加思考：${JSON.stringify(rc)}`
    }

    const txt = asStr(delta?.content)
    if (txt) {
      deltaStart = base.content.length
      base.content += txt
      deltaEnd = base.content.length
      deltaText = txt
      deltaTarget = 'content'
      kind = 'text'
      previews.push(JSON.stringify(txt))
      zhNote = `追加正文：${JSON.stringify(txt)}`
    }

    for (const tcRaw of asArr(delta?.tool_calls)) {
      const tc = asObj(tcRaw)
      if (!tc) continue
      const tIdx = asNum(tc.index) ?? 0
      const id = asStr(tc.id) || indexToToolId.get(tIdx) || `call_${tIdx}`
      indexToToolId.set(tIdx, id)
      const fn = asObj(tc.function)
      const existing = toolMap.get(id) ?? { id, name: '', argumentsRaw: '' }
      if (fn?.name) {
        existing.name += asStr(fn.name)
        zhNote = `声明工具调用：${existing.name}`
      }
      if (fn?.arguments) {
        const argChunk = asStr(fn.arguments)
        deltaStart = existing.argumentsRaw.length
        existing.argumentsRaw += argChunk
        deltaEnd = existing.argumentsRaw.length
        deltaText = argChunk
        deltaTarget = 'tool'
        zhNote = `拼接工具参数：${argChunk}`
      }
      toolMap.set(id, existing)
      kind = 'tool'
      previews.push(`tool[${tIdx}]: ${asStr(fn?.name) || asStr(fn?.arguments)}`)
    }

    if (obj.usage && previews.length === 0) {
      kind = 'usage'
      previews.push(`usage: total=${base.usage.totalTokens ?? '—'}`)
      zhNote = `Token 用量汇总（总计 ${base.usage.totalTokens ?? '—'}）`
    }
    if (finish) {
      previews.push(`finish_reason=${finish}`)
      zhNote = `结束帧：finish_reason=${finish}${obj.usage ? ' + Token 用量' : ''}`
    }
    if (!zhNote) {
      zhNote = delta?.role ? `建连首帧：声明角色为 ${asStr(delta.role)}` : '元信息增量帧'
    }

    base.frames.push({
      index: idx,
      event: ev.event,
      kind,
      preview: previews.join(' · ') || `role=${asStr(delta?.role) || 'chunk'}`,
      zhNote,
      rawJson: pretty,
      deltaText,
      deltaTarget,
      deltaStart,
      deltaEnd,
    })
  })

  base.protocol = detected ?? 'unknown'
  base.protocolLabel = detected ? PROTOCOL_LABELS[detected] : '未识别 SSE'
  base.toolCalls = finalizeToolCalls(toolMap)
  return base
}

// ---------------------------------------------------------------------------
// Bidirectional Protocol Converter: OpenAI Chat <-> Anthropic Messages
// ---------------------------------------------------------------------------

export function convertOpenAiAndAnthropic(
  rawJson: string,
  target: 'openai-chat' | 'anthropic',
): { output: string; summary: string } {
  const obj = asObj(tryParseJson(rawJson))
  if (!obj) throw new Error('协议互转仅支持合法的 JSON 请求体或响应体')

  const isResponse = Array.isArray(obj.choices) || Array.isArray(obj.content) || asStr(obj.type) === 'message'

  if (!isResponse) {
    // Request conversion
    if (target === 'anthropic') {
      const msgs = asArr(obj.messages)
      const sysParts: string[] = []
      const outMsgs: AnyRec[] = []
      for (const mRaw of msgs) {
        const m = asObj(mRaw)
        if (!m) continue
        const role = asStr(m.role)
        if (role === 'system' || role === 'developer') {
          sysParts.push(asStr(m.content))
        } else if (role === 'tool') {
          outMsgs.push({
            role: 'user',
            content: [
              {
                type: 'tool_result',
                tool_use_id: asStr(m.tool_call_id) || 'toolu_converted',
                content: asStr(m.content),
              },
            ],
          })
        } else {
          outMsgs.push({ role: role === 'assistant' ? 'assistant' : 'user', content: m.content ?? '' })
        }
      }
      const res: AnyRec = {
        model: asStr(obj.model) || 'claude-sonnet-4-20250514',
        max_tokens: asNum(obj.max_completion_tokens) ?? asNum(obj.max_tokens) ?? 1024,
        ...(sysParts.length ? { system: sysParts.join('\n\n') } : {}),
        messages: outMsgs,
      }
      const tools = asArr(obj.tools)
      if (tools.length) {
        res.tools = tools
          .map((tRaw) => {
            const t = asObj(tRaw)
            const fn = asObj(t?.function) ?? t
            if (!fn) return null
            return {
              name: asStr(fn.name),
              description: asStr(fn.description),
              input_schema: fn.parameters ?? fn.input_schema ?? { type: 'object', properties: {} },
            }
          })
          .filter(Boolean)
      }
      if (typeof obj.stream === 'boolean') res.stream = obj.stream
      return { output: JSON.stringify(res, null, 2), summary: '已将请求体转换为 Anthropic Messages 格式' }
    } else {
      // Anthropic Request -> OpenAI Chat Request
      const outMsgs: AnyRec[] = []
      if (typeof obj.system === 'string' && obj.system.trim()) {
        outMsgs.push({ role: 'system', content: obj.system })
      }
      for (const mRaw of asArr(obj.messages)) {
        const m = asObj(mRaw)
        if (!m) continue
        outMsgs.push({ role: asStr(m.role) || 'user', content: m.content ?? '' })
      }
      const res: AnyRec = {
        model: asStr(obj.model) || 'gpt-4o-mini',
        messages: outMsgs,
        ...(asNum(obj.max_tokens) !== undefined ? { max_tokens: asNum(obj.max_tokens) } : {}),
      }
      const tools = asArr(obj.tools)
      if (tools.length) {
        res.tools = tools
          .map((tRaw) => {
            const t = asObj(tRaw)
            if (!t) return null
            return {
              type: 'function',
              function: {
                name: asStr(t.name),
                description: asStr(t.description),
                parameters: t.input_schema ?? t.parameters ?? { type: 'object', properties: {} },
              },
            }
          })
          .filter(Boolean)
      }
      if (typeof obj.stream === 'boolean') res.stream = obj.stream
      return { output: JSON.stringify(res, null, 2), summary: '已将请求体转换为 OpenAI Chat Completions 格式' }
    }
  }

  // Response conversion via normalized parseLlmPayload
  const parsed = parseLlmPayload(rawJson)
  if (target === 'anthropic') {
    const contentBlocks: AnyRec[] = []
    if (parsed.thinking) {
      contentBlocks.push({ type: 'thinking', thinking: parsed.thinking })
    }
    if (parsed.content) {
      contentBlocks.push({ type: 'text', text: parsed.content })
    }
    for (const tc of parsed.toolCalls) {
      contentBlocks.push({
        type: 'tool_use',
        id: tc.id,
        name: tc.name,
        input: tc.argumentsParsed ?? {},
      })
    }
    const stopMap: Record<string, string> = {
      stop: 'end_turn',
      tool_calls: 'tool_use',
      length: 'max_tokens',
    }
    const res = {
      id: parsed.responseId || 'msg_converted',
      type: 'message',
      role: 'assistant',
      model: parsed.model || 'claude-sonnet-4-20250514',
      content: contentBlocks,
      stop_reason: stopMap[parsed.finishReason] ?? (parsed.finishReason || 'end_turn'),
      usage: {
        input_tokens: parsed.usage.inputTokens ?? 0,
        output_tokens: parsed.usage.outputTokens ?? 0,
        ...(parsed.usage.cacheReadTokens !== undefined
          ? { cache_read_input_tokens: parsed.usage.cacheReadTokens }
          : {}),
      },
    }
    return { output: JSON.stringify(res, null, 2), summary: '已将响应体转换为 Anthropic Messages 格式' }
  } else {
    const stopMap: Record<string, string> = {
      end_turn: 'stop',
      tool_use: 'tool_calls',
      max_tokens: 'length',
    }
    const message: AnyRec = {
      role: 'assistant',
      content: parsed.content || null,
      ...(parsed.thinking ? { reasoning_content: parsed.thinking } : {}),
      ...(parsed.toolCalls.length
        ? {
            tool_calls: parsed.toolCalls.map((tc) => ({
              id: tc.id,
              type: 'function',
              function: {
                name: tc.name,
                arguments:
                  typeof tc.argumentsParsed === 'object' && tc.argumentsParsed !== null
                    ? JSON.stringify(tc.argumentsParsed)
                    : tc.argumentsRaw,
              },
            })),
          }
        : {}),
    }
    const res = {
      id: parsed.responseId || 'chatcmpl_converted',
      object: 'chat.completion',
      model: parsed.model || 'gpt-4o-mini',
      choices: [
        {
          index: 0,
          message,
          finish_reason: stopMap[parsed.finishReason] ?? (parsed.finishReason || 'stop'),
        },
      ],
      usage: {
        prompt_tokens: parsed.usage.inputTokens ?? 0,
        completion_tokens: parsed.usage.outputTokens ?? 0,
        total_tokens:
          parsed.usage.totalTokens ?? (parsed.usage.inputTokens ?? 0) + (parsed.usage.outputTokens ?? 0),
      },
    }
    return { output: JSON.stringify(res, null, 2), summary: '已将响应体转换为 OpenAI Chat Completions 格式' }
  }
}
