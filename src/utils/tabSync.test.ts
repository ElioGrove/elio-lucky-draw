import { afterEach, describe, expect, it, vi } from 'vitest'
import { safeConfigStorage } from './persistence'
import {
  broadcastReload,
  isApplyingRemoteSync,
  remoteDrawActive,
  runAsRemoteSync,
  startTabSync,
  tryAcquireDrawLock,
  tryAcquireDrawLockSync,
} from './tabSync'

describe('tabSync', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    localStorage.clear()
  })

  it('isolates remote sync guards per key so unrelated store writes are never dropped', async () => {
    await runAsRemoteSync('personConfig', () => {
      expect(isApplyingRemoteSync('personConfig')).toBe(true)
      expect(isApplyingRemoteSync('prizeConfig')).toBe(false)
      expect(isApplyingRemoteSync()).toBe(true)

      // Writing an unrelated key while personConfig is syncing must succeed.
      safeConfigStorage.setItem('prizeConfig', '{"ok":true}')
      expect(localStorage.getItem('prizeConfig')).toBe('{"ok":true}')
    })

    expect(isApplyingRemoteSync('personConfig')).toBe(false)
    expect(isApplyingRemoteSync()).toBe(false)
  })

  it('dispatches storage events for config keys and reload broadcasts', () => {
    const received: string[] = []
    let reloads = 0
    const stop = startTabSync({
      onRemoteChange: (key) => {
        // Guard is not held globally across arbitrary async I/O.
        expect(isApplyingRemoteSync()).toBe(false)
        received.push(key)
      },
      onReload: () => {
        reloads++
      },
    })

    try {
      window.dispatchEvent(new StorageEvent('storage', { key: 'prizeConfig', newValue: '{}' }))
      window.dispatchEvent(new StorageEvent('storage', { key: 'unrelatedKey', newValue: '{}' }))
      window.dispatchEvent(new StorageEvent('storage', { key: 'luck-sync-reload', newValue: 'other-tab:12345' }))
      expect(received).toEqual(['prizeConfig'])
      expect(reloads).toBe(1)

      broadcastReload()
      expect(localStorage.getItem('luck-sync-reload')).toBeTruthy()
    }
    finally {
      stop()
    }
  })

  it('restores remote sync guard even if callback throws', async () => {
    await expect(runAsRemoteSync('prizeConfig', () => {
      expect(isApplyingRemoteSync('prizeConfig')).toBe(true)
      throw new Error('boom')
    })).rejects.toThrow('boom')
    expect(isApplyingRemoteSync('prizeConfig')).toBe(false)
    expect(isApplyingRemoteSync()).toBe(false)
  })

  it('rechecks a missing unlock on focus and visibility without clearing a newer draw', async () => {
    const query = vi.fn<() => Promise<LockManagerSnapshot>>()
    vi.stubGlobal('navigator', { locks: { query } })
    const listeners: { onmessage?: (event: MessageEvent) => void }[] = []
    const announce = () => listeners[0].onmessage!(new MessageEvent('message', { data: { type: 'draw_state', active: true, sender: 'stage' } }))
    vi.stubGlobal('BroadcastChannel', class {
      onmessage?: (event: MessageEvent) => void
      constructor() {
        listeners.push(this)
      }

      postMessage() {}
      close() {}
    })
    const stop = startTabSync(() => {})
    try {
      announce()
      query.mockResolvedValueOnce({ held: [{ name: 'luck-active-draw' }] })
      window.dispatchEvent(new Event('focus'))
      await Promise.resolve()
      expect(remoteDrawActive.value).toBe(true)
      query.mockResolvedValue({ held: [] })
      document.dispatchEvent(new Event('visibilitychange'))
      announce()
      await Promise.resolve()
      expect(remoteDrawActive.value).toBe(true)
      window.dispatchEvent(new Event('focus'))
      await Promise.resolve()
      expect(remoteDrawActive.value).toBe(false)
      const release = tryAcquireDrawLockSync()
      expect(release).toBeTypeOf('function')
      release?.()
    }
    finally {
      stop()
    }
  })

  it('clears a stale banner after acquiring the exclusive browser lock', async () => {
    vi.stubGlobal('navigator', { locks: {
      request: (_name: string, _options: LockOptions, acquired: LockGrantedCallback<void>) => Promise.resolve(acquired({ name: 'luck-active-draw', mode: 'exclusive' })),
    } })
    remoteDrawActive.value = true
    const release = await tryAcquireDrawLock()
    expect(release).toBeTypeOf('function')
    expect(remoteDrawActive.value).toBe(false)
    release?.()
  })

  it('prevents concurrent draws via draw lock until the active draw releases', async () => {
    const releaseFirst = tryAcquireDrawLockSync()
    expect(releaseFirst).not.toBeNull()
    expect(tryAcquireDrawLockSync()).toBeNull()

    releaseFirst!()

    const releaseSecond = await tryAcquireDrawLock()
    expect(releaseSecond).not.toBeNull()
    releaseSecond!()
  })
})
