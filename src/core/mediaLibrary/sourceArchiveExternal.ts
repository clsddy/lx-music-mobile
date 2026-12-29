import { createDocumentFolderBackend } from '@/utils/nativeModules/documentFolder'
import type { ExternalRootAccess } from './ports'
import {
  removeOwnedSourceArchive,
  type SourceArchiveRemoveResult,
  type SourceArchiveWriteResult,
  writeOwnedSourceArchive,
} from './sourceArchive'

const withExternalAccess = async<T>(
  operation: (access: ExternalRootAccess) => Promise<T>,
  failure: T,
): Promise<T> => {
  const backend = createDocumentFolderBackend()
  if (!backend) return failure
  let access: Awaited<ReturnType<typeof backend.beginAccess>>
  try {
    access = await backend.beginAccess()
  } catch {
    return failure
  }
  try {
    return await operation(access)
  } catch {
    return failure
  } finally {
    await access.release().catch(() => {})
  }
}

export const archiveSourceScript = async(
  info: LX.UserApi.UserApiInfo,
  script: string,
): Promise<SourceArchiveWriteResult> => {
  return await withExternalAccess(
    async(access) => await writeOwnedSourceArchive(access, info, script),
    'failed',
  )
}

export const removeArchivedSourceScript = async(
  info: LX.UserApi.UserApiInfo,
  script: string,
): Promise<SourceArchiveRemoveResult> => {
  return await withExternalAccess(
    async(access) => await removeOwnedSourceArchive(access, info, script),
    'failed',
  )
}
