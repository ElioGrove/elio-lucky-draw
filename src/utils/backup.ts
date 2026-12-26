import z from 'zod'
import { getStoredAvatarKey } from './avatar'
import { configSchemas, hasUnsafeKeys, parseConfig } from './configSchema'
import { audioDbStore, avatarDbStore, imageDbStore, personDbStore } from './mediaStore'
import { PERSON_STORAGE_KEY } from './personStorage'
import { broadcastReload } from './tabSync'

export const backupVersion = 2
export const maxBackupSize = 200 * 1024 * 1024
const imageStore = imageDbStore
const audioStore = audioDbStore
const avatarStore = avatarDbStore
const mediaEntries = z.array(z.tuple([z.string(), z.string()])).max(1000)
const avatarEntries = z.array(z.tuple([z.string(), z.string()])).max(20000)
const schema = z.object({
  format: z.literal('luck-backup'),
  version: z.union([z.literal(1), z.literal(backupVersion)]),
  createdAt: z.string(),
  global: configSchemas.globalConfig,
  people: configSchemas.personConfig,
  prizes: configSchemas.prizeConfig,
  images: mediaEntries,
  audio: mediaEntries,
  avatars: avatarEntries.default([]),
})
export type Backup = z.infer<typeof schema>

export function validateBackup(value: unknown): Backup {
  if (hasUnsafeKeys(value))
    throw new Error('Invalid backup keys')
  const backup = schema.parse(value)
  // Completed temporary prizes can disappear while their winner histories remain.
  // Reconcile only prizes that are still part of the event.
  const { prizeList, temporaryPrize } = backup.prizes.prizeConfig
  const prizes = temporaryPrize.isShow ? [...prizeList, temporaryPrize] : prizeList
  const counts = new Map<string, number>()
  for (const person of backup.people.personConfig.allPersonList) {
    for (const { prizeId: id } of person.wins)
      counts.set(id, (counts.get(id) ?? 0) + 1)
  }
  if (prizes.some(prize => (counts.get(prize.id) ?? 0) !== prize.isUsedCount))
    throw new Error('Inconsistent prize progress')

  for (const [entries, prefix] of [[backup.images, 'image/'], [backup.audio, 'audio/'], [backup.avatars, 'image/']] as const) {
    if (new Set(entries.map(([key]) => key)).size !== entries.length
      || entries.some(([key, data]) => !key || !data.startsWith(`data:${prefix}`))) {
      throw new Error('Invalid media')
    }
  }
  const imageKeys = new Set(backup.images.map(([key]) => key))
  const audioKeys = new Set(backup.audio.map(([key]) => key))
  const avatarKeys = new Set(backup.avatars.map(([key]) => key))
  const global = backup.global.globalConfig
  const pictures = [...backup.prizes.prizeConfig.prizeList, backup.prizes.prizeConfig.temporaryPrize].map(p => p.picture)
  pictures.push({ id: global.theme.background.id ?? '', name: global.theme.background.name ?? '', url: global.theme.background.url ?? '' })
  if (global.imageList.some(m => m.url === 'Storage' && !imageKeys.has(String(m.id)))
    || pictures.some(m => m.url === 'Storage' && !imageKeys.has(String(m.id)))
    || global.musicList.some(m => m.url === 'Storage' && !audioKeys.has(m.name))
    || backup.people.personConfig.allPersonList.some((p) => {
      const key = getStoredAvatarKey(p.avatar)
      return key !== null && !avatarKeys.has(key)
    })) {
    throw new Error('Missing media')
  }
  return backup
}

export class BackupSizeError extends Error {}

// Use a single cursor per store. Returning a value stops localforage iteration,
// including drivers that don't propagate exceptions thrown inside the callback.
async function readMedia(store: LocalForage, budget: { remaining: number }) {
  const entries: Array<[string, string]> = []
  const stopped = await store.iterate<string, true | undefined>((value, key) => {
    if (typeof value !== 'string')
      return true
    // Data URLs are ASCII. Count a lower bound here and check exact UTF-8 bytes below.
    budget.remaining -= value.length + key.length
    if (budget.remaining < 0)
      return true
    entries.push([key, value])
  })
  if (budget.remaining < 0)
    throw new BackupSizeError('Backup exceeds size limit')
  if (stopped)
    throw new Error('Invalid media')
  return entries
}

