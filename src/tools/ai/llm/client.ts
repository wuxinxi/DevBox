import type { CallMetrics, LlmProtocol } from './types'

export interface LlmCallConfig {
  protocol: LlmProtocol
  endpoint: string
  apiKey: string
  model: string
  systemPrompt: string
  userPrompt: string
  stream: boolean
  maxTokens: number
  temperature: number
  includeSampleTool: boolean
}

export function buildRequestPayload(cfg: LlmCallConfig): {
  headers: Record<string, string>
  body: Record<string, unknown>
} {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  }

  if (cfg.protocol === 'anthropic') {
    if (cfg.apiKey.trim()) headers['x-api-key'] = cfg.apiKey.trim()
    headers['anthropic-version'] = '2023-06-01'
    headers['anthropic-dangerous-direct-browser-access'] = 'true'

    const body: Record<string, unknown> = {
      model: cfg.model.trim() || 'claude-sonnet-4-20250514',
      max_tokens: cfg.maxTokens || 1024,
      stream: cfg.stream,
      messages: [{ role: 'user', content: cfg.userPrompt }],
    }
    if (cfg.systemPrompt.trim()) body.system = cfg.systemPrompt.trim()
    if (Number.isFinite(cfg.temperature)) body.temperature = cfg.temperature
    if (cfg.includeSampleTool) {
      body.tools = [
        {
          name: 'get_weather',
          description: '查询指定城市的实时天气信息',
          input_schema: {
            type: 'object',
            properties: {
              city: { type: 'string', description: '城市名称，例如 上海、北京' },
              unit: { type: 'string', enum: ['celsius', 'fahrenheit'] },
            },
            required: ['city'],
          },
        },
      ]
    }
    return { headers, body }
  }

  // OpenAI Chat or Responses
  if (cfg.apiKey.trim()) {
    headers['Authorization'] = `Bearer ${cfg.apiKey.trim()}`
  }

  if (cfg.protocol === 'openai-responses') {
    const body: Record<string, unknown> = {
      model: cfg.model.trim() || 'gpt-4.1-mini',
      input: cfg.userPrompt,
      stream: cfg.stream,
      max_output_tokens: cfg.maxTokens || 1024,
    }
    if (cfg.systemPrompt.trim()) body.instructions = cfg.systemPrompt.trim()
    if (cfg.includeSampleTool) {
      body.tools = [
        {
          type: 'function',
          name: 'get_weather',
          description: '查询指定城市的实时天气信息',
          parameters: {
            type: 'object',
            properties: {
              city: { type: 'string', description: '城市名称，例如 上海、北京' },
              unit: { type: 'string', enum: ['celsius', 'fahrenheit'] },
            },
            required: ['city'],
          },
        },
      ]
    }
    return { headers, body }
  }

  // OpenAI Chat Completions
  const messages: Record<string, unknown>[] = []
  if (cfg.systemPrompt.trim()) {
    messages.push({ role: 'system', content: cfg.systemPrompt.trim() })
  }
  messages.push({ role: 'user', content: cfg.userPrompt })

  const body: Record<string, unknown> = {
    model: cfg.model.trim() || 'gpt-4o-mini',
    messages,
    stream: cfg.stream,
    max_tokens: cfg.maxTokens || 1024,
    temperature: cfg.temperature,
  }
  if (cfg.stream) {
    body.stream_options = { include_usage: true }
  }
  if (cfg.includeSampleTool) {
    body.tools = [
      {
        type: 'function',
        function: {
          name: 'get_weather',
          description: '查询指定城市的实时天气信息',
          parameters: {
            type: 'object',
            properties: {
              city: { type: 'string', description: '城市名称，例如 上海、北京' },
              unit: { type: 'string', enum: ['celsius', 'fahrenheit'] },
            },
            required: ['city'],
          },
        },
      },
    ]
  }
  return { headers, body }
}

export function buildEquivalentCurl(cfg: LlmCallConfig, redactKey = true): string {
  const { headers, body } = buildRequestPayload(cfg)
  const lines = [`curl -X POST ${JSON.stringify(cfg.endpoint.trim())}`]
  for (const [k, v] of Object.entries(headers)) {
    let val = v
    if (redactKey && (k.toLowerCase() === 'authorization' || k.toLowerCase() === 'x-api-key')) {
      val = k.toLowerCase() === 'authorization' ? 'Bearer $API_KEY' : '$API_KEY'
    }
    lines.push(`  -H ${JSON.stringify(`${k}: ${val}`)}`)
  }
  lines.push(`  -d '${JSON.stringify(body, null, 2).replace(/'/g, "'\\''")}'`)
  return lines.join(' \\\n')
}

export async function executeLlmCall(
  cfg: LlmCallConfig,
  signal: AbortSignal,
  onRawUpdate: (rawText: string, metrics: CallMetrics) => void,
): Promise<{ rawText: string; metrics: CallMetrics }> {
  const endpoint = cfg.endpoint.trim()
  if (!endpoint) throw new Error('请填写 API Endpoint URL')
  if (!cfg.userPrompt.trim()) throw new Error('请输入测试 Prompt')

  const { headers, body } = buildRequestPayload(cfg)
  const startedAt = performance.now()
  let ttftMs: number | null = null
  let chunkCount = 0

  const res = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal,
  })

  const contentType = res.headers.get('content-type') || ''
  const isEventStream = contentType.includes('text/event-stream') || (cfg.stream && res.ok)

  if (!isEventStream || !res.body) {
    const text = await res.text()
    const totalMs = Math.round(performance.now() - startedAt)
    const metrics: CallMetrics = {
      ttftMs: totalMs,
      totalMs,
      chunkCount: 1,
      httpStatus: res.status,
      tps: null,
    }
    onRawUpdate(text, metrics)
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} ${res.statusText || ''}`.trim())
    }
    return { rawText: text, metrics }
  }

  const reader = res.body.getReader()
  const decoder = new TextDecoder('utf-8')
  let accumulated = ''

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    const text = decoder.decode(value, { stream: true })
    if (!text) continue
    if (ttftMs === null) {
      ttftMs = Math.round(performance.now() - startedAt)
    }
    chunkCount++
    accumulated += text
    const elapsed = Math.max(1, Math.round(performance.now() - startedAt))
    onRawUpdate(accumulated, {
      ttftMs,
      totalMs: elapsed,
      chunkCount,
      httpStatus: res.status,
      tps: null,
    })
  }

  const tail = decoder.decode()
  if (tail) accumulated += tail
  const totalMs = Math.max(1, Math.round(performance.now() - startedAt))
  const finalMetrics: CallMetrics = {
    ttftMs: ttftMs ?? totalMs,
    totalMs,
    chunkCount,
    httpStatus: res.status,
    tps: null,
  }
  onRawUpdate(accumulated, finalMetrics)
  return { rawText: accumulated, metrics: finalMetrics }
}
