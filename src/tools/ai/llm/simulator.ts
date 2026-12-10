import type { LlmProtocol } from './types'

export type SimulatorScenario = 'text' | 'thinking' | 'tool_call' | 'error_429'

export const SIMULATOR_SCENARIOS: { value: SimulatorScenario; label: string }[] = [
  { value: 'text', label: '普通文本流' },
  { value: 'thinking', label: '思考 + 回答流' },
  { value: 'tool_call', label: '工具调用流' },
  { value: 'error_429', label: '限流报错 (429)' },
]

function splitChunks(text: string, size = 8): string[] {
  const out: string[] = []
  for (let i = 0; i < text.length; i += size) {
    out.push(text.slice(i, i + size))
  }
  return out
}

const DEMO_THINKING = '分析需求：用户需要对比 OpenAI 与 Anthropic 的 SSE 流式协议核心差异。分 3 点精炼作答即可。'
const DEMO_TEXT =
  'OpenAI 与 Anthropic 的流式 SSE 核心差异有三点：\n\n1. **事件命名**：Anthropic 使用语义化 `event:`（如 `content_block_delta`），OpenAI Chat 统一用 `data:`。\n2. **内容块模型**：Anthropic 原生按 `thinking` / `text` / `tool_use` 分块推送。\n3. **结束标记**：OpenAI Chat 末尾为 `data: [DONE]`，Anthropic 为 `event: message_stop`。'

/**
 * Generates wire-accurate SSE chunk strings (each ending with \n\n) for playback or export.
 */
