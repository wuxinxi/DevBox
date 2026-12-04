import {
  Link2,
  FileCode2,
  Languages,
  ShieldQuestion,
  BarChart3,
  Scissors,
  CaseSensitive,
  ListOrdered,
  FileArchive,
  Braces,
  FileType2,
  Quote,
  WrapText,
  Regex,
  GitCompare,
  Clock3,
  CalendarClock,
  Fingerprint,
  KeyRound,
  Hash,
  LockKeyhole,
  Palette,
  FileText,
  Dices,
  Binary,
  ArrowLeftRight,
  Image,
  Network,
  TerminalSquare,
  FileCog,
  ShieldCheck,
  Package,
  Database,
  QrCode,
} from 'lucide-vue-next'
import type { ToolMeta } from './types'
import { categories } from './categories'

export const tools: ToolMeta[] = [
  {
    id: 'url',
    name: 'URL 编解码',
    category: 'encoding',
    icon: Link2,
    keywords: ['url', 'encode', 'decode', 'uri', 'percent', '编码', '解码', '转义', '链接'],
    description: 'encodeURIComponent / encodeURI 百分号编码与还原，支持组件与完整链接两种模式。',
    component: () => import('@/tools/encoding/UrlTool.vue'),
  },
  {
    id: 'base64',
    name: 'Base64 编解码',
    category: 'encoding',
    icon: FileCode2,
    keywords: ['base64', 'b64', 'atob', 'btoa', '编码', '解码', 'urlsafe'],
    description: 'UTF-8 安全的 Base64 编码与解码，支持 URL-safe 变体，中文与 Emoji 均可处理。',
    component: () => import('@/tools/encoding/Base64Tool.vue'),
  },
  {
    id: 'unicode',
    name: 'Unicode 转义',
    category: 'encoding',
    icon: Languages,
    keywords: ['unicode', 'escape', 'unescape', '\\u', '码点', '转义', '中文'],
    description: '文本与 \\uXXXX / \\u{...} 转义序列互转，支持 BMP 与增补平面码点。',
    component: () => import('@/tools/encoding/UnicodeTool.vue'),
  },
  {
    id: 'html-entity',
    name: 'HTML 实体',
    category: 'encoding',
    icon: ShieldQuestion,
    keywords: ['html', 'entity', 'entities', 'escape', '转义', '实体', '&amp;', 'xss'],
    description: 'HTML 特殊字符与命名实体互转，可选转义全部非 ASCII 字符，粘贴即还原。',
    component: () => import('@/tools/encoding/HtmlEntityTool.vue'),
  },
  {
    id: 'stats',
    name: '字符串统计',
    category: 'string',
    icon: BarChart3,
    keywords: ['stats', 'count', 'length', '统计', '字数', '字符', '行数', '频率', '词数'],
    description: '实时统计字符、字节、词数、行数、段落与唯一字符，附构成分析与字符频率图表。',
    component: () => import('@/tools/string/StatsTool.vue'),
  },
  {
    id: 'trim',
    name: '去空格',
    category: 'string',
    icon: Scissors,
    keywords: ['trim', 'whitespace', 'space', '去空格', '空白', '换行', '首尾', '合并'],
    description: '去首尾 / 全部空白、删除换行、合并连续空格，支持全角空格，实时显示移除字符数。',
    component: () => import('@/tools/string/TrimTool.vue'),
  },
  {
    id: 'case',
    name: '命名转换',
    category: 'string',
    icon: CaseSensitive,
    keywords: ['case', 'camel', 'snake', 'kebab', 'pascal', '大小写', '命名', '驼峰', '下划线'],
    description: '一键生成 camelCase / PascalCase / snake_case / kebab-case 等 11 种命名形式，逐项复制。',
    component: () => import('@/tools/string/CaseTool.vue'),
  },
  {
    id: 'lines',
    name: '行处理',
    category: 'string',
    icon: ListOrdered,
    keywords: ['lines', 'sort', 'dedupe', '行', '去重', '排序', '行号', '前缀', '后缀'],
    description: '按行去重、排序、去空行、反转、加行号与前后缀，处理列表、日志与枚举值。',
    component: () => import('@/tools/string/LinesTool.vue'),
  },
  {
    id: 'lzstring',
    name: 'LZString 压缩',
    category: 'string',
    icon: FileArchive,
    keywords: ['lzstring', 'lz', 'compress', '压缩', '解压', 'base64', '缓存'],
    description: '浏览器端 LZ 压缩 / 解压，支持 Base64 / UTF-16 / URI 三种格式，实时显示压缩率。',
    component: () => import('@/tools/string/LzStringTool.vue'),
  },
  {
    id: 'whitespace',
    name: '空白压缩',
    category: 'string',
    icon: WrapText,
    keywords: ['whitespace', 'minify', 'strip', '压缩', '空白', '去空格', '去空行', '缩进', '换行'],
    description: '只移除空行、缩进、多余空格与换行，不编码字符；温和/标准/强力预设，可保护引号内空白。',
    component: () => import('@/tools/string/WhitespaceTool.vue'),
  },
  {
    id: 'radix',
    name: '进制转换',
    category: 'encoding',
    icon: Binary,
    keywords: ['radix', 'binary', 'hex', 'octal', 'decimal', '进制', '二进制', '十六进制', '八进制', '转换', 'bigint', 'base', '短除法', '位权', '换算过程'],
    description: '2–36 任意进制互转，附短除法、位权拆解与按权展开的换算过程演示；整数 BigInt 精确、小数精确展开。',
    component: () => import('@/tools/encoding/RadixTool.vue'),
  },
  {
    id: 'image-base64',
    name: '图片转 Base64',
    category: 'encoding',
    icon: Image,
    keywords: ['image', 'base64', 'datauri', 'data uri', '图片', '截图', 'img', 'png', 'jpg', 'webp', 'svg'],
    description: '拖入或粘贴图片即转 Base64 / Data URI，一键输出 HTML 与 CSS 片段，实时显示体积变化。',
    component: () => import('@/tools/encoding/ImageBase64Tool.vue'),
  },
  {
    id: 'json-xml',
    name: 'JSON ↔ XML',
    category: 'json',
    icon: ArrowLeftRight,
    keywords: ['json', 'xml', 'convert', 'xml2json', 'json2xml', '转换', '互转', '属性', 'cdata'],
    description: 'JSON 与 XML 双向转换，支持属性、数组、CDATA 与自闭合标签，非法标签名自动合法化。',
    component: () => import('@/tools/json/JsonXmlTool.vue'),
  },
  {
    id: 'json-format',
    name: 'JSON 格式化',
    category: 'json',
    icon: Braces,
    keywords: ['json', 'format', 'beautify', 'minify', 'validate', '格式化', '压缩', '校验', '美化'],
    description: '格式化 / 压缩 / 校验 JSON，语法高亮、折叠、内联错误定位、按键排序与结构统计。',
    component: () => import('@/tools/json/JsonFormatTool.vue'),
  },
  {
    id: 'json-types',
    name: 'JSON 转类型',
    category: 'json',
    icon: FileType2,
    keywords: ['json', 'typescript', 'interface', 'type', '类型', '声明', 'ts', '转换'],
    description: '由 JSON 递归生成 TypeScript interface / type，数组合并字段、缺失项自动可选。',
    component: () => import('@/tools/json/JsonTypesTool.vue'),
  },
  {
    id: 'json-escape',
    name: 'JSON 转义',
    category: 'json',
    icon: Quote,
    keywords: ['json', 'escape', 'unescape', 'stringify', '转义', '字符串', '引号'],
    description: '文本与 JSON 字符串字面量互转，处理引号、换行、反斜杠与 \\uXXXX，可去首尾引号。',
    component: () => import('@/tools/json/JsonEscapeTool.vue'),
  },
  {
    id: 'regex',
    name: '正则测试',
    category: 'string',
    icon: Regex,
    keywords: ['regex', 'regexp', 'match', 'test', 'replace', '正则', '匹配', '替换', '捕获'],
    description: '实时编译正则、高亮匹配、查看捕获组与索引，支持六类 flag 与替换模板预览。',
    component: () => import('@/tools/string/RegexTool.vue'),
  },
  {
    id: 'diff',
    name: '文本对比',
    category: 'string',
    icon: GitCompare,
    keywords: ['diff', 'compare', '对比', '差异', '比较', 'lcs', '变更'],
    description: '逐行 LCS 文本对比，增删高亮与双行号，可忽略空白与大小写，实时统计增删行数。',
    component: () => import('@/tools/string/DiffTool.vue'),
  },
  {
    id: 'timestamp',
    name: '时间戳转换',
    category: 'datetime',
    icon: Clock3,
    keywords: ['timestamp', 'unix', 'epoch', 'date', '时间戳', '日期', '秒', '毫秒', 'iso'],
    description: '时间戳与日期互转，自动识别秒/毫秒/微秒/纳秒，输出 ISO、本地、UTC 与相对时间。',
    component: () => import('@/tools/datetime/TimestampTool.vue'),
  },
  {
    id: 'cron',
    name: 'Cron 解析',
    category: 'datetime',
    icon: CalendarClock,
    keywords: ['cron', 'crontab', 'schedule', '定时', '表达式', '周期', '计划任务'],
    description: '解析 5/6 段 Cron 表达式，中文释义各字段并推算接下来五次执行时间。',
    component: () => import('@/tools/datetime/CronTool.vue'),
  },
  {
    id: 'hash',
    name: '哈希计算',
    category: 'hash',
    icon: Fingerprint,
    keywords: ['hash', 'md5', 'sha', 'sha1', 'sha256', 'sha512', 'digest', '哈希', '摘要', '指纹'],
    description: 'MD5 / SHA-1 / SHA-256 / SHA-512 四种摘要实时计算，纯本地 Web Crypto，可切换大写。',
    component: () => import('@/tools/hash/HashTool.vue'),
  },
  {
    id: 'jwt',
    name: 'JWT 解析',
    category: 'hash',
    icon: KeyRound,
    keywords: ['jwt', 'token', 'jws', 'claims', '解码', '令牌', '签名', 'exp'],
    description: '解码 JWT header / payload，声明逐条展示，exp/iat/nbf 转本地时间并判断过期。',
    component: () => import('@/tools/hash/JwtTool.vue'),
  },
  {
    id: 'uuid',
    name: 'UUID 生成',
    category: 'generator',
    icon: Hash,
    keywords: ['uuid', 'guid', 'v4', 'v7', '随机', '标识', '主键'],
    description: '批量生成密码学安全 UUID v4 / 时间有序 v7，可选大写与去连字符，逐条或整体复制。',
    component: () => import('@/tools/generator/UuidTool.vue'),
  },
  {
    id: 'password',
    name: '随机密码',
    category: 'generator',
    icon: LockKeyhole,
    keywords: ['password', 'random', 'secret', '密码', '随机', '强密码', '密钥', 'entropy'],
    description: '可调长度与字符集的强密码生成，拒绝采样无偏随机，实时熵值与强度评级。',
    component: () => import('@/tools/generator/PasswordTool.vue'),
  },
  {
    id: 'mock',
    name: '占位数据',
    category: 'generator',
    icon: Dices,
    keywords: ['mock', 'fake', 'dummy', 'placeholder', '占位', '假数据', '测试数据', '姓名', '手机号'],
    description: '按字段批量生成中文占位数据：姓名、手机号、邮箱、公司、地址、IP、UUID 等，JSON / CSV 导出。',
    component: () => import('@/tools/generator/MockTool.vue'),
  },
  {
    id: 'qr',
    name: '二维码生成与识别',
    category: 'generator',
    icon: QrCode,
    keywords: ['qr', 'qrcode', 'scan', 'camera', 'wifi', 'vcard', 'otp', '2fa', 'svg', 'binary', 'hex', 'byte', '二维码', '扫码', '识别', '生成', '摄像头', '二进制'],
    description: '100% 本地二维码生成与识别：支持文本/Wi-Fi/名片/原始二进制 Byte 模式、中心 Logo、矢量 SVG 导出，以及截图粘贴与摄像头实时扫码。',
    component: () => import('@/tools/generator/QrTool.vue'),
  },
  {
    id: 'color',
    name: '配色工作台',
    category: 'color',
    icon: Palette,
    keywords: ['color', 'hex', 'rgb', 'hsl', 'oklch', 'tailwind', 'palette', '颜色', '色值', '取色器', '吸管', '色阶', '配色', '对比度', '设计系统'],
    description: '2D 拾色板 + 屏幕吸管 + OKLCH 50–950 品牌色阶生成，实时明暗 UI 组件预览，一键导出 Tailwind v4 / CSS 变量 / JSON。',
    component: () => import('@/tools/color/ColorTool.vue'),
  },
  {
    id: 'markdown',
    name: 'Markdown 写作台',
    category: 'string',
    icon: FileText,
    keywords: ['markdown', 'md', 'preview', 'html', 'gfm', 'wechat', '公众号', '富文本', '预览', '写作', '排版', '导出', 'pdf'],
    description: '多主题 Markdown 写作与排版台：语法高亮、大纲目录、同步滚动、Callouts 卡片、盘古排版、一键复制公众号/飞书富文本与 PDF/HTML 导出。',
    component: () => import('@/tools/string/MarkdownTool.vue'),
  },
  {
    id: 'ip-cidr',
    name: 'IP & CIDR 计算',
    category: 'network',
    icon: Network,
    keywords: ['ip', 'ipv4', 'cidr', 'subnet', 'netmask', 'mask', 'vpc', '子网', '掩码', '网段', '广播', '网络', '拆分'],
    description: 'IPv4 子网掩码计算、32 位二进制网络/主机位可视化、批量 IP 归属检测与子网等分拆解。',
    component: () => import('@/tools/network/IpCidrTool.vue'),
  },
  {
    id: 'curl',
    name: 'cURL 解析与调试',
    category: 'network',
    icon: TerminalSquare,
    keywords: ['curl', 'http', 'fetch', 'axios', 'python', 'requests', 'go', 'api', 'header', 'cookie', 'postman', '请求', '接口', '调试', '抓包'],
    description: '解析 Chrome / Postman 复制的 cURL，支持浏览器直连试发请求查看响应，并一键生成 fetch / axios / Python / Go 代码。',
    component: () => import('@/tools/network/CurlTool.vue'),
  },
  {
    id: 'json-yaml',
    name: 'JSON ↔ YAML / .env',
    category: 'json',
    icon: FileCog,
    keywords: ['json', 'yaml', 'yml', 'env', 'dotenv', 'docker', 'k8s', 'config', '配置', '环境变量', '互转', '转换'],
    description: 'JSON、YAML 与 .env 三向互转，支持双下划线嵌套还原、按键排序、export 前缀与一键导出配置文件。',
    component: () => import('@/tools/json/ConfigConvertTool.vue'),
  },
  {
    id: 'crypto',
    name: 'AES / HMAC 加解密',
    category: 'hash',
    icon: ShieldCheck,
    keywords: ['aes', 'gcm', 'hmac', 'encrypt', 'decrypt', 'sign', 'verify', 'webhook', 'sha256', '加密', '解密', '签名', '验签'],
    description: '纯本地 Web Crypto：AES-256-GCM 认证加解密（PBKDF2 密钥派生 + AAD）与 HMAC-SHA256/384/512 签名校验。',
    component: () => import('@/tools/hash/CryptoTool.vue'),
  },
  {
    id: 'apk',
    name: 'APK 离线分析台',
    category: 'mobile',
    icon: Package,
    keywords: ['apk', 'android', 'manifest', 'axml', 'arsc', 'dex', 'drawable', 'vector', 'svg', 'sha1', 'sha256', 'v2', 'v3', 'diff', '反编译', '解包', '资源', '图片提取', '签名', '权限', '双包对比'],
    description: '旗舰级纯离线 APK 工作台：arsc 真图标/资源表、V1/V2/V3 签名、发版体检、Activity 路由、Drawable 矢量转 SVG、DEX 类树/URL 扫描与双包对比。',
    component: () => import('@/tools/network/ApkTool.vue'),
  },
  {
    id: 'sql-format',
    name: 'SQL 格式化',
    category: 'json',
    icon: Database,
    keywords: ['sql', 'mysql', 'postgresql', 'postgres', 'sqlite', 'tsql', 'format', 'minify', 'query', 'ddl', '数据库', '格式化', '压缩', '美化'],
    description: '多方言 SQL 美化与单行压缩（MySQL / PostgreSQL / SQLite / T-SQL），语法高亮、表名提取、注释清理与高危无 WHERE 预警。',
    component: () => import('@/tools/network/SqlFormatTool.vue'),
  },
]

export const toolMap = new Map(tools.map((t) => [t.id, t]))

export function getTool(id: string): ToolMeta | undefined {
  return toolMap.get(id)
}

export function toolsByCategory(categoryId: string): ToolMeta[] {
  return tools.filter((t) => t.category === categoryId)
}

export function activeCategories() {
  return categories
    .filter((c) => tools.some((t) => t.category === c.id))
    .sort((a, b) => a.order - b.order)
}

export function searchTools(query: string): ToolMeta[] {
  const q = query.trim().toLowerCase()
  if (!q) return tools
  const scored = tools
    .map((t) => {
      const name = t.name.toLowerCase()
      let score = 0
      if (name === q) score = 100
      else if (name.includes(q)) score = 60
      if (t.keywords.some((k) => k.toLowerCase() === q)) score = Math.max(score, 80)
      else if (t.keywords.some((k) => k.toLowerCase().includes(q))) score = Math.max(score, 40)
      if (t.description.toLowerCase().includes(q)) score = Math.max(score, 20)
      if (t.id.includes(q)) score = Math.max(score, 50)
      return { t, score }
    })
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score)
  return scored.map((s) => s.t)
}