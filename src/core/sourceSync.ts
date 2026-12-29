import type { ExternalRootAccess } from '@/core/mediaLibrary/ports'
import {
  getSourceArchiveFileName,
  normalizeSourceScript,
  scanArchivedSourceScripts,
} from '@/core/mediaLibrary/sourceArchive'
import { importUserApi } from '@/core/userApi'
import { getUserApiList, getUserApiScript } from '@/utils/data'

export interface ExternalSourceSyncOptions {
  scan: boolean
}

export const syncExternalSourceScripts = async(
  access: ExternalRootAccess,
  options: ExternalSourceSyncOptions,
) => {
  if (options.scan) {
    const scripts = await scanArchivedSourceScripts(access)
    for (const item of scripts) {
      await importUserApi(item.script, { archive: false }).catch(() => {})
    }
  }

  const infos = await getUserApiList()
  for (const info of infos) {
    const script = await getUserApiScript(info.id).catch(() => null)
    if (!script) continue
    const normalized = normalizeSourceScript(script)
    const fileName = getSourceArchiveFileName(info, normalized)
    const current = await access.readText(fileName).catch(() => null)
    if (current === normalized) continue
    await access.writeTextAtomic(fileName, normalized).catch(() => {})
  }
}
