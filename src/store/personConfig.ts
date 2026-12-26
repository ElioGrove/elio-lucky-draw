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
      const currentPrize = usePrizeConfig().getCurrentPrize
      return state.personConfig.allPersonList.filter((item: IPersonConfig) => {
        return !item.wins.some(win => win.prizeId === currentPrize.id)
      })
    },
    // 获取已中奖人员名单（单一事实来源）
    getAlreadyPersonList(state) {
      return state.personConfig.allPersonList.filter((item: IPersonConfig) => {
        return item.wins.length > 0
      })
    },
    // 获取未中奖人员名单
    getNotPersonList(state) {
      return state.personConfig.allPersonList.filter((item: IPersonConfig) => {
        return !item.wins.length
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
        if (item && !item.wins.some(win => win.prizeId === prize.id)) {
          item.wins.push({ prizeId: prize.id, prizeName: prize.name, time: prizeTime })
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
      if (!stored?.wins.length)
        return
      const prizeIds = stored.wins.map(win => win.prizeId)
      const prizeNames = stored.wins.map(win => win.prizeName)
      stored.wins = []
      this.rosterRevision++
      const prizeStore = usePrizeConfig()
      prizeStore.rollbackPrizeWins(prizeIds)
      prizeStore.addAuditLog({
        action: prizeIds.length === 1 ? 'revoke_winner' : 'revoke_all',
        prizeId: prizeIds.join(','),
        prizeName: prizeNames.filter(Boolean).join('、') || prizeIds.join(','),
        winners: [{ uid: stored.uid, name: stored.name }],
      })
    },
    // 仅撤回某位中奖人在单个奖项上的记录并回滚对应奖项进度
    moveSinglePrizeToNot(person: IPersonConfig, prizeId: string) {
      if (person.id === undefined || person.id == null) {
        return
      }
      const stored = this.peopleById.get(person.id)
      if (!stored)
        return
      const prizeStore = usePrizeConfig()
      const prizeName = stored.wins.find(win => win.prizeId === prizeId)?.prizeName
        || prizeStore.findPrizeById(prizeId)?.name
        || prizeId
      const removed = this.revokePrizeWin([person.id], prizeId)
      if (removed > 0) {
        prizeStore.rollbackPrizeWins([prizeId])
        prizeStore.addAuditLog({
          action: 'revoke_winner',
          prizeId,
          prizeName,
          winners: [{ uid: stored.uid, name: stored.name }],
        })
      }
    },
    // 仅撤销指定人员在指定奖项上的最近一次中奖记录（保留该人员在其他奖项上的记录）
    revokePrizeWin(personIds: number[], prizeId: string): number {
      if (personIds.length <= 0) {
        return 0
      }
      let removedCount = 0
      for (const id of new Set(personIds)) {
        const stored = this.peopleById.get(id)
        if (!stored)
          continue
        const idx = stored.wins.findIndex(win => win.prizeId === prizeId)
        if (idx === -1)
          continue
        stored.wins.splice(idx, 1)
        removedCount++
      }
      if (removedCount)
        this.rosterRevision++
      return removedCount
    },
    // 清除指定奖项在全体人员上的中奖记录（用于重置/删除奖项时保持数据一致）
    clearPrizeWins(prizeId: string): number {
      let affected = 0
      for (const stored of this.personConfig.allPersonList) {
        const index = stored.wins.findIndex(win => win.prizeId === prizeId)
        if (index !== -1) {
          stored.wins.splice(index, 1)
          affected++
        }
      }
      if (affected)
        this.rosterRevision++
      return affected
    },
    countWinnersForPrize(prizeId: string): number {
      let count = 0
      for (const stored of this.personConfig.allPersonList) {
        if (stored.wins.some(win => win.prizeId === prizeId))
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
        const prizeIds = stored.wins.map(win => win.prizeId)
        const prizeNames = stored.wins.map(win => win.prizeName)
        const wasWinner = prizeIds.length > 0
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
        item.wins = []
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
