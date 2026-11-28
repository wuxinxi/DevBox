const PREFIX = 'devbox:v1:'
const MAX_PERSIST_BYTES = 512 * 1024 // 512 KB per key

export function loadPersisted<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(PREFIX + key)
    if (raw === null) return fallback
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

export function savePersisted(key: string, value: unknown): void {
  try {
    const serialized = JSON.stringify(value)
    if (serialized.length > MAX_PERSIST_BYTES) return
    localStorage.setItem(PREFIX + key, serialized)
  } catch {
    // storage full or unavailable — tools keep working in-memory
  }
}
