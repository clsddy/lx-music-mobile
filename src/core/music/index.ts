// if (targetSong.key) { // 如果是已下载的歌曲
//   const filePath = path.join(appSetting['download.savePath'], targetSong.metadata.fileName)
//   // console.log(filePath)

import {
  getMusicUrlInfo as getOnlineMusicUrlInfo,
  getPicUrl as getOnlinePicUrl,
  getLyricInfo as getOnlineLyricInfo,
} from './online'
import {
  getMusicUrlInfo as getDownloadMusicUrlInfo,
  getPicUrl as getDownloadPicUrl,
  getLyricInfo as getDownloadLyricInfo,
} from './download'
import {
  getMusicUrlInfo as getLocalMusicUrlInfo,
  getPicUrl as getLocalPicUrl,
  getLyricInfo as getLocalLyricInfo,
} from './local'
import { getPlayQuality } from './utils'
import settingState from '@/store/setting/state'
import { getMediaRepository } from '@/core/mediaLibrary/runtime'
import type { MediaLease } from '@/core/mediaLibrary/types'
import { takePendingManualLease } from '@/core/player/manualLeaseHandoff'

export interface CoreMusicUrlInfo {
  url: string
  quality: LX.Quality | null
  lease?: MediaLease
}

const resolveRepositoryOnline = async({
  musicInfo,
  quality,
}: {
  musicInfo: LX.Music.MusicInfoOnline
  quality?: LX.Quality
}): Promise<CoreMusicUrlInfo | null> => {
  const targetQuality = quality ?? getPlayQuality(settingState.setting['player.playQuality'], musicInfo)
  const repository = await getMediaRepository()
  const resolved = await repository.resolveOnline(musicInfo, targetQuality)
  if (!resolved) return null
  return {
    url: resolved.filePath,
    quality: resolved.quality,
    lease: resolved,
  }
}

const resolveRepositoryForMusic = async(
  musicInfo: LX.Music.MusicInfo | LX.Download.ListItem,
): Promise<CoreMusicUrlInfo | null> => {
  if ('progress' in musicInfo) {
    return resolveRepositoryOnline({
      musicInfo: musicInfo.metadata.musicInfo,
      quality: musicInfo.metadata.quality,
    })
  }
  if (musicInfo.source === 'local') {
    const repository = await getMediaRepository()
    const manualEntryId = musicInfo.meta.manualEntryId
    if (manualEntryId) {
      const pendingLease = takePendingManualLease(musicInfo)
      if (pendingLease) {
        return {
          url: pendingLease.filePath,
          quality: pendingLease.quality,
          lease: pendingLease,
        }
      }
      const resolved = await repository.resolveManualEntry(manualEntryId)
      if (!resolved) throw new Error('Manual media is unavailable')
      return {
        url: resolved.filePath,
        quality: resolved.quality,
        lease: resolved,
      }
    }
    const resolved = await repository.resolveLocalPath(musicInfo.meta.filePath)
    if (!resolved) return null
    return {
      url: resolved.filePath,
      quality: null,
      lease: resolved,
    }
  }
  return resolveRepositoryOnline({ musicInfo })
}


export const getMusicUrl = async({
  musicInfo,
  quality,
  isRefresh = false,
  onToggleSource,
  allowToggleSource,
}: {
  musicInfo: LX.Music.MusicInfo | LX.Download.ListItem
  isRefresh?: boolean
  quality?: LX.Quality
  onToggleSource?: (musicInfo?: LX.Music.MusicInfoOnline) => void
  allowToggleSource?: boolean
}): Promise<string> => {
  return getMusicUrlInfo({ musicInfo, quality, isRefresh, onToggleSource, allowToggleSource }).then(({ url, lease }) => {
    lease?.release()
    return url
  })
}

