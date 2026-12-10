import { createApp } from 'vue'
import App from './App.vue'
import { router } from './router'
import { initSettings } from './core/composables/useSettings'
import './styles/main.css'

initSettings()
createApp(App).use(router).mount('#app')