import type { ManualLibrary } from './manualLibrary'
import type { OnlineCache } from './onlineCache'
import { getCanonicalIdentity, getCanonicalKeyFromIdentity } from './identity'
import {
  getCanonicalTransferCoordinator,
  type CanonicalTransferCoordinator,
} from './transferCoordinator'
import type { MediaLease, NativeFlacCacheConfig, ResolvedMedia } from './types'

export interface CacheWriteSession {
  config: NativeFlacCacheConfig
  commit: (size: number) => Promise<boolean>
  abort: () => Promise<void>
}

export type PlaybackResolution =
  | { type: 'resolved', media: ResolvedMedia }
  | { type: 'remote', lease: MediaLease }

export class ContentRepository {
  readonly manual: ManualLibrary
  readonly cache: OnlineCache
  private readonly transfers: CanonicalTransferCoordinator

  constructor(
    manual: ManualLibrary,
    cache: OnlineCache,
    transfers: CanonicalTransferCoordinator = getCanonicalTransferCoordinator(),
  ) {
    this.manual = manual
    this.cache = cache
    this.transfers = transfers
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
      const pendingManual = this.transfers.hasManualPending(key)
      const pendingCache = this.cache.hasReservation(key)
      if (!pendingManual && !pendingCache) return null
      await Promise.all([
        pendingManual ? this.transfers.waitForManualIdle(key) : Promise.resolve(),
        pendingCache ? this.cache.waitForReservation(key) : Promise.resolve(),
      ])
    }
  }

  async resolvePlayback(
    musicInfo: LX.Music.MusicInfoOnline,
    quality: LX.Quality,
    remoteUrl: string,
    replacingLease?: MediaLease,
  ): Promise<PlaybackResolution> {
    await this.initialize()
    const identity = getCanonicalIdentity(musicInfo, quality)
    const key = getCanonicalKeyFromIdentity(identity)
    while (true) {
      let claim = this.transfers.tryAcquireRemote(key)
      if (!claim && replacingLease?.remoteKey === key && replacingLease.remoteToken != null) {
        claim = this.transfers.handoffRemote(key, replacingLease.remoteToken)
      }
      if (!claim) {
        await this.transfers.waitForChange(key)
        continue
      }
      try {
        const manual = await this.manual.resolveByIdentity(identity)
        if (manual) {
          claim.release()
          return { type: 'resolved', media: manual }
        }
        const cached = await this.cache.acquire(identity)
        if (cached) {
          claim.release()
          return {
            type: 'resolved',
            media: {
              filePath: cached.filePath,
              quality,
              origin: 'online-cache',
              key: cached.key,
              cacheKey: cached.key,
              release: cached.release,
            },
          }
        }
        return {
          type: 'remote',
          lease: {
            filePath: remoteUrl,
            remoteKey: key,
            remoteToken: claim.token,
            release: claim.release,
          },
        }
      } catch (error) {
        claim.release()
        throw error
      }
    }
  }

  async waitForOnlineWrite(key: string) {
    await this.cache.waitForReservation(key)
  }

  async resolveLocalPath(filePath: string): Promise<MediaLease | null> {
    return this.manual.resolveByPath(filePath)
  }

  async resolveManualEntry(entryId: string): Promise<ResolvedMedia | null> {
    return this.manual.acquireEntryLease(entryId)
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
    if (this.transfers.hasActiveManual(key)) return null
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
