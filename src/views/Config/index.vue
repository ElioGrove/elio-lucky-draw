<script setup lang="ts">
import { storeToRefs } from 'pinia'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import useStore from '@/store'
import { displayAssetUrl } from '@/utils/mediaStore'
import { isDrawablePrize } from '@/utils/validation'
import { configRoutesChildren } from '../../router'

const router = useRouter()
const route = useRoute()
const { t } = useI18n()
const faviconUrl = displayAssetUrl('favicon.svg')

const personStore = useStore().personConfig
const prizeStore = useStore().prizeConfig
const globalStore = useStore().globalConfig

const { getAllPersonList: allPersonList, getAlreadyPersonList: alreadyPersonList, getNotPersonList: notPersonList } = storeToRefs(personStore)
const { getPrizeConfig: prizeList } = storeToRefs(prizeStore)
const { getImageList: imageList, getMusicList: musicList } = storeToRefs(globalStore)

const currentYear = computed(() => new Date().getFullYear())
const menuMap = computed(() => new Map(
  configRoutesChildren.filter(item => item.meta).map(item => [item.name as string, item]),
))
const menuList = computed(() => configRoutesChildren.filter(item => item.meta))
const currentMenu = computed(() => menuList.value.find(item => item.name === route.name) ?? menuList.value[0])
const currentTitle = computed(() => t(String(currentMenu.value?.meta?.titleKey ?? '')))
const currentDescription = computed(() => t(String(currentMenu.value?.meta?.descriptionKey ?? '')))

const activePrizeCount = computed(() => prizeList.value.filter(isDrawablePrize).length)
const nonAllRemainingSlots = computed(() =>
  prizeList.value
    .filter(prize => isDrawablePrize(prize) && !prize.isAll)
    .reduce((sum, prize) => sum + (prize.count - prize.isUsedCount), 0),
)

const readiness = computed(() => {
  if (allPersonList.value.length === 0) {
    return { status: 'warning', label: t('admin.readiness.needPeople'), target: '/config/person/all' }
  }
  if (activePrizeCount.value === 0) {
    return { status: 'warning', label: t('admin.readiness.needPrizes'), target: '/config/prize' }
  }
  if (notPersonList.value.length < nonAllRemainingSlots.value) {
    return { status: 'warning', label: t('admin.readiness.poolShortage'), target: '/config/prize' }
  }
  return { status: 'ready', label: t('admin.readiness.ready'), target: '/home' }
})

interface NavGroup {
  key: string
  items: Array<{
    name: string
    path: string
    titleKey: string
    icon?: string
    badge?: number
    badgeWarn?: boolean
  }>
}

const navGroups = computed<NavGroup[]>(() => {
  const build = (name: string, badge?: number, badgeWarn = false) => {
    const item = menuMap.value.get(name)
    if (!item?.meta)
      return null
    return {
      name,
      path: item.path,
      titleKey: String(item.meta.titleKey),
      icon: item.meta.icon,
      badge,
      badgeWarn,
    }
  }
  const clean = (items: Array<ReturnType<typeof build>>) => items.filter((item): item is NonNullable<typeof item> => item !== null)
  return [
    {
      key: 'admin.navGroup.setup',
      items: clean([
        build('AllPersonConfig', allPersonList.value.length, allPersonList.value.length === 0),
        build('PrizeConfig', activePrizeCount.value, activePrizeCount.value === 0 || notPersonList.value.length < nonAllRemainingSlots.value),
        build('FaceConfig'),
      ]),
    },
    {
      key: 'admin.navGroup.assets',
      items: clean([
        build('AlreadyPerson', alreadyPersonList.value.length),
        build('ImageConfig', imageList.value.length),
        build('MusicConfig', musicList.value.length),
      ]),
    },
    {
      key: 'admin.navGroup.help',
      items: clean([
        build('Readme'),
        build('Support'),
      ]),
    },
  ]
})

function skip(path: string) {
  void router.push(path)
}

function handleMobileNavigation(event: Event) {
  skip((event.target as HTMLSelectElement).value)
}
</script>

