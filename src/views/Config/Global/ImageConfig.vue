<script setup lang='ts'>
import type { IImage } from '@/types/storeType'
import { storeToRefs } from 'pinia'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import ConfirmDialog from '@/components/ConfirmDialog/index.vue'
import ImageSync from '@/components/ImageSync/index.vue'
import { useStorageFeedback } from '@/hooks/useStorageFeedback'
import useStore from '@/store'
import { readFileData } from '@/utils/file'
import { imageDbStore } from '@/utils/mediaStore'

const { t } = useI18n()
const { storageError, busy, run } = useStorageFeedback()
const globalConfig = useStore().globalConfig
const prizeConfig = useStore().prizeConfig
const { getImageList: localImageList, getBackground: backgroundImage } = storeToRefs(globalConfig)
const { getPrizeConfig: prizeList, getTemporaryPrize: temporaryPrize } = storeToRefs(prizeConfig)

const confirmDialog = ref<InstanceType<typeof ConfirmDialog>>()
const limitType = ref('image/*')
const imgUploadToast = ref(0) // 0是不显示，1是成功，2是失败,3是不是图片,4是超限
const maxImageFileSize = 10 * 1024 * 1024
let toastTimer: ReturnType<typeof setTimeout> | undefined

const usedImageIds = computed(() => {
  const ids = new Set<string>()
  if (backgroundImage.value?.id)
    ids.add(String(backgroundImage.value.id))
  for (const prize of [...prizeList.value, temporaryPrize.value]) {
    if (prize.picture?.id)
      ids.add(String(prize.picture.id))
  }
  return ids
})

function formatImageName(name: string): string {
  return name.replace(/^\d+\+/, '')
}

function isImageInUse(item: IImage): boolean {
  return usedImageIds.value.has(String(item.id))
}

async function handleFileChange(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file || busy.value) {
    return
  }
  if (!file.type.startsWith('image/')) {
    imgUploadToast.value = 3
    input.value = ''
    return
  }
  if (file.size > maxImageFileSize) {
    imgUploadToast.value = 4
    input.value = ''
    return
  }

  try {
    await run(async () => {
      const { dataUrl, fileName } = await readFileData(file)
      await imageDbStore.setItem(`${new Date().getTime().toString()}+${fileName}`, dataUrl)
      await getImageDbStore()
    })
    imgUploadToast.value = 1
  }
  catch (error) {
    console.error('Failed to store image', error)
    imgUploadToast.value = 2
  }
  finally {
    input.value = ''
  }
}

async function getImageDbStore() {
  const keys = await imageDbStore.keys()
  const existingImageIds = new Set(localImageList.value.map(item => item.id))
  for (const key of keys) {
    if (existingImageIds.has(key)) {
      continue
    }
    globalConfig.addImage({
      id: key,
      name: key,
      url: 'Storage',
    })
  }
}

function confirmRemoveImage(item: IImage) {
  const displayName = formatImageName(item.name)
  const msg = isImageInUse(item)
    ? t('dialog.deleteUsedImage', { name: displayName })
    : t('dialog.deleteImage', { name: displayName })
  confirmDialog.value?.open(
    msg,
    async () => {
      await removeImage(item)
    },
    { title: t('button.delete'), confirmText: t('button.delete'), variant: 'error' },
  )
}

async function removeImage(item: IImage) {
  try {
    await run(async () => {
      if (item.url === 'Storage')
        await imageDbStore.removeItem(item.id)
      globalConfig.removeImage(item.id)
      for (const prize of [...prizeConfig.prizeConfig.prizeList, prizeConfig.prizeConfig.currentPrize, prizeConfig.prizeConfig.temporaryPrize]) {
        if (String(prize.picture.id) === String(item.id))
          prize.picture = { id: '', name: '', url: '' }
      }
      if (String(globalConfig.getBackground.id) === String(item.id))
        globalConfig.setBackground({})
    })
  }
  catch { /* Keep the list entry so deletion can be retried. */ }
}

