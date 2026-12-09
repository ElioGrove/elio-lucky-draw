import { describe, expect, it } from 'vitest'
import { createInitialsAvatar, getStoredAvatarKey, makeStoredAvatarRef, resolvePersonAvatar, stripFileExtension } from './avatar'

describe('avatar utilities', () => {
  it('generates offline deterministic SVG data URLs with escaped initials', () => {
    const cjk = createInitialsAvatar('张三丰', 'E001')
    expect(cjk.startsWith('data:image/svg+xml;charset=utf-8,')).toBe(true)
    expect(decodeURIComponent(cjk)).toContain('三丰')

    const latin = createInitialsAvatar('Ada Lovelace', 'E002')
    expect(decodeURIComponent(latin)).toContain('AL')

    const special = createInitialsAvatar('<script>', 'E003')
    expect(decodeURIComponent(special)).not.toContain('<script>')
  })

  it('resolves stored IndexedDB avatars from cache and falls back cleanly', () => {
    const ref = makeStoredAvatarRef('E001')
    expect(getStoredAvatarKey(ref)).toBe('E001')

    const cache = new Map([['E001', 'data:image/webp;base64,AA==']])
    expect(resolvePersonAvatar({ uid: 'E001', name: 'Alice', avatar: ref }, cache)).toBe('data:image/webp;base64,AA==')
    expect(resolvePersonAvatar({ uid: 'E002', name: 'Bob', avatar: '' }, cache).startsWith('data:image/svg+xml')).toBe(true)
  })

  it('strips file extensions reliably', () => {
    expect(stripFileExtension('E001.png')).toBe('E001')
    expect(stripFileExtension('folder/E002.photo.jpg')).toBe('E002.photo')
    expect(stripFileExtension('张三')).toBe('张三')
  })
})
