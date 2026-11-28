<script setup lang="ts">
import { computed, defineAsyncComponent, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { getTool } from '@/core/registry/tools'
import { useRecents } from '@/core/composables/useRecents'

const route = useRoute()
const router = useRouter()
const { recordVisit } = useRecents()

const tool = computed(() => {
  const id = route.params.id
  return typeof id === 'string' ? getTool(id) : undefined
})

const ToolComponent = computed(() =>
  tool.value ? defineAsyncComponent(tool.value.component) : null,
)

watch(
  tool,
  (t) => {
    if (!t) {
      router.replace('/')
      return
    }
    recordVisit(t.id)
    document.title = `${t.name} · DevBox`
  },
  { immediate: true },
)
</script>

<template>
  <div class="mx-auto max-w-6xl">
    <component :is="ToolComponent" v-if="ToolComponent" :key="tool!.id" />
  </div>
</template>