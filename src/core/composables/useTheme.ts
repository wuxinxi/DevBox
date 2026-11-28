import { ref } from 'vue'
import { loadPersisted, savePersisted } from '@/core/storage/persisted'

export type ThemeMode = 'light' | 'dark'

const stored = loadPersisted<ThemeMode | null>('theme', null)
const initial: ThemeMode =
  stored ?? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')

const theme = ref<ThemeMode>(initial)
apply(theme.value)

function apply(mode: ThemeMode) {
  document.documentElement.classList.toggle('dark', mode === 'dark')
}

export function useTheme() {
  function toggle() {
    theme.value = theme.value === 'dark' ? 'light' : 'dark'
    apply(theme.value)
    savePersisted('theme', theme.value)
  }
  return { theme, toggle }
}