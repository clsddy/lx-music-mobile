import RNFS from 'react-native-fs'
import { NativeModules } from 'react-native'
import pako from 'pako'
import settingState from '@/store/setting/state'

export interface FileType {
  name: string
  path: string
  size: number
  isDirectory: boolean
  isFile: boolean
  lastModified: number
  mimeType?: string | null
  canRead: boolean
}

export interface OpenDocumentOptions {
  extTypes?: string[]
  toPath?: string
}

interface OpenDocumentResult extends FileType {
  data?: string
}

export type Encoding = 'utf8' | 'ascii' | 'base64'
export type HashAlgorithm = 'md5' | 'sha1' | 'sha224' | 'sha256' | 'sha384' | 'sha512'

const unsupportedError = (feature: string) => new Error(`${feature} is not supported on ios`)
const { FilePickerModule } = NativeModules
export const isSystemFileSelectorSupported = typeof FilePickerModule?.openDocument == 'function'
export const isManagedFolderSupported = false

const audioMimeTypeMap: Record<string, string> = {
  mp3: 'audio/mpeg',
  flac: 'audio/flac',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
}

const normalizePath = (path: string) => {
  if (!path.startsWith('file://')) return path
  const filePath = path.slice('file://'.length)
  try {
    return decodeURIComponent(filePath)
  } catch {
    return filePath
  }
}

const getName = (path: string) => {
  const normalizedPath = normalizePath(path)
  return normalizedPath.split('/').pop() ?? normalizedPath
}

const extnameRaw = (name: string) => name.lastIndexOf('.') > 0 ? name.substring(name.lastIndexOf('.') + 1) : ''
const getMimeType = (path: string) => {
  const ext = extnameRaw(getName(path)).toLowerCase()
  return audioMimeTypeMap[ext] ?? null
}

const toFileType = (path: string, size: number, isDirectory: boolean, lastModified?: Date | string | number | null): FileType => ({
  name: getName(path),
  path: normalizePath(path),
  size,
  isDirectory,
  isFile: !isDirectory,
  lastModified: lastModified ? new Date(lastModified).getTime() : Date.now(),
  mimeType: getMimeType(path),
  canRead: true,
})

const gzipBuffer = (buffer: Buffer | Uint8Array) => Buffer.from(pako.gzip(buffer))
const unGzipBuffer = (buffer: Buffer | Uint8Array) => Buffer.from(pako.ungzip(buffer))

export const extname = extnameRaw

export const temporaryDirectoryPath = RNFS.CachesDirectoryPath
export const externalStorageDirectoryPath = RNFS.DocumentDirectoryPath
export const privateStorageDirectoryPath = RNFS.DocumentDirectoryPath

export const getExternalStoragePaths = async(_is_removable?: boolean) => [RNFS.DocumentDirectoryPath]

export const selectManagedFolder = async(_isPersist: boolean = false): Promise<FileType> => {
  throw unsupportedError('Folder selection')
}
export const selectFile = async(options: OpenDocumentOptions): Promise<OpenDocumentResult> => {
  if (!isSystemFileSelectorSupported) throw unsupportedError('File selection')
  return FilePickerModule.openDocument(options) as Promise<OpenDocumentResult>
}
export const removeManagedFolder = async(_path: string) => {
  throw unsupportedError('Managed folder removal')
}
export const getManagedFolders = async(): Promise<string[]> => []
export const getPersistedUriList = async(): Promise<string[]> => []

export const readDir = async(path: string): Promise<FileType[]> => {
  const list = await RNFS.readDir(normalizePath(path))
  return list.map(item => toFileType(item.path, Number(item.size), item.isDirectory(), item.mtime))
}

export const unlink = async(path: string) => {
  const normalizedPath = normalizePath(path)
  const exists = await RNFS.exists(normalizedPath)
  if (!exists) return
  return RNFS.unlink(normalizedPath)
}

export const mkdir = async(path: string) => RNFS.mkdir(normalizePath(path))

export const stat = async(path: string): Promise<FileType> => {
  const info = await RNFS.stat(normalizePath(path))
  return toFileType(info.path, Number(info.size), info.isDirectory(), info.mtime)
}
export const hash = async(path: string, algorithm: HashAlgorithm) => RNFS.hash(normalizePath(path), algorithm)

export const readFile = async(path: string, encoding: Encoding = 'utf8') => RNFS.readFile(normalizePath(path), encoding)

