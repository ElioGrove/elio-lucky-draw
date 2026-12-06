import { defineStore } from 'pinia'

export const useSystem = defineStore('system', {
  state() {
    return {
      isMobile: false,
    }
  },
  getters: {
    getIsMobile(state) {
      return state.isMobile
    },
  },
  actions: {
    setIsMobile(isMobile: boolean) {
      this.isMobile = isMobile
    },
  },
})
