import { nextTick, onUnmounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { useToast } from 'vue-toast-notification'
import { useSystem } from '@/store/system'
import { escapeHtml } from '@/utils/html'
import { persistenceIssue, prizesAreCurrent } from '@/utils/persistence'
import { flushPersonWrites } from '@/utils/personStorage'
import { tryAcquireDrawLock } from '@/utils/tabSync'
import 'vue-toast-notification/dist/theme-sugar.css'

export function useDrawGuard() {
  const { t } = useI18n()
  const toast = useToast()
  const system = useSystem()
  let disposed = false
  onUnmounted(() => {
    disposed = true
  })

  function warn(key: 'drawDataChanged' | 'drawLockedByOtherTab') {
    toast.open({
      message: escapeHtml(t(`error.${key}`)),
      type: 'warning',
      position: 'top-right',
      duration: 6000,
    })
  }

  function storageBlocksDraw() {
    if (persistenceIssue.value) {
      toast.open({
        message: escapeHtml(t('error.storageBlockedDraw')),
        type: 'error',
        position: 'top-right',
        duration: 10000,
      })
      return true
    }
    if (system.pendingRosterReads || system.rosterSyncDeferred || !prizesAreCurrent()) {
      warn('drawDataChanged')
      return true
    }
    return false
  }

  // Validate the confirmation under the same lock as the draw, then hold it
  // through both Pinia's subscription tick and the queued IndexedDB write.
  async function editWinners(isCurrent: () => boolean, apply: () => void) {
    const release = await tryAcquireDrawLock()
    if (!release) {
      warn('drawLockedByOtherTab')
      return
    }
    try {
      if (disposed || storageBlocksDraw())
        return
      if (!isCurrent()) {
        warn('drawDataChanged')
        return
      }
      apply()
      await nextTick()
      await flushPersonWrites()
    }
    finally {
      release()
    }
  }

  return { editWinners, storageBlocksDraw, warn }
}