onMounted(() => {
  void run(getImageDbStore).catch(() => {})
})
watch(() => imgUploadToast.value, (val) => {
  if (val !== 0) {
    clearTimeout(toastTimer)
    toastTimer = setTimeout(() => {
      imgUploadToast.value = 0
    }, 2500)
  }
})
onUnmounted(() => clearTimeout(toastTimer))
</script>

<template>
  <div class="config-page">
    <div class="toast toast-top toast-end z-40">
      <div v-if="imgUploadToast === 2" class="alert alert-error text-sm">
        <span>{{ t('error.uploadFail') }}</span>
      </div>
      <div v-if="imgUploadToast === 1" class="alert alert-success text-sm">
        <span>{{ t('error.uploadSuccess') }}</span>
      </div>
      <div v-if="imgUploadToast === 3" class="alert alert-error text-sm">
        <span>{{ t('error.notImage') }}</span>
      </div>
      <div v-if="imgUploadToast === 4" class="alert alert-error text-sm">
        <span>{{ t('error.fileTooLarge', { size: 10 }) }}</span>
      </div>
    </div>

    <div class="config-toolbar justify-between">
      <div class="flex flex-wrap items-center gap-2.5">
        <label for="image-upload" class="btn btn-primary btn-sm cursor-pointer" :class="{ 'btn-disabled': busy }">
          {{ t('button.upload') }}
        </label>
        <input id="image-upload" type="file" class="hidden" :accept="limitType" :disabled="busy" @change="handleFileChange">
        <span v-if="busy" class="loading loading-spinner loading-sm text-primary" />
      </div>
      <span class="text-sm text-base-content/60">{{ t('admin.itemCount', { count: localImageList.length }) }}</span>
    </div>

    <p class="m-0 text-xs text-base-content/60">
      {{ t('admin.mediaUi.imageHint') }}
    </p>
    <p v-if="storageError" role="alert" class="alert alert-error text-sm">
      {{ storageError }}
    </p>

    <section class="config-section">
      <header class="config-section-header">
        <h2 class="config-section-title">
          {{ t('admin.section.list') }}
        </h2>
      </header>
      <div v-if="localImageList.length === 0" class="config-empty">
        <p class="m-0 max-w-md leading-6">
          {{ t('admin.mediaUi.imageEmptyHint') }}
        </p>
      </div>
      <ul v-else class="m-0 grid grid-cols-1 gap-4 p-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        <li
          v-for="item in localImageList" :key="item.id"
          class="flex flex-col overflow-hidden rounded-xl border border-base-content/10 bg-base-100 transition-shadow hover:shadow-sm"
        >
          <div class="relative aspect-[16/10] w-full overflow-hidden bg-base-200/70">
            <ImageSync :img-item="item" class="h-full w-full !rounded-none object-cover" />
            <span v-if="isImageInUse(item)" class="badge badge-primary badge-sm absolute top-2 left-2 shadow-sm">
              {{ t('admin.inUse') }}
            </span>
          </div>
          <div class="flex items-center justify-between gap-2 p-3">
            <div class="min-w-0">
              <p class="m-0 truncate text-sm font-medium" :title="formatImageName(item.name)">
                {{ formatImageName(item.name) }}
              </p>
              <p class="m-0 mt-0.5 text-xs text-base-content/50">
                {{ item.url === 'Storage' ? t('admin.localFile') : t('admin.defaultAsset') }}
              </p>
            </div>
            <button type="button" class="btn btn-error btn-outline btn-xs shrink-0" :disabled="busy" @click="confirmRemoveImage(item)">
              {{ t('button.delete') }}
            </button>
          </div>
        </li>
      </ul>
    </section>

    <ConfirmDialog ref="confirmDialog" />
  </div>
</template>

<style lang='scss' scoped></style>