export function buildSimulatedSseChunks(protocol: LlmProtocol, scenario: SimulatorScenario): string[] {
  if (scenario === 'error_429') {
    if (protocol === 'anthropic') {
      return [
        `event: error\ndata: ${JSON.stringify({
          type: 'error',
          error: {
            type: 'rate_limit_error',
            message: 'Number of request tokens has exceeded your per-minute rate limit (429).',
          },
        })}\n\n`,
      ]
    }
    return [
      `data: ${JSON.stringify({
        error: {
          message: 'Rate limit reached for model on tokens per min (TPM). Please retry after 12s.',
          type: 'tokens',
          code: 'rate_limit_exceeded',
        },
      })}\n\n`,
    ]
  }

  // ---------------- OpenAI Chat Completions ----------------
  if (protocol === 'openai-chat') {
    const id = 'chatcmpl-sim-001'
    const model = scenario === 'thinking' ? 'deepseek-reasoner' : 'gpt-4o-mini'
    const chunks: string[] = []

    chunks.push(
      `data: ${JSON.stringify({
        id,
        object: 'chat.completion.chunk',
        model,
        choices: [{ index: 0, delta: { role: 'assistant', content: '' }, finish_reason: null }],
      })}\n\n`,
    )

    if (scenario === 'thinking') {
      for (const piece of splitChunks(DEMO_THINKING, 10)) {
        chunks.push(
          `data: ${JSON.stringify({
            id,
            object: 'chat.completion.chunk',
            model,
            choices: [{ index: 0, delta: { reasoning_content: piece }, finish_reason: null }],
          })}\n\n`,
        )
      }
    }

    if (scenario === 'tool_call') {
      chunks.push(
        `data: ${JSON.stringify({
          id,
          object: 'chat.completion.chunk',
          model,
          choices: [
            {
              index: 0,
              delta: {
                tool_calls: [{ index: 0, id: 'call_sim_weather', type: 'function', function: { name: 'get_weather', arguments: '' } }],
              },
              finish_reason: null,
            },
          ],
        })}\n\n`,
      )
      for (const part of ['{"city":', '"上海",', '"unit":', '"celsius"}']) {
        chunks.push(
          `data: ${JSON.stringify({
            id,
            object: 'chat.completion.chunk',
            model,
            choices: [
              {
                index: 0,
                delta: { tool_calls: [{ index: 0, function: { arguments: part } }] },
                finish_reason: null,
              },
            ],
          })}\n\n`,
        )
      }
      chunks.push(
        `data: ${JSON.stringify({
          id,
          object: 'chat.completion.chunk',
          model,
          choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }],
          usage: { prompt_tokens: 74, completion_tokens: 21, total_tokens: 95 },
        })}\n\n`,
      )
      chunks.push('data: [DONE]\n\n')
      return chunks
    }

    for (const piece of splitChunks(DEMO_TEXT, 10)) {
      chunks.push(
        `data: ${JSON.stringify({
          id,
          object: 'chat.completion.chunk',
          model,
          choices: [{ index: 0, delta: { content: piece }, finish_reason: null }],
        })}\n\n`,
      )
    }

    chunks.push(
      `data: ${JSON.stringify({
        id,
        object: 'chat.completion.chunk',
        model,
        choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
        usage: {
          prompt_tokens: 46,
          completion_tokens: scenario === 'thinking' ? 128 : 88,
          total_tokens: scenario === 'thinking' ? 174 : 134,
          prompt_tokens_details: { cached_tokens: 16 },
          ...(scenario === 'thinking' ? { completion_tokens_details: { reasoning_tokens: 40 } } : {}),
        },
      })}\n\n`,
    )
    chunks.push('data: [DONE]\n\n')
    return chunks
  }

  // ---------------- OpenAI Responses API ----------------
  if (protocol === 'openai-responses') {
    const id = 'resp_sim_001'
    const model = scenario === 'thinking' ? 'o4-mini' : 'gpt-4.1-mini'
    const chunks: string[] = []

    chunks.push(
      `event: response.created\ndata: ${JSON.stringify({
        type: 'response.created',
        response: { id, object: 'response', status: 'in_progress', model },
      })}\n\n`,
    )

    if (scenario === 'thinking') {
      for (const piece of splitChunks(DEMO_THINKING, 10)) {
        chunks.push(
          `event: response.reasoning_summary_text.delta\ndata: ${JSON.stringify({
            type: 'response.reasoning_summary_text.delta',
            delta: piece,
          })}\n\n`,
        )
      }
    }

    if (scenario === 'tool_call') {
      chunks.push(
        `event: response.output_item.added\ndata: ${JSON.stringify({
          type: 'response.output_item.added',
          output_index: 0,
          item: { id: 'fc_sim_1', type: 'function_call', call_id: 'call_sim_weather', name: 'get_weather', arguments: '' },
        })}\n\n`,
      )
      for (const part of ['{"city":', '"上海",', '"unit":', '"celsius"}']) {
        chunks.push(
          `event: response.function_call_arguments.delta\ndata: ${JSON.stringify({
            type: 'response.function_call_arguments.delta',
            output_index: 0,
            delta: part,
          })}\n\n`,
        )
      }
      chunks.push(
        `event: response.completed\ndata: ${JSON.stringify({
          type: 'response.completed',
          response: {
            id,
            status: 'completed',
            model,
            usage: { input_tokens: 70, output_tokens: 22, total_tokens: 92 },
          },
        })}\n\n`,
      )
      return chunks
    }

    for (const piece of splitChunks(DEMO_TEXT, 10)) {
      chunks.push(
        `event: response.output_text.delta\ndata: ${JSON.stringify({
          type: 'response.output_text.delta',
          delta: piece,
        })}\n\n`,
      )
    }

    chunks.push(
      `event: response.completed\ndata: ${JSON.stringify({
        type: 'response.completed',
        response: {
          id,
          status: 'completed',
          model,
          usage: {
            input_tokens: 46,
            output_tokens: scenario === 'thinking' ? 124 : 86,
            total_tokens: scenario === 'thinking' ? 170 : 132,
            input_tokens_details: { cached_tokens: 16 },
            ...(scenario === 'thinking' ? { output_tokens_details: { reasoning_tokens: 38 } } : {}),
          },
        },
      })}\n\n`,
    )
    return chunks
  }

  // ---------------- Anthropic Messages API ----------------
  const id = 'msg_sim_001'
  const model = 'claude-sonnet-4-20250514'
  const chunks: string[] = []

  chunks.push(
    `event: message_start\ndata: ${JSON.stringify({
      type: 'message_start',
      message: {
        id,
        type: 'message',
        role: 'assistant',
        model,
        content: [],
        usage: { input_tokens: 52, cache_read_input_tokens: 24, cache_creation_input_tokens: 0, output_tokens: 1 },
      },
    })}\n\n`,
  )

  let blockIdx = 0
  if (scenario === 'thinking') {
    chunks.push(
      `event: content_block_start\ndata: ${JSON.stringify({
        type: 'content_block_start',
        index: blockIdx,
        content_block: { type: 'thinking', thinking: '' },
      })}\n\n`,
    )
    for (const piece of splitChunks(DEMO_THINKING, 10)) {
      chunks.push(
        `event: content_block_delta\ndata: ${JSON.stringify({
          type: 'content_block_delta',
          index: blockIdx,
          delta: { type: 'thinking_delta', thinking: piece },
        })}\n\n`,
      )
    }
    chunks.push(
      `event: content_block_stop\ndata: ${JSON.stringify({ type: 'content_block_stop', index: blockIdx })}\n\n`,
    )
    blockIdx++
  }

  if (scenario === 'tool_call') {
    chunks.push(
      `event: content_block_start\ndata: ${JSON.stringify({
        type: 'content_block_start',
        index: blockIdx,
        content_block: { type: 'text', text: '' },
      })}\n\n`,
    )
    chunks.push(
      `event: content_block_delta\ndata: ${JSON.stringify({
        type: 'content_block_delta',
        index: blockIdx,
        delta: { type: 'text_delta', text: '好的，我先调用天气查询工具。' },
      })}\n\n`,
    )
    chunks.push(`event: content_block_stop\ndata: ${JSON.stringify({ type: 'content_block_stop', index: blockIdx })}\n\n`)
    blockIdx++

    chunks.push(
      `event: content_block_start\ndata: ${JSON.stringify({
        type: 'content_block_start',
        index: blockIdx,
        content_block: { type: 'tool_use', id: 'toolu_sim_weather', name: 'get_weather', input: {} },
      })}\n\n`,
    )
    for (const part of ['{"city":', '"上海",', '"unit":', '"celsius"}']) {
      chunks.push(
        `event: content_block_delta\ndata: ${JSON.stringify({
          type: 'content_block_delta',
          index: blockIdx,
          delta: { type: 'input_json_delta', partial_json: part },
        })}\n\n`,
      )
    }
    chunks.push(`event: content_block_stop\ndata: ${JSON.stringify({ type: 'content_block_stop', index: blockIdx })}\n\n`)
    chunks.push(
      `event: message_delta\ndata: ${JSON.stringify({
        type: 'message_delta',
        delta: { stop_reason: 'tool_use' },
        usage: { output_tokens: 48 },
      })}\n\n`,
    )
    chunks.push(`event: message_stop\ndata: ${JSON.stringify({ type: 'message_stop' })}\n\n`)
    return chunks
  }

  chunks.push(
    `event: content_block_start\ndata: ${JSON.stringify({
      type: 'content_block_start',
      index: blockIdx,
      content_block: { type: 'text', text: '' },
    })}\n\n`,
  )
  for (const piece of splitChunks(DEMO_TEXT, 10)) {
    chunks.push(
      `event: content_block_delta\ndata: ${JSON.stringify({
        type: 'content_block_delta',
        index: blockIdx,
        delta: { type: 'text_delta', text: piece },
      })}\n\n`,
    )
  }
  chunks.push(`event: content_block_stop\ndata: ${JSON.stringify({ type: 'content_block_stop', index: blockIdx })}\n\n`)
  chunks.push(
    `event: message_delta\ndata: ${JSON.stringify({
      type: 'message_delta',
      delta: { stop_reason: 'end_turn' },
      usage: { output_tokens: scenario === 'thinking' ? 132 : 90 },
    })}\n\n`,
  )
  chunks.push(`event: message_stop\ndata: ${JSON.stringify({ type: 'message_stop' })}\n\n`)
  return chunks
}
