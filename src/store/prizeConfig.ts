import type { IDrawAuditEntry, IPrizeConfig } from '@/types/storeType'
import dayjs from 'dayjs'
import { defineStore } from 'pinia'
import { auditLogLimit } from '@/utils/configSchema'
import { getDrawCount, isDrawablePrize } from '@/utils/validation'
import { defaultPrizeList, defaultTemporaryPrize } from './data'
import { usePersonConfig } from './personConfig'

function clone<T>(val: T): T {
  return structuredClone(val)
}

export function createDefaultPrizeConfig() {
  const prizeList = clone(defaultPrizeList)
  return {
    prizeList,
    currentPrizeId: prizeList.at(0)?.id ?? null,
    temporaryPrize: clone(defaultTemporaryPrize),
    auditLog: [] as IDrawAuditEntry[],
  }
}

export function resolvePrize(state: ReturnType<typeof createDefaultPrizeConfig>, id = state.currentPrizeId) {
  if (id === null)
    return undefined
  const { temporaryPrize, prizeList } = state
  return temporaryPrize.isShow && temporaryPrize.id === id
    ? temporaryPrize
    : prizeList.find(prize => prize.id === id)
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
      return resolvePrize(state.prizeConfig) ?? clone(defaultTemporaryPrize)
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
      if (prizeConfigItem.id && !this.findPrizeById(prizeConfigItem.id))
        this.prizeConfig.prizeList.push(prizeConfigItem)
    },
    // 删除奖项（同步清理该奖项关联的人员中奖记录，防止孤儿 prizeId）
    deletePrizeConfig(prizeConfigItemId: string) {
      usePersonConfig().clearPrizeWins(prizeConfigItemId)
      this.prizeConfig.prizeList = this.prizeConfig.prizeList.filter(item => item.id !== prizeConfigItemId)
      if (this.prizeConfig.currentPrizeId === prizeConfigItemId) {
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
      if (this.findPrizeById(prizeConfigItem.id))
        this.prizeConfig.currentPrizeId = prizeConfigItem.id
    },
    setNoCurrentPrize() {
      this.prizeConfig.currentPrizeId = null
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
    rollbackPrizeWins(prizeIds: string[]) {
      let reopenedPrize: IPrizeConfig | undefined
      const uniquePrizeIds = new Set(prizeIds)

      for (const prizeId of uniquePrizeIds) {
        const prize = this.findPrizeById(prizeId)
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

      if (!prizeItem.id || this.prizeConfig.prizeList.some(prize => prize.id === prizeItem.id))
        return
      if (this.prizeConfig.currentPrizeId === this.prizeConfig.temporaryPrize.id)
        this.prizeConfig.currentPrizeId = prizeItem.id
      this.prizeConfig.temporaryPrize = prizeItem
    },
    // 重置临时奖项
    resetTemporaryPrize() {
      if (this.prizeConfig.currentPrizeId === this.prizeConfig.temporaryPrize.id)
        this.setNoCurrentPrize()
      this.prizeConfig.temporaryPrize = clone(defaultTemporaryPrize)
    },
    findPrizeById(prizeId: string): IPrizeConfig | undefined {
      return resolvePrize(this.prizeConfig, prizeId)
    },
    commitRoundWin(prizeId: string, drawCount: number) {
      const prize = this.findPrizeById(prizeId)
      // Reject the entire round before writing either counter or winner history.
      if (!prize || !Number.isSafeInteger(drawCount) || drawCount <= 0 || drawCount > getDrawCount(prize, drawCount))
        return null

      let batchIndex = -1
      // Disabled batches in older backups still carry progress. Only enabled
      // batches restrict the draw to one boundary and need a specific rollback index.
      const { enable, countList } = prize.separateCount
      let remaining = drawCount
      for (let i = 0; i < countList.length && remaining > 0; i++) {
        const batch = countList[i]
        const used = Math.min(remaining, batch.count - batch.isUsedCount)
        if (!used)
          continue
        batch.isUsedCount += used
        remaining -= used
        if (enable)
          batchIndex = i
      }
      prize.isUsedCount += drawCount
      prize.isUsed = prize.isUsedCount >= prize.count
      this.setCurrentPrize(prize)
      return { batchIndex, prize }
    },
    rollbackRoundWin(prizeId: string, drawCount: number, batchIndex = -1) {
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
      if (this.prizeConfig.auditLog.length > auditLogLimit) {
        this.prizeConfig.auditLog.length = auditLogLimit
      }
    },
    applyRemoteState(next: ReturnType<typeof createDefaultPrizeConfig>) {
      this.prizeConfig = next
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
})
