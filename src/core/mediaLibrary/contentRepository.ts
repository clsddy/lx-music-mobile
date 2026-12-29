import type { ManualLibrary } from './manualLibrary'
import type { OnlineCache } from './onlineCache'
import { getCanonicalIdentity } from './identity'
import type { MediaLease, NativeFlacCacheConfig, ResolvedMedia } from './types'

export interface CacheWriteSession {
  config: NativeFlacCacheConfig
  commit: (size: number) => Promise<boolean>
  abort: () => Promise<void>
}

export class ContentRepository {
  readonly manual: ManualLibrary
  readonly cache: OnlineCache

  constructor(manual: ManualLibrary, cache: OnlineCache) {
    this.manual = manual
    this.cache = cache
  }

  async initialize() {
    await Promise.all([this.manual.initialize(), this.cache.initialize()])
  }

  async resolveOnline(musicInfo: LX.Music.MusicInfoOnline, quality: LX.Quality): Promise<ResolvedMedia | null> {
    const identity = getCanonicalIdentity(musicInfo, quality)
    const manual = await this.manual.resolveByIdentity(identity)
    if (manual) return manual
    const cached = await this.cache.acquire(identity)
    if (!cached) return null
    return {
      filePath: cached.filePath,
      quality,
      origin: 'online-cache',
      key: cached.key,
      cacheKey: cached.key,
      release: cached.release,
    }
  }

  async resolveLocalPath(filePath: string): Promise<MediaLease | null> {
    return this.manual.resolveByPath(filePath)
  }

  async reserveNativeFlacCache({
    musicInfo,
    quality,
    extension,
    expectedSize,
  }: {
    musicInfo: LX.Music.MusicInfoOnline
    quality: LX.Quality
    extension?: string
    expectedSize?: number | null
  }): Promise<CacheWriteSession | null> {
    const identity = getCanonicalIdentity(musicInfo, quality)
    const key = `${identity.source}:${identity.musicId}:${identity.quality}`
    if (this.cache.hasEntry(identity) || this.cache.hasReservation(key)) return null
    const config = await this.cache.reserveWrite({
      identity,
      extension: extension ?? 'flac',
      expectedSize,
    })
    if (!config) return null
    let finished = false
    return {
      config,
      commit: async(size: number) => {
        if (finished) return false
        finished = true
        return !!(await this.cache.commitWrite(config.key, size))
      },
      abort: async() => {
        if (finished) return
        finished = true
        await this.cache.abortWrite(config.key)
      },
    }
  }

  async clearOnlineCache() {
    await this.cache.clear()
  }
}
