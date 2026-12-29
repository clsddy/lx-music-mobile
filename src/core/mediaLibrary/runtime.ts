import settingState from '@/store/setting/state'
import { createDocumentFolderBackend } from '@/utils/nativeModules/documentFolder'
import { syncExternalSourceScripts } from '@/core/sourceSync'
import { ContentRepository } from './contentRepository'
import { FileJsonDocumentStore } from './fileStore'
import { ManualLibrary } from './manualLibrary'
import { OnlineCache } from './onlineCache'
import { ReactNativeMediaFileSystem } from './reactNativeAdapter'

let repositoryPromise: Promise<ContentRepository> | null = null

const createRepository = async() => {
  const fs = new ReactNativeMediaFileSystem()
  const appSupportRoot = await fs.getAppSupportRoot()
  const store = new FileJsonDocumentStore(fs, appSupportRoot)
  const manual = new ManualLibrary({
    fs,
    localStore: store,
    external: createDocumentFolderBackend(),
    getSavePath: () => settingState.setting['download.savePath'],
    keepSandboxCopy: () => settingState.setting['download.keepSandboxCopy'],
    syncExternalSources: syncExternalSourceScripts,
  })
  const cache = new OnlineCache({
    fs,
    localStore: store,
    getLimitBytes: () => {
      const value = Math.floor(Number(settingState.setting['onlineCache.limitMiB']))
      return Number.isFinite(value) && value > 0 ? value * 1024 * 1024 : 0
    },
  })
  return new ContentRepository(manual, cache)
}

export const getMediaRepository = async() => {
  repositoryPromise ??= createRepository()
  return await repositoryPromise
}

export const initializeMediaRepository = async() => {
  const repository = await getMediaRepository()
  await repository.initialize()
  return repository
}

export const getManualLibrary = async() => (await getMediaRepository()).manual
export const getOnlineCache = async() => (await getMediaRepository()).cache
