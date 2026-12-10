import { computed, reactive, ref } from 'vue'
import { getTool } from '@/core/registry/tools'
import { loadPersisted, savePersisted } from '@/core/storage/persisted'
import type { ToolMeta } from '@/core/registry/types'

const STORAGE_KEY = 'tool:tabs:v1'
const MAX_TABS = 12

function loadInitialTabs(): string[] {
  const saved = loadPersisted<string[] | null>(STORAGE_KEY, null)
  if (!Array.isArray(saved)) return []
  return saved.filter((id) => typeof id === 'string' && Boolean(getTool(id))).slice(0, MAX_TABS)
}

const openIds = ref<string[]>(loadInitialTabs())
const tabEpochs = reactive<Record<string, number>>({})

// In-app route history stack for accurate Back / Forward enabled states
const historyStack = ref<string[]>([])
const historyIdx = ref(-1)
let navigatingByHistory = false

function persistTabs() {
  savePersisted(STORAGE_KEY, openIds.value)
}

export function useToolTabs() {
  const openTools = computed<ToolMeta[]>(() =>
    openIds.value.map((id) => getTool(id)).filter((t): t is ToolMeta => Boolean(t)),
  )

  const canGoBack = computed(() => historyIdx.value > 0)
  const canGoForward = computed(() => historyIdx.value >= 0 && historyIdx.value < historyStack.value.length - 1)

  function recordRoute(fullPath: string) {
    if (navigatingByHistory) {
      navigatingByHistory = false
      return
    }
    if (historyStack.value[historyIdx.value] === fullPath) return
    // Truncate forward branch when visiting a new route
    if (historyIdx.value < historyStack.value.length - 1) {
      historyStack.value = historyStack.value.slice(0, historyIdx.value + 1)
    }
    historyStack.value.push(fullPath)
    if (historyStack.value.length > 50) {
      historyStack.value.shift()
    }
    historyIdx.value = historyStack.value.length - 1
  }

  function stepHistory(delta: -1 | 1): string | null {
    const nextIdx = historyIdx.value + delta
    if (nextIdx < 0 || nextIdx >= historyStack.value.length) return null
    historyIdx.value = nextIdx
    navigatingByHistory = true
    return historyStack.value[nextIdx] ?? null
  }

  function openTab(id: string) {
    if (!getTool(id)) return
    if (!openIds.value.includes(id)) {
      if (openIds.value.length >= MAX_TABS) {
        const evicted = openIds.value.shift()
        if (evicted) tabEpochs[evicted] = (tabEpochs[evicted] ?? 0) + 1
      }
      openIds.value.push(id)
      persistTabs()
    }
  }

  /**
   * Closes a tab and returns the fallback tool ID to activate if the closed tab was active.
   */
  function closeTab(id: string, activeId?: string): string | null {
    const idx = openIds.value.indexOf(id)
    if (idx < 0) return activeId ?? null
    openIds.value.splice(idx, 1)
    tabEpochs[id] = (tabEpochs[id] ?? 0) + 1
    persistTabs()

    if (activeId !== id) return activeId ?? null
    if (openIds.value.length === 0) return null
    return openIds.value[Math.min(idx, openIds.value.length - 1)] ?? null
  }

  function closeOtherTabs(keepId: string) {
    for (const id of openIds.value) {
      if (id !== keepId) tabEpochs[id] = (tabEpochs[id] ?? 0) + 1
    }
    openIds.value = openIds.value.includes(keepId) ? [keepId] : []
    persistTabs()
  }

  function closeAllTabs() {
    for (const id of openIds.value) {
      tabEpochs[id] = (tabEpochs[id] ?? 0) + 1
    }
    openIds.value = []
    persistTabs()
  }

  function getTabKey(id: string): string {
    return `${id}:${tabEpochs[id] ?? 0}`
  }

  return {
    openIds,
    openTools,
    canGoBack,
    canGoForward,
    recordRoute,
    stepHistory,
    openTab,
    closeTab,
    closeOtherTabs,
    closeAllTabs,
    getTabKey,
  }
}
