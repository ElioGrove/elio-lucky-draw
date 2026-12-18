import { afterEach, describe, expect, it, vi } from 'vitest'
import { safeConfigStorage } from './persistence'
import {
  broadcastReload,
  isApplyingRemoteSync,
  runAsRemoteSync,
  startTabSync,
  tryAcquireDrawLock,
  tryAcquireDrawLockSync,
} from './tabSync'

describe('tabSync', () => {
  afterEach(() => {
    vi.restoreAllMocks()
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
