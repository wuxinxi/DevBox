import type { FieldMappingRow, LearnScenario, LlmProtocol, ProviderPreset } from './types'

export const PROTOCOL_LABELS: Record<LlmProtocol, string> = {
  'openai-chat': 'OpenAI Chat Completions',
  'openai-responses': 'OpenAI Responses API',
  anthropic: 'Anthropic Messages API',
}

export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: 'openai-chat',
    name: 'OpenAI Chat',
    protocol: 'openai-chat',
    endpoint: 'https://api.openai.com/v1/chat/completions',
    defaultModel: 'gpt-4o-mini',
    note: '通用兼容协议（大多数中转/开源模型均兼容此格式）',
  },
  {
    id: 'openai-responses',
    name: 'OpenAI Responses',
    protocol: 'openai-responses',
    endpoint: 'https://api.openai.com/v1/responses',
    defaultModel: 'gpt-4.1-mini',
    note: 'OpenAI 新一代 Item 化协议，支持语义化 SSE 事件名',
  },
  {
    id: 'anthropic',
    name: 'Anthropic Claude',
    protocol: 'anthropic',
    endpoint: 'https://api.anthropic.com/v1/messages',
    defaultModel: 'claude-sonnet-4-20250514',
    note: '自动附带 anthropic-version 与浏览器直连 CORS 头',
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    protocol: 'openai-chat',
    endpoint: 'https://api.deepseek.com/chat/completions',
    defaultModel: 'deepseek-chat',
    note: '兼容 OpenAI Chat，deepseek-reasoner 会返回 reasoning_content',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    protocol: 'openai-chat',
    endpoint: 'https://openrouter.ai/api/v1/chat/completions',
    defaultModel: 'openai/gpt-4o-mini',
    note: '聚合网关，支持浏览器直连 CORS',
  },
  {
    id: 'ollama',
    name: 'Ollama (本地)',
    protocol: 'openai-chat',
    endpoint: 'http://localhost:11434/v1/chat/completions',
    defaultModel: 'qwen2.5:7b',
    note: '本地模型服务，API Key 可留空或填 ollama',
  },
]

