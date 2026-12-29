import { extname } from '@/utils/fs'
import { validateAudioPrefix } from './audioValidation'
import {
  encodeMediaSidecarMetadata,
  getCanonicalKeyFromIdentity,
  getStableSidecarToken,
  isAudioFileName,
  isSafeRelativePath,
  legacyLyricSidecarName,
  legacyMetadataSidecarName,
  normalizeExtension,
  parseCanonicalIdentity,
  parseMediaSidecarMetadata,
} from './identity'
import { emitMediaLibraryEvent } from './events'
import type {
  JsonDocumentStore,
  ExternalFolderBackend,
  ExternalRootAccess,
  MediaFileStat,
  MediaFileSystem,
} from './ports'
import type {
  CanonicalIdentity,
  DownloadMetadataInput,
  DownloadStaging,
  ExternalRootStatus,
  ManualEntryStatus,
  ManualLibraryEntry,
  ManualLibraryUsage,
  MediaSidecarMetadata,
  ResolvedMedia,
  ScanProgress,
  SidecarGroup,
  StoredManualIndex,
} from './types'

const STORAGE_NAME = 'manual-library-v1.json'
const EXTERNAL_MANIFEST_PATH = '.lxmusic/manifest-v1.json'
const STAGING_DIRECTORY = '.lxmusic/staging'
const SCAN_PAGE_SIZE = 100

interface ManualLibraryOptions {
  fs: MediaFileSystem
  localStore: JsonDocumentStore
  external: ExternalFolderBackend | null
  getSavePath?: () => string
  keepSandboxCopy?: () => boolean
  now?: () => number
}

const emptyExternalStatus = (): ExternalRootStatus => ({
  configured: false,
  available: false,
  stale: false,
  displayName: '',
  pathHint: '',
  rootId: '',
})

const normalizePath = (path: string) => path.replace(/\\/g, '/').replace(/\/+/g, '/').replace(/\/$/, '')
const joinPath = (root: string, relative: string) => `${normalizePath(root)}/${relative.replace(/^\/+/, '')}`
const safeFileName = (name: string) => name.split(/\/|\\/).at(-1) ?? name
const baseNameOf = (name: string) => {
  const index = name.lastIndexOf('.')
  return index > 0 ? name.substring(0, index) : name
}
const createEntryId = (identity: CanonicalIdentity | null, layer: ManualLibraryEntry['layer'], relativePath: string) => {
  return identity ? `manual:${getCanonicalKeyFromIdentity(identity)}` : `legacy:${layer}:${relativePath}`
}
const sanitizeStoredEntry = (value: unknown): ManualLibraryEntry | null => {
  if (!value || typeof value !== 'object') return null
  const entry = value as Partial<ManualLibraryEntry>
  if (typeof entry.id !== 'string' || typeof entry.relativePath !== 'string' || !isSafeRelativePath(entry.relativePath)) return null
  if (typeof entry.name !== 'string' || typeof entry.ext !== 'string') return null
  if (entry.layer !== 'external' && entry.layer !== 'sandbox') return null
  if (entry.status !== 'complete' && entry.status !== 'fallback-pending-publish' && entry.status !== 'invalid') return null
  const identity = parseCanonicalIdentity(entry.identity)
  const sandboxCopyPath = typeof entry.sandboxCopyPath === 'string' && isSafeRelativePath(entry.sandboxCopyPath)
    ? entry.sandboxCopyPath
    : undefined
  const sidecars: SidecarGroup = {
    metadata: typeof entry.sidecars?.metadata === 'string' && isSafeRelativePath(entry.sidecars.metadata) ? entry.sidecars.metadata : undefined,
    lyric: typeof entry.sidecars?.lyric === 'string' && isSafeRelativePath(entry.sidecars.lyric) ? entry.sidecars.lyric : undefined,
    covers: Array.isArray(entry.sidecars?.covers)
      ? entry.sidecars.covers.filter((item): item is string => typeof item === 'string' && isSafeRelativePath(item))
      : undefined,
  }
  return {
    id: entry.id,
    identity,
    key: identity ? getCanonicalKeyFromIdentity(identity) : null,
    layer: entry.layer,
    availability: entry.availability === 'available' ? 'available' : 'unavailable',
    relativePath: entry.relativePath,
    ...(sandboxCopyPath ? { sandboxCopyPath } : {}),
    name: entry.name,
    singer: typeof entry.singer === 'string' ? entry.singer : '',
    albumName: typeof entry.albumName === 'string' ? entry.albumName : '',
    ext: normalizeExtension(entry.ext),
    size: typeof entry.size === 'number' && entry.size > 0 ? entry.size : 0,
    mtime: typeof entry.mtime === 'number' ? entry.mtime : 0,
    requestedQuality: typeof entry.requestedQuality === 'string' ? entry.requestedQuality as LX.Quality : null,
    actualQuality: typeof entry.actualQuality === 'string' ? entry.actualQuality as LX.Quality : null,
    createdAt: typeof entry.createdAt === 'number' ? entry.createdAt : 0,
    completedAt: typeof entry.completedAt === 'number' ? entry.completedAt : 0,
    lastAccessedAt: typeof entry.lastAccessedAt === 'number' ? entry.lastAccessedAt : 0,
    sidecars,
    status: entry.status,
    legacy: entry.legacy === true || identity == null,
  }
}

