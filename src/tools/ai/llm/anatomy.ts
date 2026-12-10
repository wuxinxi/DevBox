import type { LlmProtocol } from './types'

export interface AnatomyPoint {
  id: string
  title: string
  field: string
  /** Substring matched against JSON lines to highlight them */
  matchTokens: string[]
  summary: string
  pitfall?: string
}

export interface ProtocolAnatomyDoc {
  tagline: string
  mentalModel: string
  requestPoints: AnatomyPoint[]
  responsePoints: AnatomyPoint[]
}

export const PROTOCOL_ANATOMY: Record<LlmProtocol, ProtocolAnatomyDoc> = {
  'openai-chat': {
    tagline: '行业通用基线协议（OpenAI / DeepSeek / 通义 / Ollama / 绝大多数中转站通用）',
    mentalModel: '把历史对话放进 messages 数组，响应固定包在 choices[0].message 里；流式时变成 choices[0].delta，最后以 data: [DONE] 结束。',
    requestPoints: [
      {
        id: 'oa-req-model',
        title: '① 指定模型与流式开关',
        field: 'model / stream',
        matchTokens: ['"model"', '"stream"'],
        summary: 'model 决定调用哪个模型；stream=true 时服务端改为 SSE 逐片推送。',
        pitfall: '流式模式默认不返回 Token 用量，记得额外传 stream_options: { include_usage: true }。',
      },
      {
        id: 'oa-req-messages',
        title: '② 对话历史（System 也在数组里）',
        field: 'messages[]',
        matchTokens: ['"messages"', '"role"', '"system"', '"user"'],
        summary: '按时间顺序排列的对话数组，system 提示词作为第一条 role="system" 放进去。',
        pitfall: '区别于 Anthropic：Anthropic 不能把 system 放进 messages，必须提出来放顶层。',
      },
      {
        id: 'oa-req-tools',
        title: '③ 工具定义（Function Calling）',
        field: 'tools[].function.parameters',
        matchTokens: ['"tools"', '"function"', '"parameters"'],
        summary: '用 JSON Schema 告诉模型有哪些函数可调，参数结构写在 parameters 里。',
        pitfall: '注意外层多包了一层 { type: "function", function: {...} }，而 Anthropic 是扁平的 input_schema。',
      },
    ],
    responsePoints: [
      {
        id: 'oa-res-choices',
        title: '① 回答包在 choices[0] 里',
        field: 'choices[0].message',
        matchTokens: ['"choices"', '"message"', '"content"', '"reasoning_content"'],
        summary: '历史设计支持一次生成多条候选（n>1），日常几乎永远只取 choices[0].message.content。',
        pitfall: '调用工具时 content 可能是 null；DeepSeek 等推理模型会额外多出一个 reasoning_content 字段。',
      },
      {
        id: 'oa-res-tool',
        title: '② 工具调用参数是“JSON 字符串”',
        field: 'tool_calls[].function.arguments',
        matchTokens: ['"tool_calls"', '"arguments"', '"call_'],
        summary: '模型决定调工具时，会返回 tool_calls 数组，包含 call_id、函数名和参数。',
        pitfall: '最高频踩坑：arguments 是转义后的 JSON 字符串（需要手动 JSON.parse），不是对象！',
      },
      {
        id: 'oa-res-finish',
        title: '③ 结束原因决定下一步逻辑',
        field: 'finish_reason',
        matchTokens: ['"finish_reason"'],
        summary: '"stop" 表示正常说完；"tool_calls" 表示需要你执行工具后把结果回传；"length" 表示被截断。',
      },
      {
        id: 'oa-res-usage',
        title: '④ Token 账单统计',
        field: 'usage.{prompt_tokens, completion_tokens}',
        matchTokens: ['"usage"', '"prompt_tokens"', '"completion_tokens"', '"cached_tokens"', '"reasoning_tokens"'],
        summary: '记录输入（prompt_tokens）、输出（completion_tokens）与缓存命中（cached_tokens）。',
      },
    ],
  },
  'openai-responses': {
    tagline: 'OpenAI 新一代 Item 化协议（原生支持推理摘要、内置工具与语义化 SSE 事件）',
    mentalModel: '去掉了冗余的 choices 嵌套，改用 input / output 项列表（reasoning / message / function_call 各自独立成 Item）。',
    requestPoints: [
      {
        id: 'resp-req-inst',
        title: '① 系统指令抽离到顶层',
        field: 'instructions',
        matchTokens: ['"instructions"', '"model"'],
        summary: '不再把 system 混在对话数组里，直接通过顶层 instructions 字段传入。',
      },
      {
        id: 'resp-req-input',
        title: '② 极简输入 input',
        field: 'input',
        matchTokens: ['"input"'],
        summary: '单轮可直接传纯字符串，多轮再传消息数组，比 Chat Completions 更简洁。',
      },
      {
        id: 'resp-req-tools',
        title: '③ 扁平化的工具与推理配置',
        field: 'tools[] / reasoning',
        matchTokens: ['"tools"', '"parameters"', '"reasoning"'],
        summary: 'tools 去掉了内层 function 嵌套，name 和 parameters 直接平铺在对象顶层。',
      },
    ],
    responsePoints: [
      {
        id: 'resp-res-output',
        title: '① 顶层 output 项数组',
        field: 'output[]',
        matchTokens: ['"output"', '"output_text"', '"summary_text"', '"function_call"'],
        summary: '思考（reasoning）、正文（message）、工具调用（function_call）都是平级的 output item。',
      },
      {
        id: 'resp-res-status',
        title: '② 响应状态与语义化流事件',
        field: 'status',
        matchTokens: ['"status"', '"id"'],
        summary: '用 status="completed" 标记完成；流式时每个事件都有明确 event 名（如 response.output_text.delta）。',
      },
      {
        id: 'resp-res-usage',
        title: '③ 统一为 input_tokens / output_tokens',
        field: 'usage.{input_tokens, output_tokens}',
        matchTokens: ['"usage"', '"input_tokens"', '"output_tokens"', '"reasoning_tokens"'],
        summary: '命名已和 Anthropic 对齐，不再叫 prompt_tokens / completion_tokens。',
      },
    ],
  },
  anthropic: {
    tagline: 'Claude 原生 Messages 协议（清晰的内容块状态机，Agent / 思考模型标杆设计）',
    mentalModel: '一切输出皆为 content[] 内容块（thinking / text / tool_use）；流式推送严格遵循 start → delta → stop 块级生命周期。',
    requestPoints: [
      {
        id: 'ant-req-max',
        title: '① max_tokens 是必填字段',
        field: 'max_tokens',
        matchTokens: ['"max_tokens"', '"model"'],
        summary: 'Anthropic 强制要求声明最大输出 Token 数。',
        pitfall: '漏传 max_tokens 会直接返回 400 Bad Request，这是从 OpenAI 迁移时最常踩的坑。',
      },
      {
        id: 'ant-req-sys',
        title: '② system 必须放在顶层',
        field: 'system / messages[]',
        matchTokens: ['"system"', '"messages"'],
        summary: 'system 是顶层参数；messages 数组中只允许 user 和 assistant 交替出现。',
      },
      {
        id: 'ant-req-tools',
        title: '③ 工具 Schema 叫 input_schema',
        field: 'tools[].input_schema / thinking',
        matchTokens: ['"tools"', '"input_schema"', '"thinking"'],
        summary: '工具定义更扁平，直接写 { name, description, input_schema }；开启思考传 thinking: { type: "enabled", budget_tokens }。',
      },
    ],
    responsePoints: [
      {
        id: 'ant-res-content',
        title: '① content[] 多类型内容块数组',
        field: 'content[] (thinking / text / tool_use)',
        matchTokens: ['"content"', '"thinking"', '"text"', '"signature"'],
        summary: '一次回复可以同时包含 thinking 块、解释性 text 块和 tool_use 块，按顺序排列。',
        pitfall: '多轮对话回传 thinking 块时，必须原样带上 signature 字段校验。',
      },
      {
        id: 'ant-res-tool',
        title: '② tool_use.input 直接是 JSON 对象',
        field: 'content[].input',
        matchTokens: ['"tool_use"', '"input"', '"toolu_'],
        summary: '非流式响应中，工具参数 input 已经是解析好的 JSON 对象，无需二次 JSON.parse。',
        pitfall: '但流式 SSE 时仍按 input_json_delta 碎片字符串推送，需拼接后再 parse。',
      },
      {
        id: 'ant-res-stop',
        title: '③ stop_reason & 精细缓存计费',
        field: 'stop_reason / usage',
        matchTokens: ['"stop_reason"', '"usage"', '"input_tokens"', '"output_tokens"', '"cache_read_input_tokens"'],
        summary: 'stop_reason="tool_use" 表示需执行工具；usage 明确拆分 cache_creation（写缓存）与 cache_read（读缓存）。',
      },
    ],
  },
}
