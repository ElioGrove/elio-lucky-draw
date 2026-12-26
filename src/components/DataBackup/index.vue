<script setup lang="ts">
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import ConfirmDialog from '@/components/ConfirmDialog/index.vue'
import useStore from '@/store'
import { BackupSizeError, createBackup, createBackupWithFallback, downloadBlob, maxBackupSize, restoreBackup, validateBackup } from '@/utils/backup'
import { getRecoveryData, persistenceIssue } from '@/utils/persistence'

const { t } = useI18n()
const stores = useStore()
const confirmDialog = ref<InstanceType<typeof ConfirmDialog>>()
const busy = ref(false)
const error = ref('')

async function exportBackup() {
  busy.value = true
  error.value = ''
  try {
    const blob = await createBackup({ globalConfig: stores.globalConfig.globalConfig }, { personConfig: stores.personConfig.personConfig }, { prizeConfig: stores.prizeConfig.prizeConfig })
    downloadBlob(blob, `luck-backup-${new Date().toISOString().slice(0, 10)}.json`)
  }
  catch (cause) { error.value = t(cause instanceof BackupSizeError ? 'error.backupTooLarge' : 'error.backupFailed') }
  finally { busy.value = false }
}

async function importBackup(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file)
    return
  busy.value = true
  error.value = ''
  try {
    if (file.size > maxBackupSize)
      throw new Error('Oversized backup')
    const backup = validateBackup(JSON.parse(await file.text()))
    confirmDialog.value?.open(
      t('dialog.restoreBackup', { count: backup.people.personConfig.allPersonList.length, prizes: backup.prizes.prizeConfig.prizeList.length }),
      async () => {
        const executeRestore = async () => {
          busy.value = true
          try {
            await restoreBackup(backup)
            window.location.reload()
          }
          finally { busy.value = false }
        }
        busy.value = true
        try {
          // Download a full backup before replacing the current event; if full backup fails, require explicit confirmation.
          const { blob, isFullBackup } = await createBackupWithFallback(
            { globalConfig: stores.globalConfig.globalConfig },
            { personConfig: stores.personConfig.personConfig },
            { prizeConfig: stores.prizeConfig.prizeConfig },
          )
          if (!isFullBackup) {
            downloadBlob(blob, `luck-recovery-snapshot-before-restore-${Date.now()}.json`)
            confirmDialog.value?.open(
              t('dialog.backupFailedForceRestore'),
              executeRestore,
              { title: t('dialog.backupFailedTitle'), confirmText: t('button.forceRestore'), variant: 'error' },
            )
            return
          }
          downloadBlob(blob, `luck-before-restore-${Date.now()}.json`)
          await restoreBackup(backup)
          window.location.reload()
        }
        finally { busy.value = false }
      },
      { title: t('admin.restoreBackup'), confirmText: t('admin.restoreBackup'), variant: 'warning' },
    )
  }
  catch { error.value = t('error.backupInvalid') }
  finally {
    busy.value = false
    input.value = ''
  }
}

function exportRecovery() {
  downloadBlob(new Blob([JSON.stringify(getRecoveryData())], { type: 'application/json' }), 'luck-recovery.json')
}
</script>

<template>
  <section class="config-section">
    <header class="config-section-header">
      <div>
        <h2 class="config-section-title">
          {{ t('admin.backup') }}
        </h2>
        <p class="config-section-subtitle">
          {{ t('admin.faceUi.backupTip') }}
        </p>
      </div>
      <span v-if="busy" class="loading loading-spinner loading-sm text-zinc-700" />
    </header>
    <div class="config-section-body space-y-4">
      <div class="grid grid-cols-1 divide-y divide-zinc-100 md:grid-cols-2 md:divide-x md:divide-y-0">
        <div class="flex flex-col justify-between gap-4 pb-5 md:pr-6 md:pb-0">
          <div>
            <h3 class="m-0 text-sm font-medium text-zinc-900">
              {{ t('admin.faceUi.exportCardTitle') }}
            </h3>
            <p class="mt-1 mb-0 text-xs leading-5 text-zinc-500">
              {{ t('admin.faceUi.exportCardHint') }}
            </p>
          </div>
          <div>
            <button type="button" class="admin-btn admin-btn-primary" :disabled="busy" @click="exportBackup">
              {{ t('admin.exportBackup') }}
            </button>
          </div>
        </div>

        <div class="flex flex-col justify-between gap-4 pt-5 md:pt-0 md:pl-6">
          <div>
            <h3 class="m-0 text-sm font-medium text-zinc-900">
              {{ t('admin.faceUi.restoreCardTitle') }}
            </h3>
            <p class="mt-1 mb-0 text-xs leading-5 text-zinc-500">
              {{ t('admin.faceUi.restoreCardHint') }}
            </p>
          </div>
          <div>
            <label class="admin-btn admin-btn-secondary" :class="{ 'is-disabled': busy }" for="backup-import">
              {{ t('admin.restoreBackup') }}
            </label>
            <input id="backup-import" type="file" accept=".json,application/json" class="hidden" :disabled="busy" @change="importBackup">
          </div>
        </div>
      </div>

      <p v-if="error" role="alert" class="config-notice config-notice-error m-0">
        {{ error }}
      </p>
      <div v-if="persistenceIssue" role="alert" class="config-notice config-notice-warn">
        <span>{{ t(persistenceIssue) }}</span>
        <button type="button" class="admin-btn admin-btn-secondary admin-btn-sm" @click="exportRecovery">
          {{ t('admin.exportRecovery') }}
        </button>
      </div>
    </div>
    <ConfirmDialog ref="confirmDialog" />
  </section>
</template>