export class ManualLibrary {
  private readonly fs: MediaFileSystem
  private readonly localStore: JsonDocumentStore
  private readonly external: ExternalFolderBackend | null
  private readonly getSavePath: () => string
  private readonly keepSandboxCopy: () => boolean
  private readonly now: () => number
  private entries = new Map<string, ManualLibraryEntry>()
  private externalStatus: ExternalRootStatus = emptyExternalStatus()
  private initialized = false
  private initPromise: Promise<void> | null = null
  private scanProgress: ScanProgress = { phase: 'complete', scanned: 0, matched: 0, skipped: 0, done: true }
  private readonly reservedFileNames = new Set<string>()
  private readonly activeLeases = new Map<string, number>()
  private refreshPromise: Promise<void> | null = null

  constructor(options: ManualLibraryOptions) {
    this.fs = options.fs
    this.localStore = options.localStore
    this.external = options.external
    this.getSavePath = options.getSavePath ?? (() => '')
    this.keepSandboxCopy = options.keepSandboxCopy ?? (() => false)
    this.now = options.now ?? (() => Date.now())
  }

  private async getSandboxRoot(savePath?: string) {
    return normalizePath(await this.fs.getSandboxLibraryRoot(savePath ?? this.getSavePath()))
  }

  private async getStagingRoot() {
    return `${await this.getSandboxRoot()}/${STAGING_DIRECTORY}`
  }

  private updateScanProgress(progress: ScanProgress) {
    this.scanProgress = progress
    emitMediaLibraryEvent({ type: 'scan-progress', progress })
  }

  getScanProgress() {
    return { ...this.scanProgress }
  }

  getExternalStatus() {
    return { ...this.externalStatus }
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
    const stored = await this.localStore.read<StoredManualIndex>(STORAGE_NAME)
    if (stored?.schemaVersion === 1 && Array.isArray(stored.entries)) {
      for (const raw of stored.entries) {
        const entry = sanitizeStoredEntry(raw)
        if (entry) this.entries.set(entry.id, entry)
      }
    }

    await this.cleanupStaging().catch(() => {})
    await this.scanSandboxIntoEntries().catch(() => {})

    if (this.external) {
      this.externalStatus = await this.external.getStatus().catch(() => emptyExternalStatus())
      if (this.externalStatus.configured && this.externalStatus.available) {
        await this.refreshExternal(false, false).catch(() => {})
      } else {
        this.markExternalUnavailable()
      }
    } else {
      this.externalStatus = emptyExternalStatus()
      this.markExternalUnavailable()
    }

    await this.persistLocal()
    this.initialized = true
    emitMediaLibraryEvent({ type: 'library-changed' })
  }

  private markExternalUnavailable() {
    for (const [id, entry] of this.entries) {
      if (entry.layer !== 'external') continue
      this.entries.set(id, { ...entry, availability: 'unavailable' })
    }
  }

  private async cleanupStaging() {
    const root = await this.getStagingRoot()
    if (!await this.fs.exists(root)) return
    const items = await this.fs.readDir(root).catch(() => [])
    for (const item of items) {
      await this.removePath(item.path).catch(() => {})
    }
  }

  private async removePath(path: string) {
    if (await this.fs.exists(path)) await this.fs.unlink(path)
  }

  private async scanSandboxIntoEntries() {
    const root = await this.getSandboxRoot()
    const storedEntries = new Map(this.entries)
    this.entries = new Map([...this.entries].filter(([, entry]) => entry.layer === 'external'))
    if (!await this.fs.exists(root)) return
    const files = (await this.fs.readDir(root)).filter(item => item.isFile)
    const nameSet = new Set(files.map(file => file.name))
    const audioFiles = files.filter(file => isAudioFileName(file.name))
    const foundSandboxCopies = new Set<string>()
    for (const file of audioFiles) {
      const metadataName = legacyMetadataSidecarName(file.name)
      const metadataText = nameSet.has(metadataName) ? await this.fs.readText(joinPath(root, metadataName)).catch(() => null) : null
      const sidecar = metadataText ? parseMediaSidecarMetadata(metadataText) : null
      const existing = sidecar?.identity
        ? [...storedEntries.values()].find(entry => entry.key === getCanonicalKeyFromIdentity(sidecar.identity!))
        : undefined
      const clientEntry = this.createEntry({
        file,
        layer: 'sandbox',
        relativePath: file.name,
        metadata: sidecar,
        knownNames: nameSet,
        status: existing?.status === 'fallback-pending-publish' ? 'fallback-pending-publish' : 'complete',
      })
      if (existing?.layer === 'external' && clientEntry.identity) {
        foundSandboxCopies.add(existing.id)
        this.entries.set(existing.id, {
          ...existing,
          sandboxCopyPath: file.name,
          name: clientEntry.name,
          singer: clientEntry.singer,
          albumName: clientEntry.albumName,
        })
      } else if (existing?.layer === 'external' && existing.id !== clientEntry.id) {
        this.entries.set(existing.id, existing)
        this.entries.set(clientEntry.id, clientEntry)
      } else {
        this.entries.set(clientEntry.id, clientEntry)
      }
    }
    for (const [id, entry] of this.entries) {
      if (entry.layer === 'external' && entry.sandboxCopyPath && !foundSandboxCopies.has(id)) {
        const next = { ...entry }
        delete next.sandboxCopyPath
        this.entries.set(id, next)
      }
    }
  }

