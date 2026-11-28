import { reactive, watch } from 'vue'
import type { UnwrapRef } from 'vue'
import { loadPersisted, savePersisted } from '@/core/storage/persisted'

export function usePersisted<T extends object>(key: string, defaults: T): UnwrapRef<T> {
  const state = reactive({ ...defaults, ...loadPersisted<Partial<T>>(key, {}) })
  watch(state, (v) => savePersisted(key, v), { deep: true })
  return state as UnwrapRef<T>
}