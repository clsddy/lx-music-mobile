import { NativeModules } from 'react-native'
import type {
  ExternalFileStat,
  ExternalFolderBackend,
  ExternalRootAccess,
} from '@/core/mediaLibrary/ports'
import type {
  ExternalRootStatus,
  ExternalScanItem,
  ExternalScanPage,
} from '@/core/mediaLibrary/types'

interface NativeRootAccessResult {
  rootPath: string
  appRootPath: string
  displayName: string
  rootId: string
  accessToken: string
}

interface NativeScanItem {
  name: string
  relativePath?: string
  isFile?: boolean
  size?: number
  mtime?: number
  classification?: 'local' | 'placeholder' | 'unknown'
}

interface NativeDocumentFolderModule {
  selectRoot?: () => Promise<ExternalRootStatus>
  getRootStatus?: () => Promise<ExternalRootStatus>
  beginAccess?: () => Promise<NativeRootAccessResult>
  endAccess?: (accessToken: string) => Promise<void>
  scanPage?: (cursor: string, limit: number, includeUnknown: boolean) => Promise<{
    items?: NativeScanItem[]
    nextCursor?: string | null
    skipped?: number
    total?: number
  }>
  readText?: (relativePath: string) => Promise<string | null>
  writeTextAtomic?: (relativePath: string, value: string) => Promise<void>
  writeTextIfAbsent?: (relativePath: string, value: string) => Promise<'written' | 'unchanged' | 'conflict'>
  removeTextIfEquals?: (relativePath: string, expectedValue: string) => Promise<'removed' | 'absent' | 'conflict'>
  moveItems?: (items: Array<{ sourcePath: string, destinationRelativePath: string }>, mode: 'move' | 'copy') => Promise<void>
  removeItems?: (relativePaths: string[]) => Promise<void>
  statItem?: (relativePath: string) => Promise<{
    name?: string
    path?: string
    size?: number
    isFile?: boolean
    isDirectory?: boolean
    mtime?: number
    classification?: 'local' | 'placeholder' | 'unknown'
  } | null>
  compareItem?: (relativePath: string, sourcePath: string) => Promise<boolean>
}

const getNativeModule = (): NativeDocumentFolderModule | null => {
  const module = NativeModules.DocumentFolderModule as NativeDocumentFolderModule | undefined
  if (!module ||
    typeof module.selectRoot !== 'function' ||
    typeof module.getRootStatus !== 'function' ||
    typeof module.beginAccess !== 'function' ||
    typeof module.endAccess !== 'function' ||
    typeof module.scanPage !== 'function' ||
    typeof module.readText !== 'function' ||
    typeof module.writeTextAtomic !== 'function' ||
    typeof module.writeTextIfAbsent !== 'function' ||
    typeof module.removeTextIfEquals !== 'function' ||
    typeof module.moveItems !== 'function' ||
    typeof module.removeItems !== 'function' ||
    typeof module.statItem !== 'function' ||
    typeof module.compareItem !== 'function') return null
  return module
}

const normalizeStatus = (value: ExternalRootStatus | null | undefined): ExternalRootStatus => ({
  configured: value?.configured === true,
  available: value?.available === true,
  stale: value?.stale === true,
  displayName: typeof value?.displayName === 'string' ? value.displayName : '',
  pathHint: typeof value?.pathHint === 'string' ? value.pathHint : '',
  rootId: typeof value?.rootId === 'string' ? value.rootId : '',
})

export const isDocumentFolderModuleSupported = () => getNativeModule() !== null

export const createDocumentFolderBackend = (): ExternalFolderBackend | null => {
  const module = getNativeModule()
  if (!module) return null

  const createAccess = (value: NativeRootAccessResult): ExternalRootAccess => ({
    rootPath: value.rootPath,
    appRootPath: value.appRootPath,
    displayName: value.displayName ?? '',
    rootId: value.rootId ?? '',
    async readText(relativePath) {
      return module.readText!(relativePath)
    },
    async writeTextAtomic(relativePath, content) {
      return module.writeTextAtomic!(relativePath, content)
    },
    async writeTextIfAbsent(relativePath, content) {
      try {
        return await module.writeTextIfAbsent!(relativePath, content)
      } catch {
        return 'failed'
      }
    },
    async removeTextIfEquals(relativePath, expectedValue) {
      try {
        return await module.removeTextIfEquals!(relativePath, expectedValue)
      } catch {
        return 'failed'
      }
    },
    async scanPage(cursor, limit, includeUnknown) {
      const page = await module.scanPage!(cursor ?? '', limit, includeUnknown)
      const items: ExternalScanItem[] = (page.items ?? []).map(item => ({
        name: item.name,
        relativePath: item.relativePath ?? item.name,
        isFile: item.isFile !== false,
        size: typeof item.size === 'number' ? item.size : 0,
        mtime: typeof item.mtime === 'number' ? item.mtime : 0,
        classification: item.classification ?? 'unknown',
      }))
      const result: ExternalScanPage = {
        items,
        nextCursor: page.nextCursor ?? null,
        skipped: typeof page.skipped === 'number' ? page.skipped : 0,
        total: typeof page.total === 'number' ? page.total : items.length,
      }
      return result
    },
    async moveItems(items, mode) {
      return module.moveItems!(items, mode)
    },
    async removeItems(relativePaths) {
      return module.removeItems!(relativePaths)
    },
    async stat(relativePath): Promise<ExternalFileStat | null> {
      const value = await module.statItem!(relativePath)
      if (!value) return null
      return {
        name: value.name ?? relativePath.split('/').at(-1) ?? relativePath,
        path: value.path ?? '',
        size: typeof value.size === 'number' ? value.size : 0,
        isFile: value.isFile !== false,
        isDirectory: value.isDirectory === true,
        mtime: typeof value.mtime === 'number' ? value.mtime : 0,
        classification: value.classification === 'local' || value.classification === 'placeholder'
          ? value.classification
          : 'unknown',
      }
    },
    async compareItem(relativePath, sourcePath) {
      return await module.compareItem!(relativePath, sourcePath)
    },
    async release() {
      return module.endAccess!(value.accessToken)
    },
  })

  return {
    async getStatus() {
      return normalizeStatus(await module.getRootStatus!())
    },
    async chooseRoot() {
      return normalizeStatus(await module.selectRoot!())
    },
    async beginAccess() {
      return createAccess(await module.beginAccess!())
    },
  }
}
