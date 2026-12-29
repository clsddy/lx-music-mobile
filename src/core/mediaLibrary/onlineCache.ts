import { emitMediaLibraryEvent } from './events'
import { getCacheRelativePath, getCanonicalKeyFromIdentity, isSafeRelativePath, normalizeExtension, parseCanonicalIdentity } from './identity'
import type { JsonDocumentStore, MediaFileStat, MediaFileSystem } from './ports'
import type {
  CanonicalIdentity,
  MediaLease,
  NativeFlacCacheConfig,
  OnlineCacheEntry,
  OnlineCacheManifest,
  OnlineCacheUsage,
} from './types'

const STORAGE_NAME = 'online-cache-v1.json'
const MIN_UNKNOWN_RESERVATION = 256 * 1024 * 1024
const MIN_FREE_SPACE_BYTES = 128 * 1024 * 1024
const LOW_SPACE_THRESHOLD = MIN_FREE_SPACE_BYTES + MIN_UNKNOWN_RESERVATION

interface OnlineCacheOptions {
  fs: MediaFileSystem
  localStore: JsonDocumentStore
  getLimitBytes: () => number
  now?: () => number
}

interface CacheReservation {
  identity: CanonicalIdentity
  key: string
  extension: string
  relativePath: string
  finalPath: string
  partPath: string
  maxBytes: number
  reservedBytes: number
}

const sanitizeEntry = (value: unknown): OnlineCacheEntry | null => {
  if (!value || typeof value !== 'object') return null
  const entry = value as Partial<OnlineCacheEntry>
  if (typeof entry.key !== 'string' || !entry.key) return null
  const identity = parseCanonicalIdentity(entry.identity)
  if (!identity || getCanonicalKeyFromIdentity(identity) !== entry.key) return null
  if (typeof entry.relativePath !== 'string' || !isSafeRelativePath(entry.relativePath)) return null
  if (typeof entry.size !== 'number' || !Number.isFinite(entry.size) || entry.size <= 0) return null
  if (typeof entry.ext !== 'string') return null
  return {
    key: entry.key,
    identity,
    relativePath: entry.relativePath,
    ext: normalizeExtension(entry.ext),
    size: entry.size,
    completedAt: typeof entry.completedAt === 'number' ? entry.completedAt : 0,
    lastAccessedAt: typeof entry.lastAccessedAt === 'number' ? entry.lastAccessedAt : 0,
    version: 1,
  }
}

export class OnlineCache {
  private readonly fs: MediaFileSystem
  private readonly localStore: JsonDocumentStore
  private readonly getLimitBytes: () => number
  private readonly now: () => number
  private readonly entries = new Map<string, OnlineCacheEntry>()
  private readonly reservations = new Map<string, CacheReservation>()
  private readonly settlingReservations = new Set<string>()
  private readonly reservationWaiters = new Map<string, Set<() => void>>()
  private readonly activeLeases = new Map<string, number>()
  private initialized = false
  private initPromise: Promise<void> | null = null
  private reservationQueue: Promise<unknown> = Promise.resolve()

  constructor(options: OnlineCacheOptions) {
    this.fs = options.fs
    this.localStore = options.localStore
    this.getLimitBytes = options.getLimitBytes
    this.now = options.now ?? (() => Date.now())
  }

  private async getRoot() {
    return (await this.fs.getOnlineCacheRoot()).replace(/\/+$/, '')
  }

  async initialize(): Promise<void> {
    if (this.initialized) return
    if (this.initPromise) return this.initPromise
    this.initPromise = this.initializeInternal().finally(() => {
      this.initPromise = null
    })
    return this.initPromise
  }

  private async initializeInternal() {
    this.entries.clear()
    this.reservations.clear()
    this.settlingReservations.clear()
    const stored = await this.localStore.read<OnlineCacheManifest>(STORAGE_NAME)
    if (stored?.schemaVersion === 1 && Array.isArray(stored.entries)) {
      for (const raw of stored.entries) {
        const entry = sanitizeEntry(raw)
        if (entry) this.entries.set(entry.key, entry)
      }
    }
    await this.reconcile()
    this.initialized = true
  }

  private async listFilesRecursive(directory: string): Promise<MediaFileStat[]> {
    if (!await this.fs.exists(directory)) return []
    const result: MediaFileStat[] = []
    const queue = [directory]
    while (queue.length) {
      const current = queue.shift()!
      const items = await this.fs.readDir(current).catch(() => [])
      for (const item of items) {
        if (item.isDirectory) queue.push(item.path)
        else if (item.isFile) result.push(item)
      }
    }
    return result
  }

