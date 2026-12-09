import type { IPersonConfig } from '@/types/storeType'
import { readFileData } from './file'
import { avatarDbStore } from './mediaStore'

export const AVATAR_STORAGE_PREFIX = 'avatar:'
export const MAX_AVATAR_FILE_BYTES = 5 * 1024 * 1024

const AVATAR_PALETTE = [
  ['#1d4ed8', '#3b82f6'],
  ['#0f766e', '#14b8a6'],
  ['#7c3aed', '#a855f7'],
  ['#be123c', '#f43f5e'],
  ['#b45309', '#f59e0b'],
  ['#15803d', '#22c55e'],
  ['#0369a1', '#0ea5e9'],
  ['#6d28d9', '#8b5cf6'],
] as const

function hashString(value: string): number {
  let hash = 2166136261
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll('\'', '&#39;')
}

function extractInitials(name: string): string {
  const trimmed = name.trim()
  if (!trimmed)
    return '?'
  // For CJK names, show the last 1–2 characters (commonly given name).
  if (/[\u4E00-\u9FFF]/.test(trimmed)) {
    return trimmed.length >= 2 ? trimmed.slice(-2) : trimmed
  }
  const parts = trimmed.split(/\s+/).filter(Boolean)
  if (parts.length >= 2) {
    return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase()
  }
  return trimmed.slice(0, 2).toUpperCase()
}

export function createInitialsAvatar(name: string, seed = ''): string {
  const initials = escapeXml(extractInitials(name))
  const [from, to] = AVATAR_PALETTE[hashString(`${seed}:${name}`) % AVATAR_PALETTE.length]
  const fontSize = initials.length > 1 ? 46 : 56
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 140 140"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${from}"/><stop offset="100%" stop-color="${to}"/></linearGradient></defs><rect width="140" height="140" rx="20" fill="url(#g)"/><text x="70" y="74" text-anchor="middle" dominant-baseline="central" fill="#ffffff" font-family="system-ui,-apple-system,sans-serif" font-weight="600" font-size="${fontSize}">${initials}</text></svg>`
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

export function getStoredAvatarKey(avatar: string | undefined): string | null {
  if (!avatar || !avatar.startsWith(AVATAR_STORAGE_PREFIX))
    return null
  const key = avatar.slice(AVATAR_STORAGE_PREFIX.length)
  return key || null
}

export function makeStoredAvatarRef(uid: string): string {
  return `${AVATAR_STORAGE_PREFIX}${uid}`
}

export function resolvePersonAvatar(
  person: Partial<Pick<IPersonConfig, 'uid' | 'name' | 'avatar'>>,
  cache?: ReadonlyMap<string, string>,
): string {
  const avatar = person.avatar ?? ''
  const storedKey = getStoredAvatarKey(avatar)
  if (storedKey) {
    const cached = cache?.get(storedKey)
    if (cached)
      return cached
  }
  else if (avatar.startsWith('data:image/') || avatar.startsWith('/') || avatar.startsWith('./')) {
    return avatar
  }
  if (person.name || person.uid) {
    return createInitialsAvatar(person.name || person.uid || '?', person.uid || '')
  }
  return ''
}

export async function loadAvatarCache(): Promise<Map<string, string>> {
  const cache = new Map<string, string>()
  try {
    const keys = await avatarDbStore.keys()
    await Promise.all(keys.map(async (key) => {
      const value = await avatarDbStore.getItem<string>(key)
      if (value)
        cache.set(key, value)
    }))
  }
  catch {
    // Fallback gracefully to deterministic initials avatars when IndexedDB is unavailable.
  }
  return cache
}

export async function compressAvatarFile(file: File, maxDim = 256): Promise<string> {
  const { dataUrl } = await readFileData(file)
  if (file.type === 'image/svg+xml' || typeof document === 'undefined' || typeof Image === 'undefined') {
    return dataUrl
  }
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image()
      element.onload = () => resolve(element)
      element.onerror = () => reject(new Error('Invalid image'))
      element.src = dataUrl
    })
    const scale = Math.min(1, maxDim / Math.max(img.width || maxDim, img.height || maxDim))
    const width = Math.max(1, Math.round((img.width || maxDim) * scale))
    const height = Math.max(1, Math.round((img.height || maxDim) * scale))
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx)
      return dataUrl
    ctx.drawImage(img, 0, 0, width, height)
    const compressed = canvas.toDataURL('image/webp', 0.85)
    if (compressed.startsWith('data:image/'))
      return compressed.length < dataUrl.length ? compressed : dataUrl
    const jpeg = canvas.toDataURL('image/jpeg', 0.85)
    return jpeg.length < dataUrl.length ? jpeg : dataUrl
  }
  catch {
    return dataUrl
  }
}

export function stripFileExtension(filename: string): string {
  const base = filename.split(/[\\/]/).pop() ?? filename
  const dot = base.lastIndexOf('.')
  return (dot > 0 ? base.slice(0, dot) : base).trim()
}
