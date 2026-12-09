import localforage from 'localforage'

export const imageDbStore = localforage.createInstance({
  name: 'imgStore',
})

export const audioDbStore = localforage.createInstance({
  name: 'audioStore',
})

export const personDbStore = localforage.createInstance({
  name: 'personStore',
})

export const avatarDbStore = localforage.createInstance({
  name: 'avatarStore',
})

export function publicAssetUrl(relativePath: string): string {
  const baseUrl = import.meta.env.BASE_URL || '/'
  const normalizedBaseUrl = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`
  return `${normalizedBaseUrl}${relativePath.replace(/^\/+/, '')}`
}

export function formatMediaName(name: string): string {
  return name.replace(/^\d+\+/, '')
}
