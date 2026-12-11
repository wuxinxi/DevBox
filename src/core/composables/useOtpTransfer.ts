import { ref } from 'vue'

// Secrets cross tool tabs only in memory, never via router query/history or browser storage.
const transfer = ref<{ target: 'totp' | 'qr'; value: string; mode?: 'generate' | 'scan' } | null>(null)
export function useOtpTransfer() {
  function send(target: 'totp' | 'qr', value: string, mode?: 'generate' | 'scan') { transfer.value = { target, value, mode } }
  function take(target: 'totp' | 'qr') {
    if (transfer.value?.target !== target) return null
    const value = transfer.value
    transfer.value = null
    return value
  }
  return { send, take }
}
