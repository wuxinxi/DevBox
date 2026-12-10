<script setup lang="ts">
import { CheckCircle2, AlertCircle } from 'lucide-vue-next'
import { useToast } from '@/core/composables/useToast'

const { toasts } = useToast()
</script>

<template>
  <Teleport to="body">
    <div class="pointer-events-none fixed bottom-5 left-1/2 z-[60] flex -translate-x-1/2 flex-col items-center gap-2">
      <div
        v-for="t in toasts"
        :key="t.id"
        class="toast-in flex items-center gap-2 rounded-xl border px-4 py-2.5 text-[0.8125rem] font-medium shadow-lift"
        :class="
          t.kind === 'success'
            ? 'border-success/30 bg-surface text-ink'
            : 'border-danger/40 bg-danger-soft text-danger'
        "
      >
        <CheckCircle2 v-if="t.kind === 'success'" :size="15" class="text-success" />
        <AlertCircle v-else :size="15" />
        {{ t.message }}
      </div>
    </div>
  </Teleport>
</template>