export type LlmProtocol = 'openai-chat' | 'openai-responses' | 'anthropic'

export type FrameKind = 'meta' | 'thinking' | 'text' | 'tool' | 'usage' | 'done' | 'error'

export interface ParsedToolCall {
  id: string
  name: string
  argumentsRaw: string
  argumentsParsed?: unknown
}

export interface ParsedUsage {
  inputTokens?: number
  outputTokens?: number
  reasoningTokens?: number
  cacheReadTokens?: number
  cacheWriteTokens?: number
  totalTokens?: number
}

export interface ParsedSseFrame {
  index: number
  event: string
  kind: FrameKind
  preview: string
  /** Plain Chinese explanation of what this SSE frame does */
  zhNote?: string
  rawJson: string
  deltaMs?: number
  /** Exact delta text contributed by this frame for left-right cross-highlighting */
  deltaText?: string
  deltaTarget?: 'thinking' | 'content' | 'tool'
  deltaStart?: number
  deltaEnd?: number
}

export interface ParsedLlmResult {
  protocol: LlmProtocol | 'unknown'
  protocolLabel: string
  isStreaming: boolean
  responseId: string
  model: string
  finishReason: string
  thinking: string
  content: string
  toolCalls: ParsedToolCall[]
  usage: ParsedUsage
  frames: ParsedSseFrame[]
  errorMessage?: string
}

export interface CallMetrics {
  ttftMs: number | null
  totalMs: number | null
  chunkCount: number
  httpStatus: number | null
  tps: number | null
}

export interface ProviderPreset {
  id: string
  name: string
  protocol: LlmProtocol
  endpoint: string
  defaultModel: string
  note: string
}

export interface FieldMappingRow {
  concept: string
  openaiChat: string
  openaiResponses: string
  anthropic: string
  explanation: string
  category: 'request' | 'response' | 'stream' | 'usage'
}

export interface LearnScenario {
  id: string
  title: string
  subtitle: string
  samples: Record<LlmProtocol, { request: string; response: string }>
}
