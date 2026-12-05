<script setup lang="ts">
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import ConfirmDialog from '@/components/ConfirmDialog/index.vue'
import useStore from '@/store'
import { createBackup, createBestEffortBackup, downloadBlob, maxBackupSize, restoreBackup, validateBackup } from '@/utils/backup'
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
  catch { error.value = t('error.backupFailed') }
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
        busy.value = true
        try {
          // Download a snapshot of the current event before replacing it, even if current storage is damaged.
          const previous = await createBestEffortBackup({ globalConfig: stores.globalConfig.globalConfig }, { personConfig: stores.personConfig.personConfig }, { prizeConfig: stores.prizeConfig.prizeConfig })
          downloadBlob(previous, `luck-before-restore-${Date.now()}.json`)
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
          {{ t('admin.backupDescription') }}
        </p>
      </div>
      <span v-if="busy" class="loading loading-spinner loading-sm text-primary" />
    </header>
    <div class="config-section-body space-y-4">
      <div class="rounded-xl border border-info/30 bg-info/10 px-4 py-3 text-sm leading-6 text-base-content">
        {{ t('admin.faceUi.backupTip') }}
      </div>

      <div class="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div class="flex flex-col justify-between gap-3 rounded-xl border border-base-content/10 bg-base-200/35 p-4">
          <div>
            <h3 class="m-0 text-sm font-semibold text-base-content">
              {{ t('admin.faceUi.exportCardTitle') }}
            </h3>
            <p class="mt-1 mb-0 text-xs leading-5 text-base-content/65">
              {{ t('admin.faceUi.exportCardHint') }}
            </p>
          </div>
          <div>
            <button type="button" class="btn btn-primary btn-sm" :disabled="busy" @click="exportBackup">
              {{ t('admin.exportBackup') }}
            </button>
          </div>
        </div>

        <div class="flex flex-col justify-between gap-3 rounded-xl border border-base-content/10 bg-base-200/35 p-4">
          <div>
            <h3 class="m-0 text-sm font-semibold text-base-content">
              {{ t('admin.faceUi.restoreCardTitle') }}
            </h3>
            <p class="mt-1 mb-0 text-xs leading-5 text-base-content/65">
              {{ t('admin.faceUi.restoreCardHint') }}
            </p>
          </div>
          <div>
            <label class="btn btn-secondary btn-outline btn-sm" :class="{ 'btn-disabled': busy }" for="backup-import">
              {{ t('admin.restoreBackup') }}
            </label>
            <input id="backup-import" type="file" accept=".json,application/json" class="hidden" :disabled="busy" @change="importBackup">
          </div>
        </div>
      </div>

      <p v-if="error" role="alert" class="m-0 rounded-lg bg-error/10 px-3 py-2 text-sm text-error">
        {{ error }}
      </p>
      <div v-if="persistenceIssue" role="alert" class="alert alert-warning text-sm">
        <span>{{ t(persistenceIssue) }}</span>
        <button type="button" class="btn btn-sm" @click="exportRecovery">
          {{ t('admin.exportRecovery') }}
        </button>
      </div>
    </div>
    <ConfirmDialog ref="confirmDialog" />
  </section>
</template>
