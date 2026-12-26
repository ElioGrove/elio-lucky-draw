import type { Pinia } from 'pinia'
import { watch } from 'vue'
import { readStoredConfig, safeConfigStorage } from '@/utils/persistence'
import { useGlobalConfig } from './globalConfig'
import { usePrizeConfig } from './prizeConfig'

// Hydrate before watching. Only persist the two durable settings objects, never
// transient playback state, runtime getters or the IndexedDB roster.
export function persistEventSettings(pinia: Pinia) {
  const global = useGlobalConfig(pinia)
  const prizes = usePrizeConfig(pinia)
  const settings = readStoredConfig('globalConfig')
  const progress = readStoredConfig('prizeConfig')
  if (settings)
    global.applyRemoteState(settings.globalConfig)
  if (progress)
    prizes.applyRemoteState(progress.prizeConfig)

  const stopGlobal = watch(() => JSON.stringify({ globalConfig: global.globalConfig }), value => safeConfigStorage.setItem('globalConfig', value))
  const stopPrizes = watch(() => JSON.stringify({ prizeConfig: prizes.prizeConfig }), value => safeConfigStorage.setItem('prizeConfig', value))
  return () => {
    stopGlobal()
    stopPrizes()
  }
}
