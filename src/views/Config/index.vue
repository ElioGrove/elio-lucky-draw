<script setup lang="ts">
import { storeToRefs } from 'pinia'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import useStore from '@/store'
import { publicAssetUrl } from '@/utils/mediaStore'
import { isDrawablePrize } from '@/utils/validation'
import { configRoutesChildren } from '../../router'

const router = useRouter()
const route = useRoute()
const { t } = useI18n()
const faviconUrl = publicAssetUrl('favicon.svg')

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
  <div data-theme="light" class="config-shell flex min-h-full flex-col bg-base-200/80 text-base-content">
    <div class="flex flex-1 items-stretch">
      <aside
        class="sticky top-0 hidden h-[100dvh] w-64 shrink-0 flex-col border-r border-base-content/10 bg-base-100 md:flex"
        :aria-label="t('admin.navigation')"
      >
        <button
          class="flex h-20 appearance-none items-center gap-3 border-x-0 border-t-0 border-b border-base-content/10 bg-transparent px-5 text-left text-inherit transition-colors hover:bg-base-200/60"
          type="button"
          @click="skip('/home')"
        >
          <img :src="faviconUrl" alt="" class="h-9 w-9 shrink-0">
          <span class="min-w-0">
            <strong class="block truncate text-base leading-tight">Luck</strong>
            <span class="block truncate text-xs text-base-content/60">{{ t('admin.backHome') }}</span>
          </span>
        </button>

        <nav class="flex-1 space-y-4 overflow-y-auto px-3 py-4">
          <div v-for="group in navGroups" :key="group.key">
            <p class="mb-1.5 px-3 text-[11px] font-semibold tracking-wider text-base-content/45 uppercase">
              {{ t(group.key) }}
            </p>
            <ul class="menu w-full gap-0.5 p-0">
              <li v-for="item in group.items" :key="item.name">
                <button
                  type="button"
                  class="flex min-h-10 w-full appearance-none items-center justify-between gap-2 rounded-lg border-0 bg-transparent px-3 text-sm text-inherit"
                  :class="item.name === route.name ? 'active font-semibold' : ''"
                  :aria-current="item.name === route.name ? 'page' : undefined"
                  @click="skip(item.path)"
                >
                  <span class="flex min-w-0 items-center gap-2.5">
                    <svg-icon v-if="item.icon" :name="item.icon" class="h-4 w-4 shrink-0" />
                    <span class="truncate">{{ t(item.titleKey) }}</span>
                  </span>
                  <span
                    v-if="item.badge !== undefined"
                    class="badge badge-sm shrink-0 tabular-nums"
                    :class="item.badgeWarn ? 'badge-warning' : item.name === route.name ? 'badge-neutral' : 'badge-ghost'"
                  >
                    {{ item.badge }}
                  </span>
                </button>
              </li>
            </ul>
          </div>
        </nav>

        <div class="border-t border-base-content/10 bg-base-200/35 p-3">
          <button
            type="button"
            class="mb-2.5 flex w-full items-start gap-2 rounded-lg border px-3 py-2 text-left text-xs leading-5 transition-colors"
            :class="readiness.status === 'ready'
              ? 'border-success/30 bg-success/10 text-success-content hover:bg-success/15'
              : 'border-warning/40 bg-warning/10 text-warning-content hover:bg-warning/15'"
            @click="skip(readiness.target)"
          >
            <span
              class="mt-1.5 h-2 w-2 shrink-0 rounded-full"
              :class="readiness.status === 'ready' ? 'bg-success' : 'bg-warning'"
            />
            <span class="min-w-0">
              <strong class="block font-semibold">{{ t('admin.readiness.title') }}</strong>
              <span class="block opacity-85">{{ readiness.label }}</span>
            </span>
          </button>
          <button type="button" class="btn btn-primary btn-sm w-full" @click="skip('/home')">
            {{ t('admin.readiness.goDraw') }}
          </button>
        </div>
      </aside>

      <div class="flex min-w-0 flex-1 flex-col">
        <header class="border-b border-base-content/10 bg-base-100 px-4 sm:px-6 md:min-h-20 lg:px-8">
          <div class="config-frame py-3.5 md:pr-44">
            <div class="mb-3 flex items-center gap-2 md:hidden">
              <label class="min-w-0 flex-1">
                <span class="mb-1 block text-xs font-semibold text-base-content/60">{{ t('admin.navigation') }}</span>
                <select class="select select-bordered select-sm w-full" :value="route.path" @change="handleMobileNavigation">
                  <optgroup v-for="group in navGroups" :key="group.key" :label="t(group.key)">
                    <option v-for="item in group.items" :key="item.name" :value="item.path">
                      {{ t(item.titleKey) }}
                    </option>
                  </optgroup>
                </select>
              </label>
              <button type="button" class="btn btn-primary btn-sm mt-5 shrink-0" @click="skip('/home')">
                {{ t('admin.readiness.goDraw') }}
              </button>
            </div>
            <h1 class="m-0 text-xl font-bold leading-7 tracking-tight sm:text-2xl">
              {{ currentTitle }}
            </h1>
            <p class="mb-0 mt-1 max-w-3xl text-sm leading-5 text-base-content/65">
              {{ currentDescription }}
            </p>
          </div>
        </header>

        <main class="flex-1 px-4 pt-5 pb-20 sm:px-6 md:pb-6 lg:px-8">
          <div class="config-frame config-content-panel rounded-2xl border border-base-content/10 bg-base-100 p-4 shadow-sm sm:p-5 lg:p-6">
            <router-view />
          </div>
        </main>

        <footer class="mt-auto border-t border-base-content/10 bg-base-100 px-4 py-3 text-center text-xs text-base-content/60">
          <p class="m-0">
            &copy; {{ currentYear }} <a href="https://www.thus.chat/" class="link-hover">ELIO AI LAB</a>.
            <a href="mailto:ceo@thus.chat" class="link-hover ml-1 font-medium text-base-content">EMAIL</a>. Elio Grove
          </p>
        </footer>
      </div>
    </div>
  </div>
</template>
