import type { ExternalRootAccess } from '@/core/mediaLibrary/ports'
import {
  removeOwnedSourceArchiveByHash,
  scanArchivedSourceScripts,
  writeOwnedSourceArchive,
} from '@/core/mediaLibrary/sourceArchive'
import {
  getPendingSourceArchiveRemovals,
  removePendingSourceArchiveRemoval,
} from '@/core/mediaLibrary/sourceArchiveState'
import { enqueueUserApiOperation, importUserApiInQueue, MAX_USER_API_COUNT } from '@/core/userApi'
import { getUserApiList, getUserApiScript } from '@/utils/data'

export interface ExternalSourceSyncOptions {
  scan: boolean
}

export const syncExternalSourceScripts = async(
  access: ExternalRootAccess,
  options: ExternalSourceSyncOptions,
) => {
  await enqueueUserApiOperation(async() => {
    const pendingRemovals = await getPendingSourceArchiveRemovals()
    for (const entry of pendingRemovals) {
      const result = await removeOwnedSourceArchiveByHash(access, entry.fileName, entry.sourceHash)
      if (result === 'failed') throw new Error('Pending source archive cleanup failed')
      await removePendingSourceArchiveRemoval(entry.fileName)
    }

    let infos = await getUserApiList()
    if (options.scan) {
      const scripts = await scanArchivedSourceScripts(access)
      for (const item of scripts) {
        if (infos.length >= MAX_USER_API_COUNT) break
        const imported = await importUserApiInQueue(item.script, { archive: false })
        if (!infos.some(info => info.id === imported.id)) infos = [...infos, imported]
      }
    }

    for (const info of infos) {
      const script = await getUserApiScript(info.id)
      if (!script) continue
      const result = await writeOwnedSourceArchive(access, info, script)
      if (result === 'failed') throw new Error('Source archive backfill failed')
    }
  })
}
