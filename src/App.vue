<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { RouterView } from 'vue-router'
import SidebarNav from '@/components/layout/SidebarNav.vue'
import TopBar from '@/components/layout/TopBar.vue'
import CommandPalette from '@/components/layout/CommandPalette.vue'
import ToastHost from '@/components/layout/ToastHost.vue'

const sidebarOpen = ref(false)
const paletteOpen = ref(false)

function onKeydown(e: KeyboardEvent) {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault()
    paletteOpen.value = !paletteOpen.value
  }
}

onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
</script>

<template>
  <SidebarNav :open="sidebarOpen" @close="sidebarOpen = false" @open-palette="paletteOpen = true" />
  <div class="flex min-h-screen flex-col lg:pl-64">
    <TopBar @open-sidebar="sidebarOpen = true" @open-palette="paletteOpen = true" />
    <main class="flex-1 px-4 py-6 sm:px-6 lg:px-8">
      <RouterView v-slot="{ Component }">
        <Transition name="fade-slide" mode="out-in">
          <component :is="Component" />
        </Transition>
      </RouterView>
    </main>
    <footer class="border-t border-line px-6 py-4 text-center font-mono text-[11px] text-ink-3">
      DevBox · 开发者工具箱 · 所有转换均在浏览器本地完成
    </footer>
  </div>
  <CommandPalette :open="paletteOpen" @close="paletteOpen = false" />
  <ToastHost />
</template>