<script setup lang='ts'>
import type { IPrizeConfig } from '@/types/storeType'
import { storeToRefs } from 'pinia'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import defaultPrizeImage from '@/assets/images/龙.png'
import ConfirmDialog from '@/components/ConfirmDialog/index.vue'
import ImageSync from '@/components/ImageSync/index.vue'
import EditSeparateDialog from '@/components/NumberSeparate/EditSeparateDialog.vue'
import { usePrizeBatchEditor } from '@/hooks/usePrizeBatchEditor'
import useStore from '@/store'
import { formatMediaName } from '@/utils/mediaStore'
import { isDrawablePrize, isIntegerInRange, numericLimits } from '@/utils/validation'

const { t } = useI18n()
const router = useRouter()
const prizeConfig = useStore().prizeConfig
const globalConfig = useStore().globalConfig
const personConfig = useStore().personConfig

const { getPrizeConfig: localPrizeList, getCurrentPrize: currentPrize } = storeToRefs(prizeConfig)
const { getImageList: localImageList } = storeToRefs(globalConfig)
const { getAllPersonList: allPersonList, getNotPersonList: notPersonList } = storeToRefs(personConfig)
const prizeList = ref(localPrizeList)

const { selectedPrize, selectPrize, submitData, cancelEdit } = usePrizeBatchEditor()
const confirmDialog = ref<InstanceType<typeof ConfirmDialog>>()
const countErrors = ref<Record<string, string>>({})

const activePrizesCount = computed(() => prizeList.value.filter(isDrawablePrize).length)
const completedPrizesCount = computed(() => prizeList.value.filter(item => item.isUsed || item.isUsedCount >= item.count).length)
const totalRemainingSlots = computed(() =>
  prizeList.value
    .filter(isDrawablePrize)
    .reduce((sum, item) => sum + (item.count - item.isUsedCount), 0),
)
const nonAllRemainingSlots = computed(() =>
  prizeList.value
    .filter(item => isDrawablePrize(item) && !item.isAll)
    .reduce((sum, item) => sum + (item.count - item.isUsedCount), 0),
)
const hasQuotaShortage = computed(() =>
  allPersonList.value.length > 0 && nonAllRemainingSlots.value > notPersonList.value.length,
)

