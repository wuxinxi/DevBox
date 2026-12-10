import type { Component } from 'vue'
import type { LucideIcon } from 'lucide-vue-next'

export type CategoryId = 'encoding' | 'string' | 'json' | 'datetime' | 'hash' | 'generator' | 'color' | 'network' | 'mobile' | 'ai'

export interface CategoryMeta {
  id: CategoryId
  name: string
  tagline: string
  icon: LucideIcon
  color: string
  soft: string
  order: number
}

export interface ToolMeta {
  id: string
  name: string
  category: CategoryId
  icon: LucideIcon
  keywords: string[]
  description: string
  component: () => Promise<Component>
}