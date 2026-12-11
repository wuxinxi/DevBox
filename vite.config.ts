import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath, URL } from 'node:url'
import { viteSeoPlugin } from './scripts/viteSeoPlugin'

export default defineConfig({
  plugins: [vue(), tailwindcss(), viteSeoPlugin()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
  },
  optimizeDeps: {
    include: ['qrcode', 'jsqr'],
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return
          if (id.includes('/vue/') || id.includes('/@vue/') || id.includes('/vue-router/')) {
            return 'vendor-vue'
          }
          if (
            (id.includes('/@codemirror/') && !id.includes('/@codemirror/lang-')) ||
            id.includes('/codemirror/') ||
            id.includes('/@lezer/common') ||
            id.includes('/@lezer/highlight') ||
            id.includes('/@lezer/lr')
          ) {
            return 'vendor-codemirror'
          }
          if (id.includes('/lucide-vue-next/')) {
            return 'vendor-icons'
          }
        },
      },
    },
  },
})