<template>
  <div data-theme="light" class="config-shell flex min-h-full flex-col bg-[#f7f7f8] text-zinc-900">
    <div class="flex flex-1 items-stretch">
      <aside
        class="sticky top-0 hidden h-[100dvh] w-60 shrink-0 flex-col border-r border-zinc-200 bg-white md:flex"
        :aria-label="t('admin.navigation')"
      >
        <button
          class="flex h-[72px] items-center gap-3 border-b border-zinc-100 px-5 text-left text-zinc-900 transition-colors hover:bg-zinc-50"
          type="button"
          @click="skip('/home')"
        >
          <img :src="faviconUrl" alt="" class="h-8 w-8 shrink-0">
          <span class="min-w-0">
            <strong class="block truncate text-[15px] font-semibold leading-tight">Luck</strong>
            <span class="block truncate text-xs text-zinc-500">{{ t('admin.backHome') }}</span>
          </span>
        </button>

        <nav class="flex-1 space-y-5 overflow-y-auto px-3 py-4">
          <div v-for="group in navGroups" :key="group.key">
            <p class="m-0 mb-1.5 px-2.5 text-[11px] font-medium text-zinc-400">
              {{ t(group.key) }}
            </p>
            <ul class="m-0 flex flex-col gap-0.5 p-0">
              <li v-for="item in group.items" :key="item.name">
                <button
                  type="button"
                  class="flex h-9 w-full items-center justify-between gap-2 rounded-lg px-2.5 text-[13px] transition-colors"
                  :class="item.name === route.name
                    ? 'bg-zinc-900 font-medium text-white'
                    : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900'"
                  :aria-current="item.name === route.name ? 'page' : undefined"
                  @click="skip(item.path)"
                >
                  <span class="flex min-w-0 items-center gap-2.5">
                    <svg-icon v-if="item.icon" :name="item.icon" size="16px" class="h-4 w-4 shrink-0" />
                    <span class="truncate">{{ t(item.titleKey) }}</span>
                  </span>
                  <span
                    v-if="item.badge !== undefined"
                    class="text-xs tabular-nums"
                    :class="item.name === route.name
                      ? 'text-zinc-300'
                      : item.badgeWarn ? 'font-medium text-amber-700' : 'text-zinc-400'"
                  >
                    {{ item.badge }}
                  </span>
                </button>
              </li>
            </ul>
          </div>
        </nav>

        <div class="border-t border-zinc-100 p-3">
          <button
            v-if="readiness.status !== 'ready'"
            type="button"
            class="mb-2.5 block w-full rounded-lg px-2.5 py-1.5 text-left text-xs leading-5 text-amber-800 transition-colors hover:bg-amber-50"
            @click="skip(readiness.target)"
          >
            {{ readiness.label }} →
          </button>
          <button type="button" class="admin-btn admin-btn-primary w-full" @click="skip('/home')">
            {{ t('admin.readiness.goDraw') }}
          </button>
        </div>
      </aside>

      <div class="flex min-w-0 flex-1 flex-col">
        <header class="border-b border-zinc-200 bg-white px-4 sm:px-6 lg:px-8">
          <div class="config-frame py-4 md:pr-40">
            <div class="mb-3 flex items-end gap-2 md:hidden">
              <label class="min-w-0 flex-1">
                <span class="mb-1 block text-xs font-medium text-zinc-500">{{ t('admin.navigation') }}</span>
                <select class="select select-bordered select-sm w-full" :value="route.path" @change="handleMobileNavigation">
                  <optgroup v-for="group in navGroups" :key="group.key" :label="t(group.key)">
                    <option v-for="item in group.items" :key="item.name" :value="item.path">
                      {{ t(item.titleKey) }}
                    </option>
                  </optgroup>
                </select>
              </label>
              <button type="button" class="admin-btn admin-btn-primary shrink-0" @click="skip('/home')">
                {{ t('admin.readiness.goDraw') }}
              </button>
            </div>
            <h1 class="m-0 text-xl font-semibold leading-7 tracking-tight text-zinc-900">
              {{ currentTitle }}
            </h1>
            <p class="mb-0 mt-1 max-w-3xl text-[13px] leading-5 text-zinc-500">
              {{ currentDescription }}
            </p>
          </div>
        </header>

        <main class="flex-1 px-4 pt-6 pb-20 sm:px-6 md:pb-8 lg:px-8">
          <div class="config-frame">
            <router-view />
          </div>
        </main>

        <footer class="mt-auto border-t border-zinc-200 bg-white px-4 py-3 text-center text-xs text-zinc-500">
          <p class="m-0">
            &copy; {{ currentYear }} <a href="https://www.thus.chat/" class="text-zinc-700 hover:text-zinc-900 hover:underline">ELIO AI LAB</a> ·
            <a href="mailto:ceo@thus.chat" class="text-zinc-700 hover:text-zinc-900 hover:underline">EMAIL</a> · Elio Grove
          </p>
        </footer>
      </div>
    </div>
  </div>
</template>
