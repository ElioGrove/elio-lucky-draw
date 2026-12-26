<script setup lang="ts">
import { colorInputHex, isHex, isRgbOrRgba, replaceColorRgb } from '@/utils/color'

defineProps<{ label: string }>()
const color = defineModel<string>({ required: true })

function pick(event: Event) {
  color.value = replaceColorRgb(color.value, (event.target as HTMLInputElement).value)
}

function commit(event: Event) {
  const input = event.target as HTMLInputElement
  const value = input.value.trim()
  if (isHex(value) || (isRgbOrRgba(value) && CSS.supports('color', value)))
    color.value = value
  input.value = color.value
}
</script>

<template>
  <div class="config-field">
    <span class="label"><span class="label-text">{{ label }}</span></span>
    <div class="flex items-center gap-3 rounded-lg border border-zinc-200 px-3 py-2 focus-within:border-indigo-500">
      <input
        type="color" :aria-label="label" :value="colorInputHex(color)"
        class="h-7 w-9 shrink-0 cursor-pointer bg-transparent" @input="pick"
      >
      <input
        type="text" :aria-label="`${label} HEX / RGB`" :value="color" spellcheck="false"
        class="w-full min-w-0 bg-transparent font-mono text-xs text-zinc-600 outline-none"
        @change="commit" @keydown.enter.prevent="commit"
      >
    </div>
  </div>
</template>
