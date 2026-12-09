import { afterEach, describe, expect, it, vi } from 'vitest'
import { isApplyingRemoteSync, runAsRemoteSync, startTabSync } from './tabSync'

describe('tabSync', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('dispatches storage events for config keys and sets remote sync guard', async () => {
    const received: Array<{ key: string, applying: boolean }> = []
    const stop = startTabSync((key) => {
      received.push({ key, applying: isApplyingRemoteSync() })
    })

    try {
      window.dispatchEvent(new StorageEvent('storage', { key: 'prizeConfig', newValue: '{}' }))
      window.dispatchEvent(new StorageEvent('storage', { key: 'unrelatedKey', newValue: '{}' }))
      expect(received).toEqual([{ key: 'prizeConfig', applying: true }])
      await Promise.resolve()
      await Promise.resolve()
      expect(isApplyingRemoteSync()).toBe(false)
    }
    finally {
      stop()
    }
  })

  it('restores remote sync guard even if callback throws', async () => {
    await expect(runAsRemoteSync(() => {
      expect(isApplyingRemoteSync()).toBe(true)
      throw new Error('boom')
    })).rejects.toThrow('boom')
    expect(isApplyingRemoteSync()).toBe(false)
  })
})
