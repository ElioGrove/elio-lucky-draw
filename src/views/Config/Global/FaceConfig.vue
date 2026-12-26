<script setup lang='ts'>
import daisyuiThemes from 'daisyui/src/theming/themes'

import { storeToRefs } from 'pinia'
import { computed, onUnmounted, ref, watch } from 'vue'
import { ColorPicker } from 'vue3-colorpicker'
import { useI18n } from 'vue-i18n'
import ConfirmDialog from '@/components/ConfirmDialog/index.vue'
import DataBackup from '@/components/DataBackup/index.vue'
import { languageList } from '@/locales/i18n'
import useStore from '@/store'
import { createDefaultGlobalConfig } from '@/store/globalConfig'
import { createDefaultPrizeConfig } from '@/store/prizeConfig'
import { themeChange } from '@/utils'
import { createBackupWithFallback, downloadBlob, restoreBackup, validateBackup } from '@/utils/backup'
import { isHex, isRgbOrRgba, rgba } from '@/utils/color'
import { formatMediaName } from '@/utils/mediaStore'
import { isIntegerInRange, numericLimits } from '@/utils/validation'
import PatternSetting from './components/PatternSetting.vue'
import 'vue3-colorpicker/style.css'

const { t } = useI18n()
const globalConfig = useStore().globalConfig
const personConfig = useStore().personConfig
const prizeConfig = useStore().prizeConfig
const {
  getTopTitle: topTitle,
  getTheme: localTheme,
  getPatternColor: patternColor,
  getPatternList: patternList,
  getCardColor: cardColor,
  getLuckyColor: luckyCardColor,
  getTextColor: textColor,
  getCardSize: cardSize,
  getTextSize: textSize,
  getRowCount: rowCount,
  getIsShowPrizeList: isShowPrizeList,
  getIsShowAvatar: isShowAvatar,
  getLanguage: userLanguage,
  getBackground: backgroundImage,
  getImageList: imageList,
} = storeToRefs(globalConfig)

const resetDataDialogRef = ref<InstanceType<typeof ConfirmDialog>>()
interface ThemeDaType {
  [key: string]: Record<string, unknown>
}
const isRowCountChange = ref(0) // 0未改变，1待应用，2应用中
const layoutApplied = ref(false)
let layoutToastTimer: ReturnType<typeof setTimeout> | undefined

const themeValue = ref(localTheme.value.name)
const topTitleValue = ref(structuredClone(topTitle.value))
const cardColorValue = ref(structuredClone(cardColor.value))
const luckyCardColorValue = ref(structuredClone(luckyCardColor.value))
const textColorValue = ref(structuredClone(textColor.value))
const cardSizeValue = ref(structuredClone(cardSize.value))
const textSizeValue = ref(structuredClone(textSize.value))
const rowCountValue = ref(structuredClone(rowCount.value))
const languageValue = ref(structuredClone(userLanguage.value))
const isShowPrizeListValue = ref(structuredClone(isShowPrizeList.value))
const isShowAvatarValue = ref(Boolean(isShowAvatar.value))
const patternColorValue = ref(structuredClone(patternColor.value))
const themeList = ref(Object.keys(daisyuiThemes))
const daisyuiThemeList = ref<ThemeDaType>(daisyuiThemes)
const backgroundImageId = ref(backgroundImage.value?.url ? String(backgroundImage.value.id ?? '') : '')
const formData = ref({
  rowCount: rowCountValue,
})
const formErr = ref({
  rowCount: '',
  cardWidth: '',
  cardHeight: '',
  textSize: '',
})

const totalWallCards = computed(() => {
  const cols = isIntegerInRange(formData.value.rowCount, ...numericLimits.rowCount) ? formData.value.rowCount : rowCount.value
  return cols * 7
})

const previewCardTextSize = computed(() => Math.max(14, Math.min(26, Math.round((textSizeValue.value || 30) * 0.65))))

function validateNumber(field: keyof typeof formErr.value, value: unknown) {
  const [min, max] = numericLimits[field]
  formErr.value[field] = isIntegerInRange(value, min, max) ? '' : t('error.integerRange', { min, max })
  return !formErr.value[field]
}

