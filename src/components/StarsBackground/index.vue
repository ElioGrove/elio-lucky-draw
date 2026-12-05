<script setup lang="ts">
import { useElementSize } from '@vueuse/core'
import Sparticles from 'sparticles'
import { onUnmounted, ref, shallowRef, watch } from 'vue'
import ImageSync from '@/components/ImageSync/index.vue'

interface SparticlesInstance {
  destroy: () => void
  setCanvasSize: (width: number, height: number) => void
}

const props = defineProps({
  homeBackground: {
    type: Object,
    default: () => ({
      id: '',
      name: '',
      url: '',
    }),
  },
})

const starRef = ref<HTMLElement | null>(null)
const sparticles = shallowRef<SparticlesInstance | null>(null)
const { width, height } = useElementSize(starRef)

const sparticlesOptions = {
  shape: 'star',
  parallax: 1.2,
  rotate: true,
  twinkle: true,
  speed: 10,
  count: 200,
}

function destroySparticles() {
  sparticles.value?.destroy()
  sparticles.value = null
}

function addSparticles(node: HTMLElement, canvasWidth: number, canvasHeight: number) {
  destroySparticles()
  const w = canvasWidth || node.clientWidth || window.innerWidth
  const h = canvasHeight || node.clientHeight || window.innerHeight
  sparticles.value = new Sparticles(node, sparticlesOptions, w, h)
}

function handleResize() {
  if (!starRef.value || !sparticles.value) {
    return
  }
  if (width.value && height.value) {
    sparticles.value.setCanvasSize(width.value, height.value)
  }
}

watch(starRef, (node) => {
  if (node) {
    addSparticles(node, width.value, height.value)
  }
  else {
    destroySparticles()
  }
})

watch([width, height], handleResize)

onUnmounted(() => {
  destroySparticles()
})
</script>

<template>
  <div v-if="homeBackground.url" class="home-background w-screen h-screen overflow-hidden">
    <ImageSync :img-item="props.homeBackground" class="w-full h-full !rounded-none" alt="" />
  </div>
  <div v-else ref="starRef" class="w-screen h-screen overflow-hidden" />
</template>

<style lang="scss" scoped>
</style>