export async function createBackup(global: unknown, people: unknown, prizes: unknown) {
  const snapshot = JSON.stringify({ global, people, prizes })
  const budget = { remaining: maxBackupSize - new Blob([snapshot]).size }
  if (budget.remaining < 0)
    throw new BackupSizeError('Backup exceeds size limit')
  const images = await readMedia(imageStore, budget)
  const audio = await readMedia(audioStore, budget)
  const avatars = await readMedia(avatarStore, budget)
  const backup = validateBackup({
    format: 'luck-backup',
    version: backupVersion,
    createdAt: new Date().toISOString(),
    ...JSON.parse(snapshot),
    images,
    audio,
    avatars,
  })
  // Build the JSON from parts so large media never need a single giant string.
  const { images: imageData, audio: audioData, avatars: avatarData, ...event } = backup
  const parts: string[] = [JSON.stringify(event).slice(0, -1)]
  for (const [name, entries] of [['images', imageData], ['audio', audioData], ['avatars', avatarData]] as const) {
    parts.push(`,"${name}":[`)
    entries.forEach((entry, i) => {
      if (i)
        parts.push(',')
      parts.push(JSON.stringify(entry))
    })
    parts.push(']')
  }
  parts.push('}')
  const blob = new Blob(parts, { type: 'application/json' })
  if (blob.size > maxBackupSize)
    throw new BackupSizeError('Backup exceeds size limit')
  return blob
}

export interface BestEffortBackupResult {
  blob: Blob
  isFullBackup: boolean
}

export async function createBackupWithFallback(global: unknown, people: unknown, prizes: unknown): Promise<BestEffortBackupResult> {
  try {
    return {
      blob: await createBackup(global, people, prizes),
      isFullBackup: true,
    }
  }
  catch {
    const raw = {
      format: 'luck-recovery-snapshot',
      createdAt: new Date().toISOString(),
      global,
      people,
      prizes,
    }
    return {
      blob: new Blob([JSON.stringify(raw)], { type: 'application/json' }),
      isFullBackup: false,
    }
  }
}

export async function createBestEffortBackup(global: unknown, people: unknown, prizes: unknown): Promise<Blob> {
  const { blob } = await createBackupWithFallback(global, people, prizes)
  return blob
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

// Keep a rollback copy of every affected value until all writes complete.
export async function restoreBackup(backup: Backup) {
  const stores = [[imageStore, backup.images], [audioStore, backup.audio], [avatarStore, backup.avatars]] as const
  const oldMedia: Array<[LocalForage, string, string | null]> = []
  const configs = [['globalConfig', backup.global], ['prizeConfig', backup.prizes]] as const
  const oldConfig = configs.map(([key]) => [key, localStorage.getItem(key)] as const)
  const oldLegacyPerson = localStorage.getItem(PERSON_STORAGE_KEY)
  let oldIdbPerson: unknown = null
  let touchedIdbPerson = false
  let removedLegacyPerson = false

  try {
    for (const [key, raw] of oldConfig) {
      if (!raw)
        continue
      try {
        parseConfig(key, JSON.parse(raw))
      }
      catch {
        try {
          localStorage.setItem(`luck-recovery-${key}`, raw)
        }
        catch { /* Ignore quota errors while preserving damaged bytes so restore can proceed. */ }
      }
    }
    if (oldLegacyPerson) {
      try {
        parseConfig('personConfig', JSON.parse(oldLegacyPerson))
      }
      catch {
        try {
          localStorage.setItem(`luck-recovery-${PERSON_STORAGE_KEY}`, oldLegacyPerson)
        }
        catch { /* Ignore quota errors while preserving damaged bytes so restore can proceed. */ }
      }
    }
    for (const [store, entries] of stores) {
      const nextKeys = new Set(entries.map(([key]) => key))
      for (const key of await store.keys()) {
        if (!nextKeys.has(key)) {
          oldMedia.push([store, key, await store.getItem<string>(key)])
          await store.removeItem(key)
        }
      }
      for (const [key, value] of entries) {
        oldMedia.push([store, key, await store.getItem<string>(key)])
        await store.setItem(key, value)
      }
    }
    oldIdbPerson = await personDbStore.getItem(PERSON_STORAGE_KEY)
    const normalizedPeople = {
      personConfig: {
        allPersonList: backup.people.personConfig.allPersonList,
      },
    }
    touchedIdbPerson = true
    await personDbStore.setItem(PERSON_STORAGE_KEY, normalizedPeople)
    if (oldLegacyPerson !== null) {
      localStorage.removeItem(PERSON_STORAGE_KEY)
      removedLegacyPerson = true
    }
    for (const [key, value] of configs) localStorage.setItem(key, JSON.stringify(value))
    broadcastReload()
  }
  catch (error) {
    const rollback = await Promise.allSettled([
      ...oldMedia.map(([store, key, value]) => value === null ? store.removeItem(key) : store.setItem(key, value)),
      ...(touchedIdbPerson
        ? [oldIdbPerson === null ? personDbStore.removeItem(PERSON_STORAGE_KEY) : personDbStore.setItem(PERSON_STORAGE_KEY, oldIdbPerson)]
        : []),
      ...(removedLegacyPerson && oldLegacyPerson !== null
        ? [Promise.resolve().then(() => localStorage.setItem(PERSON_STORAGE_KEY, oldLegacyPerson))]
        : []),
      ...oldConfig.map(([key, value]) => Promise.resolve().then(() => value === null ? localStorage.removeItem(key) : localStorage.setItem(key, value))),
    ])
    if (rollback.some(result => result.status === 'rejected'))
      throw new Error('rollbackFailed')
    throw error
  }
}
