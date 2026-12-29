import type {
  ExternalEntryClassification,
  ExternalRootStatus,
  ExternalScanPage,
  MediaSidecarMetadata,
} from './types'

export interface MediaFileStat {
  name: string
  path: string
  size: number
  isFile: boolean
  isDirectory: boolean
  mtime: number
}

export interface ExternalFileStat extends MediaFileStat {
  classification: ExternalEntryClassification
}

export interface MediaFileSystem {
  getSandboxLibraryRoot: (savePath?: string) => Promise<string>
  getAppSupportRoot: () => Promise<string>
  getOnlineCacheRoot: () => Promise<string>
  exists: (path: string) => Promise<boolean>
  stat: (path: string) => Promise<MediaFileStat>
  mkdirp: (path: string) => Promise<void>
  readText: (path: string) => Promise<string | null>
  writeText: (path: string, value: string) => Promise<void>
  readPrefix: (path: string, maxBytes: number) => Promise<Uint8Array>
  move: (path: string, targetPath: string) => Promise<void>
  copy: (path: string, targetPath: string) => Promise<void>
  unlink: (path: string) => Promise<void>
  readDir: (path: string) => Promise<MediaFileStat[]>
  getAvailableBytes: (path: string) => Promise<number | null>
}

export interface JsonDocumentStore {
  read: <T>(name: string) => Promise<T | null>
  write: (name: string, value: unknown) => Promise<void>
  remove: (name: string) => Promise<void>
}

export interface ExternalRootAccess {
  rootPath: string
  appRootPath: string
  displayName: string
  rootId: string
  readText: (relativePath: string) => Promise<string | null>
  writeTextAtomic: (relativePath: string, value: string) => Promise<void>
  writeTextIfAbsent: (relativePath: string, value: string) => Promise<'written' | 'unchanged' | 'conflict' | 'failed'>
  removeTextIfEquals: (relativePath: string, expectedValue: string) => Promise<'removed' | 'absent' | 'conflict' | 'failed'>
  scanPage: (cursor: string | null, limit: number, includeUnknown: boolean) => Promise<ExternalScanPage>
  moveItems: (items: Array<{ sourcePath: string, destinationRelativePath: string }>, mode: 'move' | 'copy') => Promise<void>
  removeItems: (relativePaths: string[]) => Promise<void>
  stat: (relativePath: string) => Promise<ExternalFileStat | null>
  compareItem: (relativePath: string, sourcePath: string) => Promise<boolean>
  release: () => Promise<void>
}

export interface ExternalFolderBackend {
  getStatus: () => Promise<ExternalRootStatus>
  chooseRoot: () => Promise<ExternalRootStatus>
  beginAccess: () => Promise<ExternalRootAccess>
}

export interface CloudAvailabilityProbe {
  getAvailability: (relativePath: string) => Promise<'local' | 'placeholder' | 'unknown'>
}

export interface MediaSidecarCodec {
  encode: (metadata: MediaSidecarMetadata) => string
  decode: (value: string) => MediaSidecarMetadata | null
}