  private createEntry({
    file,
    layer,
    relativePath,
    metadata,
    knownNames,
    status,
  }: {
    file: MediaFileStat
    layer: ManualLibraryEntry['layer']
    relativePath: string
    metadata: MediaSidecarMetadata | null
    knownNames: Set<string>
    status: ManualEntryStatus
  }): ManualLibraryEntry {
    const identity = metadata?.identity ?? null
    const key = identity ? getCanonicalKeyFromIdentity(identity) : null
    const metadataName = legacyMetadataSidecarName(file.name)
    const lyricName = metadata?.sidecarGroup?.lyric ??
      (knownNames.has(legacyLyricSidecarName(file.name)) ? legacyLyricSidecarName(file.name) : undefined)
    const coverPrefix = `${file.name}.lxcover.`
    const covers = [...knownNames].filter(name => name.startsWith(coverPrefix))
    const coversFromSidecar = metadata?.sidecarGroup?.covers ?? []
    for (const cover of coversFromSidecar) {
      if (!covers.includes(cover)) covers.push(cover)
    }
    const now = this.now()
    const createdAt = metadata?.createdAt ?? file.mtime ?? now
    const completedAt = metadata?.completedAt ?? file.mtime ?? now
    const baseName = baseNameOf(file.name)
    return {
      id: createEntryId(identity, layer, relativePath),
      identity,
      key,
      layer,
      availability: 'available',
      relativePath,
      name: metadata?.name ? metadata.name : baseName,
      singer: metadata?.singer ?? '',
      albumName: metadata?.albumName ?? '',
      ext: normalizeExtension(extname(file.name)),
      size: file.size,
      mtime: file.mtime,
      requestedQuality: metadata?.requestedQuality ?? identity?.quality ?? null,
      actualQuality: metadata?.actualQuality ?? identity?.quality ?? null,
      createdAt,
      completedAt,
      lastAccessedAt: createdAt,
      sidecars: {
        metadata: knownNames.has(metadataName) ? metadataName : undefined,
        lyric: lyricName,
        covers: covers.length ? covers : undefined,
      },
      status,
      legacy: identity == null,
    }
  }

  getEntries(): ManualLibraryEntry[] {
    return [...this.entries.values()]
      .map(entry => ({ ...entry, sidecars: { ...entry.sidecars, covers: entry.sidecars.covers ? [...entry.sidecars.covers] : undefined } }))
      .sort((a, b) => {
        if (a.layer !== b.layer) return a.layer === 'external' ? -1 : 1
        if (a.status !== b.status) return a.status === 'complete' ? -1 : 1
        return b.completedAt - a.completedAt
      })
  }

  getEntryById(id: string) {
    const entry = this.entries.get(id)
    return entry ? { ...entry } : null
  }

  getUsage(): ManualLibraryUsage {
    const usage: ManualLibraryUsage = {
      externalBytes: 0,
      sandboxBytes: 0,
      sandboxCopyBytes: 0,
      fallbackCount: 0,
      externalCount: 0,
      sandboxCount: 0,
    }
    for (const entry of this.entries.values()) {
      if (entry.layer === 'external') {
        usage.externalBytes += entry.size
        usage.externalCount++
        if (entry.sandboxCopyPath) {
          usage.sandboxCopyBytes += entry.size
          usage.sandboxBytes += entry.size
        }
      } else {
        usage.sandboxBytes += entry.size
        usage.sandboxCount++
        if (entry.status === 'fallback-pending-publish') usage.fallbackCount++
      }
    }
    return usage
  }

  private async beginExternalAccess(): Promise<ExternalRootAccess | null> {
    if (!this.external) return null
    try {
      const access = await this.external.beginAccess()
      this.externalStatus = {
        configured: true,
        available: true,
        stale: false,
        displayName: access.displayName,
        pathHint: access.rootPath,
        rootId: access.rootId,
      }
      return access
    } catch {
      this.externalStatus = {
        ...this.externalStatus,
        configured: this.externalStatus.configured,
        available: false,
      }
      return null
    }
  }

  private async writeExternalManifest(access: ExternalRootAccess) {
    const entries = this.getEntries()
      .filter(entry => entry.layer === 'external' && entry.status === 'complete')
      .map(({ sandboxCopyPath: _sandboxCopyPath, availability: _availability, ...entry }) => ({
        ...entry,
        availability: 'available',
      }))
    const manifest = {
      schemaVersion: 1,
      updatedAt: this.now(),
      entries,
    }
    await access.writeTextAtomic(EXTERNAL_MANIFEST_PATH, JSON.stringify(manifest))
  }

  private async persistLocal() {
    const index: StoredManualIndex = {
      schemaVersion: 1,
      entries: this.getEntries(),
    }
    await this.localStore.write(STORAGE_NAME, index)
  }

  private mergeSandboxCopiesFromEntries(externalEntries: ManualLibraryEntry[]) {
    const existing = [...this.entries.values()]
    const copies = new Map<string, string>()
    const sandboxOnly = new Map<string, ManualLibraryEntry>()
    for (const entry of existing) {
      if (entry.layer === 'external' && entry.sandboxCopyPath) copies.set(entry.id, entry.sandboxCopyPath)
      if (entry.layer === 'sandbox' && entry.identity) copies.set(entry.id, entry.relativePath)
      if (entry.layer === 'sandbox' && !entry.identity) sandboxOnly.set(entry.id, entry)
    }
    const next = new Map<string, ManualLibraryEntry>()
    for (const entry of externalEntries) {
      const sandboxCopyPath = entry.sandboxCopyPath ?? copies.get(entry.id)
      next.set(entry.id, { ...entry, layer: 'external', availability: 'available', ...(sandboxCopyPath ? { sandboxCopyPath } : {}) })
    }
    for (const [id, entry] of sandboxOnly) {
      if (!next.has(id)) next.set(id, entry)
    }
    for (const entry of existing) {
      if (entry.layer === 'sandbox' && entry.status === 'fallback-pending-publish') next.set(entry.id, entry)
    }
    this.entries = next
  }

