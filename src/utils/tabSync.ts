import type { ConfigKey } from './configSchema'
import { ref } from 'vue'
import { configKeys } from './configSchema'

const CHANNEL_NAME = 'luck-state-sync'
const RELOAD_STORAGE_KEY = 'luck-sync-reload'
const DRAW_LOCK_NAME = 'luck-active-draw'

const tabId = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
  ? crypto.randomUUID()
  : `tab-${Date.now()}-${Math.random().toString(36).slice(2)}`

type SyncMessage
  = | { type?: 'store', sender: string, key: ConfigKey, timestamp: number }
    | { type: 'reload', sender: string, timestamp: number }
    | { type: 'draw_state', sender: string, active: boolean, timestamp: number }
    | { type: 'draw_query', sender: string, timestamp: number }

export interface TabSyncHandlers {
  onRemoteChange: (key: ConfigKey) => void | Promise<void>
  onReload?: () => void
  onRemoteDrawState?: (remoteDrawing: boolean) => void
}

const remoteApplyDepthByKey = new Map<ConfigKey, number>()
const remoteDrawingTabs = new Set<string>()
let remoteDrawRevision = 0
let localDrawLockActive = false
let sharedChannel: BroadcastChannel | null = null

export const remoteDrawActive = ref(false)

function getChannel(): BroadcastChannel | null {
  if (typeof BroadcastChannel !== 'function')
    return null
  if (!sharedChannel) {
    try {
      sharedChannel = new BroadcastChannel(CHANNEL_NAME)
    }
    catch {
      return null
    }
  }
  return sharedChannel
}

function postSyncMessage(message: SyncMessage): void {
  const channel = getChannel()
  if (!channel)
    return
  try {
    channel.postMessage(message)
  }
  catch {
    // Ignore closed-channel or serialization errors in restricted contexts.
  }
}

export function isApplyingRemoteSync(key?: ConfigKey): boolean {
  if (key !== undefined)
    return (remoteApplyDepthByKey.get(key) ?? 0) > 0
  return remoteApplyDepthByKey.size > 0
}

export async function runAsRemoteSync<T>(key: ConfigKey, fn: () => T | Promise<T>): Promise<T> {
  const nextDepth = (remoteApplyDepthByKey.get(key) ?? 0) + 1
  remoteApplyDepthByKey.set(key, nextDepth)
  try {
    const result = await fn()
    // Allow Pinia's default microtask $subscribe watchers to observe the remote-sync guard.
    await Promise.resolve()
    return result
  }
  finally {
    const current = (remoteApplyDepthByKey.get(key) ?? 1) - 1
    if (current <= 0)
      remoteApplyDepthByKey.delete(key)
    else
      remoteApplyDepthByKey.set(key, current)
  }
}

export function broadcastStoreChange(key: ConfigKey): void {
  if (isApplyingRemoteSync(key))
    return
  postSyncMessage({
    type: 'store',
    sender: tabId,
    key,
    timestamp: Date.now(),
  })
}

export function broadcastReload(): void {
  const timestamp = Date.now()
  postSyncMessage({
    type: 'reload',
    sender: tabId,
    timestamp,
  })
  try {
    localStorage.setItem(RELOAD_STORAGE_KEY, `${tabId}:${timestamp}`)
  }
  catch {
    // Ignore storage quota or restricted-mode errors.
  }
}

export function broadcastDrawState(active: boolean): void {
  postSyncMessage({
    type: 'draw_state',
    sender: tabId,
    active,
    timestamp: Date.now(),
  })
}

export function hasWebLocks(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.locks?.request === 'function'
}

export function tryAcquireDrawLockSync(): (() => void) | null {
  if (remoteDrawingTabs.size > 0 || localDrawLockActive)
    return null
  localDrawLockActive = true
  broadcastDrawState(true)
  let released = false
  return () => {
    if (released)
      return
    released = true
    localDrawLockActive = false
    broadcastDrawState(false)
  }
}

function clearRemoteDrawState() {
  remoteDrawRevision++
  remoteDrawingTabs.clear()
  remoteDrawActive.value = false
}

