<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'

export interface ConfirmDialogOptions {
  title?: string
  confirmText?: string
  variant?: 'warning' | 'error' | 'primary'
}

const { t } = useI18n()
const dialog = ref<HTMLDialogElement>()
const title = ref('')
const message = ref('')
const confirmText = ref('')
const variant = ref<'warning' | 'error' | 'primary'>('primary')
const busy = ref(false)
const error = ref('')
let action: (() => void | Promise<void>) | undefined

const confirmBtnClass = computed(() => {
  if (variant.value === 'error')
    return 'admin-btn-danger-solid'
  return 'admin-btn-primary'
})

function open(text: string, callback: () => void | Promise<void>, options?: ConfirmDialogOptions) {
  title.value = options?.title || t('dialog.titleTip')
  message.value = text
  confirmText.value = options?.confirmText || t('button.confirm')
  variant.value = options?.variant ?? 'primary'
  action = callback
  error.value = ''
  if (!dialog.value?.open) {
    dialog.value?.showModal()
  }
}

async function confirm() {
  if (busy.value || !action)
    return
  const currentAction = action
  busy.value = true
  try {
    await currentAction()
    if (action === currentAction) {
      dialog.value?.close()
      action = undefined
    }
  }
  catch (failure) {
    error.value = t(failure instanceof Error && failure.message === 'rollbackFailed' ? 'error.restoreRollback' : 'error.storageFailed')
  }
  finally {
    busy.value = false
  }
}
defineExpose({ open })
</script>

<template>
  <dialog ref="dialog" class="border-none modal" @cancel="busy && $event.preventDefault()" @close="action = undefined">
    <div class="modal-box max-w-md rounded-xl border border-zinc-200 bg-white p-6 text-zinc-900 shadow-lg">
      <h3 class="m-0 text-base font-semibold text-zinc-900">
        {{ title }}
      </h3>
      <p class="mt-3 mb-0 text-sm leading-6 text-zinc-600">
        {{ message }}
      </p>
      <p v-if="error" role="alert" class="mt-3 mb-0 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
        {{ error }}
      </p>
      <div class="modal-action mt-6 flex items-center justify-end gap-2">
        <button type="button" class="admin-btn admin-btn-secondary" :disabled="busy" @click="dialog?.close()">
          {{ t('button.cancel') }}
        </button>
        <button type="button" class="admin-btn" :class="confirmBtnClass" :disabled="busy" @click="confirm">
          <span v-if="busy" class="loading loading-spinner loading-xs" />
          {{ confirmText }}
        </button>
      </div>
    </div>
  </dialog>
</template>
