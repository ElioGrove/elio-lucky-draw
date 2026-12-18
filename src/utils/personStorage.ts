import type { IPersonConfig } from '@/types/storeType'
import { toRaw } from 'vue'
import { parseConfig } from './configSchema'
import { personDbStore } from './mediaStore'
import { persistenceIssue, recordStorageWrite } from './persistence'
import { broadcastStoreChange, isApplyingRemoteSync } from './tabSync'

export const PERSON_STORAGE_KEY = 'personConfig'
const RECOVERY_KEY = 'luck-recovery-personConfig'

let activeWrite: Promise<void> | null = null
let pendingSource: readonly IPersonConfig[] | null = null
let localWriteEpoch = 0

export function getPersonWriteEpoch(): number {
  return localWriteEpoch
}

export function clonePlainPersonList(list: readonly IPersonConfig[]): IPersonConfig[] {
  return list.map((item) => {
    const raw = toRaw(item)
    return {
      ...raw,
      prizeName: [...raw.prizeName],
      prizeId: [...raw.prizeId],
      prizeTime: [...raw.prizeTime],
    }
  })
}

function preserveDamagedPersonData(raw: unknown) {
  try {
    const serialized = typeof raw === 'string' ? raw : JSON.stringify(raw)
    if (serialized)
      localStorage.setItem(RECOVERY_KEY, serialized)
  }
  catch {
    // Ignore quota errors while trying to keep a recovery copy.
  }
  persistenceIssue.value = 'error.configRecovery'
}

export async function loadPersonConfig(): Promise<{ allPersonList: IPersonConfig[] } | null> {
  try {
    const stored = await personDbStore.getItem<unknown>(PERSON_STORAGE_KEY)
    if (stored !== null && stored !== undefined) {
      try {
        const parsed = parseConfig('personConfig', stored)
        return { allPersonList: parsed.personConfig.allPersonList as IPersonConfig[] }
      }
      catch {
        preserveDamagedPersonData(stored)
        return null
      }
    }
  }
  catch {
    // Fall through to legacy localStorage check if IndexedDB read failed.
  }

  let legacyRaw: string | null = null
  try {
    legacyRaw = localStorage.getItem(PERSON_STORAGE_KEY)
  }
  catch {
    return null
  }
  if (!legacyRaw)
    return null

  try {
    const parsed = parseConfig('personConfig', JSON.parse(legacyRaw))
    const allPersonList = parsed.personConfig.allPersonList as IPersonConfig[]
    // Migrate seamlessly from localStorage to IndexedDB and free localStorage quota.
    try {
      await personDbStore.setItem(PERSON_STORAGE_KEY, {
        personConfig: { allPersonList: clonePlainPersonList(allPersonList) },
      })
      localStorage.removeItem(PERSON_STORAGE_KEY)
    }
    catch {
      // Keep legacy localStorage intact if IndexedDB migration write fails.
    }
    return { allPersonList }
  }
  catch {
    preserveDamagedPersonData(legacyRaw)
    return null
  }
}

async function drainWriteQueue(): Promise<void> {
  try {
    while (pendingSource !== null) {
      const source = pendingSource
      pendingSource = null
      const payload = {
        personConfig: {
          allPersonList: clonePlainPersonList(source),
        },
      }
      try {
        await personDbStore.setItem(PERSON_STORAGE_KEY, payload)
        recordStorageWrite(PERSON_STORAGE_KEY, true)
        broadcastStoreChange('personConfig')
      }
      catch {
        recordStorageWrite(PERSON_STORAGE_KEY, false)
      }
    }
  }
  finally {
    activeWrite = null
    if (pendingSource !== null) {
      activeWrite = drainWriteQueue()
    }
  }
}

export function savePersonConfig(allPersonList: readonly IPersonConfig[]): Promise<void> {
  if (isApplyingRemoteSync('personConfig'))
    return Promise.resolve()

  localWriteEpoch++
  pendingSource = allPersonList
  if (!activeWrite) {
    activeWrite = drainWriteQueue()
  }

  return activeWrite
}

export function flushPersonWrites(): Promise<void> {
  return activeWrite ?? Promise.resolve()
}