export async function refreshRemoteDrawLockState(): Promise<boolean> {
  if (!remoteDrawActive.value)
    return false
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined
  if (!locks || typeof locks.query !== 'function')
    return remoteDrawActive.value
  try {
    const revision = remoteDrawRevision
    const state = await locks.query()
    const stillHeld = state.held?.some(item => item.name === DRAW_LOCK_NAME) ?? false
    // A newer draw may have started while the browser was taking the snapshot.
    if (state.held && !stillHeld && !localDrawLockActive && revision === remoteDrawRevision)
      clearRemoteDrawState()
  }
  catch {
    // Ignore Web Locks query failures in restricted contexts.
  }
  return remoteDrawActive.value
}

export function tryAcquireDrawLock(): Promise<(() => void) | null> {
  if (!hasWebLocks()) {
    return Promise.resolve(tryAcquireDrawLockSync())
  }
  return new Promise((resolve) => {
    let settled = false
    void navigator.locks.request(DRAW_LOCK_NAME, { ifAvailable: true }, (lock) => {
      if (!lock) {
        settled = true
        resolve(null)
        return
      }
      localDrawLockActive = true
      clearRemoteDrawState()
      broadcastDrawState(true)
      return new Promise<void>((releaseLock) => {
        let released = false
        const release = () => {
          if (released)
            return
          released = true
          localDrawLockActive = false
          broadcastDrawState(false)
          releaseLock()
        }
        settled = true
        resolve(release)
      })
    }).catch(() => {
      if (!settled) {
        settled = true
        resolve(tryAcquireDrawLockSync())
      }
    })
  })
}

function isConfigKey(value: unknown): value is ConfigKey {
  return typeof value === 'string' && (configKeys as readonly string[]).includes(value)
}

export function startTabSync(
  input: ((key: ConfigKey) => void | Promise<void>) | TabSyncHandlers,
): () => void {
  const handlers: TabSyncHandlers = typeof input === 'function'
    ? { onRemoteChange: input }
    : input
  let listenerChannel: BroadcastChannel | null = null

  const updateRemoteDrawFlag = () => {
    remoteDrawRevision++
    remoteDrawActive.value = remoteDrawingTabs.size > 0
    handlers.onRemoteDrawState?.(remoteDrawActive.value)
  }

  if (typeof BroadcastChannel === 'function') {
    try {
      listenerChannel = new BroadcastChannel(CHANNEL_NAME)
      listenerChannel.onmessage = (event: MessageEvent<unknown>) => {
        const data = event.data as Partial<SyncMessage> | null
        if (!data || data.sender === tabId)
          return
        if (data.type === 'reload') {
          handlers.onReload?.()
          return
        }
        if (data.type === 'draw_state' && typeof data.sender === 'string' && typeof data.active === 'boolean') {
          if (data.active)
            remoteDrawingTabs.add(data.sender)
          else
            remoteDrawingTabs.delete(data.sender)
          updateRemoteDrawFlag()
          return
        }
        if (data.type === 'draw_query') {
          if (localDrawLockActive)
            broadcastDrawState(true)
          return
        }
        if ('key' in data && isConfigKey(data.key)) {
          void handlers.onRemoteChange(data.key)
        }
      }
      // Ask any already-open tabs whether a draw is currently active.
      postSyncMessage({ type: 'draw_query', sender: tabId, timestamp: Date.now() })
    }
    catch {
      listenerChannel = null
    }
  }

  const handleStorage = (event: StorageEvent) => {
    if (event.key === RELOAD_STORAGE_KEY && event.newValue && !event.newValue.startsWith(`${tabId}:`)) {
      handlers.onReload?.()
      return
    }
    if (!isConfigKey(event.key))
      return
    void handlers.onRemoteChange(event.key)
  }

  const checkRemoteLock = () => {
    if (remoteDrawActive.value && document.visibilityState !== 'hidden')
      void refreshRemoteDrawLockState()
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', handleStorage)
    window.addEventListener('focus', checkRemoteLock)
    document.addEventListener('visibilitychange', checkRemoteLock)
  }

  return () => {
    if (listenerChannel) {
      listenerChannel.close()
      listenerChannel = null
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', handleStorage)
      window.removeEventListener('focus', checkRemoteLock)
      document.removeEventListener('visibilitychange', checkRemoteLock)
    }
    clearRemoteDrawState()
  }
}
