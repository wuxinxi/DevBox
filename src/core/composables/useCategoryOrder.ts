import { computed } from 'vue'
import { activeCategories } from '@/core/registry/tools'
import { usePersisted } from './usePersisted'

const store = usePersisted('category-order', { order: [] as string[] })

export function useCategoryOrder() {
  const ordered = computed(() => {
    const active = activeCategories()
    const idx = new Map(store.order.map((id, i) => [id, i]))
    return [...active].sort(
      (a, b) => (idx.get(a.id) ?? 999) - (idx.get(b.id) ?? 999) || a.order - b.order,
    )
  })
  function setOrder(ids: string[]) {
    store.order = ids
  }
  return { ordered, setOrder, savedOrder: store.order }
}