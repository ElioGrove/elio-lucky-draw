<script setup lang='ts'>
import type { Separate } from '@/types/storeType'
import { computed, onMounted, onUnmounted, ref, toRefs, watch } from 'vue'
import { useI18n } from 'vue-i18n'

const props = defineProps({
  totalNumber: {
    type: Number,
    default: 0,
  },
  separatedNumber: {
    type: Array<Separate>,
    default: () => [],
  },
})
const emits = defineEmits(['submitData', 'cancel'])
const { t } = useI18n()
const separatedNumberRef = ref<HTMLDialogElement>()
const { totalNumber } = toRefs(props)
const scaleList = ref<number[]>([])
const boundaryInput = ref(1)

const previewBatches = computed(() =>
  scaleList.value.slice(1).map((boundary, index) => boundary - scaleList.value[index]),
)
const hasOversizedBatch = computed(() => previewBatches.value.some(count => count > 10))

function editScale(item: number) {
  if (!Number.isSafeInteger(item) || item <= 0 || item >= totalNumber.value) {
    return
  }
  if (scaleList.value.includes(item)) {
    const index = scaleList.value.indexOf(item)
    scaleList.value.splice(index, 1)
  }
  else {
    scaleList.value.push(item)
    scaleList.value.sort((a, b) => a - b)
  }
}

function submitBatches() {
  const batches = scaleList.value.slice(1).map((boundary, index) => ({
    id: (index + 1).toString(),
    count: boundary - scaleList.value[index],
    isUsedCount: 0,
  }))
  emits('submitData', batches)
  separatedNumberRef.value?.close()
}

function cancelDialog() {
  emits('cancel')
  separatedNumberRef.value?.close()
}

watch(totalNumber, (val) => {
  if (val <= 0) {
    return
  }
  separatedNumberRef.value?.showModal()
  scaleList.value = Array.from({ length: props.separatedNumber.length + 1 }).fill(totalNumber.value) as number[]
  for (let i = props.separatedNumber.length - 1; i >= 0; i--) {
    scaleList.value[i] = scaleList.value[i + 1] - props.separatedNumber[i].count
  }
  if (scaleList.value[0] !== 0) {
    scaleList.value.unshift(0)
  }
})

function handleEscape(e: KeyboardEvent) {
  if (e.key === 'Escape' && separatedNumberRef.value?.open) {
    e.preventDefault()
    cancelDialog()
  }
}

onMounted(() => document.addEventListener('keydown', handleEscape))
onUnmounted(() => document.removeEventListener('keydown', handleEscape))
</script>

<template>
  <dialog ref="separatedNumberRef" class="z-50 overflow-hidden border-none modal">
    <div class="max-w-xl overflow-hidden modal-box">
      <h3 class="m-0 text-lg font-bold text-base-content">
        {{ t('table.onceNumber') }}
      </h3>
      <p class="mt-2 mb-5 text-sm leading-6 text-base-content/70">
        {{ t('admin.prizeUi.batchDialogHint') }}
      </p>

      <div v-if="props.totalNumber <= 30" class="flex justify-between overflow-x-auto rounded-lg border border-base-content/10 bg-base-200/40 px-4 pt-8 pb-3 text-center separated-number">
        <div
          v-for="item in props.totalNumber" :key="item"
          class="relative flex min-w-6 flex-col items-center cursor-pointer"
        >
          <div
            class="absolute mb-12 text-center text-xs font-medium tooltip -top-6 hover:font-bold hover:text-primary"
            :data-tip="t('tooltip.leftClick')"
            @click.left="editScale(item)"
          >
            <span>{{ item }}</span>
          </div>
          <div class="text-center" :class="scaleList.includes(item) ? 'text-error font-extrabold' : 'text-base-content/40'">
            |
          </div>
        </div>
      </div>

      <div v-else class="space-y-3 rounded-lg border border-base-content/10 bg-base-200/40 p-4">
        <label class="flex flex-wrap items-center gap-2 text-sm">
          <span>{{ t('admin.batchBoundary') }}</span>
          <input v-model="boundaryInput" type="number" min="1" :max="props.totalNumber - 1" step="1" class="input input-bordered input-sm w-28">
          <button
            type="button" class="btn btn-secondary btn-outline btn-sm"
            :disabled="!Number.isSafeInteger(boundaryInput) || boundaryInput < 1 || boundaryInput >= props.totalNumber"
            @click="editScale(boundaryInput)"
          >
            {{ t('admin.toggleBoundary') }}
          </button>
        </label>
      </div>

      <div class="mt-4 rounded-lg bg-base-200/50 p-3 text-sm">
        <p class="m-0 font-medium text-base-content">
          {{ t('admin.batchSummary', { count: previewBatches.length, total: props.totalNumber }) }}
        </p>
        <p class="mt-1 mb-0 break-words text-xs text-base-content/70 tabular-nums">
          {{ previewBatches.slice(0, 100).join(' + ') }}{{ previewBatches.length > 100 ? ' …' : '' }}
        </p>
      </div>

      <p v-if="hasOversizedBatch" role="status" class="mt-3 mb-0 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs leading-5 text-warning-content">
        {{ t('admin.prizeUi.batchOverLimit') }}
      </p>

      <div class="modal-action mt-5 flex flex-row-reverse justify-start gap-2">
        <button type="button" class="btn btn-primary btn-sm" @click="submitBatches">
          {{ t('button.confirm') }}
        </button>
        <button type="button" class="btn btn-ghost btn-sm" @click="cancelDialog">
          {{ t('button.cancel') }}
        </button>
      </div>
    </div>
  </dialog>
</template>

<style lang='scss' scoped></style>
