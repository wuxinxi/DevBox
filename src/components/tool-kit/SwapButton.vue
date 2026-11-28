<script setup lang="ts">
import { ArrowDownUp } from 'lucide-vue-next'

const emit = defineEmits<{ swap: [] }>()
</script>

<template>
  <div class="flex items-center justify-center lg:w-10">
    <button
      class="group flex h-9 w-9 items-center justify-center rounded-full border border-line bg-surface text-ink-2 shadow-card transition-all hover:border-accent hover:text-accent active:scale-90"
      title="交换输入 / 输出"
      @click="emit('swap')"
    >
      <ArrowDownUp :size="15" class="transition-transform group-hover:rotate-180 lg:rotate-90 lg:group-hover:rotate-270" />
    </button>
  </div>
</template>