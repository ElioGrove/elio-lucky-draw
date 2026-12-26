import type { ConfigKey } from './configSchema'
import { ref } from 'vue'
import { configKeys, parseConfig } from './configSchema'
import { broadcastStoreChange, isApplyingRemoteSync } from './tabSync'

export const persistenceIssue = ref('')
const failedWrites = new Set<string>()

export function recordStorageWrite(key: string, success: boolean) {
  if (success)
    failedWrites.delete(key)
  else
    failedWrites.add(key)
  // An unrelated successful write must not hide a failed draw or recovery warning.
  if (persistenceIssue.value !== 'error.configRecovery')
    persistenceIssue.value = failedWrites.size ? 'error.storageFull' : ''
}

export function clearPersistenceIssue() {
  failedWrites.clear()
  persistenceIssue.value = ''
}
const recoveryPrefix = 'luck-recovery-'
const unreadable = new Map<string, string>()
// A Web Lock may be granted before the previous writer's storage event arrives.
let syncedPrizes: string | null = null

export function markPrizesSynced(raw: string) {
  syncedPrizes = raw
}

export function prizesAreCurrent() {
  try {
    return localStorage.getItem('prizeConfig') === syncedPrizes
  }
  catch {
    return false
  }
}

function isConfigKey(key: string): key is ConfigKey {
  return (configKeys as readonly string[]).includes(key)
}

export const safeConfigStorage: Storage = {
  get length() { return localStorage.length },
  key: index => localStorage.key(index),
  clear: () => { throw new Error('Clearing all browser storage is not supported') },
  removeItem: key => localStorage.removeItem(key),
  getItem(key) {
    let raw: string | null = null
    try {
      raw = localStorage.getItem(key)
      if (!raw || !isConfigKey(key))
        return raw
      const valid = parseConfig(key, JSON.parse(raw))
      return JSON.stringify(valid)
    }
    catch {
      if (raw)
        unreadable.set(key, raw)
      persistenceIssue.value = 'error.configRecovery'
      return null
    }
  },
  setItem(key, value) {
    if (isConfigKey(key) && isApplyingRemoteSync(key)) {
      return
    }
    try {
      const raw = unreadable.get(key)
      if (raw) {
        // Preserve the original bytes before writing defaults or user changes.
        localStorage.setItem(`${recoveryPrefix}${key}`, raw)
        unreadable.delete(key)
        persistenceIssue.value = 'error.configRecovery'
      }
      localStorage.setItem(key, value)
      if (key === 'prizeConfig')
        markPrizesSynced(value)
      recordStorageWrite(key, true)
      if (isConfigKey(key))
        broadcastStoreChange(key)
    }
    catch {
      recordStorageWrite(key, false)
    }
  },
}

export function getRecoveryData() {
  const data: Record<string, string> = {}
  for (const key of configKeys) {
    const saved = localStorage.getItem(`${recoveryPrefix}${key}`)
    if (saved)
      data[key] = saved
    const raw = localStorage.getItem(key)
    if (raw) {
      try {
        parseConfig(key, JSON.parse(raw))
      }
      catch { data[key] = raw }
    }
  }
  return data
}
