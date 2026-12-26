<script setup lang='ts'>
import type { IPersonConfig } from '@/types/storeType'
import dayjs from 'dayjs'
import { storeToRefs } from 'pinia'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import ConfirmDialog from '@/components/ConfirmDialog/index.vue'
import DaisyuiTable from '@/components/DaisyuiTable/index.vue'
import useStore from '@/store'
import { getDefaultPersonList } from '@/store/data'
import { addOtherInfo } from '@/utils'
import { compressAvatarFile, getStoredAvatarKey, makeStoredAvatarRef, MAX_AVATAR_FILE_BYTES, stripFileExtension } from '@/utils/avatar'
import { readFileBinary } from '@/utils/file'
import { avatarDbStore } from '@/utils/mediaStore'
import { buildPersonExportRows } from '@/utils/personExport'
import { importLimits } from '@/utils/personImport'

const { t } = useI18n()
const personConfig = useStore().personConfig
const prizeConfig = useStore().prizeConfig
const globalConfig = useStore().globalConfig
const { getAllPersonList: allPersonList, getAlreadyPersonList: alreadyPersonList, getNotPersonList: notPersonList } = storeToRefs(personConfig)

const limitType = '.xlsx,.xls'
const maxExcelFileSize = importLimits.bytes
const importError = ref('')
const importing = ref(false)
const avatarUploading = ref(false)
const avatarNotice = ref('')
const confirmDialog = ref<InstanceType<typeof ConfirmDialog>>()

// Search and filter state
const searchQuery = ref('')
const statusFilter = ref<'all' | 'notWin' | 'won'>('all')

const filteredPersonList = computed(() => {
  const keyword = searchQuery.value.trim().toLowerCase()
  return allPersonList.value.filter((person) => {
    if (statusFilter.value === 'won' && !person.isWin)
      return false
    if (statusFilter.value === 'notWin' && person.isWin)
      return false
    if (!keyword)
      return true
    return [person.uid, person.name, person.department, person.identity]
      .some(field => String(field ?? '').toLowerCase().includes(keyword))
  })
})

const hasActiveFilter = computed(() => Boolean(searchQuery.value.trim()) || statusFilter.value !== 'all')

function clearFilters() {
  searchQuery.value = ''
  statusFilter.value = 'all'
}

// Single-person add modal
const addPersonDialog = ref<HTMLDialogElement>()
const newPersonForm = ref({
  uid: '',
  name: '',
  department: '',
  identity: '',
})
const newPersonError = ref('')

function openAddPersonDialog() {
  newPersonForm.value = { uid: '', name: '', department: '', identity: '' }
  newPersonError.value = ''
  addPersonDialog.value?.showModal()
}

function submitNewPerson() {
  const uid = newPersonForm.value.uid.trim()
  const name = newPersonForm.value.name.trim()
  if (!uid || allPersonList.value.some(person => person.uid === uid)) {
    newPersonError.value = t('admin.personForm.uidRequired')
    return
  }
  if (!name) {
    newPersonError.value = t('admin.personForm.nameRequired')
    return
  }
  const now = dayjs().format('YYYY-MM-DD HH:mm:ss')
  const nextId = allPersonList.value.reduce((max, item) => Math.max(max, item.id), -1) + 1
  const entry: IPersonConfig = {
    id: nextId,
    uid,
    name,
    department: newPersonForm.value.department.trim(),
    identity: newPersonForm.value.identity.trim(),
    avatar: '',
    isWin: false,
    x: 1,
    y: 1,
    createTime: now,
    updateTime: now,
    prizeName: [],
    prizeId: [],
    prizeTime: [],
  }
  personConfig.addNotPersonList([entry])
  personConfig.updatePersonLayout(globalConfig.getRowCount)
  addPersonDialog.value?.close()
}

function loadSamplePeople() {
  const apply = async () => {
    await avatarDbStore.clear().catch(() => {})
    personConfig.setDefaultPersonList()
    personConfig.updatePersonLayout(globalConfig.getRowCount)
    prizeConfig.resetDrawProgress()
  }
  if (allPersonList.value.length > 0) {
    confirmDialog.value?.open(
      t('dialog.replacePeople', { count: 50 }),
      apply,
      { title: t('button.useDefault'), variant: 'warning' },
    )
  }
  else {
    apply()
  }
}

