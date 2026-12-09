import { defineStore } from 'pinia'

export const useSystem = defineStore('system', {
  state() {
    return {
      isMobile: false,
      drawStatus: 0,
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
    setDrawStatus(status: number) {
      this.drawStatus = status
    },
  },
})
