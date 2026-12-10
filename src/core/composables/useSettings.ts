import { computed, reactive, watch } from 'vue'
import { loadPersisted, savePersisted } from '@/core/storage/persisted'

export type FontScaleId = 'compact' | 'normal' | 'comfortable' | 'large'
export type UiFontId = 'default' | 'system' | 'mono'
export type CodeFontId = 'jetbrains' | 'system'
export type ColorModeId = 'system' | 'light' | 'dark'
export type StylePresetId = 'warm-paper' | 'slate-minimal' | 'jade-calm' | 'violet-studio'

export interface AppSettings {
  fontScale: FontScaleId
  rootFontPx: number
  uiFont: UiFontId
  codeFont: CodeFontId
  colorMode: ColorModeId
  stylePreset: StylePresetId
  showBgPattern: boolean
  sidebarCollapsed: boolean
}

export const FONT_SCALE_OPTIONS: { id: FontScaleId; label: string; rootPx: number; desc: string }[] = [
  { id: 'compact', label: '紧凑', rootPx: 15, desc: '94% · 高密度' },
  { id: 'normal', label: '标准', rootPx: 16.5, desc: '103% · 清晰均衡' },
  { id: 'comfortable', label: '舒适', rootPx: 18, desc: '112% · 护眼宽松' },
  { id: 'large', label: '大字', rootPx: 19.5, desc: '122% · 演示/大屏' },
]

export const UI_FONT_OPTIONS: { id: UiFontId; label: string; sample: string }[] = [
  { id: 'default', label: '默认（Space Grotesk）', sample: 'DevBox 工具箱' },
  { id: 'system', label: '原生系统无衬线', sample: '苹方 / 微软雅黑' },
  { id: 'mono', label: '全等宽极客风', sample: 'JetBrains Mono' },
]

export const CODE_FONT_OPTIONS: { id: CodeFontId; label: string }[] = [
  { id: 'jetbrains', label: 'JetBrains Mono' },
  { id: 'system', label: '系统等宽 (SF Mono / Consolas)' },
]

export const STYLE_PRESET_OPTIONS: {
  id: StylePresetId
  label: string
  desc: string
  swatches: [string, string, string]
}[] = [
  {
    id: 'warm-paper',
    label: '暖纸橙',
    desc: '经典纸感米白底 + 活力橙',
    swatches: ['#f5f3ef', '#fdfcfa', '#ff4d00'],
  },
  {
    id: 'slate-minimal',
    label: '极简冷灰',
    desc: 'Linear 风格纯净冷灰 + 科技蓝',
    swatches: ['#f4f6f9', '#ffffff', '#2563eb'],
  },
  {
    id: 'jade-calm',
    label: '护眼青绿',
    desc: '低疲劳微青底 + 翡翠绿',
    swatches: ['#f1f6f4', '#fbfdfc', '#0f766e'],
  },
  {
    id: 'violet-studio',
    label: '极客紫灰',
    desc: '微染紫灰中性底 + 紫罗兰',
    swatches: ['#f5f3f9', '#fcfbfd', '#7c3aed'],
  },
]

const STORAGE_KEY = 'app:settings:v1'

const DEFAULT_SETTINGS: AppSettings = {
  fontScale: 'normal',
  rootFontPx: 16.5,
  uiFont: 'default',
  codeFont: 'jetbrains',
  colorMode: 'system',
  stylePreset: 'warm-paper',
  showBgPattern: true,
  sidebarCollapsed: false,
}

function clampFontPx(v: number): number {
  return Math.min(22, Math.max(13, Math.round(v * 2) / 2))
}

function loadInitialSettings(): AppSettings {
  const saved = loadPersisted<Partial<AppSettings> | null>(STORAGE_KEY, null)
  // Migrate legacy 'theme' preference if user never saved v1 settings yet
  let migratedMode: ColorModeId = DEFAULT_SETTINGS.colorMode
  if (!saved?.colorMode) {
    const legacy = loadPersisted<'light' | 'dark' | null>('theme', null)
    if (legacy === 'light' || legacy === 'dark') migratedMode = legacy
  }
  const presetPx =
    FONT_SCALE_OPTIONS.find((o) => o.id === saved?.fontScale)?.rootPx ?? DEFAULT_SETTINGS.rootFontPx
  const rootFontPx =
    typeof saved?.rootFontPx === 'number' && Number.isFinite(saved.rootFontPx)
      ? clampFontPx(saved.rootFontPx)
      : presetPx
  return {
    ...DEFAULT_SETTINGS,
    colorMode: migratedMode,
    ...(saved ?? {}),
    rootFontPx,
  }
}

const settings = reactive<AppSettings>(loadInitialSettings())

const mediaQuery =
  typeof window !== 'undefined' && window.matchMedia
    ? window.matchMedia('(prefers-color-scheme: dark)')
    : null

const systemDark = reactive({ value: mediaQuery?.matches ?? false })

if (mediaQuery) {
  mediaQuery.addEventListener('change', (e) => {
    systemDark.value = e.matches
    applySettingsToDom()
  })
}

const resolvedTheme = computed<'light' | 'dark'>(() => {
  if (settings.colorMode === 'system') return systemDark.value ? 'dark' : 'light'
  return settings.colorMode
})

export function applySettingsToDom() {
  if (typeof document === 'undefined') return
  const root = document.documentElement

  // 1. Dark / Light class
  root.classList.toggle('dark', resolvedTheme.value === 'dark')

  // 2. Root font-size (scales all rem sizes across the entire app + CodeMirror)
  const px = clampFontPx(settings.rootFontPx)
  root.style.fontSize = `${px}px`

  // 3. Visual style preset
  if (settings.stylePreset === 'warm-paper') {
    root.removeAttribute('data-style')
  } else {
    root.setAttribute('data-style', settings.stylePreset)
  }

  // 4. UI & Code font families
  root.setAttribute('data-ui-font', settings.uiFont)
  root.setAttribute('data-code-font', settings.codeFont)

  // 5. Background dots & radial glow toggle
  root.setAttribute('data-bg-pattern', settings.showBgPattern ? 'on' : 'off')
}

watch(
  settings,
  () => {
    applySettingsToDom()
    savePersisted(STORAGE_KEY, { ...settings })
  },
  { deep: true },
)

export function initSettings() {
  applySettingsToDom()
}

export function useSettings() {
  function setFontPreset(id: FontScaleId) {
    const opt = FONT_SCALE_OPTIONS.find((o) => o.id === id)
    if (!opt) return
    settings.fontScale = id
    settings.rootFontPx = opt.rootPx
  }

  function setCustomFontPx(px: number) {
    const clamped = clampFontPx(px)
    settings.rootFontPx = clamped
    const matched = FONT_SCALE_OPTIONS.find((o) => o.rootPx === clamped)
    if (matched) settings.fontScale = matched.id
  }

  function toggleLightDark() {
    settings.colorMode = resolvedTheme.value === 'dark' ? 'light' : 'dark'
  }

  function toggleSidebar() {
    settings.sidebarCollapsed = !settings.sidebarCollapsed
  }

  function resetSettings() {
    Object.assign(settings, DEFAULT_SETTINGS)
  }

  return {
    settings,
    resolvedTheme,
    setFontPreset,
    setCustomFontPx,
    toggleLightDark,
    toggleSidebar,
    resetSettings,
  }
}
