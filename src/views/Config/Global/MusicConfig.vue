<script setup lang='ts'>
import type { IMusic } from '@/types/storeType'
import { storeToRefs } from 'pinia'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import ConfirmDialog from '@/components/ConfirmDialog/index.vue'
import { useStorageFeedback } from '@/hooks/useStorageFeedback'

import useStore from '@/store'
import { readFileData } from '@/utils/file'
import { audioDbStore } from '@/utils/mediaStore'
import { isBundledMusic } from '@/utils/music'

const { t } = useI18n()
const { storageError, busy, run } = useStorageFeedback()
const confirmDialog = ref<InstanceType<typeof ConfirmDialog>>()
const audioUploadToast = ref(0) // 0是不显示，1是成功，2是失败,3是不是音频,4是超限
const maxAudioFileSize = 50 * 1024 * 1024
let toastTimer: ReturnType<typeof setTimeout> | undefined
const globalConfig = useStore().globalConfig

const { getMusicList: localMusicList, getCurrentMusic: currentMusic, getMusicVolume: musicVolume, getMusicMuted: musicMuted } = storeToRefs(globalConfig)
const muted = computed(() => musicMuted.value || musicVolume.value === 0)
const limitType = ref('audio/*')

function formatTrackName(name: string): string {
  return name.replace(/^\d+\+/, '')
}

function isTrackPlaying(item: IMusic): boolean {
  return currentMusic.value.item?.id === item.id && !currentMusic.value.paused
}

function changeVolume(event: Event) {
  globalConfig.setMusicVolume(Number((event.target as HTMLInputElement).value))
  globalConfig.setMusicMuted(false)
}

function toggleMute() {
  if (muted.value) {
    if (musicVolume.value === 0)
      globalConfig.setMusicVolume(100)
    globalConfig.setMusicMuted(false)
  }
  else {
    globalConfig.setMusicMuted(true)
  }
}

function togglePlay(item: IMusic) {
  if (isTrackPlaying(item)) {
    globalConfig.setCurrentMusic(item, true)
  }
  else {
    globalConfig.setCurrentMusic(item, false)
  }
}

function confirmDeleteMusic(item: IMusic) {
  confirmDialog.value?.open(
    t('dialog.deleteSingleMusic', { name: formatTrackName(item.name) }),
    async () => {
      await deleteMusic(item)
    },
    { title: t('button.delete'), confirmText: t('button.delete'), variant: 'error' },
  )
}

async function deleteMusic(item: IMusic) {
  try {
    await run(async () => {
      if (item.url === 'Storage')
        await audioDbStore.removeItem(item.name)
      globalConfig.removeMusic(item.id)
      if (globalConfig.currentMusic.item?.id === item.id)
        globalConfig.setCurrentMusic(localMusicList.value[0], true)
    })
  }
  catch { /* Keep the list entry so deletion can be retried. */ }
}

async function resetMusic() {
  await run(async () => {
    await audioDbStore.clear()
    globalConfig.resetMusicList()
    globalConfig.setCurrentMusic(localMusicList.value[0], true)
  })
}

async function deleteAll() {
  await run(async () => {
    await audioDbStore.clear()
    globalConfig.clearMusicList()
    globalConfig.setCurrentMusic(localMusicList.value[0], true)
  })
}

async function getMusicDbStore() {
  const keys = await audioDbStore.keys()
  const existingStorageKeys = new Set(
    localMusicList.value.filter(item => item.url === 'Storage').map(item => item.name),
  )
  for (const key of keys) {
    if (existingStorageKeys.has(key)) {
      continue
    }
    globalConfig.addMusic({
      id: key,
      name: key,
      url: 'Storage',
    })
  }
}

async function handleFileChange(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file || busy.value) {
    return
  }
  if (!file.type.startsWith('audio/')) {
    audioUploadToast.value = 3
    input.value = ''
    return
  }
  if (file.size > maxAudioFileSize) {
    audioUploadToast.value = 4
    input.value = ''
    return
  }

  try {
    await run(async () => {
      const { dataUrl, fileName } = await readFileData(file)
      await audioDbStore.setItem(`${new Date().getTime().toString()}+${fileName}`, dataUrl)
      await getMusicDbStore()
    })
    audioUploadToast.value = 1
  }
  catch (error) {
    console.error('Failed to store audio', error)
    audioUploadToast.value = 2
  }
  finally {
    input.value = ''
  }
}

onMounted(() => {
  void run(getMusicDbStore).catch(() => {})
})
watch(audioUploadToast, (value) => {
  if (value !== 0) {
    clearTimeout(toastTimer)
    toastTimer = setTimeout(() => {
      audioUploadToast.value = 0
    }, 2500)
  }
})
onUnmounted(() => clearTimeout(toastTimer))
</script>

