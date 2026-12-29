import RNFS from 'react-native-fs'
import { Platform } from 'react-native'
import { ensureMusicDownloadDirectory } from '@/utils/fs'
import type { MediaFileStat, MediaFileSystem } from './ports'

const normalizePath = (path: string) => {
  if (path.startsWith('file://')) {
    try {
      return decodeURIComponent(path.slice('file://'.length))
    } catch {
      return path.slice('file://'.length)
    }
  }
  return path.replace(/\/+/g, '/').replace(/\/$/, '') || '/'
}

const toMtime = (value: Date | string | number | undefined | null) => {
  if (value instanceof Date) return value.getTime()
  if (typeof value === 'number') return value
  if (typeof value === 'string') {
    const parsed = Date.parse(value)
    return Number.isNaN(parsed) ? 0 : parsed
  }
  return 0
}

export class ReactNativeMediaFileSystem implements MediaFileSystem {
  async getSandboxLibraryRoot(savePath?: string) {
    return normalizePath(await ensureMusicDownloadDirectory(savePath))
  }

  async getAppSupportRoot() {
    if (Platform.OS === 'ios') return normalizePath(`${RNFS.LibraryDirectoryPath}/Application Support/lxmusic`)
    return normalizePath(`${RNFS.DocumentDirectoryPath}/.lxmusic`)
  }

  async getOnlineCacheRoot() {
    return normalizePath(`${RNFS.CachesDirectoryPath}/lxmusic/online`)
  }

  async exists(path: string) {
    return RNFS.exists(normalizePath(path))
  }

  async stat(path: string): Promise<MediaFileStat> {
    const normalized = normalizePath(path)
    const value = await RNFS.stat(normalized)
    return {
      name: value.name ?? normalized.split('/').at(-1) ?? normalized,
      path: normalizePath(value.path ?? normalized),
      size: Number(value.size) || 0,
      isFile: value.isFile(),
      isDirectory: value.isDirectory(),
      mtime: toMtime(value.mtime),
    }
  }

  async mkdirp(path: string) {
    const normalized = normalizePath(path)
    if (await RNFS.exists(normalized)) return
    const parts = normalized.split('/').filter(Boolean)
    let current = normalized.startsWith('/') ? '' : parts.shift()!
    for (const part of parts) {
      current = `${current}/${part}`
      if (!await RNFS.exists(current)) await RNFS.mkdir(current)
    }
  }

  async readText(path: string) {
    const normalized = normalizePath(path)
    if (!await RNFS.exists(normalized)) return null
    return RNFS.readFile(normalized, 'utf8')
  }

  async writeText(path: string, value: string) {
    const normalized = normalizePath(path)
    const parent = normalized.slice(0, normalized.lastIndexOf('/'))
    if (parent) await this.mkdirp(parent)
    await RNFS.writeFile(normalized, value, 'utf8')
  }

  async readPrefix(path: string, maxBytes: number) {
    const base64 = await RNFS.read(normalizePath(path), maxBytes, 0, 'base64')
    return new Uint8Array(Buffer.from(base64, 'base64'))
  }

  async move(path: string, targetPath: string) {
    const source = normalizePath(path)
    const target = normalizePath(targetPath)
    const parent = target.slice(0, target.lastIndexOf('/'))
    if (parent) await this.mkdirp(parent)
    await RNFS.moveFile(source, target)
  }

  async copy(path: string, targetPath: string) {
    const source = normalizePath(path)
    const target = normalizePath(targetPath)
    const parent = target.slice(0, target.lastIndexOf('/'))
    if (parent) await this.mkdirp(parent)
    await RNFS.copyFile(source, target)
  }

  async unlink(path: string) {
    const normalized = normalizePath(path)
    if (await RNFS.exists(normalized)) await RNFS.unlink(normalized)
  }

  async readDir(path: string): Promise<MediaFileStat[]> {
    const normalized = normalizePath(path)
    if (!await RNFS.exists(normalized)) return []
    const items = await RNFS.readDir(normalized)
    return items.map(item => ({
      name: item.name,
      path: normalizePath(item.path),
      size: Number(item.size) || 0,
      isFile: item.isFile(),
      isDirectory: item.isDirectory(),
      mtime: toMtime(item.mtime),
    }))
  }

  async getAvailableBytes() {
    try {
      const info = await RNFS.getFSInfo()
      return typeof info.freeSpace === 'number' ? info.freeSpace : null
    } catch {
      return null
    }
  }
}
