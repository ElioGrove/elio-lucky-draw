import type { ConfigKey } from './configSchema'
import { configKeys } from './configSchema'

const CHANNEL_NAME = 'luck-state-sync'
const tabId = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
  ? crypto.randomUUID()
  : `tab-${Date.now()}-${Math.random().toString(36).slice(2)}`

interface SyncMessage {
  sender: string
  key: ConfigKey
  timestamp: number
}

let remoteApplyDepth = 0
let sharedChannel: BroadcastChannel | null = null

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

export function isApplyingRemoteSync(): boolean {
  return remoteApplyDepth > 0
}

export async function runAsRemoteSync<T>(fn: () => T | Promise<T>): Promise<T> {
  remoteApplyDepth++
  try {
    const result = await fn()
    // Allow Pinia's default microtask $subscribe watchers to observe the remote-sync guard.
    await Promise.resolve()
    return result
  }
  finally {
    remoteApplyDepth--
  }
}

export function broadcastStoreChange(key: ConfigKey): void {
  if (isApplyingRemoteSync())
    return
  const channel = getChannel()
  if (!channel)
    return
  try {
    const message: SyncMessage = {
      sender: tabId,
      key,
      timestamp: Date.now(),
    }
    channel.postMessage(message)
  }
  catch {
    // Ignore closed-channel or serialization errors in restricted contexts.
  }
}

function isConfigKey(value: unknown): value is ConfigKey {
  return typeof value === 'string' && (configKeys as readonly string[]).includes(value)
}

export function startTabSync(onRemoteChange: (key: ConfigKey) => void | Promise<void>): () => void {
  let listenerChannel: BroadcastChannel | null = null

  const dispatch = (key: ConfigKey) => {
    void runAsRemoteSync(() => onRemoteChange(key))
  }

  if (typeof BroadcastChannel === 'function') {
    try {
      listenerChannel = new BroadcastChannel(CHANNEL_NAME)
      listenerChannel.onmessage = (event: MessageEvent<unknown>) => {
        const data = event.data as Partial<SyncMessage> | null
        if (!data || data.sender === tabId || !isConfigKey(data.key))
          return
        dispatch(data.key)
      }
    }
    catch {
      listenerChannel = null
    }
  }

  const handleStorage = (event: StorageEvent) => {
    if (!isConfigKey(event.key))
      return
    dispatch(event.key)
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('storage', handleStorage)
  }

  return () => {
    if (listenerChannel) {
      listenerChannel.close()
      listenerChannel = null
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', handleStorage)
    }
  }
}