  private parseManifest(value: string): ManualLibraryEntry[] | null {
    try {
      const manifest = JSON.parse(value) as { schemaVersion?: number, entries?: unknown[] }
      if (manifest.schemaVersion !== 1 || !Array.isArray(manifest.entries)) return null
      const entries: ManualLibraryEntry[] = []
      for (const raw of manifest.entries) {
        const entry = sanitizeStoredEntry(raw)
        if (!entry || entry.layer !== 'external') return null
        if (!isAudioFileName(entry.relativePath)) return null
        entries.push({ ...entry, layer: 'external', availability: 'available', status: 'complete' })
      }
      return entries
    } catch {
      return null
    }
  }

  async refreshExternal(forceScan = false, includeUnknown = false): Promise<void> {
    if (!this.external) return
    if (this.refreshPromise) return this.refreshPromise
    this.refreshPromise = this.refreshExternalInternal(forceScan, includeUnknown).finally(() => {
      this.refreshPromise = null
    })
    return this.refreshPromise
  }

  private async refreshExternalInternal(forceScan: boolean, includeUnknown: boolean) {
    const status = await this.external!.getStatus().catch(() => emptyExternalStatus())
    this.externalStatus = status
    if (!status.configured || !status.available) {
      this.markExternalUnavailable()
      await this.persistLocal()
      emitMediaLibraryEvent({ type: 'library-changed' })
      return
    }
    const access = await this.beginExternalAccess()
    if (!access) {
      this.markExternalUnavailable()
      await this.persistLocal()
      return
    }
    try {
      if (!forceScan) {
        this.updateScanProgress({ phase: 'manifest', scanned: 0, matched: 0, skipped: 0, done: false })
        const manifestText = await access.readText(EXTERNAL_MANIFEST_PATH).catch(() => null)
        const entries = manifestText ? this.parseManifest(manifestText) : null
        if (entries) {
          this.mergeSandboxCopiesFromEntries(entries)
          this.updateScanProgress({ phase: 'complete', scanned: entries.length, matched: entries.length, skipped: 0, done: true })
          await this.persistLocal()
          emitMediaLibraryEvent({ type: 'library-changed' })
          return
        }
      }
      await this.scanExternal(access, includeUnknown)
      await this.writeExternalManifest(access).catch(() => {})
      await this.persistLocal()
      emitMediaLibraryEvent({ type: 'library-changed' })
    } finally {
      await access.release().catch(() => {})
    }
  }

  private async scanExternal(access: ExternalRootAccess, includeUnknown: boolean) {
    const allFiles: Array<{ name: string, stat: MediaFileStat, classification: 'local' | 'placeholder' | 'unknown' }> = []
    let cursor: string | null = null
    let scanned = 0
    let skipped = 0
    this.updateScanProgress({ phase: 'starting', scanned: 0, matched: 0, skipped: 0, done: false })
    do {
      const page = await access.scanPage(cursor, SCAN_PAGE_SIZE, includeUnknown)
      cursor = page.nextCursor
      skipped += page.skipped
      for (const item of page.items) {
        if (!item.isFile) continue
        scanned++
        const classification: 'local' | 'placeholder' | 'unknown' = item.classification
        allFiles.push({
          name: item.name,
          stat: {
            name: item.name,
            path: joinPath(access.appRootPath, item.relativePath),
            size: item.size,
            isFile: true,
            isDirectory: false,
            mtime: item.mtime,
          },
          classification,
        })
      }
      this.updateScanProgress({
        phase: 'scanning',
        scanned,
        matched: allFiles.filter(item => item.classification === 'local' && isAudioFileName(item.name)).length,
        skipped,
        done: false,
      })
    } while (cursor)

    const localNames = new Set(allFiles.filter(item => item.classification === 'local').map(item => item.name))
    const externalEntries: ManualLibraryEntry[] = []
    for (const item of allFiles) {
      if (item.classification !== 'local' || !isAudioFileName(item.name)) continue
      const metadataName = legacyMetadataSidecarName(item.name)
      const metadataText = localNames.has(metadataName) ? await access.readText(metadataName).catch(() => null) : null
      const metadata = metadataText ? parseMediaSidecarMetadata(metadataText) : null
      externalEntries.push(this.createEntry({
        file: item.stat,
        layer: 'external',
        relativePath: item.name,
        metadata,
        knownNames: localNames,
        status: 'complete',
      }))
    }

    const existingExternal = new Map([...this.entries.values()].filter(entry => entry.layer === 'external').map(entry => [entry.id, entry]))
    const next = new Map<string, ManualLibraryEntry>()
    for (const entry of externalEntries) next.set(entry.id, entry)

    if (skipped > 0) {
      for (const [id, entry] of existingExternal) {
        if (!next.has(id)) next.set(id, { ...entry, availability: 'unavailable' })
      }
    }
    if (!includeUnknown) {
      const hasUnknown = allFiles.some(item => item.classification === 'unknown')
      if (hasUnknown) {
        for (const [id, entry] of existingExternal) {
          if (!next.has(id)) next.set(id, { ...entry, availability: 'unavailable' })
        }
      }
    }

    for (const entry of this.entries.values()) {
      if (entry.layer === 'sandbox' && !entry.identity) next.set(entry.id, entry)
    }
    for (const [id, entry] of this.entries) {
      if (entry.layer !== 'sandbox' || !entry.identity) continue
      const existingExternal = next.get(id)
      if (existingExternal) {
        next.set(id, { ...existingExternal, sandboxCopyPath: entry.relativePath })
      } else if (entry.status === 'fallback-pending-publish') {
        next.set(id, { ...entry, availability: 'available' })
      }
    }
    for (const entry of [...next.values()]) {
      if (entry.layer !== 'external') continue
      const existingSandbox = [...this.entries.values()].find(candidate => candidate.id === entry.id && candidate.layer === 'sandbox')
      if (existingSandbox) {
        next.set(entry.id, { ...entry, sandboxCopyPath: existingSandbox.relativePath })
      }
      const previousExternal = existingExternal.get(entry.id)
      if (!entry.sandboxCopyPath && previousExternal?.sandboxCopyPath) {
        next.set(entry.id, { ...entry, sandboxCopyPath: previousExternal.sandboxCopyPath })
      }
    }
    this.entries = next
    this.updateScanProgress({
      phase: 'complete',
      scanned,
      matched: externalEntries.length,
      skipped,
      done: true,
    })
  }

