<script lang="ts" setup>
import { computed } from 'vue'

const props = defineProps({
  prefix: {
    type: String,
    default: 'icon',
  },
  name: {
    type: String,
    required: true,
  },
  color: {
    type: String,
    default: '',
  },
  size: {
    type: String,
    default: '24px',
  },
})

const symbolId = computed(() => `#${props.prefix}-${props.name}`)
</script>

<template>
  <svg
    aria-hidden="true"
    class="svg-icon"
    :width="props.size"
    :height="props.size"
    :style="props.color ? { color: props.color } : undefined"
  >
    <use :href="symbolId" />
  </svg>
</template>

<style scoped>
.svg-icon {
  display: inline-block;
  fill: currentColor;
}
</style>