async function handleFileChange(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  importError.value = ''

  if (!file || importing.value) {
    return
  }
  if (file.size > maxExcelFileSize) {
    importError.value = t('error.fileTooLarge', { size: 10 })
    input.value = ''
    return
  }

  importing.value = true
  try {
    const { importPeople } = await import('@/utils/importWorker')
    const dataBinary = await readFileBinary(file)
    const mappedData = await importPeople(dataBinary)
    const allData = addOtherInfo(mappedData) as IPersonConfig[]
    const replace = async () => {
      await avatarDbStore.clear().catch(() => {})
      personConfig.deleteAllPerson()
      personConfig.addNotPersonList(allData)
      personConfig.updatePersonLayout(globalConfig.getRowCount)
      prizeConfig.resetDrawProgress()
    }
    if (allPersonList.value.length) {
      confirmDialog.value?.open(
        t('dialog.replacePeople', { count: allData.length }),
        replace,
        { title: t('button.importData'), variant: 'warning' },
      )
    }
    else {
      await replace()
    }
  }
  catch (error) {
    console.error('Failed to import participant workbook', error)
    importError.value = t(`error.${error instanceof Error && ['importLimit', 'importTimeout', 'importUnsupported'].includes(error.message) ? error.message : 'importInvalid'}`)
  }
  finally {
    importing.value = false
    input.value = ''
  }
}

async function handleAvatarUpload(e: Event) {
  const input = e.target as HTMLInputElement
  const files = Array.from(input.files ?? [])
  avatarNotice.value = ''
  importError.value = ''
  if (!files.length || avatarUploading.value)
    return

  avatarUploading.value = true
  try {
    const byUid = new Map<string, IPersonConfig>()
    const byName = new Map<string, IPersonConfig | null>()
    for (const person of allPersonList.value) {
      byUid.set(person.uid.trim().toLowerCase(), person)
      const nameKey = person.name.trim().toLowerCase()
      if (byName.has(nameKey))
        byName.set(nameKey, null) // Ambiguous duplicate name: only match by uid.
      else
        byName.set(nameKey, person)
    }

    let matched = 0
    let unmatched = 0
    let skipped = 0
    const pendingAvatarUpdates: Array<{ person: IPersonConfig, avatarRef: string }> = []

    try {
      for (const file of files) {
        if (!file.type.startsWith('image/') || file.size > MAX_AVATAR_FILE_BYTES) {
          skipped++
          continue
        }
        const stem = stripFileExtension(file.name).toLowerCase()
        const person = byUid.get(stem) ?? byName.get(stem) ?? null
        if (!person) {
          unmatched++
          continue
        }
        const dataUrl = await compressAvatarFile(file)
        await avatarDbStore.setItem(person.uid, dataUrl)
        pendingAvatarUpdates.push({ person, avatarRef: makeStoredAvatarRef(person.uid) })
        matched++
      }
    }
    finally {
      // Batch store mutations into one reactive patch so Pinia writes IndexedDB once.
      if (pendingAvatarUpdates.length > 0) {
        personConfig.$patch(() => {
          for (const { person, avatarRef } of pendingAvatarUpdates) {
            person.avatar = avatarRef
          }
        })
      }
    }

    avatarNotice.value = t('admin.avatarUploadResult', { matched, unmatched, skipped })
  }
  catch (error) {
    console.error('Failed to upload participant avatars', error)
    importError.value = t('error.storageFailed')
  }
  finally {
    avatarUploading.value = false
    input.value = ''
  }
}

async function exportData() {
  const data = buildPersonExportRows(allPersonList.value, key => t(key))
  if (data.length > 0) {
    const XLSX = await import('xlsx')
    const dataBinary = XLSX.utils.json_to_sheet(data)
    const dataBinaryBinary = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(dataBinaryBinary, dataBinary, 'Sheet1')
    XLSX.writeFile(dataBinaryBinary, 'data.xlsx')
  }
}

function confirmResetWinners() {
  confirmDialog.value?.open(
    t('dialog.dialogResetWinner'),
    () => {
      personConfig.resetAlreadyPerson()
      prizeConfig.resetDrawProgress()
    },
    { title: t('button.resetData'), confirmText: t('button.resetData'), variant: 'warning' },
  )
}

function confirmDeleteAll() {
  confirmDialog.value?.open(
    t('dialog.dialogDelAllPerson', { count: allPersonList.value.length }),
    async () => {
      await avatarDbStore.clear().catch(() => {})
      personConfig.deleteAllPerson()
      prizeConfig.resetDrawProgress()
    },
    { title: t('button.allDelete'), confirmText: t('button.allDelete'), variant: 'error' },
  )
}

function delPersonItem(row: IPersonConfig) {
  const msg = row.isWin
    ? t('dialog.deleteWonPerson', { name: row.name })
    : t('dialog.deletePerson', { name: row.name })
  confirmDialog.value?.open(
    msg,
    async () => {
      const avatarKey = getStoredAvatarKey(row.avatar)
      if (avatarKey)
        await avatarDbStore.removeItem(avatarKey).catch(() => {})
      personConfig.deletePerson(row)
    },
    { title: t('button.delete'), confirmText: t('button.delete'), variant: 'error' },
  )
}