  async chooseExternalRoot(): Promise<ExternalRootStatus> {
    if (!this.external) throw new Error('External folder selection is not supported')
    this.externalStatus = await this.external.chooseRoot()
    await this.retryPendingPublishing()
    await this.refreshExternal(false, false)
    emitMediaLibraryEvent({ type: 'library-changed' })
    return { ...this.externalStatus }
  }

  async retryPendingPublishing(): Promise<number> {
    const access = await this.beginExternalAccess()
    if (!access) return 0
    let published = 0
    try {
      const pending = [...this.entries.values()].filter(entry => entry.layer === 'sandbox' && entry.status === 'fallback-pending-publish')
      for (const entry of pending) {
        const sandboxRoot = await this.getSandboxRoot()
        const audioPath = joinPath(sandboxRoot, entry.relativePath)
        if (!await this.fs.exists(audioPath)) continue
        const targetExists = await access.stat(entry.relativePath).catch(() => null)
        if (targetExists) continue
        const files = this.collectEntryFileNames(entry)
        const items = files.map(name => ({
          sourcePath: joinPath(sandboxRoot, name),
          destinationRelativePath: name,
        }))
        const mode = this.keepSandboxCopy() ? 'copy' : 'move'
        await access.moveItems(items, mode)
        const target = await access.stat(entry.relativePath).catch(() => null)
        if (!target || target.size !== entry.size) continue
        const moved: ManualLibraryEntry = {
          ...entry,
          layer: 'external',
          availability: 'available',
          status: 'complete',
          relativePath: entry.relativePath,
          sidecars: entry.sidecars,
          ...(mode === 'copy' ? { sandboxCopyPath: entry.relativePath } : {}),
        }
        this.entries.set(entry.id, moved)
        published++
      }
      if (published > 0) {
        await this.writeExternalManifest(access).catch(() => {})
        await this.persistLocal()
        emitMediaLibraryEvent({ type: 'library-changed' })
      }
    } finally {
      await access.release().catch(() => {})
    }
    return published
  }

  private collectEntryFileNames(entry: ManualLibraryEntry) {
    const names = new Set<string>([entry.relativePath])
    if (entry.sidecars.metadata) names.add(entry.sidecars.metadata)
    if (entry.sidecars.lyric) names.add(entry.sidecars.lyric)
    for (const cover of entry.sidecars.covers ?? []) names.add(cover)
    return [...names]
  }

  async createStagingDownload({
    baseName,
    extension,
    identityKey,
  }: {
    baseName: string
    extension: string
    identityKey: string
  }): Promise<DownloadStaging> {
    await this.initialize()
    const ext = normalizeExtension(extension)
    const usedNames = new Set<string>()
    for (const entry of this.entries.values()) {
      usedNames.add(safeFileName(entry.relativePath))
      if (entry.sandboxCopyPath) usedNames.add(safeFileName(entry.sandboxCopyPath))
    }
    const sandboxRoot = await this.getSandboxRoot()
    if (await this.fs.exists(sandboxRoot)) {
      for (const item of await this.fs.readDir(sandboxRoot).catch(() => [])) usedNames.add(item.name)
    }
    let fileName = `${baseName}.${ext}`
    let index = 1
    while (usedNames.has(fileName) || this.reservedFileNames.has(fileName)) {
      fileName = `${baseName} (${index++}).${ext}`
    }
    this.reservedFileNames.add(fileName)
    const directory = `${await this.getStagingRoot()}/${Date.now()}-${Math.random().toString(36).slice(2)}`
    await this.fs.mkdirp(directory)
    const sidecarGroup = {
      metadata: `${fileName}.lxmeta.json`,
      lyric: `${baseNameOf(fileName)}.${getStableSidecarToken(identityKey)}.lrc`,
      covers: [] as string[],
    }
    const staging: DownloadStaging = {
      directory,
      partPath: joinPath(directory, `${fileName}.part`),
      audioPath: joinPath(directory, fileName),
      audioFileName: fileName,
      identityKey,
      ext,
      sidecarGroup,
    }
    return staging
  }

  async releaseStaging(staging: DownloadStaging) {
    this.reservedFileNames.delete(staging.audioFileName)
    await this.removePath(staging.directory).catch(() => {})
  }

  async finalizeStagedAudio(staging: DownloadStaging) {
    await this.fs.move(staging.partPath, staging.audioPath)
  }