  private async reconcile() {
    const root = await this.getRoot()
    const files = await this.listFilesRecursive(root)
    const fileByRelativePath = new Map<string, MediaFileStat>()
    for (const file of files) {
      const relativePath = file.path.replace(`${root}/`, '')
      if (file.name.endsWith('.part')) {
        await this.fs.unlink(file.path).catch(() => {})
        continue
      }
      fileByRelativePath.set(relativePath, file)
    }

    let changed = false
    for (const [key, entry] of this.entries) {
      const file = fileByRelativePath.get(entry.relativePath)
      if (!file || file.size !== entry.size) {
        this.entries.delete(key)
        if (file) await this.fs.unlink(file.path).catch(() => {})
        changed = true
        continue
      }
      fileByRelativePath.delete(entry.relativePath)
    }
    for (const file of fileByRelativePath.values()) {
      await this.fs.unlink(file.path).catch(() => {})
      changed = true
    }
    if (changed) await this.persist()
    await this.enforceLimitInternal()
  }

  private async persist() {
    const manifest: OnlineCacheManifest = {
      schemaVersion: 1,
      updatedAt: this.now(),
      entries: [...this.entries.values()].sort((a, b) => a.lastAccessedAt - b.lastAccessedAt),
    }
    await this.localStore.write(STORAGE_NAME, manifest)
  }

  private async enqueueReservation<T>(operation: () => Promise<T>): Promise<T> {
    const run = this.reservationQueue.then(operation, operation)
    this.reservationQueue = run.then(() => undefined, () => undefined)
    return await run
  }

  private usedBytes() {
    let total = 0
    for (const entry of this.entries.values()) total += entry.size
    return total
  }

  private reservedBytes() {
    let total = 0
    for (const reservation of this.reservations.values()) total += reservation.reservedBytes
    return total
  }

  private isProtected(key: string) {
    return (this.activeLeases.get(key) ?? 0) > 0 || this.reservations.has(key) || this.settlingReservations.has(key)
  }

  private notifyReservationWaiters(key: string) {
    const waiters = this.reservationWaiters.get(key)
    if (!waiters) return
    this.reservationWaiters.delete(key)
    for (const resolve of waiters) resolve()
  }

  async waitForReservation(key: string): Promise<void> {
    if (!this.reservations.has(key) && !this.settlingReservations.has(key)) return
    await new Promise<void>((resolve) => {
      let waiters = this.reservationWaiters.get(key)
      if (!waiters) {
        waiters = new Set()
        this.reservationWaiters.set(key, waiters)
      }
      waiters.add(resolve)
    })
  }

  private async removeEntryFile(entry: OnlineCacheEntry) {
    const root = await this.getRoot()
    await this.fs.unlink(`${root}/${entry.relativePath}`).catch(() => {})
  }

  private async evictToFit(requiredBytes: number, excludeKey?: string) {
    const limit = this.getLimitBytes()
    if (limit <= 0) return false
    let total = this.usedBytes() + this.reservedBytes()
    if (total + requiredBytes <= limit) return true
    const candidates = [...this.entries.values()]
      .filter(entry => !this.isProtected(entry.key) && entry.key !== excludeKey)
      .sort((a, b) => a.lastAccessedAt - b.lastAccessedAt)
    let removed = false
    for (const entry of candidates) {
      await this.removeEntryFile(entry)
      this.entries.delete(entry.key)
      total -= entry.size
      removed = true
      if (total + requiredBytes <= limit) break
    }
    if (removed) {
      await this.persist()
      emitMediaLibraryEvent({ type: 'cache-changed' })
    }
    return total + requiredBytes <= limit
  }

  async enforceLimit() {
    await this.initialize()
    await this.enqueueReservation(async() => {
      await this.enforceLimitInternal()
    })
  }

  private async enforceLimitInternal() {
    const limit = this.getLimitBytes()
    if (limit <= 0) {
      if (this.entries.size || this.reservations.size) {
        for (const entry of [...this.entries.values()]) {
          if (this.isProtected(entry.key)) continue
          await this.removeEntryFile(entry)
          this.entries.delete(entry.key)
        }
        await this.persist()
      }
      return
    }
    let total = this.usedBytes() + this.reservedBytes()
    if (total <= limit) return
    const candidates = [...this.entries.values()]
      .filter(entry => !this.isProtected(entry.key))
      .sort((a, b) => a.lastAccessedAt - b.lastAccessedAt)
    let changed = false
    for (const entry of candidates) {
      if (total <= limit) break
      await this.removeEntryFile(entry)
      this.entries.delete(entry.key)
      total -= entry.size
      changed = true
    }
    if (changed) {
      await this.persist()
      emitMediaLibraryEvent({ type: 'cache-changed' })
    }
  }

