import type { IPersonConfig } from '@/types/storeType'
import dayjs from 'dayjs'
import { safeConfigStorage } from './persistence'
import { selectAvailableIndex } from './random'

export function addOtherInfo(personList: Array<Record<string, unknown>>): IPersonConfig[] {
  const now = dayjs().format('YYYY-MM-DD HH:mm:ss')
  return personList.map((person, index) => ({
    ...person,
    id: index,
    createTime: now,
    updateTime: now,
    prizeName: [] as string[],
    prizeTime: [] as string[],
    prizeId: [] as string[],
    isWin: false,
  }) as IPersonConfig)
}

export function selectCard(cardIndexArr: number[], tableLength: number): number | null {
  return selectAvailableIndex(cardIndexArr, tableLength)
}

export function themeChange(theme: string) {
  document.documentElement.setAttribute('data-theme', theme)
  safeConfigStorage.setItem('theme', theme)
}