  async copyCachedAudioIntoStaging(staging: DownloadStaging, sourcePath: string) {
    await this.fs.copy(sourcePath, staging.partPath)
    await this.finalizeStagedAudio(staging)
  }

  async writeStagingIdentity(staging: DownloadStaging, identity: CanonicalIdentity, metadata: DownloadMetadataInput, requestedQuality: LX.Quality) {
    const sidecarPath = joinPath(staging.directory, staging.sidecarGroup.metadata)
    const currentText = await this.fs.readText(sidecarPath).catch(() => null)
    const current = currentText ? parseMediaSidecarMetadata(currentText) ?? null : null
    const payload: MediaSidecarMetadata = {
      schemaVersion: 1,
      name: metadata.name,
      singer: metadata.singer,
      albumName: metadata.albumName,
      identity,
      key: getCanonicalKeyFromIdentity(identity),
      requestedQuality,
      actualQuality: identity.quality,
      sidecarGroup: staging.sidecarGroup,
      createdAt: current?.createdAt ?? this.now(),
      completedAt: current?.completedAt ?? this.now(),
    }
    await this.fs.writeText(sidecarPath, encodeMediaSidecarMetadata(payload))
  }

  private async refreshStagingSidecars(staging: DownloadStaging) {
    const files = (await this.fs.readDir(staging.directory).catch(() => [])).filter(item => item.isFile)
    const names = new Set(files.map(item => item.name))
    staging.sidecarGroup.covers = [...names].filter(name => name.startsWith(`${staging.audioFileName}.lxcover.`))
    if (!names.has(staging.sidecarGroup.lyric)) {
      const legacy = legacyLyricSidecarName(staging.audioFileName)
      if (names.has(legacy)) staging.sidecarGroup.lyric = legacy
    }
    return files
  }

  private async renameStagingGroup(staging: DownloadStaging, nextAudioFileName: string) {
    const nextBase = baseNameOf(nextAudioFileName)
    const nextMetadata = `${nextAudioFileName}.lxmeta.json`
    const nextLyric = `${nextBase}.${getStableSidecarToken(staging.identityKey)}.lrc`
    const renames: Array<[string, string, string]> = [
      [staging.audioFileName, nextAudioFileName, staging.audioPath],
      [staging.sidecarGroup.metadata, nextMetadata, joinPath(staging.directory, staging.sidecarGroup.metadata)],
    ]
    if (staging.sidecarGroup.lyric && await this.fs.exists(joinPath(staging.directory, staging.sidecarGroup.lyric))) {
      renames.push([staging.sidecarGroup.lyric, nextLyric, joinPath(staging.directory, staging.sidecarGroup.lyric)])
    }
    for (const [oldName, newName] of renames) {
      if (oldName === newName) continue
      await this.fs.move(joinPath(staging.directory, oldName), joinPath(staging.directory, newName))
    }
    const newCovers: string[] = []
    for (const cover of staging.sidecarGroup.covers) {
      const suffix = cover.substring(`${staging.audioFileName}.lxcover.`.length)
      const nextCover = `${nextAudioFileName}.lxcover.${suffix}`
      await this.fs.move(joinPath(staging.directory, cover), joinPath(staging.directory, nextCover))
      newCovers.push(nextCover)
    }
    staging.audioFileName = nextAudioFileName
    staging.audioPath = joinPath(staging.directory, nextAudioFileName)
    staging.sidecarGroup = {
      metadata: nextMetadata,
      lyric: nextLyric,
      covers: newCovers,
    }
    const sidecarPath = joinPath(staging.directory, nextMetadata)
    const sidecarText = await this.fs.readText(sidecarPath)
    if (sidecarText) {
      const decoded = parseMediaSidecarMetadata(sidecarText)
      if (decoded) {
        decoded.sidecarGroup = staging.sidecarGroup
        await this.fs.writeText(sidecarPath, encodeMediaSidecarMetadata(decoded))
      }
    }
  }