  async reserveWrite({
    identity,
    extension,
    expectedSize,
  }: {
    identity: CanonicalIdentity
    extension: string
    expectedSize?: number | null
  }): Promise<NativeFlacCacheConfig | null> {
    await this.initialize()
    return this.enqueueReservation(async() => await this.reserveWriteInternal({
      identity,
      extension,
      expectedSize,
    }))
  }

  private async reserveWriteInternal({
    identity,
    extension,
    expectedSize,
  }: {
    identity: CanonicalIdentity
    extension: string
    expectedSize?: number | null
  }): Promise<NativeFlacCacheConfig | null> {
    const limit = this.getLimitBytes()
    if (limit <= 0) return null
    const key = getCanonicalKeyFromIdentity(identity)
    if (this.entries.has(key) || this.reservations.has(key) || this.settlingReservations.has(key)) return null
    const ext = normalizeExtension(extension)
    const relativePath = getCacheRelativePath(key, ext)
    const root = await this.getRoot()
    const finalPath = `${root}/${relativePath}`
    const partPath = `${finalPath}.part`
    const availableBytes = await this.fs.getAvailableBytes(root).catch(() => null)
    const expectedReserve = expectedSize != null && expectedSize > 0 ? expectedSize : MIN_UNKNOWN_RESERVATION
    if (availableBytes !== null && availableBytes < expectedReserve + MIN_FREE_SPACE_BYTES) {
      emitMediaLibraryEvent({ type: 'cache-changed' })
      return null
    }

    let maxBytes: number
    if (expectedSize != null && Number.isSafeInteger(expectedSize) && expectedSize > 0) {
      if (expectedSize > limit) return null
      if (!await this.evictToFit(expectedSize, key)) return null
      maxBytes = expectedSize
    } else {
      const free = limit - this.usedBytes() - this.reservedBytes()
      const desiredFree = Math.min(limit, MIN_UNKNOWN_RESERVATION)
      if (free < desiredFree) await this.evictToFit(Math.max(desiredFree, 0), key)
      maxBytes = limit - this.usedBytes() - this.reservedBytes()
      if (maxBytes <= 0) return null
      if (availableBytes !== null) {
        maxBytes = Math.max(0, Math.min(maxBytes, availableBytes - MIN_FREE_SPACE_BYTES))
        if (maxBytes <= 0) return null
      }
    }

    await this.fs.mkdirp(finalPath.substring(0, finalPath.lastIndexOf('/')))
    const knownSize = expectedSize != null && Number.isSafeInteger(expectedSize) && expectedSize > 0
      ? expectedSize
      : null
    while (true) {
      const currentLimit = this.getLimitBytes()
      if (currentLimit <= 0) return null
      if (knownSize != null) {
        if (knownSize > currentLimit) return null
        maxBytes = knownSize
      } else {
        let allowed = Math.min(maxBytes, currentLimit - this.usedBytes() - this.reservedBytes())
        if (availableBytes !== null) allowed = Math.min(allowed, availableBytes - MIN_FREE_SPACE_BYTES)
        maxBytes = Math.max(0, allowed)
        if (maxBytes <= 0) return null
      }
      const reservedBytes = knownSize ?? maxBytes
      if (this.usedBytes() + this.reservedBytes() + reservedBytes <= currentLimit) break
      if (!await this.evictToFit(reservedBytes, key)) return null
    }
    const reservation: CacheReservation = {
      identity,
      key,
      extension: ext,
      relativePath,
      finalPath,
      partPath,
      maxBytes,
      reservedBytes: knownSize ?? maxBytes,
    }
    this.reservations.set(key, reservation)
    return {
      transferId: `${this.now()}-${Math.random().toString(36).slice(2)}`,
      key,
      partPath,
      finalPath,
      maxBytes,
      extension: ext,
    }
  }

  async commitWrite(key: string, size: number): Promise<OnlineCacheEntry | null> {
    await this.initialize()
    return this.enqueueReservation(async() => await this.commitWriteInternal(key, size))
  }

