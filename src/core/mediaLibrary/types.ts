export type LibraryLayer = 'external' | 'sandbox'

export type ManualEntryStatus = 'complete' | 'fallback-pending-publish' | 'invalid'

export interface CanonicalIdentity {
  source: LX.OnlineSource
  musicId: string
  quality: LX.Quality
}

export interface SidecarGroup {
  metadata?: string
  lyric?: string
  covers?: string[]
}

export interface ManualLibraryEntry {
  id: string
  identity: CanonicalIdentity | null
  key: string | null
  layer: LibraryLayer
  availability: 'available' | 'unavailable'
  relativePath: string
  sandboxCopyPath?: string
  name: string
  singer: string
  albumName: string
  ext: string
  size: number
  mtime: number
  requestedQuality: LX.Quality | null
  actualQuality: LX.Quality | null
  createdAt: number
  completedAt: number
  lastAccessedAt: number
  sidecars: SidecarGroup
  status: ManualEntryStatus
  legacy: boolean
}

export interface ManualManifest {
  schemaVersion: 1
  updatedAt: number
  entries: ManualLibraryEntry[]
}

export interface StoredManualIndex {
  schemaVersion: 1
  entries: ManualLibraryEntry[]
}

export interface MediaSidecarMetadata {
  schemaVersion: 1
  name: string
  singer: string
  albumName: string
  identity?: CanonicalIdentity
  key?: string
  requestedQuality?: LX.Quality
  actualQuality?: LX.Quality
  sidecarGroup?: SidecarGroup
  createdAt?: number
  completedAt?: number
}

export interface OnlineCacheEntry {
  key: string
  identity: CanonicalIdentity
  relativePath: string
  ext: string
  size: number
  completedAt: number
  lastAccessedAt: number
  version: 1
}

export interface OnlineCacheManifest {
  schemaVersion: 1
  updatedAt: number
  entries: OnlineCacheEntry[]
}

export interface MediaLease {
  filePath: string
  remoteKey?: string
  remoteToken?: number
  rollback?: () => MediaLease | null
  release: () => void
}

export interface ResolvedMedia extends MediaLease {
  quality: LX.Quality | null
  origin: 'manual-external' | 'manual-sandbox' | 'online-cache'
  key: string | null
  manualEntryId?: string
  cacheKey?: string
}

export interface DownloadStaging {
  directory: string
  partPath: string
  audioPath: string
  audioFileName: string
  identityKey: string
  ext: string
  sidecarGroup: Required<Pick<SidecarGroup, 'metadata' | 'lyric'>> & { covers: string[] }
}

export interface PendingPublication {
  id: string
  staging: DownloadStaging
  identity: CanonicalIdentity
  metadata: DownloadMetadataInput
  size: number
  mtime: number
  files: Array<{ name: string, size: number }>
  keepSandboxCopy: boolean
}

export interface PublicationJournal {
  schemaVersion: 1
  operations: PendingPublication[]
}

export interface ManualLibraryUsage {
  externalBytes: number
  sandboxBytes: number
  sandboxCopyBytes: number
  fallbackCount: number
  externalCount: number
  sandboxCount: number
}

export interface OnlineCacheUsage {
  usedBytes: number
  reservedBytes: number
  limitBytes: number
  entryCount: number
  availableBytes: number | null
  lowSpace: boolean
}

export interface ScanProgress {
  phase: 'starting' | 'scanning' | 'manifest' | 'complete'
  scanned: number
  total: number
  matched: number
  skipped: number
  done: boolean
}

export interface ExternalRootStatus {
  configured: boolean
  available: boolean
  stale: boolean
  displayName: string
  pathHint: string
  rootId: string
}

export type ExternalEntryClassification = 'local' | 'placeholder' | 'unknown'

export interface ExternalScanItem {
  name: string
  relativePath: string
  isFile: boolean
  size: number
  mtime: number
  classification: ExternalEntryClassification
}

export interface ExternalScanPage {
  items: ExternalScanItem[]
  nextCursor: string | null
  skipped: number
  total: number
}

export interface DownloadMetadataInput {
  name: string
  singer: string
  albumName: string
}

export interface NativeFlacCacheConfig {
  transferId: string
  key: string
  partPath: string
  finalPath: string
  maxBytes: number
  extension: string
}
