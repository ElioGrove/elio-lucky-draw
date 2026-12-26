import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, onTestFinished } from 'vitest'
import { nextTick } from 'vue'
import { parseConfig } from '@/utils/configSchema'
import { clearPersistenceIssue, markPrizesSynced, persistenceIssue, prizesAreCurrent, prizeStoragePressure } from '@/utils/persistence'
import { runAsRemoteSync } from '@/utils/tabSync'
import { persistEventSettings } from './eventSettings'
import { useGlobalConfig } from './globalConfig'
import { createDefaultPrizeConfig, usePrizeConfig } from './prizeConfig'

function setup() {
  const pinia = createPinia()
  setActivePinia(pinia)
  onTestFinished(persistEventSettings(pinia))
  return { prizes: usePrizeConfig(), global: useGlobalConfig() }
}

describe('event settings persistence', () => {
  beforeEach(() => {
    localStorage.clear()
    clearPersistenceIssue()
  })
  afterEach(() => {
    localStorage.clear()
    markPrizesSynced(null)
    clearPersistenceIssue()
  })

  it('links legacy numeric IDs to the actual prize without rewriting the event on load', async () => {
    const { prizeList, temporaryPrize } = createDefaultPrizeConfig()
    const old = JSON.stringify({
      prizeConfig: {
        prizeList: [prizeList[0], { ...prizeList[1], id: 1 }],
        currentPrize: { ...prizeList[1], id: 1, name: 'Outdated' },
        temporaryPrize,
      },
    })
    localStorage.setItem('prizeConfig', old)
    const { prizes } = setup()
    expect(prizes.getCurrentPrize).toBe(prizes.getPrizeConfig[1])
    expect(prizes.getCurrentPrize.id).toBe('1')
    expect(prizes.getPrizeConfig[0].id).toBe('001')
    await nextTick()
    expect(localStorage.getItem('prizeConfig')).toBe(old)
    expect(prizesAreCurrent()).toBe(true)
    prizes.getCurrentPrize.name = 'Renamed'
    await nextTick()
    const saved = JSON.parse(localStorage.getItem('prizeConfig')!).prizeConfig
    expect(saved.currentPrizeId).toBe('1')
    expect(saved).not.toHaveProperty('currentPrize')
    expect(saved.prizeList[1].name).toBe('Renamed')
    expect(prizesAreCurrent()).toBe(true)
  })

  it('keeps disabled legacy batches consistent through draws, reload and rollback', async () => {
    const config = createDefaultPrizeConfig()
    const prize = config.prizeList[0]
    prize.name = 'Custom prize'
    prize.separateCount = {
      enable: false,
      countList: [{ id: 'a', count: 1, isUsedCount: 0 }, { id: 'b', count: 2, isUsedCount: 0 }],
    }
    localStorage.setItem('prizeConfig', JSON.stringify({ prizeConfig: config }))
    const { prizes } = setup()
    const round = prizes.commitRoundWin(prize.id, 3)!
    await nextTick()
    const reloaded = setup().prizes
    expect(persistenceIssue.value).toBe('')
    const current = reloaded.getCurrentPrize
    expect(current).toMatchObject({ name: prize.name, isUsedCount: 3, isUsed: true })
    expect(current.separateCount.countList.map(b => b.isUsedCount)).toEqual([1, 2])
    reloaded.rollbackRoundWin(prize.id, 2, round.batchIndex)
    expect(current.separateCount.countList.map(b => b.isUsedCount)).toEqual([1, 0])
    expect(current.isUsedCount).toBe(1)
    expect(() => parseConfig('prizeConfig', reloaded.$state)).not.toThrow()
  })

  it('resolves temporary prizes, empty events and retired legacy IDs', () => {
    const { prizes } = setup()
    const temp = { ...prizes.getPrizeConfig[0], id: 'temp' }
    prizes.setTemporaryPrize(temp)
    prizes.selectNextAvailablePrize(true)
    expect(prizes.getCurrentPrize).toBe(prizes.getTemporaryPrize)
    const state = parseConfig('prizeConfig', JSON.parse(JSON.stringify(prizes.$state)))
    prizes.applyRemoteState(state.prizeConfig)
    expect(prizes.getCurrentPrize).toBe(prizes.getTemporaryPrize)
    prizes.resetTemporaryPrize()
    expect(prizes.prizeConfig.currentPrizeId).toBeNull()
    prizes.deleteAllPrizeConfig()
    expect(prizes.prizeConfig.currentPrizeId).toBeNull()
    expect(prizes.getCurrentPrize.isShow).toBe(false)
    const { prizeList, temporaryPrize } = createDefaultPrizeConfig()
    const migrated = parseConfig('prizeConfig', { prizeConfig: { prizeList, temporaryPrize, currentPrize: temp } })
    expect(migrated.prizeConfig.currentPrizeId).toBe(prizeList[0].id)
  })

  it('rejects ID collisions, missing references and ambiguous snapshots', () => {
    const config = createDefaultPrizeConfig()
    const first = config.prizeList[0]
    for (const change of [
      { prizeList: [{ ...first, id: 1 }, { ...first, id: '1' }], currentPrizeId: '1' },
      { temporaryPrize: first },
      { currentPrizeId: 'missing' },
      { currentPrize: first },
    ]) {
      expect(() => parseConfig('prizeConfig', { prizeConfig: { ...config, ...change } })).toThrow()
    }
  })

  it('ignores transient playback and does not echo remote changes', async () => {
    const { global, prizes } = setup()
    global.currentMusic.paused = false
    await nextTick()
    expect(localStorage.getItem('globalConfig')).toBeNull()
    global.globalConfig.topTitle = '活动'
    await nextTick()
    expect(JSON.parse(localStorage.getItem('globalConfig')!)).toEqual({ globalConfig: global.globalConfig })
    const next = createDefaultPrizeConfig()
    next.prizeList[0].name = 'Remote'
    await runAsRemoteSync('prizeConfig', () => prizes.applyRemoteState(next))
    expect(localStorage.getItem('prizeConfig')).toBeNull()
    prizes.getCurrentPrize.name = 'Local'
    await nextTick()
    expect(JSON.parse(localStorage.getItem('prizeConfig')!).prizeConfig.prizeList[0].name).toBe('Local')
  })

  it('retains damaged data before replacing it and keeps the recovery warning', async () => {
    localStorage.setItem('prizeConfig', '{invalid')
    const { prizes } = setup()
    expect(persistenceIssue.value).toBe('error.configRecovery')
    prizes.getCurrentPrize.name = 'Fresh'
    await nextTick()
    expect(localStorage.getItem('luck-recovery-prizeConfig')).toBe('{invalid')
    expect(persistenceIssue.value).toBe('error.configRecovery')
  })

  it('warns about large prize data without blocking a valid draw', () => {
    markPrizesSynced('a'.repeat(4_000_000))
    expect(prizeStoragePressure.value).toBe(true)
    expect(persistenceIssue.value).toBe('')
    markPrizesSynced('{}')
    expect(prizeStoragePressure.value).toBe(false)
  })
})
