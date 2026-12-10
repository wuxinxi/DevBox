<script setup lang="ts">
withDefaults(
  defineProps<{
    options: { value: string; label: string }[]
    modelValue: string
    disabled?: boolean
  }>(),
  { disabled: false },
)

const emit = defineEmits<{ 'update:modelValue': [value: string] }>()
</script>

<template>
  <div
    class="inline-flex rounded-lg border border-line bg-surface-2 p-0.5 transition-opacity dark:bg-surface"
    :class="disabled ? 'pointer-events-none opacity-40' : ''"
  >
    <button
      v-for="opt in options"
      :key="opt.value"
      :disabled="disabled"
      class="rounded-md px-3.5 py-1.5 text-[0.8125rem] font-medium transition-all"
      :class="
        modelValue === opt.value
          ? 'bg-surface text-accent-ink shadow-card dark:bg-surface-2 dark:text-ink'
          : 'text-ink-2 hover:text-ink'
      "
      @click="emit('update:modelValue', opt.value)"
    >
      {{ opt.label }}
    </button>
  </div>
</template>