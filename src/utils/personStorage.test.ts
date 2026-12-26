import type { IPersonConfig } from '@/types/storeType'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { personDbStore } from './mediaStore'
import { clearPersistenceIssue, persistenceIssue, safeConfigStorage } from './persistence'
import { flushPersonWrites, loadPersonConfig, PERSON_STORAGE_KEY, savePersonConfig } from './personStorage'

const idb = vi.hoisted(() => new Map<string, unknown>())
vi.mock('./mediaStore', () => ({
  personDbStore: {
    getItem: async (key: string) => idb.get(key) ?? null,
    setItem: async (key: string, value: unknown) => { idb.set(key, value) },
    removeItem: async (key: string) => { idb.delete(key) },
  },
}))

function makePerson(index: number): IPersonConfig {
  return {
    id: index,
    uid: `E${String(index).padStart(6, '0')}`,
    name: `User ${index}`,
    department: 'Engineering',
    identity: 'Member',
    avatar: '',
    x: 1,
    y: 1,
    createTime: '2026-12-09 00:00:00',
    updateTime: '2026-12-09 00:00:00',
    wins: [],
  }
}

describe('personStorage (IndexedDB migration & large roster)', () => {
  beforeEach(() => {
    idb.clear()
    localStorage.clear()
    clearPersistenceIssue()
  })

  it('keeps a failed prize write visible until that key is saved', async () => {
    const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => {
      throw new Error('quota')
    })
    try {
      safeConfigStorage.setItem('prizeConfig', '{}')
      await savePersonConfig([makePerson(0)])
      safeConfigStorage.setItem('globalConfig', '{}')
      expect(persistenceIssue.value).toBe('error.storageFull')
      safeConfigStorage.setItem('prizeConfig', '{}')
      expect(persistenceIssue.value).toBe('')
    }
    finally { write.mockRestore() }
  })

  it('keeps a failed roster write visible across successful prize updates', async () => {
    const write = vi.spyOn(personDbStore, 'setItem').mockRejectedValueOnce(new Error('quota'))
    try {
      await savePersonConfig([makePerson(1)])
      safeConfigStorage.setItem('prizeConfig', '{}')
      expect(persistenceIssue.value).toBe('error.storageFull')
      await savePersonConfig([makePerson(1)])
      expect(persistenceIssue.value).toBe('')
    }
    finally { write.mockRestore() }
  })

  it('migrates legacy localStorage personConfig into IndexedDB and frees localStorage', async () => {
    const legacy = {
      personConfig: {
        allPersonList: [makePerson(0), makePerson(1)],
        alreadyPersonList: [],
      },
    }
    localStorage.setItem(PERSON_STORAGE_KEY, JSON.stringify(legacy))

    const loaded = await loadPersonConfig()
    expect(loaded?.allPersonList).toHaveLength(2)
    expect(localStorage.getItem(PERSON_STORAGE_KEY)).toBeNull()
    expect(idb.has(PERSON_STORAGE_KEY)).toBe(true)
  })

  it('upgrades old IndexedDB histories in memory and keeps snapshots detached from edits', async () => {
    const { wins: _wins, ...person } = makePerson(1)
    const legacy = { ...person, isWin: true, prizeId: ['007'], prizeName: ['现场奖'], prizeTime: ['T1'] }
    idb.set(PERSON_STORAGE_KEY, { personConfig: { allPersonList: [legacy] } })
    const loaded = (await loadPersonConfig())!
    expect(loaded.allPersonList[0].wins).toEqual([{ prizeId: '007', prizeName: '现场奖', time: 'T1' }])
    await savePersonConfig(loaded.allPersonList)
    loaded.allPersonList[0].wins[0].prizeName = 'Changed'
    const saved = (await loadPersonConfig())!
    expect(saved.allPersonList[0].wins[0].prizeName).toBe('现场奖')
    expect(saved.allPersonList[0]).not.toHaveProperty('isWin')
  })

  it('preserves invalid old arrays for recovery instead of guessing a winner', async () => {
    const { wins: _wins, ...person } = makePerson(1)
    const raw = { personConfig: { allPersonList: [{ ...person, isWin: true, prizeId: ['1'], prizeTime: [], prizeName: ['a'] }] } }
    idb.set(PERSON_STORAGE_KEY, raw)
    expect(await loadPersonConfig()).toBeNull()
    expect(persistenceIssue.value).toBe('error.configRecovery')
    expect(localStorage.getItem('luck-recovery-personConfig')).toBe(JSON.stringify(raw))
    expect(idb.get(PERSON_STORAGE_KEY)).toBe(raw)
  })

  it('persists and reloads a 20,000-person roster in IndexedDB without writing to localStorage', async () => {
    const largeRoster = Array.from({ length: 20000 }, (_, i) => makePerson(i))
    await savePersonConfig(largeRoster)
    await flushPersonWrites()

    expect(localStorage.getItem(PERSON_STORAGE_KEY)).toBeNull()
    expect(persistenceIssue.value).toBe('')

    const loaded = await loadPersonConfig()
    expect(loaded?.allPersonList).toHaveLength(20000)
    expect(loaded?.allPersonList[19999].uid).toBe('E019999')
  })

  it('coalesces burst roster writes while an IndexedDB write is in flight', async () => {
    let releaseFirstWrite: (() => void) | undefined
    let callCount = 0
    const writeSpy = vi.spyOn(personDbStore, 'setItem').mockImplementation(async (key, value) => {
      callCount++
      if (callCount === 1) {
        await new Promise<void>((resolve) => {
          releaseFirstWrite = resolve
        })
      }
      idb.set(key, value)
    })

    try {
      const first = savePersonConfig([makePerson(0)])
      // Queue 5 rapid mutations while the first write is still in flight.
      savePersonConfig([makePerson(1)])
      savePersonConfig([makePerson(2)])
      savePersonConfig([makePerson(3)])
      savePersonConfig([makePerson(4)])
      const last = savePersonConfig([makePerson(5)])

      releaseFirstWrite!()
      await Promise.all([first, last, flushPersonWrites()])

      // Only the initial in-flight write and one coalesced final write should run.
      expect(writeSpy).toHaveBeenCalledTimes(2)
      const loaded = await loadPersonConfig()
      expect(loaded?.allPersonList.map(p => p.id)).toEqual([5])
    }
    finally {
      writeSpy.mockRestore()
    }
  })
})
