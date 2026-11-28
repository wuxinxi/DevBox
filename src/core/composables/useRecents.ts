import { usePersisted } from './usePersisted'

const MAX = 8
const state = usePersisted<{ ids: string[] }>('recents', { ids: [] })

export function useRecents() {
  function recordVisit(id: string) {
    const i = state.ids.indexOf(id)
    if (i >= 0) state.ids.splice(i, 1)
    state.ids.unshift(id)
    if (state.ids.length > MAX) state.ids.length = MAX
  }
  return { recents: state.ids, recordVisit }
}