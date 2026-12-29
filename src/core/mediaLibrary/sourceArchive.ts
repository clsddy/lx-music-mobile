import { sha256Hex } from '@/utils/sha256'
import type { ExternalRootAccess } from './ports'

export const SOURCE_ARCHIVE_SCAN_PAGE_SIZE = 100
export const SOURCE_ARCHIVE_MAX_BYTES = 9_000_000

export interface ArchivedSourceScript {
  fileName: string
  script: string
}

export type SourceArchiveWriteResult = 'written' | 'unchanged' | 'conflict' | 'failed'
export type SourceArchiveRemoveResult = 'removed' | 'absent' | 'conflict' | 'failed'

const sourceFilePattern = /\.js$/i
const managedSourceFilePattern = /^lx-source-.+-([0-9a-f]{12})\.js$/

export const normalizeSourceScript = (script: string) => script.replace(/^\uFEFF/, '')

export const hasSourceScriptHeader = (script: string) => {
  return /^\/\*[\s\S]+?\*\//.test(normalizeSourceScript(script))
}

const safeSourceName = (name: string) => {
  const sanitized = Array.from(name.trim()).map((char) => {
    const codePoint = char.codePointAt(0) ?? 0
    if (codePoint <= 0x1f || codePoint === 0x7f || /[\\/:*?"<>|\s]/.test(char)) return '_'
    return char
  }).join('').replace(/^\.+/, '_').slice(0, 80)
  return sanitized || 'user_api'
}

export const getSourceArchiveFileName = (
  info: Pick<LX.UserApi.UserApiInfo, 'id' | 'name'>,
  script: string,
) => {
  const hash = sha256Hex(normalizeSourceScript(script)).slice(0, 12)
  return `lx-source-${safeSourceName(info.name || info.id)}-${hash}.js`
}

const isOwnedManagedArchive = (fileName: string, script: string) => {
  if (!fileName.startsWith('lx-source-')) return true
  const match = managedSourceFilePattern.exec(fileName)
  if (!match) return false
  return sha256Hex(script).slice(0, 12) === match[1]
}

export const scanArchivedSourceScripts = async(access: ExternalRootAccess): Promise<ArchivedSourceScript[]> => {
  const scripts: ArchivedSourceScript[] = []
  let cursor: string | null = null
  do {
    const page = await access.scanPage(cursor, SOURCE_ARCHIVE_SCAN_PAGE_SIZE, true)
    cursor = page.nextCursor
    for (const item of page.items) {
      if (!item.isFile || item.name.startsWith('.') || !sourceFilePattern.test(item.name)) continue
      if (item.classification === 'placeholder') continue
      const stat = await access.stat(item.name)
      if (!stat?.isFile || stat.classification === 'placeholder' || stat.size > SOURCE_ARCHIVE_MAX_BYTES) continue
      const text = await access.readText(item.name)
      if (text == null || text.length > SOURCE_ARCHIVE_MAX_BYTES) continue
      const normalized = normalizeSourceScript(text)
      if (!hasSourceScriptHeader(normalized) || !isOwnedManagedArchive(item.name, normalized)) continue
      scripts.push({ fileName: item.name, script: normalized })
    }
  } while (cursor)
  return scripts
}

export const writeOwnedSourceArchive = async(
  access: ExternalRootAccess,
  info: Pick<LX.UserApi.UserApiInfo, 'id' | 'name'>,
  script: string,
): Promise<SourceArchiveWriteResult> => {
  const normalized = normalizeSourceScript(script)
  const fileName = getSourceArchiveFileName(info, normalized)
  let current: string | null
  try {
    current = await access.readText(fileName)
  } catch {
    return 'failed'
  }
  if (current != null) {
    return normalizeSourceScript(current) === normalized ? 'unchanged' : 'conflict'
  }
  try {
    await access.writeTextAtomic(fileName, normalized)
    return 'written'
  } catch {
    return 'failed'
  }
}

export const removeOwnedSourceArchive = async(
  access: ExternalRootAccess,
  info: Pick<LX.UserApi.UserApiInfo, 'id' | 'name'>,
  script: string,
): Promise<SourceArchiveRemoveResult> => {
  const normalized = normalizeSourceScript(script)
  const fileName = getSourceArchiveFileName(info, normalized)
  let current: string | null
  try {
    current = await access.readText(fileName)
  } catch {
    return 'failed'
  }
  if (current == null) return 'absent'
  if (normalizeSourceScript(current) !== normalized) return 'conflict'
  try {
    await access.removeItems([fileName])
    return 'removed'
  } catch {
    return 'failed'
  }
}

export const removeOwnedSourceArchiveByHash = async(
  access: ExternalRootAccess,
  fileName: string,
  sourceHash: string,
): Promise<SourceArchiveRemoveResult> => {
  let current: string | null
  try {
    current = await access.readText(fileName)
  } catch {
    return 'failed'
  }
  if (current == null) return 'absent'
  if (sha256Hex(normalizeSourceScript(current)) !== sourceHash) return 'conflict'
  try {
    await access.removeItems([fileName])
    return 'removed'
  } catch {
    return 'failed'
  }
}
