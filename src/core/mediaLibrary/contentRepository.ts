import type { ManualLibrary } from './manualLibrary'
import type { OnlineCache } from './onlineCache'
import { getCanonicalIdentity, getCanonicalKeyFromIdentity } from './identity'
import type { MediaLease, NativeFlacCacheConfig, ResolvedMedia } from './types'

export interface CacheWriteSession {
  config: NativeFlacCacheConfig
  commit: (size: number) => Promise<boolean>
  abort: () => Promise<void>
}

export class ContentRepository {
  readonly manual: ManualLibrary
  readonly cache: OnlineCache
  private readonly manualTransfers = new Map<string, Set<Promise<void>>>()

  constructor(manual: ManualLibrary, cache: OnlineCache) {
    this.manual = manual
    this.cache = cache
  }

  async initialize() {
    await Promise.all([this.manual.initialize(), this.cache.initialize()])
  }

  async resolveOnline(musicInfo: LX.Music.MusicInfoOnline, quality: LX.Quality): Promise<ResolvedMedia | null> {
    const identity = getCanonicalIdentity(musicInfo, quality)
    const key = getCanonicalKeyFromIdentity(identity)
    while (true) {
      const manual = await this.manual.resolveByIdentity(identity)
      if (manual) return manual
      const cached = await this.cache.acquire(identity)
      if (cached) {
        return {
          filePath: cached.filePath,
          quality,
          origin: 'online-cache',
          key: cached.key,
          cacheKey: cached.key,
          release: cached.release,
        }
      }
      const pendingManual = this.manualTransfers.get(key)
      const pendingCache = this.cache.hasReservation(key)
      if (!pendingManual?.size && !pendingCache) return null
      await Promise.all([
        this.waitForManualTransfers(key),
        this.cache.waitForReservation(key),
      ])
    }
  }

  registerManualTransfer(key: string, transfer: Promise<unknown>) {
    const settled = transfer.then(() => undefined, () => undefined)
    let transfers = this.manualTransfers.get(key)
    if (!transfers) {
      transfers = new Set()
      this.manualTransfers.set(key, transfers)
    }
    transfers.add(settled)
    void settled.finally(() => {
      const current = this.manualTransfers.get(key)
      if (!current) return
      current.delete(settled)
      if (!current.size) this.manualTransfers.delete(key)
    })
  }

  private async waitForManualTransfers(key: string) {
    while (true) {
      const pending = this.manualTransfers.get(key)
      if (!pending?.size) return
      await Promise.all([...pending])
    }
  }

  async waitForOnlineWrite(key: string) {
    await this.cache.waitForReservation(key)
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
    await this.initialize()
    const identity = getCanonicalIdentity(musicInfo, quality)
    const key = getCanonicalKeyFromIdentity(identity)
    await this.waitForManualTransfers(key)
    if (this.manual.getEntryById(`manual:${key}`)) return null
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
