import { usePersisted } from './usePersisted'

const state = usePersisted<{ ids: string[] }>('favorites', { ids: [] })

export function useFavorites() {
  function isFavorite(id: string) {
    return state.ids.includes(id)
  }
  function toggleFavorite(id: string) {
    const i = state.ids.indexOf(id)
    if (i >= 0) state.ids.splice(i, 1)
    else state.ids.push(id)
  }
  return { favorites: state.ids, isFavorite, toggleFavorite }
}