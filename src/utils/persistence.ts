import type { ConfigKey } from './configSchema'
import { ref } from 'vue'
import { configKeys, parseConfig } from './configSchema'
import { broadcastStoreChange, isApplyingRemoteSync } from './tabSync'

export const persistenceIssue = ref('')

export function clearPersistenceIssue() {
  persistenceIssue.value = ''
}
const recoveryPrefix = 'luck-recovery-'
const unreadable = new Map<string, string>()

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
    if (isConfigKey(key) && isApplyingRemoteSync()) {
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
      if (isConfigKey(key)) {
        if (persistenceIssue.value === 'error.storageFull')
          persistenceIssue.value = ''
        broadcastStoreChange(key)
      }
    }
    catch {
      persistenceIssue.value = 'error.storageFull'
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