export const FIELD_MAPPINGS: FieldMappingRow[] = [
  {
    concept: '系统提示词',
    openaiChat: 'messages[0] = { role: "system", content }',
    openaiResponses: 'instructions: "..."',
    anthropic: 'system: "..." (顶层字段，不放进 messages)',
    explanation: 'OpenAI Chat 将 system 作为第一条消息；Anthropic 和 OpenAI Responses 都抽离到了顶层参数。',
    category: 'request',
  },
  {
    concept: '输入消息列表',
    openaiChat: 'messages: [{ role, content }]',
    openaiResponses: 'input: "..." 或 [{ role, content }]',
    anthropic: 'messages: [{ role, content: string | Block[] }]',
    explanation: 'Anthropic 的 content 天然支持多类型内容块数组（text / image / tool_use / tool_result）。',
    category: 'request',
  },
  {
    concept: '最大输出长度',
    openaiChat: 'max_completion_tokens / max_tokens (可选)',
    openaiResponses: 'max_output_tokens (可选)',
    anthropic: 'max_tokens (必填！)',
    explanation: 'Anthropic 请求体中 max_tokens 是必填字段，漏传会直接 400 报错。',
    category: 'request',
  },
  {
    concept: '工具定义 (Tools)',
    openaiChat: 'tools: [{ type: "function", function: { name, parameters } }]',
    openaiResponses: 'tools: [{ type: "function", name, parameters }]',
    anthropic: 'tools: [{ name, description, input_schema }]',
    explanation: '注意 Schema 字段名差异：OpenAI 叫 parameters，Anthropic 叫 input_schema。',
    category: 'request',
  },
  {
    concept: '最终文本输出',
    openaiChat: 'choices[0].message.content',
    openaiResponses: 'output[].content[].text (type="output_text")',
    anthropic: 'content[].text (type="text")',
    explanation: 'OpenAI Chat 包了一层 choices 数组（历史遗留支持 n>1）；Anthropic 直接在顶层 content 块数组里。',
    category: 'response',
  },
  {
    concept: '思考过程 (Thinking)',
    openaiChat: 'choices[0].message.reasoning_content (DeepSeek/兼容扩展)',
    openaiResponses: 'output[] 中 type="reasoning" 的 summary',
    anthropic: 'content[] 中 type="thinking" 的 thinking + signature',
    explanation: 'Anthropic 的 thinking 块附带 signature，多轮回传时需原样保留；DeepSeek 等通过 reasoning_content 扩展字段输出。',
    category: 'response',
  },
  {
    concept: '工具调用响应',
    openaiChat: 'choices[0].message.tool_calls[].function.{name, arguments(字符串)}',
    openaiResponses: 'output[] 中 type="function_call" 的 {call_id, name, arguments(字符串)}',
    anthropic: 'content[] 中 type="tool_use" 的 {id, name, input(JSON对象)}',
    explanation: 'OpenAI 的 arguments 是 JSON 字符串（需 JSON.parse）；Anthropic 的 input 在非流式下直接是 JSON 对象！',
    category: 'response',
  },
  {
    concept: '结束原因',
    openaiChat: 'choices[0].finish_reason ("stop" | "tool_calls" | "length")',
    openaiResponses: 'status ("completed" | "incomplete")',
    anthropic: 'stop_reason ("end_turn" | "tool_use" | "max_tokens")',
    explanation: '判断模型是否要求执行工具：OpenAI 看 finish_reason==="tool_calls"，Anthropic 看 stop_reason==="tool_use"。',
    category: 'response',
  },
  {
    concept: 'SSE 流式文本增量',
    openaiChat: 'data: {"choices":[{"delta":{"content":"..."}}]}',
    openaiResponses: 'event: response.output_text.delta\ndata: {"delta":"..."}',
    anthropic: 'event: content_block_delta\ndata: {"delta":{"type":"text_delta","text":"..."}}',
    explanation: 'OpenAI Chat 几乎不区分 event 名，全靠解析 data 内部字段；Anthropic 与 Responses API 都使用语义化 SSE event 名称。',
    category: 'stream',
  },
  {
    concept: 'SSE 流式结束标志',
    openaiChat: 'data: [DONE]',
    openaiResponses: 'event: response.completed',
    anthropic: 'event: message_stop',
    explanation: 'OpenAI Chat 最后会发一行非 JSON 的 data: [DONE]，写解析器时必须特殊判断跳过 JSON.parse。',
    category: 'stream',
  },
  {
    concept: '输入/输出 Token 统计',
    openaiChat: 'usage.{prompt_tokens, completion_tokens}',
    openaiResponses: 'usage.{input_tokens, output_tokens}',
    anthropic: 'usage.{input_tokens, output_tokens}',
    explanation: 'OpenAI Responses 和 Anthropic 已统一为 input_tokens / output_tokens；Chat Completions 仍沿用 prompt / completion。',
    category: 'usage',
  },
  {
    concept: 'Prompt 缓存命中',
    openaiChat: 'usage.prompt_tokens_details.cached_tokens',
    openaiResponses: 'usage.input_tokens_details.cached_tokens',
    anthropic: 'usage.cache_read_input_tokens & cache_creation_input_tokens',
    explanation: 'Anthropic 明确区分写入缓存（cache_creation）和读取缓存（cache_read），计算账单成本时非常关键。',
    category: 'usage',
  },
]

