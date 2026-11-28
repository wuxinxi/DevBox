import { onScopeDispose, reactive, watch } from 'vue'
import type { UnwrapRef } from 'vue'
import { loadPersisted, savePersisted } from '@/core/storage/persisted'

export function usePersisted<T extends object>(key: string, defaults: T, debounceMs = 300): UnwrapRef<T> {
  const state = reactive({ ...defaults, ...loadPersisted<Partial<T>>(key, {}) })
  let timer: ReturnType<typeof setTimeout> | undefined
  let dirty = false

  const flush = () => {
    if (!dirty) return
    if (timer !== undefined) {
      clearTimeout(timer)
      timer = undefined
    }
    dirty = false
    savePersisted(key, state)
  }

  watch(
    state,
    () => {
      dirty = true
      if (timer !== undefined) clearTimeout(timer)
      timer = setTimeout(flush, debounceMs)
    },
    { deep: true },
  )

  if (typeof window !== 'undefined') {
    window.addEventListener('beforeunload', flush)
  }

  onScopeDispose(() => {
    flush()
    if (typeof window !== 'undefined') {
      window.removeEventListener('beforeunload', flush)
    }
  })

  return state as UnwrapRef<T>
}
