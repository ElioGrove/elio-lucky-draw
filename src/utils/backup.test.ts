import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import useStore from '@/store'
import { BackupSizeError, createBackup, createBackupWithFallback, createBestEffortBackup, restoreBackup, validateBackup } from './backup'
import { getRecoveryData, safeConfigStorage } from './persistence'

const db = vi.hoisted(() => new Map<string, Map<string, unknown>>())
const fail = vi.hoisted(() => ({ next: false }))
vi.mock('localforage', () => ({ default: { createInstance: ({ name }: { name: string }) => {
  if (!db.has(name))
    db.set(name, new Map())
  return {
    iterate: async (visit: (value: unknown, key: string) => unknown) => {
      for (const [key, value] of db.get(name)!) {
        const result = visit(value, key)
        if (result !== undefined)
          return result
      }
    },
    keys: async () => [...db.get(name)!.keys()],
    getItem: async (key: string) => db.get(name)!.get(key) ?? null,
    removeItem: async (key: string) => { db.get(name)!.delete(key) },
    setItem: async (key: string, value: unknown) => {
      if (fail.next) {
        fail.next = false
        throw new Error('QuotaExceededError')
      }
      db.get(name)!.set(key, value)
    },
  }
} } }))

function fixture() {
  const stores = useStore()
  return JSON.parse(JSON.stringify({ format: 'luck-backup', version: 2, createdAt: '2026-10-03', global: { globalConfig: stores.globalConfig.globalConfig }, people: { personConfig: stores.personConfig.personConfig }, prizes: { prizeConfig: stores.prizeConfig.prizeConfig }, images: [], audio: [] }))
}
describe('backup restoration and damaged storage', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    localStorage.clear()
    for (const data of db.values()) data.clear()
    fail.next = false
  })
  it('accepts a complete event and rejects partial or unsafe configuration', () => {
    const backup = fixture()
    expect(validateBackup(backup).prizes.prizeConfig.prizeList.length).toBeGreaterThan(0)
    backup.people = {}
    expect(() => validateBackup(backup)).toThrow()
    const unsafe = fixture()
    unsafe.global.globalConfig.theme.detail = JSON.parse('{"__proto__":{"polluted":true}}')
    expect(() => validateBackup(unsafe)).toThrow()
    expect(({} as any).polluted).toBeUndefined()
  })
  it('reads older backups and saved events without resetting their configuration', () => {
    const old = fixture()
    old.global.globalConfig.isSHowPrizeList = false
    delete old.global.globalConfig.isShowPrizeList
    old.global.globalConfig.topTitle = 'Existing event'
    delete old.global.globalConfig.musicVolume
    delete old.global.globalConfig.musicMuted
    localStorage.setItem('globalConfig', JSON.stringify(old.global))
    const restored = JSON.parse(safeConfigStorage.getItem('globalConfig')!)
    expect(restored.globalConfig.topTitle).toBe('Existing event')
    expect(restored.globalConfig.isShowPrizeList).toBe(false)
    expect(restored.globalConfig).not.toHaveProperty('isSHowPrizeList')
    expect(restored.globalConfig.musicList).toEqual(old.global.globalConfig.musicList)
    expect(restored.globalConfig.musicVolume).toBe(100)
    expect(restored.globalConfig.musicMuted).toBe(false)
    expect(validateBackup(old).global.globalConfig).toEqual(restored.globalConfig)
  })
  it('rejects misaligned or contradictory wins while preserving multi-prize histories', () => {
    const { personConfig, prizeConfig } = useStore()
    personConfig.setDefaultPersonList()
    for (const prize of prizeConfig.getPrizeConfig.slice(0, 2)) {
      prizeConfig.commitRoundWin(prize.id, 1)
      personConfig.addAlreadyPersonList([personConfig.getAllPersonList[0]], prize)
    }
    const backup = fixture()
    const winner = backup.people.personConfig.allPersonList[0]
    expect(validateBackup(backup).people.personConfig.allPersonList[0]).toEqual(winner)
    for (const changes of [{ isWin: false }, { prizeName: [] }, { prizeTime: [] }, { prizeId: [] }, { prizeId: ['001', '001'] }]) {
      backup.people.personConfig.allPersonList[0] = { ...winner, ...changes }
      expect(() => validateBackup(backup)).toThrow()
    }
  })
  it('migrates a v1 backup, preserving batched wins, custom columns and retired prizes', async () => {
    const { personConfig } = useStore()
    personConfig.setDefaultPersonList()
    const old = fixture()
    old.version = 1
    const config = old.prizes.prizeConfig
    const prize = config.prizeList[0]
    prize.id = 5
    prize.isUsedCount = 1
    prize.separateCount.countList = [{ id: 'batch', count: 3, isUsedCount: 1 }]
    config.currentPrize = { ...prize, name: 'Stale copy' }
    delete config.currentPrizeId
    const [person] = old.people.personConfig.allPersonList
    delete person.wins
    Object.assign(person, {
      custom: '保留',
      isWin: true,
      prizeId: ['5', 'old-temp'],
      prizeName: ['原奖项', '现场奖'],
      prizeTime: ['T1', 'T2'],
    })
    old.people.personConfig.allPersonList = [person]
    const normalized = validateBackup(old)
    expect(normalized.prizes.prizeConfig.currentPrizeId).toBe('5')
    expect(normalized.prizes.prizeConfig).not.toHaveProperty('currentPrize')
    const winner = normalized.people.personConfig.allPersonList[0]
    expect(winner).toMatchObject({
      custom: '保留',
      wins: [{ prizeId: '5', prizeName: '原奖项', time: 'T1' }, { prizeId: 'old-temp', prizeName: '现场奖', time: 'T2' }],
    })
    expect(winner).not.toHaveProperty('prizeId')
    await restoreBackup(normalized)
    expect(db.get('personStore')!.get('personConfig')).toEqual(normalized.people)
    for (const change of [{ isWin: false }, { prizeName: [] }, { prizeTime: ['T1'] }, { prizeId: [5, '5'] }]) {
      old.people.personConfig.allPersonList = [{ ...person, ...change }]
      expect(() => validateBackup(old)).toThrow()
    }
  })

  it('rejects a duplicate win or unknown backup version', () => {
    const stores = useStore()
    stores.personConfig.setDefaultPersonList()
    const event = fixture()
    const win = { prizeId: 'past-temp', prizeName: 'Temporary', time: 'T' }
    event.people.personConfig.allPersonList[0].wins = [win, win]
    expect(() => validateBackup(event)).toThrow()
    expect(() => validateBackup({ ...fixture(), version: 3 })).toThrow()
  })

  it('round-trips JSON with custom media keys and stops reading when the size limit is exceeded', async () => {
    const event = fixture()
    const images = db.get('imgStore')!
    const audio = db.get('audioStore')!
    const avatars = db.get('avatarStore')!
    images.set('pic"\\1', 'data:image/png;base64,AA==')
    audio.set('song', 'data:audio/mp3;base64,AA==')
    avatars.set('示例', 'data:image/png;base64,AA==')
    const blob = await createBackup(event.global, event.people, event.prizes)
    const reader = new FileReader()
    const text = await new Promise<string>((resolve, reject) => {
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = () => reject(reader.error)
      reader.readAsText(blob)
    })
    const saved = validateBackup(JSON.parse(text))
    expect(saved.version).toBe(2)
    expect(saved.images).toEqual([...images])
    expect(saved.audio).toEqual([...audio])
    expect(saved.avatars).toEqual([...avatars])

    // Reuse one immutable string. The cursor should stop before serializing 200 MiB.
    const image = `data:image/png;base64,${'A'.repeat(1024 * 1024)}`
    for (let i = 0; i < 201; i++)
      images.set(String(i), image)
    audio.set('unreachable', false)
    await expect(createBackup(event.global, event.people, event.prizes)).rejects.toBeInstanceOf(BackupSizeError)
  })

  it('reconciles active prize counters without rejecting retired temporary prize history', () => {
    const { personConfig, prizeConfig } = useStore()
    personConfig.setDefaultPersonList()
    const prize = prizeConfig.getPrizeConfig[0]
    personConfig.addAlreadyPersonList([personConfig.getAllPersonList[0]], { ...prize, id: 'past-temporary' })
    expect(() => validateBackup(fixture())).not.toThrow()
    prizeConfig.commitRoundWin(prize.id, 1)
    expect(() => validateBackup(fixture())).toThrow('Inconsistent prize progress')
  })
  it('rejects missing media references', () => {
    const backup = fixture()
    backup.global.globalConfig.imageList.push({ id: 'missing', name: 'missing', url: 'Storage' })
    expect(() => validateBackup(backup)).toThrow('Missing media')
  })
  it('restores uploaded media, IndexedDB people, and configuration as one complete event', async () => {
    const backup = fixture()
    backup.images = [['new', 'data:image/png;base64,AA==']]
    db.get('imgStore')!.set('old', 'data:image/png;base64,BB==')
    localStorage.setItem('personConfig', JSON.stringify(backup.people))
    await restoreBackup(validateBackup(backup))
    expect([...db.get('imgStore')!.keys()]).toEqual(['new'])
    expect(JSON.parse(localStorage.getItem('prizeConfig')!)).toEqual(backup.prizes)
    expect(db.get('personStore')!.get('personConfig')).toEqual({ personConfig: { allPersonList: backup.people.personConfig.allPersonList } })
    expect(localStorage.getItem('personConfig')).toBeNull()
    expect(localStorage.getItem('luck-sync-reload')).toBeTruthy()
  })
  it('rolls back old media and configuration when a write fails', async () => {
    const backup = fixture()
    backup.images = [['new', 'data:image/png;base64,AA==']]
    localStorage.setItem('prizeConfig', JSON.stringify(backup.prizes))
    const oldConfig = localStorage.getItem('prizeConfig')
    db.get('imgStore')!.set('old', 'data:image/png;base64,BB==')
    fail.next = true
    await expect(restoreBackup(validateBackup(backup))).rejects.toThrow('QuotaExceededError')
    expect([...db.get('imgStore')!.entries()]).toEqual([['old', 'data:image/png;base64,BB==']])
    expect(localStorage.getItem('prizeConfig')).toBe(oldConfig)
  })
  it('preserves exact damaged JSON before saving valid defaults', () => {
    localStorage.setItem('personConfig', '{broken')
    expect(safeConfigStorage.getItem('personConfig')).toBeNull()
    safeConfigStorage.setItem('personConfig', JSON.stringify(fixture().people))
    expect(getRecoveryData().personConfig).toBe('{broken')
    expect(safeConfigStorage.getItem('personConfig')).not.toBeNull()
  })
  it('reports full vs fallback status when creating a pre-action backup', async () => {
    const valid = fixture()
    const fullResult = await createBackupWithFallback(valid.global, valid.people, valid.prizes)
    expect(fullResult.isFullBackup).toBe(true)

    const damaged = fixture()
    damaged.global.globalConfig.imageList.push({ id: 'missing', name: 'missing', url: 'Storage' })
    const fallbackResult = await createBackupWithFallback(damaged.global, damaged.people, damaged.prizes)
    expect(fallbackResult.isFullBackup).toBe(false)
  })

  it('falls back to a raw snapshot when current media is missing so restore is never deadlocked', async () => {
    const backup = fixture()
    backup.global.globalConfig.imageList.push({ id: 'missing', name: 'missing', url: 'Storage' })
    const blob = await createBestEffortBackup(backup.global, backup.people, backup.prizes)
    const text = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = () => reject(reader.error)
      reader.readAsText(blob)
    })
    const snapshot = JSON.parse(text)
    expect(snapshot.format).toBe('luck-recovery-snapshot')
    expect(snapshot.global).toEqual(backup.global)
  })

  it('rolls back media, IndexedDB people, and earlier configuration writes when persistence fails midway', async () => {
    const old = fixture()
    const next = fixture()
    next.global.globalConfig.topTitle = 'Replacement'
    next.images = [['new', 'data:image/png;base64,AA==']]
    for (const [key, value] of [['globalConfig', old.global], ['prizeConfig', old.prizes]] as const) {
      localStorage.setItem(key, JSON.stringify(value))
    }
    db.get('personStore')!.set('personConfig', old.people)
    db.get('imgStore')!.set('old', 'data:image/png;base64,BB==')
    const write = Storage.prototype.setItem
    let failed = false
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
      if (key === 'prizeConfig' && !failed) {
        failed = true
        throw new DOMException('Full', 'QuotaExceededError')
      }
      write.call(this, key, value)
    })
    try {
      await expect(restoreBackup(validateBackup(next))).rejects.toThrow('Full')
      expect(JSON.parse(localStorage.getItem('globalConfig')!)).toEqual(old.global)
      expect(db.get('personStore')!.get('personConfig')).toEqual(old.people)
      expect([...db.get('imgStore')!.entries()]).toEqual([['old', 'data:image/png;base64,BB==']])
    }
    finally { spy.mockRestore() }
  })
})