export const getMusicUrlInfo = async({
  musicInfo,
  quality,
  isRefresh = false,
  onToggleSource,
  allowToggleSource,
  claimPlayback = false,
  replacingRemoteLease,
}: {
  musicInfo: LX.Music.MusicInfo | LX.Download.ListItem
  isRefresh?: boolean
  quality?: LX.Quality
  onToggleSource?: (musicInfo?: LX.Music.MusicInfoOnline) => void
  allowToggleSource?: boolean
  claimPlayback?: boolean
  replacingRemoteLease?: MediaLease
}): Promise<CoreMusicUrlInfo> => {
  const repositoryResult = await resolveRepositoryForMusic(musicInfo)
  if (repositoryResult) return repositoryResult
  if ('progress' in musicInfo) {
    const result = await getDownloadMusicUrlInfo({ musicInfo, isRefresh, onToggleSource, allowToggleSource })
    const resolvedQuality = result.quality ?? musicInfo.metadata.quality
    if (claimPlayback && resolvedQuality) {
      const repository = await getMediaRepository()
      const playback = await repository.resolvePlayback(
        musicInfo.metadata.musicInfo,
        resolvedQuality,
        result.url,
        replacingRemoteLease,
      )
      if (playback.type === 'resolved') {
        return {
          url: playback.media.filePath,
          quality: playback.media.quality,
          lease: playback.media,
        }
      }
      return { url: result.url, quality: resolvedQuality, lease: playback.lease }
    }
    return result
  } else if (musicInfo.source == 'local') {
    return getLocalMusicUrlInfo({ musicInfo, isRefresh, onToggleSource, allowToggleSource })
  } else {
    const result = await getOnlineMusicUrlInfo({ musicInfo, isRefresh, quality, onToggleSource, allowToggleSource })
    const resolvedMusicInfo = result.musicInfo ?? musicInfo
    const resolvedQuality = result.quality ?? quality ??
      getPlayQuality(settingState.setting['player.playQuality'], resolvedMusicInfo)
    if (resolvedQuality) {
      if (claimPlayback) {
        const repository = await getMediaRepository()
        const playback = await repository.resolvePlayback(
          resolvedMusicInfo,
          resolvedQuality,
          result.url,
          replacingRemoteLease,
        )
        if (playback.type === 'resolved') {
          return {
            url: playback.media.filePath,
            quality: playback.media.quality ?? resolvedQuality,
            lease: playback.media,
          }
        }
        return { url: result.url, quality: resolvedQuality, lease: playback.lease }
      }
      const resolved = await resolveRepositoryOnline({
        musicInfo: resolvedMusicInfo,
        quality: resolvedQuality,
      })
      if (resolved) return resolved
    }
    return { url: result.url, quality: result.quality }
  }
}

export const getPicPath = async({
  musicInfo,
  isRefresh = false,
  listId,
  onToggleSource,
}: {
  musicInfo: LX.Music.MusicInfo | LX.Download.ListItem
  listId?: string | null
  isRefresh?: boolean
  onToggleSource?: (musicInfo?: LX.Music.MusicInfoOnline) => void
}): Promise<string> => {
  if ('progress' in musicInfo) {
    return getDownloadPicUrl({ musicInfo, isRefresh, listId, onToggleSource })
  } else if (musicInfo.source == 'local') {
    return getLocalPicUrl({ musicInfo, isRefresh, listId, onToggleSource })
  } else {
    return getOnlinePicUrl({ musicInfo, isRefresh, listId, onToggleSource })
  }
}

export const getLyricInfo = async({
  musicInfo,
  isRefresh = false,
  onToggleSource,
}: {
  musicInfo: LX.Music.MusicInfo | LX.Download.ListItem
  isRefresh?: boolean
  onToggleSource?: (musicInfo?: LX.Music.MusicInfoOnline) => void
}): Promise<LX.Player.LyricInfo> => {
  if ('progress' in musicInfo) {
    return getDownloadLyricInfo({ musicInfo, isRefresh, onToggleSource })
  } else if (musicInfo.source == 'local') {
    return getLocalLyricInfo({ musicInfo, isRefresh, onToggleSource })
  } else {
    return getOnlineLyricInfo({ musicInfo, isRefresh, onToggleSource })
  }
}
