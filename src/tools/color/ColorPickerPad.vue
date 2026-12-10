<script setup lang="ts">
import { computed, ref } from 'vue'
import { hsvToRgb, toHex, type Hsva } from './colorMath'

const props = defineProps<{
  modelValue: Hsva
}>()

const emit = defineEmits<{
  'update:modelValue': [value: Hsva]
}>()

const svRef = ref<HTMLElement>()
const hueRef = ref<HTMLElement>()
const alphaRef = ref<HTMLElement>()

const pureHueHex = computed(() => {
  const [r, g, b] = hsvToRgb(props.modelValue.h, 100, 100)
  return toHex(r, g, b)
})

const currentSolidHex = computed(() => {
  const [r, g, b] = hsvToRgb(props.modelValue.h, props.modelValue.s, props.modelValue.v)
  return toHex(r, g, b)
})

function updateSv(e: PointerEvent) {
  const el = svRef.value
  if (!el) return
  const rect = el.getBoundingClientRect()
  const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
  const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height))
  emit('update:modelValue', {
    ...props.modelValue,
    s: Math.round(x * 100),
    v: Math.round((1 - y) * 100),
  })
}

function updateHue(e: PointerEvent) {
  const el = hueRef.value
  if (!el) return
  const rect = el.getBoundingClientRect()
  const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
  emit('update:modelValue', {
    ...props.modelValue,
    h: Math.round(x * 359),
  })
}

function updateAlpha(e: PointerEvent) {
  const el = alphaRef.value
  if (!el) return
  const rect = el.getBoundingClientRect()
  const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
  emit('update:modelValue', {
    ...props.modelValue,
    a: Math.round(x * 100) / 100,
  })
}

function startDrag(e: PointerEvent, updater: (ev: PointerEvent) => void) {
  e.preventDefault()
  const target = e.currentTarget as HTMLElement
  target.setPointerCapture(e.pointerId)
  updater(e)
  const onMove = (ev: PointerEvent) => updater(ev)
  const onUp = () => {
    target.removeEventListener('pointermove', onMove)
    target.removeEventListener('pointerup', onUp)
    target.removeEventListener('pointercancel', onUp)
  }
  target.addEventListener('pointermove', onMove)
  target.addEventListener('pointerup', onUp)
  target.addEventListener('pointercancel', onUp)
}
</script>

<template>
  <div class="space-y-3 select-none">
    <!-- 2D Saturation / Value Canvas -->
    <div
      ref="svRef"
      class="relative h-44 w-full cursor-crosshair overflow-hidden rounded-xl border border-line-2 shadow-inner touch-none"
      :style="{ backgroundColor: pureHueHex }"
      @pointerdown="startDrag($event, updateSv)"
    >
      <div class="pointer-events-none absolute inset-0 bg-gradient-to-r from-white to-transparent" />
      <div class="pointer-events-none absolute inset-0 bg-gradient-to-t from-black to-transparent" />
      <div
        class="pointer-events-none absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1.5px_rgba(0,0,0,0.45),0_2px_6px_rgba(0,0,0,0.35)]"
        :style="{
          left: `${modelValue.s}%`,
          top: `${100 - modelValue.v}%`,
          backgroundColor: currentSolidHex,
        }"
      />
    </div>

    <!-- Hue Bar -->
    <div class="flex items-center gap-3">
      <span class="w-6 shrink-0 font-mono text-[0.6875rem] uppercase text-ink-3">H</span>
      <div
        ref="hueRef"
        class="relative h-3.5 flex-1 cursor-ew-resize rounded-full border border-line touch-none"
        style="background: linear-gradient(to right, #ff0000 0%, #ffff00 17%, #00ff00 33%, #00ffff 50%, #0000ff 67%, #ff00ff 83%, #ff0000 100%)"
        @pointerdown="startDrag($event, updateHue)"
      >
        <div
          class="pointer-events-none absolute top-1/2 h-4.5 w-4.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.35),0_1px_4px_rgba(0,0,0,0.3)]"
          :style="{ left: `${(modelValue.h / 360) * 100}%`, backgroundColor: pureHueHex }"
        />
      </div>
      <span class="w-9 shrink-0 text-right font-mono text-[0.6875rem] text-ink-2">{{ modelValue.h }}°</span>
    </div>

    <!-- Alpha Bar -->
    <div class="flex items-center gap-3">
      <span class="w-6 shrink-0 font-mono text-[0.6875rem] uppercase text-ink-3">A</span>
      <div
        ref="alphaRef"
        class="color-checker relative h-3.5 flex-1 cursor-ew-resize rounded-full border border-line touch-none"
        @pointerdown="startDrag($event, updateAlpha)"
      >
        <div
          class="pointer-events-none absolute inset-0 rounded-full"
          :style="{ background: `linear-gradient(to right, transparent, ${currentSolidHex})` }"
        />
        <div
          class="pointer-events-none absolute top-1/2 h-4.5 w-4.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.35),0_1px_4px_rgba(0,0,0,0.3)]"
          :style="{ left: `${modelValue.a * 100}%`, backgroundColor: currentSolidHex }"
        />
      </div>
      <span class="w-9 shrink-0 text-right font-mono text-[0.6875rem] text-ink-2">{{ Math.round(modelValue.a * 100) }}%</span>
    </div>
  </div>
</template>

<style scoped>
.color-checker {
  background-image:
    linear-gradient(45deg, var(--line) 25%, transparent 25%),
    linear-gradient(-45deg, var(--line) 25%, transparent 25%),
    linear-gradient(45deg, transparent 75%, var(--line) 75%),
    linear-gradient(-45deg, transparent 75%, var(--line) 75%);
  background-size: 8px 8px;
  background-position: 0 0, 0 4px, 4px -4px, -4px 0;
}
</style>
