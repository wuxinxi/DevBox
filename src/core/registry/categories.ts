import { Binary, Type, Braces, Clock, Fingerprint, Wand2, Palette, Network, Smartphone, Bot } from 'lucide-vue-next'
import type { CategoryMeta, CategoryId } from './types'

export const categories: CategoryMeta[] = [
  {
    id: 'encoding',
    name: '编码解码',
    tagline: 'URL · Base64 · Unicode · 进制',
    icon: Binary,
    color: 'var(--accent)',
    soft: 'var(--accent-soft)',
    order: 1,
  },
  {
    id: 'string',
    name: '字符串',
    tagline: '压缩 · 去空格 · 统计 · 正则 · 对比',
    icon: Type,
    color: 'var(--teal)',
    soft: 'var(--teal-soft)',
    order: 2,
  },
  {
    id: 'json',
    name: '数据与格式',
    tagline: 'JSON · SQLite · SQL · YAML · XML',
    icon: Braces,
    color: 'var(--violet)',
    soft: 'var(--violet-soft)',
    order: 3,
  },
  {
    id: 'datetime',
    name: '时间日期',
    tagline: '时间戳 · Cron · 相对时间',
    icon: Clock,
    color: 'var(--blue)',
    soft: 'var(--blue-soft)',
    order: 4,
  },
  {
    id: 'hash',
    name: '哈希加密',
    tagline: 'MD5 · SHA · AES · JWT · X.509 / JWK',
    icon: Fingerprint,
    color: 'var(--rose)',
    soft: 'var(--rose-soft)',
    order: 5,
  },
  {
    id: 'generator',
    name: '生成器',
    tagline: 'UUID · 强密码 · 占位数据 · 二维码',
    icon: Wand2,
    color: 'var(--amber)',
    soft: 'var(--amber-soft)',
    order: 6,
  },
  {
    id: 'color',
    name: '视觉设计',
    tagline: '图标库 · 颜色主题 · SVG 多端导出',
    icon: Palette,
    color: 'var(--pink)',
    soft: 'var(--pink-soft)',
    order: 7,
  },
  {
    id: 'network',
    name: '网络运维',
    tagline: 'IP & CIDR · cURL · WebSocket / MQTT',
    icon: Network,
    color: 'var(--blue)',
    soft: 'var(--blue-soft)',
    order: 8,
  },
  {
    id: 'mobile',
    name: '移动开发',
    tagline: 'R8 混淆反解 · APK 分析 · Compose · ANR',
    icon: Smartphone,
    color: 'var(--teal)',
    soft: 'var(--teal-soft)',
    order: 9,
  },
  {
    id: 'ai',
    name: 'AI 开发',
    tagline: 'OpenAI · Anthropic · SSE · LLM 协议',
    icon: Bot,
    color: 'var(--violet)',
    soft: 'var(--violet-soft)',
    order: 10,
  },
]

export const categoryMap = new Map<CategoryId, CategoryMeta>(categories.map((c) => [c.id, c]))

export function getCategory(id: CategoryId): CategoryMeta {
  return categoryMap.get(id)!
}