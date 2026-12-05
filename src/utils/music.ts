import type { IMusic } from '@/types/storeType'
import track7 from '@/assets/audio/beautiful-things.m4a'
import track3 from '@/assets/audio/china-atomic.m4a'
import track2 from '@/assets/audio/china-industrial.m4a'
import track9 from '@/assets/audio/dance.m4a'
import track11 from '@/assets/audio/happy-new-year.m4a'
import track8 from '@/assets/audio/hard-to-part.m4a'
import track10 from '@/assets/audio/life.m4a'
import track1 from '@/assets/audio/radetzky-march.m4a'
import track4 from '@/assets/audio/shanghai.m4a'
import track5 from '@/assets/audio/waltz-no-2.m4a'
import track6 from '@/assets/audio/wild-china.m4a'

export const bundledMusicList: IMusic[] = [
  { id: 'radetzky-march', name: 'Radetzky March.mp3', url: track1 },
  { id: 'china-industrial', name: 'Geoff Knorr - China (The Industrial Era).ogg', url: track2 },
  { id: 'china-atomic', name: 'Geoff Knorr&Phill Boucher - China (The Atomic Era).ogg', url: track3 },
  { id: 'shanghai', name: 'Shanghai.mp3', url: track4 },
  { id: 'waltz-no-2', name: 'Waltz No.2.mp3', url: track5 },
  { id: 'wild-china', name: 'WildChinaTheme.mp3', url: track6 },
  { id: 'beautiful-things', name: '边程&房东的猫 - 美好事物-再遇少年.ogg', url: track7 },
  { id: 'hard-to-part', name: '大乔小乔 - 相见难别亦难.ogg', url: track8 },
  { id: 'dance', name: '你要跳舞吗-新裤子.mp3', url: track9 },
  { id: 'life', name: '生命-声音玩具.mp3', url: track10 },
  { id: 'happy-new-year', name: '与非门 - Happy New Year.ogg', url: track11 },
]

const bundledById = new Map(bundledMusicList.map(track => [track.id, track]))
const bundledByName = new Map(bundledMusicList.map(track => [track.name, track]))

function isLocalBundledAssetPath(url: string): boolean {
  return /^(?:\.?\/)?(?:mp3|m4a|assets|src\/assets\/audio)\//.test(url)
}

// Repair known defaults (legacy external host and stale build-hashed asset URLs);
// uploaded tracks and custom URLs keep their sources.
export function resolveMusicUrl(url: string, track?: Pick<IMusic, 'id' | 'name'>): string {
  if (url === 'Storage') {
    return url
  }
  if (track) {
    const bundled = bundledById.get(track.id) ?? (isLocalBundledAssetPath(url) ? bundledByName.get(track.name) : undefined)
    if (bundled && (bundled.url === url || isLocalBundledAssetPath(url))) {
      return bundled.url
    }
  }
  try {
    const source = new URL(url)
    if (source.origin === 'https://to2026.xyz') {
      const path = decodeURIComponent(source.pathname)
      const matched = bundledMusicList.find(item => path === `/resource/audio/${item.name}`)
      if (matched)
        return matched.url
    }
  }
  catch { /* Relative asset paths and the Storage marker are already valid. */ }
  return url
}

export function isBundledMusic(url: string, track?: Pick<IMusic, 'id' | 'name'>): boolean {
  return bundledMusicList.some(item => item.url === resolveMusicUrl(url, track))
}
