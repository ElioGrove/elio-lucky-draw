<script setup lang='ts'>
import type { DrawAuditAction, IPersonConfig } from '@/types/storeType'
import { storeToRefs } from 'pinia'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import ConfirmDialog from '@/components/ConfirmDialog/index.vue'
import DaisyuiTable from '@/components/DaisyuiTable/index.vue'
import { useDrawGuard } from '@/hooks/useDrawGuard'
import useStore from '@/store'
import { buildPersonExportRows, sanitizeSpreadsheetCell } from '@/utils/personExport'

const { t } = useI18n()
const { editWinners } = useDrawGuard()
const router = useRouter()
const personConfig = useStore().personConfig
const prizeConfig = useStore().prizeConfig
const { getAlreadyPersonList: alreadyPersonList } = storeToRefs(personConfig)
const { getAuditLog: auditLog } = storeToRefs(prizeConfig)

function formatAuditAction(action: DrawAuditAction): string {
  switch (action) {
    case 'void_round':
      return t('admin.audit.actionVoidRound')
    case 'void_winner':
      return t('admin.audit.actionVoidWinner')
    case 'redraw_winner':
      return t('admin.audit.actionRedrawWinner')
    case 'revoke_winner':
      return t('admin.audit.actionRevokeWinner')
    case 'revoke_all':
      return t('admin.audit.actionRevokeAll')
    case 'delete_winner':
      return t('admin.audit.actionDeleteWinner')
  }
}

const confirmDialog = ref<InstanceType<typeof ConfirmDialog>>()
const revokeDialog = ref<HTMLDialogElement>()
const revokingPerson = ref<IPersonConfig | null>(null)
const searchQuery = ref('')
const selectedPrizeFilter = ref('')

const wonPrizeNames = computed(() => {
  const names = new Set<string>()
  for (const person of alreadyPersonList.value) {
    for (const { prizeName } of person.wins) {
      if (prizeName)
        names.add(prizeName)
    }
  }
  return [...names]
})

const filteredWinners = computed(() => {
  const keyword = searchQuery.value.trim().toLowerCase()
  return alreadyPersonList.value.filter((person) => {
    if (selectedPrizeFilter.value && !person.wins.some(win => win.prizeName === selectedPrizeFilter.value))
      return false
    if (!keyword)
      return true
    return [person.uid, person.name, person.department, person.identity, ...person.wins.map(win => win.prizeName)]
      .some(field => String(field ?? '').toLowerCase().includes(keyword))
  })
})

const hasActiveFilter = computed(() => Boolean(searchQuery.value.trim()) || Boolean(selectedPrizeFilter.value))

function clearFilters() {
  searchQuery.value = ''
  selectedPrizeFilter.value = ''
}

function handleMoveNotPerson(row: IPersonConfig) {
  if (row.wins.length > 1) {
    revokingPerson.value = row
    revokeDialog.value?.showModal()
    return
  }
  confirmDialog.value?.open(
    t('dialog.removeWinner', { name: row.name }),
    () => revoke(row),
    { title: t('data.removePerson'), confirmText: t('button.confirm'), variant: 'warning' },
  )
}

function revoke(person: IPersonConfig, prizeId?: string) {
  return editWinners(
    () => alreadyPersonList.value.includes(person) && (prizeId === undefined || person.wins.some(win => win.prizeId === prizeId)),
    () => {
      if (prizeId === undefined)
        personConfig.moveAlreadyToNot(person)
      else
        personConfig.moveSinglePrizeToNot(person, prizeId)
    },
  )
}

async function confirmRevoke(prizeId?: string) {
  const person = revokingPerson.value
  if (!person)
    return
  await revoke(person, prizeId)
  revokeDialog.value?.close()
  revokingPerson.value = null
}

