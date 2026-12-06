<script setup lang='ts'>
import type { PropType } from 'vue'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'

type TableRow = Record<string, unknown> & { id: string | number }

export interface TableAction<T = any> {
  label: string
  type?: string
  onClick: (row: T) => void
}

export interface TableColumn<T = any> {
  label?: string
  props?: string
  formatValue?: (row: T) => string
  actions?: TableAction<T>[]
}

const props = defineProps({
  data: {
    type: Array as PropType<TableRow[]>,
    default: () => [],
  },
  tableColumns: {
    type: Array as PropType<TableColumn[]>,
    default: () => [],
  },
})
const { t } = useI18n()
const page = ref(1)
const pageSize = ref(50)
const pageCount = computed(() => Math.max(1, Math.ceil(props.data.length / pageSize.value)))
const visibleRows = computed(() => props.data.slice((page.value - 1) * pageSize.value, page.value * pageSize.value))
watch(pageCount, count => page.value = Math.min(page.value, count))
watch(pageSize, () => page.value = 1)
const dataColumns = computed(() => {
  // 不带有actions的列
  return props.tableColumns.filter(item => !item.actions)
})

const actionsColumns = computed(() => {
  // 带有actions的列
  return props.tableColumns.filter(item => item.actions)
})
</script>

<template>
  <div class="max-w-full overflow-x-auto">
    <table class="table min-w-[720px]">
      <thead class="bg-zinc-50 text-zinc-500">
        <tr>
          <th v-for="(item, index) in dataColumns" :key="index" class="font-medium">
            {{ item.label }}
          </th>
          <th v-for="(_, index) in actionsColumns" :key="index" class="font-medium">
            {{ t('table.operation') }}
          </th>
        </tr>
      </thead>
      <tbody v-if="data.length > 0">
        <tr v-for="item in visibleRows" :key="item.id" class="border-b border-zinc-100 hover:bg-zinc-50/70">
          <td v-for="(column, index) in dataColumns" :key="index" class="text-sm text-zinc-800">
            <span v-if="column.formatValue">{{ column.formatValue(item) }}</span>
            <span v-else-if="column.props">{{ item[column.props] }}</span>
          </td>
          <td v-for="(column, index) in actionsColumns" :key="index">
            <div class="flex flex-wrap gap-2">
              <button
                v-for="action in column.actions" :key="action.label" type="button" class="admin-btn admin-btn-sm" :class="action.type"
                @click="action.onClick(item)"
              >
                {{ action.label }}
              </button>
            </div>
          </td>
        </tr>
      </tbody>
      <tbody v-else>
        <tr>
          <td :colspan="dataColumns.length + actionsColumns.length" class="h-40 text-center text-base-content/55">
            {{ t('table.noneData') }}
          </td>
        </tr>
      </tbody>
    </table>
    <nav v-if="data.length" class="flex flex-wrap items-center justify-end gap-3 border-t border-zinc-100 px-4 py-3" :aria-label="t('admin.pagination')">
      <label class="flex items-center gap-2 text-xs text-zinc-500">
        {{ t('admin.pageSize') }}
        <select v-model="pageSize" class="select select-bordered select-sm">
          <option v-for="size in [25, 50, 100]" :key="size" :value="size">{{ size }}</option>
        </select>
      </label>
      <span class="text-xs text-zinc-500 tabular-nums">{{ t('admin.pageInfo', { page, pages: pageCount, count: data.length }) }}</span>
      <button type="button" class="admin-btn admin-btn-secondary admin-btn-sm" :disabled="page === 1" @click="page--">
        {{ t('admin.previous') }}
      </button>
      <button type="button" class="admin-btn admin-btn-secondary admin-btn-sm" :disabled="page === pageCount" @click="page++">
        {{ t('admin.next') }}
      </button>
    </nav>
  </div>
</template>

<style lang='scss' scoped></style>
