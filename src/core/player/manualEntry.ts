import { LIST_IDS } from '@/config/constant'
import { getManualLibrary } from '@/core/mediaLibrary'
import { addTempPlayList } from './tempPlayList'
import { playNext } from './player'

export type ManualEntryPlaybackResult =
  | { ok: true }
  | { ok: false, reason: 'missing' | 'unavailable' }

export const playManualEntry = async(entryId: string): Promise<ManualEntryPlaybackResult> => {
  const manual = await getManualLibrary()
  const entry = manual.getEntryById(entryId)
  if (!entry) return { ok: false, reason: 'missing' }

  const lease = await manual.acquireEntryLease(entryId)
  if (!lease) return { ok: false, reason: 'unavailable' }

  try {
    const path = lease.filePath
    addTempPlayList([{
      listId: LIST_IDS.PLAY_LATER,
      isTop: true,
      musicInfo: {
        id: path,
        name: entry.name,
        singer: entry.singer,
        source: 'local',
        interval: null,
        meta: {
          albumName: entry.albumName,
          filePath: path,
          songId: path,
          picUrl: '',
          ext: entry.ext,
          manualEntryId: entry.id,
        },
      },
    }], false)
  } finally {
    lease.release()
  }

  await playNext().catch(() => {})
  return { ok: true }
}
