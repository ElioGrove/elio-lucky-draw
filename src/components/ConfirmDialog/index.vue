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
const variant = ref<'warning' | 'error' | 'primary'>('warning')
const busy = ref(false)
const error = ref('')
let action: (() => void | Promise<void>) | undefined

const confirmBtnClass = computed(() => {
  if (variant.value === 'error')
    return 'btn-error'
  if (variant.value === 'primary')
    return 'btn-primary'
  return 'btn-warning'
})

function open(text: string, callback: () => void | Promise<void>, options?: ConfirmDialogOptions) {
  title.value = options?.title || t('dialog.titleTip')
  message.value = text
  confirmText.value = options?.confirmText || t('button.confirm')
  variant.value = options?.variant ?? 'warning'
  action = callback
  error.value = ''
  dialog.value?.showModal()
}

async function confirm() {
  if (busy.value || !action)
    return
  busy.value = true
  try {
    await action()
    dialog.value?.close()
    action = undefined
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
    <div class="modal-box max-w-md">
      <h3 class="m-0 text-lg font-bold text-base-content">
        {{ title }}
      </h3>
      <p class="my-4 text-sm leading-6 text-base-content/80">
        {{ message }}
      </p>
      <p v-if="error" role="alert" class="mb-3 rounded-lg bg-error/10 px-3 py-2 text-sm text-error">
        {{ error }}
      </p>
      <div class="modal-action mt-5">
        <button type="button" class="btn btn-ghost btn-sm" :disabled="busy" @click="dialog?.close()">
          {{ t('button.cancel') }}
        </button>
        <button type="button" class="btn btn-sm" :class="confirmBtnClass" :disabled="busy" @click="confirm">
          <span v-if="busy" class="loading loading-spinner loading-xs" />
          {{ confirmText }}
        </button>
      </div>
    </div>
  </dialog>
</template>