async function downloadTemplate() {
  const defaultPersonList = getDefaultPersonList(50)
  const templateData = defaultPersonList.map(person => ({
    [t('data.number')]: person.uid,
    [t('data.name')]: person.name,
    [t('data.department')]: person.department,
    [t('data.identity')]: person.identity,
  }))
  const XLSX = await import('xlsx')
  const worksheet = XLSX.utils.json_to_sheet(templateData)
  const workbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Sheet1')
  XLSX.writeFile(workbook, t('data.xlsxName'))
}

const tableColumns = computed(() => [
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
    label: t('data.isWin'),
    props: 'isWin',
    formatValue(row: IPersonConfig) {
      return row.isWin ? `${t('data.yes')}（${row.prizeName.join('、')}）` : t('data.no')
    },
  },
  {
    label: t('data.operation'),
    actions: [
      {
        label: t('data.delete'),
        type: 'admin-btn-danger',
        onClick: (row: IPersonConfig) => {
          delPersonItem(row)
        },
      },
    ],
  },
])
</script>

<template>
  <div class="config-page">
    <div class="config-stat-bar">
      <div class="config-stat-item">
        <p class="config-stat-label">
          {{ t('admin.stats.totalPeople') }}
        </p>
        <p class="config-stat-value">
          {{ allPersonList.length }}
        </p>
      </div>
      <div class="config-stat-item">
        <p class="config-stat-label">
          {{ t('admin.stats.availablePeople') }}
        </p>
        <p class="config-stat-value">
          {{ notPersonList.length }}
        </p>
      </div>
      <div class="config-stat-item">
        <p class="config-stat-label">
          {{ t('admin.stats.wonPeople') }}
        </p>
        <p class="config-stat-value">
          {{ alreadyPersonList.length }}
        </p>
      </div>
    </div>

    <div class="config-toolbar">
      <div class="flex flex-wrap items-center gap-2">
        <label for="person-import" class="admin-btn admin-btn-primary" :class="{ 'is-disabled': importing }" :title="t('tooltip.uploadExcelTip')">
          {{ t('button.importData') }}
        </label>
        <input id="person-import" type="file" class="hidden" :accept="limitType" :disabled="importing" @change="handleFileChange">

        <button type="button" class="admin-btn admin-btn-secondary" @click="openAddPersonDialog">
          {{ t('button.addPerson') }}
        </button>

        <label
          for="avatar-batch-upload"
          class="admin-btn admin-btn-secondary"
          :class="{ 'is-disabled': avatarUploading || allPersonList.length === 0 }"
          :title="t('admin.avatarUploadHint')"
        >
          {{ t('button.uploadAvatars') }}
        </label>
        <input
          id="avatar-batch-upload"
          type="file"
          class="hidden"
          accept="image/*"
          multiple
          :disabled="avatarUploading || allPersonList.length === 0"
          @change="handleAvatarUpload"
        >

        <button type="button" class="admin-btn admin-btn-secondary" :title="t('tooltip.downloadTemplateTip')" @click="downloadTemplate">
          {{ t('button.downloadTemplate') }}
        </button>
        <button type="button" class="admin-btn admin-btn-secondary" :disabled="allPersonList.length === 0" @click="exportData">
          {{ t('button.exportResult') }}
        </button>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <button type="button" class="admin-btn admin-btn-secondary" :disabled="alreadyPersonList.length === 0" @click="confirmResetWinners">
          {{ t('button.resetData') }}
        </button>
        <button type="button" class="admin-btn admin-btn-danger" :disabled="allPersonList.length === 0" @click="confirmDeleteAll">
          {{ t('button.allDelete') }}
        </button>
      </div>
    </div>

    <p v-if="importing" role="status" class="m-0 flex items-center gap-2 text-sm text-zinc-700">
      <span class="loading loading-spinner loading-sm" />{{ t('admin.importing') }}
    </p>
    <p v-if="avatarUploading" role="status" class="m-0 flex items-center gap-2 text-sm text-zinc-700">
      <span class="loading loading-spinner loading-sm" />{{ t('admin.avatarUploading') }}
    </p>
    <div v-if="avatarNotice" role="status" class="config-notice">
      <span>{{ avatarNotice }}</span>
      <button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" @click="avatarNotice = ''">
        {{ t('button.close') }}
      </button>
    </div>
    <div v-if="importError" role="alert" class="config-notice config-notice-error">
      {{ importError }}
    </div>

    <section class="config-section">
      <header class="config-section-header">
        <div class="inline-flex rounded-lg bg-zinc-100 p-0.5">
          <button
            type="button" class="rounded-md px-3 py-1 text-xs font-medium transition-colors"
            :class="statusFilter === 'all' ? 'bg-white text-zinc-900 shadow-sm' : 'text-zinc-600 hover:text-zinc-900'"
            @click="statusFilter = 'all'"
          >
            {{ t('admin.search.filterAll') }} ({{ allPersonList.length }})
          </button>
          <button
            type="button" class="rounded-md px-3 py-1 text-xs font-medium transition-colors"
            :class="statusFilter === 'notWin' ? 'bg-white text-zinc-900 shadow-sm' : 'text-zinc-600 hover:text-zinc-900'"
            @click="statusFilter = 'notWin'"
          >
            {{ t('admin.search.filterNotWin') }} ({{ notPersonList.length }})
          </button>
          <button
            type="button" class="rounded-md px-3 py-1 text-xs font-medium transition-colors"
            :class="statusFilter === 'won' ? 'bg-white text-zinc-900 shadow-sm' : 'text-zinc-600 hover:text-zinc-900'"
            @click="statusFilter = 'won'"
          >
            {{ t('admin.search.filterWon') }} ({{ alreadyPersonList.length }})
          </button>
        </div>
        <div class="flex w-full items-center gap-2 sm:w-auto">
          <input
            v-model="searchQuery" type="search" :placeholder="t('admin.search.personPlaceholder')"
            class="input input-bordered input-sm w-full sm:w-64"
          >
          <button v-if="hasActiveFilter" type="button" class="admin-btn admin-btn-ghost admin-btn-sm" @click="clearFilters">
            {{ t('admin.search.clearFilter') }}
          </button>
        </div>
      </header>

      <div v-if="allPersonList.length === 0" class="config-empty">
        <p class="m-0 max-w-md leading-6">
          {{ t('admin.mediaUi.personEmptyHint') }}
        </p>
        <p class="m-0 text-xs text-zinc-400">
          {{ t('admin.importLimits') }}
        </p>
        <div class="mt-2 flex flex-wrap justify-center gap-2">
          <label for="person-import" class="admin-btn admin-btn-primary">{{ t('button.importData') }}</label>
          <button type="button" class="admin-btn admin-btn-secondary" @click="loadSamplePeople">
            {{ t('button.useDefault') }}
          </button>
        </div>
      </div>
      <div v-else-if="filteredPersonList.length === 0" class="config-empty">
        <p class="m-0">
          {{ t('admin.search.noMatch') }}
        </p>
        <button type="button" class="admin-btn admin-btn-secondary admin-btn-sm" @click="clearFilters">
          {{ t('admin.search.clearFilter') }}
        </button>
      </div>
      <DaisyuiTable v-else :table-columns="tableColumns" :data="filteredPersonList" />
    </section>

    <p v-if="allPersonList.length > 0" class="m-0 text-xs text-zinc-400">
      {{ t('admin.importLimits') }}
    </p>

    <dialog ref="addPersonDialog" class="border-none modal">
      <div class="modal-box max-w-md rounded-xl border border-zinc-200 bg-white p-6 text-zinc-900 shadow-lg">
        <h3 class="m-0 text-base font-semibold text-zinc-900">
          {{ t('admin.personForm.title') }}
        </h3>
        <p class="mt-1.5 mb-4 text-xs leading-5 text-zinc-500">
          {{ t('admin.personForm.hint') }}
        </p>
        <form class="space-y-3" @submit.prevent="submitNewPerson">
          <label class="config-field">
            <span class="label"><span class="label-text">{{ t('data.number') }} *</span></span>
            <input v-model="newPersonForm.uid" type="text" :placeholder="t('admin.personForm.uidPlaceholder')" class="input input-bordered input-sm w-full">
          </label>
          <label class="config-field">
            <span class="label"><span class="label-text">{{ t('data.name') }} *</span></span>
            <input v-model="newPersonForm.name" type="text" :placeholder="t('admin.personForm.namePlaceholder')" class="input input-bordered input-sm w-full">
          </label>
          <label class="config-field">
            <span class="label"><span class="label-text">{{ t('data.department') }}</span></span>
            <input v-model="newPersonForm.department" type="text" :placeholder="t('admin.personForm.departmentPlaceholder')" class="input input-bordered input-sm w-full">
          </label>
          <label class="config-field">
            <span class="label"><span class="label-text">{{ t('data.identity') }}</span></span>
            <input v-model="newPersonForm.identity" type="text" :placeholder="t('admin.personForm.identityPlaceholder')" class="input input-bordered input-sm w-full">
          </label>
          <p v-if="newPersonError" role="alert" class="m-0 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {{ newPersonError }}
          </p>
          <div class="modal-action mt-5 flex items-center justify-end gap-2">
            <button type="button" class="admin-btn admin-btn-secondary" @click="addPersonDialog?.close()">
              {{ t('button.cancel') }}
            </button>
            <button type="submit" class="admin-btn admin-btn-primary">
              {{ t('button.confirm') }}
            </button>
          </div>
        </form>
      </div>
    </dialog>

    <ConfirmDialog ref="confirmDialog" />
  </div>
</template>

<style lang='scss' scoped></style>
