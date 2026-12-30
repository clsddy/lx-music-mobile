import { LIST_IDS } from '@/config/constant'
import { getManualLibrary } from '@/core/mediaLibrary'
import { addTempPlayList } from './tempPlayList'
import { playNext } from './player'
import { attachPendingManualLease, cancelPendingManualLease } from './manualLeaseHandoff'

export type ManualEntryPlaybackResult =
  | { ok: true }
  | { ok: false, reason: 'missing' | 'unavailable' }

export const playManualEntry = async(entryId: string): Promise<ManualEntryPlaybackResult> => {
  const manual = await getManualLibrary()
  const entry = manual.getEntryById(entryId)
  if (!entry) return { ok: false, reason: 'missing' }

  const lease = await manual.acquireEntryLease(entryId)
  if (!lease) return { ok: false, reason: 'unavailable' }

  let musicInfo: LX.Music.MusicInfoLocal
  let handedOff = false
  try {
    const path = lease.filePath
    musicInfo = {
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
    }
    addTempPlayList([{
      listId: LIST_IDS.PLAY_LATER,
      isTop: true,
      musicInfo,
    }], false)
    attachPendingManualLease(musicInfo, lease)
    handedOff = true
  } finally {
    if (!handedOff) lease.release()
  }

  try {
    await playNext()
  } catch {
    cancelPendingManualLease(musicInfo)
    return { ok: false, reason: 'unavailable' }
  }
  return { ok: true }
}
