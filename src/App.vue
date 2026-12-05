<script setup lang="ts">
import { storeToRefs } from 'pinia'
import { onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import PlayMusic from '@/components/PlayMusic/index.vue'
import useStore from '@/store'
import { themeChange } from '@/utils'

const BROWSER_TIP_STORAGE_KEY = 'luck-browser-tip-dismissed'

const { t } = useI18n()
const globalConfig = useStore().globalConfig
const prizeConfig = useStore().prizeConfig
const system = useStore().system
const { getTheme: localTheme } = storeToRefs(globalConfig)

const tipDialog = ref<HTMLDialogElement>()
const isMobileDevice = ref(false)
const isSupportedBrowser = ref(true)

// 设置当前奖列表
function setCurrentPrize() {
  prizeConfig.selectNextAvailablePrize(true)
}

function detectMobile(): boolean {
  const ua = navigator.userAgent
  const isAndroid = ua.includes('Android') || ua.includes('Adr')
  const isIOS = /\(i[^;]+;(?: U;)? CPU.+Mac OS X/.test(ua)
  return isAndroid || isIOS
}

function detectChromeOrEdge(): boolean {
  const ua = navigator.userAgent
  return ua.includes('Chrome') || ua.includes('Edg')
}

function isTipDismissed(): boolean {
  try {
    return sessionStorage.getItem(BROWSER_TIP_STORAGE_KEY) === '1'
  }
  catch {
    return false
  }
}

function dismissTip() {
  try {
    sessionStorage.setItem(BROWSER_TIP_STORAGE_KEY, '1')
  }
  catch { /* Ignore storage restrictions in private browsing modes. */ }
}

onMounted(() => {
  themeChange(localTheme.value.name)
  setCurrentPrize()
  isMobileDevice.value = detectMobile()
  isSupportedBrowser.value = detectChromeOrEdge()
  system.setIsMobile(isMobileDevice.value)
  system.setIsChrome(navigator.userAgent.includes('Chrome'))
  if ((isMobileDevice.value || !isSupportedBrowser.value) && !isTipDismissed()) {
    tipDialog.value?.showModal()
  }
})
</script>

<template>
  <dialog ref="tipDialog" class="border-none modal" @close="dismissTip">
    <div class="modal-box">
      <h3 class="text-lg font-bold">
        {{ t('dialog.titleTip') }}
      </h3>
      <p v-if="isMobileDevice" class="py-4">
        {{ t('dialog.dialogPCWeb') }}
      </p>
      <p v-if="!isSupportedBrowser" class="py-4">
        {{ t('dialog.dialogLatestBrowser') }}
      </p>
      <div class="modal-action">
        <form method="dialog" class="flex justify-start w-full gap-3">
          <button class="btn">
            {{ t('button.confirm') }}
          </button>
        </form>
      </div>
    </div>
  </dialog>
  <router-view />
  <PlayMusic />
</template>

<style scoped lang="scss"></style>
