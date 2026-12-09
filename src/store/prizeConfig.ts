import type { IDrawAuditEntry, IPrizeConfig } from '@/types/storeType'
import dayjs from 'dayjs'
import { defineStore } from 'pinia'
import { safeConfigStorage } from '@/utils/persistence'
import { isDrawablePrize } from '@/utils/validation'
import { defaultCurrentPrize, defaultPrizeList, defaultTemporaryPrize } from './data'
import { usePersonConfig } from './personConfig'

function clone<T>(val: T): T {
  return structuredClone(val)
}

export function createDefaultPrizeConfig() {
  const prizeList = clone(defaultPrizeList)
  return {
    prizeList,
    currentPrize: prizeList[0] ?? clone(defaultCurrentPrize),
    temporaryPrize: clone(defaultTemporaryPrize),
    auditLog: [] as IDrawAuditEntry[],
  }
}

export const usePrizeConfig = defineStore('prize', {
  state() {
    return {
      prizeConfig: {
        ...createDefaultPrizeConfig(),
      },
    }
  },
  getters: {
    // 获取奖品列表
    getPrizeConfig(state) {
      return state.prizeConfig.prizeList
    },
    // 获取当前奖项
    getCurrentPrize(state) {
      return state.prizeConfig.currentPrize
    },
    // 获取临时的奖项
    getTemporaryPrize(state) {
      return state.prizeConfig.temporaryPrize
    },
    getAuditLog(state) {
      return state.prizeConfig.auditLog ?? []
    },

  },
  actions: {
    // 添加奖项
    addPrizeConfig(prizeConfigItem: IPrizeConfig) {
      this.prizeConfig.prizeList.push(prizeConfigItem)
    },
    // 删除奖项（同步清理该奖项关联的人员中奖记录，防止孤儿 prizeId）
    deletePrizeConfig(prizeConfigItemId: number | string) {
      usePersonConfig().clearPrizeWins(prizeConfigItemId)
      this.prizeConfig.prizeList = this.prizeConfig.prizeList.filter(item => String(item.id) !== String(prizeConfigItemId))
      if (String(this.prizeConfig.currentPrize.id) === String(prizeConfigItemId)) {
        this.selectNextAvailablePrize()
      }
    },
    // 更新奖项数据
    updatePrizeConfig(prizeConfigItem: IPrizeConfig) {
      if (!prizeConfigItem.isUsed) {
        return
      }
      this.selectNextAvailablePrize()
      this.resetTemporaryPrize()
    },
    // 删除全部奖项（同步清空中奖记录以保持状态一致）
    deleteAllPrizeConfig() {
      usePersonConfig().resetAlreadyPerson()
      this.prizeConfig.prizeList = [] as IPrizeConfig[]
      this.setNoCurrentPrize()
      this.resetTemporaryPrize()
    },
    // 设置当前奖项
    setCurrentPrize(prizeConfigItem: IPrizeConfig) {
      this.prizeConfig.currentPrize = prizeConfigItem
    },
    setNoCurrentPrize() {
      this.prizeConfig.currentPrize = clone(defaultTemporaryPrize)
    },
    selectNextAvailablePrize(preferTemporary = false) {
      if (preferTemporary && this.prizeConfig.temporaryPrize.isShow
        && (this.prizeConfig.temporaryPrize.isUsed || this.prizeConfig.temporaryPrize.isUsedCount >= this.prizeConfig.temporaryPrize.count)) {
        this.resetTemporaryPrize()
      }
      const temporary = this.prizeConfig.temporaryPrize
      const nextPrize = preferTemporary && isDrawablePrize(temporary)
        ? temporary
        : this.prizeConfig.prizeList.find(isDrawablePrize)
      if (nextPrize) {
        this.setCurrentPrize(nextPrize)
      }
      else {
        this.setNoCurrentPrize()
      }
    },
    rollbackPrizeWins(prizeIds: Array<number | string>) {
      let reopenedPrize: IPrizeConfig | undefined
      const uniquePrizeIds = new Set(prizeIds.map(String))

      for (const prizeId of uniquePrizeIds) {
        const prize = [...this.prizeConfig.prizeList, this.prizeConfig.temporaryPrize].find(item => String(item.id) === prizeId)
        if (!prize || prize.isUsedCount <= 0) {
          continue
        }

        prize.isUsedCount--
        prize.isUsed = false

        for (let index = prize.separateCount.countList.length - 1; index >= 0; index--) {
          const countItem = prize.separateCount.countList[index]
          if (countItem.isUsedCount > 0) {
            countItem.isUsedCount--
            break
          }
        }

        reopenedPrize ??= prize
      }

      if (reopenedPrize) {
        if (isDrawablePrize(reopenedPrize))
          this.setCurrentPrize(reopenedPrize)
        else this.selectNextAvailablePrize(true)
      }
    },
    // 设置临时奖项
    setTemporaryPrize(prizeItem: IPrizeConfig) {
      if (prizeItem.isShow === false) {
        this.selectNextAvailablePrize()
        this.resetTemporaryPrize()

        return
      }

      this.prizeConfig.temporaryPrize = prizeItem
    },
    // 重置临时奖项
    resetTemporaryPrize() {
      this.prizeConfig.temporaryPrize = clone(defaultTemporaryPrize) as IPrizeConfig
    },
    findPrizeById(prizeId: number | string): IPrizeConfig | undefined {
      const targetId = String(prizeId)
      if (this.prizeConfig.temporaryPrize.isShow && String(this.prizeConfig.temporaryPrize.id) === targetId) {
        return this.prizeConfig.temporaryPrize
      }
      return this.prizeConfig.prizeList.find(item => String(item.id) === targetId)
    },
    relinkCurrentPrize() {
      const currentId = String(this.prizeConfig.currentPrize?.id ?? '')
      const linked = this.findPrizeById(currentId)
      if (linked) {
        this.prizeConfig.currentPrize = linked
      }
      else {
        this.selectNextAvailablePrize(true)
      }
    },
    commitRoundWin(prizeId: number | string, drawCount: number): { batchIndex: number, prize: IPrizeConfig | undefined } {
      const prize = this.findPrizeById(prizeId)
      if (!prize || drawCount <= 0) {
        return { batchIndex: -1, prize }
      }
      let batchIndex = -1
      const customCount = prize.separateCount
      if (customCount && customCount.enable && customCount.countList.length > 0) {
        for (let i = 0; i < customCount.countList.length; i++) {
          if (customCount.countList[i].isUsedCount < customCount.countList[i].count) {
            customCount.countList[i].isUsedCount = Math.min(
              customCount.countList[i].count,
              customCount.countList[i].isUsedCount + drawCount,
            )
            batchIndex = i
            break
          }
        }
      }
      prize.isUsedCount = Math.min(prize.count, prize.isUsedCount + drawCount)
      prize.isUsed = prize.isUsedCount >= prize.count
      this.prizeConfig.currentPrize = prize
      return { batchIndex, prize }
    },
    rollbackRoundWin(prizeId: number | string, drawCount: number, batchIndex = -1) {
      const prize = this.findPrizeById(prizeId)
      if (!prize || drawCount <= 0) {
        return
      }
      const nextUsed = Math.max(0, prize.isUsedCount - drawCount)
      let remainingRollback = prize.isUsedCount - nextUsed
      prize.isUsedCount = nextUsed
      prize.isUsed = prize.isUsedCount >= prize.count

      const batches = prize.separateCount?.countList ?? []
      if (batches.length > 0 && remainingRollback > 0) {
        if (batchIndex >= 0 && batchIndex < batches.length) {
          const deduct = Math.min(batches[batchIndex].isUsedCount, remainingRollback)
          batches[batchIndex].isUsedCount -= deduct
          remainingRollback -= deduct
        }
        for (let i = batches.length - 1; i >= 0 && remainingRollback > 0; i--) {
          const deduct = Math.min(batches[i].isUsedCount, remainingRollback)
          batches[i].isUsedCount -= deduct
          remainingRollback -= deduct
        }
      }

      if (isDrawablePrize(prize)) {
        this.setCurrentPrize(prize)
      }
      else {
        this.selectNextAvailablePrize(true)
      }
    },
    addAuditLog(entry: Omit<IDrawAuditEntry, 'id' | 'time'>) {
      if (!Array.isArray(this.prizeConfig.auditLog)) {
        this.prizeConfig.auditLog = []
      }
      const id = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `audit-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
      this.prizeConfig.auditLog.unshift({
        ...entry,
        id,
        time: dayjs().format('YYYY-MM-DD HH:mm:ss'),
      })
      if (this.prizeConfig.auditLog.length > 10000) {
        this.prizeConfig.auditLog.length = 10000
      }
    },
    applyRemoteState(next: Partial<ReturnType<typeof createDefaultPrizeConfig>>) {
      const fallback = createDefaultPrizeConfig()
      this.prizeConfig = {
        prizeList: next.prizeList ?? fallback.prizeList,
        currentPrize: next.currentPrize ?? fallback.currentPrize,
        temporaryPrize: next.temporaryPrize ?? fallback.temporaryPrize,
        auditLog: Array.isArray(next.auditLog) ? next.auditLog : [],
      }
      this.relinkCurrentPrize()
    },
    // 重置所有配置（同步清空中奖记录以保持奖项进度与人员一致）
    resetDefault() {
      usePersonConfig().resetAlreadyPerson()
      // 重要：必须深拷贝默认值，避免默认对象在抽奖过程中被污染导致“重置无效”
      this.prizeConfig = createDefaultPrizeConfig()
    },

    // 仅重置“抽取进度”，不改动奖项的名称/人数/图片等配置
    // 用于：清空人员中奖信息后，首页奖项进度也要同步清零
    resetDrawProgress() {
      const list = this.prizeConfig.prizeList
      if (!list?.length) {
        this.setNoCurrentPrize()
        this.resetTemporaryPrize()
        return
      }

      for (const prize of list) {
        prize.isUsed = false
        prize.isUsedCount = 0
        if (prize.separateCount?.countList?.length) {
          for (const countItem of prize.separateCount.countList) {
            countItem.isUsedCount = 0
          }
        }
      }

      // 当前奖项切回第一个可见奖项（此处全部已重置为未使用）
      this.selectNextAvailablePrize()
      this.resetTemporaryPrize()
    },
  },
  persist: {
    enabled: true,
    strategies: [
      {
        // 如果要存储在localStorage中
        storage: safeConfigStorage,
        key: 'prizeConfig',
      },
    ],
  },
})
