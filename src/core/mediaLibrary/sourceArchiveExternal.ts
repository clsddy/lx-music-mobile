import { createDocumentFolderBackend } from '@/utils/nativeModules/documentFolder'
import type { ExternalRootAccess } from './ports'
import { getSourceArchiveFileName, normalizeSourceScript } from './sourceArchive'

const withExternalAccess = async(operation: (access: ExternalRootAccess) => Promise<void>) => {
  const backend = createDocumentFolderBackend()
  if (!backend) return false
  let access: Awaited<ReturnType<typeof backend.beginAccess>>
  try {
    access = await backend.beginAccess()
  } catch {
    return false
  }
  try {
    await operation(access)
    return true
  } finally {
    await access.release().catch(() => {})
  }
}

export const archiveSourceScript = async(info: LX.UserApi.UserApiInfo, script: string) => {
  const normalized = normalizeSourceScript(script)
  const fileName = getSourceArchiveFileName(info, normalized)
  return withExternalAccess(async(access) => {
    const current = await access.readText(fileName).catch(() => null)
    if (current === normalized) return
    await access.writeTextAtomic(fileName, normalized)
  }).catch(() => false)
}

export const removeArchivedSourceScript = async(info: LX.UserApi.UserApiInfo, script: string) => {
  const normalized = normalizeSourceScript(script)
  const fileName = getSourceArchiveFileName(info, normalized)
  return withExternalAccess(async(access) => {
    const current = await access.readText(fileName).catch(() => null)
    if (current == null) return
    await access.removeItems([fileName])
  }).catch(() => false)
}
