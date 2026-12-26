import type { IPersonConfig } from '@/types/storeType'
import dayjs from 'dayjs'
import { safeConfigStorage } from './persistence'
import { selectAvailableIndex } from './random'

export function addOtherInfo(personList: Array<Record<string, unknown>>): IPersonConfig[] {
  const now = dayjs().format('YYYY-MM-DD HH:mm:ss')
  return personList.map(({ isWin: _isWin, prizeId: _ids, prizeName: _names, prizeTime: _times, ...person }, index) => ({
    ...person,
    uid: String(person.uid),
    name: String(person.name),
    department: String(person.department ?? ''),
    identity: String(person.identity ?? ''),
    avatar: '',
    x: 1,
    y: 1,
    id: index,
    createTime: now,
    updateTime: now,
    wins: [],
  }))
}

export function selectCard(cardIndexArr: number[], tableLength: number): number | null {
  return selectAvailableIndex(cardIndexArr, tableLength)
}

export function themeChange(theme: string) {
  document.documentElement.setAttribute('data-theme', theme)
  safeConfigStorage.setItem('theme', theme)
}
