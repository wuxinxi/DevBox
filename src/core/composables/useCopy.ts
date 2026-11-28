import { ref } from 'vue'
import { useToast } from './useToast'

export function useCopy() {
  const copied = ref(false)
  const { toast } = useToast()
  let timer: ReturnType<typeof setTimeout> | undefined

  async function copy(text: string, label = '已复制到剪贴板') {
    if (!text) return
    try {
      await navigator.clipboard.writeText(text)
      copied.value = true
      clearTimeout(timer)
      timer = setTimeout(() => (copied.value = false), 1600)
      toast(label)
    } catch {
      toast('复制失败，请手动选择复制', 'error')
    }
  }

  return { copied, copy }
}