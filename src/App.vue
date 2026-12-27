<script setup lang="ts">
import type { ConfigKey } from '@/utils/configSchema'
import { storeToRefs } from 'pinia'
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import PlayMusic from '@/components/PlayMusic/index.vue'
import useStore from '@/store'
import { DrawStatus } from '@/store/system'
import { themeChange } from '@/utils'
import { createBestEffortBackup, downloadBlob } from '@/utils/backup'
import { parseConfig } from '@/utils/configSchema'
import { markPrizesSynced, persistenceIssue, prizeStoragePressure } from '@/utils/persistence'
import { remoteDrawActive, runAsRemoteSync, startTabSync } from '@/utils/tabSync'

const BROWSER_TIP_STORAGE_KEY = 'luck-browser-tip-dismissed'

const { t } = useI18n()
const globalConfig = useStore().globalConfig
const prizeConfig = useStore().prizeConfig
const personConfig = useStore().personConfig
const system = useStore().system
const { getTheme: localTheme } = storeToRefs(globalConfig)
const { getDrawStatus: drawStatus } = storeToRefs(system)

const tipDialog = ref<HTMLDialogElement>()
const isMobileDevice = ref(false)
const isSupportedBrowser = ref(true)
const exportingBackup = ref(false)
const pendingSyncKeys = new Set<ConfigKey>()
let stopTabSync: (() => void) | undefined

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

async function applyRemoteStore(key: ConfigKey) {
  if (drawStatus.value === DrawStatus.Rolling && key !== 'globalConfig') {
    pendingSyncKeys.add(key)
    if (key === 'personConfig')
      system.rosterSyncDeferred = true
    return
  }
  if (key === 'personConfig') {
    system.pendingRosterReads++
    try {
      const applied = await personConfig.hydrateFromStorage(() => drawStatus.value === DrawStatus.Rolling)
      if (!applied && drawStatus.value === DrawStatus.Rolling) {
        pendingSyncKeys.add(key)
        system.rosterSyncDeferred = true
      }
    }
    finally {
      system.pendingRosterReads--
    }
    return
  }
  try {
    const raw = localStorage.getItem(key)
    if (!raw)
      return
    const parsed = parseConfig(key, JSON.parse(raw))
    if (key === 'globalConfig' && 'globalConfig' in parsed) {
      await runAsRemoteSync('globalConfig', () => {
        globalConfig.applyRemoteState(parsed.globalConfig)
      })
      themeChange(parsed.globalConfig.theme.name)
    }
    else if (key === 'prizeConfig' && 'prizeConfig' in parsed) {
      await runAsRemoteSync('prizeConfig', () => {
        prizeConfig.applyRemoteState(parsed.prizeConfig)
        markPrizesSynced(raw)
      })
    }
  }
  catch {
    // Ignore malformed transient reads during cross-tab sync.
  }
}

watch(drawStatus, (status) => {
  if (status !== DrawStatus.Rolling && pendingSyncKeys.size > 0) {
    const keys = [...pendingSyncKeys]
    pendingSyncKeys.clear()
    if (keys.includes('personConfig'))
      system.rosterSyncDeferred = false
    for (const key of keys) {
      void applyRemoteStore(key)
    }
  }
})

async function exportEmergencyBackup() {
  if (exportingBackup.value)
    return
  exportingBackup.value = true
  try {
    const blob = await createBestEffortBackup(
      { globalConfig: globalConfig.globalConfig },
      { personConfig: personConfig.personConfig },
      { prizeConfig: prizeConfig.prizeConfig },
    )
    downloadBlob(blob, `luck-emergency-backup-${Date.now()}.json`)
  }
  finally {
    exportingBackup.value = false
  }
}

onMounted(() => {
  themeChange(localTheme.value.name)
  stopTabSync = startTabSync({
    onRemoteChange: applyRemoteStore,
    onReload: () => window.location.reload(),
  })
  isMobileDevice.value = detectMobile()
  isSupportedBrowser.value = detectChromeOrEdge()
  system.setIsMobile(isMobileDevice.value)
  if ((isMobileDevice.value || !isSupportedBrowser.value) && !isTipDismissed()) {
    tipDialog.value?.showModal()
  }
})

onBeforeUnmount(() => {
  stopTabSync?.()
  pendingSyncKeys.clear()
  system.rosterSyncDeferred = false
})
</script>

<template>
  <div
    v-if="persistenceIssue || prizeStoragePressure"
    role="alert"
    data-theme="light"
    class="fixed inset-x-0 top-0 z-50 flex flex-wrap items-center justify-center gap-3 border-b border-amber-300 bg-amber-50 px-4 py-2.5 text-sm text-amber-950 shadow-md"
  >
    <span class="font-medium">{{ t(persistenceIssue || 'error.storagePressure') }}</span>
    <button
      type="button"
      class="admin-btn admin-btn-primary admin-btn-sm"
      :disabled="exportingBackup"
      @click="exportEmergencyBackup"
    >
      {{ t('button.exportBackupNow') }}
    </button>
  </div>
  <div
    v-else-if="remoteDrawActive"
    role="status"
    data-theme="light"
    class="fixed inset-x-0 top-0 z-50 flex flex-wrap items-center justify-center gap-3 border-b border-sky-300 bg-sky-50 px-4 py-2 text-sm text-sky-950 shadow-sm"
  >
    <span class="font-medium">{{ t('error.remoteDrawInProgress') }}</span>
  </div>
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