  private async commitWriteInternal(key: string, size: number): Promise<OnlineCacheEntry | null> {
    const reservation = this.reservations.get(key)
    if (!reservation) return null
    this.reservations.delete(key)
    this.settlingReservations.add(key)
    try {
      const stat = await this.fs.stat(reservation.finalPath)
      if (!stat.isFile || stat.size <= 0 || stat.size > reservation.maxBytes || stat.size !== size) {
        await this.fs.unlink(reservation.finalPath).catch(() => {})
        await this.persist()
        return null
      }
      const limit = this.getLimitBytes()
      const projected = this.usedBytes() + stat.size
      if (limit <= 0 || projected > limit) {
        const fits = await this.evictToFit(stat.size, key)
        if (!fits) {
          await this.fs.unlink(reservation.finalPath).catch(() => {})
          await this.persist()
          return null
        }
      }
      const now = this.now()
      const entry: OnlineCacheEntry = {
        key,
        identity: reservation.identity,
        relativePath: reservation.relativePath,
        ext: reservation.extension,
        size: stat.size,
        completedAt: now,
        lastAccessedAt: now,
        version: 1,
      }
      this.entries.set(key, entry)
      await this.persist()
      emitMediaLibraryEvent({ type: 'cache-changed' })
      return entry
    } catch {
      await this.fs.unlink(reservation.partPath).catch(() => {})
      await this.fs.unlink(reservation.finalPath).catch(() => {})
      await this.persist()
      return null
    } finally {
      this.settlingReservations.delete(key)
      this.notifyReservationWaiters(key)
    }
  }

  async abortWrite(key: string): Promise<void> {
    await this.initialize()
    await this.enqueueReservation(async() => {
      await this.abortWriteInternal(key)
    })
  }

  private async abortWriteInternal(key: string): Promise<void> {
    const reservation = this.reservations.get(key)
    if (!reservation) return
    this.reservations.delete(key)
    try {
      await this.fs.unlink(reservation.partPath).catch(() => {})
      await this.fs.unlink(reservation.finalPath).catch(() => {})
      await this.persist()
    } finally {
      this.notifyReservationWaiters(key)
    }
  }

  hasReservation(key: string) {
    return this.reservations.has(key) || this.settlingReservations.has(key)
  }

  hasEntry(identity: CanonicalIdentity) {
    return this.entries.has(getCanonicalKeyFromIdentity(identity))
  }

  async acquire(identity: CanonicalIdentity): Promise<(MediaLease & { key: string, size: number, ext: string }) | null> {
    await this.initialize()
    const key = getCanonicalKeyFromIdentity(identity)
    const entry = this.entries.get(key)
    if (!entry) return null
    const root = await this.getRoot()
    const filePath = `${root}/${entry.relativePath}`
    const stat = await this.fs.stat(filePath).catch(() => null)
    if (!stat?.isFile || stat.size !== entry.size) {
      this.entries.delete(key)
      await this.fs.unlink(filePath).catch(() => {})
      await this.persist()
      emitMediaLibraryEvent({ type: 'cache-changed' })
      return null
    }
    this.activeLeases.set(key, (this.activeLeases.get(key) ?? 0) + 1)
    entry.lastAccessedAt = this.now()
    let released = false
    return {
      filePath,
      key,
      size: entry.size,
      ext: entry.ext,
      release: () => {
        if (released) return
        released = true
        const count = (this.activeLeases.get(key) ?? 1) - 1
        if (count <= 0) this.activeLeases.delete(key)
        else this.activeLeases.set(key, count)
        if (count <= 0) void this.enforceLimit().catch(() => {})
        entry.lastAccessedAt = this.now()
        void this.persist().catch(() => {})
      },
    }
  }

  async remove(key: string): Promise<boolean> {
    await this.initialize()
    const entry = this.entries.get(key)
    if (!entry) return false
    if (this.isProtected(key)) return false
    await this.removeEntryFile(entry)
    this.entries.delete(key)
    await this.persist()
    emitMediaLibraryEvent({ type: 'cache-changed' })
    return true
  }

  async clear(): Promise<void> {
    await this.initialize()
    let changed = false
    for (const [key, entry] of [...this.entries]) {
      if (this.isProtected(key)) continue
      await this.removeEntryFile(entry)
      this.entries.delete(key)
      changed = true
    }
    const root = await this.getRoot()
    const activeParts = new Set([...this.reservations.values()].map(item => item.partPath))
    for (const file of await this.listFilesRecursive(root)) {
      if (activeParts.has(file.path)) continue
      if (!file.name.endsWith('.part')) continue
      await this.fs.unlink(file.path).catch(() => {})
      changed = true
    }
    if (changed) {
      await this.persist()
      emitMediaLibraryEvent({ type: 'cache-changed' })
    }
  }

  async getUsage(): Promise<OnlineCacheUsage> {
    await this.initialize()
    const availableBytes = await this.fs.getAvailableBytes(await this.getRoot()).catch(() => null)
    return {
      usedBytes: this.usedBytes(),
      reservedBytes: this.reservedBytes(),
      limitBytes: Math.max(0, this.getLimitBytes()),
      entryCount: this.entries.size,
      availableBytes,
      lowSpace: availableBytes !== null && availableBytes < LOW_SPACE_THRESHOLD,
    }
  }
}
