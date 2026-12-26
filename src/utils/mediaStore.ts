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

// Public images have stable filenames. Refresh their cached response headers
// even for saved events that still reference the original, unversioned URL.
export function displayAssetUrl(url: string) {
  const bundled = url.match(/^(?:\.\/|\/)?(favicon\.svg|images\/image[1-5]\.png)(?:\?v=\d+)?$/)
  if (!bundled)
    return url
  return publicAssetUrl(bundled[1]) + (import.meta.env.MODE === 'file' ? '' : '?v=2')
}

export function formatMediaName(name: string): string {
  return name.replace(/^\d+\+/, '')
}
