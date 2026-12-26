import type { IPersonConfig, IPrizeConfig } from '@/types/storeType'

import dayjs from 'dayjs'
import { defineStore } from 'pinia'
import { watch } from 'vue'
import { loadPersonConfig, savePersonConfig } from '@/utils/personStorage'
import { runAsRemoteSync } from '@/utils/tabSync'
import { getDefaultPersonList } from './data'
import { usePrizeConfig } from './prizeConfig'

export const usePersonConfig = defineStore('person', {
  state() {
    return {
      // Only local edits advance this counter. Hydration must never echo a remote write.
      rosterRevision: 0,
      personConfig: {
        allPersonList: [] as IPersonConfig[],
      },
    }
  },
  getters: {
    peopleById(state): ReadonlyMap<number, IPersonConfig> {
      return new Map(state.personConfig.allPersonList.map(person => [person.id, person]))
    },
    // 获取全部人员名单
    getAllPersonList(state) {
      return state.personConfig.allPersonList
    },
    // 获取未获此奖的人员名单
    getNotThisPrizePersonList(state) {
      const currentPrize = usePrizeConfig().prizeConfig.currentPrize
      return state.personConfig.allPersonList.filter((item: IPersonConfig) => {
        return !item.prizeId.includes(String(currentPrize.id))
      })
    },
    // 获取已中奖人员名单（单一事实来源）
    getAlreadyPersonList(state) {
      return state.personConfig.allPersonList.filter((item: IPersonConfig) => {
        return item.isWin === true
      })
    },
    // 获取未中奖人员名单
    getNotPersonList(state) {
      return state.personConfig.allPersonList.filter((item: IPersonConfig) => {
        return item.isWin === false
      })
    },
  },
  actions: {
    async hydrateFromStorage(shouldDefer?: () => boolean): Promise<boolean> {
      const revision = this.rosterRevision
      const loaded = await loadPersonConfig()
      if (!loaded)
        return false
      if (this.rosterRevision !== revision || shouldDefer?.())
        return false
      await runAsRemoteSync('personConfig', () => {
        this.applyRemoteState(loaded)
      })
      return true
    },
    updatePersonLayout(rowCount: number) {
      let changed = false
      this.personConfig.allPersonList.forEach((person, index) => {
        const x = index % rowCount + 1
        const y = Math.floor(index / rowCount) + 1
        if (person.x !== x || person.y !== y) {
          person.x = x
          person.y = y
          changed = true
        }
      })
      if (changed)
        this.rosterRevision++
    },
    updateAvatars(updates: Array<{ person: IPersonConfig, avatarRef: string }>) {
      let changed = false
      for (const { person, avatarRef } of updates) {
        if (this.peopleById.get(person.id) === person && person.avatar !== avatarRef) {
          person.avatar = avatarRef
          changed = true
        }
      }
      if (changed)
        this.rosterRevision++
    },
    // 添加未中奖人员
    addNotPersonList(personList: IPersonConfig[]) {
      if (personList.length <= 0) {
        return
      }
      personList.forEach((item: IPersonConfig) => {
        this.personConfig.allPersonList.push(item)
      })
      this.rosterRevision++
    },
    // 添加已中奖人员
    addAlreadyPersonList(personList: IPersonConfig[], prize: IPrizeConfig | null) {
      if (personList.length <= 0 || prize == null) {
        return
      }
      const prizeTime = dayjs().format('YYYY-MM-DD HH:mm:ss')
      let changed = false
      for (const person of personList) {
        const item = this.peopleById.get(person.id)
        if (item && !item.prizeId.includes(String(prize.id))) {
          item.isWin = true
          item.prizeName.push(prize.name)
          item.prizeTime.push(prizeTime)
          item.prizeId.push(String(prize.id))
          changed = true
        }
      }
      if (changed)
        this.rosterRevision++
    },
    // 从已中奖移动到未中奖（撤回该人员全部中奖记录并回滚奖项进度）
    moveAlreadyToNot(person: IPersonConfig) {
      if (person.id === undefined || person.id == null) {
        return
      }
      const stored = this.peopleById.get(person.id)
      if (!stored?.isWin)
        return
      const prizeIds = [...stored.prizeId]
      const prizeNames = [...stored.prizeName]
      stored.isWin = false
      stored.prizeName = []
      stored.prizeTime = []
      stored.prizeId = []
      this.rosterRevision++
      const prizeStore = usePrizeConfig()
      prizeStore.rollbackPrizeWins(prizeIds)
      if (prizeIds.length > 0) {
        prizeStore.addAuditLog({
          action: prizeIds.length === 1 ? 'revoke_winner' : 'revoke_all',
          prizeId: prizeIds.join(','),
          prizeName: prizeNames.filter(Boolean).join('、') || prizeIds.join(','),
          winners: [{ uid: stored.uid, name: stored.name }],
        })
      }
    },
    // 仅撤回某位中奖人在单个奖项上的记录并回滚对应奖项进度
    moveSinglePrizeToNot(person: IPersonConfig, prizeId: number | string) {
      if (person.id === undefined || person.id == null) {
        return
      }
      const stored = this.peopleById.get(person.id)
      if (!stored)
        return
      const targetPrizeId = String(prizeId)
      const idx = stored.prizeId.lastIndexOf(targetPrizeId)
      const prizeStore = usePrizeConfig()
      const prizeName = (idx !== -1 ? stored.prizeName[idx] : undefined)
        || prizeStore.findPrizeById(prizeId)?.name
        || targetPrizeId
      const removed = this.revokePrizeWin([person.id], prizeId)
      if (removed > 0) {
        prizeStore.rollbackPrizeWins([prizeId])
        prizeStore.addAuditLog({
          action: 'revoke_winner',
          prizeId: targetPrizeId,
          prizeName,
          winners: [{ uid: stored.uid, name: stored.name }],
        })
      }
    },
    // 仅撤销指定人员在指定奖项上的最近一次中奖记录（保留该人员在其他奖项上的记录）
    revokePrizeWin(personIds: number[], prizeId: number | string): number {
      if (personIds.length <= 0) {
        return 0
      }
      const targetPrizeId = String(prizeId)
      let removedCount = 0
      for (const id of new Set(personIds)) {
        const stored = this.peopleById.get(id)
        if (!stored)
          continue
        const idx = stored.prizeId.lastIndexOf(targetPrizeId)
        if (idx === -1)
          continue
        stored.prizeId.splice(idx, 1)
        stored.prizeName.splice(idx, 1)
        stored.prizeTime.splice(idx, 1)
        stored.isWin = stored.prizeId.length > 0
        removedCount++
      }
      if (removedCount)
        this.rosterRevision++
      return removedCount
    },
    // 清除指定奖项在全体人员上的中奖记录（用于重置/删除奖项时保持数据一致）
    clearPrizeWins(prizeId: number | string): number {
      const targetPrizeId = String(prizeId)
      let affected = 0
      for (const stored of this.personConfig.allPersonList) {
        if (!stored.prizeId.includes(targetPrizeId))
          continue
        const nextIds: string[] = []
        const nextNames: string[] = []
        const nextTimes: string[] = []
        for (let i = 0; i < stored.prizeId.length; i++) {
          if (stored.prizeId[i] !== targetPrizeId) {
            nextIds.push(stored.prizeId[i])
            if (i < stored.prizeName.length)
              nextNames.push(stored.prizeName[i])
            if (i < stored.prizeTime.length)
              nextTimes.push(stored.prizeTime[i])
          }
        }
        stored.prizeId = nextIds
        stored.prizeName = nextNames
        stored.prizeTime = nextTimes
        stored.isWin = nextIds.length > 0
        affected++
      }
      if (affected)
        this.rosterRevision++
      return affected
    },
    countWinnersForPrize(prizeId: number | string): number {
      const targetPrizeId = String(prizeId)
      let count = 0
      for (const stored of this.personConfig.allPersonList) {
        if (stored.prizeId.includes(targetPrizeId))
          count++
      }
      return count
    },
    // 删除指定人员
    deletePerson(person: IPersonConfig) {
      if (person.id !== undefined && person.id != null) {
        const stored = this.peopleById.get(person.id)
        if (!stored)
          return
        const prizeIds = [...stored.prizeId]
        const prizeNames = [...stored.prizeName]
        const wasWinner = stored.isWin && prizeIds.length > 0
        this.personConfig.allPersonList = this.personConfig.allPersonList.filter((item: IPersonConfig) => item.id !== person.id)
        this.rosterRevision++
        const prizeStore = usePrizeConfig()
        prizeStore.rollbackPrizeWins(prizeIds)
        if (wasWinner) {
          prizeStore.addAuditLog({
            action: 'delete_winner',
            prizeId: prizeIds.join(','),
            prizeName: prizeNames.filter(Boolean).join('、') || prizeIds.join(','),
            winners: [{ uid: stored.uid, name: stored.name }],
          })
        }
      }
    },
    // 删除所有人员
    deleteAllPerson() {
      this.personConfig.allPersonList = []
      this.rosterRevision++
    },
    // 重置已中奖人员
    resetAlreadyPerson() {
      const winners = this.getAlreadyPersonList
      for (const item of winners) {
        item.isWin = false
        item.prizeName = []
        item.prizeTime = []
        item.prizeId = []
      }
      if (winners.length)
        this.rosterRevision++
    },
    setDefaultPersonList() {
      // 每次调用时生成新的随机数据
      this.personConfig.allPersonList = getDefaultPersonList(50)
      this.rosterRevision++
    },
    applyRemoteState(next: { allPersonList: IPersonConfig[] }) {
      this.personConfig = {
        allPersonList: next.allPersonList ?? [],
      }
    },
    // 重置所有配置
    reset() {
      this.deleteAllPerson()
    },
  },
})

// Vue batches synchronous actions (import + layout, revoke + redraw) into one save.
export function persistRoster(store: ReturnType<typeof usePersonConfig>) {
  return watch(() => store.rosterRevision, () => {
    void savePersonConfig(store.getAllPersonList)
  })
}
