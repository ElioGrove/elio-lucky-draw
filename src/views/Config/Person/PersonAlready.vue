<script setup lang='ts'>
import type { IPersonConfig } from '@/types/storeType'
import { storeToRefs } from 'pinia'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import DaisyuiTable from '@/components/DaisyuiTable/index.vue'
import useStore from '@/store'
import { buildPersonExportRows } from '@/utils/personExport'

const { t } = useI18n()
const personConfig = useStore().personConfig

const { getAlreadyPersonList: alreadyPersonList } = storeToRefs(personConfig)

function handleMoveNotPerson(row: IPersonConfig) {
  personConfig.moveAlreadyToNot(row)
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
    label: t('data.operation'),
    actions: [
      {
        label: t('data.removePerson'),
        type: 'btn-info',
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
    <div class="config-toolbar">
      <button
        class="btn btn-accent btn-outline btn-sm"
        :disabled="alreadyPersonList.length === 0"
        @click="exportWinners"
      >
        {{ t('button.exportResult') }}
      </button>
      <div class="ml-auto rounded-lg bg-base-100 px-3 py-2 text-sm shadow-sm">
        <span class="text-base-content/60">{{ t('table.luckyPeopleNumber') }}</span>
        <strong class="ml-2 tabular-nums">{{ alreadyPersonList.length }}</strong>
      </div>
    </div>
    <section class="config-section">
      <DaisyuiTable :table-columns="tableColumnsList" :data="alreadyPersonList" />
    </section>
  </div>
</template>

<style lang='scss' scoped></style>
