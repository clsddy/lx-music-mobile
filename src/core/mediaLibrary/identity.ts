import { extname } from '@/utils/fs'
import { sha256Hex } from '@/utils/sha256'
import type { CanonicalIdentity, MediaSidecarMetadata, SidecarGroup } from './types'

const QUALITIES = new Set<LX.Quality>([
  '128k', '192k', '320k', 'flac', 'flac24bit', 'hires', 'atmos', 'atmos_plus', 'master',
])

export const AUDIO_EXTENSIONS = new Set(['mp3', 'flac', 'wav', 'ogg', 'm4a', 'aac', 'ape'])

export const isAudioFileName = (name: string) => AUDIO_EXTENSIONS.has(extname(name).toLowerCase())

export const getAudioExtension = (nameOrPath: string) => extname(nameOrPath.split(/[?#]/)[0]).toLowerCase()

export const normalizeExtension = (extension: string) => {
  const value = extension.replace(/^\./, '').toLowerCase()
  return AUDIO_EXTENSIONS.has(value) ? value : 'mp3'
}

export const getCanonicalKeyFromIdentity = (identity: CanonicalIdentity) => {
  return `${identity.source}:${identity.musicId}:${identity.quality}`
}

export const getCanonicalIdentity = (musicInfo: LX.Music.MusicInfoOnline, quality: LX.Quality): CanonicalIdentity => ({
  source: musicInfo.source,
  musicId: String(musicInfo.id),
  quality,
})

export const getCanonicalKey = (musicInfo: LX.Music.MusicInfoOnline, quality: LX.Quality) => {
  return getCanonicalKeyFromIdentity(getCanonicalIdentity(musicInfo, quality))
}

export const getCacheRelativePath = (key: string, extension: string) => {
  const hash = sha256Hex(key)
  return `${hash.slice(0, 2)}/${hash}.${normalizeExtension(extension)}`
}

export const getStableSidecarToken = (key: string) => sha256Hex(key).slice(0, 12)

export const createSidecarGroup = (audioFileName: string, key: string): Required<Pick<SidecarGroup, 'metadata' | 'lyric'>> & { covers: string[] } => {
  const index = audioFileName.lastIndexOf('.')
  const baseName = index > 0 ? audioFileName.substring(0, index) : audioFileName
  return {
    metadata: `${audioFileName}.lxmeta.json`,
    lyric: `${baseName}.${getStableSidecarToken(key)}.lrc`,
    covers: [],
  }
}

export const isSafeRelativePath = (value: string) => {
  if (!value || value.startsWith('/') || value.includes('\\') || value.includes('\0')) return false
  return value.split('/').every(part => part && part !== '.' && part !== '..')
}

export const parseCanonicalIdentity = (value: unknown): CanonicalIdentity | null => {
  if (!value || typeof value !== 'object') return null
  const data = value as Partial<CanonicalIdentity>
  if (typeof data.source !== 'string' || !['wy', 'kg', 'kw', 'tx', 'mg'].includes(data.source)) return null
  if (typeof data.musicId !== 'string' || !data.musicId) return null
  if (typeof data.quality !== 'string' || !QUALITIES.has(data.quality as LX.Quality)) return null
  return {
    source: data.source as LX.OnlineSource,
    musicId: data.musicId,
    quality: data.quality as LX.Quality,
  }
}

export const parseSidecarGroup = (value: unknown): SidecarGroup | null => {
  if (!value || typeof value !== 'object') return null
  const data = value as SidecarGroup
  const result: SidecarGroup = {}
  if (typeof data.metadata === 'string' && isSafeRelativePath(data.metadata)) result.metadata = data.metadata
  if (typeof data.lyric === 'string' && isSafeRelativePath(data.lyric)) result.lyric = data.lyric
  if (Array.isArray(data.covers)) {
    const covers = data.covers.filter((item): item is string => typeof item === 'string' && isSafeRelativePath(item))
    if (covers.length) result.covers = covers
  }
  return Object.keys(result).length ? result : null
}

export const parseMediaSidecarMetadata = (value: string): MediaSidecarMetadata | null => {
  try {
    const data = JSON.parse(value) as Partial<MediaSidecarMetadata>
    if (!data || typeof data !== 'object') return null
    if (data.schemaVersion != null && data.schemaVersion !== 1) return null
    const name = typeof data.name === 'string' ? data.name : ''
    const singer = typeof data.singer === 'string' ? data.singer : ''
    const albumName = typeof data.albumName === 'string' ? data.albumName : ''
    const identity = parseCanonicalIdentity(data.identity) ?? undefined
    const result: MediaSidecarMetadata = {
      schemaVersion: 1,
      name,
      singer,
      albumName,
    }
    if (identity) result.identity = identity
    if (typeof data.key === 'string' && data.key) result.key = data.key
    if (typeof data.requestedQuality === 'string' && QUALITIES.has(data.requestedQuality as LX.Quality)) {
      result.requestedQuality = data.requestedQuality as LX.Quality
    }
    if (typeof data.actualQuality === 'string' && QUALITIES.has(data.actualQuality as LX.Quality)) {
      result.actualQuality = data.actualQuality as LX.Quality
    }
    const sidecarGroup = parseSidecarGroup(data.sidecarGroup)
    if (sidecarGroup) result.sidecarGroup = sidecarGroup
    if (typeof data.createdAt === 'number') result.createdAt = data.createdAt
    if (typeof data.completedAt === 'number') result.completedAt = data.completedAt
    return result
  } catch {
    return null
  }
}

export const encodeMediaSidecarMetadata = (metadata: MediaSidecarMetadata) => JSON.stringify(metadata)

export const legacyMetadataSidecarName = (audioFileName: string) => `${audioFileName}.lxmeta.json`
export const legacyLyricSidecarName = (audioFileName: string) => {
  const index = audioFileName.lastIndexOf('.')
  return `${index > 0 ? audioFileName.substring(0, index) : audioFileName}.lrc`
}