function createPrizeId(): string {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

function addPrize() {
  const defaultPrizeConfig: IPrizeConfig = {
    id: createPrizeId(),
    name: t('data.prizeName'),
    sort: prizeList.value.length + 1,
    isAll: false,
    count: 1,
    isUsedCount: 0,
    picture: {
      id: '',
      name: '',
      url: '',
    },
    separateCount: {
      enable: false,
      countList: [],
    },
    desc: '',
    isUsed: false,
    isShow: true,
    frequency: 1,
  }
  prizeConfig.addPrizeConfig(defaultPrizeConfig)
  prizeConfig.selectNextAvailablePrize(true)
}

function confirmTogglePrizeStatus(item: IPrizeConfig, event: Event) {
  const input = event.target as HTMLInputElement
  // Keep checkbox visually synced to current state until confirmed.
  input.checked = item.isUsed
  const winnerCount = personConfig.countWinnersForPrize(item.id)
  const prizeName = item.name || t('data.prizeName')
  const msg = item.isUsed
    ? (winnerCount > 0
        ? t('dialog.togglePrizeResetWithWinners', { name: prizeName, count: winnerCount })
        : t('dialog.togglePrizeReset', { name: prizeName }))
    : t('dialog.togglePrizeDone', { name: prizeName })
  confirmDialog.value?.open(
    msg,
    () => {
      if (item.isUsed) {
        // Reopening a prize clears its existing win records so actual winners cannot exceed quota.
        personConfig.clearPrizeWins(item.id)
        item.isUsedCount = 0
        item.separateCount.countList = []
        item.isUsed = false
      }
      else {
        // Marking as completed skips remaining slots without fabricating drawn counts.
        item.separateCount.countList = []
        item.isUsed = true
      }
      prizeConfig.selectNextAvailablePrize(true)
    },
    { title: t('table.isDone'), variant: 'warning' },
  )
}

function changePrizePerson(item: IPrizeConfig, event: Event) {
  const input = event.target as HTMLInputElement
  const count = input.valueAsNumber
  const min = Math.max(1, item.isUsedCount)
  if (!isIntegerInRange(count, min, numericLimits.prizeCount[1])) {
    countErrors.value[String(item.id)] = t('error.integerRange', { min, max: numericLimits.prizeCount[1] })
    input.value = String(item.count)
    return
  }
  countErrors.value[String(item.id)] = ''
  if (count !== item.count) {
    item.count = count
    item.separateCount.countList = []
    item.isUsed = item.isUsedCount >= count
    prizeConfig.selectNextAvailablePrize(true)
  }
}

function resetDefault() {
  prizeConfig.resetDefault()
}

function sort(item: IPrizeConfig, isUp: number) {
  const itemIndex = prizeList.value.indexOf(item)
  if (itemIndex === -1) {
    return
  }
  const targetIndex = isUp === 1 ? itemIndex - 1 : itemIndex + 1
  if (targetIndex < 0 || targetIndex >= prizeList.value.length) {
    return
  }
  prizeList.value.splice(itemIndex, 1)
  prizeList.value.splice(targetIndex, 0, item)
  prizeList.value.forEach((prize, index) => {
    prize.sort = index + 1
  })
  prizeConfig.selectNextAvailablePrize(true)
}

function confirmDelItem(item: IPrizeConfig) {
  const winnerCount = personConfig.countWinnersForPrize(item.id)
  const prizeName = item.name || t('data.prizeName')
  const message = winnerCount > 0
    ? t('dialog.deletePrizeWithWinners', { name: prizeName, count: winnerCount })
    : t('dialog.deletePrize', { name: prizeName })
  confirmDialog.value?.open(
    message,
    () => prizeConfig.deletePrizeConfig(item.id),
    { title: t('button.delete'), confirmText: t('button.delete'), variant: 'error' },
  )
}

async function delAll() {
  await prizeConfig.deleteAllPrizeConfig()
}
</script>

<template>
  <div class="config-page">
    <div class="config-stat-bar">
      <div class="config-stat-item">
        <p class="config-stat-label">
          {{ t('admin.stats.activePrizes') }}
        </p>
        <p class="config-stat-value">
          {{ activePrizesCount }}
        </p>
      </div>
      <div class="config-stat-item">
        <p class="config-stat-label">
          {{ t('admin.stats.remainingSlots') }}
        </p>
        <p class="config-stat-value">
          {{ totalRemainingSlots }}
        </p>
      </div>
      <div class="config-stat-item">
        <p class="config-stat-label">
          {{ t('admin.stats.completedPrizes') }}
        </p>
        <p class="config-stat-value">
          {{ completedPrizesCount }}
        </p>
      </div>
      <div class="config-stat-item">
        <p class="config-stat-label">
          {{ t('admin.stats.availablePeople') }}
        </p>
        <p class="config-stat-value" :class="hasQuotaShortage ? '!text-amber-700' : ''">
          {{ notPersonList.length }}
        </p>
      </div>
    </div>

    <div v-if="allPersonList.length === 0" role="status" class="config-notice config-notice-warn">
      <span>{{ t('admin.prizeUi.noPeopleWarning') }}</span>
      <button type="button" class="admin-btn admin-btn-secondary admin-btn-sm shrink-0" @click="router.push('/config/person/all')">
        {{ t('sidebar.personList') }}
      </button>
    </div>
    <div v-else-if="hasQuotaShortage" role="alert" class="config-notice config-notice-warn">
      {{ t('admin.prizeUi.quotaWarning', { available: notPersonList.length, needed: nonAllRemainingSlots }) }}
    </div>
    <div v-else-if="nonAllRemainingSlots > 0" role="status" class="config-notice">
      {{ t('admin.prizeUi.quotaOk', { available: notPersonList.length, needed: nonAllRemainingSlots }) }}
    </div>

    <div class="config-toolbar">
      <div class="flex flex-wrap items-center gap-3">
        <button type="button" class="admin-btn admin-btn-primary" @click="addPrize">
          {{ t('button.add') }}
        </button>
        <span class="text-xs text-zinc-500">{{ t('admin.itemCount', { count: prizeList.length }) }}</span>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <button
          type="button" class="admin-btn admin-btn-secondary"
          @click="confirmDialog?.open(t('dialog.resetPrizes'), resetDefault, { title: t('button.resetDefault'), variant: 'warning' })"
        >
          {{ t('button.resetDefault') }}
        </button>
        <button
          type="button" class="admin-btn admin-btn-danger" :disabled="prizeList.length === 0"
          @click="confirmDialog?.open(t('dialog.deletePrizes', { count: prizeList.length }), delAll, { title: t('button.allDelete'), confirmText: t('button.allDelete'), variant: 'error' })"
        >
          {{ t('button.allDelete') }}
        </button>
      </div>
    </div>

    <div v-if="prizeList.length === 0" class="config-section config-empty">
      <p class="m-0">
        {{ t('table.noneData') }}
      </p>
      <button type="button" class="admin-btn admin-btn-primary mt-2" @click="addPrize">
        {{ t('button.add') }}
      </button>
    </div>

    <ul v-else class="m-0 grid gap-4 p-0">
      <li
        v-for="(item, index) in prizeList" :key="item.id" class="config-section transition-colors"
        :class="String(currentPrize.id) === String(item.id) ? '!border-zinc-900' : ''"
      >
        <header class="config-section-header">
          <div class="flex min-w-0 items-center gap-2.5">
            <div class="flex shrink-0 items-center gap-1">
              <button
                type="button"
                class="admin-btn-icon" :disabled="index === 0"
                :aria-label="t('tooltip.moveUp')" :title="t('tooltip.moveUp')" @click="sort(item, 1)"
              >
                <svg-icon name="up" size="14px" class="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                class="admin-btn-icon" :disabled="index === prizeList.length - 1"
                :aria-label="t('tooltip.moveDown')" :title="t('tooltip.moveDown')" @click="sort(item, 0)"
              >
                <svg-icon name="down" size="14px" class="h-3.5 w-3.5" />
              </button>
            </div>
            <div class="h-9 w-9 shrink-0 overflow-hidden rounded-lg border border-zinc-200 bg-zinc-50">
              <ImageSync v-if="item.picture.url" :img-item="item.picture" class="h-full w-full !rounded-none object-cover" />
              <img v-else :src="defaultPrizeImage" alt="" class="h-full w-full object-cover">
            </div>
            <span class="text-xs font-medium text-zinc-400 tabular-nums">#{{ index + 1 }}</span>
            <strong class="truncate text-[15px] font-semibold text-zinc-900">{{ item.name || t('data.prizeName') }}</strong>
            <span v-if="String(currentPrize.id) === String(item.id)" class="rounded bg-zinc-900 px-2 py-0.5 text-[11px] font-medium text-white whitespace-nowrap">
              {{ t('admin.current') }}
            </span>
            <span v-else-if="item.isUsed" class="rounded bg-zinc-100 px-2 py-0.5 text-[11px] font-medium text-zinc-600 whitespace-nowrap">
              {{ t('admin.prizeUi.done') }}
            </span>
          </div>
          <button type="button" class="admin-btn admin-btn-danger admin-btn-sm shrink-0" @click="confirmDelItem(item)">
            {{ t('button.delete') }}
          </button>
        </header>

        <div class="config-section-body space-y-5">
          <div class="config-form-grid">
            <label class="config-field">
              <span class="label"><span class="label-text">{{ t('table.prizeName') }}</span></span>
              <input v-model="item.name" type="text" :placeholder="t('placeHolder.name')" class="input input-bordered w-full">
            </label>

            <label class="config-field">
              <span class="label"><span class="label-text">{{ t('table.numberParticipants') }}</span></span>
              <input
                :value="item.count" type="number" :min="Math.max(1, item.isUsedCount)" :max="numericLimits.prizeCount[1]" step="1"
                :placeholder="t('placeHolder.winnerCount')" class="input input-bordered w-full" :aria-invalid="!!countErrors[String(item.id)]"
                @change="changePrizePerson(item, $event)"
              >
              <span v-if="countErrors[String(item.id)]" role="alert" class="mt-1 text-xs text-red-600">{{ countErrors[String(item.id)] }}</span>
              <span class="mt-2 flex items-center gap-3 text-xs text-zinc-500">
                <progress class="progress h-1.5 flex-1" :value="item.isUsedCount" :max="item.count" />
                <span class="tabular-nums font-medium text-zinc-700">{{ item.isUsedCount }} / {{ item.count }}</span>
              </span>
            </label>

            <label class="config-field">
              <span class="label"><span class="label-text">{{ t('table.image') }}</span></span>
              <select v-model="item.picture" class="select select-bordered w-full">
                <option v-if="item.picture.id" :value="{ id: '', name: '', url: '' }">{{ t('admin.none') }}</option>
                <option disabled>{{ t('table.selectPicture') }}</option>
                <option v-for="picItem in localImageList" :key="picItem.id" :value="picItem">{{ formatMediaName(picItem.name) }}</option>
              </select>
            </label>
          </div>

          <div class="border-t border-zinc-100 pt-2">
            <label class="config-toggle-row">
              <span class="min-w-0">
                <span class="block text-sm font-medium text-zinc-900">{{ t('table.fullParticipation') }}</span>
                <span class="mt-0.5 block text-xs leading-5 text-zinc-500">
                  {{ item.isAll ? t('admin.prizeUi.isAllOnHint') : t('admin.prizeUi.isAllOffHint') }}
                </span>
              </span>
              <input type="checkbox" :checked="item.isAll" class="toggle shrink-0" @change="item.isAll = !item.isAll">
            </label>

            <label class="config-toggle-row">
              <span class="min-w-0">
                <span class="block text-sm font-medium text-zinc-900">{{ t('table.isDone') }}</span>
                <span class="mt-0.5 block text-xs leading-5 text-zinc-500">
                  {{ t('admin.prizeUi.isDoneHint') }}
                </span>
              </span>
              <input type="checkbox" :checked="item.isUsed" class="toggle shrink-0" @change="confirmTogglePrizeStatus(item, $event)">
            </label>
          </div>

          <div v-if="item.separateCount" class="border-t border-zinc-100 pt-4">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="min-w-0">
                <span class="block text-[13px] font-medium text-zinc-800">{{ t('table.onceNumber') }}</span>
                <span class="mt-0.5 block text-xs leading-5 text-zinc-500">{{ t('admin.prizeUi.batchHint') }}</span>
              </div>
              <button
                type="button"
                class="admin-btn admin-btn-secondary admin-btn-sm shrink-0"
                @click="selectPrize(item)"
              >
                {{ t('button.setting') }}
              </button>
            </div>
            <div v-if="item.separateCount.countList.length" class="mt-2.5 flex flex-wrap gap-1.5">
              <span v-for="(se, batchIdx) in item.separateCount.countList" :key="se.id" class="rounded-md border border-zinc-200 bg-zinc-50 px-2 py-1 text-xs text-zinc-700 tabular-nums">
                {{ t('admin.prizeUi.batchItem', { index: batchIdx + 1, count: se.count, used: se.isUsedCount }) }}
              </span>
            </div>
            <p v-else class="mt-2 mb-0 text-xs text-zinc-400">
              {{ t('admin.prizeUi.batchDefault') }}
            </p>
          </div>
        </div>
      </li>
    </ul>

    <EditSeparateDialog
      :total-number="selectedPrize?.count" :separated-number="selectedPrize?.separateCount.countList"
      @submit-data="submitData"
      @cancel="cancelEdit"
    />
    <ConfirmDialog ref="confirmDialog" />
  </div>
</template>

<style lang='scss' scoped></style>
