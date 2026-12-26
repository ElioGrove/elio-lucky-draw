<script setup lang='ts'>
import type { PropType } from 'vue'
import type { IImage } from '@/types/storeType'
import { onUnmounted, ref, watch } from 'vue'
import { displayAssetUrl, imageDbStore } from '@/utils/mediaStore'

const props = defineProps({
  imgItem: {
    type: Object as PropType<Partial<Omit<IImage, 'id'>> & { id?: string | number }>,
    default: () => ({}),
  },
})

const imgUrl = ref('')
let request = 0

async function getImageStoreItem(item: Partial<Omit<IImage, 'id'>> & { id?: string | number }): Promise<string> {
  if (item.url === 'Storage') {
    const key = String(item.id ?? '')
    return (await imageDbStore.getItem<string>(key)) ?? ''
  }
  return displayAssetUrl(item.url ?? '')
}

watch(() => [props.imgItem.id, props.imgItem.url], async () => {
  const current = ++request
  imgUrl.value = ''
  try {
    const image = await getImageStoreItem(props.imgItem)
    if (current === request)
      imgUrl.value = image || ''
  }
  catch {
    if (current === request)
      imgUrl.value = ''
  }
}, { immediate: true })
onUnmounted(() => request++)
</script>

<template>
  <img :src="imgUrl || undefined" alt="Image" class="object-cover h-full rounded-xl">
</template>

<style lang='scss' scoped>

</style>