function resetPersonLayout() {
  isRowCountChange.value = 2
  personConfig.updatePersonLayout(rowCount.value)
  isRowCountChange.value = 0
  layoutApplied.value = true
  clearTimeout(layoutToastTimer)
  layoutToastTimer = setTimeout(() => {
    layoutApplied.value = false
  }, 2500)
}

function clearPattern() {
  globalConfig.setPatternList([] as number[])
}

function resetPattern() {
  globalConfig.resetPatternList()
}

async function executeResetAll() {
  await restoreBackup(validateBackup({ format: 'luck-backup', version: 1, createdAt: new Date().toISOString(), global: createDefaultGlobalConfig(), people: { personConfig: { allPersonList: [] } }, prizes: { prizeConfig: createDefaultPrizeConfig() }, images: [], audio: [] }))
  window.location.reload()
}

async function resetData() {
  const { blob, isFullBackup } = await createBackupWithFallback(
    { globalConfig: globalConfig.globalConfig },
    { personConfig: personConfig.personConfig },
    { prizeConfig: prizeConfig.prizeConfig },
  )
  if (!isFullBackup) {
    downloadBlob(blob, `luck-recovery-snapshot-before-reset-${Date.now()}.json`)
    resetDataDialogRef.value?.open(
      t('dialog.backupFailedForceReset'),
      executeResetAll,
      { title: t('dialog.backupFailedTitle'), confirmText: t('button.forceReset'), variant: 'error' },
    )
    return
  }
  downloadBlob(blob, `luck-before-reset-${Date.now()}.json`)
  await executeResetAll()
}

function confirmResetAll() {
  resetDataDialogRef.value?.open(
    t('dialog.dialogResetAllData'),
    resetData,
    { title: t('button.resetAllData'), confirmText: t('button.resetAllData'), variant: 'error' },
  )
}

watch(() => formData.value.rowCount, (value) => {
  layoutApplied.value = false
  if (validateNumber('rowCount', value)) {
    isRowCountChange.value = 1
    globalConfig.setRowCount(value)
  }
  else {
    isRowCountChange.value = 0
  }
})

watch(topTitleValue, (val) => {
  globalConfig.setTopTitle(val)
})
watch(themeValue, (val: string) => {
  const selectedThemeDetail = daisyuiThemeList.value[val]
  if (!selectedThemeDetail)
    return
  globalConfig.setTheme({ name: val, detail: selectedThemeDetail })
  themeChange(val)
  const primary = selectedThemeDetail.primary
  if (typeof primary === 'string' && (isHex(primary) || isRgbOrRgba(primary))) {
    cardColorValue.value = primary
    globalConfig.setCardColor(primary)
  }
})

watch(cardColorValue, (val: string) => {
  globalConfig.setCardColor(val)
}, { deep: true })
watch(luckyCardColorValue, (val: string) => {
  globalConfig.setLuckyCardColor(val)
}, { deep: true })
watch(patternColorValue, (val: string) => {
  globalConfig.setPatterColor(val)
})
watch(textColorValue, (val: string) => {
  globalConfig.setTextColor(val)
}, { deep: true })

watch(cardSizeValue, (val: { width: number, height: number }) => {
  const widthValid = validateNumber('cardWidth', val.width)
  const heightValid = validateNumber('cardHeight', val.height)
  if (widthValid && heightValid)
    globalConfig.setCardSize({ ...val })
}, { deep: true })
watch(textSizeValue, (val) => {
  if (validateNumber('textSize', val))
    globalConfig.setTextSize(val)
})

watch(isShowPrizeListValue, () => {
  globalConfig.setIsShowPrizeList(isShowPrizeListValue.value)
})
watch(isShowAvatarValue, (val) => {
  globalConfig.setIsShowAvatar(val)
})
watch(backgroundImageId, (id) => {
  if (!id) {
    globalConfig.setBackground({})
    return
  }
  const matched = imageList.value.find(item => String(item.id) === id)
  if (matched)
    globalConfig.setBackground(matched)
})
watch(languageValue, (val) => {
  globalConfig.setLanguage(val)
})

onUnmounted(() => clearTimeout(layoutToastTimer))
</script>

