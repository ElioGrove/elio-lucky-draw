import type { IPersonConfig } from '@/types/storeType'
import dayjs from 'dayjs'
import { safeConfigStorage } from './persistence'
import { selectAvailableIndex } from './random'
// 筛选人员数据
export function filterData(tableData: IPersonConfig[], localRowCount: number): IPersonConfig[] {
  const dataLength = tableData.length
  let j = 0
  for (let i = 0; i < dataLength; i++) {
    if (i % localRowCount === 0) {
      j++
    }
    tableData[i].x = i % localRowCount + 1
    tableData[i].y = j
    tableData[i].id = i
    // 是否中奖
  }

  return tableData
}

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
  // 获取根html
  const html = document.querySelectorAll('html')
  if (html) {
    html[0].setAttribute('data-theme', theme)
    safeConfigStorage.setItem('theme', theme)
  }
}