export const LEARN_SCENARIOS: LearnScenario[] = [
  {
    id: 'basic',
    title: '基础对话（含系统提示词）',
    subtitle: '对比 system 位置、messages 结构与文本响应路径',
    samples: {
      'openai-chat': {
        request: JSON.stringify(
          {
            model: 'gpt-4o-mini',
            stream: false,
            messages: [
              { role: 'system', content: '你是一名简洁的后端工程师。' },
              { role: 'user', content: '用一句话解释什么是幂等性？' },
            ],
          },
          null,
          2,
        ),
        response: JSON.stringify(
          {
            id: 'chatcmpl-9xDemo001',
            object: 'chat.completion',
            model: 'gpt-4o-mini',
            choices: [
              {
                index: 0,
                message: {
                  role: 'assistant',
                  content: '幂等性是指同一个请求执行一次和重复执行多次，对系统状态产生的结果完全一致。',
                },
                finish_reason: 'stop',
              },
            ],
            usage: {
              prompt_tokens: 28,
              completion_tokens: 34,
              total_tokens: 62,
              prompt_tokens_details: { cached_tokens: 0 },
            },
          },
          null,
          2,
        ),
      },
      'openai-responses': {
        request: JSON.stringify(
          {
            model: 'gpt-4.1-mini',
            instructions: '你是一名简洁的后端工程师。',
            input: '用一句话解释什么是幂等性？',
          },
          null,
          2,
        ),
        response: JSON.stringify(
          {
            id: 'resp_01Demo001',
            object: 'response',
            status: 'completed',
            model: 'gpt-4.1-mini',
            output: [
              {
                id: 'msg_001',
                type: 'message',
                role: 'assistant',
                content: [
                  {
                    type: 'output_text',
                    text: '幂等性是指同一个请求执行一次和重复执行多次，对系统状态产生的结果完全一致。',
                  },
                ],
              },
            ],
            usage: {
              input_tokens: 26,
              output_tokens: 34,
              total_tokens: 60,
              input_tokens_details: { cached_tokens: 0 },
            },
          },
          null,
          2,
        ),
      },
      anthropic: {
        request: JSON.stringify(
          {
            model: 'claude-sonnet-4-20250514',
            max_tokens: 1024,
            system: '你是一名简洁的后端工程师。',
            messages: [{ role: 'user', content: '用一句话解释什么是幂等性？' }],
          },
          null,
          2,
        ),
        response: JSON.stringify(
          {
            id: 'msg_01Demo001',
            type: 'message',
            role: 'assistant',
            model: 'claude-sonnet-4-20250514',
            content: [
              {
                type: 'text',
                text: '幂等性是指同一个请求执行一次和重复执行多次，对系统状态产生的结果完全一致。',
              },
            ],
            stop_reason: 'end_turn',
            usage: {
              input_tokens: 29,
              output_tokens: 34,
              cache_creation_input_tokens: 0,
              cache_read_input_tokens: 0,
            },
          },
          null,
          2,
        ),
      },
    },
  },
  {
    id: 'tool-call',
    title: 'Tool Calling（函数调用）',
    subtitle: '对比 parameters vs input_schema、arguments 字符串 vs input 对象',
    samples: {
      'openai-chat': {
        request: JSON.stringify(
          {
            model: 'gpt-4o-mini',
            messages: [{ role: 'user', content: '帮我查一下上海今天的天气' }],
            tools: [
              {
                type: 'function',
                function: {
                  name: 'get_weather',
                  description: '查询指定城市的实时天气',
                  parameters: {
                    type: 'object',
                    properties: {
                      city: { type: 'string', description: '城市名称' },
                      unit: { type: 'string', enum: ['celsius', 'fahrenheit'] },
                    },
                    required: ['city'],
                  },
                },
              },
            ],
          },
          null,
          2,
        ),
        response: JSON.stringify(
          {
            id: 'chatcmpl-Tool002',
            object: 'chat.completion',
            model: 'gpt-4o-mini',
            choices: [
              {
                index: 0,
                message: {
                  role: 'assistant',
                  content: null,
                  tool_calls: [
                    {
                      id: 'call_abc123',
                      type: 'function',
                      function: {
                        name: 'get_weather',
                        arguments: '{"city":"上海","unit":"celsius"}',
                      },
                    },
                  ],
                },
                finish_reason: 'tool_calls',
              },
            ],
            usage: { prompt_tokens: 68, completion_tokens: 19, total_tokens: 87 },
          },
          null,
          2,
        ),
      },
      'openai-responses': {
        request: JSON.stringify(
          {
            model: 'gpt-4.1-mini',
            input: '帮我查一下上海今天的天气',
            tools: [
              {
                type: 'function',
                name: 'get_weather',
                description: '查询指定城市的实时天气',
                parameters: {
                  type: 'object',
                  properties: {
                    city: { type: 'string' },
                    unit: { type: 'string', enum: ['celsius', 'fahrenheit'] },
                  },
                  required: ['city'],
                },
              },
            ],
          },
          null,
          2,
        ),
        response: JSON.stringify(
          {
            id: 'resp_Tool002',
            object: 'response',
            status: 'completed',
            model: 'gpt-4.1-mini',
            output: [
              {
                id: 'fc_001',
                type: 'function_call',
                call_id: 'call_abc123',
                name: 'get_weather',
                arguments: '{"city":"上海","unit":"celsius"}',
              },
            ],
            usage: { input_tokens: 65, output_tokens: 18, total_tokens: 83 },
          },
          null,
          2,
        ),
      },
      anthropic: {
        request: JSON.stringify(
          {
            model: 'claude-sonnet-4-20250514',
            max_tokens: 1024,
            messages: [{ role: 'user', content: '帮我查一下上海今天的天气' }],
            tools: [
              {
                name: 'get_weather',
                description: '查询指定城市的实时天气',
                input_schema: {
                  type: 'object',
                  properties: {
                    city: { type: 'string', description: '城市名称' },
                    unit: { type: 'string', enum: ['celsius', 'fahrenheit'] },
                  },
                  required: ['city'],
                },
              },
            ],
          },
          null,
          2,
        ),
        response: JSON.stringify(
          {
            id: 'msg_Tool002',
            type: 'message',
            role: 'assistant',
            model: 'claude-sonnet-4-20250514',
            content: [
              { type: 'text', text: '我来帮你查询上海的实时天气。' },
              {
                type: 'tool_use',
                id: 'toolu_01XyZ987',
                name: 'get_weather',
                input: { city: '上海', unit: 'celsius' },
              },
            ],
            stop_reason: 'tool_use',
            usage: { input_tokens: 342, output_tokens: 58 },
          },
          null,
          2,
        ),
      },
    },
  },
  {
    id: 'thinking',
    title: 'Thinking / Reasoning 思考过程',
    subtitle: '对比 reasoning_content、reasoning summary 与 thinking content block',
    samples: {
      'openai-chat': {
        request: JSON.stringify(
          {
            model: 'deepseek-reasoner',
            messages: [{ role: 'user', content: '9.11 和 9.9 哪个大？' }],
          },
          null,
          2,
        ),
        response: JSON.stringify(
          {
            id: 'chatcmpl-Reason003',
            object: 'chat.completion',
            model: 'deepseek-reasoner',
            choices: [
              {
                index: 0,
                message: {
                  role: 'assistant',
                  reasoning_content: '按小数位逐位比较：整数部分都是 9；十分位分别是 1 和 9，因为 9 > 1，所以 9.9 > 9.11。',
                  content: '**9.9 更大**（9.90 > 9.11）。',
                },
                finish_reason: 'stop',
              },
            ],
            usage: {
              prompt_tokens: 16,
              completion_tokens: 52,
              total_tokens: 68,
              completion_tokens_details: { reasoning_tokens: 36 },
            },
          },
          null,
          2,
        ),
      },
      'openai-responses': {
        request: JSON.stringify(
          {
            model: 'o4-mini',
            reasoning: { effort: 'medium', summary: 'auto' },
            input: '9.11 和 9.9 哪个大？',
          },
          null,
          2,
        ),
        response: JSON.stringify(
          {
            id: 'resp_Reason003',
            object: 'response',
            status: 'completed',
            model: 'o4-mini',
            output: [
              {
                id: 'rs_001',
                type: 'reasoning',
                summary: [
                  { type: 'summary_text', text: '比较十分位：9.9 的十分位是 9，9.11 的十分位是 1，因此 9.9 更大。' },
                ],
              },
              {
                id: 'msg_002',
                type: 'message',
                role: 'assistant',
                content: [{ type: 'output_text', text: '**9.9 更大**（9.90 > 9.11）。' }],
              },
            ],
            usage: {
              input_tokens: 15,
              output_tokens: 48,
              output_tokens_details: { reasoning_tokens: 32 },
              total_tokens: 63,
            },
          },
          null,
          2,
        ),
      },
      anthropic: {
        request: JSON.stringify(
          {
            model: 'claude-sonnet-4-20250514',
            max_tokens: 4096,
            thinking: { type: 'enabled', budget_tokens: 1024 },
            messages: [{ role: 'user', content: '9.11 和 9.9 哪个大？' }],
          },
          null,
          2,
        ),
        response: JSON.stringify(
          {
            id: 'msg_Reason003',
            type: 'message',
            role: 'assistant',
            model: 'claude-sonnet-4-20250514',
            content: [
              {
                type: 'thinking',
                thinking: '按小数比较：9.9 = 9.90，十分位 9 > 1，所以 9.9 > 9.11。',
                signature: 'EqoBCkgIARgCIkD...',
              },
              {
                type: 'text',
                text: '**9.9 更大**（9.90 > 9.11）。',
              },
            ],
            stop_reason: 'end_turn',
            usage: {
              input_tokens: 22,
              output_tokens: 58,
              cache_read_input_tokens: 0,
            },
          },
          null,
          2,
        ),
      },
    },
  },
]
