import { storageDataPrefix } from '@/config/constant'
import { getData, saveData } from '@/plugins/storage'

export interface PendingSourceArchiveRemoval {
  fileName: string
  sourceHash: string
}

export const getPendingSourceArchiveRemovals = async(): Promise<PendingSourceArchiveRemoval[]> => {
  const value = await getData<unknown>(storageDataPrefix.pendingSourceArchiveRemovals)
  if (!Array.isArray(value)) return []
  return value.filter((item): item is PendingSourceArchiveRemoval => {
    if (!item || typeof item !== 'object') return false
    const entry = item as Partial<PendingSourceArchiveRemoval>
    return typeof entry.fileName === 'string' && entry.fileName.length > 0 &&
      typeof entry.sourceHash === 'string' && /^[0-9a-f]{64}$/.test(entry.sourceHash)
  })
}

export const addPendingSourceArchiveRemoval = async(fileName: string, sourceHash: string) => {
  const list = await getPendingSourceArchiveRemovals()
  const next = list.filter(item => item.fileName !== fileName)
  next.push({ fileName, sourceHash })
  await saveData(storageDataPrefix.pendingSourceArchiveRemovals, next)
}

export const removePendingSourceArchiveRemoval = async(fileName: string) => {
  const list = await getPendingSourceArchiveRemovals()
  const next = list.filter(item => item.fileName !== fileName)
  if (next.length === list.length) return
  await saveData(storageDataPrefix.pendingSourceArchiveRemovals, next)
}
