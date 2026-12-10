<script setup lang="ts">
import { onBeforeUnmount, onMounted } from 'vue'
import { ExternalLink, QrCode, X } from 'lucide-vue-next'

const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{ close: [] }>()

function onKeydown(e: KeyboardEvent) {
  if (props.open && e.key === 'Escape') {
    emit('close')
  }
}

onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
</script>

<template>
  <Teleport to="body">
    <Transition name="fade-slide">
      <div
        v-if="open"
        class="fixed inset-0 z-50 flex items-center justify-center bg-overlay px-4 backdrop-blur-sm"
        @click.self="emit('close')"
      >
        <div class="relative w-full max-w-sm overflow-hidden rounded-2xl border border-line bg-surface p-6 text-center shadow-lift">
          <button
            class="absolute right-3.5 top-3.5 rounded-lg p-1.5 text-ink-3 transition-colors hover:bg-surface-2 hover:text-ink"
            title="关闭 (Esc)"
            @click="emit('close')"
          >
            <X :size="16" />
          </button>

          <div class="mx-auto mb-3 inline-flex items-center gap-1.5 rounded-full border border-accent/25 bg-accent-soft px-3 py-1 font-mono text-[0.6875rem] font-medium text-accent-ink">
            <QrCode :size="12" />
            微信公众号
          </div>

          <h3 class="font-display text-[1.1875rem] font-bold tracking-tight text-ink">
            唐人的 Console
          </h3>
          <p class="mt-1.5 text-[0.7813rem] leading-relaxed text-ink-2">
            专注开发者效率工具、全栈实践与技术干货分享，欢迎微信扫码关注、交流或反馈新工具需求。
          </p>

          <div class="mx-auto my-5 w-48 rounded-2xl border border-line bg-white p-2.5 shadow-card">
            <img
              src="/wechat-qr.jpg"
              alt="唐人的 Console 微信公众号二维码"
              class="h-full w-full rounded-xl object-contain"
            />
          </div>

          <div class="flex items-center justify-center gap-3 border-t border-line pt-4">
            <a
              href="https://github.com/wuxinxi/DevBox"
              target="_blank"
              rel="noopener noreferrer"
              class="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface-2 px-3 py-1.5 font-mono text-[0.75rem] font-medium text-ink-2 transition-colors hover:border-accent/40 hover:text-accent-ink"
            >
              GitHub 仓库
              <ExternalLink :size="12" />
            </a>
            <button
              class="rounded-lg border border-line bg-surface px-3 py-1.5 text-[0.75rem] font-medium text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink"
              @click="emit('close')"
            >
              关闭
            </button>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>