async function exportWinners() {
  const data = buildPersonExportRows(alreadyPersonList.value, key => t(key))
  if (data.length > 0 || auditLog.value.length > 0) {
    const XLSX = await import('xlsx')
    const workbook = XLSX.utils.book_new()
    if (data.length > 0) {
      const worksheet = XLSX.utils.json_to_sheet(data)
      XLSX.utils.book_append_sheet(workbook, worksheet, 'Sheet1')
    }
    if (auditLog.value.length > 0) {
      const auditRows = auditLog.value.map(entry => ({
        [t('admin.audit.time')]: sanitizeSpreadsheetCell(entry.time),
        [t('admin.audit.action')]: sanitizeSpreadsheetCell(formatAuditAction(entry.action)),
        [t('admin.audit.prize')]: sanitizeSpreadsheetCell(entry.prizeName),
        [t('admin.audit.winners')]: sanitizeSpreadsheetCell(entry.winners.map(w => `${w.name}(${w.uid})`).join('、')),
      }))
      const auditSheet = XLSX.utils.json_to_sheet(auditRows)
      XLSX.utils.book_append_sheet(workbook, auditSheet, 'AuditLog')
    }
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
      return row.wins.map(win => win.prizeName).join('、')
    },
  },
  {
    label: t('data.prizeTime'),
    props: 'prizeTime',
    formatValue(row: IPersonConfig) {
      return row.wins.map(win => win.time).join('、')
    },
  },
  {
    label: t('data.operation'),
    actions: [
      {
        label: t('data.removePerson'),
        type: 'admin-btn-danger',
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
      <div class="flex flex-wrap items-center gap-2">
        <button
          type="button"
          class="admin-btn admin-btn-primary"
          :disabled="alreadyPersonList.length === 0 && auditLog.length === 0"
          @click="exportWinners"
        >
          {{ t('button.exportWinners') }}
        </button>
      </div>
      <div class="text-sm text-zinc-500">
        {{ t('admin.stats.wonPeople') }}
        <strong class="ml-1.5 font-semibold tabular-nums text-zinc-900">{{ alreadyPersonList.length }}</strong>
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
          <button v-if="hasActiveFilter" type="button" class="admin-btn admin-btn-ghost admin-btn-sm" @click="clearFilters">
            {{ t('admin.search.clearFilter') }}
          </button>
        </div>
      </header>

      <div v-if="alreadyPersonList.length === 0" class="config-empty">
        <p class="m-0 max-w-md leading-6">
          {{ t('admin.mediaUi.winnerEmptyHint') }}
        </p>
        <button type="button" class="admin-btn admin-btn-primary mt-2" @click="router.push('/home')">
          {{ t('admin.readiness.goDraw') }}
        </button>
      </div>
      <div v-else-if="filteredWinners.length === 0" class="config-empty">
        <p class="m-0">
          {{ t('admin.search.noMatch') }}
        </p>
        <button type="button" class="admin-btn admin-btn-secondary admin-btn-sm" @click="clearFilters">
          {{ t('admin.search.clearFilter') }}
        </button>
      </div>
      <DaisyuiTable v-else :table-columns="tableColumnsList" :data="filteredWinners" />
    </section>

    <section v-if="auditLog.length > 0" class="config-section">
      <header class="config-section-header">
        <div>
          <h3 class="m-0 text-sm font-semibold text-zinc-900">
            {{ t('admin.audit.title') }}
          </h3>
          <p class="mt-0.5 mb-0 text-xs text-zinc-500">
            {{ t('admin.audit.subtitle') }}
          </p>
        </div>
        <span class="text-xs text-zinc-500 tabular-nums">
          {{ t('admin.itemCount', { count: auditLog.length }) }}
        </span>
      </header>
      <div class="overflow-x-auto">
        <table class="table table-sm w-full">
          <thead>
            <tr>
              <th>{{ t('admin.audit.time') }}</th>
              <th>{{ t('admin.audit.action') }}</th>
              <th>{{ t('admin.audit.prize') }}</th>
              <th>{{ t('admin.audit.winners') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="entry in auditLog" :key="entry.id">
              <td class="whitespace-nowrap tabular-nums text-xs text-zinc-500">
                {{ entry.time }}
              </td>
              <td class="whitespace-nowrap">
                <span class="rounded bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800 border border-amber-200">
                  {{ formatAuditAction(entry.action) }}
                </span>
              </td>
              <td class="font-medium text-zinc-900">
                {{ entry.prizeName }}
              </td>
              <td class="text-zinc-700">
                {{ entry.winners.map(w => `${w.name} (${w.uid})`).join('、') }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <dialog ref="revokeDialog" class="border-none modal" @close="revokingPerson = null">
      <div v-if="revokingPerson" class="modal-box max-w-md rounded-xl border border-zinc-200 bg-white p-6 text-zinc-900 shadow-lg">
        <h3 class="m-0 text-base font-semibold text-zinc-900">
          {{ t('dialog.revokePrizeTitle', { name: revokingPerson.name }) }}
        </h3>
        <p class="mt-2 mb-0 text-sm text-zinc-600">
          {{ t('dialog.revokePrizeDesc') }}
        </p>
        <div class="mt-4 flex flex-col gap-2">
          <div
            v-for="win in revokingPerson.wins"
            :key="win.prizeId"
            class="flex items-center justify-between gap-2 rounded-lg border border-zinc-200 px-3 py-2"
          >
            <div class="min-w-0">
              <div class="truncate text-sm font-medium text-zinc-900">
                {{ win.prizeName || win.prizeId }}
              </div>
              <div class="text-xs text-zinc-500 tabular-nums">
                {{ win.time }}
              </div>
            </div>
            <button type="button" class="admin-btn admin-btn-danger admin-btn-sm shrink-0" @click="confirmRevoke(win.prizeId)">
              {{ t('button.revokeSinglePrize') }}
            </button>
          </div>
        </div>
        <div class="modal-action mt-6 flex items-center justify-between gap-2">
          <button type="button" class="admin-btn admin-btn-danger-solid" @click="confirmRevoke()">
            {{ t('button.revokeAllPrizes') }}
          </button>
          <button type="button" class="admin-btn admin-btn-secondary" @click="revokeDialog?.close()">
            {{ t('button.cancel') }}
          </button>
        </div>
      </div>
    </dialog>

    <ConfirmDialog ref="confirmDialog" />
  </div>
</template>

<style lang='scss' scoped></style>