<template>
  <div class="config-page">
    <ConfirmDialog ref="resetDataDialogRef" />

    <section class="config-section">
      <header class="config-section-header">
        <div>
          <h2 class="config-section-title">
            {{ t('admin.section.basicSettings') }}
          </h2>
        </div>
      </header>
      <div class="config-section-body config-form-grid">
        <label class="config-field md:col-span-2">
          <span class="label"><span class="label-text">{{ t('table.title') }}</span></span>
          <input v-model="topTitleValue" type="text" :placeholder="t('placeHolder.enterTitle')" class="input input-bordered w-full">
          <span class="config-hint">{{ t('admin.faceUi.titleHint') }}</span>
        </label>

        <label class="config-field">
          <span class="label"><span class="label-text">{{ t('table.language') }}</span></span>
          <select v-model="languageValue" class="select select-bordered w-full">
            <option v-for="item in languageList" :key="item.key" :value="item.key">{{ item.name }}</option>
          </select>
        </label>

        <label class="config-field">
          <span class="label"><span class="label-text">{{ t('table.theme') }}</span></span>
          <select v-model="themeValue" class="select select-bordered w-full">
            <option v-for="item in themeList" :key="item" :value="item">{{ item }}</option>
          </select>
        </label>

        <label class="config-field md:col-span-2">
          <span class="label"><span class="label-text">{{ t('table.backgroundImage') }}</span></span>
          <select v-model="backgroundImageId" class="select select-bordered w-full">
            <option value="">
              {{ t('admin.none') }}
            </option>
            <option v-for="item in imageList" :key="item.id" :value="String(item.id)">
              {{ formatMediaName(item.name) }}
            </option>
          </select>
          <span class="config-hint">{{ t('admin.faceUi.backgroundHint') }}</span>
        </label>

        <label class="config-field md:col-span-2 xl:col-span-3">
          <span class="label"><span class="label-text">{{ t('admin.faceUi.columnLabel') }}</span></span>
          <div class="flex flex-wrap items-center gap-2.5">
            <input v-model="formData.rowCount" type="number" :min="numericLimits.rowCount[0]" :max="numericLimits.rowCount[1]" step="1" :aria-invalid="!!formErr.rowCount" class="input input-bordered w-36">
            <button type="button" class="admin-btn admin-btn-secondary" :disabled="isRowCountChange !== 1" @click.prevent="resetPersonLayout">
              <span>{{ t('button.setLayout') }}</span>
              <span v-show="isRowCountChange === 2" class="loading loading-ring loading-xs" />
            </button>
            <span v-if="layoutApplied" class="text-xs font-medium text-emerald-700">{{ t('admin.faceUi.layoutApplied') }}</span>
          </div>
          <span v-if="formErr.rowCount" role="alert" class="mt-1 text-xs text-red-600">{{ formErr.rowCount }}</span>
          <span v-else class="config-hint">{{ t('admin.faceUi.columnHint', { total: totalWallCards }) }}</span>
        </label>
      </div>
    </section>

    <section class="config-section">
      <header class="config-section-header">
        <div>
          <h2 class="config-section-title">
            {{ t('admin.section.visualSettings') }}
          </h2>
          <p class="config-section-subtitle">
            {{ t('admin.faceUi.previewHint') }}
          </p>
        </div>
      </header>
      <div class="config-section-body space-y-6">
        <div class="rounded-lg bg-zinc-900 p-4 text-zinc-100">
          <p class="m-0 mb-3 text-xs font-medium text-zinc-400">
            {{ t('admin.faceUi.previewTitle') }}
          </p>
          <div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div
              class="flex flex-col items-center justify-between rounded-lg px-3 py-4 text-center"
              :style="{
                backgroundColor: rgba(cardColorValue, 0.55),
                border: `1px solid ${rgba(cardColorValue, 0.45)}`,
                boxShadow: `0 0 12px ${rgba(cardColorValue, 0.35)}`,
                color: textColorValue,
              }"
            >
              <span class="text-xs opacity-80">E001</span>
              <strong class="my-2 font-bold" :style="{ fontSize: `${previewCardTextSize}px` }">{{ t('admin.faceUi.previewNormal') }}</strong>
              <span class="text-xs opacity-80">研发部 · 工程师</span>
            </div>
            <div
              class="flex flex-col items-center justify-between rounded-lg px-3 py-4 text-center"
              :style="{
                backgroundColor: rgba(patternColorValue, 0.9),
                border: `1px solid ${rgba(patternColorValue, 0.6)}`,
                boxShadow: `0 0 12px ${rgba(patternColorValue, 0.45)}`,
                color: textColorValue,
              }"
            >
              <span class="text-xs opacity-80">E002</span>
              <strong class="my-2 font-bold" :style="{ fontSize: `${previewCardTextSize}px` }">{{ t('admin.faceUi.previewPattern') }}</strong>
              <span class="text-xs opacity-80">产品部 · 经理</span>
            </div>
            <div
              class="flex flex-col items-center justify-between rounded-lg px-3 py-4 text-center"
              :style="{
                backgroundColor: rgba(luckyCardColorValue, 0.85),
                border: `1px solid ${rgba(luckyCardColorValue, 0.7)}`,
                boxShadow: `0 0 14px ${rgba(luckyCardColorValue, 0.55)}`,
                color: textColorValue,
              }"
            >
              <span class="text-xs opacity-80">E003</span>
              <strong class="my-2 font-bold" :style="{ fontSize: `${previewCardTextSize}px` }">{{ t('admin.faceUi.previewWinner') }}</strong>
              <span class="text-xs opacity-80">市场部 · 总监</span>
            </div>
          </div>
        </div>

        <div class="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div class="config-field">
            <span class="label"><span class="label-text">{{ t('table.cardColor') }}</span></span>
            <div class="flex items-center gap-3 rounded-lg border border-zinc-200 px-3 py-2">
              <ColorPicker v-model="cardColorValue" v-model:pure-color="cardColorValue" />
              <code class="text-xs text-zinc-600">{{ cardColorValue }}</code>
            </div>
          </div>
          <div class="config-field">
            <span class="label"><span class="label-text">{{ t('table.winnerColor') }}</span></span>
            <div class="flex items-center gap-3 rounded-lg border border-zinc-200 px-3 py-2">
              <ColorPicker v-model="luckyCardColorValue" v-model:pure-color="luckyCardColorValue" />
              <code class="text-xs text-zinc-600">{{ luckyCardColorValue }}</code>
            </div>
          </div>
          <div class="config-field">
            <span class="label"><span class="label-text">{{ t('table.textColor') }}</span></span>
            <div class="flex items-center gap-3 rounded-lg border border-zinc-200 px-3 py-2">
              <ColorPicker v-model="textColorValue" v-model:pure-color="textColorValue" />
              <code class="text-xs text-zinc-600">{{ textColorValue }}</code>
            </div>
          </div>
        </div>

        <div class="grid grid-cols-1 gap-4 border-t border-zinc-100 pt-5 sm:grid-cols-3">
          <label class="config-field">
            <span class="label"><span class="label-text">{{ t('table.cardWidth') }} (px)</span></span>
            <input v-model="cardSizeValue.width" type="number" :min="numericLimits.cardWidth[0]" :max="numericLimits.cardWidth[1]" step="1" :aria-invalid="!!formErr.cardWidth" class="input input-bordered w-full">
            <span v-if="formErr.cardWidth" role="alert" class="mt-1 text-xs text-red-600">{{ formErr.cardWidth }}</span>
            <span v-else class="config-hint">{{ t('admin.faceUi.rangeHint', { min: numericLimits.cardWidth[0], max: numericLimits.cardWidth[1] }) }}</span>
          </label>
          <label class="config-field">
            <span class="label"><span class="label-text">{{ t('table.cardHeight') }} (px)</span></span>
            <input v-model="cardSizeValue.height" type="number" :min="numericLimits.cardHeight[0]" :max="numericLimits.cardHeight[1]" step="1" :aria-invalid="!!formErr.cardHeight" class="input input-bordered w-full">
            <span v-if="formErr.cardHeight" role="alert" class="mt-1 text-xs text-red-600">{{ formErr.cardHeight }}</span>
            <span v-else class="config-hint">{{ t('admin.faceUi.rangeHint', { min: numericLimits.cardHeight[0], max: numericLimits.cardHeight[1] }) }}</span>
          </label>
          <label class="config-field">
            <span class="label"><span class="label-text">{{ t('table.textSize') }} (px)</span></span>
            <input v-model="textSizeValue" type="number" :min="numericLimits.textSize[0]" :max="numericLimits.textSize[1]" step="1" :aria-invalid="!!formErr.textSize" class="input input-bordered w-full">
            <span v-if="formErr.textSize" role="alert" class="mt-1 text-xs text-red-600">{{ formErr.textSize }}</span>
            <span v-else class="config-hint">{{ t('admin.faceUi.rangeHint', { min: numericLimits.textSize[0], max: numericLimits.textSize[1] }) }}</span>
          </label>
        </div>
      </div>
    </section>

    <section class="config-section">
      <header class="config-section-header">
        <div class="min-w-0 flex-1">
          <h2 class="config-section-title">
            {{ t('admin.section.patternSettings') }}
          </h2>
          <p class="config-section-subtitle">
            {{ t('admin.faceUi.patternHint', { count: patternList.length }) }}
          </p>
        </div>
        <div class="flex shrink-0 items-center gap-2">
          <button type="button" class="admin-btn admin-btn-secondary" @click.stop="clearPattern">
            {{ t('button.clearPattern') }}
          </button>
          <button type="button" class="admin-btn admin-btn-secondary" @click="resetPattern">
            {{ t('button.DefaultPattern') }}
          </button>
        </div>
      </header>
      <div class="config-section-body space-y-5">
        <div class="config-field max-w-xs">
          <span class="label"><span class="label-text">{{ t('table.highlightColor') }}</span></span>
          <div class="flex items-center gap-3 rounded-lg border border-zinc-200 px-3 py-2">
            <ColorPicker v-model="patternColorValue" v-model:pure-color="patternColorValue" />
            <code class="text-xs text-zinc-600">{{ patternColorValue }}</code>
          </div>
        </div>
        <div class="overflow-x-auto">
          <div class="w-max min-w-full">
            <PatternSetting
              :row-count="rowCount" :card-color="cardColor" :pattern-color="patternColor"
              :pattern-list="patternList"
              @update:pattern-list="globalConfig.setPatternList"
            />
          </div>
        </div>
        <div class="border-t border-zinc-100 pt-2">
          <label class="config-toggle-row">
            <span class="min-w-0">
              <span class="block text-sm font-medium text-zinc-900">{{ t('table.alwaysDisplay') }}</span>
              <span class="mt-0.5 block text-xs leading-5 text-zinc-500">{{ t('admin.faceUi.alwaysDisplayHint') }}</span>
            </span>
            <input
              type="checkbox" :checked="isShowPrizeListValue" class="toggle shrink-0"
              @change="isShowPrizeListValue = !isShowPrizeListValue"
            >
          </label>
          <label class="config-toggle-row">
            <span class="min-w-0">
              <span class="block text-sm font-medium text-zinc-900">{{ t('table.avatarDisplay') }}</span>
              <span class="mt-0.5 block text-xs leading-5 text-zinc-500">{{ t('admin.faceUi.avatarDisplayHint') }}</span>
            </span>
            <input
              type="checkbox" :checked="isShowAvatarValue" class="toggle shrink-0"
              @change="isShowAvatarValue = !isShowAvatarValue"
            >
          </label>
        </div>
      </div>
    </section>

    <DataBackup />

    <section class="config-section-danger">
      <header class="config-section-header border-red-100">
        <div>
          <h2 class="config-section-title text-red-700">
            {{ t('admin.faceUi.dangerTitle') }}
          </h2>
          <p class="config-section-subtitle">
            {{ t('admin.faceUi.dangerSubtitle') }}
          </p>
        </div>
      </header>
      <div class="config-section-body flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p class="m-0 max-w-2xl text-sm leading-6 text-zinc-600">
          {{ t('admin.faceUi.dangerResetHint') }}
        </p>
        <button type="button" class="admin-btn admin-btn-danger shrink-0 self-start sm:self-center" @click="confirmResetAll">
          {{ t('button.resetAllData') }}
        </button>
      </div>
    </section>
  </div>
</template>

<style lang='scss' scoped></style>
