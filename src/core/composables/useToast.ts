import { reactive } from 'vue'

export interface Toast {
  id: number
  message: string
  kind: 'success' | 'error'
}

const toasts = reactive<Toast[]>([])
let nextId = 0

export function useToast() {
  function toast(message: string, kind: Toast['kind'] = 'success') {
    const id = nextId++
    toasts.push({ id, message, kind })
    setTimeout(() => {
      const i = toasts.findIndex((t) => t.id === id)
      if (i >= 0) toasts.splice(i, 1)
    }, 2200)
  }
  return { toasts, toast }
}