import { Linking, Platform } from 'react-native'
import {
  getPicUrl,
  getLyricInfo,
} from './online'
import { buildMusicDownloadHeaders, resolveDownloadSelection, type DownloadSelection } from './downloadInfo'
import settingState from '@/store/setting/state'
import {
  downloadFile,
  removeMusicDownloadTarget,
  scanMusicDownloadFile,
  stopDownload,
  temporaryDirectoryPath,
} from '@/utils/fs'
import { createDownloadFileName } from '@/utils/download'
import { sizeFormate } from '@/utils'
import { confirmDialog, requestStoragePermission, toast } from '@/utils/tools'
import { writeLyric, writePic, writeMetadata } from '@/utils/localMediaMetadata'
import { buildLyrics } from '@/utils/lrcTools'
import { getManualLibrary, getMediaRepository, getOnlineCache } from '@/core/mediaLibrary/runtime'
import { getCanonicalIdentity, getCanonicalKeyFromIdentity } from '@/core/mediaLibrary/identity'
import { getCanonicalTransferCoordinator } from '@/core/mediaLibrary/transferCoordinator'
import { isRejectedTextContentType } from '@/core/mediaLibrary/audioValidation'
import type { DownloadStaging } from '@/core/mediaLibrary/types'

const AUDIO_EXT_RXP = /\.([a-zA-Z0-9]{2,5})(?:\?|#|$)/

type DownloadTaskStatus = 'waiting' | 'run' | 'error' | 'completed'

export interface DownloadTaskItem {
  id: string
  musicInfo: LX.Music.MusicInfoOnline
  filePath: string
  fileName: string
  quality: LX.Quality
  ext: string
  status: DownloadTaskStatus
  statusText: string
  progress: number
  downloaded: number
  total: number
  speed: string
  errorMessage: string
  manualEntryId: string | null
}

interface DownloadTaskState extends DownloadTaskItem {
  jobId: number | null
}

const downloadingTasks = new Map<string, Promise<string>>()
const downloadTaskStates = new Map<string, DownloadTaskState>()

const getDownloadTaskKey = (musicInfo: LX.Music.MusicInfoOnline, quality?: LX.Quality) => {
  const base = `${musicInfo.source}:${musicInfo.id}`
  return quality ? `${base}:${quality}` : base
}
const notifyDownloadListUpdate = () => {
  global.app_event.downloadListUpdate()
}

const createTaskState = (musicInfo: LX.Music.MusicInfoOnline): DownloadTaskState => ({
  id: getDownloadTaskKey(musicInfo),
  musicInfo,
  filePath: '',
  fileName: '',
  quality: '128k',
  ext: 'mp3',
  status: 'waiting',
  statusText: global.i18n.t('download_start', { name: musicInfo.name }),
  progress: 0,
  downloaded: 0,
  total: 0,
  speed: '',
  errorMessage: '',
  manualEntryId: null,
  jobId: null,
})

const updateTaskState = (taskId: string, state: Partial<DownloadTaskState>) => {
  const prev = downloadTaskStates.get(taskId)
  if (!prev) return
  downloadTaskStates.set(taskId, { ...prev, ...state })
  notifyDownloadListUpdate()
}

export const getDownloadTasks = (): DownloadTaskItem[] => {
  return Array.from(downloadTaskStates.values()).map(({ jobId, ...item }) => ({ ...item }))
}

export const isMusicDownloading = (musicInfo: LX.Music.MusicInfoOnline, quality?: LX.Quality) => {
  if (quality) return downloadingTasks.has(getDownloadTaskKey(musicInfo, quality))
  const prefix = `${getDownloadTaskKey(musicInfo)}:`
  return [...downloadingTasks.keys()].some(key => key === getDownloadTaskKey(musicInfo) || key.startsWith(prefix))
}

export const removeDownloadTask = async(taskId: string, removeFile = false) => {
  const task = downloadTaskStates.get(taskId)
  if (!task) return
  if (removeFile && task.manualEntryId && task.status === 'completed') {
    await (await getManualLibrary()).removeEntry(task.manualEntryId)
  } else if (removeFile && task.status === 'completed' && task.filePath) {
    await removeMusicDownloadTarget(task.filePath)
  }
  if (downloadTaskStates.get(taskId) !== task) return
  downloadTaskStates.delete(taskId)
  if (task.jobId !== null && task.status !== 'completed') {
    stopDownload(task.jobId)
  }
  notifyDownloadListUpdate()
}

const parsePicExtByUrl = (url: string) => {
  const ext = url.match(AUDIO_EXT_RXP)?.[1]?.toLowerCase()
  return ext && ['jpg', 'jpeg', 'png', 'webp'].includes(ext) ? ext : 'jpg'
}

const writeDownloadPic = async(filePath: string, musicInfo: LX.Music.MusicInfoOnline, settings: LX.AppSetting) => {
  if (!settings['download.isEmbedPic']) return

  const picUrl = await getPicUrl({
    musicInfo,
    isRefresh: false,
    allowToggleSource: true,
  })
  if (!picUrl) return

  const picExt = parsePicExtByUrl(picUrl)
  const picPath = `${temporaryDirectoryPath}/download-pic-${Date.now()}-${Math.random().toString(36).slice(2)}.${picExt}`.replace(/\/+/g, '/')
  try {
    const result = await downloadFile(picUrl, picPath).promise
    if (result.statusCode >= 200 && result.statusCode < 300) {
      await writePic(filePath, picPath)
    } else throw new Error(`artwork download failed: ${result.statusCode}`)
  } finally {
    await removeMusicDownloadTarget(picPath).catch(() => {})
  }
}

const writeDownloadLyric = async(filePath: string, musicInfo: LX.Music.MusicInfoOnline, settings: LX.AppSetting) => {
  if (!settings['download.isEmbedLyric']) return

  const lyricInfo = await getLyricInfo({
    musicInfo,
    isRefresh: false,
    allowToggleSource: true,
  })
  const rawlrcInfo = lyricInfo.rawlrcInfo ?? lyricInfo
  if (!rawlrcInfo.lyric) return

  const lyric = buildLyrics(
    rawlrcInfo,
    settings['download.isEmbedLyricAwlrc'],
    settings['download.isEmbedLyricTranslation'],
    settings['download.isEmbedLyricRoma'],
  )
  if (lyric) await writeLyric(filePath, lyric)
}

const writeDownloadMetadata = async(
  filePath: string,
  musicInfo: LX.Music.MusicInfoOnline,
  settings: LX.AppSetting,
  taskId: string,
) => {
  const warnings: string[] = []
  if (!settings['download.writeMetadata'] && !settings['download.isEmbedPic'] && !settings['download.isEmbedLyric']) return warnings

  updateTaskState(taskId, {
    statusText: global.i18n.t('download_write_metadata'),
  })

  if (settings['download.writeMetadata']) {
    await writeMetadata(filePath, {
      name: musicInfo.name,
      singer: musicInfo.singer,
      albumName: musicInfo.meta.albumName,
    }).catch((err: unknown) => {
      console.warn('write download tags failed', err)
      warnings.push(global.i18n.t('download_tags_failed'))
    })
  }
  await writeDownloadPic(filePath, musicInfo, settings).catch(err => {
    console.warn('write download pic failed', err)
    warnings.push(global.i18n.t('download_artwork_failed'))
  })
  await writeDownloadLyric(filePath, musicInfo, settings).catch(err => {
    console.warn('write download lyric failed', err)
    warnings.push(global.i18n.t('download_lyrics_failed'))
  })
  return warnings
}

const ensureAndroidStorageForPublicDownload = async() => {
  if (Platform.OS !== 'android') return

  const result = await requestStoragePermission()
  if (result === true) return

  if (result === false) {
    toast(global.i18n.t('download_permission_denied'), 'long')
    throw new Error(global.i18n.t('download_permission_denied'))
  }

  const openSettings = await confirmDialog({
    title: global.i18n.t('download_permission_blocked_title'),
    message: global.i18n.t('download_permission_blocked_message'),
    confirmButtonText: global.i18n.t('download_go_settings'),
    cancelButtonText: global.i18n.t('dialog_cancel'),
  })
  if (openSettings) {
    await Linking.openSettings()
  }
  throw new Error(global.i18n.t('download_permission_blocked_message'))
}

const runDownloadMusicToLocalLocked = async(
  musicInfo: LX.Music.MusicInfoOnline,
  selection: DownloadSelection,
  settings: LX.AppSetting,
  taskId: string,
) => {
  const assertActive = () => {
    if (!downloadTaskStates.has(taskId)) throw new Error(global.i18n.t('download_cancelled'))
  }
  assertActive()
  await ensureAndroidStorageForPublicDownload()
  if (selection.musicId !== musicInfo.id || selection.source !== musicInfo.source) throw new Error(global.i18n.t('download_failed'))
  if (!global.lx.qualityList[musicInfo.source]?.includes(selection.quality)) throw new Error(global.i18n.t('download_quality_unsupported'))
  const { quality, url, ext: resolvedExt } = Date.now() - selection.resolvedAt > 60_000
    ? await resolveDownloadSelection(musicInfo, selection.quality)
    : selection
  assertActive()
  const baseName = createDownloadFileName(settings['download.fileName'], musicInfo, quality)
  const identity = getCanonicalIdentity(musicInfo, quality)
  const identityKey = getCanonicalKeyFromIdentity(identity)
  const manual = await getManualLibrary()
  const onlineCache = await getOnlineCache()
  const repository = await getMediaRepository()
  const metadata = {
    name: musicInfo.name,
    singer: musicInfo.singer,
    albumName: musicInfo.meta.albumName,
  }

  const existing = await manual.resolveByIdentity(identity)
  if (existing) {
    try {
      const path = existing.filePath
      const existingEntry = existing.manualEntryId ? manual.getEntryById(existing.manualEntryId) : null
      const existingSize = existingEntry?.size ?? 0
      updateTaskState(taskId, {
        filePath: path,
        fileName: path.split(/\/|\\/).at(-1) ?? '',
        quality,
        ext: existingEntry?.ext ?? resolvedExt,
        status: 'completed',
        statusText: global.i18n.t('download_success', { path }),
        progress: 1,
        downloaded: existingSize,
        total: existingSize,
        speed: '',
        errorMessage: '',
        manualEntryId: existing.manualEntryId ?? null,
        jobId: null,
      })
      toast(global.i18n.t('download_success', { path }))
      return path
    } finally {
      existing.release()
    }
  }

  let cacheLease: Awaited<ReturnType<typeof onlineCache.acquire>> = null
  let finalLease: Awaited<ReturnType<typeof manual.acquireEntryLease>> = null
  let promotedCacheKey: string | null = null
  let staging: DownloadStaging | null = null

  try {
    await repository.waitForOnlineWrite(identityKey)
    cacheLease = await onlineCache.acquire(identity).catch(() => null)
    const ext = cacheLease?.ext ?? resolvedExt
    if (cacheLease) promotedCacheKey = cacheLease.key
    staging = await manual.createStagingDownload({
      baseName,
      extension: ext,
      identityKey,
    })
    assertActive()
    updateTaskState(taskId, {
      filePath: staging.audioPath,
      fileName: staging.audioFileName,
      quality,
      ext,
      status: 'waiting',
      statusText: global.i18n.t('download_start', { name: musicInfo.name }),
    })

    let lastProgressTime = Date.now()
    let lastWritten = 0
    let invalidResponse = false
    let downloadedBytes = 0
    let finalSize = 0

    if (cacheLease) {
      finalSize = cacheLease.size
      await manual.copyCachedAudioIntoStaging(staging, cacheLease.filePath)
      cacheLease.release()
      cacheLease = null
      downloadedBytes = finalSize
      lastWritten = finalSize
      updateTaskState(taskId, {
        status: 'run',
        downloaded: finalSize,
        total: finalSize,
        progress: 1,
        statusText: global.i18n.t('download_write_metadata'),
      })
    } else {
      let expectedContentLength = 0
      const job = downloadFile(url, staging.partPath, {
        // iOS 模拟器不支持后台 NSURLSession；App 也未实现后台会话回调，先使用前台下载会话
        background: Platform.OS !== 'ios',
        headers: buildMusicDownloadHeaders(musicInfo),
        progressInterval: 500,
        begin: ({ jobId, contentLength, headers }) => {
          expectedContentLength = contentLength > 0 ? contentLength : 0
          const contentType = Object.entries(headers ?? {}).find(([key]) => key.toLowerCase() === 'content-type')?.[1] ?? ''
          if (isRejectedTextContentType(String(contentType))) {
            stopDownload(jobId)
            invalidResponse = true
          }
          updateTaskState(taskId, {
            jobId,
            status: 'run',
            total: contentLength,
            statusText: global.i18n.t('download_start', { name: musicInfo.name }),
          })
        },
        progress: ({ bytesWritten, contentLength }) => {
          const now = Date.now()
          const timeDiff = Math.max(now - lastProgressTime, 1)
          const byteDiff = Math.max(bytesWritten - lastWritten, 0)
          lastProgressTime = now
          lastWritten = bytesWritten
          const speed = byteDiff > 0 ? `${sizeFormate(byteDiff * 1000 / timeDiff)}/s` : ''
          updateTaskState(taskId, {
            status: 'run',
            downloaded: bytesWritten,
            total: contentLength,
            progress: contentLength > 0 ? bytesWritten / contentLength : 0,
            speed,
            statusText: speed ? `下载中 ${speed}` : '下载中',
          })
        },
      })
      updateTaskState(taskId, { jobId: job.jobId })
      const result = await job.promise
      assertActive()
      if (invalidResponse || result.bytesWritten <= 0) throw new Error(global.i18n.t('download_failed'))
      if (result.statusCode < 200 || result.statusCode >= 300) {
        throw new Error(`download failed: ${result.statusCode}`)
      }
      if (expectedContentLength > 0 && result.bytesWritten !== expectedContentLength) {
        throw new Error(global.i18n.t('download_incomplete'))
      }
      downloadedBytes = result.bytesWritten
      finalSize = result.bytesWritten
      await manual.finalizeStagedAudio(staging)
    }

    assertActive()
    await manual.writeStagingIdentity(staging, identity, metadata, quality)
    assertActive()
    const warnings = await writeDownloadMetadata(staging.audioPath, musicInfo, settings, taskId)
    assertActive()
    const entry = await manual.publishStaging(staging, identity, metadata)
    if (!downloadTaskStates.has(taskId)) {
      await manual.removeEntry(entry.id).catch(() => {})
      throw new Error(global.i18n.t('download_cancelled'))
    }
    if (promotedCacheKey) await onlineCache.remove(promotedCacheKey).catch(() => false)
    finalLease = await manual.acquireEntryLease(entry.id)
    if (!finalLease) throw new Error(global.i18n.t('setting_download_external_unavailable'))
    const finalPath = finalLease.filePath

    if (Platform.OS === 'android') {
      await scanMusicDownloadFile(finalPath)
    }
    assertActive()

    const pendingPublish = entry.status === 'fallback-pending-publish'
      ? global.i18n.t('download_pending_publish')
      : ''
    const message = [
      global.i18n.t('download_success', { path: finalPath }),
      pendingPublish,
      ...warnings,
    ].filter(Boolean).join('\n')
    updateTaskState(taskId, {
      filePath: finalPath,
      fileName: staging.audioFileName,
      status: 'completed',
      statusText: message,
      progress: 1,
      downloaded: finalSize || downloadedBytes,
      total: finalSize || downloadedBytes,
      speed: '',
      errorMessage: [pendingPublish, ...warnings].filter(Boolean).join('\n'),
      manualEntryId: entry.id,
      jobId: null,
    })

    toast(message, warnings.length ? 'long' : 'short')
    return finalPath
  } finally {
    cacheLease?.release()
    finalLease?.release()
    if (staging) await manual.releaseStaging(staging).catch(() => {})
  }
}

const runDownloadMusicToLocal = async(
  musicInfo: LX.Music.MusicInfoOnline,
  selection: DownloadSelection,
  settings: LX.AppSetting,
  taskId: string,
) => {
  const identityKey = getCanonicalKeyFromIdentity(getCanonicalIdentity(musicInfo, selection.quality))
  const transferLeasePromise = getCanonicalTransferCoordinator().acquireManual(identityKey)
  const transferLease = await transferLeasePromise
  try {
    return await runDownloadMusicToLocalLocked(musicInfo, selection, settings, taskId)
  } finally {
    transferLease.release()
  }
}

export const downloadMusicToLocal = async(musicInfo: LX.Music.MusicInfoOnline, selection: DownloadSelection) => {
  const taskKey = getDownloadTaskKey(musicInfo, selection.quality)
  const downloadingTask = downloadingTasks.get(taskKey)
  if (downloadingTask) return downloadingTask

  downloadTaskStates.set(taskKey, {
    ...createTaskState(musicInfo),
    id: taskKey,
    quality: selection.quality,
  })
  notifyDownloadListUpdate()
  toast(global.i18n.t('download_start', { name: musicInfo.name }))

  const task = runDownloadMusicToLocal(musicInfo, selection, { ...settingState.setting }, taskKey)
    .catch((err: any) => {
      updateTaskState(taskKey, {
        status: 'error',
        statusText: err?.message || global.i18n.t('download_failed'),
        errorMessage: err?.message || global.i18n.t('download_failed'),
        speed: '',
        jobId: null,
      })
      throw err
    })
    .finally(() => {
      downloadingTasks.delete(taskKey)
    })
  downloadingTasks.set(taskKey, task)
  return task
}