  async publishStaging(
    staging: DownloadStaging,
    identity: CanonicalIdentity,
    metadata: DownloadMetadataInput,
  ): Promise<ManualLibraryEntry> {
    await this.initialize()
    await this.refreshStagingSidecars(staging)
    await this.writeStagingIdentity(staging, identity, metadata, identity.quality)
    const stat = await this.fs.stat(staging.audioPath)
    const prefix = await this.fs.readPrefix(staging.audioPath, 4096)
    if (!validateAudioPrefix(staging.ext, prefix, stat.size)) throw new Error('Downloaded file failed audio validation')

    const stagedFiles = await this.refreshStagingSidecars(staging)
    const hasLyricSidecar = stagedFiles.some(file => file.name === staging.sidecarGroup.lyric)
    const sandboxRoot = await this.getSandboxRoot()
    const externalAccess = await this.beginExternalAccess()
    let entry: ManualLibraryEntry
    if (externalAccess) {
      const keepCopy = this.keepSandboxCopy()
      if (keepCopy) {
        await this.fs.mkdirp(sandboxRoot)
        for (const file of stagedFiles) {
          if (await this.fs.exists(joinPath(sandboxRoot, file.name))) {
            await externalAccess.release().catch(() => {})
            entry = await this.publishSandboxFallback(staging, identity, metadata, stat)
            await this.persistLocal()
            this.reservedFileNames.delete(staging.audioFileName)
            emitMediaLibraryEvent({ type: 'library-changed' })
            return entry
          }
        }
      }
      let moveSucceeded = false
      try {
        const existingExternal = await externalAccess.stat(staging.audioFileName).catch(() => null)
        if (existingExternal) throw new Error('External target already exists')
        const items = stagedFiles.map(file => ({
          sourcePath: file.path,
          destinationRelativePath: file.name,
        }))
        await externalAccess.moveItems(items, keepCopy ? 'copy' : 'move')
        moveSucceeded = true
      } catch {
        await externalAccess.release().catch(() => {})
        entry = await this.publishSandboxFallback(staging, identity, metadata, stat)
        await this.persistLocal()
        this.reservedFileNames.delete(staging.audioFileName)
        emitMediaLibraryEvent({ type: 'library-changed' })
        return entry
      }
      try {
        const published = await externalAccess.stat(staging.audioFileName)
        if (!published || !published.isFile || published.size !== stat.size) throw new Error('External target validation failed')
        let sandboxCopyPath: string | undefined
        if (keepCopy) {
          let allMoved = true
          const sandboxTargets: string[] = []
          for (const file of stagedFiles) {
            try {
              const target = joinPath(sandboxRoot, file.name)
              await this.fs.move(file.path, target)
              sandboxTargets.push(target)
            } catch {
              allMoved = false
              break
            }
          }
          if (allMoved) {
            sandboxCopyPath = staging.audioFileName
          } else {
            for (const target of sandboxTargets) await this.removePath(target).catch(() => {})
          }
        }
        const now = this.now()
        entry = {
          id: `manual:${getCanonicalKeyFromIdentity(identity)}`,
          identity,
          key: getCanonicalKeyFromIdentity(identity),
          layer: 'external',
          availability: 'available',
          relativePath: staging.audioFileName,
          ...(sandboxCopyPath ? { sandboxCopyPath } : {}),
          name: metadata.name,
          singer: metadata.singer,
          albumName: metadata.albumName,
          ext: staging.ext,
          size: stat.size,
          mtime: stat.mtime,
          requestedQuality: identity.quality,
          actualQuality: identity.quality,
          createdAt: now,
          completedAt: now,
          lastAccessedAt: now,
          sidecars: {
            metadata: staging.sidecarGroup.metadata,
            ...(hasLyricSidecar ? { lyric: staging.sidecarGroup.lyric } : {}),
            covers: staging.sidecarGroup.covers.length ? [...staging.sidecarGroup.covers] : undefined,
          },
          status: 'complete',
          legacy: false,
        }
        this.entries.set(entry.id, entry)
        await this.writeExternalManifest(externalAccess).catch(() => {})
        entry = this.entries.get(entry.id) ?? entry
        await this.removePath(staging.directory).catch(() => {})
      } finally {
        await externalAccess.release().catch(() => {})
      }
      if (!moveSucceeded) throw new Error('External publish failed')
    } else {
      entry = await this.publishSandboxFallback(staging, identity, metadata, stat)
    }

    await this.persistLocal()
    this.reservedFileNames.delete(staging.audioFileName)
    emitMediaLibraryEvent({ type: 'library-changed' })
    return entry
  }

  async getEntryPath(id: string): Promise<string | null> {
    await this.initialize()
    const entry = this.entries.get(id)
    if (!entry) return null
    if (entry.layer === 'sandbox') {
      return joinPath(await this.getSandboxRoot(), entry.relativePath)
    }
    const access = await this.beginExternalAccess()
    if (access) {
      const path = joinPath(access.appRootPath, entry.relativePath)
      await access.release().catch(() => {})
      return path
    }
    return entry.sandboxCopyPath ? joinPath(await this.getSandboxRoot(), entry.sandboxCopyPath) : null
  }

  private async publishSandboxFallback(
    staging: DownloadStaging,
    identity: CanonicalIdentity,
    metadata: DownloadMetadataInput,
    stat: MediaFileStat,
  ): Promise<ManualLibraryEntry> {
    const sandboxRoot = await this.getSandboxRoot()
    await this.fs.mkdirp(sandboxRoot)
    let targetName = staging.audioFileName
    let attempt = 1
    while (await this.fs.exists(joinPath(sandboxRoot, targetName))) {
      const base = staging.audioFileName.replace(/\.([^.]+)$/, '')
      targetName = `${base} (${attempt++}).${staging.ext}`
    }
    if (targetName !== staging.audioFileName) await this.renameStagingGroup(staging, targetName)
    const files = (await this.fs.readDir(staging.directory)).filter(item => item.isFile)
    const hasLyricSidecar = files.some(file => file.name === staging.sidecarGroup.lyric)
    for (const file of files) {
      await this.fs.move(file.path, joinPath(sandboxRoot, file.name))
    }
    await this.removePath(staging.directory).catch(() => {})
    const now = this.now()
    const entry: ManualLibraryEntry = {
      id: `manual:${getCanonicalKeyFromIdentity(identity)}`,
      identity,
      key: getCanonicalKeyFromIdentity(identity),
      layer: 'sandbox',
      availability: 'available',
      relativePath: staging.audioFileName,
      name: metadata.name,
      singer: metadata.singer,
      albumName: metadata.albumName,
      ext: staging.ext,
      size: stat.size,
      mtime: stat.mtime,
      requestedQuality: identity.quality,
      actualQuality: identity.quality,
      createdAt: now,
      completedAt: now,
      lastAccessedAt: now,
      sidecars: {
        metadata: staging.sidecarGroup.metadata,
        ...(hasLyricSidecar ? { lyric: staging.sidecarGroup.lyric } : {}),
        covers: staging.sidecarGroup.covers.length ? [...staging.sidecarGroup.covers] : undefined,
      },
      status: 'fallback-pending-publish',
      legacy: false,
    }
    this.entries.set(entry.id, entry)
    return entry
  }

