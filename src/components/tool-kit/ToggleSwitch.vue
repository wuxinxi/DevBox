<script setup lang="ts">
defineProps<{ modelValue: boolean; label: string }>()
const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>()
</script>

<template>
  <button
    class="group flex items-center gap-2 text-[0.8125rem] text-ink-2 transition-colors hover:text-ink"
    role="switch"
    :aria-checked="modelValue"
    @click="emit('update:modelValue', !modelValue)"
  >
    <span
      class="relative h-5 w-9 rounded-full transition-colors"
      :class="modelValue ? 'bg-accent-fill' : 'bg-line-2'"
    >
      <span
        class="absolute top-0.5 h-4 w-4 rounded-full shadow transition-all bg-(--switch-knob)"
        :class="modelValue ? 'left-[18px]' : 'left-0.5'"
      />
    </span>
    {{ label }}
  </button>
</template>