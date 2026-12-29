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
const headerPattern = /^\/\*[\s\S]*?\*\//
const nameMetadataPattern = /(?:^|\n)\s*\*?\s*@name\s+\S+/

export const normalizeSourceScript = (script: string) => script.replace(/^\uFEFF/, '')

const getSourceScriptHeader = (script: string) => {
  const match = headerPattern.exec(normalizeSourceScript(script))
  return match ? match[0] : null
}

export const hasSourceScriptHeader = (script: string) => getSourceScriptHeader(script) != null

export const hasSourceScriptMetadata = (script: string) => {
  const header = getSourceScriptHeader(script)
  return header != null && nameMetadataPattern.test(header)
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
      if (!hasSourceScriptMetadata(normalized) || !isOwnedManagedArchive(item.name, normalized)) continue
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
  let result: 'written' | 'exists' | 'failed'
  try {
    result = await access.writeTextIfAbsent(fileName, normalized)
  } catch {
    return 'failed'
  }
  if (result === 'written') return 'written'
  if (result !== 'exists') return 'failed'
  try {
    const current = await access.readText(fileName)
    if (current == null) return 'failed'
    return normalizeSourceScript(current) === normalized ? 'unchanged' : 'conflict'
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
  try {
    return await access.removeTextIfEquals(fileName, normalized)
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
  const normalized = normalizeSourceScript(current)
  if (sha256Hex(normalized) !== sourceHash) return 'conflict'
  try {
    return await access.removeTextIfEquals(fileName, normalized)
  } catch {
    return 'failed'
  }
}
