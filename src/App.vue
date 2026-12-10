<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterView, useRoute } from 'vue-router'
import SidebarNav from '@/components/layout/SidebarNav.vue'
import TopBar from '@/components/layout/TopBar.vue'
import ToolTabBar from '@/components/layout/ToolTabBar.vue'
import CommandPalette from '@/components/layout/CommandPalette.vue'
import SettingsDrawer from '@/components/layout/SettingsDrawer.vue'
import AuthorModal from '@/components/layout/AuthorModal.vue'
import ToastHost from '@/components/layout/ToastHost.vue'
import { useSettings } from '@/core/composables/useSettings'
import { useToolTabs } from '@/core/composables/useToolTabs'

const route = useRoute()
const { settings, toggleSidebar } = useSettings()
const { recordRoute } = useToolTabs()
const sidebarOpen = ref(false)
const paletteOpen = ref(false)
const settingsOpen = ref(false)
const authorOpen = ref(false)

watch(
  () => route.fullPath,
  (path) => recordRoute(path),
  { immediate: true },
)

function onKeydown(e: KeyboardEvent) {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault()
    paletteOpen.value = !paletteOpen.value
  } else if ((e.metaKey || e.ctrlKey) && e.key === ',') {
    e.preventDefault()
    settingsOpen.value = !settingsOpen.value
  } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') {
    e.preventDefault()
    toggleSidebar()
  }
}

onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
</script>

<template>
  <SidebarNav
    :open="sidebarOpen"
    :collapsed="settings.sidebarCollapsed"
    @close="sidebarOpen = false"
    @toggle-collapse="toggleSidebar"
    @open-palette="paletteOpen = true"
    @open-author="authorOpen = true"
  />
  <div
    class="flex min-h-screen flex-col transition-[padding] duration-250"
    :class="settings.sidebarCollapsed ? 'lg:pl-0' : 'lg:pl-64'"
  >
    <TopBar
      :sidebar-collapsed="settings.sidebarCollapsed"
      @open-sidebar="sidebarOpen = true"
      @toggle-sidebar="toggleSidebar"
      @open-palette="paletteOpen = true"
      @open-settings="settingsOpen = true"
    />
    <ToolTabBar />
    <main class="flex-1 px-4 py-6 sm:px-6 lg:px-8">
      <RouterView v-slot="{ Component }">
        <Transition name="fade-slide" mode="out-in">
          <KeepAlive include="ToolView">
            <component :is="Component" />
          </KeepAlive>
        </Transition>
      </RouterView>
    </main>
    <footer class="border-t border-line px-6 py-4 text-center font-mono text-[0.6875rem] text-ink-3">
      DevBox · Made by
      <button
        class="font-medium text-ink-2 underline decoration-line-2 underline-offset-4 transition-colors hover:text-accent-ink hover:decoration-accent"
        @click="authorOpen = true"
      >
        唐人的 Console
      </button>
      · 所有转换均在浏览器本地完成
    </footer>
  </div>
  <CommandPalette :open="paletteOpen" @close="paletteOpen = false" />
  <SettingsDrawer :open="settingsOpen" @close="settingsOpen = false" />
  <AuthorModal :open="authorOpen" @close="authorOpen = false" />
  <ToastHost />
</template>