  private async acquireSandboxLease(entry: ManualLibraryEntry, relativePath: string): Promise<ResolvedMedia | null> {
    const filePath = joinPath(await this.getSandboxRoot(), relativePath)
    if (!await this.fs.exists(filePath)) return null
    const id = entry.id
    this.activeLeases.set(id, (this.activeLeases.get(id) ?? 0) + 1)
    let released = false
    return {
      filePath,
      quality: entry.actualQuality,
      origin: 'manual-sandbox',
      key: entry.key,
      manualEntryId: id,
      release: () => {
        if (released) return
        released = true
        const count = (this.activeLeases.get(id) ?? 1) - 1
        if (count <= 0) this.activeLeases.delete(id)
        else this.activeLeases.set(id, count)
      },
    }
  }

  private async acquireExternalLease(entry: ManualLibraryEntry, access: ExternalRootAccess): Promise<ResolvedMedia | null> {
    const filePath = joinPath(access.appRootPath, entry.relativePath)
    const stat = await access.stat(entry.relativePath).catch(() => null)
    if (!stat?.isFile) {
      await access.release().catch(() => {})
      return null
    }
    const id = entry.id
    this.activeLeases.set(id, (this.activeLeases.get(id) ?? 0) + 1)
    let released = false
    return {
      filePath,
      quality: entry.actualQuality,
      origin: 'manual-external',
      key: entry.key,
      manualEntryId: id,
      release: () => {
        if (released) return
        released = true
        const count = (this.activeLeases.get(id) ?? 1) - 1
        if (count <= 0) this.activeLeases.delete(id)
        else this.activeLeases.set(id, count)
        void access.release().catch(() => {})
      },
    }
  }

  async resolveByIdentity(identity: CanonicalIdentity): Promise<ResolvedMedia | null> {
    await this.initialize()
    const key = getCanonicalKeyFromIdentity(identity)
    const entry = this.entries.get(`manual:${key}`)
    if (!entry) return null

    if (entry.layer === 'external' && entry.status === 'complete') {
      const access = await this.beginExternalAccess()
      if (access) {
        const lease = await this.acquireExternalLease(entry, access)
        if (lease) {
          entry.lastAccessedAt = this.now()
          return lease
        }
        const updated = { ...entry, availability: 'unavailable' as const }
        this.entries.set(entry.id, updated)
        await this.persistLocal().catch(() => {})
      }
    }
    const sandboxRelativePath = entry.layer === 'sandbox' ? entry.relativePath : entry.sandboxCopyPath
    if (sandboxRelativePath) {
      const lease = await this.acquireSandboxLease(entry, sandboxRelativePath)
      if (lease) {
        entry.lastAccessedAt = this.now()
        return lease
      }
    }
    return null
  }

  async resolveByPath(filePath: string): Promise<ResolvedMedia | null> {
    await this.initialize()
    const normalized = normalizePath(filePath.startsWith('file://') ? decodeURIComponent(filePath.slice(7)) : filePath)
    const sandboxRoot = await this.getSandboxRoot()
    for (const entry of this.entries.values()) {
      const sandboxPath = entry.layer === 'sandbox' ? joinPath(sandboxRoot, entry.relativePath) : entry.sandboxCopyPath ? joinPath(sandboxRoot, entry.sandboxCopyPath) : ''
      if (sandboxPath && normalizePath(sandboxPath) === normalized) {
        return this.acquireSandboxLease(entry, entry.layer === 'sandbox' ? entry.relativePath : entry.sandboxCopyPath!)
      }
    }
    const access = await this.beginExternalAccess()
    if (!access) return null
    try {
      const target = this.getEntries().find(entry => entry.layer === 'external' && normalizePath(joinPath(access.appRootPath, entry.relativePath)) === normalized)
      if (!target) return null
      return await this.acquireExternalLease(target, access)
    } catch {
      await access.release().catch(() => {})
      return null
    }
  }

  async removeEntry(id: string): Promise<void> {
    await this.initialize()
    const entry = this.entries.get(id)
    if (!entry) return
    if ((this.activeLeases.get(id) ?? 0) > 0) throw new Error('The item is currently playing')
    const sandboxRoot = await this.getSandboxRoot()
    if (entry.layer === 'external') {
      const access = await this.beginExternalAccess()
      if (!access) throw new Error('External folder is unavailable')
      try {
        await access.removeItems(this.collectEntryFileNames(entry))
        const stat = await access.stat(entry.relativePath).catch(() => null)
        if (stat) throw new Error('External item could not be removed')
      } finally {
        await access.release().catch(() => {})
      }
      if (entry.sandboxCopyPath) {
        for (const name of this.collectEntryFileNames({ ...entry, relativePath: entry.sandboxCopyPath })) {
          await this.removePath(joinPath(sandboxRoot, name)).catch(() => {})
        }
      }
    } else {
      for (const name of this.collectEntryFileNames(entry)) {
        await this.removePath(joinPath(sandboxRoot, name)).catch(() => {})
      }
    }
    this.entries.delete(id)
    await this.persistLocal()
    const access = await this.beginExternalAccess()
    if (access) {
      try { await this.writeExternalManifest(access).catch(() => {}) } finally { await access.release().catch(() => {}) }
    }
    emitMediaLibraryEvent({ type: 'library-changed' })
  }

  async refreshIndex(includeUnknown = false) {
    await this.initialize()
    await this.retryPendingPublishing()
    await this.refreshExternal(true, includeUnknown)
  }
}
