import { defineStore } from 'pinia'

export enum DrawStatus {
  Idle,
  Ready,
  Rolling,
  Result,
  Resetting,
}

export function isDrawLocked(status: DrawStatus) {
  return status === DrawStatus.Rolling || status === DrawStatus.Result || status === DrawStatus.Resetting
}

export const useSystem = defineStore('system', {
  state() {
    return {
      isMobile: false,
      drawStatus: DrawStatus.Idle,
      pendingRosterReads: 0,
      rosterSyncDeferred: false,
    }
  },
  getters: {
    getIsMobile(state) {
      return state.isMobile
    },
    getDrawStatus(state) {
      return state.drawStatus
    },
  },
  actions: {
    setIsMobile(isMobile: boolean) {
      this.isMobile = isMobile
    },
    setDrawStatus(status: DrawStatus) {
      this.drawStatus = status
    },
  },
})
