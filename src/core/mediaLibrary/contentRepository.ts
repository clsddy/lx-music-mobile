import type { ManualLibrary } from './manualLibrary'
import type { OnlineCache } from './onlineCache'
import { getCanonicalIdentity, getCanonicalKeyFromIdentity } from './identity'
import {
  getCanonicalTransferCoordinator,
  type CanonicalTransferCoordinator,
  type CanonicalTransferLease,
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

  private async resolveAvailableMedia(
    identity: ReturnType<typeof getCanonicalIdentity>,
    quality: LX.Quality,
  ): Promise<ResolvedMedia | null> {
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

  async resolveOnline(musicInfo: LX.Music.MusicInfoOnline, quality: LX.Quality): Promise<ResolvedMedia | null> {
    const identity = getCanonicalIdentity(musicInfo, quality)
    const key = getCanonicalKeyFromIdentity(identity)
    while (true) {
      const available = await this.resolveAvailableMedia(identity, quality)
      if (available) return available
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
    let replacementToken = replacingLease?.remoteKey === key ? replacingLease.remoteToken : undefined
    while (true) {
      if (replacementToken != null) {
        const available = await this.resolveAvailableMedia(identity, quality)
        if (available) return { type: 'resolved', media: available }
        const replacement = this.transfers.handoffRemote(key, replacementToken)
        if (replacement) {
          return this.createRemotePlayback(key, remoteUrl, replacement, true)
        }
        replacementToken = undefined
        continue
      }
      const claim = this.transfers.tryAcquireRemote(key)
      if (!claim) {
        await this.transfers.waitForChange(key)
        continue
      }
      try {
        const available = await this.resolveAvailableMedia(identity, quality)
        if (available) {
          claim.release()
          return { type: 'resolved', media: available }
        }
        return this.createRemotePlayback(key, remoteUrl, claim, false)
      } catch (error) {
        claim.release()
        throw error
      }
    }
  }

  private createRemotePlayback(
    key: string,
    remoteUrl: string,
    claim: CanonicalTransferLease,
    canRollback: boolean,
  ): PlaybackResolution {
    const lease: MediaLease = {
      filePath: remoteUrl,
      remoteKey: key,
      remoteToken: claim.token,
      release: claim.release,
    }
    if (canRollback) {
      lease.rollback = () => {
        const restored = this.transfers.rollbackRemote(key, claim.token)
        if (!restored) return null
        return {
          filePath: remoteUrl,
          remoteKey: key,
          remoteToken: restored.token,
          release: restored.release,
        }
      }
    }
    return { type: 'remote', lease }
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