<template>
  <div class="config-page">
    <div class="toast toast-top toast-end z-40">
      <div v-if="audioUploadToast === 2" class="config-notice config-notice-error shadow-md">
        <span>{{ t('error.uploadFail') }}</span>
      </div>
      <div v-if="audioUploadToast === 1" class="config-notice shadow-md">
        <span>{{ t('error.uploadSuccess') }}</span>
      </div>
      <div v-if="audioUploadToast === 3" class="config-notice config-notice-error shadow-md">
        <span>{{ t('error.notAudio') }}</span>
      </div>
      <div v-if="audioUploadToast === 4" class="config-notice config-notice-error shadow-md">
        <span>{{ t('error.fileTooLarge', { size: 50 }) }}</span>
      </div>
    </div>

    <div class="config-toolbar">
      <div class="flex flex-wrap items-center gap-3">
        <label for="music-upload" class="admin-btn admin-btn-primary" :class="{ 'is-disabled': busy }">
          {{ t('admin.addLocalMusic') }}
        </label>
        <input id="music-upload" type="file" class="hidden" :accept="limitType" :disabled="busy" @change="handleFileChange">
        <span class="text-xs text-zinc-500 tabular-nums">{{ t('admin.itemCount', { count: localMusicList.length }) }}</span>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <button
          type="button" class="admin-btn admin-btn-secondary" :disabled="busy"
          @click="confirmDialog?.open(t('dialog.resetMusic'), resetMusic, { title: t('button.reset'), variant: 'warning' })"
        >
          {{ t('button.reset') }}
        </button>
        <button
          type="button" class="admin-btn admin-btn-danger" :disabled="busy || localMusicList.length === 0"
          @click="confirmDialog?.open(t('dialog.deleteMusic', { count: localMusicList.length }), deleteAll, { title: t('button.allDelete'), confirmText: t('button.allDelete'), variant: 'error' })"
        >
          {{ t('button.allDelete') }}
        </button>
      </div>
    </div>

    <section class="config-section">
      <div class="config-section-body">
        <div class="flex flex-wrap items-center gap-3">
          <label for="music-volume" class="text-sm font-medium text-zinc-800">{{ t('admin.musicVolume') }}</label>
          <button
            type="button" class="admin-btn-icon"
            :aria-label="muted ? t('button.unmute') : t('button.mute')" :title="muted ? t('button.unmute') : t('button.mute')"
            :aria-pressed="muted" @click="toggleMute"
          >
            <svg aria-hidden="true" class="h-4 w-4" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M11 5 6 9H3v6h3l5 4V5Z" />
              <path v-if="muted" d="m17 9 5 6m0-6-5 6" />
              <path v-else d="M15.5 8.5a5 5 0 0 1 0 7m3-10a9 9 0 0 1 0 13" />
            </svg>
          </button>
          <input
            id="music-volume" type="range" min="0" max="100" step="1" :value="musicVolume"
            class="h-1.5 w-40 cursor-pointer accent-zinc-900 sm:w-56" :aria-valuetext="`${musicVolume}%`" @input="changeVolume"
          >
          <output for="music-volume" class="min-w-10 text-sm font-medium tabular-nums text-zinc-800">{{ musicVolume }}%</output>
          <span v-if="muted" class="rounded bg-zinc-100 px-2 py-0.5 text-xs font-medium text-zinc-600">{{ t('admin.mutedLabel') }}</span>
        </div>
        <p class="mb-0 mt-3 text-xs leading-5 text-zinc-500">
          {{ t('admin.mediaUi.musicHint') }} {{ t('admin.musicResetHint') }}
        </p>
      </div>
    </section>

    <p v-if="storageError" role="alert" class="config-notice config-notice-error m-0">
      {{ storageError }}
    </p>

    <section class="config-section">
      <div v-if="localMusicList.length === 0" class="config-empty">
        <p class="m-0">
          {{ t('table.noneData') }}
        </p>
        <button type="button" class="admin-btn admin-btn-secondary mt-2" :disabled="busy" @click="confirmDialog?.open(t('dialog.resetMusic'), resetMusic, { title: t('button.reset'), variant: 'warning' })">
          {{ t('button.reset') }}
        </button>
      </div>
      <ul v-else class="m-0 p-0">
        <li
          v-for="item in localMusicList" :key="item.id" class="config-list-row transition-colors"
          :class="isTrackPlaying(item) ? 'bg-zinc-50' : ''"
        >
          <div class="min-w-0">
            <div class="flex items-center gap-2">
              <p class="m-0 truncate text-sm font-medium text-zinc-900" :title="formatTrackName(item.name)">
                {{ formatTrackName(item.name) }}
              </p>
              <span v-if="isTrackPlaying(item)" class="rounded bg-zinc-900 px-1.5 py-0.5 text-[11px] font-medium text-white shrink-0">
                {{ t('admin.playing') }}
              </span>
            </div>
            <p class="mb-0 mt-0.5 text-xs text-zinc-500">
              {{ item.url === 'Storage' ? t('admin.localFile') : isBundledMusic(item.url, item) ? t('admin.bundledAudio') : t('admin.remoteFile') }}
            </p>
          </div>
          <div class="flex shrink-0 gap-2 self-end sm:self-auto">
            <button
              type="button" class="admin-btn admin-btn-sm"
              :class="isTrackPlaying(item) ? 'admin-btn-primary' : 'admin-btn-secondary'"
              @click="togglePlay(item)"
            >
              {{ isTrackPlaying(item) ? t('button.pause') : t('button.play') }}
            </button>
            <button type="button" class="admin-btn admin-btn-danger admin-btn-sm" :disabled="busy" @click="confirmDeleteMusic(item)">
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
