import { useSettings } from './useSettings'

export type ThemeMode = 'light' | 'dark'

export function useTheme() {
  const { resolvedTheme, toggleLightDark } = useSettings()
  return {
    theme: resolvedTheme,
    toggle: toggleLightDark,
  }
}
