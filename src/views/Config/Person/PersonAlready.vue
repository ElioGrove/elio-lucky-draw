<script setup lang='ts'>
import type { IPersonConfig } from '@/types/storeType'
import { storeToRefs } from 'pinia'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import ConfirmDialog from '@/components/ConfirmDialog/index.vue'
import DaisyuiTable from '@/components/DaisyuiTable/index.vue'
import useStore from '@/store'
import { buildPersonExportRows } from '@/utils/personExport'

const { t } = useI18n()
const router = useRouter()
const personConfig = useStore().personConfig
const { getAlreadyPersonList: alreadyPersonList } = storeToRefs(personConfig)

const confirmDialog = ref<InstanceType<typeof ConfirmDialog>>()
const searchQuery = ref('')
const selectedPrizeFilter = ref('')

const wonPrizeNames = computed(() => {
  const names = new Set<string>()
  for (const person of alreadyPersonList.value) {
    for (const prizeName of person.prizeName) {
      if (prizeName)
        names.add(prizeName)
    }
  }
  return [...names]
})

const filteredWinners = computed(() => {
  const keyword = searchQuery.value.trim().toLowerCase()
  return alreadyPersonList.value.filter((person) => {
    if (selectedPrizeFilter.value && !person.prizeName.includes(selectedPrizeFilter.value))
      return false
    if (!keyword)
      return true
    return [person.uid, person.name, person.department, person.identity, ...person.prizeName]
      .some(field => String(field ?? '').toLowerCase().includes(keyword))
  })
})

const hasActiveFilter = computed(() => Boolean(searchQuery.value.trim()) || Boolean(selectedPrizeFilter.value))

function clearFilters() {
  searchQuery.value = ''
  selectedPrizeFilter.value = ''
}

function handleMoveNotPerson(row: IPersonConfig) {
  confirmDialog.value?.open(
    t('dialog.removeWinner', { name: row.name }),
    () => personConfig.moveAlreadyToNot(row),
    { title: t('data.removePerson'), confirmText: t('button.confirm'), variant: 'warning' },
  )
}

async function exportWinners() {
  const data = buildPersonExportRows(alreadyPersonList.value, key => t(key))
  if (data.length > 0) {
    const XLSX = await import('xlsx')
    const worksheet = XLSX.utils.json_to_sheet(data)
    const workbook = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Sheet1')
    XLSX.writeFile(workbook, 'winners.xlsx')
  }
}

const tableColumnsList = computed(() => [
  {
    label: t('data.number'),
    props: 'uid',
  },
  {
    label: t('data.name'),
    props: 'name',
  },
  {
    label: t('data.department'),
    props: 'department',
  },
  {
    label: t('data.identity'),
    props: 'identity',
  },
  {
    label: t('data.prizeName'),
    props: 'prizeName',
    formatValue(row: IPersonConfig) {
      return row.prizeName.join('、')
    },
  },
  {
    label: t('data.prizeTime'),
    props: 'prizeTime',
    formatValue(row: IPersonConfig) {
      return row.prizeTime.join('、')
    },
  },
  {
    label: t('data.operation'),
    actions: [
      {
        label: t('data.removePerson'),
        type: 'btn-warning btn-outline',
        onClick: (row: IPersonConfig) => {
          handleMoveNotPerson(row)
        },
      },
    ],
  },
])
</script>

<template>
  <div class="config-page">
    <div class="config-toolbar justify-between">
      <div class="flex flex-wrap items-center gap-2">
        <button
          type="button"
          class="btn btn-primary btn-sm"
          :disabled="alreadyPersonList.length === 0"
          @click="exportWinners"
        >
          {{ t('button.exportWinners') }}
        </button>
      </div>
      <div class="rounded-lg bg-base-100 px-3 py-1.5 text-sm shadow-sm">
        <span class="text-base-content/60">{{ t('admin.stats.wonPeople') }}</span>
        <strong class="ml-2 tabular-nums text-success">{{ alreadyPersonList.length }}</strong>
      </div>
    </div>

    <section class="config-section">
      <header v-if="alreadyPersonList.length > 0" class="config-section-header">
        <div class="flex flex-wrap items-center gap-2">
          <select v-model="selectedPrizeFilter" class="select select-bordered select-sm">
            <option value="">
              {{ t('admin.search.allPrizes') }}
            </option>
            <option v-for="name in wonPrizeNames" :key="name" :value="name">
              {{ name }}
            </option>
          </select>
        </div>
        <div class="flex w-full items-center gap-2 sm:w-auto">
          <input
            v-model="searchQuery" type="search" :placeholder="t('admin.search.winnerPlaceholder')"
            class="input input-bordered input-sm w-full sm:w-64"
          >
          <button v-if="hasActiveFilter" type="button" class="btn btn-ghost btn-xs whitespace-nowrap" @click="clearFilters">
            {{ t('admin.search.clearFilter') }}
          </button>
        </div>
      </header>

      <div v-if="alreadyPersonList.length === 0" class="config-empty">
        <p class="m-0 max-w-md leading-6">
          {{ t('admin.mediaUi.winnerEmptyHint') }}
        </p>
        <button type="button" class="btn btn-primary btn-sm mt-2" @click="router.push('/home')">
          {{ t('admin.readiness.goDraw') }}
        </button>
      </div>
      <div v-else-if="filteredWinners.length === 0" class="config-empty">
        <p class="m-0">
          {{ t('admin.search.noMatch') }}
        </p>
        <button type="button" class="btn btn-ghost btn-sm" @click="clearFilters">
          {{ t('admin.search.clearFilter') }}
        </button>
      </div>
      <DaisyuiTable v-else :table-columns="tableColumnsList" :data="filteredWinners" />
    </section>

    <ConfirmDialog ref="confirmDialog" />
  </div>
</template>

<style lang='scss' scoped></style>