export const moveFile = async(fromPath: string, toPath: string) => RNFS.moveFile(normalizePath(fromPath), normalizePath(toPath))
export const gzipFile = async(fromPath: string, toPath: string) => {
  const source = await RNFS.readFile(normalizePath(fromPath), 'base64')
  const compressed = gzipBuffer(Buffer.from(source, 'base64')).toString('base64')
  return RNFS.writeFile(normalizePath(toPath), compressed, 'base64')
}
export const unGzipFile = async(fromPath: string, toPath: string) => {
  const source = await RNFS.readFile(normalizePath(fromPath), 'base64')
  const uncompressed = unGzipBuffer(Buffer.from(source, 'base64')).toString('base64')
  return RNFS.writeFile(normalizePath(toPath), uncompressed, 'base64')
}
export const gzipString = async(data: string, _encoding: Encoding = 'utf8') => gzipBuffer(Buffer.from(data, 'utf8')).toString('base64')
export const unGzipString = async(data: string, _encoding: Encoding = 'utf8') => unGzipBuffer(Buffer.from(data, 'base64')).toString('utf8')

export const existsFile = async(path: string) => RNFS.exists(normalizePath(path))

export const rename = async(path: string, name: string) => {
  const normalizedPath = normalizePath(path)
  const parent = normalizedPath.slice(0, normalizedPath.lastIndexOf('/'))
  const target = `${parent}/${name}`
  await RNFS.moveFile(normalizedPath, target)
  return target
}

export const writeFile = async(path: string, data: string, encoding: Encoding = 'utf8') => RNFS.writeFile(normalizePath(path), data, encoding)

export const appendFile = async(path: string, data: string, encoding: Encoding = 'utf8') => RNFS.appendFile(normalizePath(path), data, encoding)

export const downloadFile = (url: string, path: string, options: Omit<RNFS.DownloadFileOptions, 'fromUrl' | 'toFile'> = {}) => {
  if (!options.headers) {
    options.headers = {
      'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile',
    }
  }
  return RNFS.downloadFile({
    fromUrl: url,
    toFile: normalizePath(path),
    ...options,
  })
}

export const stopDownload = (jobId: number) => {
  RNFS.stopDownload(jobId)
}

// Pride-lee 的"下载到本地"功能依赖下面这些导出；Android 实现在 fs.ts，这里是与 fs.ts 签名一致的 iOS 版本。
// iOS 没有公共 Download 目录，默认保存到沙盒 Documents/download/lxmusic（Info.plist 已开 UIFileSharingEnabled，可在"文件"App 中查看）。
const MUSIC_DOWNLOAD_APP_FOLDER = 'lxmusic'

export const getMusicDownloadDirectoryPath = (savePath = settingState.setting['download.savePath']): string => {
  const customPath = savePath?.trim()
  if (customPath) return normalizePath(customPath).replace(/\/+/g, '/')
  return `${privateStorageDirectoryPath}/download/${MUSIC_DOWNLOAD_APP_FOLDER}`.replace(/\/+/g, '/')
}

export const ensureMusicDownloadDirectory = async(savePath?: string): Promise<string> => {
  const dir = getMusicDownloadDirectoryPath(savePath)
  if (!(await RNFS.exists(dir))) {
    await RNFS.mkdir(dir)
  }
  return dir
}

export const existsMusicDownloadTarget = async(path: string): Promise<boolean> => {
  return RNFS.exists(normalizePath(path))
}

export interface MusicDownloadDirItem {
  name: string
  path: string
  isFile: boolean
  size: number
}

export const readMusicDownloadDirectory = async(): Promise<MusicDownloadDirItem[]> => {
  const dir = getMusicDownloadDirectoryPath()
  if (!(await RNFS.exists(dir))) return []
  const list = await RNFS.readDir(dir)
  return list
    .filter(item => item.isFile() && Object.prototype.hasOwnProperty.call(audioMimeTypeMap, extnameRaw(item.name).toLowerCase()))
    .map(item => ({
      name: item.name,
      path: item.path,
      isFile: true,
      size: typeof item.size === 'number' ? item.size : Number(item.size) || 0,
    }))
}

// 媒体库扫描是 Android 概念，iOS 不需要
export const scanMusicDownloadFile = async(_path: string): Promise<void> => {}

export const removeMusicDownloadTarget = async(path: string): Promise<void> => {
  if (!(await RNFS.exists(normalizePath(path)))) return
  await RNFS.unlink(normalizePath(path))
}
