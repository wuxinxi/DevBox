import { createRouter, createWebHistory } from 'vue-router'
import HomeView from '@/views/HomeView.vue'
import ToolView from '@/views/ToolView.vue'
import { getTool } from '@/core/registry/tools'
import { applyHomeSeo, applyToolSeo } from '@/core/seo/head'

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'home', component: HomeView },
    { path: '/tool/:id', name: 'tool', component: ToolView },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
  scrollBehavior() {
    return { top: 0 }
  },
})

router.afterEach((to) => {
  if (to.name === 'tool') {
    const id = String(to.params.id ?? '')
    const tool = getTool(id)
    if (tool) {
      applyToolSeo(tool)
      return
    }
  }
  applyHomeSeo()
})
